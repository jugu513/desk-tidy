use crate::models::PathsInfo;
use std::path::PathBuf;

pub const APP_DIR_NAME: &str = "桌面整理";
pub const EXE_NAME: &str = "DeskTidy.exe";
pub const IDENTIFIER: &str = "com.desktidy.app";

fn env_dir(key: &str) -> Option<PathBuf> {
    std::env::var(key)
        .ok()
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
}

/// 固定根目录：settings.json、logs/ 放这里，默认 %APPDATA%\桌面整理
pub fn root_dir() -> PathBuf {
    if let Some(dir) = env_dir("DESKTIDY_ROOT_DIR") {
        return dir;
    }
    dirs::data_dir()
        .unwrap_or_else(std::env::temp_dir)
        .join(APP_DIR_NAME)
}

/// 程序安装目录：%LOCALAPPDATA%\Programs\桌面整理
pub fn program_dir() -> PathBuf {
    if let Some(dir) = env_dir("DESKTIDY_PROGRAM_DIR") {
        return dir;
    }
    dirs::data_local_dir()
        .unwrap_or_else(std::env::temp_dir)
        .join("Programs")
        .join(APP_DIR_NAME)
}

/// WebView2 默认用户数据目录（Tauri 按 identifier 存放）
pub fn webview_dir() -> PathBuf {
    if let Some(dir) = env_dir("DESKTIDY_WEBVIEW_DIR") {
        return dir;
    }
    dirs::data_local_dir()
        .unwrap_or_else(std::env::temp_dir)
        .join(IDENTIFIER)
}

/// 用户桌面。用系统 API 取，OneDrive 重定向时也是真实路径。
pub fn desktop_dir() -> Option<PathBuf> {
    if let Some(dir) = env_dir("DESKTIDY_DESKTOP_DIR") {
        return Some(dir);
    }
    dirs::desktop_dir()
}

/// 公共桌面：%PUBLIC%\Desktop
pub fn public_desktop_dir() -> Option<PathBuf> {
    if let Some(dir) = env_dir("DESKTIDY_PUBLIC_DESKTOP_DIR") {
        return Some(dir);
    }
    let public = std::env::var("PUBLIC").ok().filter(|v| !v.trim().is_empty())?;
    let dir = PathBuf::from(public).join("Desktop");
    if dir.is_dir() {
        Some(dir)
    } else {
        None
    }
}

pub fn start_menu_dir() -> Option<PathBuf> {
    dirs::data_dir().map(|d| d.join("Microsoft").join("Windows").join("Start Menu").join("Programs"))
}

pub fn startup_dir() -> Option<PathBuf> {
    dirs::data_dir().map(|d| {
        d.join("Microsoft")
            .join("Windows")
            .join("Start Menu")
            .join("Programs")
            .join("Startup")
    })
}

pub fn documents_dir() -> PathBuf {
    dirs::document_dir().unwrap_or_else(|| dirs::home_dir().unwrap_or_else(std::env::temp_dir))
}

pub fn paths_info(data_dir: &std::path::Path) -> PathsInfo {
    PathsInfo {
        root_dir: root_dir().to_string_lossy().to_string(),
        data_dir: data_dir.to_string_lossy().to_string(),
        backups_dir: data_dir.join("backups").to_string_lossy().to_string(),
        program_dir: program_dir().to_string_lossy().to_string(),
        webview_dir: webview_dir().to_string_lossy().to_string(),
        desktop_dir: desktop_dir().map(|p| p.to_string_lossy().to_string()).unwrap_or_default(),
        public_desktop_dir: public_desktop_dir()
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_default(),
    }
}
