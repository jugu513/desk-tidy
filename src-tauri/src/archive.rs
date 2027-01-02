use crate::models::*;
use crate::mover::{fmt_time, is_system_file, normalize_policy, path_key, sanitize_folder_name, unique_path_with};
use chrono::{DateTime, Local, NaiveTime};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

pub const MB: f64 = 1024.0 * 1024.0;

/// 归档目标根目录：留空 = 桌面\整理；相对路径按桌面解析。
pub fn target_root_of(rules: &ArchiveRules, desktop: &Path) -> PathBuf {
    let t = rules.target_root.trim();
    if t.is_empty() {
        desktop.join("整理")
    } else {
        let p = PathBuf::from(t);
        if p.is_absolute() {
            p
        } else {
            desktop.join(p)
        }
    }
}

fn display_name(c: &CategoryRule) -> String {
    let n = c.name.trim();
    if n.is_empty() {
        c.key.clone()
    } else {
        n.to_string()
    }
}

fn folder_of(c: &CategoryRule) -> String {
    let f = if c.folder.trim().is_empty() { c.name.trim() } else { c.folder.trim() };
    sanitize_folder_name(f, &sanitize_folder_name(&c.key, "其他"))
}

fn dir_key(p: &Path) -> String {
    let canonical = fs::canonicalize(p).unwrap_or_else(|_| p.to_path_buf());
    canonical.to_string_lossy().trim_end_matches(['\\', '/']).to_lowercase()
}

fn keywords_of(c: &CategoryRule) -> Vec<&str> {
    c.keywords.iter().map(|k| k.trim()).filter(|k| !k.is_empty()).collect()
}

/// 规则是否设置了扩展名以外的条件
fn has_conditions(c: &CategoryRule) -> bool {
    !keywords_of(c).is_empty()
        || !c.regex.trim().is_empty()
        || c.min_size_mb.is_some()
        || c.max_size_mb.is_some()
        || c.older_than_days.is_some()
}

/// 正则匹配，忽略大小写；无效正则按不匹配处理，不报错
fn regex_matches(pattern: &str, name: &str) -> bool {
    let p = pattern.trim();
    if p.is_empty() {
        return true;
    }
    match regex::RegexBuilder::new(p).case_insensitive(true).build() {
        Ok(re) => re.is_match(name),
        Err(_) => false,
    }
}

/// 单条分类规则是否匹配这个文件。扩展名和所有已设置的条件都要满足。
pub fn rule_matches(c: &CategoryRule, name: &str, size: u64, age_days: i64) -> bool {
    let exts_empty = c.exts.is_empty();
    let cond = has_conditions(c);
    if exts_empty && !cond {
        return false;
    }
    if !exts_empty {
        let ext = Path::new(name)
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_lowercase();
        if ext.is_empty() {
            return false;
        }
        if !c
            .exts
            .iter()
            .any(|e| e.trim().trim_start_matches('.').eq_ignore_ascii_case(&ext))
        {
            return false;
        }
    }
    let keywords = keywords_of(c);
    if !keywords.is_empty() {
        let lower = name.to_lowercase();
        if !keywords.iter().any(|k| lower.contains(&k.to_lowercase())) {
            return false;
        }
    }
    if !regex_matches(&c.regex, name) {
        return false;
    }
    let size_mb = size as f64 / MB;
    if let Some(min) = c.min_size_mb {
        if size_mb < min {
            return false;
        }
    }
    if let Some(max) = c.max_size_mb {
        if size_mb > max {
            return false;
        }
    }
    if let Some(days) = c.older_than_days {
        if age_days < days as i64 {
            return false;
        }
    }
    true
}

/// 按规则决定一个文件去哪：返回 (分类显示名, 目标文件夹名)。不匹配返回 None。
pub fn classify(rules: &ArchiveRules, name: &str, size: u64, age_days: i64) -> Option<(String, String)> {
    if rules.by_time && age_days >= rules.older_days as i64 {
        let folder = sanitize_folder_name(&rules.older_folder, "归档");
        return Some(("归档".to_string(), folder));
    }
    if !rules.by_ext {
        return None;
    }
    for c in &rules.categories {
        if !c.enabled || c.key == "other" {
            continue;
        }
        if rule_matches(c, name, size, age_days) {
            return Some((display_name(c), folder_of(c)));
        }
    }
    rules
        .categories
        .iter()
        .find(|c| c.key == "other" && c.enabled)
        .map(|c| (display_name(c), folder_of(c)))
}

/// 扫描桌面、公共桌面和额外来源目录，算出将移动哪些文件。只读，不动文件。
pub fn plan_archive(
    rules: &ArchiveRules,
    desktop: &Path,
    public: Option<&Path>,
    conflict_policy: &str,
    now: DateTime<Local>,
) -> ArchivePreview {
    let policy = normalize_policy(conflict_policy).to_string();
    let target_root = target_root_of(rules, desktop);
    let mut items: Vec<ArchiveItem> = Vec::new();
    let mut skipped: Vec<SkippedItem> = Vec::new();
    let mut reserved: HashSet<String> = HashSet::new();

    let extra_paths: Vec<PathBuf> = rules
        .extra_dirs
        .iter()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
        .collect();

    let mut dirs: Vec<(&Path, bool)> = vec![(desktop, false)];
    let mut seen: Vec<String> = vec![dir_key(desktop)];
    if rules.include_public {
        if let Some(p) = public {
            let k = dir_key(p);
            if p != desktop && !seen.contains(&k) {
                seen.push(k);
                dirs.push((p, true));
            }
        }
    }
    for p in extra_paths.iter() {
        if !p.is_dir() {
            continue;
        }
        let k = dir_key(p);
        if seen.contains(&k) {
            continue;
        }
        seen.push(k);
        dirs.push((p.as_path(), false));
    }

    for (dir, from_public) in dirs {
        if !dir.is_dir() {
            continue;
        }
        let mut entries: Vec<fs::DirEntry> = fs::read_dir(dir).map(|rd| rd.flatten().collect()).unwrap_or_default();
        entries.sort_by_key(|e| e.file_name().to_string_lossy().to_lowercase());
        let source_dir = dir.to_string_lossy().to_string();
        for entry in entries {
            let name = entry.file_name().to_string_lossy().to_string();
            let path = entry.path();
            let path_str = path.to_string_lossy().to_string();
            if is_system_file(&name) {
                skipped.push(SkippedItem {
                    name,
                    path: path_str,
                    reason: "系统文件".into(),
                });
                continue;
            }
            let Ok(meta) = fs::metadata(&path) else {
                skipped.push(SkippedItem {
                    name,
                    path: path_str,
                    reason: "读取失败".into(),
                });
                continue;
            };
            if meta.is_dir() {
                skipped.push(SkippedItem {
                    name,
                    path: path_str,
                    reason: "文件夹".into(),
                });
                continue;
            }
            if path.starts_with(&target_root) {
                continue;
            }
            let modified: DateTime<Local> = meta.modified().map(|t| t.into()).unwrap_or(now);
            let age_days = (now - modified).num_days().max(0);
            let size = meta.len();
            let Some((category, folder)) = classify(rules, &name, size, age_days) else {
                skipped.push(SkippedItem {
                    name,
                    path: path_str,
                    reason: "没有匹配的规则".into(),
                });
                continue;
            };
            let folder_dir = target_root.join(&folder);
            let base_dst = folder_dir.join(&name);
            let conflict = base_dst.exists() || reserved.contains(&path_key(&base_dst));
            let mut overwrite = false;
            let mut conflict_skip = false;
            let (dst, renamed) = match policy.as_str() {
                "skip" if conflict => {
                    conflict_skip = true;
                    reserved.insert(path_key(&base_dst));
                    (base_dst, false)
                }
                "overwrite" if conflict => {
                    overwrite = true;
                    reserved.insert(path_key(&base_dst));
                    (base_dst, false)
                }
                _ => unique_path_with(&folder_dir, &name, &mut reserved),
            };
            items.push(ArchiveItem {
                src: path_str,
                dst: dst.to_string_lossy().to_string(),
                name,
                category,
                size,
                modified: fmt_time(modified),
                age_days,
                renamed,
                from_public,
                source_dir: source_dir.clone(),
                overwrite,
                conflict_skip,
                hash: String::new(),
            });
        }
    }

    ArchivePreview {
        items,
        skipped,
        target_root: target_root.to_string_lossy().to_string(),
        desktop_dir: desktop.to_string_lossy().to_string(),
        public_dir: public.map(|p| p.to_string_lossy().to_string()).unwrap_or_default(),
        conflict_policy: policy,
    }
}

/// 读取文件内容计算 FNV-1a 64 哈希；用于同大小候选的精确归组
pub fn file_hash(path: &Path) -> Option<String> {
    use std::io::Read;
    let mut f = fs::File::open(path).ok()?;
    let mut buf = [0u8; 8192];
    let mut h: u64 = 0xcbf29ce484222325;
    loop {
        let n = f.read(&mut buf).ok()?;
        if n == 0 {
            break;
        }
        for b in &buf[..n] {
            h ^= *b as u64;
            h = h.wrapping_mul(0x100000001b3);
        }
    }
    Some(format!("{h:016x}"))
}

/// 给同大小（出现 2 次以上）的条目补内容哈希；候选超过 200 个时整批跳过（界面退回按大小提示）
pub fn fill_hashes(items: &mut [ArchiveItem]) {
    let mut size_count: std::collections::HashMap<u64, usize> = std::collections::HashMap::new();
    for it in items.iter() {
        if it.size > 0 {
            *size_count.entry(it.size).or_insert(0) += 1;
        }
    }
    let candidates: Vec<usize> = items
        .iter()
        .enumerate()
        .filter(|(_, it)| it.size > 0 && size_count.get(&it.size).copied().unwrap_or(0) > 1)
        .map(|(i, _)| i)
        .collect();
    if candidates.is_empty() || candidates.len() > 200 {
        return;
    }
    for i in candidates {
        if let Some(h) = file_hash(Path::new(&items[i].src)) {
            items[i].hash = h;
        }
    }
}

/// 校验并整理用户保存的规则
pub fn normalize_rules(mut rules: ArchiveRules) -> ArchiveRules {
    rules.version = 1;
    rules.older_days = rules.older_days.min(3650);
    rules.older_folder = sanitize_folder_name(&rules.older_folder, "归档");
    rules.target_root = rules.target_root.trim().to_string();
    let mut extra: Vec<String> = Vec::new();
    for d in &rules.extra_dirs {
        let t = d.trim().to_string();
        if t.is_empty() {
            continue;
        }
        if extra.iter().any(|x| x.to_lowercase() == t.to_lowercase()) {
            continue;
        }
        extra.push(t);
        if extra.len() >= 20 {
            break;
        }
    }
    rules.extra_dirs = extra;
    if rules.categories.is_empty() {
        rules.categories = default_category_rules();
    }
    for c in rules.categories.iter_mut() {
        c.key = c.key.trim().to_lowercase();
        if c.key.is_empty() {
            c.key = "other".into();
        }
        c.name = c.name.trim().to_string();
        c.folder = c.folder.trim().to_string();
        let mut exts: Vec<String> = Vec::new();
        for e in &c.exts {
            let clean = e.trim().trim_start_matches('.').to_lowercase();
            if !clean.is_empty() && !clean.contains(['/', '\\', '*', '?', ' ']) && !exts.contains(&clean) {
                exts.push(clean);
            }
        }
        c.exts = exts;
        let mut keywords: Vec<String> = Vec::new();
        for k in &c.keywords {
            let clean: String = k.trim().chars().take(50).collect();
            if !clean.is_empty() && !keywords.iter().any(|x| x.eq_ignore_ascii_case(&clean)) {
                keywords.push(clean);
            }
        }
        keywords.truncate(20);
        c.keywords = keywords;
        c.regex = c.regex.trim().chars().take(200).collect();
        let clean_mb = |v: Option<f64>| -> Option<f64> {
            v.filter(|x| x.is_finite() && *x >= 0.0).map(|x| (x * 100.0).round() / 100.0)
        };
        let mut min = clean_mb(c.min_size_mb);
        let mut max = clean_mb(c.max_size_mb);
        if let (Some(lo), Some(hi)) = (min, max) {
            if lo > hi {
                min = Some(hi);
                max = Some(lo);
            }
        }
        c.min_size_mb = min;
        c.max_size_mb = max;
        c.older_than_days = c.older_than_days.map(|d| d.min(3650));
    }
    rules
}

/// 解析 "HH:MM"，返回 (时, 分)
pub fn parse_hhmm(raw: &str) -> Option<(u32, u32)> {
    let t = raw.trim();
    let (h, m) = t.split_once(':')?;
    if h.is_empty() || m.is_empty() || h.len() > 2 || m.len() > 2 {
        return None;
    }
    if !h.chars().all(|c| c.is_ascii_digit()) || !m.chars().all(|c| c.is_ascii_digit()) {
        return None;
    }
    let h: u32 = h.parse().ok()?;
    let m: u32 = m.parse().ok()?;
    if h > 23 || m > 59 {
        return None;
    }
    Some((h, m))
}

/// 自动归档是否到点：已开启、时间格式正确、当前时间不早于设定时间、且当天还没执行过。
pub fn auto_archive_due(enabled: bool, hhmm: &str, last_run: Option<&str>, now: DateTime<Local>) -> bool {
    if !enabled {
        return false;
    }
    let Some((h, m)) = parse_hhmm(hhmm) else {
        return false;
    };
    let Some(at) = NaiveTime::from_hms_opt(h, m, 0) else {
        return false;
    };
    if now.time() < at {
        return false;
    }
    if let Some(raw) = last_run {
        if let Ok(dt) = DateTime::parse_from_rfc3339(raw) {
            if dt.with_timezone(&Local).date_naive() == now.date_naive() {
                return false;
            }
        }
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::{Duration, TimeZone};
    use std::fs::File;
    use tempfile::tempdir;

    fn touch(dir: &Path, name: &str) {
        File::create(dir.join(name)).unwrap();
    }

    fn classify_name(rules: &ArchiveRules, name: &str, age_days: i64) -> Option<(String, String)> {
        classify(rules, name, 0, age_days)
    }

    fn set_rule<F: FnOnce(&mut CategoryRule)>(rules: &mut ArchiveRules, key: &str, f: F) {
        if let Some(c) = rules.categories.iter_mut().find(|c| c.key == key) {
            f(c);
        }
    }

    #[test]
    fn classify_by_extension_and_catch_all() {
        let rules = ArchiveRules {
            by_time: false,
            ..Default::default()
        };
        assert_eq!(classify_name(&rules, "报告.docx", 0).unwrap(), ("文档".to_string(), "文档".to_string()));
        assert_eq!(classify_name(&rules, "照片.JPG", 0).unwrap(), ("图片".to_string(), "图片".to_string()));
        assert_eq!(classify_name(&rules, "包.7z", 0).unwrap(), ("压缩包".to_string(), "压缩包".to_string()));
        assert_eq!(classify_name(&rules, "setup.exe", 0).unwrap(), ("安装包".to_string(), "安装包".to_string()));
        assert_eq!(classify_name(&rules, "视频.mp4", 0).unwrap(), ("音视频".to_string(), "音视频".to_string()));
        assert_eq!(classify_name(&rules, "微信.lnk", 0).unwrap(), ("其他".to_string(), "其他".to_string()));
        assert_eq!(classify_name(&rules, "网页.url", 0).unwrap(), ("其他".to_string(), "其他".to_string()));
        assert_eq!(classify_name(&rules, "未知.xyz", 0).unwrap(), ("其他".to_string(), "其他".to_string()));
        assert_eq!(classify_name(&rules, "没有扩展名", 0).unwrap(), ("其他".to_string(), "其他".to_string()));
    }

    #[test]
    fn classify_older_goes_to_archive_first() {
        let rules = ArchiveRules {
            older_days: 30,
            ..Default::default()
        };
        assert_eq!(classify_name(&rules, "旧照片.jpg", 45).unwrap(), ("归档".to_string(), "归档".to_string()));
        assert_eq!(classify_name(&rules, "新照片.jpg", 3).unwrap(), ("图片".to_string(), "图片".to_string()));
        assert_eq!(classify_name(&rules, "正好30天.jpg", 30).unwrap().0, "归档");
        assert_eq!(classify_name(&rules, "29天.jpg", 29).unwrap().0, "图片");
    }

    #[test]
    fn disabled_rules_skip() {
        let mut rules = ArchiveRules {
            by_time: false,
            ..Default::default()
        };
        set_rule(&mut rules, "image", |c| c.enabled = false);
        // 图片分类关掉后走「其他」
        assert_eq!(classify_name(&rules, "a.png", 0).unwrap().0, "其他");
        set_rule(&mut rules, "other", |c| c.enabled = false);
        assert!(classify_name(&rules, "a.png", 0).is_none());
        let rules2 = ArchiveRules {
            by_ext: false,
            by_time: false,
            ..Default::default()
        };
        assert!(classify_name(&rules2, "a.docx", 0).is_none());
    }

    #[test]
    fn custom_folder_names() {
        let mut rules = ArchiveRules {
            by_time: false,
            older_folder: "旧文件".into(),
            ..Default::default()
        };
        set_rule(&mut rules, "doc", |c| c.folder = "文档资料".into());
        set_rule(&mut rules, "image", |c| c.folder = "图片/素材".into()); // 非法字符被清掉
        assert_eq!(classify_name(&rules, "a.docx", 0).unwrap().1, "文档资料");
        assert_eq!(classify_name(&rules, "a.png", 0).unwrap().1, "图片素材");
        let rules2 = ArchiveRules {
            by_time: true,
            older_days: 5,
            ..rules
        };
        assert_eq!(classify_name(&rules2, "a.docx", 10).unwrap().1, "旧文件");
        assert_eq!(classify_name(&rules2, "a.docx", 3).unwrap().1, "文档资料");
    }

    #[test]
    fn category_conditions_keywords_regex_size_and_age() {
        let mut rules = ArchiveRules {
            by_time: false,
            ..Default::default()
        };
        // 文档分类只收文件名带「发票」或「报销」的
        set_rule(&mut rules, "doc", |c| c.keywords = vec!["发票".into(), "报销".into()]);
        assert_eq!(classify_name(&rules, "2026年发票.docx", 0).unwrap().0, "文档");
        assert_eq!(classify_name(&rules, "报销单.pdf", 0).unwrap().0, "文档");
        // 扩展名符合但关键词不匹配 → 落到「其他」
        assert_eq!(classify_name(&rules, "会议纪要.docx", 0).unwrap().0, "其他");

        // 正则：图片分类只收 IMG_ 开头的
        let mut rules = ArchiveRules {
            by_time: false,
            ..Default::default()
        };
        set_rule(&mut rules, "image", |c| c.regex = r"^img_\d+".into());
        assert_eq!(classify(&rules, "IMG_20260101.png", 1024, 0).unwrap().0, "图片");
        assert_eq!(classify(&rules, "封面.png", 1024, 0).unwrap().0, "其他");
        // 无效正则不报错，按不匹配处理
        set_rule(&mut rules, "image", |c| c.regex = "((".into());
        assert_eq!(classify(&rules, "IMG_20260101.png", 1024, 0).unwrap().0, "其他");

        // 大小范围（MB）
        let mut rules = ArchiveRules {
            by_time: false,
            ..Default::default()
        };
        set_rule(&mut rules, "image", |c| {
            c.min_size_mb = Some(1.0);
            c.max_size_mb = Some(5.0);
        });
        assert_eq!(classify(&rules, "小图.png", 512 * 1024, 0).unwrap().0, "其他");
        assert_eq!(classify(&rules, "中图.png", 2 * 1024 * 1024, 0).unwrap().0, "图片");
        assert_eq!(classify(&rules, "大图.png", 8 * 1024 * 1024, 0).unwrap().0, "其他");

        // 修改时间超过 N 天
        let mut rules = ArchiveRules {
            by_time: false,
            ..Default::default()
        };
        set_rule(&mut rules, "image", |c| c.older_than_days = Some(7));
        assert_eq!(classify_name(&rules, "新图.png", 3).unwrap().0, "其他");
        assert_eq!(classify_name(&rules, "旧图.png", 10).unwrap().0, "图片");

        // 只填条件、不填扩展名：按条件单独成类
        let mut rules = ArchiveRules {
            by_time: false,
            ..Default::default()
        };
        rules.categories.insert(
            0,
            CategoryRule {
                key: "invoice".into(),
                name: "发票".into(),
                folder: "发票".into(),
                exts: vec![],
                enabled: true,
                keywords: vec!["发票".into()],
                regex: String::new(),
                min_size_mb: None,
                max_size_mb: None,
                older_than_days: None,
            },
        );
        assert_eq!(classify_name(&rules, "差旅发票.pdf", 0).unwrap().0, "发票");
        assert_eq!(classify_name(&rules, "差旅发票.png", 0).unwrap().0, "发票");
        // 既没有扩展名也没有条件的分类型不会匹配所有文件
        rules.categories.insert(
            0,
            CategoryRule {
                key: "empty".into(),
                name: "空规则".into(),
                folder: "空规则".into(),
                exts: vec![],
                enabled: true,
                keywords: vec![],
                regex: String::new(),
                min_size_mb: None,
                max_size_mb: None,
                older_than_days: None,
            },
        );
        assert_eq!(classify_name(&rules, "随便", 0).unwrap().0, "其他");
    }

    #[test]
    fn plan_skips_folders_system_files_and_handles_conflicts() {
        let tmp = tempdir().unwrap();
        let desktop = tmp.path().join("Desktop");
        fs::create_dir_all(&desktop).unwrap();
        touch(&desktop, "报告.docx");
        touch(&desktop, "照片.png");
        touch(&desktop, "desktop.ini");
        touch(&desktop, "Thumbs.db");
        touch(&desktop, "~$报告.docx");
        touch(&desktop, "微信.lnk");
        fs::create_dir_all(desktop.join("子文件夹")).unwrap();
        // 目标里已经有同名文件，应自动加 (1)
        fs::create_dir_all(desktop.join("整理").join("文档")).unwrap();
        touch(&desktop.join("整理").join("文档"), "报告.docx");

        let rules = ArchiveRules {
            by_time: false,
            include_public: false,
            ..Default::default()
        };
        let now = Local::now();
        let preview = plan_archive(&rules, &desktop, None, "rename", now);
        let names: Vec<String> = preview.items.iter().map(|i| i.name.clone()).collect();
        assert!(names.contains(&"报告.docx".to_string()));
        assert!(names.contains(&"照片.png".to_string()));
        assert!(names.contains(&"微信.lnk".to_string()));
        assert!(!names.contains(&"desktop.ini".to_string()));
        assert!(!names.contains(&"Thumbs.db".to_string()));
        assert!(!names.contains(&"~$报告.docx".to_string()));
        assert!(!names.contains(&"子文件夹".to_string()));

        let doc = preview.items.iter().find(|i| i.name == "报告.docx").unwrap();
        assert_eq!(doc.category, "文档");
        assert!(doc.renamed);
        assert!(!doc.overwrite && !doc.conflict_skip);
        assert_eq!(doc.source_dir, desktop.to_string_lossy().to_string());
        assert!(doc.dst.ends_with("整理/文档/报告 (1).docx") || doc.dst.ends_with("整理\\文档\\报告 (1).docx"));
        let png = preview.items.iter().find(|i| i.name == "照片.png").unwrap();
        assert!(!png.renamed);
        assert_eq!(png.category, "图片");

        let reasons: Vec<String> = preview.skipped.iter().map(|s| s.reason.clone()).collect();
        assert!(reasons.iter().any(|r| r == "系统文件"));
        assert!(reasons.iter().any(|r| r == "文件夹"));
    }

    #[test]
    fn plan_conflict_policy_skip_and_overwrite_marked_in_preview() {
        let tmp = tempdir().unwrap();
        let desktop = tmp.path().join("Desktop");
        fs::create_dir_all(&desktop).unwrap();
        touch(&desktop, "报告.docx");
        touch(&desktop, "照片.png");
        fs::create_dir_all(desktop.join("整理").join("文档")).unwrap();
        touch(&desktop.join("整理").join("文档"), "报告.docx");

        let rules = ArchiveRules {
            by_time: false,
            include_public: false,
            ..Default::default()
        };
        let now = Local::now();

        let skip = plan_archive(&rules, &desktop, None, "skip", now);
        assert_eq!(skip.conflict_policy, "skip");
        let doc = skip.items.iter().find(|i| i.name == "报告.docx").unwrap();
        assert!(doc.conflict_skip);
        assert!(!doc.overwrite && !doc.renamed);
        assert_eq!(doc.dst, desktop.join("整理").join("文档").join("报告.docx").to_string_lossy());
        let png = skip.items.iter().find(|i| i.name == "照片.png").unwrap();
        assert!(!png.conflict_skip && !png.renamed);

        let ow = plan_archive(&rules, &desktop, None, "overwrite", now);
        assert_eq!(ow.conflict_policy, "overwrite");
        let doc = ow.items.iter().find(|i| i.name == "报告.docx").unwrap();
        assert!(doc.overwrite);
        assert!(!doc.conflict_skip && !doc.renamed);
        assert_eq!(doc.dst, desktop.join("整理").join("文档").join("报告.docx").to_string_lossy());
    }

    #[test]
    fn plan_old_files_go_to_archive_folder_and_public_desktop_included() {
        let tmp = tempdir().unwrap();
        let desktop = tmp.path().join("Desktop");
        let public = tmp.path().join("PublicDesktop");
        fs::create_dir_all(&desktop).unwrap();
        fs::create_dir_all(&public).unwrap();
        touch(&desktop, "新文件.txt");
        touch(&public, "公共文件.txt");

        let rules = ArchiveRules {
            older_days: 30,
            include_public: true,
            ..Default::default()
        };
        // 40 天后再看：两个文件都超过 30 天
        let future = Local::now() + Duration::days(40);
        let preview = plan_archive(&rules, &desktop, Some(&public), "rename", future);
        assert_eq!(preview.items.len(), 2);
        for it in &preview.items {
            assert_eq!(it.category, "归档");
            assert!(it.dst.contains("整理") && it.dst.contains("归档"));
        }
        assert!(preview.items.iter().any(|i| i.from_public && i.name == "公共文件.txt"));
        assert!(preview.items.iter().any(|i| !i.from_public && i.name == "新文件.txt"));

        // 现在看：文件都不旧，按扩展名归到 文档
        let preview2 = plan_archive(&rules, &desktop, Some(&public), "rename", Local::now());
        assert_eq!(preview2.items.len(), 2);
        for it in &preview2.items {
            assert_eq!(it.category, "文档");
        }
    }

    #[test]
    fn plan_includes_extra_source_dirs() {
        let tmp = tempdir().unwrap();
        let desktop = tmp.path().join("Desktop");
        let downloads = tmp.path().join("Downloads");
        fs::create_dir_all(&desktop).unwrap();
        fs::create_dir_all(&downloads).unwrap();
        touch(&desktop, "桌面文档.txt");
        touch(&downloads, "下载文档.pdf");
        touch(&downloads, "下载图片.png");

        let rules = ArchiveRules {
            by_time: false,
            include_public: false,
            extra_dirs: vec![
                downloads.to_string_lossy().to_string(),
                downloads.to_string_lossy().to_string(), // 重复的只算一次
                tmp.path().join("不存在的目录").to_string_lossy().to_string(),
            ],
            ..Default::default()
        };
        let preview = plan_archive(&rules, &desktop, None, "rename", Local::now());
        let names: Vec<String> = preview.items.iter().map(|i| i.name.clone()).collect();
        assert_eq!(preview.items.len(), 3);
        assert!(names.contains(&"桌面文档.txt".to_string()));
        assert!(names.contains(&"下载文档.pdf".to_string()));
        assert!(names.contains(&"下载图片.png".to_string()));
        let from_downloads = preview.items.iter().find(|i| i.name == "下载文档.pdf").unwrap();
        assert_eq!(from_downloads.category, "文档");
        assert_eq!(from_downloads.source_dir, downloads.to_string_lossy().to_string());
        assert!(!from_downloads.from_public);

        // 关闭额外目录后只剩桌面文件
        let rules2 = ArchiveRules {
            extra_dirs: vec![],
            ..rules
        };
        let preview2 = plan_archive(&rules2, &desktop, None, "rename", Local::now());
        assert_eq!(preview2.items.len(), 1);
    }

    #[test]
    fn target_root_can_be_changed() {
        let desktop = Path::new("/tmp/桌面");
        let rules = ArchiveRules {
            target_root: "归档中心".into(),
            ..Default::default()
        };
        assert_eq!(target_root_of(&rules, desktop), desktop.join("归档中心"));
        let rules2 = ArchiveRules {
            target_root: "/abs/目标".into(),
            ..Default::default()
        };
        assert_eq!(target_root_of(&rules2, desktop), PathBuf::from("/abs/目标"));
        assert_eq!(target_root_of(&ArchiveRules::default(), desktop), desktop.join("整理"));
    }

    #[test]
    fn normalize_rules_cleans_input() {
        let rules = ArchiveRules {
            older_days: 0,
            older_folder: "  ".into(),
            target_root: "  归档 ".into(),
            extra_dirs: vec![
                " C:\\Users\\你\\Downloads ".into(),
                "c:\\users\\你\\downloads".into(),
                "  ".into(),
            ],
            categories: vec![CategoryRule {
                key: " DOC ".into(),
                name: " 文档 ".into(),
                folder: "资料".into(),
                exts: vec![".DOCX".into(), "docx".into(), " pdf ".into(), "a/b".into()],
                enabled: true,
                keywords: vec![" 发票 ".into(), "".into(), "发票".into()],
                regex: "  ^20\\d{2}  ".into(),
                min_size_mb: Some(5.0),
                max_size_mb: Some(1.0),
                older_than_days: Some(99999),
            }],
            ..Default::default()
        };
        let n = normalize_rules(rules);
        assert_eq!(n.older_days, 0);
        assert_eq!(n.older_folder, "归档");
        assert_eq!(n.target_root, "归档");
        assert_eq!(n.extra_dirs, vec!["C:\\Users\\你\\Downloads".to_string()]);
        assert_eq!(n.categories[0].key, "doc");
        assert_eq!(n.categories[0].name, "文档");
        assert_eq!(n.categories[0].exts, vec!["docx".to_string(), "pdf".to_string()]);
        assert_eq!(n.categories[0].keywords, vec!["发票".to_string()]);
        assert_eq!(n.categories[0].regex, "^20\\d{2}");
        // 最小大于最大时自动交换
        assert_eq!(n.categories[0].min_size_mb, Some(1.0));
        assert_eq!(n.categories[0].max_size_mb, Some(5.0));
        assert_eq!(n.categories[0].older_than_days, Some(3650));
        let empty = normalize_rules(ArchiveRules {
            categories: vec![],
            ..Default::default()
        });
        assert_eq!(empty.categories.len(), 6);
    }

    #[test]
    fn old_archive_json_without_new_fields_still_loads() {
        // 旧版 archive.json：分类只有 key/name/folder/exts/enabled，没有条件和额外目录
        let old = r#"{
            "version": 1,
            "by_ext": true,
            "by_time": true,
            "older_days": 30,
            "older_folder": "归档",
            "target_root": "",
            "include_public": true,
            "categories": [
                {"key":"doc","name":"文档","folder":"文档","exts":["docx"],"enabled":true},
                {"key":"other","name":"其他","folder":"其他","exts":["lnk"],"enabled":true}
            ]
        }"#;
        let rules: ArchiveRules = serde_json::from_str(old).unwrap();
        assert!(rules.extra_dirs.is_empty());
        assert!(rules.categories[0].keywords.is_empty());
        assert_eq!(rules.categories[0].regex, "");
        assert_eq!(rules.categories[0].min_size_mb, None);
        assert_eq!(rules.categories[0].older_than_days, None);
        let n = normalize_rules(rules);
        assert_eq!(classify_name(&n, "a.docx", 0).unwrap().0, "文档");
    }

    #[test]
    fn auto_archive_time_parsing_and_due_check() {
        assert_eq!(parse_hhmm("21:00"), Some((21, 0)));
        assert_eq!(parse_hhmm(" 9:05 "), Some((9, 5)));
        assert_eq!(parse_hhmm("00:00"), Some((0, 0)));
        assert_eq!(parse_hhmm("24:00"), None);
        assert_eq!(parse_hhmm("21:60"), None);
        assert_eq!(parse_hhmm("abc"), None);
        assert_eq!(parse_hhmm(""), None);

        let at = |h: u32, m: u32| Local.with_ymd_and_hms(2027, 1, 1, h, m, 0).unwrap();
        // 关闭时永远不执行
        assert!(!auto_archive_due(false, "21:00", None, at(22, 0)));
        // 没到点
        assert!(!auto_archive_due(true, "21:00", None, at(20, 59)));
        // 到点且当天没执行过
        assert!(auto_archive_due(true, "21:00", None, at(21, 0)));
        assert!(auto_archive_due(true, "21:00", None, at(23, 30)));
        // 当天已经执行过
        let ran_today = "2027-01-01T21:00:05+08:00";
        let now = Local.with_ymd_and_hms(2027, 1, 1, 22, 0, 0).unwrap();
        assert!(!auto_archive_due(true, "21:00", Some(ran_today), now));
        // 昨天执行过，今天到点后应再次执行
        let ran_yesterday = "2026-12-31T21:00:05+08:00";
        assert!(auto_archive_due(true, "21:00", Some(ran_yesterday), now));
        // 时间格式不对不执行
        assert!(!auto_archive_due(true, "25:99", None, at(23, 0)));
        // 上次记录损坏按没执行过处理
        assert!(auto_archive_due(true, "21:00", Some("bad"), at(21, 0)));
    }
    #[test]
    fn file_hash_groups_same_content_only() {
        let dir = tempfile::tempdir().unwrap();
        let a = dir.path().join("a.txt");
        let b = dir.path().join("b.txt");
        let c = dir.path().join("c.txt");
        fs::write(&a, b"same content").unwrap();
        fs::write(&b, b"same content").unwrap();
        fs::write(&c, b"diff content").unwrap();
        let ha = file_hash(&a).unwrap();
        assert_eq!(ha, file_hash(&b).unwrap());
        assert_ne!(ha, file_hash(&c).unwrap());
        assert!(file_hash(&dir.path().join("missing.txt")).is_none());

        let mk = |name: &str, src: &Path, size: u64| ArchiveItem {
            src: src.to_string_lossy().to_string(),
            dst: format!("dst/{name}"),
            name: name.into(),
            category: "文档".into(),
            size,
            modified: String::new(),
            age_days: 0,
            renamed: false,
            from_public: false,
            source_dir: String::new(),
            overwrite: false,
            conflict_skip: false,
            hash: String::new(),
        };
        // 同大小：a/b 内容相同，c 同大小但内容不同
        let mut items = vec![mk("a.txt", &a, 12), mk("b.txt", &b, 12), mk("c.txt", &c, 12)];
        fill_hashes(&mut items);
        assert!(all_hashed(&items));
        let ha = items[0].hash.clone();
        assert_eq!(ha, items[1].hash);
        assert_ne!(ha, items[2].hash);

        // 大小不同不算候选，不计算哈希
        let mut items = vec![mk("a.txt", &a, 12), mk("c.txt", &c, 99)];
        fill_hashes(&mut items);
        assert!(items.iter().all(|i| i.hash.is_empty()));
    }

    fn all_hashed(items: &[ArchiveItem]) -> bool {
        items.iter().all(|i| !i.hash.is_empty())
    }

}
