use serde::{Deserialize, Serialize};

pub const DEFAULT_COLOR: &str = "yellow";
pub const DEFAULT_OPACITY: f64 = 0.92;
pub const DEFAULT_BOX_W: u32 = 260;
pub const DEFAULT_BOX_H: u32 = 300;
pub const COLORS: [&str; 7] = ["yellow", "pink", "blue", "green", "purple", "orange", "gray"];

fn default_version() -> u32 {
    1
}
fn default_true() -> bool {
    true
}
fn default_color() -> String {
    DEFAULT_COLOR.into()
}
fn default_opacity() -> f64 {
    DEFAULT_OPACITY
}
fn default_scale() -> f64 {
    1.0
}
fn default_theme() -> String {
    "system".into()
}
fn default_hotkey_toggle() -> String {
    "Ctrl+Alt+D".into()
}
fn default_backup_keep() -> u32 {
    10
}
fn default_box_view() -> String {
    "list".into()
}
fn default_older_days() -> u32 {
    30
}
fn default_older_folder() -> String {
    "归档".into()
}
fn default_confirm_drop() -> bool {
    true
}
fn default_categories() -> Vec<CategoryRule> {
    default_category_rules()
}
fn default_conflict_policy() -> String {
    "rename".into()
}
fn default_auto_archive_time() -> String {
    "21:00".into()
}
fn default_ai_mode() -> String {
    "standard".into()
}

/// 智能增强设置：默认用内置免费模型（讯飞星火 lite），接口地址 / 模型 / 密钥留空就用内置。
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct AiSettings {
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default = "default_ai_mode")]
    pub mode: String,
    #[serde(default)]
    pub base_url: String,
    #[serde(default)]
    pub model: String,
    #[serde(default)]
    pub api_key: String,
}

impl Default for AiSettings {
    fn default() -> Self {
        Self {
            enabled: true,
            mode: default_ai_mode(),
            base_url: String::new(),
            model: String::new(),
            api_key: String::new(),
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct AiPlan {
    pub mode: String,
    pub plan: String,
    pub review: String,
    pub authorized: bool,
    pub rounds: u32,
    #[serde(default)]
    pub choice: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct AiApplyResult {
    pub messages: Vec<String>,
    #[serde(default)]
    pub history_id: String,
}

#[derive(Clone, Debug, Default)]
pub struct AiApplyOutcome {
    pub messages: Vec<String>,
    pub batch_id: String,
    pub created_dirs: Vec<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct AiHistoryEntry {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub at: String,
    #[serde(default)]
    pub instruction: String,
    #[serde(default)]
    pub mode: String,
    #[serde(default)]
    pub plan: String,
    #[serde(default)]
    pub review: String,
    #[serde(default)]
    pub authorized: bool,
    #[serde(default)]
    pub rounds: u32,
    #[serde(default)]
    pub choice: String,
    #[serde(default)]
    pub messages: Vec<String>,
    #[serde(default)]
    pub undoable: bool,
    #[serde(default)]
    pub undone: bool,
    #[serde(default)]
    pub undo_note: String,
    #[serde(default)]
    pub undo_data: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct AiHistoryFile {
    #[serde(default = "default_version")]
    pub version: u32,
    #[serde(default)]
    pub entries: Vec<AiHistoryEntry>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct WindowState {
    pub x: i32,
    pub y: i32,
    pub w: u32,
    pub h: u32,
    #[serde(default)]
    pub monitor: String,
    #[serde(default = "default_scale")]
    pub scale: f64,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct BoxMeta {
    pub id: String,
    pub name: String,
    #[serde(default = "default_color")]
    pub color: String,
    #[serde(default)]
    pub folder: String,
    #[serde(default = "default_opacity")]
    pub opacity: f64,
    #[serde(default = "default_true")]
    pub pinned: bool,
    #[serde(default = "default_true")]
    pub visible: bool,
    #[serde(default)]
    pub locked: bool,
    #[serde(default)]
    pub window: Option<WindowState>,
    #[serde(default)]
    pub created_at: String,
}

impl Default for BoxMeta {
    fn default() -> Self {
        Self {
            id: String::new(),
            name: String::new(),
            color: default_color(),
            folder: String::new(),
            opacity: DEFAULT_OPACITY,
            pinned: true,
            visible: true,
            locked: false,
            window: None,
            created_at: String::new(),
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct BoxesFile {
    #[serde(default = "default_version")]
    pub version: u32,
    #[serde(default)]
    pub boxes: Vec<BoxMeta>,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct FileEntry {
    pub name: String,
    pub is_dir: bool,
    pub size: u64,
    pub modified: String,
    pub ext: String,
}

#[derive(Serialize, Clone, Debug)]
pub struct BoxDto {
    pub id: String,
    pub name: String,
    pub color: String,
    pub folder: String,
    pub opacity: f64,
    pub pinned: bool,
    pub visible: bool,
    pub locked: bool,
    pub window: Option<WindowState>,
    pub created_at: String,
    pub exists: bool,
    pub files: Vec<FileEntry>,
    pub count: usize,
    pub truncated: bool,
}

#[derive(Deserialize, Clone, Debug)]
pub struct BoxInput {
    #[serde(default)]
    pub id: Option<String>,
    pub name: String,
    #[serde(default)]
    pub color: Option<String>,
    #[serde(default)]
    pub folder: Option<String>,
    #[serde(default)]
    pub opacity: Option<f64>,
    #[serde(default)]
    pub pinned: Option<bool>,
    #[serde(default)]
    pub locked: Option<bool>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Settings {
    #[serde(default = "default_version")]
    pub version: u32,
    #[serde(default = "default_theme")]
    pub theme: String,
    #[serde(default = "default_color")]
    pub default_color: String,
    #[serde(default = "default_opacity")]
    pub default_opacity: f64,
    #[serde(default = "default_true")]
    pub default_pinned: bool,
    #[serde(default = "default_confirm_drop")]
    pub confirm_drop: bool,
    #[serde(default = "default_box_view")]
    pub box_view: String,
    #[serde(default = "default_true")]
    pub autostart: bool,
    #[serde(default = "default_hotkey_toggle")]
    pub hotkey_toggle_all: String,
    #[serde(default)]
    pub data_dir: String,
    #[serde(default = "default_backup_keep")]
    pub backup_keep: u32,
    #[serde(default)]
    pub last_backup: Option<String>,
    #[serde(default = "default_conflict_policy")]
    pub conflict_policy: String,
    #[serde(default)]
    pub auto_archive_enabled: bool,
    #[serde(default = "default_auto_archive_time")]
    pub auto_archive_time: String,
    #[serde(default)]
    pub last_auto_archive: Option<String>,
    #[serde(default)]
    pub ai: AiSettings,
    /// 布局方案：记录每个盒子的名字与窗口位置，最多 5 套
    #[serde(default)]
    pub layouts: Vec<LayoutPlan>,
    /// 自动归档前先确认
    #[serde(default)]
    pub auto_archive_preview: bool,
    /// 每天检查一次失效快捷方式，只在托盘提示数量
    #[serde(default = "default_true")]
    pub broken_check_daily: bool,
}

/// 布局方案里的一个盒子位置
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct LayoutBox {
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub x: i32,
    #[serde(default)]
    pub y: i32,
    #[serde(default)]
    pub w: u32,
    #[serde(default)]
    pub h: u32,
}

/// 布局方案：名称 + 各盒子位置
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct LayoutPlan {
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub boxes: Vec<LayoutBox>,
}

/// 重复文件移入 `_重复项` 的请求项
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct DuplicateMove {
    #[serde(default)]
    pub src: String,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            version: 1,
            theme: default_theme(),
            default_color: default_color(),
            default_opacity: DEFAULT_OPACITY,
            default_pinned: true,
            confirm_drop: true,
            box_view: default_box_view(),
            autostart: true,
            hotkey_toggle_all: default_hotkey_toggle(),
            data_dir: String::new(),
            backup_keep: default_backup_keep(),
            last_backup: None,
            conflict_policy: default_conflict_policy(),
            auto_archive_enabled: false,
            auto_archive_time: default_auto_archive_time(),
            last_auto_archive: None,
            ai: AiSettings::default(),
            layouts: Vec::new(),
            auto_archive_preview: false,
            broken_check_daily: true,
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct CategoryRule {
    pub key: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub folder: String,
    #[serde(default)]
    pub exts: Vec<String>,
    #[serde(default = "default_true")]
    pub enabled: bool,
    /// 文件名关键词，命中任意一个即可；空表示不限制
    #[serde(default)]
    pub keywords: Vec<String>,
    /// 文件名正则，选填；无效正则按不匹配处理
    #[serde(default)]
    pub regex: String,
    /// 大小范围（MB），None 表示不限
    #[serde(default)]
    pub min_size_mb: Option<f64>,
    #[serde(default)]
    pub max_size_mb: Option<f64>,
    /// 修改时间超过多少天，None 表示不限
    #[serde(default)]
    pub older_than_days: Option<u32>,
}

pub fn default_category_rules() -> Vec<CategoryRule> {
    let mk = |key: &str, name: &str, exts: &[&str]| CategoryRule {
        key: key.into(),
        name: name.into(),
        folder: name.into(),
        exts: exts.iter().map(|s| s.to_string()).collect(),
        enabled: true,
        keywords: Vec::new(),
        regex: String::new(),
        min_size_mb: None,
        max_size_mb: None,
        older_than_days: None,
    };
    vec![
        mk(
            "doc",
            "文档",
            &["doc", "docx", "pdf", "txt", "md", "xls", "xlsx", "ppt", "pptx", "csv", "wps", "rtf", "odt", "ods"],
        ),
        mk("image", "图片", &["jpg", "jpeg", "png", "gif", "bmp", "webp", "heic", "svg", "tif", "tiff", "psd"]),
        mk("archive", "压缩包", &["zip", "rar", "7z", "tar", "gz", "bz2", "xz"]),
        mk("installer", "安装包", &["exe", "msi", "msix", "appx"]),
        mk(
            "media",
            "音视频",
            &["mp3", "wav", "flac", "aac", "m4a", "ogg", "mp4", "mkv", "avi", "mov", "wmv", "flv", "webm", "m4v", "wma"],
        ),
        mk("other", "其他", &["lnk", "url", "iso", "ini", "log"]),
    ]
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct ArchiveRules {
    #[serde(default = "default_version")]
    pub version: u32,
    #[serde(default = "default_true")]
    pub by_ext: bool,
    #[serde(default = "default_true")]
    pub by_time: bool,
    #[serde(default = "default_older_days")]
    pub older_days: u32,
    #[serde(default = "default_older_folder")]
    pub older_folder: String,
    /// 归档目标根目录，留空表示 桌面\整理
    #[serde(default)]
    pub target_root: String,
    #[serde(default = "default_true")]
    pub include_public: bool,
    /// 额外来源目录，默认空（只处理桌面和公共桌面）
    #[serde(default)]
    pub extra_dirs: Vec<String>,
    #[serde(default = "default_categories")]
    pub categories: Vec<CategoryRule>,
}

impl Default for ArchiveRules {
    fn default() -> Self {
        Self {
            version: 1,
            by_ext: true,
            by_time: true,
            older_days: default_older_days(),
            older_folder: default_older_folder(),
            target_root: String::new(),
            include_public: true,
            extra_dirs: Vec::new(),
            categories: default_category_rules(),
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct ArchiveItem {
    pub src: String,
    pub dst: String,
    pub name: String,
    pub category: String,
    pub size: u64,
    pub modified: String,
    pub age_days: i64,
    #[serde(default)]
    pub renamed: bool,
    #[serde(default)]
    pub from_public: bool,
    #[serde(default)]
    pub source_dir: String,
    #[serde(default)]
    pub overwrite: bool,
    #[serde(default)]
    pub conflict_skip: bool,
    /// 同大小候选的内容哈希（FNV-1a 64，十六进制）；空表示未计算或已降级
    #[serde(default)]
    pub hash: String,
}

#[derive(Serialize, Clone, Debug)]
pub struct SkippedItem {
    pub name: String,
    pub path: String,
    pub reason: String,
}

#[derive(Serialize, Clone, Debug)]
pub struct ArchivePreview {
    pub items: Vec<ArchiveItem>,
    pub skipped: Vec<SkippedItem>,
    pub target_root: String,
    pub desktop_dir: String,
    pub public_dir: String,
    pub conflict_policy: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct BrokenShortcut {
    pub name: String,
    pub path: String,
    pub target: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct MoveRecord {
    pub src: String,
    pub dst: String,
    /// moved | skipped | failed
    pub status: String,
    #[serde(default)]
    pub message: String,
    #[serde(default)]
    pub undone: bool,
    #[serde(default)]
    pub undo_message: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct MoveBatch {
    pub id: String,
    /// archive | drop
    pub kind: String,
    pub title: String,
    pub created_at: String,
    #[serde(default)]
    pub items: Vec<MoveRecord>,
    #[serde(default)]
    pub undone_at: Option<String>,
}

impl MoveBatch {
    #[allow(dead_code)]
    pub fn moved_count(&self) -> usize {
        self.items.iter().filter(|i| i.status == "moved").count()
    }
    #[allow(dead_code)]
    pub fn undone_count(&self) -> usize {
        self.items.iter().filter(|i| i.status == "moved" && i.undone).count()
    }
    pub fn can_undo(&self) -> bool {
        self.items.iter().any(|i| i.status == "moved" && !i.undone)
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct MovesFile {
    #[serde(default = "default_version")]
    pub version: u32,
    #[serde(default)]
    pub batches: Vec<MoveBatch>,
}

#[derive(Serialize, Clone, Debug)]
pub struct UndoSkip {
    pub path: String,
    pub reason: String,
}

#[derive(Serialize, Clone, Debug)]
pub struct UndoResult {
    pub restored: usize,
    pub skipped: Vec<UndoSkip>,
    pub batch: MoveBatch,
}

#[derive(Serialize, Clone, Debug)]
pub struct PathsInfo {
    pub root_dir: String,
    pub data_dir: String,
    pub backups_dir: String,
    pub program_dir: String,
    pub webview_dir: String,
    pub desktop_dir: String,
    pub public_desktop_dir: String,
}

#[derive(Serialize, Clone, Debug)]
pub struct DataUsage {
    pub paths: PathsInfo,
    pub data_bytes: u64,
    pub backups_bytes: u64,
    pub backup_count: usize,
    pub webview_bytes: u64,
    pub program_bytes: u64,
    pub box_count: usize,
    pub batch_count: usize,
}

#[derive(Serialize, Clone, Debug)]
pub struct Bootstrap {
    pub settings: Settings,
    pub boxes: Vec<BoxDto>,
    pub rules: ArchiveRules,
    pub paths: PathsInfo,
    pub version: String,
}

#[derive(Serialize, Clone, Debug)]
pub struct ImportResult {
    pub boxes: usize,
    pub batches: usize,
    pub skipped: usize,
}

pub fn valid_color(c: &str) -> String {
    if COLORS.contains(&c) {
        c.to_string()
    } else {
        DEFAULT_COLOR.to_string()
    }
}
