#![allow(dead_code)]

use crate::models::BrokenShortcut;
use crate::paths;
use std::fs;
use std::path::{Path, PathBuf};

/// 从 .url 文件内容里取 URL= 的值（不区分大小写）
pub fn parse_url_target(content: &str) -> Option<String> {
    for line in content.lines() {
        let t = line.trim();
        if t.len() >= 4 && t.is_char_boundary(4) && t[..4].eq_ignore_ascii_case("URL=") {
            let v = t[4..].trim();
            if !v.is_empty() {
                return Some(v.to_string());
            }
        }
    }
    None
}

fn hex_val(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

fn percent_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out: Vec<u8> = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(h), Some(l)) = (hex_val(bytes[i + 1]), hex_val(bytes[i + 2])) {
                out.push(h * 16 + l);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).to_string()
}

/// .url 里的 URL= 值如果是本地文件，返回本地路径；网络地址（http/https/ftp/mailto 等）返回 None，无法判断是否失效
pub fn url_local_target(raw: &str) -> Option<String> {
    let v = raw.trim();
    if v.is_empty() {
        return None;
    }
    let lower = v.to_lowercase();
    if lower.starts_with("file:") {
        let rest = v[5..].trim();
        let (rest, unc) = if let Some(r) = rest.strip_prefix("///") {
            (r, false)
        } else if let Some(r) = rest.strip_prefix("//") {
            (r, true)
        } else {
            (rest, false)
        };
        let decoded = percent_decode(rest);
        let norm = if !unc && decoded.starts_with('/') && decoded.as_bytes().get(2) == Some(&b':') {
            decoded[1..].to_string()
        } else {
            decoded
        };
        let norm = norm.replace('/', "\\");
        return Some(if unc { format!("\\\\{norm}") } else { norm });
    }
    if lower.contains("://") || lower.starts_with("mailto:") || lower.starts_with("javascript:") {
        return None;
    }
    if let Some(idx) = lower.find(':') {
        let scheme = &lower[..idx];
        let is_drive = scheme.len() == 1 && scheme.chars().all(|c| c.is_ascii_alphabetic());
        let is_path_like = v.starts_with('/') || v.starts_with("\\\\") || v.starts_with("./") || v.starts_with("../");
        let looks_scheme = !scheme.is_empty()
            && scheme
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '+' || c == '-' || c == '.');
        if !is_drive && !is_path_like && looks_scheme {
            return None;
        }
    }
    Some(v.to_string())
}

/// 读文本文件，兼容 UTF-8（带/不带 BOM）和 UTF-16LE
fn read_text_file(path: &Path) -> Option<String> {
    let bytes = fs::read(path).ok()?;
    if bytes.is_empty() {
        return Some(String::new());
    }
    if bytes.len() >= 2 && bytes[0] == 0xFF && bytes[1] == 0xFE {
        let u16s: Vec<u16> = bytes[2..].chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
        return Some(String::from_utf16_lossy(&u16s));
    }
    if bytes.len() >= 3 && bytes[0] == 0xEF && bytes[1] == 0xBB && bytes[2] == 0xBF {
        return Some(String::from_utf8_lossy(&bytes[3..]).to_string());
    }
    if bytes.len() >= 4 && bytes[1] == 0 && bytes[3] == 0 {
        let u16s: Vec<u16> = bytes.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
        return Some(String::from_utf16_lossy(&u16s));
    }
    Some(String::from_utf8_lossy(&bytes).to_string())
}

fn shortcut_dirs() -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = Vec::new();
    if let Some(d) = paths::desktop_dir() {
        dirs.push(d);
    }
    if let Some(p) = paths::public_desktop_dir() {
        let key = p.to_string_lossy().to_lowercase();
        if !dirs.iter().any(|d| d.to_string_lossy().to_lowercase() == key) {
            dirs.push(p);
        }
    }
    dirs
}

fn is_shortcut_name(name: &str) -> bool {
    let lower = name.to_lowercase();
    lower.ends_with(".lnk") || lower.ends_with(".url")
}

#[cfg(windows)]
fn ps_quote(s: &str) -> String {
    format!("'{}'", s.replace('\'', "''"))
}

#[cfg(windows)]
fn base64_encode(data: &[u8]) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::new();
    for chunk in data.chunks(3) {
        let b0 = chunk[0];
        let b1 = *chunk.get(1).unwrap_or(&0);
        let b2 = *chunk.get(2).unwrap_or(&0);
        let n = ((b0 as u32) << 16) | ((b1 as u32) << 8) | b2 as u32;
        out.push(T[((n >> 18) & 63) as usize] as char);
        out.push(T[((n >> 12) & 63) as usize] as char);
        out.push(if chunk.len() > 1 { T[((n >> 6) & 63) as usize] as char } else { '=' });
        out.push(if chunk.len() > 2 { T[(n & 63) as usize] as char } else { '=' });
    }
    out
}

#[cfg(windows)]
fn encode_utf16_base64(script: &str) -> String {
    let bytes: Vec<u8> = script.encode_utf16().flat_map(|u| u.to_le_bytes()).collect();
    base64_encode(&bytes)
}

/// 用 PowerShell 的 WScript.Shell 读取 .lnk 目标，一次批量查一批
#[cfg(windows)]
fn lnk_targets(paths: &[PathBuf]) -> Vec<Option<String>> {
    use std::os::windows::process::CommandExt;
    let mut out: Vec<Option<String>> = vec![None; paths.len()];
    const CHUNK: usize = 40;
    for (chunk_idx, chunk) in paths.chunks(CHUNK).enumerate() {
        let list = chunk
            .iter()
            .map(|p| ps_quote(&p.to_string_lossy()))
            .collect::<Vec<_>>()
            .join(",");
        let script = [
            "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8".to_string(),
            "$sh = New-Object -ComObject WScript.Shell".to_string(),
            format!("$paths = @({list})"),
            "for ($i = 0; $i -lt $paths.Count; $i++) {".to_string(),
            "  try { $l = $sh.CreateShortcut($paths[$i]); Write-Output ('DTR' + [char]9 + $i + [char]9 + $l.TargetPath) } catch { Write-Output ('DTR' + [char]9 + $i + [char]9) }".to_string(),
            "}".to_string(),
        ]
        .join("\n");
        let encoded = encode_utf16_base64(&script);
        let result = std::process::Command::new("powershell")
            .args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", &encoded])
            .creation_flags(0x08000000)
            .output();
        let Ok(output) = result else {
            crate::install::log_startup("读取 .lnk 目标失败：无法启动 PowerShell");
            continue;
        };
        let text = String::from_utf8_lossy(&output.stdout);
        for line in text.lines() {
            let parts: Vec<&str> = line.splitn(3, '\t').collect();
            if parts.len() >= 3 && parts[0].trim() == "DTR" {
                if let Ok(i) = parts[1].trim().parse::<usize>() {
                    let target = parts[2].trim().to_string();
                    if i < chunk.len() {
                        out[chunk_idx * CHUNK + i] = if target.is_empty() { None } else { Some(target) };
                    }
                }
            }
        }
    }
    out
}

/// 扫描桌面和公共桌面的 .lnk / .url，找出目标已经不存在的快捷方式。只读，不动文件。
pub fn find_broken_shortcuts() -> Vec<BrokenShortcut> {
    #[cfg(not(windows))]
    {
        Vec::new()
    }
    #[cfg(windows)]
    {
        let mut url_files: Vec<(String, PathBuf)> = Vec::new();
        let mut lnk_files: Vec<(String, PathBuf)> = Vec::new();
        for dir in shortcut_dirs() {
            if !dir.is_dir() {
                continue;
            }
            let mut entries: Vec<fs::DirEntry> = fs::read_dir(&dir).map(|rd| rd.flatten().collect()).unwrap_or_default();
            entries.sort_by_key(|e| e.file_name().to_string_lossy().to_lowercase());
            for entry in entries {
                let name = entry.file_name().to_string_lossy().to_string();
                let path = entry.path();
                if !path.is_file() || !is_shortcut_name(&name) || crate::mover::is_system_file(&name) {
                    continue;
                }
                if name.to_lowercase().ends_with(".url") {
                    url_files.push((name, path));
                } else {
                    lnk_files.push((name, path));
                }
            }
        }
        let mut out: Vec<BrokenShortcut> = Vec::new();
        for (name, path) in &url_files {
            let Some(content) = read_text_file(path) else {
                continue;
            };
            if content.trim().is_empty() {
                continue;
            }
            let path_str = path.to_string_lossy().to_string();
            match parse_url_target(&content) {
                None => out.push(BrokenShortcut {
                    name: name.clone(),
                    path: path_str,
                    target: String::new(),
                }),
                Some(raw) => {
                    if let Some(local) = url_local_target(&raw) {
                        // 编码识别不了时可能出现替换符，宁可不报
                        if local.contains('\u{FFFD}') {
                            continue;
                        }
                        let candidate = if Path::new(&local).is_absolute() {
                            PathBuf::from(&local)
                        } else {
                            path.parent().map(|p| p.join(&local)).unwrap_or_else(|| PathBuf::from(&local))
                        };
                        if !candidate.exists() {
                            out.push(BrokenShortcut {
                                name: name.clone(),
                                path: path_str,
                                target: local,
                            });
                        }
                    }
                }
            }
        }
        let lnk_paths: Vec<PathBuf> = lnk_files.iter().map(|(_, p)| p.clone()).collect();
        let targets = lnk_targets(&lnk_paths);
        for ((name, path), target) in lnk_files.iter().zip(targets.into_iter()) {
            let Some(t) = target else { continue };
            let t = t.trim().to_string();
            if t.is_empty() {
                continue;
            }
            if !Path::new(&t).exists() {
                out.push(BrokenShortcut {
                    name: name.clone(),
                    path: path.to_string_lossy().to_string(),
                    target: t,
                });
            }
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn parse_url_target_reads_ini_value() {
        let content = "[InternetShortcut]\r\nIDList=\r\nURL=file:///C:/Users/me/doc.pdf\r\nIconIndex=0\r\n";
        assert_eq!(parse_url_target(content).unwrap(), "file:///C:/Users/me/doc.pdf");
        assert_eq!(parse_url_target("url=https://example.com").as_deref(), Some("https://example.com"));
        assert_eq!(parse_url_target("[InternetShortcut]\nURL=https://example.com\n").unwrap(), "https://example.com");
        assert_eq!(parse_url_target("URL=  \n"), None);
        assert_eq!(parse_url_target("没有链接"), None);
    }

    #[test]
    fn url_local_target_distinguishes_local_and_web() {
        assert_eq!(url_local_target("https://example.com").as_deref(), None);
        assert_eq!(url_local_target("http://example.com/a.txt").as_deref(), None);
        assert_eq!(url_local_target("mailto:a@b.com").as_deref(), None);
        assert_eq!(url_local_target("steam://rungameid/1").as_deref(), None);
        assert_eq!(url_local_target("ms-settings:display").as_deref(), None);
        assert_eq!(url_local_target("C:\\Users\\me\\doc.pdf").as_deref(), Some("C:\\Users\\me\\doc.pdf"));
        assert_eq!(
            url_local_target("file:///C:/Users/me/my%20doc.pdf").as_deref(),
            Some("C:\\Users\\me\\my doc.pdf")
        );
        assert_eq!(
            url_local_target("file://server/share/a.txt").as_deref(),
            Some("\\\\server\\share\\a.txt")
        );
        assert_eq!(url_local_target("D:/资料/报表.xlsx").as_deref(), Some("D:/资料/报表.xlsx"));
    }

    #[test]
    fn read_text_file_handles_utf16_and_utf8() {
        let dir = tempdir().unwrap();
        let p1 = dir.path().join("a.url");
        fs::write(&p1, "[InternetShortcut]\nURL=https://example.com\n").unwrap();
        assert!(read_text_file(&p1).unwrap().contains("URL=https://example.com"));

        let p2 = dir.path().join("b.url");
        let mut bytes: Vec<u8> = vec![0xFF, 0xFE];
        for u in "[InternetShortcut]\nURL=https://例子.com\n".encode_utf16() {
            bytes.extend_from_slice(&u.to_le_bytes());
        }
        fs::write(&p2, bytes).unwrap();
        assert!(read_text_file(&p2).unwrap().contains("https://例子.com"));
    }
}
