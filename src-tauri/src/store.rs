use crate::archive::{normalize_rules, parse_hhmm, plan_archive};
use crate::dsl::{join_rel, Op};
use crate::models::*;
use crate::mover::{
    fmt_time, is_system_file, move_file, new_batch_id, now_str, perform_moves, sanitize_folder_name,
    undo_batch_items, unique_path, valid_file_name,
};
use crate::paths;
use chrono::{DateTime, Local};
use rand::Rng;
use serde::de::DeserializeOwned;
use serde::Serialize;
use std::collections::BTreeMap;
use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

pub fn write_atomic(path: &Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("创建目录失败: {e}"))?;
    }
    let mut tmp = path.as_os_str().to_os_string();
    tmp.push(".tmp");
    let tmp = PathBuf::from(tmp);
    {
        let mut f = fs::File::create(&tmp).map_err(|e| format!("写入失败: {e}"))?;
        f.write_all(bytes).map_err(|e| format!("写入失败: {e}"))?;
        f.sync_all().ok();
    }
    fs::rename(&tmp, path).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        format!("保存失败: {e}")
    })
}

fn write_json<T: Serialize>(path: &Path, value: &T) -> Result<(), String> {
    let data = serde_json::to_vec_pretty(value).map_err(|e| format!("序列化失败: {e}"))?;
    write_atomic(path, &data)
}

fn read_json<T: DeserializeOwned>(path: &Path) -> Option<T> {
    let data = fs::read(path).ok()?;
    match serde_json::from_slice(&data) {
        Ok(v) => Some(v),
        Err(_) => {
            let mut bak = path.as_os_str().to_os_string();
            bak.push(".corrupt");
            let _ = fs::rename(path, PathBuf::from(bak));
            None
        }
    }
}

pub fn dir_size(path: &Path) -> u64 {
    let Ok(meta) = fs::metadata(path) else {
        return 0;
    };
    if meta.is_file() {
        return meta.len();
    }
    let mut total = 0u64;
    if let Ok(rd) = fs::read_dir(path) {
        for entry in rd.flatten() {
            total += dir_size(&entry.path());
        }
    }
    total
}

fn is_dir_empty(path: &Path) -> bool {
    match fs::read_dir(path) {
        Ok(mut rd) => rd.next().is_none(),
        Err(_) => true,
    }
}

fn move_path(from: &Path, to: &Path) -> Result<(), String> {
    if !from.exists() {
        return Ok(());
    }
    if let Some(parent) = to.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("创建目录失败: {e}"))?;
    }
    if fs::rename(from, to).is_ok() {
        return Ok(());
    }
    move_file(from, to)
}

fn same_dir(a: &Path, b: &Path) -> bool {
    let ca = fs::canonicalize(a).unwrap_or_else(|_| a.to_path_buf());
    let cb = fs::canonicalize(b).unwrap_or_else(|_| b.to_path_buf());
    ca.to_string_lossy().to_lowercase() == cb.to_string_lossy().to_lowercase()
}

const MAX_LIST: usize = 300;

/// 读盒子文件夹里的条目（只读）。返回 (是否存在, 条目, 总数, 是否截断)
pub fn list_folder(folder: &str) -> (bool, Vec<FileEntry>, usize, bool) {
    let f = folder.trim();
    if f.is_empty() {
        return (false, Vec::new(), 0, false);
    }
    let dir = Path::new(f);
    if !dir.is_dir() {
        return (false, Vec::new(), 0, false);
    }
    let mut entries: Vec<FileEntry> = Vec::new();
    if let Ok(rd) = fs::read_dir(dir) {
        for entry in rd.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            if is_system_file(&name) {
                continue;
            }
            let path = entry.path();
            let Ok(meta) = fs::metadata(&path) else {
                continue;
            };
            let modified = meta
                .modified()
                .map(|t| fmt_time(DateTime::<Local>::from(t)))
                .unwrap_or_default();
            let ext = if meta.is_dir() {
                String::new()
            } else {
                path.extension()
                    .and_then(|e| e.to_str())
                    .unwrap_or("")
                    .to_lowercase()
            };
            entries.push(FileEntry {
                name,
                is_dir: meta.is_dir(),
                size: if meta.is_dir() { 0 } else { meta.len() },
                modified,
                ext,
            });
        }
    }
    entries.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    let total = entries.len();
    let truncated = total > MAX_LIST;
    if truncated {
        entries.truncate(MAX_LIST);
    }
    (true, entries, total, truncated)
}

pub struct Store {
    pub root_dir: PathBuf,
    pub data_dir: PathBuf,
    pub settings: Settings,
    pub boxes: BoxesFile,
    pub rules: ArchiveRules,
    pub moves: MovesFile,
    pub ai_history: AiHistoryFile,
}

/// AI 接口地址安全规则：留空用内置；否则只允许 https://，本机调试允许 http://localhost 或 http://127.0.0.1（可带端口/路径）。
fn valid_ai_base_url(url: &str) -> bool {
    if url.is_empty() || url.starts_with("https://") {
        return true;
    }
    for host in ["http://localhost", "http://127.0.0.1"] {
        if let Some(rest) = url.strip_prefix(host) {
            return rest.is_empty() || rest.starts_with(':') || rest.starts_with('/');
        }
    }
    false
}

impl Store {
    pub fn load() -> Store {
        let root = paths::root_dir();
        Self::load_at(root, None)
    }

    pub fn load_at(root_dir: PathBuf, data_dir_override: Option<PathBuf>) -> Store {
        let _ = fs::create_dir_all(&root_dir);
        let settings_path = root_dir.join("settings.json");
        let had_settings = settings_path.exists();
        let settings: Settings = read_json(&settings_path).unwrap_or_default();
        if !had_settings {
            let _ = write_json(&settings_path, &settings);
        }
        let data_dir = data_dir_override.unwrap_or_else(|| {
            let custom = settings.data_dir.trim();
            if custom.is_empty() {
                root_dir.clone()
            } else {
                PathBuf::from(custom)
            }
        });
        let _ = fs::create_dir_all(&data_dir);
        let _ = fs::create_dir_all(data_dir.join("backups"));
        let boxes: BoxesFile = read_json(&data_dir.join("boxes.json")).unwrap_or_default();
        let rules: ArchiveRules = read_json(&data_dir.join("archive.json")).unwrap_or_default();
        let moves: MovesFile = read_json(&data_dir.join("moves.json")).unwrap_or_default();
        let ai_history: AiHistoryFile = read_json(&data_dir.join("ai-history.json")).unwrap_or_default();
        Store {
            root_dir,
            data_dir,
            settings,
            boxes,
            rules: normalize_rules(rules),
            moves,
            ai_history,
        }
    }

    pub fn backups_dir(&self) -> PathBuf {
        self.data_dir.join("backups")
    }

    pub fn logs_dir(&self) -> PathBuf {
        self.root_dir.join("logs")
    }

    pub fn paths_info(&self) -> PathsInfo {
        paths::paths_info(&self.data_dir)
    }

    pub fn save_settings_file(&self) -> Result<(), String> {
        write_json(&self.root_dir.join("settings.json"), &self.settings)
    }

    pub fn save_boxes_file(&self) -> Result<(), String> {
        write_json(&self.data_dir.join("boxes.json"), &self.boxes)
    }

    pub fn save_rules_file(&self) -> Result<(), String> {
        write_json(&self.data_dir.join("archive.json"), &self.rules)
    }

    pub fn save_moves_file(&self) -> Result<(), String> {
        write_json(&self.data_dir.join("moves.json"), &self.moves)
    }

    pub fn save_ai_history_file(&self) -> Result<(), String> {
        write_json(&self.data_dir.join("ai-history.json"), &self.ai_history)
    }

    // ---------- AI 操作记录 ----------

    pub fn list_ai_history(&self) -> Vec<AiHistoryEntry> {
        self.ai_history.entries.clone()
    }

    pub fn add_ai_history(&mut self, entry: AiHistoryEntry) -> Result<(), String> {
        self.ai_history.entries.insert(0, entry);
        self.ai_history.entries.truncate(100);
        self.save_ai_history_file()
    }

    pub fn mark_ai_history_undone(&mut self, id: &str, note: &str) -> Result<(), String> {
        let entry = self
            .ai_history
            .entries
            .iter_mut()
            .find(|e| e.id == id)
            .ok_or_else(|| "找不到这条记录".to_string())?;
        entry.undone = true;
        entry.undo_note = note.to_string();
        self.save_ai_history_file()
    }

    // ---------- 分区盒子 ----------

    fn box_dto(&self, meta: &BoxMeta) -> BoxDto {
        let (exists, files, total, truncated) = list_folder(&meta.folder);
        BoxDto {
            id: meta.id.clone(),
            name: meta.name.clone(),
            color: meta.color.clone(),
            folder: meta.folder.clone(),
            opacity: meta.opacity,
            pinned: meta.pinned,
            visible: meta.visible,
            locked: meta.locked,
            window: meta.window.clone(),
            created_at: meta.created_at.clone(),
            exists,
            files,
            count: total,
            truncated,
        }
    }

    pub fn list_boxes(&self) -> Vec<BoxDto> {
        self.boxes.boxes.iter().map(|b| self.box_dto(b)).collect()
    }

    pub fn get_box(&self, id: &str) -> Result<BoxDto, String> {
        self.boxes
            .boxes
            .iter()
            .find(|b| b.id == id)
            .map(|b| self.box_dto(b))
            .ok_or_else(|| "盒子不存在".to_string())
    }

    pub fn get_box_meta(&self, id: &str) -> Option<BoxMeta> {
        self.boxes.boxes.iter().find(|b| b.id == id).cloned()
    }

    fn new_box_id(&self) -> String {
        let base = format!("{}", Local::now().format("%Y%m%d%H%M%S"));
        let cand = format!("{base}-{:04x}", rand::thread_rng().gen_range(0..0xffffu32));
        if !self.boxes.boxes.iter().any(|b| b.id == cand) {
            return cand;
        }
        format!("{base}-{:06x}", rand::thread_rng().gen_range(0..0xffffffu32))
    }

    pub fn save_box(&mut self, input: BoxInput) -> Result<BoxDto, String> {
        let name = input.name.trim().to_string();
        if name.is_empty() {
            return Err("名称不能为空".into());
        }
        let name: String = name.chars().take(40).collect();
        let desktop = paths::desktop_dir();
        let raw_folder = input.folder.unwrap_or_default().trim().to_string();
        let folder = if raw_folder.is_empty() {
            let base = desktop.ok_or_else(|| "找不到桌面路径，请手动选择文件夹".to_string())?;
            base.join(sanitize_folder_name(&name, "盒子"))
        } else {
            let p = PathBuf::from(&raw_folder);
            if !p.is_absolute() {
                return Err("文件夹请填绝对路径".into());
            }
            p
        };
        fs::create_dir_all(&folder).map_err(|e| format!("创建文件夹失败: {e}"))?;
        let folder_str = folder.to_string_lossy().to_string();
        let color = valid_color(input.color.as_deref().unwrap_or(&self.settings.default_color));
        let opacity = input
            .opacity
            .unwrap_or(self.settings.default_opacity)
            .clamp(0.3, 1.0);
        let pinned = input.pinned.unwrap_or(self.settings.default_pinned);

        if let Some(id) = input.id.as_deref().filter(|x| !x.is_empty()) {
            let meta = self
                .boxes
                .boxes
                .iter_mut()
                .find(|b| b.id == id)
                .ok_or_else(|| "盒子不存在".to_string())?;
            meta.name = name;
            meta.color = color;
            meta.folder = folder_str;
            meta.opacity = opacity;
            meta.pinned = pinned;
            if let Some(locked) = input.locked {
                meta.locked = locked;
            }
            let cloned = meta.clone();
            self.save_boxes_file()?;
            Ok(self.box_dto(&cloned))
        } else {
            let meta = BoxMeta {
                id: self.new_box_id(),
                name,
                color,
                folder: folder_str,
                opacity,
                pinned,
                visible: true,
                locked: input.locked.unwrap_or(false),
                window: None,
                created_at: now_str(),
            };
            self.boxes.boxes.push(meta.clone());
            self.save_boxes_file()?;
            Ok(self.box_dto(&meta))
        }
    }

    pub fn delete_box(&mut self, id: &str) -> Result<(), String> {
        let before = self.boxes.boxes.len();
        self.boxes.boxes.retain(|b| b.id != id);
        if self.boxes.boxes.len() == before {
            return Err("盒子不存在".into());
        }
        self.save_boxes_file()
    }

    pub fn set_box_visible(&mut self, id: &str, visible: bool) -> Result<(), String> {
        let meta = self
            .boxes
            .boxes
            .iter_mut()
            .find(|b| b.id == id)
            .ok_or_else(|| "盒子不存在".to_string())?;
        meta.visible = visible;
        self.save_boxes_file()
    }

    pub fn set_all_boxes_visible(&mut self, visible: bool) -> Result<(), String> {
        for b in self.boxes.boxes.iter_mut() {
            b.visible = visible;
        }
        self.save_boxes_file()
    }

    pub fn any_box_visible(&self) -> bool {
        self.boxes.boxes.iter().any(|b| b.visible)
    }

    pub fn set_box_window_state(&mut self, id: &str, state: WindowState) -> Result<(), String> {
        let meta = self
            .boxes
            .boxes
            .iter_mut()
            .find(|b| b.id == id)
            .ok_or_else(|| "盒子不存在".to_string())?;
        meta.window = Some(state);
        self.save_boxes_file()
    }

    /// 按布局方案里的名字匹配盒子，写入新位置尺寸，返回需要移动的窗口列表
    pub fn apply_layout(&mut self, plan: &LayoutPlan) -> Vec<(String, WindowState)> {
        let mut used: Vec<String> = Vec::new();
        let mut out: Vec<(String, WindowState)> = Vec::new();
        for lb in &plan.boxes {
            let name = lb.name.trim();
            if name.is_empty() {
                continue;
            }
            let Some(meta) = self
                .boxes
                .boxes
                .iter_mut()
                .find(|b| !used.contains(&b.id) && b.name.trim() == name)
            else {
                continue;
            };
            let old = meta.window.clone();
            let ws = WindowState {
                x: lb.x.clamp(-20000, 20000),
                y: lb.y.clamp(-20000, 20000),
                w: lb.w.clamp(100, 4000),
                h: lb.h.clamp(80, 4000),
                monitor: old.as_ref().map(|w| w.monitor.clone()).unwrap_or_default(),
                scale: old.as_ref().map(|w| w.scale).unwrap_or(1.0),
            };
            meta.window = Some(ws.clone());
            used.push(meta.id.clone());
            out.push((meta.id.clone(), ws));
        }
        if !out.is_empty() {
            let _ = self.save_boxes_file();
        }
        out
    }

    // ---------- 归档规则 ----------

    pub fn rules(&self) -> ArchiveRules {
        self.rules.clone()
    }

    pub fn save_rules(&mut self, rules: ArchiveRules) -> Result<ArchiveRules, String> {
        self.rules = normalize_rules(rules);
        self.save_rules_file()?;
        Ok(self.rules.clone())
    }

    pub fn preview_archive(&self) -> ArchivePreview {
        let desktop = paths::desktop_dir();
        let public = paths::public_desktop_dir();
        let policy = self.settings.conflict_policy.as_str();
        match desktop {
            Some(d) => {
                let mut preview = plan_archive(&self.rules, &d, public.as_deref(), policy, Local::now());
                crate::archive::fill_hashes(&mut preview.items);
                preview
            }
            None => ArchivePreview {
                items: Vec::new(),
                skipped: Vec::new(),
                target_root: String::new(),
                desktop_dir: String::new(),
                public_dir: public.map(|p| p.to_string_lossy().to_string()).unwrap_or_default(),
                conflict_policy: crate::mover::normalize_policy(policy).to_string(),
            },
        }
    }

    // ---------- 移动与撤销 ----------

    fn push_batch(&mut self, batch: MoveBatch) -> Result<(), String> {
        let useful = batch.items.iter().any(|i| i.status == "moved" || i.status == "failed");
        if !useful {
            return Ok(());
        }
        self.moves.batches.insert(0, batch);
        self.moves.batches.truncate(200);
        self.save_moves_file()
    }

    pub fn list_batches(&self) -> Vec<MoveBatch> {
        self.moves.batches.clone()
    }

    pub fn execute_archive(&mut self, items: Vec<ArchiveItem>) -> Result<MoveBatch, String> {
        let n = items.len();
        self.execute_archive_with_title(items, &format!("归档（{n} 个文件）"))
    }

    /// 自动归档：规则相同，批次标题不同
    pub fn execute_archive_auto(&mut self, items: Vec<ArchiveItem>) -> Result<MoveBatch, String> {
        let n = items.len();
        self.execute_archive_with_title(items, &format!("自动归档（{n} 个文件）"))
    }

    fn execute_archive_with_title(&mut self, items: Vec<ArchiveItem>, title: &str) -> Result<MoveBatch, String> {
        if items.is_empty() {
            return Err("没有要移动的文件".into());
        }
        if items.len() > 5000 {
            return Err("一次最多处理 5000 个文件".into());
        }
        let mut pairs: Vec<(String, String)> = Vec::new();
        for it in &items {
            let src = PathBuf::from(it.src.trim());
            let dst = PathBuf::from(it.dst.trim());
            if !dst.is_absolute() || src == dst {
                return Err("预览数据不对，请重新预览".into());
            }
            pairs.push((src.to_string_lossy().to_string(), dst.to_string_lossy().to_string()));
        }
        let policy = self.settings.conflict_policy.clone();
        let batch = perform_moves("archive", title, &pairs, &policy, Local::now());
        self.push_batch(batch.clone())?;
        Ok(batch)
    }

    pub fn mark_auto_archive(&mut self, ts: &str) -> Result<(), String> {
        self.settings.last_auto_archive = Some(ts.to_string());
        self.save_settings_file()
    }

    pub fn drop_to_box(&mut self, box_id: &str, paths: &[String]) -> Result<MoveBatch, String> {
        let (name, folder) = {
            let b = self
                .boxes
                .boxes
                .iter()
                .find(|b| b.id == box_id)
                .ok_or_else(|| "盒子不存在".to_string())?;
            (b.name.clone(), b.folder.clone())
        };
        if folder.trim().is_empty() {
            return Err("这个盒子还没有设置文件夹".into());
        }
        let folder_path = PathBuf::from(&folder);
        fs::create_dir_all(&folder_path).map_err(|e| format!("创建文件夹失败: {e}"))?;
        let mut pairs: Vec<(String, String)> = Vec::new();
        let mut skipped: Vec<MoveRecord> = Vec::new();
        for raw in paths {
            let p = raw.trim();
            if p.is_empty() {
                continue;
            }
            let src = PathBuf::from(p);
            let fname = src.file_name().and_then(|n| n.to_str()).unwrap_or("").to_string();
            let dst = folder_path.join(&fname);
            let skip = |reason: &str| MoveRecord {
                src: p.to_string(),
                dst: dst.to_string_lossy().to_string(),
                status: "skipped".into(),
                message: reason.into(),
                undone: false,
                undo_message: String::new(),
            };
            if fname.is_empty() || !src.exists() {
                skipped.push(skip("文件不存在"));
                continue;
            }
            if src.is_dir() {
                skipped.push(skip("只移动文件，文件夹请在资源管理器里移动"));
                continue;
            }
            if src.parent().map(|par| same_dir(par, &folder_path)).unwrap_or(false) {
                skipped.push(skip("已经在盒子里"));
                continue;
            }
            pairs.push((p.to_string(), dst.to_string_lossy().to_string()));
        }
        let policy = self.settings.conflict_policy.clone();
        let mut batch = perform_moves("drop", &format!("拖入「{}」", name), &pairs, &policy, Local::now());
        if !skipped.is_empty() {
            skipped.extend(batch.items);
            batch.items = skipped;
        }
        self.push_batch(batch.clone())?;
        Ok(batch)
    }

    /// 把盒子里的一个文件移回桌面（写移动日志，可撤销）
    pub fn return_box_file_to_desktop(&mut self, box_id: &str, name: &str) -> Result<MoveBatch, String> {
        let (box_name, folder) = {
            let b = self
                .boxes
                .boxes
                .iter()
                .find(|b| b.id == box_id)
                .ok_or_else(|| "盒子不存在".to_string())?;
            (b.name.clone(), b.folder.clone())
        };
        if folder.trim().is_empty() {
            return Err("这个盒子还没有设置文件夹".into());
        }
        if !valid_file_name(name) {
            return Err("文件名不对".into());
        }
        let folder_path = PathBuf::from(&folder);
        let src = folder_path.join(name);
        if !src.is_file() {
            return Err("文件不存在".into());
        }
        let desktop = paths::desktop_dir().ok_or_else(|| "找不到桌面目录".to_string())?;
        if same_dir(&folder_path, &desktop) {
            return Err("这个盒子就在桌面上".into());
        }
        let dst = unique_path(&desktop, name);
        let pairs = vec![(
            src.to_string_lossy().to_string(),
            dst.to_string_lossy().to_string(),
        )];
        let policy = self.settings.conflict_policy.clone();
        let batch = perform_moves("drop", &format!("移回桌面（{box_name}）"), &pairs, &policy, Local::now());
        self.push_batch(batch.clone())?;
        Ok(batch)
    }

    /// 重命名盒子里的文件（写移动日志，可撤销）
    pub fn rename_box_file(&mut self, box_id: &str, name: &str, new_name: &str) -> Result<MoveBatch, String> {
        let (box_name, folder) = {
            let b = self
                .boxes
                .boxes
                .iter()
                .find(|b| b.id == box_id)
                .ok_or_else(|| "盒子不存在".to_string())?;
            (b.name.clone(), b.folder.clone())
        };
        if folder.trim().is_empty() {
            return Err("这个盒子还没有设置文件夹".into());
        }
        let new_name = new_name.trim();
        if new_name.is_empty() || new_name == name {
            return Err("文件名没有变化".into());
        }
        if !valid_file_name(new_name) {
            return Err("文件名包含不合法的字符".into());
        }
        let folder_path = PathBuf::from(&folder);
        let src = folder_path.join(name);
        let dst = folder_path.join(new_name);
        if !src.is_file() {
            return Err("文件不存在".into());
        }
        if dst.exists() {
            return Err("已有同名文件".into());
        }
        let pairs = vec![(
            src.to_string_lossy().to_string(),
            dst.to_string_lossy().to_string(),
        )];
        let batch = perform_moves("drop", &format!("重命名（{box_name}）"), &pairs, "skip", Local::now());
        self.push_batch(batch.clone())?;
        Ok(batch)
    }

    /// 记录本次会新建的相对文件夹（含多级），用于撤回时清理空目录。
    fn collect_new_dirs(root: &Path, rel: &str, out: &mut Vec<String>) {
        let mut cur = root.to_path_buf();
        let mut rel_so_far = String::new();
        for seg in rel.split('/').filter(|s| !s.is_empty()) {
            cur.push(seg);
            rel_so_far = if rel_so_far.is_empty() {
                seg.to_string()
            } else {
                format!("{rel_so_far}/{seg}")
            };
            if !cur.exists() && !out.contains(&rel_so_far) {
                out.push(rel_so_far.clone());
            }
        }
    }

    /// 执行 智能增强给出的 DSL 计划：只作用于指定盒子文件夹内，移动 / 重命名写入移动日志可撤销，mkdir 不产生移动记录。
    pub fn ai_apply_plan(&mut self, box_id: &str, plan: &str) -> Result<AiApplyOutcome, String> {
        let meta = self
            .boxes
            .boxes
            .iter()
            .find(|b| b.id == box_id)
            .cloned()
            .ok_or_else(|| "盒子不存在".to_string())?;
        if meta.folder.trim().is_empty() {
            return Err("这个盒子还没有设置文件夹".into());
        }
        let root = PathBuf::from(&meta.folder);
        fs::create_dir_all(&root).map_err(|e| format!("创建文件夹失败: {e}"))?;
        let ops = crate::dsl::parse_plan(plan)?;
        if ops.is_empty() {
            return Err("计划里没有可执行的操作".into());
        }
        crate::dsl::validate_plan(&root, &ops)?;
        let policy = self.settings.conflict_policy.clone();
        let now = Local::now();
        let mut messages: Vec<String> = Vec::new();
        let mut items: Vec<MoveRecord> = Vec::new();
        let mut created_dirs: Vec<String> = Vec::new();
        let mut batch_id = String::new();
        for op in &ops {
            match op {
                Op::Mkdir { path } => {
                    let target = join_rel(&root, path);
                    if target.exists() {
                        if !target.is_dir() {
                            return Err(format!("已存在同名文件：{path}"));
                        }
                        messages.push(format!("文件夹已存在：{path}"));
                    } else {
                        Self::collect_new_dirs(&root, path, &mut created_dirs);
                        fs::create_dir_all(&target).map_err(|e| format!("创建文件夹失败：{e}"))?;
                        messages.push(format!("已新建文件夹：{path}"));
                    }
                }
                Op::Rename { from, to } => {
                    let src = root.join(from);
                    let dst = root.join(to);
                    if !src.exists() {
                        return Err(format!("找不到要重命名的项目：{from}"));
                    }
                    if dst.exists() {
                        return Err("目标已存在".into());
                    }
                    let pairs = vec![(src.to_string_lossy().to_string(), dst.to_string_lossy().to_string())];
                    let batch = perform_moves("ai", "智能增强", &pairs, &policy, now);
                    for it in batch.items {
                        if it.status == "moved" {
                            messages.push(format!("已重命名：{from} → {to}"));
                        } else {
                            messages.push(format!("重命名失败：{from}（{}）", it.message));
                        }
                        items.push(it);
                    }
                }
                Op::Move { from, to } => {
                    let src = root.join(from);
                    let dst = join_rel(&root, to).join(from);
                    if !src.is_file() {
                        return Err(format!("找不到要移动的文件：{from}"));
                    }
                    Self::collect_new_dirs(&root, to, &mut created_dirs);
                    let pairs = vec![(src.to_string_lossy().to_string(), dst.to_string_lossy().to_string())];
                    let batch = perform_moves("ai", "智能增强", &pairs, &policy, now);
                    for it in batch.items {
                        let actual_name = Path::new(&it.dst)
                            .file_name()
                            .and_then(|n| n.to_str())
                            .unwrap_or(from)
                            .to_string();
                        if it.status == "moved" {
                            messages.push(format!("已移动：{from} → {to}/{actual_name}"));
                        } else if it.status == "skipped" {
                            messages.push(format!("跳过：{from}（{}）", it.message));
                        } else {
                            messages.push(format!("移动失败：{from}（{}）", it.message));
                        }
                        items.push(it);
                    }
                }
            }
        }
        if !items.is_empty() {
            let ts = Local::now();
            let batch = MoveBatch {
                id: new_batch_id(ts),
                kind: "ai".into(),
                title: format!("智能增强（{} 项）", items.len()),
                created_at: fmt_time(ts),
                items,
                undone_at: None,
            };
            let useful = batch.items.iter().any(|i| i.status == "moved" || i.status == "failed");
            let id = batch.id.clone();
            self.push_batch(batch)?;
            if useful {
                batch_id = id;
            }
        }
        Ok(AiApplyOutcome {
            messages,
            batch_id,
            created_dirs,
        })
    }

    /// 把失效快捷方式移到 桌面\_失效快捷方式。只移动桌面和公共桌面上的 .lnk / .url，不删除。
    pub fn move_broken_shortcuts(&mut self, items: &[BrokenShortcut]) -> Result<MoveBatch, String> {
        if items.is_empty() {
            return Err("没有要移动的快捷方式".into());
        }
        let desktop = paths::desktop_dir().ok_or_else(|| "找不到桌面路径".to_string())?;
        let public = paths::public_desktop_dir();
        let dest_dir = desktop.join("_失效快捷方式");
        let mut pairs: Vec<(String, String)> = Vec::new();
        let mut skipped: Vec<MoveRecord> = Vec::new();
        for it in items {
            let src = PathBuf::from(it.path.trim());
            let name = src.file_name().and_then(|n| n.to_str()).unwrap_or("").to_string();
            let dst = dest_dir.join(&name);
            let skip = |reason: &str| MoveRecord {
                src: it.path.clone(),
                dst: dst.to_string_lossy().to_string(),
                status: "skipped".into(),
                message: reason.into(),
                undone: false,
                undo_message: String::new(),
            };
            let ext_ok = matches!(
                src.extension().and_then(|e| e.to_str()).map(|e| e.to_lowercase()).as_deref(),
                Some("lnk") | Some("url")
            );
            let in_desktop = src
                .parent()
                .map(|p| same_dir(p, &desktop) || public.as_deref().map(|pd| same_dir(p, pd)).unwrap_or(false))
                .unwrap_or(false);
            if !ext_ok || !in_desktop {
                skipped.push(skip("只能移动桌面上的快捷方式"));
                continue;
            }
            if name.is_empty() || !src.is_file() {
                skipped.push(skip("文件不存在"));
                continue;
            }
            if src.parent().map(|p| same_dir(p, &dest_dir)).unwrap_or(false) {
                skipped.push(skip("已经在 _失效快捷方式 里"));
                continue;
            }
            pairs.push((src.to_string_lossy().to_string(), dst.to_string_lossy().to_string()));
        }
        if !pairs.is_empty() {
            fs::create_dir_all(&dest_dir).map_err(|e| format!("创建文件夹失败: {e}"))?;
        }
        let policy = self.settings.conflict_policy.clone();
        let mut batch = perform_moves(
            "shortcuts",
            &format!("失效快捷方式（{} 个）", pairs.len()),
            &pairs,
            &policy,
            Local::now(),
        );
        if !skipped.is_empty() {
            skipped.extend(batch.items);
            batch.items = skipped;
        }
        self.push_batch(batch.clone())?;
        Ok(batch)
    }

    pub fn undo_batch(&mut self, id: &str) -> Result<UndoResult, String> {
        let idx = self
            .moves
            .batches
            .iter()
            .position(|b| b.id == id)
            .ok_or_else(|| "找不到这条记录".to_string())?;
        let mut batch = self.moves.batches[idx].clone();
        if !batch.can_undo() {
            return Err("这条记录已经撤销过了".into());
        }
        let result = undo_batch_items(&mut batch, Local::now());
        self.moves.batches[idx] = batch;
        self.save_moves_file()?;
        Ok(result)
    }

    /// 把指定文件移到桌面下的 `_重复项` 文件夹，写入移动日志以便撤销。
    pub fn move_duplicates(&mut self, items: &[DuplicateMove]) -> Result<MoveBatch, String> {
        if items.is_empty() {
            return Err("没有要移动的文件".into());
        }
        let desktop = paths::desktop_dir().ok_or_else(|| "找不到桌面路径".to_string())?;
        let public = paths::public_desktop_dir();
        let dest_dir = desktop.join("_重复项");
        let mut pairs: Vec<(String, String)> = Vec::new();
        let mut skipped: Vec<MoveRecord> = Vec::new();
        for it in items {
            let src = PathBuf::from(it.src.trim());
            let name = src.file_name().and_then(|n| n.to_str()).unwrap_or("").to_string();
            let dst = dest_dir.join(&name);
            let skip = |reason: &str| MoveRecord {
                src: it.src.clone(),
                dst: dst.to_string_lossy().to_string(),
                status: "skipped".into(),
                message: reason.into(),
                undone: false,
                undo_message: String::new(),
            };
            let in_desktop = src
                .parent()
                .map(|p| same_dir(p, &desktop) || public.as_deref().map(|pd| same_dir(p, pd)).unwrap_or(false))
                .unwrap_or(false);
            if !in_desktop {
                skipped.push(skip("只能移动桌面上的文件"));
                continue;
            }
            if name.is_empty() || !src.is_file() {
                skipped.push(skip("文件不存在"));
                continue;
            }
            if src.parent().map(|p| same_dir(p, &dest_dir)).unwrap_or(false) {
                skipped.push(skip("已经在 _重复项 里"));
                continue;
            }
            pairs.push((src.to_string_lossy().to_string(), dst.to_string_lossy().to_string()));
        }
        if !pairs.is_empty() {
            fs::create_dir_all(&dest_dir).map_err(|e| format!("创建文件夹失败: {e}"))?;
        }
        let policy = self.settings.conflict_policy.clone();
        let mut batch = perform_moves(
            "duplicates",
            &format!("重复文件（{} 个）", pairs.len()),
            &pairs,
            &policy,
            Local::now(),
        );
        if !skipped.is_empty() {
            skipped.extend(batch.items);
            batch.items = skipped;
        }
        self.push_batch(batch.clone())?;
        Ok(batch)
    }

    pub fn undo_last(&mut self) -> Result<UndoResult, String> {
        let id = self
            .moves
            .batches
            .iter()
            .find(|b| b.can_undo())
            .map(|b| b.id.clone())
            .ok_or_else(|| "没有可以撤销的操作".to_string())?;
        self.undo_batch(&id)
    }

    // ---------- 设置 / 数据 ----------

    pub fn update_settings(&mut self, mut s: Settings) -> Result<Settings, String> {
        s.last_backup = self.settings.last_backup.clone();
        s.last_auto_archive = self.settings.last_auto_archive.clone();
        s.data_dir = self.settings.data_dir.clone();
        s.theme = match s.theme.as_str() {
            "light" | "dark" | "system" => s.theme,
            _ => "system".into(),
        };
        s.default_color = valid_color(&s.default_color);
        s.default_opacity = s.default_opacity.clamp(0.3, 1.0);
        s.box_view = if s.box_view == "grid" { "grid".into() } else { "list".into() };
        s.backup_keep = s.backup_keep.clamp(1, 100);
        s.hotkey_toggle_all = s.hotkey_toggle_all.trim().to_string();
        if s.hotkey_toggle_all.is_empty() {
            return Err("热键不能为空".into());
        }
        s.conflict_policy = match s.conflict_policy.as_str() {
            "skip" => "skip".into(),
            "overwrite" => "overwrite".into(),
            _ => "rename".into(),
        };
        s.auto_archive_time = s.auto_archive_time.trim().to_string();
        if parse_hhmm(&s.auto_archive_time).is_none() {
            return Err("自动归档时间请填 HH:MM，例如 21:00".into());
        }
        let mut layouts: Vec<LayoutPlan> = Vec::new();
        for plan in s.layouts.into_iter() {
            let name = plan.name.trim().chars().take(20).collect::<String>();
            if name.is_empty() {
                continue;
            }
            let boxes: Vec<LayoutBox> = plan
                .boxes
                .into_iter()
                .filter_map(|b| {
                    let bname = b.name.trim().chars().take(40).collect::<String>();
                    if bname.is_empty() {
                        return None;
                    }
                    Some(LayoutBox {
                        name: bname,
                        x: b.x.clamp(-20000, 20000),
                        y: b.y.clamp(-20000, 20000),
                        w: b.w.clamp(100, 4000),
                        h: b.h.clamp(100, 4000),
                    })
                })
                .take(30)
                .collect();
            if boxes.is_empty() {
                continue;
            }
            if let Some(pos) = layouts.iter().position(|x| x.name == name) {
                layouts[pos] = LayoutPlan { name, boxes };
            } else {
                layouts.push(LayoutPlan { name, boxes });
            }
        }
        s.layouts = layouts.into_iter().take(5).collect();
        s.ai.mode = crate::ai::valid_mode(&s.ai.mode);
        s.ai.base_url = s.ai.base_url.trim().trim_end_matches('/').to_string();
        if !valid_ai_base_url(&s.ai.base_url) {
            return Err("接口地址需使用 https://（本机调试可用 http://localhost 或 http://127.0.0.1）".into());
        }
        if s.ai.base_url.chars().count() > 300 {
            return Err("接口地址太长".into());
        }
        s.ai.model = s.ai.model.trim().to_string();
        if s.ai.model.chars().count() > 60 {
            return Err("模型名太长，最多 60 个字符".into());
        }
        s.ai.api_key = s.ai.api_key.trim().to_string();
        if s.ai.api_key.chars().count() > 200 {
            return Err("密钥太长".into());
        }
        self.settings = s;
        self.save_settings_file()?;
        Ok(self.settings.clone())
    }

    /// 备份 / 导出用的设置副本：保留 ai.mode 等配置，但不带 AI 密钥。
    pub fn masked_settings(&self) -> Settings {
        let mut s = self.settings.clone();
        s.ai.api_key.clear();
        s
    }

    pub fn set_data_dir(&mut self, new_dir: &str) -> Result<Settings, String> {
        let trimmed = new_dir.trim();
        let target = if trimmed.is_empty() {
            self.root_dir.clone()
        } else {
            PathBuf::from(trimmed)
        };
        if !target.is_absolute() {
            return Err("请填绝对路径".into());
        }
        if target == self.data_dir {
            return Ok(self.settings.clone());
        }
        fs::create_dir_all(&target).map_err(|e| format!("创建目录失败: {e}"))?;
        if target != self.root_dir && !is_dir_empty(&target) {
            return Err("目标文件夹不是空的，请选一个空文件夹".into());
        }
        for name in ["boxes.json", "archive.json", "moves.json", "ai-history.json", "backups"] {
            move_path(&self.data_dir.join(name), &target.join(name))?;
        }
        self.data_dir = target.clone();
        self.settings.data_dir = if target == self.root_dir {
            String::new()
        } else {
            target.to_string_lossy().to_string()
        };
        self.save_settings_file()?;
        Ok(self.settings.clone())
    }

    fn zip_add_file<W: Write + std::io::Seek>(zw: &mut zip::ZipWriter<W>, name: &str, path: &Path) -> Result<(), String> {
        if !path.is_file() {
            return Ok(());
        }
        let data = fs::read(path).map_err(|e| format!("读取失败: {e}"))?;
        let opts = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
        zw.start_file(name, opts).map_err(|e| format!("打包失败: {e}"))?;
        zw.write_all(&data).map_err(|e| format!("打包失败: {e}"))?;
        Ok(())
    }

    fn zip_add_bytes<W: Write + std::io::Seek>(zw: &mut zip::ZipWriter<W>, name: &str, data: &[u8]) -> Result<(), String> {
        let opts = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
        zw.start_file(name, opts).map_err(|e| format!("打包失败: {e}"))?;
        zw.write_all(data).map_err(|e| format!("打包失败: {e}"))?;
        Ok(())
    }

    fn masked_settings_json(&self) -> Result<Vec<u8>, String> {
        serde_json::to_vec_pretty(&self.masked_settings()).map_err(|e| format!("序列化失败: {e}"))
    }

    pub fn create_backup(&mut self) -> Result<PathBuf, String> {
        fs::create_dir_all(self.backups_dir()).map_err(|e| format!("创建备份目录失败: {e}"))?;
        let ts = Local::now().format("%Y%m%d-%H%M%S%3f").to_string();
        let mut path = self.backups_dir().join(format!("桌面整理-backup-{ts}.zip"));
        let mut n = 2;
        while path.exists() {
            path = self.backups_dir().join(format!("桌面整理-backup-{ts}-{n}.zip"));
            n += 1;
        }
        let tmp = self.backups_dir().join(format!(".backup-{ts}.tmp"));
        {
            let file = fs::File::create(&tmp).map_err(|e| format!("创建备份失败: {e}"))?;
            let mut zw = zip::ZipWriter::new(file);
            for name in ["boxes.json", "archive.json", "moves.json", "ai-history.json"] {
                Self::zip_add_file(&mut zw, name, &self.data_dir.join(name))?;
            }
            let settings_json = self.masked_settings_json()?;
            Self::zip_add_bytes(&mut zw, "settings.json", &settings_json)?;
            zw.finish().map_err(|e| format!("打包失败: {e}"))?;
        }
        fs::rename(&tmp, &path).map_err(|e| format!("保存备份失败: {e}"))?;
        self.settings.last_backup = Some(now_str());
        self.save_settings_file()?;
        self.rotate_backups();
        Ok(path)
    }

    fn backup_files(&self) -> Vec<PathBuf> {
        let mut files: Vec<PathBuf> = fs::read_dir(self.backups_dir())
            .map(|rd| {
                rd.flatten()
                    .map(|e| e.path())
                    .filter(|p| {
                        p.file_name()
                            .and_then(|n| n.to_str())
                            .map(|n| n.starts_with("桌面整理-backup-") && n.ends_with(".zip"))
                            .unwrap_or(false)
                    })
                    .collect()
            })
            .unwrap_or_default();
        files.sort();
        files.reverse();
        files
    }

    fn rotate_backups(&self) {
        let keep = self.settings.backup_keep.max(1) as usize;
        let files = self.backup_files();
        for old in files.into_iter().skip(keep) {
            let _ = fs::remove_file(old);
        }
    }

    pub fn backup_due(&self) -> bool {
        let Some(raw) = self.settings.last_backup.as_deref() else {
            return true;
        };
        let Ok(dt) = DateTime::parse_from_rfc3339(raw) else {
            return true;
        };
        (Local::now() - dt.with_timezone(&Local)).num_hours() >= 24
    }

    pub fn clear_backups(&mut self) -> Result<(), String> {
        for f in self.backup_files() {
            let _ = fs::remove_file(f);
        }
        self.settings.last_backup = None;
        self.save_settings_file()
    }

    pub fn export_zip(&self, dest: &Path) -> Result<PathBuf, String> {
        if let Some(parent) = dest.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("创建目录失败: {e}"))?;
        }
        let tmp = dest.with_extension("zip.tmp");
        {
            let file = fs::File::create(&tmp).map_err(|e| format!("创建导出文件失败: {e}"))?;
            let mut zw = zip::ZipWriter::new(file);
            for name in ["boxes.json", "archive.json", "moves.json", "ai-history.json"] {
                Self::zip_add_file(&mut zw, name, &self.data_dir.join(name))?;
            }
            let settings_json = self.masked_settings_json()?;
            Self::zip_add_bytes(&mut zw, "settings.json", &settings_json)?;
            let manifest = serde_json::json!({
                "app": "桌面整理",
                "version": 1,
                "exported_at": now_str()
            });
            let opts = zip::write::SimpleFileOptions::default();
            zw.start_file("manifest.json", opts).map_err(|e| format!("打包失败: {e}"))?;
            zw.write_all(manifest.to_string().as_bytes())
                .map_err(|e| format!("打包失败: {e}"))?;
            zw.finish().map_err(|e| format!("打包失败: {e}"))?;
        }
        fs::rename(&tmp, dest).map_err(|e| format!("保存导出文件失败: {e}"))?;
        Ok(dest.to_path_buf())
    }

    pub fn import_path(&mut self, path: &Path) -> Result<ImportResult, String> {
        if !path.is_file() {
            return Err("找不到导入文件".into());
        }
        let is_zip = path
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.eq_ignore_ascii_case("zip"))
            .unwrap_or(false);
        if !is_zip {
            return Err("只支持 .zip 备份文件".into());
        }
        let file = fs::File::open(path).map_err(|e| format!("打开失败: {e}"))?;
        let mut archive = zip::ZipArchive::new(file).map_err(|e| format!("不是有效的 zip: {e}"))?;
        let mut texts: BTreeMap<String, String> = BTreeMap::new();
        for i in 0..archive.len() {
            let Ok(mut f) = archive.by_index(i) else {
                continue;
            };
            if f.is_dir() || f.size() > 20 * 1024 * 1024 {
                continue;
            }
            let Some(enclosed) = f.enclosed_name() else {
                continue;
            };
            let name = enclosed.to_string_lossy().replace('\\', "/");
            if !matches!(
                name.as_str(),
                "boxes.json" | "archive.json" | "moves.json" | "ai-history.json" | "settings.json"
            ) {
                continue;
            }
            let mut s = String::new();
            if f.read_to_string(&mut s).is_ok() {
                texts.insert(name, s);
            }
        }
        if texts.is_empty() {
            return Err("这个 zip 里没有桌面整理的数据".into());
        }
        let mut imported_boxes = 0usize;
        let mut imported_batches = 0usize;
        let mut skipped = 0usize;

        if let Some(raw) = texts.get("archive.json") {
            if let Ok(rules) = serde_json::from_str::<ArchiveRules>(raw) {
                self.rules = normalize_rules(rules);
                self.save_rules_file()?;
            }
        }
        if let Some(raw) = texts.get("boxes.json") {
            if let Ok(bf) = serde_json::from_str::<BoxesFile>(raw) {
                for mut b in bf.boxes {
                    if b.name.trim().is_empty() || !b.folder.trim().is_empty() && !Path::new(&b.folder).is_absolute() {
                        skipped += 1;
                        continue;
                    }
                    if b.id.is_empty() || self.boxes.boxes.iter().any(|x| x.id == b.id) {
                        b.id = self.new_box_id();
                    }
                    b.name = b.name.trim().chars().take(40).collect();
                    b.color = valid_color(&b.color);
                    b.opacity = b.opacity.clamp(0.3, 1.0);
                    b.window = None;
                    b.visible = true;
                    if b.created_at.is_empty() {
                        b.created_at = now_str();
                    }
                    self.boxes.boxes.push(b);
                    imported_boxes += 1;
                }
                self.save_boxes_file()?;
            }
        }
        if let Some(raw) = texts.get("moves.json") {
            if let Ok(mf) = serde_json::from_str::<MovesFile>(raw) {
                for b in mf.batches {
                    if b.id.is_empty() || self.moves.batches.iter().any(|x| x.id == b.id) {
                        skipped += 1;
                        continue;
                    }
                    self.moves.batches.push(b);
                    imported_batches += 1;
                }
                self.moves.batches.sort_by(|a, b| b.created_at.cmp(&a.created_at));
                self.moves.batches.truncate(200);
                self.save_moves_file()?;
            }
        }
        if let Some(raw) = texts.get("ai-history.json") {
            if let Ok(hf) = serde_json::from_str::<AiHistoryFile>(raw) {
                for entry in hf.entries {
                    if entry.id.is_empty() || self.ai_history.entries.iter().any(|x| x.id == entry.id) {
                        continue;
                    }
                    self.ai_history.entries.push(entry);
                }
                self.ai_history.entries.sort_by(|a, b| b.at.cmp(&a.at));
                self.ai_history.entries.truncate(100);
                self.save_ai_history_file()?;
            }
        }
        if let Some(raw) = texts.get("settings.json") {
            if let Ok(value) = serde_json::from_str::<serde_json::Value>(raw) {
                let has_ai = value.get("ai").is_some();
                if let Ok(mut imported_settings) = serde_json::from_value::<Settings>(value) {
                    if !has_ai {
                        imported_settings.ai = self.settings.ai.clone();
                    }
                    // 导出的设置不带密钥；导入时密钥为空就沿用本机已填的
                    if imported_settings.ai.api_key.trim().is_empty() {
                        imported_settings.ai.api_key = self.settings.ai.api_key.clone();
                    }
                    let _ = self.update_settings(imported_settings);
                }
            }
        }
        Ok(ImportResult {
            boxes: imported_boxes,
            batches: imported_batches,
            skipped,
        })
    }

    pub fn data_usage(&self) -> DataUsage {
        let backups = self.backup_files();
        DataUsage {
            paths: self.paths_info(),
            data_bytes: dir_size(&self.data_dir),
            backups_bytes: dir_size(&self.backups_dir()),
            backup_count: backups.len(),
            webview_bytes: dir_size(&paths::webview_dir()),
            program_bytes: dir_size(&paths::program_dir()),
            box_count: self.boxes.boxes.len(),
            batch_count: self.moves.batches.len(),
        }
    }

    #[allow(dead_code)]
    pub fn unique_target(&self, dir: &Path, name: &str) -> PathBuf {
        if !valid_file_name(name) {
            return dir.join("invalid");
        }
        unique_path(dir, name)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    static ENV_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

    fn new_store() -> (tempfile::TempDir, Store) {
        let dir = tempdir().unwrap();
        let store = Store::load_at(dir.path().to_path_buf(), Some(dir.path().to_path_buf()));
        (dir, store)
    }

    fn make_box(store: &mut Store, name: &str, folder: &Path) -> BoxDto {
        store
            .save_box(BoxInput {
                id: None,
                name: name.into(),
                color: Some("blue".into()),
                folder: Some(folder.to_string_lossy().to_string()),
                opacity: None,
                pinned: None,
                locked: None,
            })
            .unwrap()
    }

    #[test]
    fn box_crud_and_window_state() {
        let (dir, mut store) = new_store();
        let folder = dir.path().join("盒子\\工作");
        let b = make_box(&mut store, "工作", &folder);
        assert_eq!(b.name, "工作");
        assert_eq!(b.color, "blue");
        assert!(folder.is_dir());
        assert!(b.exists);
        assert_eq!(store.list_boxes().len(), 1);

        fs::write(folder.join("周报.docx"), b"x").unwrap();
        fs::write(folder.join("desktop.ini"), b"x").unwrap();
        let refreshed = store.get_box(&b.id).unwrap();
        assert_eq!(refreshed.count, 1);
        assert_eq!(refreshed.files[0].name, "周报.docx");

        // 改名、换色、换文件夹
        let folder2 = dir.path().join("盒子\\重要");
        let updated = store
            .save_box(BoxInput {
                id: Some(b.id.clone()),
                name: "重要".into(),
                color: Some("pink".into()),
                folder: Some(folder2.to_string_lossy().to_string()),
                opacity: Some(0.8),
                pinned: Some(false),
                locked: Some(true),
            })
            .unwrap();
        assert_eq!(updated.name, "重要");
        assert_eq!(updated.color, "pink");
        assert_eq!(updated.opacity, 0.8);
        assert!(!updated.pinned);
        assert!(updated.locked);
        assert!(folder2.is_dir());
        // 不传 locked 时保持原来的锁定状态，并写进 boxes.json
        let kept = store
            .save_box(BoxInput {
                id: Some(b.id.clone()),
                name: "重要".into(),
                color: None,
                folder: Some(folder2.to_string_lossy().to_string()),
                opacity: None,
                pinned: None,
                locked: None,
            })
            .unwrap();
        assert!(kept.locked);
        let reloaded = Store::load_at(store.root_dir.clone(), Some(store.data_dir.clone()));
        assert!(reloaded.get_box(&b.id).unwrap().locked);
        assert_eq!(store.list_boxes().len(), 1);

        store
            .set_box_window_state(
                &b.id,
                WindowState {
                    x: 10,
                    y: 20,
                    w: 300,
                    h: 320,
                    monitor: "DISPLAY1".into(),
                    scale: 1.25,
                },
            )
            .unwrap();
        assert_eq!(store.get_box(&b.id).unwrap().window.unwrap().x, 10);

        store.set_box_visible(&b.id, false).unwrap();
        assert!(!store.any_box_visible());
        store.set_all_boxes_visible(true).unwrap();
        assert!(store.any_box_visible());

        // 删盒子不删文件
        fs::write(folder2.join("重要资料.txt"), b"keep").unwrap();
        store.delete_box(&b.id).unwrap();
        assert!(store.list_boxes().is_empty());
        assert!(folder2.join("重要资料.txt").is_file());
    }

    #[test]
    fn box_name_required_and_folder_absolute() {
        let (_dir, mut store) = new_store();
        assert!(store
            .save_box(BoxInput {
                id: None,
                name: "  ".into(),
                color: None,
                folder: Some("/tmp/x".into()),
                opacity: None,
                pinned: None,
                locked: None,
            })
            .is_err());
        let err = store.save_box(BoxInput {
            id: None,
            name: "相对".into(),
            color: None,
            folder: Some("relative/folder".into()),
            opacity: None,
            pinned: None,
            locked: None,
        });
        assert!(err.is_err());
    }

    #[test]
    fn drop_files_to_box_moves_conflict_renames_and_undo() {
        let (dir, mut store) = new_store();
        let desktop = dir.path().join("Desktop");
        let box_folder = desktop.join("工作");
        fs::create_dir_all(&desktop).unwrap();
        fs::create_dir_all(&box_folder).unwrap();
        fs::write(box_folder.join("报告.docx"), b"old").unwrap();
        let src = desktop.join("报告.docx");
        fs::write(&src, b"new").unwrap();
        let folder_src = desktop.join("项目文件夹");
        fs::create_dir_all(&folder_src).unwrap();
        let other = desktop.join("照片.png");
        fs::write(&other, b"png").unwrap();

        let b = make_box(&mut store, "工作", &box_folder);
        let batch = store
            .drop_to_box(
                &b.id,
                &[
                    src.to_string_lossy().to_string(),
                    folder_src.to_string_lossy().to_string(),
                    other.to_string_lossy().to_string(),
                    box_folder.join("报告.docx").to_string_lossy().to_string(),
                ],
            )
            .unwrap();
        assert_eq!(batch.kind, "drop");
        assert_eq!(batch.moved_count(), 2);
        assert!(!src.exists());
        assert_eq!(fs::read(box_folder.join("报告 (1).docx")).unwrap(), b"new");
        assert_eq!(fs::read(box_folder.join("报告.docx")).unwrap(), b"old");
        assert!(box_folder.join("照片.png").is_file());
        // 文件夹跳过、已在盒子里跳过
        assert!(batch.items.iter().any(|i| i.status == "skipped" && i.message.contains("文件夹")));
        assert!(batch.items.iter().any(|i| i.status == "skipped" && i.message == "已经在盒子里"));
        assert_eq!(store.list_batches().len(), 1);

        // 撤销：文件回到桌面
        let res = store.undo_batch(&batch.id).unwrap();
        assert_eq!(res.restored, 2);
        assert!(src.is_file());
        assert!(other.is_file());
        assert!(!box_folder.join("照片.png").exists());
        assert_eq!(fs::read(box_folder.join("报告.docx")).unwrap(), b"old");
        assert_eq!(store.list_batches()[0].undone_count(), 2);
        assert!(store.undo_batch(&batch.id).is_err());
        assert!(store.undo_last().is_err());
    }

    #[test]
    fn archive_execute_and_undo_restores_all() {
        let (dir, mut store) = new_store();
        let desktop = dir.path().join("Desktop");
        let public = dir.path().join("PublicDesktop");
        fs::create_dir_all(&desktop).unwrap();
        fs::create_dir_all(&public).unwrap();
        let files = ["报告.docx", "照片.png", "资料.zip", "setup.exe", "音乐.mp3", "微信.lnk", "说明.txt"];
        for f in files {
            fs::write(desktop.join(f), f.as_bytes()).unwrap();
        }
        fs::write(public.join("公共文档.pdf"), b"pdf").unwrap();
        fs::write(desktop.join("desktop.ini"), b"sys").unwrap();
        fs::create_dir_all(desktop.join("不动的文件夹")).unwrap();
        fs::write(desktop.join("不动的文件夹").join("内部.txt"), b"x").unwrap();

        // 关掉按时间，避免测试运行时文件年龄影响
        let mut rules = store.rules();
        rules.by_time = false;
        rules.include_public = true;
        store.save_rules(rules).unwrap();

        let preview = plan_archive(&store.rules, &desktop, Some(&public), "rename", Local::now());
        assert_eq!(preview.items.len(), 8);
        let batch = store.execute_archive(preview.items.clone()).unwrap();
        assert_eq!(batch.moved_count(), 8);
        assert!(desktop.join("整理").join("文档").join("报告.docx").is_file());
        assert!(desktop.join("整理").join("文档").join("说明.txt").is_file());
        assert!(desktop.join("整理").join("图片").join("照片.png").is_file());
        assert!(desktop.join("整理").join("压缩包").join("资料.zip").is_file());
        assert!(desktop.join("整理").join("安装包").join("setup.exe").is_file());
        assert!(desktop.join("整理").join("音视频").join("音乐.mp3").is_file());
        assert!(desktop.join("整理").join("其他").join("微信.lnk").is_file());
        assert!(desktop.join("整理").join("文档").join("公共文档.pdf").is_file());
        // 系统文件和文件夹没动
        assert!(desktop.join("desktop.ini").is_file());
        assert!(desktop.join("不动的文件夹").join("内部.txt").is_file());
        // 桌面上原来 7 个文件都不在了
        for f in files {
            assert!(!desktop.join(f).exists(), "{f} 应该被移走");
        }

        let res = store.undo_last().unwrap();
        assert_eq!(res.restored, 8);
        assert!(res.skipped.is_empty());
        for f in files {
            assert!(desktop.join(f).is_file(), "{f} 应该还原");
        }
        assert!(public.join("公共文档.pdf").is_file());
        // 撤销后第二批不能再撤销
        assert!(store.undo_last().is_err());
    }

    #[test]
    fn undo_skips_when_original_position_occupied() {
        let (dir, mut store) = new_store();
        let desktop = dir.path().join("Desktop");
        let box_folder = desktop.join("工作");
        fs::create_dir_all(&desktop).unwrap();
        fs::create_dir_all(&box_folder).unwrap();
        let a = desktop.join("a.txt");
        let b = desktop.join("b.txt");
        fs::write(&a, b"a").unwrap();
        fs::write(&b, b"b").unwrap();
        let bx = make_box(&mut store, "工作", &box_folder);
        let batch = store
            .drop_to_box(
                &bx.id,
                &[a.to_string_lossy().to_string(), b.to_string_lossy().to_string()],
            )
            .unwrap();
        assert_eq!(batch.moved_count(), 2);
        // 原位被新文件占用
        fs::write(&a, b"new file occupies").unwrap();
        let res = store.undo_batch(&batch.id).unwrap();
        assert_eq!(res.restored, 1);
        assert_eq!(res.skipped.len(), 1);
        assert_eq!(res.skipped[0].reason, "原位置已有同名文件");
        assert!(b.is_file());
        assert_eq!(fs::read(&a).unwrap(), b"new file occupies");
        assert!(box_folder.join("a.txt").is_file());
        // 剩下那项原位仍被占用：再次撤销仍跳过，文件留在盒子里
        let res2 = store.undo_batch(&batch.id).unwrap();
        assert_eq!(res2.restored, 0);
        assert_eq!(res2.skipped.len(), 1);
        assert_eq!(fs::read(&a).unwrap(), b"new file occupies");
        assert!(box_folder.join("a.txt").is_file());
        // 清理占用后可以重试
        fs::remove_file(&a).unwrap();
        let res3 = store.undo_batch(&batch.id).unwrap();
        assert_eq!(res3.restored, 1);
        assert_eq!(fs::read(&a).unwrap(), b"a");
        assert!(!box_folder.join("a.txt").exists());
    }

    #[test]
    fn undo_last_picks_latest_batch_only() {
        let (dir, mut store) = new_store();
        let desktop = dir.path().join("Desktop");
        let f1 = desktop.join("一.txt");
        let f2 = desktop.join("二.txt");
        fs::create_dir_all(&desktop).unwrap();
        fs::write(&f1, b"1").unwrap();
        fs::write(&f2, b"2").unwrap();
        let box_folder = desktop.join("盒子");
        let bx = make_box(&mut store, "盒子", &box_folder);
        let b1 = store
            .drop_to_box(&bx.id, &[f1.to_string_lossy().to_string()])
            .unwrap();
        let b2 = store
            .drop_to_box(&bx.id, &[f2.to_string_lossy().to_string()])
            .unwrap();
        assert_eq!(store.list_batches()[0].id, b2.id);
        let r = store.undo_last().unwrap();
        assert_eq!(r.restored, 1);
        assert!(f2.is_file());
        assert!(!f1.exists());
        let r2 = store.undo_last().unwrap();
        assert_eq!(r2.restored, 1);
        assert!(f1.is_file());
        assert_eq!(r2.batch.id, b1.id);
    }

    #[test]
    fn archive_execute_rejects_empty_and_bad_dst() {
        let (_dir, mut store) = new_store();
        assert!(store.execute_archive(vec![]).is_err());
        let bad = vec![ArchiveItem {
            src: "/tmp/a.txt".into(),
            dst: "relative/a.txt".into(),
            name: "a.txt".into(),
            category: "文档".into(),
            size: 0,
            modified: String::new(),
            age_days: 0,
            renamed: false,
            from_public: false,
            source_dir: String::new(),
            overwrite: false,
            conflict_skip: false,
            hash: String::new(),
        }];
        assert!(store.execute_archive(bad).is_err());
    }

    #[test]
    fn drop_and_archive_follow_conflict_policy() {
        let (dir, mut store) = new_store();
        let desktop = dir.path().join("Desktop");
        let box_folder = desktop.join("工作");
        fs::create_dir_all(&desktop).unwrap();
        fs::create_dir_all(&box_folder).unwrap();
        fs::write(box_folder.join("a.txt"), b"old").unwrap();
        fs::write(desktop.join("a.txt"), b"new").unwrap();
        let b = make_box(&mut store, "工作", &box_folder);

        // skip：目标已存在时跳过，两边文件都不动
        store
            .update_settings(Settings {
                conflict_policy: "skip".into(),
                ..Default::default()
            })
            .unwrap();
        let batch = store
            .drop_to_box(&b.id, &[desktop.join("a.txt").to_string_lossy().to_string()])
            .unwrap();
        assert_eq!(batch.moved_count(), 0);
        assert!(batch.items.iter().any(|i| i.status == "skipped" && i.message.contains("目标已存在")));
        assert_eq!(fs::read(box_folder.join("a.txt")).unwrap(), b"old");
        assert_eq!(fs::read(desktop.join("a.txt")).unwrap(), b"new");

        // overwrite：覆盖目标，源文件移走
        store
            .update_settings(Settings {
                conflict_policy: "overwrite".into(),
                ..Default::default()
            })
            .unwrap();
        let batch = store
            .drop_to_box(&b.id, &[desktop.join("a.txt").to_string_lossy().to_string()])
            .unwrap();
        assert_eq!(batch.moved_count(), 1);
        assert_eq!(batch.items[0].message, "已覆盖目标位置同名文件");
        assert_eq!(fs::read(box_folder.join("a.txt")).unwrap(), b"new");
        assert!(!desktop.join("a.txt").exists());

        // 归档也遵循：skip 跳过、overwrite 覆盖
        let public = dir.path().join("PublicDesktop");
        fs::create_dir_all(&public).unwrap();
        fs::write(desktop.join("报告.docx"), b"desk-new").unwrap();
        fs::create_dir_all(desktop.join("整理").join("文档")).unwrap();
        fs::write(desktop.join("整理").join("文档").join("报告.docx"), b"target-old").unwrap();
        let mut rules = store.rules();
        rules.by_time = false;
        rules.include_public = false;
        store.save_rules(rules).unwrap();

        store
            .update_settings(Settings {
                conflict_policy: "skip".into(),
                ..Default::default()
            })
            .unwrap();
        let preview = plan_archive(&store.rules, &desktop, Some(&public), &store.settings.conflict_policy, Local::now());
        let item = preview.items.iter().find(|i| i.name == "报告.docx").unwrap();
        assert!(item.conflict_skip);
        let batch = store.execute_archive(vec![item.clone()]).unwrap();
        assert_eq!(batch.moved_count(), 0);
        assert_eq!(
            fs::read(desktop.join("整理").join("文档").join("报告.docx")).unwrap(),
            b"target-old"
        );
        assert!(desktop.join("报告.docx").is_file());

        store
            .update_settings(Settings {
                conflict_policy: "overwrite".into(),
                ..Default::default()
            })
            .unwrap();
        let preview = plan_archive(&store.rules, &desktop, Some(&public), &store.settings.conflict_policy, Local::now());
        let item = preview.items.iter().find(|i| i.name == "报告.docx").unwrap();
        assert!(item.overwrite);
        let batch = store.execute_archive(vec![item.clone()]).unwrap();
        assert_eq!(batch.moved_count(), 1);
        assert_eq!(
            fs::read(desktop.join("整理").join("文档").join("报告.docx")).unwrap(),
            b"desk-new"
        );
        assert!(!desktop.join("报告.docx").exists());
    }

    #[test]
    fn layouts_normalized_and_limited() {
        let (_dir, mut store) = new_store();
        let mut plans: Vec<LayoutPlan> = Vec::new();
        for i in 0..7 {
            plans.push(LayoutPlan {
                name: format!("布局{i}"),
                boxes: vec![LayoutBox {
                    name: format!("文档 {i}"),
                    x: 999999,
                    y: -999999,
                    w: 5,
                    h: 9000,
                }],
            });
        }
        // 重名覆盖、空名与空布局丢弃
        plans.push(LayoutPlan { name: "布局0".into(), boxes: vec![LayoutBox { name: "文档".into(), x: 10, y: 20, w: 320, h: 400 }] });
        plans.push(LayoutPlan { name: "  ".into(), boxes: vec![LayoutBox { name: "x".into(), x: 0, y: 0, w: 200, h: 200 }] });
        plans.push(LayoutPlan { name: "空".into(), boxes: Vec::new() });
        let saved = store
            .update_settings(Settings { layouts: plans, auto_archive_preview: true, ..Default::default() })
            .unwrap();
        assert!(saved.auto_archive_preview);
        assert_eq!(saved.layouts.len(), 5);
        assert_eq!(saved.layouts[0].name, "布局0");
        // 重名布局被后一条覆盖
        let b0 = &saved.layouts[0].boxes[0];
        assert_eq!(b0.name, "文档");
        assert_eq!(b0.x, 10);
        assert_eq!(b0.y, 20);
        assert_eq!(b0.w, 320);
        assert_eq!(b0.h, 400);
        // 其余盒子的坐标与尺寸被夹取到合理范围
        let b1 = &saved.layouts[1].boxes[0];
        assert_eq!(b1.x, 20_000);
        assert_eq!(b1.y, -20_000);
        assert_eq!(b1.w, 100);
        assert_eq!(b1.h, 4000);
        assert!(saved.layouts.iter().all(|p| !p.name.trim().is_empty() && !p.boxes.is_empty()));
    }

    #[test]
    fn apply_layout_moves_boxes_by_name() {
        let (dir, mut store) = new_store();
        let f1 = dir.path().join("盒子\\文档");
        let f2 = dir.path().join("盒子\\下载");
        let b1 = make_box(&mut store, "文档", &f1);
        let b2 = make_box(&mut store, "下载", &f2);
        store
            .set_box_window_state(
                &b1.id,
                WindowState { x: 1, y: 2, w: 280, h: 320, monitor: "主屏".into(), scale: 1.25 },
            )
            .unwrap();
        let moved = store.apply_layout(&LayoutPlan {
            name: "工作".into(),
            boxes: vec![
                LayoutBox { name: "文档".into(), x: 100, y: 120, w: 360, h: 420 },
                LayoutBox { name: "下载".into(), x: 500, y: 600, w: 50, h: 99999 },
                LayoutBox { name: "不存在的盒子".into(), x: 0, y: 0, w: 200, h: 200 },
            ],
        });
        assert_eq!(moved.len(), 2);
        assert_eq!(moved[0].0, b1.id);
        assert_eq!(moved[1].0, b2.id);
        let list = store.list_boxes();
        let w1 = list.iter().find(|b| b.id == b1.id).unwrap().window.clone().unwrap();
        assert_eq!((w1.x, w1.y, w1.w, w1.h), (100, 120, 360, 420));
        // 显示器信息沿用原来的
        assert_eq!(w1.monitor, "主屏");
        assert_eq!(w1.scale, 1.25);
        let w2 = list.iter().find(|b| b.id == b2.id).unwrap().window.clone().unwrap();
        // 尺寸夹取到 100..4000 与 80..4000
        assert_eq!((w2.w, w2.h), (100, 4000));
        // 布局里没有的盒子不动
        store.set_box_window_state(&b2.id, WindowState { x: 7, y: 8, w: 200, h: 200, monitor: String::new(), scale: 1.0 }).unwrap();
        let moved2 = store.apply_layout(&LayoutPlan { name: "空".into(), boxes: Vec::new() });
        assert!(moved2.is_empty());
        let w2b = store.list_boxes().into_iter().find(|b| b.id == b2.id).unwrap().window.unwrap();
        assert_eq!((w2b.x, w2b.y), (7, 8));
    }

    #[test]
    fn move_duplicates_to_folder_and_undo() {
        let _guard = ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let (dir, mut store) = new_store();
        let desktop = dir.path().join("Desktop2");
        let public = dir.path().join("PublicDesktop2");
        fs::create_dir_all(&desktop).unwrap();
        fs::create_dir_all(&public).unwrap();
        let a = desktop.join("海报-副本.png");
        let b = desktop.join("海报.png");
        fs::write(&a, b"same").unwrap();
        fs::write(&b, b"same").unwrap();
        std::env::set_var("DESKTIDY_DESKTOP_DIR", &desktop);
        std::env::set_var("DESKTIDY_PUBLIC_DESKTOP_DIR", &public);
        let batch = store
            .move_duplicates(&[DuplicateMove { src: a.to_string_lossy().to_string() }])
            .unwrap();
        assert_eq!(batch.kind, "duplicates");
        assert_eq!(batch.moved_count(), 1);
        let dest = desktop.join("_重复项");
        assert!(dest.join("海报-副本.png").is_file());
        assert!(!a.exists());
        assert!(b.is_file());
        // 撤销后移回桌面
        let res = store.undo_batch(&batch.id).unwrap();
        assert_eq!(res.restored, 1);
        assert!(a.is_file());
        // 桌面外的文件跳过
        let outside = dir.path().join("外面.txt");
        fs::write(&outside, b"x").unwrap();
        let batch2 = store
            .move_duplicates(&[DuplicateMove { src: outside.to_string_lossy().to_string() }])
            .unwrap();
        assert_eq!(batch2.moved_count(), 0);
        assert!(outside.is_file());
    }

    #[test]
    fn move_broken_shortcuts_only_moves_and_is_undoable() {
        let _guard = ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let (dir, mut store) = new_store();
        let desktop = dir.path().join("Desktop");
        let public = dir.path().join("PublicDesktop");
        fs::create_dir_all(&desktop).unwrap();
        fs::create_dir_all(&public).unwrap();
        let lnk = desktop.join("旧版工具.lnk");
        fs::write(&lnk, b"lnk").unwrap();
        let url = public.join("旧网页.url");
        fs::write(&url, b"[InternetShortcut]\nURL=file:///C:/not/exist.html\n").unwrap();
        let normal = desktop.join("正常.txt");
        fs::write(&normal, b"keep").unwrap();

        // 桌面路径在测试里用环境变量指到临时目录
        std::env::set_var("DESKTIDY_DESKTOP_DIR", &desktop);
        std::env::set_var("DESKTIDY_PUBLIC_DESKTOP_DIR", &public);
        let items = vec![
            BrokenShortcut {
                name: "旧版工具.lnk".into(),
                path: lnk.to_string_lossy().to_string(),
                target: "C:\\Program Files\\旧版工具\\tool.exe".into(),
            },
            BrokenShortcut {
                name: "旧网页.url".into(),
                path: url.to_string_lossy().to_string(),
                target: "C:\\not\\exist.html".into(),
            },
            // 非快捷方式不移动
            BrokenShortcut {
                name: "正常.txt".into(),
                path: normal.to_string_lossy().to_string(),
                target: "x".into(),
            },
        ];
        let batch = store.move_broken_shortcuts(&items).unwrap();
        assert_eq!(batch.kind, "shortcuts");
        assert_eq!(batch.moved_count(), 2);
        let dest = desktop.join("_失效快捷方式");
        assert!(dest.join("旧版工具.lnk").is_file());
        assert!(dest.join("旧网页.url").is_file());
        assert!(!lnk.exists());
        assert!(!url.exists());
        assert!(normal.is_file());
        assert!(batch.items.iter().any(|i| i.status == "skipped"));

        // 撤销：移回原位置
        let res = store.undo_batch(&batch.id).unwrap();
        assert_eq!(res.restored, 2);
        assert!(lnk.is_file());
        assert!(url.is_file());
        assert!(!dest.join("旧版工具.lnk").exists());

        std::env::remove_var("DESKTIDY_DESKTOP_DIR");
        std::env::remove_var("DESKTIDY_PUBLIC_DESKTOP_DIR");
    }

    #[test]
    fn auto_archive_settings_and_mark() {
        let (_dir, mut store) = new_store();
        // 默认关闭、时间 21:00、策略 rename
        assert!(!store.settings.auto_archive_enabled);
        assert_eq!(store.settings.auto_archive_time, "21:00");
        assert_eq!(store.settings.conflict_policy, "rename");
        // 时间格式不对报错
        assert!(store
            .update_settings(Settings {
                auto_archive_time: "25:00".into(),
                ..Default::default()
            })
            .is_err());
        let saved = store
            .update_settings(Settings {
                auto_archive_enabled: true,
                auto_archive_time: "22:30".into(),
                conflict_policy: "skip".into(),
                ..Default::default()
            })
            .unwrap();
        assert!(saved.auto_archive_enabled);
        assert_eq!(saved.auto_archive_time, "22:30");
        assert_eq!(saved.conflict_policy, "skip");
        // 标记执行时间后，保存设置不会把它冲掉
        store.mark_auto_archive("2027-01-01T22:30:00+08:00").unwrap();
        let saved2 = store
            .update_settings(Settings {
                auto_archive_enabled: true,
                auto_archive_time: "22:30".into(),
                ..Default::default()
            })
            .unwrap();
        assert_eq!(saved2.last_auto_archive.as_deref(), Some("2027-01-01T22:30:00+08:00"));
    }

    #[test]
    fn rules_save_normalizes() {
        let (_dir, mut store) = new_store();
        let mut r = store.rules();
        r.older_days = 0;
        r.older_folder = "旧".into();
        r.by_time = false;
        let saved = store.save_rules(r).unwrap();
        assert_eq!(saved.older_days, 0);
        assert!(!saved.by_time);
        let reloaded = Store::load_at(store.root_dir.clone(), Some(store.data_dir.clone()));
        assert!(!reloaded.rules.by_time);
        assert_eq!(reloaded.rules.older_folder, "旧");
    }

    #[test]
    fn backup_rotation_and_export_import() {
        let (dir, mut store) = new_store();
        let box_folder = dir.path().join("盒子\\工作");
        make_box(&mut store, "工作", &box_folder);
        store.update_settings(Settings { backup_keep: 2, ..Default::default() }).unwrap();
        let p1 = store.create_backup().unwrap();
        std::thread::sleep(std::time::Duration::from_millis(5));
        let p2 = store.create_backup().unwrap();
        std::thread::sleep(std::time::Duration::from_millis(5));
        let p3 = store.create_backup().unwrap();
        assert!(!p1.exists());
        assert!(p2.exists() && p3.exists());
        assert_eq!(store.backup_files().len(), 2);

        let export = dir.path().join("export.zip");
        store.export_zip(&export).unwrap();
        let dir2 = tempdir().unwrap();
        let mut store2 = Store::load_at(dir2.path().to_path_buf(), Some(dir2.path().to_path_buf()));
        let res = store2.import_path(&export).unwrap();
        assert_eq!(res.boxes, 1);
        assert_eq!(store2.list_boxes().len(), 1);
        assert_eq!(store2.list_boxes()[0].name, "工作");
        // 再导一次会换新 id，不覆盖
        let res2 = store2.import_path(&export).unwrap();
        assert_eq!(res2.boxes, 1);
        assert_eq!(store2.list_boxes().len(), 2);
        assert_ne!(store2.list_boxes()[0].id, store2.list_boxes()[1].id);

        store2.clear_backups().unwrap();
        assert_eq!(store2.backup_files().len(), 0);
    }

    #[test]
    fn set_data_dir_moves_files() {
        let (dir, mut store) = new_store();
        let box_folder = dir.path().join("盒子\\工作");
        make_box(&mut store, "工作", &box_folder);
        let target = dir.path().join("新数据目录");
        let s = store.set_data_dir(&target.to_string_lossy()).unwrap();
        assert_eq!(s.data_dir, target.to_string_lossy().to_string());
        assert!(target.join("boxes.json").is_file());
        assert!(store.list_boxes().len() == 1);
        // 非空目录拒绝
        let target2 = dir.path().join("非空");
        fs::create_dir_all(&target2).unwrap();
        fs::write(target2.join("x.txt"), b"x").unwrap();
        assert!(store.set_data_dir(&target2.to_string_lossy()).is_err());
        // 相对路径拒绝
        assert!(store.set_data_dir("relative").is_err());
    }

    #[test]
    fn data_usage_counts() {
        let (dir, mut store) = new_store();
        let box_folder = dir.path().join("盒子\\工作");
        make_box(&mut store, "工作", &box_folder);
        let u = store.data_usage();
        assert_eq!(u.box_count, 1);
        assert_eq!(u.batch_count, 0);
        assert!(u.data_bytes > 0);
        assert_eq!(u.paths.data_dir, store.data_dir.to_string_lossy().to_string());
    }

    fn read_zip_json(path: &Path, name: &str) -> serde_json::Value {
        let file = fs::File::open(path).unwrap();
        let mut archive = zip::ZipArchive::new(file).unwrap();
        let mut f = archive.by_name(name).unwrap();
        let mut s = String::new();
        f.read_to_string(&mut s).unwrap();
        serde_json::from_str(&s).unwrap()
    }

    #[test]
    fn ai_settings_normalized_and_export_masks_key() {
        let (dir, mut store) = new_store();
        let saved = store
            .update_settings(Settings {
                ai: AiSettings {
                    enabled: true,
                    mode: "precise".into(),
                    base_url: " https://example.com/v1/ ".into(),
                    model: " custom ".into(),
                    api_key: " sk-secret ".into(),
                },
                ..Default::default()
            })
            .unwrap();
        assert_eq!(saved.ai.mode, "precise");
        assert_eq!(saved.ai.base_url, "https://example.com/v1");
        assert_eq!(saved.ai.model, "custom");
        assert_eq!(saved.ai.api_key, "sk-secret");

        assert!(store
            .update_settings(Settings {
                ai: AiSettings {
                    base_url: "ftp://x".into(),
                    ..Default::default()
                },
                ..Default::default()
            })
            .is_err());
        // 明文 http 只允许本机调试，其他 http:// 地址拒绝
        let err = store
            .update_settings(Settings {
                ai: AiSettings {
                    base_url: "http://example.com/v1".into(),
                    ..Default::default()
                },
                ..Default::default()
            })
            .unwrap_err();
        assert_eq!(err, "接口地址需使用 https://（本机调试可用 http://localhost 或 http://127.0.0.1）");
        assert!(store
            .update_settings(Settings {
                ai: AiSettings {
                    base_url: "http://localhost.evil.com/v1".into(),
                    ..Default::default()
                },
                ..Default::default()
            })
            .is_err());
        assert!(store
            .update_settings(Settings {
                ai: AiSettings {
                    base_url: "http://127.0.0.10/v1".into(),
                    ..Default::default()
                },
                ..Default::default()
            })
            .is_err());
        for ok in ["http://localhost:8080/v1", "http://127.0.0.1:8000", "https://api.example.com/v1"] {
            let saved = store
                .update_settings(Settings {
                    ai: AiSettings {
                        base_url: ok.into(),
                        ..Default::default()
                    },
                    ..Default::default()
                })
                .unwrap();
            assert_eq!(saved.ai.base_url, ok);
        }
        assert!(store
            .update_settings(Settings {
                ai: AiSettings {
                    model: "m".repeat(61),
                    ..Default::default()
                },
                ..Default::default()
            })
            .is_err());
        let fallback = store
            .update_settings(Settings {
                ai: AiSettings {
                    mode: "weird".into(),
                    ..Default::default()
                },
                ..Default::default()
            })
            .unwrap();
        assert_eq!(fallback.ai.mode, "standard");

        // 备份和导出都保留 ai.mode，但不带 api_key
        let saved = store
            .update_settings(Settings {
                ai: AiSettings {
                    enabled: true,
                    mode: "precise".into(),
                    base_url: "https://example.com/v1".into(),
                    model: "custom".into(),
                    api_key: "sk-secret".into(),
                },
                ..Default::default()
            })
            .unwrap();
        assert_eq!(saved.ai.api_key, "sk-secret");
        let backup = store.create_backup().unwrap();
        let backup_settings = read_zip_json(&backup, "settings.json");
        assert_eq!(backup_settings["ai"]["mode"], "precise");
        assert_eq!(backup_settings["ai"]["api_key"], "");

        let export = dir.path().join("export-ai.zip");
        store.export_zip(&export).unwrap();
        let export_settings = read_zip_json(&export, "settings.json");
        assert_eq!(export_settings["ai"]["mode"], "precise");
        assert_eq!(export_settings["ai"]["api_key"], "");

        // 导入：恢复 ai.mode，密钥沿用本机已填的
        let dir2 = tempdir().unwrap();
        let mut store2 = Store::load_at(dir2.path().to_path_buf(), Some(dir2.path().to_path_buf()));
        store2
            .update_settings(Settings {
                ai: AiSettings {
                    api_key: "local-key".into(),
                    ..Default::default()
                },
                ..Default::default()
            })
            .unwrap();
        store2.import_path(&export).unwrap();
        assert_eq!(store2.settings.ai.mode, "precise");
        assert_eq!(store2.settings.ai.api_key, "local-key");
    }
}
