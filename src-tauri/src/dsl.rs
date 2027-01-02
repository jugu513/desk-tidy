use crate::mover::{is_reserved_device_name, sanitize_folder_name, valid_file_name};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

/// 桌面整理 DSL：每行一个操作，`op 位置参数 "带空格"`。
/// 只作用于指定盒子文件夹内部，不删除任何文件。
#[derive(Debug, Clone, PartialEq)]
pub enum Op {
    Mkdir { path: String },
    Rename { from: String, to: String },
    Move { from: String, to: String },
}

fn tokenize(line: &str) -> Result<Vec<String>, String> {
    let mut tokens: Vec<String> = Vec::new();
    let mut cur = String::new();
    let mut in_token = false;
    let mut in_quote = false;
    let mut chars = line.chars();
    while let Some(c) = chars.next() {
        if in_quote {
            match c {
                '"' => in_quote = false,
                '\\' => match chars.next() {
                    Some('"') => cur.push('"'),
                    Some('\\') => cur.push('\\'),
                    Some('n') => cur.push('\n'),
                    Some('t') => cur.push('\t'),
                    Some(other) => {
                        cur.push('\\');
                        cur.push(other);
                    }
                    None => return Err("引号里的转义不完整".into()),
                },
                other => cur.push(other),
            }
        } else {
            match c {
                '"' => {
                    in_quote = true;
                    in_token = true;
                }
                c if c.is_whitespace() => {
                    if in_token {
                        tokens.push(std::mem::take(&mut cur));
                        in_token = false;
                    }
                }
                other => {
                    cur.push(other);
                    in_token = true;
                }
            }
        }
    }
    if in_quote {
        return Err("引号没有闭合".into());
    }
    if in_token {
        tokens.push(cur);
    }
    Ok(tokens)
}

/// 文件夹相对路径：支持 "a/b" 多级，逐段清理，禁止绝对路径与 ..。
fn safe_folder_segments(raw: &str) -> Result<Vec<String>, String> {
    let t = raw.trim();
    if t.is_empty() {
        return Err("文件夹名不能为空".into());
    }
    if t.starts_with('/') || t.starts_with('\\') || t.contains(':') {
        return Err("文件夹名不能用绝对路径".into());
    }
    let mut out: Vec<String> = Vec::new();
    for seg in t.split(|c| c == '/' || c == '\\') {
        let seg = seg.trim();
        if seg.is_empty() {
            continue;
        }
        if seg == "." || seg.contains("..") {
            return Err("文件夹名不能包含 . 或 ..".into());
        }
        let cleaned = sanitize_folder_name(seg, "");
        if cleaned.is_empty() {
            return Err(format!("文件夹名无效：{seg}"));
        }
        out.push(cleaned);
    }
    if out.is_empty() {
        return Err("文件夹名不能为空".into());
    }
    Ok(out)
}

/// 盒子文件夹下的直接子项名称：不能带路径分隔符或 ..。
fn safe_direct_name(raw: &str) -> Result<String, String> {
    let t = raw.trim();
    if t.is_empty() {
        return Err("名称不能为空".into());
    }
    if t.contains('/') || t.contains('\\') {
        return Err("名称不能包含路径分隔符".into());
    }
    if t == "." || t == ".." || t.contains("..") {
        return Err("名称不能包含 . 或 ..".into());
    }
    if !valid_file_name(t) {
        return Err(format!("名称无效：{t}"));
    }
    if is_reserved_device_name(t) {
        return Ok(format!("_{t}"));
    }
    Ok(t.to_string())
}

pub fn parse_plan(plan: &str) -> Result<Vec<Op>, String> {
    let mut ops: Vec<Op> = Vec::new();
    for (idx, raw) in plan.lines().enumerate() {
        let lineno = idx + 1;
        let line = raw.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let tokens = tokenize(line).map_err(|e| format!("第 {lineno} 行：{e}"))?;
        if tokens.is_empty() {
            continue;
        }
        let op = tokens[0].as_str();
        let args = &tokens[1..];
        match op {
            "mkdir" => {
                if args.len() != 1 {
                    return Err(format!("第 {lineno} 行：mkdir 需要 1 个文件夹名，例如 mkdir \"工作\""));
                }
                let segs = safe_folder_segments(&args[0]).map_err(|e| format!("第 {lineno} 行：{e}"))?;
                ops.push(Op::Mkdir { path: segs.join("/") });
            }
            "rename" => {
                if args.len() != 3 || args[1] != "->" {
                    return Err(format!(
                        "第 {lineno} 行：rename 的写法是 rename \"旧名\" -> \"新名\""
                    ));
                }
                let from = safe_direct_name(&args[0]).map_err(|e| format!("第 {lineno} 行：{e}"))?;
                let to = safe_direct_name(&args[2]).map_err(|e| format!("第 {lineno} 行：{e}"))?;
                if from == to {
                    return Err(format!("第 {lineno} 行：新旧名称相同"));
                }
                ops.push(Op::Rename { from, to });
            }
            "move" => {
                if args.len() != 3 || args[1] != "->" {
                    return Err(format!(
                        "第 {lineno} 行：move 的写法是 move \"文件名\" -> \"子文件夹\""
                    ));
                }
                let from = safe_direct_name(&args[0]).map_err(|e| format!("第 {lineno} 行：{e}"))?;
                let segs = safe_folder_segments(&args[2]).map_err(|e| format!("第 {lineno} 行：{e}"))?;
                ops.push(Op::Move {
                    from,
                    to: segs.join("/"),
                });
            }
            _ => {
                return Err(format!(
                    "第 {lineno} 行：不支持的操作「{op}」，只支持 mkdir、rename、move"
                ))
            }
        }
    }
    Ok(ops)
}

pub fn join_rel(root: &Path, rel: &str) -> PathBuf {
    let mut p = root.to_path_buf();
    for seg in rel.split('/').filter(|s| !s.is_empty()) {
        p.push(seg);
    }
    p
}

fn ensure_no_file_in_path(root: &Path, rel: &str) -> Result<(), String> {
    let mut p = root.to_path_buf();
    for seg in rel.split('/').filter(|s| !s.is_empty()) {
        p.push(seg);
        if p.exists() && !p.is_dir() {
            return Err(format!("路径中有同名文件：{rel}"));
        }
    }
    Ok(())
}

/// 在真正动文件之前先按当前目录状态模拟一遍，发现非法操作直接报错。
pub fn validate_plan(root: &Path, ops: &[Op]) -> Result<(), String> {
    let mut children: HashMap<String, bool> = HashMap::new();
    if let Ok(rd) = fs::read_dir(root) {
        for entry in rd.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            let is_dir = entry.path().is_dir();
            children.insert(name, is_dir);
        }
    }
    for op in ops {
        match op {
            Op::Mkdir { path } => {
                let first = path.split('/').next().unwrap_or("");
                if let Some(false) = children.get(first) {
                    return Err(format!("已存在同名文件：{first}"));
                }
                ensure_no_file_in_path(root, path)?;
                children.entry(first.to_string()).or_insert(true);
            }
            Op::Rename { from, to } => match children.get(from) {
                None => return Err(format!("找不到要重命名的项目：{from}")),
                Some(_) => {
                    if children.contains_key(to) {
                        return Err("目标已存在".into());
                    }
                    let is_dir = children.remove(from).unwrap_or(false);
                    children.insert(to.clone(), is_dir);
                }
            },
            Op::Move { from, to } => match children.get(from) {
                None => return Err(format!("找不到要移动的文件：{from}")),
                Some(true) => return Err(format!("只能移动文件，不能移动文件夹：{from}")),
                Some(false) => {
                    let first = to.split('/').next().unwrap_or("");
                    if first == from {
                        return Err(format!("不能移动到同名文件里：{from}"));
                    }
                    if let Some(false) = children.get(first) {
                        return Err(format!("目标位置已有同名文件：{first}"));
                    }
                    ensure_no_file_in_path(root, to)?;
                    children.remove(from);
                    children.entry(first.to_string()).or_insert(true);
                }
            },
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{BoxInput, Settings};
    use crate::store::Store;
    use tempfile::tempdir;

    fn setup() -> (tempfile::TempDir, Store, String, PathBuf) {
        let dir = tempdir().unwrap();
        let mut store = Store::load_at(dir.path().to_path_buf(), Some(dir.path().to_path_buf()));
        let folder = dir.path().join("盒子").join("工作");
        fs::create_dir_all(&folder).unwrap();
        let b = store
            .save_box(BoxInput {
                id: None,
                name: "工作".into(),
                color: Some("blue".into()),
                folder: Some(folder.to_string_lossy().to_string()),
                opacity: None,
                pinned: None,
                locked: None,
            })
            .unwrap();
        (dir, store, b.id, folder)
    }

    #[test]
    fn parse_handles_quotes_escapes_and_comments() {
        let plan = r#"
# 注释
mkdir "工作/子目录"
rename "旧 名字.txt" -> "新 名字.txt"
move "报告.docx" -> "文档/2026"
"#;
        let ops = parse_plan(plan).unwrap();
        assert_eq!(
            ops,
            vec![
                Op::Mkdir { path: "工作/子目录".into() },
                Op::Rename { from: "旧 名字.txt".into(), to: "新 名字.txt".into() },
                Op::Move { from: "报告.docx".into(), to: "文档/2026".into() },
            ]
        );
        assert!(parse_plan("").unwrap().is_empty());
        assert!(parse_plan("   \n# 只有注释\n").unwrap().is_empty());

        // 双引号里的转义：\" \\ \n \t
        let toks = tokenize(r#"move "a\"b\\c\nd\te" -> "文档""#).unwrap();
        assert_eq!(toks[1], "a\"b\\c\nd\te");
    }

    #[test]
    fn parse_errors_carry_line_numbers() {
        let e = parse_plan("mkdir \"a\"\n\nbadop \"x\"").unwrap_err();
        assert!(e.contains("第 3 行"), "{e}");
        assert!(e.contains("不支持的操作"));
        let e = parse_plan("rename \"a.txt\" \"b.txt\"").unwrap_err();
        assert!(e.contains("第 1 行") && e.contains("->"), "{e}");
        let e = parse_plan("mkdir \"未闭合").unwrap_err();
        assert!(e.contains("第 1 行") && e.contains("引号"), "{e}");
    }

    #[test]
    fn parse_rejects_unsafe_paths() {
        for bad in [
            "mkdir \"/etc/x\"",
            "mkdir \"../外面\"",
            "mkdir \"a/../b\"",
            "mkdir \"C:\\\\Windows\"",
            "move \"../秘密.txt\" -> \"文档\"",
            "move \"子目录/文件.txt\" -> \"文档\"",
            "move \"..\" -> \"文档\"",
            "rename \"../a.txt\" -> \"b.txt\"",
            "rename \"a.txt\" -> \"../b.txt\"",
            "rename \"a.txt\" -> \"子/目录.txt\"",
        ] {
            let err = parse_plan(bad).unwrap_err();
            assert!(err.contains("第 1 行"), "{bad} => {err}");
        }
    }

    #[test]
    fn mkdir_creates_nested_folders_without_move_batch() {
        let (_dir, mut store, box_id, folder) = setup();
        let res = store.ai_apply_plan(&box_id, "mkdir \"工作\"\nmkdir \"a/b\"").unwrap();
        assert!(folder.join("工作").is_dir());
        assert!(folder.join("a").join("b").is_dir());
        assert!(res.messages.iter().any(|m| m.contains("已新建文件夹：工作")));
        assert!(res.messages.iter().any(|m| m.contains("已新建文件夹：a/b")));
        assert!(store.list_batches().is_empty());
        // 再建一次已存在的文件夹不报错
        let res2 = store.ai_apply_plan(&box_id, "mkdir \"工作\"").unwrap();
        assert!(res2.messages[0].contains("已存在"));
    }

    #[test]
    fn rename_file_and_folder_then_undo() {
        let (_dir, mut store, box_id, folder) = setup();
        fs::write(folder.join("旧名.txt"), b"hello").unwrap();
        fs::create_dir_all(folder.join("旧文件夹")).unwrap();
        fs::write(folder.join("旧文件夹").join("里面.txt"), b"inner").unwrap();

        let res = store
            .ai_apply_plan(&box_id, "rename \"旧名.txt\" -> \"新名.txt\"\nrename \"旧文件夹\" -> \"新文件夹\"")
            .unwrap();
        assert!(folder.join("新名.txt").is_file());
        assert!(!folder.join("旧名.txt").exists());
        assert!(folder.join("新文件夹").join("里面.txt").is_file());
        assert!(!folder.join("旧文件夹").exists());
        assert!(res.messages.iter().any(|m| m.contains("已重命名：旧名.txt")));
        let batches = store.list_batches();
        assert_eq!(batches.len(), 1);
        assert_eq!(batches[0].kind, "ai");
        assert!(batches[0].title.contains("AI 智能增强"));
        assert_eq!(batches[0].moved_count(), 2);

        let undo = store.undo_batch(&batches[0].id).unwrap();
        assert_eq!(undo.restored, 2);
        assert!(folder.join("旧名.txt").is_file());
        assert!(folder.join("旧文件夹").join("里面.txt").is_file());
        assert!(!folder.join("新名.txt").exists());
    }

    #[test]
    fn rename_target_exists_errors() {
        let (_dir, mut store, box_id, folder) = setup();
        fs::write(folder.join("a.txt"), b"a").unwrap();
        fs::write(folder.join("b.txt"), b"b").unwrap();
        let err = store.ai_apply_plan(&box_id, "rename \"a.txt\" -> \"b.txt\"").unwrap_err();
        assert_eq!(err, "目标已存在");
        assert!(folder.join("a.txt").is_file());
        assert!(folder.join("b.txt").is_file());
        let err = store.ai_apply_plan(&box_id, "rename \"没有.txt\" -> \"x.txt\"").unwrap_err();
        assert!(err.contains("找不到要重命名的项目"));
    }

    #[test]
    fn move_creates_subfolder_and_is_undoable() {
        let (_dir, mut store, box_id, folder) = setup();
        fs::write(folder.join("报告.docx"), b"doc").unwrap();
        fs::write(folder.join("数据.xlsx"), b"xls").unwrap();
        let res = store
            .ai_apply_plan(&box_id, "move \"报告.docx\" -> \"文档\"\nmove \"数据.xlsx\" -> \"表格/2026\"")
            .unwrap();
        assert!(folder.join("文档").join("报告.docx").is_file());
        assert!(folder.join("表格").join("2026").join("数据.xlsx").is_file());
        assert!(!folder.join("报告.docx").exists());
        assert!(res.messages.iter().any(|m| m.contains("已移动：报告.docx")));
        let batches = store.list_batches();
        assert_eq!(batches.len(), 1);
        assert_eq!(batches[0].kind, "ai");
        assert_eq!(batches[0].title, "AI 智能增强（2 项）");
        assert_eq!(batches[0].moved_count(), 2);

        let undo = store.undo_batch(&batches[0].id).unwrap();
        assert_eq!(undo.restored, 2);
        assert!(folder.join("报告.docx").is_file());
        assert!(folder.join("数据.xlsx").is_file());
        assert!(!folder.join("文档").join("报告.docx").exists());
    }

    #[test]
    fn move_conflict_follows_policy() {
        let (_dir, mut store, box_id, folder) = setup();
        fs::write(folder.join("a.txt"), b"from-root").unwrap();
        fs::create_dir_all(folder.join("文档")).unwrap();
        fs::write(folder.join("文档").join("a.txt"), b"existing").unwrap();

        // 默认 rename：自动加编号，两个都保留
        store.ai_apply_plan(&box_id, "move \"a.txt\" -> \"文档\"").unwrap();
        assert_eq!(fs::read(folder.join("文档").join("a.txt")).unwrap(), b"existing");
        assert_eq!(fs::read(folder.join("文档").join("a (1).txt")).unwrap(), b"from-root");

        // skip：目标已存在就跳过
        store
            .update_settings(Settings {
                conflict_policy: "skip".into(),
                ..Default::default()
            })
            .unwrap();
        fs::write(folder.join("b.txt"), b"new").unwrap();
        fs::write(folder.join("文档").join("b.txt"), b"old").unwrap();
        let res = store.ai_apply_plan(&box_id, "move \"b.txt\" -> \"文档\"").unwrap();
        assert!(res.messages.iter().any(|m| m.contains("跳过")));
        assert!(folder.join("b.txt").is_file());
        assert_eq!(fs::read(folder.join("文档").join("b.txt")).unwrap(), b"old");
    }

    #[test]
    fn move_rejects_folders_and_outside_paths() {
        let (_dir, mut store, box_id, folder) = setup();
        fs::create_dir_all(folder.join("子文件夹")).unwrap();
        let err = store.ai_apply_plan(&box_id, "move \"子文件夹\" -> \"文档\"").unwrap_err();
        assert!(err.contains("只能移动文件"));
        let err = store.ai_apply_plan(&box_id, "mkdir \"../外面\"").unwrap_err();
        assert!(err.contains(".."));
        assert!(!folder.parent().unwrap().join("外面").exists());
        let err = store.ai_apply_plan(&box_id, "move \"不存在.txt\" -> \"文档\"").unwrap_err();
        assert!(err.contains("找不到要移动的文件"));
    }

    #[test]
    fn safe_direct_name_prefixes_reserved_devices() {
        assert_eq!(safe_direct_name("CON").unwrap(), "_CON");
        assert_eq!(safe_direct_name("con.txt").unwrap(), "_con.txt");
        assert_eq!(safe_direct_name("COM1").unwrap(), "_COM1");
        assert_eq!(safe_direct_name("LPT9.log").unwrap(), "_LPT9.log");
        assert_eq!(safe_direct_name("NUL").unwrap(), "_NUL");
        assert_eq!(safe_direct_name("报告.docx").unwrap(), "报告.docx");
        assert_eq!(safe_direct_name("com0").unwrap(), "com0");
        assert!(safe_direct_name("..").is_err());
        assert!(safe_direct_name("").is_err());
        // 计划里新建/重命名为保留名时自动加前缀
        let ops = parse_plan("mkdir \"CON\"\nrename \"a.txt\" -> \"NUL.txt\"").unwrap();
        assert_eq!(
            ops,
            vec![
                Op::Mkdir { path: "_CON".into() },
                Op::Rename { from: "a.txt".into(), to: "_NUL.txt".into() },
            ]
        );
    }

    #[test]
    fn box_must_exist_and_have_folder() {
        let (_dir, mut store, _box_id, _folder) = setup();
        let err = store.ai_apply_plan("no-such-box", "mkdir \"x\"").unwrap_err();
        assert_eq!(err, "盒子不存在");
        store.boxes.boxes.push(crate::models::BoxMeta {
            id: "empty-box".into(),
            name: "空".into(),
            ..Default::default()
        });
        let err = store.ai_apply_plan("empty-box", "mkdir \"x\"").unwrap_err();
        assert_eq!(err, "这个盒子还没有设置文件夹");
    }
}
