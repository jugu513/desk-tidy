use crate::models::*;
use crate::mover::{fmt_time, is_system_file, sanitize_folder_name, unique_path_with};
use chrono::{DateTime, Local};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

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

/// 按规则决定一个文件去哪：返回 (分类显示名, 目标文件夹名)。不匹配返回 None。
pub fn classify(rules: &ArchiveRules, name: &str, age_days: i64) -> Option<(String, String)> {
    if rules.by_time && age_days >= rules.older_days.max(1) as i64 {
        let folder = sanitize_folder_name(&rules.older_folder, "归档");
        return Some(("归档".to_string(), folder));
    }
    if !rules.by_ext {
        return None;
    }
    let ext = Path::new(name)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase();
    if !ext.is_empty() {
        for c in &rules.categories {
            if !c.enabled || c.key == "other" {
                continue;
            }
            if c.exts
                .iter()
                .any(|e| e.trim().trim_start_matches('.').eq_ignore_ascii_case(&ext))
            {
                return Some((display_name(c), folder_of(c)));
            }
        }
    }
    rules
        .categories
        .iter()
        .find(|c| c.key == "other" && c.enabled)
        .map(|c| (display_name(c), folder_of(c)))
}

/// 扫描桌面和公共桌面，算出将移动哪些文件。只读，不动文件。
pub fn plan_archive(
    rules: &ArchiveRules,
    desktop: &Path,
    public: Option<&Path>,
    now: DateTime<Local>,
) -> ArchivePreview {
    let target_root = target_root_of(rules, desktop);
    let mut items: Vec<ArchiveItem> = Vec::new();
    let mut skipped: Vec<SkippedItem> = Vec::new();
    let mut reserved: HashSet<String> = HashSet::new();

    let mut dirs: Vec<(&Path, bool)> = vec![(desktop, false)];
    if rules.include_public {
        if let Some(p) = public {
            if p != desktop {
                dirs.push((p, true));
            }
        }
    }

    for (dir, from_public) in dirs {
        if !dir.is_dir() {
            continue;
        }
        let mut entries: Vec<fs::DirEntry> = fs::read_dir(dir).map(|rd| rd.flatten().collect()).unwrap_or_default();
        entries.sort_by_key(|e| e.file_name().to_string_lossy().to_lowercase());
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
            let Some((category, folder)) = classify(rules, &name, age_days) else {
                skipped.push(SkippedItem {
                    name,
                    path: path_str,
                    reason: "没有匹配的规则".into(),
                });
                continue;
            };
            let folder_dir = target_root.join(&folder);
            let (dst, renamed) = unique_path_with(&folder_dir, &name, &mut reserved);
            items.push(ArchiveItem {
                src: path_str,
                dst: dst.to_string_lossy().to_string(),
                name,
                category,
                size: meta.len(),
                modified: fmt_time(modified),
                age_days,
                renamed,
                from_public,
            });
        }
    }

    ArchivePreview {
        items,
        skipped,
        target_root: target_root.to_string_lossy().to_string(),
        desktop_dir: desktop.to_string_lossy().to_string(),
        public_dir: public.map(|p| p.to_string_lossy().to_string()).unwrap_or_default(),
    }
}

/// 校验并整理用户保存的规则
pub fn normalize_rules(mut rules: ArchiveRules) -> ArchiveRules {
    rules.version = 1;
    rules.older_days = rules.older_days.clamp(1, 3650);
    rules.older_folder = sanitize_folder_name(&rules.older_folder, "归档");
    rules.target_root = rules.target_root.trim().to_string();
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
    }
    rules
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::Duration;
    use std::fs::File;
    use tempfile::tempdir;

    fn touch(dir: &Path, name: &str) {
        File::create(dir.join(name)).unwrap();
    }

    #[test]
    fn classify_by_extension_and_catch_all() {
        let rules = ArchiveRules {
            by_time: false,
            ..Default::default()
        };
        assert_eq!(classify(&rules, "报告.docx", 0).unwrap(), ("文档".to_string(), "文档".to_string()));
        assert_eq!(classify(&rules, "照片.JPG", 0).unwrap(), ("图片".to_string(), "图片".to_string()));
        assert_eq!(classify(&rules, "包.7z", 0).unwrap(), ("压缩包".to_string(), "压缩包".to_string()));
        assert_eq!(classify(&rules, "setup.exe", 0).unwrap(), ("安装包".to_string(), "安装包".to_string()));
        assert_eq!(classify(&rules, "视频.mp4", 0).unwrap(), ("音视频".to_string(), "音视频".to_string()));
        assert_eq!(classify(&rules, "微信.lnk", 0).unwrap(), ("其他".to_string(), "其他".to_string()));
        assert_eq!(classify(&rules, "网页.url", 0).unwrap(), ("其他".to_string(), "其他".to_string()));
        assert_eq!(classify(&rules, "未知.xyz", 0).unwrap(), ("其他".to_string(), "其他".to_string()));
        assert_eq!(classify(&rules, "没有扩展名", 0).unwrap(), ("其他".to_string(), "其他".to_string()));
    }

    #[test]
    fn classify_older_goes_to_archive_first() {
        let rules = ArchiveRules {
            older_days: 30,
            ..Default::default()
        };
        assert_eq!(classify(&rules, "旧照片.jpg", 45).unwrap(), ("归档".to_string(), "归档".to_string()));
        assert_eq!(classify(&rules, "新照片.jpg", 3).unwrap(), ("图片".to_string(), "图片".to_string()));
        assert_eq!(classify(&rules, "正好30天.jpg", 30).unwrap().0, "归档");
        assert_eq!(classify(&rules, "29天.jpg", 29).unwrap().0, "图片");
    }

    #[test]
    fn disabled_rules_skip() {
        let mut rules = ArchiveRules {
            by_time: false,
            ..Default::default()
        };
        rules.categories.iter_mut().for_each(|c| {
            if c.key == "image" {
                c.enabled = false;
            }
        });
        // 图片分类关掉后走「其他」
        assert_eq!(classify(&rules, "a.png", 0).unwrap().0, "其他");
        rules.categories.iter_mut().for_each(|c| {
            if c.key == "other" {
                c.enabled = false;
            }
        });
        assert!(classify(&rules, "a.png", 0).is_none());
        let rules2 = ArchiveRules {
            by_ext: false,
            by_time: false,
            ..Default::default()
        };
        assert!(classify(&rules2, "a.docx", 0).is_none());
    }

    #[test]
    fn custom_folder_names() {
        let mut rules = ArchiveRules {
            by_time: false,
            older_folder: "旧文件".into(),
            ..Default::default()
        };
        rules.categories.iter_mut().for_each(|c| {
            if c.key == "doc" {
                c.folder = "文档资料".into();
            }
            if c.key == "image" {
                c.folder = "图片/素材".into(); // 非法字符被清掉
            }
        });
        assert_eq!(classify(&rules, "a.docx", 0).unwrap().1, "文档资料");
        assert_eq!(classify(&rules, "a.png", 0).unwrap().1, "图片素材");
        let rules2 = ArchiveRules {
            by_time: true,
            older_days: 5,
            ..rules
        };
        assert_eq!(classify(&rules2, "a.docx", 10).unwrap().1, "旧文件");
        assert_eq!(classify(&rules2, "a.docx", 3).unwrap().1, "文档资料");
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
        let preview = plan_archive(&rules, &desktop, None, now);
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
        assert!(doc.dst.ends_with("整理/文档/报告 (1).docx") || doc.dst.ends_with("整理\\文档\\报告 (1).docx"));
        let png = preview.items.iter().find(|i| i.name == "照片.png").unwrap();
        assert!(!png.renamed);
        assert_eq!(png.category, "图片");

        let reasons: Vec<String> = preview.skipped.iter().map(|s| s.reason.clone()).collect();
        assert!(reasons.iter().any(|r| r == "系统文件"));
        assert!(reasons.iter().any(|r| r == "文件夹"));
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
        let preview = plan_archive(&rules, &desktop, Some(&public), future);
        assert_eq!(preview.items.len(), 2);
        for it in &preview.items {
            assert_eq!(it.category, "归档");
            assert!(it.dst.contains("整理") && it.dst.contains("归档"));
        }
        assert!(preview.items.iter().any(|i| i.from_public && i.name == "公共文件.txt"));
        assert!(preview.items.iter().any(|i| !i.from_public && i.name == "新文件.txt"));

        // 现在看：文件都不旧，按扩展名归到 文档
        let preview2 = plan_archive(&rules, &desktop, Some(&public), Local::now());
        assert_eq!(preview2.items.len(), 2);
        for it in &preview2.items {
            assert_eq!(it.category, "文档");
        }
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
            categories: vec![CategoryRule {
                key: " DOC ".into(),
                name: " 文档 ".into(),
                folder: "资料".into(),
                exts: vec![".DOCX".into(), "docx".into(), " pdf ".into(), "a/b".into()],
                enabled: true,
            }],
            ..Default::default()
        };
        let n = normalize_rules(rules);
        assert_eq!(n.older_days, 1);
        assert_eq!(n.older_folder, "归档");
        assert_eq!(n.target_root, "归档");
        assert_eq!(n.categories[0].key, "doc");
        assert_eq!(n.categories[0].name, "文档");
        assert_eq!(n.categories[0].exts, vec!["docx".to_string(), "pdf".to_string()]);
        let empty = normalize_rules(ArchiveRules {
            categories: vec![],
            ..Default::default()
        });
        assert_eq!(empty.categories.len(), 6);
    }
}
