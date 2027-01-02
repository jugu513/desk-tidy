export interface WindowState {
  x: number;
  y: number;
  w: number;
  h: number;
  monitor: string;
  scale: number;
}

export interface FileEntry {
  name: string;
  is_dir: boolean;
  size: number;
  modified: string;
  ext: string;
}

export interface BoxDto {
  id: string;
  name: string;
  color: string;
  folder: string;
  opacity: number;
  pinned: boolean;
  visible: boolean;
  locked: boolean;
  window: WindowState | null;
  created_at: string;
  exists: boolean;
  files: FileEntry[];
  count: number;
  truncated: boolean;
}

export interface BoxInput {
  id?: string | null;
  name: string;
  color?: string | null;
  folder?: string | null;
  opacity?: number | null;
  pinned?: boolean | null;
  locked?: boolean | null;
}

export type ConflictPolicy = "rename" | "skip" | "overwrite";

export type AiMode = "fast" | "standard" | "precise";

export interface AiSettings {
  enabled: boolean;
  mode: AiMode;
  base_url: string;
  model: string;
  api_key: string;
}

export interface AiPlan {
  mode: string;
  plan: string;
  review: string;
  authorized: boolean;
  rounds: number;
  choice: string;
}

export interface AiApplyResult {
  messages: string[];
  history_id: string;
}

export interface AiHistoryEntry {
  id: string;
  at: string;
  instruction: string;
  mode: string;
  plan: string;
  review: string;
  authorized: boolean;
  rounds: number;
  choice: string;
  messages: string[];
  undoable: boolean;
  undone: boolean;
  undo_note: string;
  undo_data: string;
}

export interface Settings {
  version: number;
  theme: "light" | "dark" | "system";
  default_color: string;
  default_opacity: number;
  default_pinned: boolean;
  confirm_drop: boolean;
  box_view: "list" | "grid";
  autostart: boolean;
  hotkey_toggle_all: string;
  data_dir: string;
  backup_keep: number;
  last_backup: string | null;
  conflict_policy: ConflictPolicy;
  auto_archive_enabled: boolean;
  auto_archive_time: string;
  last_auto_archive: string | null;
  ai: AiSettings;
  layouts: LayoutPlan[];
  auto_archive_preview: boolean;
  broken_check_daily: boolean;
}

export interface LayoutBox {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface LayoutPlan {
  name: string;
  boxes: LayoutBox[];
}

export interface DuplicateMove {
  src: string;
}

export interface CategoryRule {
  key: string;
  name: string;
  folder: string;
  exts: string[];
  enabled: boolean;
  keywords: string[];
  regex: string;
  min_size_mb: number | null;
  max_size_mb: number | null;
  older_than_days: number | null;
}

export interface ArchiveRules {
  version: number;
  by_ext: boolean;
  by_time: boolean;
  older_days: number;
  older_folder: string;
  target_root: string;
  include_public: boolean;
  extra_dirs: string[];
  categories: CategoryRule[];
}

export interface ArchiveItem {
  src: string;
  dst: string;
  name: string;
  category: string;
  size: number;
  modified: string;
  age_days: number;
  renamed: boolean;
  from_public: boolean;
  source_dir: string;
  overwrite: boolean;
  conflict_skip: boolean;
  hash?: string;
}

export interface SkippedItem {
  name: string;
  path: string;
  reason: string;
}

export interface ArchivePreview {
  items: ArchiveItem[];
  skipped: SkippedItem[];
  target_root: string;
  desktop_dir: string;
  public_dir: string;
  conflict_policy: ConflictPolicy;
}

export interface MoveRecord {
  src: string;
  dst: string;
  status: "moved" | "skipped" | "failed";
  message: string;
  undone: boolean;
  undo_message: string;
}

export interface MoveBatch {
  id: string;
  kind: "archive" | "drop" | "shortcuts" | "ai" | "duplicates";
  title: string;
  created_at: string;
  items: MoveRecord[];
  undone_at: string | null;
}

export interface BrokenShortcut {
  name: string;
  path: string;
  target: string;
}

export interface UndoSkip {
  path: string;
  reason: string;
}

export interface UndoResult {
  restored: number;
  skipped: UndoSkip[];
  batch: MoveBatch;
}

export interface PathsInfo {
  root_dir: string;
  data_dir: string;
  backups_dir: string;
  program_dir: string;
  webview_dir: string;
  desktop_dir: string;
  public_desktop_dir: string;
}

export interface DataUsage {
  paths: PathsInfo;
  data_bytes: number;
  backups_bytes: number;
  backup_count: number;
  webview_bytes: number;
  program_bytes: number;
  box_count: number;
  batch_count: number;
}

export interface Bootstrap {
  settings: Settings;
  boxes: BoxDto[];
  rules: ArchiveRules;
  paths: PathsInfo;
  version: string;
}

export interface ImportResult {
  boxes: number;
  batches: number;
  skipped: number;
}
