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
}

export interface CategoryRule {
  key: string;
  name: string;
  folder: string;
  exts: string[];
  enabled: boolean;
}

export interface ArchiveRules {
  version: number;
  by_ext: boolean;
  by_time: boolean;
  older_days: number;
  older_folder: string;
  target_root: string;
  include_public: boolean;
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
  kind: "archive" | "drop";
  title: string;
  created_at: string;
  items: MoveRecord[];
  undone_at: string | null;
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
