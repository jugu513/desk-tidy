use crate::models::*;
use chrono::{DateTime, Local, SecondsFormat};
use rand::Rng;
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

pub fn fmt_time(dt: DateTime<Local>) -> String {
    dt.to_rfc3339_opts(SecondsFormat::Secs, false)
}

pub fn now_str() -> String {
    fmt_time(Local::now())
}

/// 拆出主文件名和扩展名（扩展名带点）。".gitignore" 这种整体算主名。
pub fn split_name(name: &str) -> (&str, &str) {
    match name.rfind('.') {
        Some(idx) if idx > 0 => (&name[..idx], &name[idx..]),
        _ => (name, ""),
    }
}

pub fn path_key(p: &Path) -> String {
    p.to_string_lossy().to_lowercase()
}

/// 目标重名时依次尝试 "名字 (1).ext"、"名字 (2).ext"，不覆盖已有文件。
/// reserved 记录同一批里已经分配出去的目标路径。
pub fn unique_path_with(dir: &Path, name: &str, reserved: &mut HashSet<String>) -> (PathBuf, bool) {
    let first = dir.join(name);
    if !first.exists() && !reserved.contains(&path_key(&first)) {
        reserved.insert(path_key(&first));
        return (first, false);
    }
    let (stem, ext) = split_name(name);
    for i in 1..10_000 {
        let cand = if ext.is_empty() {
            format!("{stem} ({i})")
        } else {
            format!("{stem} ({i}){ext}")
        };
        let p = dir.join(&cand);
        if !p.exists() && !reserved.contains(&path_key(&p)) {
            reserved.insert(path_key(&p));
            return (p, true);
        }
    }
    let fallback = dir.join(format!("{stem}-{}", rand::thread_rng().gen_range(1000..9999)));
    reserved.insert(path_key(&fallback));
    (fallback, true)
}

pub fn unique_path(dir: &Path, name: &str) -> PathBuf {
    let mut reserved = HashSet::new();
    unique_path_with(dir, name, &mut reserved).0
}

/// 系统自带文件，不碰
pub fn is_system_file(name: &str) -> bool {
    let lower = name.to_lowercase();
    matches!(lower.as_str(), "desktop.ini" | "thumbs.db" | ".ds_store" | "icon\r") || lower.starts_with("~$")
}

/// 校验纯文件名：不能带路径分隔符或非法字符
pub fn valid_file_name(name: &str) -> bool {
    let t = name.trim();
    !t.is_empty()
        && t != "."
        && t != ".."
        && t.chars().count() <= 200
        && !t.contains('/')
        && !t.contains('\\')
        && !t.contains(':')
        && !t.contains('*')
        && !t.contains('?')
        && !t.contains('"')
        && !t.contains('<')
        && !t.contains('>')
        && !t.contains('|')
        && !t.chars().any(|c| c.is_control())
}

/// Windows 保留设备名：CON / PRN / AUX / NUL / COM1-9 / LPT1-9（忽略大小写，可带扩展名）
pub fn is_reserved_device_name(name: &str) -> bool {
    let lower = name.trim().to_lowercase();
    let stem = lower.split('.').next().unwrap_or("").trim();
    if matches!(stem, "con" | "prn" | "aux" | "nul") {
        return true;
    }
    let bytes = stem.as_bytes();
    if bytes.len() == 4 && (stem.starts_with("com") || stem.starts_with("lpt")) {
        return matches!(bytes[3], b'1'..=b'9');
    }
    false
}

/// 去掉非法字符，得到能用的文件夹名；保留设备名自动加 `_` 前缀
pub fn sanitize_folder_name(raw: &str, fallback: &str) -> String {
    let mut s: String = raw
        .trim()
        .chars()
        .filter(|c| !matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') && !c.is_control())
        .collect();
    s = s.trim().trim_matches('.').trim().to_string();
    if s.chars().count() > 60 {
        s = s.chars().take(60).collect();
    }
    if s.is_empty() || s == "." || s == ".." {
        fallback.to_string()
    } else {
        if is_reserved_device_name(&s) {
            s.insert(0, '_');
        }
        s
    }
}

#[cfg(windows)]
fn is_cross_device(e: &std::io::Error) -> bool {
    e.raw_os_error() == Some(17)
}

#[cfg(not(windows))]
fn is_cross_device(e: &std::io::Error) -> bool {
    e.raw_os_error() == Some(18)
}

/// 移动单个文件。同一磁盘用 rename；跨盘时复制校验大小后再删源文件。
pub fn move_file(src: &Path, dst: &Path) -> Result<(), String> {
    if let Some(parent) = dst.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("创建目标文件夹失败: {e}"))?;
    }
    match fs::rename(src, dst) {
        Ok(()) => Ok(()),
        Err(e) if is_cross_device(&e) => {
            let meta = fs::metadata(src).map_err(|e| format!("读取源文件失败: {e}"))?;
            fs::copy(src, dst).map_err(|e| format!("复制失败: {e}"))?;
            let copied = fs::metadata(dst).map_err(|e| format!("校验失败: {e}"))?;
            if copied.len() != meta.len() {
                let _ = fs::remove_file(dst);
                return Err("复制不完整，已取消".into());
            }
            fs::remove_file(src).map_err(|e| format!("删除源文件失败: {e}"))?;
            Ok(())
        }
        Err(e) => Err(format!("移动失败: {e}")),
    }
}

pub fn new_batch_id(now: DateTime<Local>) -> String {
    format!("b-{}-{:04x}", now.format("%Y%m%d-%H%M%S"), rand::thread_rng().gen_range(0..0xffffu32))
}

/// 重名策略：rename（保留两者）/ skip（跳过）/ overwrite（覆盖目标）
pub fn normalize_policy(policy: &str) -> &str {
    match policy {
        "skip" => "skip",
        "overwrite" => "overwrite",
        _ => "rename",
    }
}

/// 按 (源, 目标) 列表执行移动，返回这一批的记录。失败或跳过的也记下来。
/// conflict_policy 决定目标已存在时怎么处理。
pub fn perform_moves(
    kind: &str,
    title: &str,
    pairs: &[(String, String)],
    conflict_policy: &str,
    now: DateTime<Local>,
) -> MoveBatch {
    let policy = normalize_policy(conflict_policy);
    let mut items: Vec<MoveRecord> = Vec::new();
    for (src_s, dst_s) in pairs {
        let src = PathBuf::from(src_s);
        let dst = PathBuf::from(dst_s);
        let record = |status: &str, message: &str, dst: &Path| MoveRecord {
            src: src.to_string_lossy().to_string(),
            dst: dst.to_string_lossy().to_string(),
            status: status.to_string(),
            message: message.to_string(),
            undone: false,
            undo_message: String::new(),
        };
        if !src.exists() {
            items.push(record("skipped", "源文件不存在", &dst));
            continue;
        }
        let Some(fname) = dst.file_name().and_then(|n| n.to_str()) else {
            items.push(record("failed", "目标文件名无效", &dst));
            continue;
        };
        if !valid_file_name(fname) {
            items.push(record("failed", "目标文件名无效", &dst));
            continue;
        }
        let parent = dst.parent().unwrap_or_else(|| Path::new("."));
        let (actual_dst, overwritten) = match policy {
            "skip" => {
                if dst.exists() {
                    items.push(record("skipped", "目标已存在，按策略跳过", &dst));
                    continue;
                }
                (dst.clone(), false)
            }
            "overwrite" => {
                let existed = dst.exists();
                (dst.clone(), existed)
            }
            _ => (unique_path(parent, fname), false),
        };
        if actual_dst == src {
            items.push(record("skipped", "源和目标是同一个文件", &actual_dst));
            continue;
        }
        match move_file(&src, &actual_dst) {
            Ok(()) => items.push(record("moved", if overwritten { "已覆盖目标位置同名文件" } else { "" }, &actual_dst)),
            Err(e) => items.push(record("failed", &e, &actual_dst)),
        }
    }
    MoveBatch {
        id: new_batch_id(now),
        kind: kind.to_string(),
        title: title.to_string(),
        created_at: fmt_time(now),
        items,
        undone_at: None,
    }
}

/// 把一批里已移动的文件移回原位。原位置被占用或文件不在了就跳过并报告。
pub fn undo_batch_items(batch: &mut MoveBatch, now: DateTime<Local>) -> UndoResult {
    let mut restored = 0usize;
    let mut skipped: Vec<UndoSkip> = Vec::new();
    for item in batch.items.iter_mut() {
        if item.status != "moved" || item.undone {
            continue;
        }
        let dst = PathBuf::from(&item.dst);
        let src = PathBuf::from(&item.src);
        if !dst.exists() {
            item.undo_message = "目标位置找不到文件".into();
            skipped.push(UndoSkip {
                path: item.dst.clone(),
                reason: item.undo_message.clone(),
            });
            continue;
        }
        if src.exists() {
            item.undo_message = "原位置已有同名文件".into();
            skipped.push(UndoSkip {
                path: item.src.clone(),
                reason: item.undo_message.clone(),
            });
            continue;
        }
        match move_file(&dst, &src) {
            Ok(()) => {
                item.undone = true;
                item.undo_message.clear();
                restored += 1;
            }
            Err(e) => {
                item.undo_message = format!("还原失败: {e}");
                skipped.push(UndoSkip {
                    path: item.src.clone(),
                    reason: item.undo_message.clone(),
                });
            }
        }
    }
    if restored > 0 {
        batch.undone_at = Some(fmt_time(now));
    }
    UndoResult {
        restored,
        skipped,
        batch: batch.clone(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn unique_name_adds_number() {
        let dir = tempdir().unwrap();
        fs::write(dir.path().join("报告.docx"), b"a").unwrap();
        fs::write(dir.path().join("报告 (1).docx"), b"b").unwrap();
        let p = unique_path(dir.path(), "报告.docx");
        assert_eq!(p.file_name().unwrap().to_str().unwrap(), "报告 (2).docx");
        let p2 = unique_path(dir.path(), "README");
        assert_eq!(p2.file_name().unwrap().to_str().unwrap(), "README");
        fs::write(dir.path().join("README"), b"x").unwrap();
        assert_eq!(unique_path(dir.path(), "README").file_name().unwrap().to_str().unwrap(), "README (1)");
        assert_eq!(split_name("a.tar.gz"), ("a.tar", ".gz"));
        assert_eq!(split_name(".gitignore"), (".gitignore", ""));
    }

    #[test]
    fn reserved_names_in_same_batch() {
        let dir = tempdir().unwrap();
        let mut reserved = HashSet::new();
        let (a, r1) = unique_path_with(dir.path(), "a.txt", &mut reserved);
        let (b, r2) = unique_path_with(dir.path(), "a.txt", &mut reserved);
        assert_eq!(a.file_name().unwrap().to_str().unwrap(), "a.txt");
        assert!(!r1);
        assert_eq!(b.file_name().unwrap().to_str().unwrap(), "a (1).txt");
        assert!(r2);
    }

    #[test]
    fn perform_moves_conflict_policies() {
        let dir = tempdir().unwrap();
        let src_dir = dir.path().join("src");
        let dst_dir = dir.path().join("dst");
        fs::create_dir_all(&src_dir).unwrap();
        fs::create_dir_all(&dst_dir).unwrap();
        fs::write(dst_dir.join("a.txt"), b"old").unwrap();
        let now = Local::now();

        // skip：目标已存在就不动
        fs::write(src_dir.join("a.txt"), b"new-skip").unwrap();
        let pairs = vec![(
            src_dir.join("a.txt").to_string_lossy().to_string(),
            dst_dir.join("a.txt").to_string_lossy().to_string(),
        )];
        let batch = perform_moves("drop", "t", &pairs, "skip", now);
        assert_eq!(batch.moved_count(), 0);
        assert_eq!(batch.items[0].status, "skipped");
        assert!(batch.items[0].message.contains("目标已存在"));
        assert_eq!(fs::read(dst_dir.join("a.txt")).unwrap(), b"old");
        assert!(src_dir.join("a.txt").is_file());

        // overwrite：覆盖目标，记录里写明
        let batch = perform_moves("drop", "t", &pairs, "overwrite", now);
        assert_eq!(batch.moved_count(), 1);
        assert_eq!(batch.items[0].message, "已覆盖目标位置同名文件");
        assert_eq!(fs::read(dst_dir.join("a.txt")).unwrap(), b"new-skip");
        assert!(!src_dir.join("a.txt").exists());

        // rename：保留两者，自动加编号
        fs::write(src_dir.join("a.txt"), b"new-rename").unwrap();
        let batch = perform_moves("drop", "t", &pairs, "rename", now);
        assert_eq!(batch.moved_count(), 1);
        assert_eq!(fs::read(dst_dir.join("a.txt")).unwrap(), b"new-skip");
        assert_eq!(fs::read(dst_dir.join("a (1).txt")).unwrap(), b"new-rename");
        assert!(batch.items[0].dst.ends_with("a (1).txt"));
        // 未知策略按 rename 处理
        assert_eq!(normalize_policy("whatever"), "rename");
    }

    #[test]
    fn system_file_detection() {
        assert!(is_system_file("desktop.ini"));
        assert!(is_system_file("Desktop.INI"));
        assert!(is_system_file("Thumbs.db"));
        assert!(is_system_file("~$报告.docx"));
        assert!(!is_system_file("报告.docx"));
        assert!(!is_system_file("desktop.ini.bak"));
    }

    #[test]
    fn sanitize_folder_name_prefixes_reserved_devices() {
        assert_eq!(sanitize_folder_name("CON", "x"), "_CON");
        assert_eq!(sanitize_folder_name("con.txt", "x"), "_con.txt");
        assert_eq!(sanitize_folder_name("PRN", "x"), "_PRN");
        assert_eq!(sanitize_folder_name("aux.tar.gz", "x"), "_aux.tar.gz");
        assert_eq!(sanitize_folder_name("NUL", "x"), "_NUL");
        assert_eq!(sanitize_folder_name("COM1", "x"), "_COM1");
        assert_eq!(sanitize_folder_name("lpt9.log", "x"), "_lpt9.log");
        // 非保留名不受影响
        assert_eq!(sanitize_folder_name("com0", "x"), "com0");
        assert_eq!(sanitize_folder_name("COM10", "x"), "COM10");
        assert_eq!(sanitize_folder_name("console", "x"), "console");
        assert_eq!(sanitize_folder_name("工作", "x"), "工作");
        assert_eq!(sanitize_folder_name("  ..  ", "归档"), "归档");
        assert!(is_reserved_device_name("CON"));
        assert!(is_reserved_device_name("lpt1.txt"));
        assert!(!is_reserved_device_name("lpt0"));
        assert!(is_reserved_device_name("nul.log.txt"));
    }
}
