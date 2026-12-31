import type * as T from "./types";

const KEY = "desktidy-mock-v1";

const DESKTOP = "C:\\Users\\你\\Desktop";
const PUBLIC = "C:\\Users\\Public\\Desktop";

interface MockBox {
  id: string;
  name: string;
  color: string;
  folder: string;
  opacity: number;
  pinned: boolean;
  visible: boolean;
  window: T.WindowState | null;
  created_at: string;
}

interface MockState {
  boxes: MockBox[];
  folders: Record<string, T.FileEntry[]>;
  desktop: T.FileEntry[];
  publicDesktop: T.FileEntry[];
  rules: T.ArchiveRules;
  batches: T.MoveBatch[];
  settings: T.Settings;
}

const listeners = new Map<string, Set<(p: any) => void>>();

function emit(name: string, payload: any = null): void {
  listeners.get(name)?.forEach((cb) => {
    try {
      cb(payload);
    } catch (e) {
      console.error(e);
    }
  });
}

export function mockListen(name: string, cb: (p: any) => void): () => void {
  if (!listeners.has(name)) listeners.set(name, new Set());
  listeners.get(name)!.add(cb);
  return () => listeners.get(name)?.delete(cb);
}

function nowIso(): string {
  return new Date().toISOString();
}

function joinPath(dir: string, name: string): string {
  return `${dir.replace(/[\\/]+$/, "")}\\${name}`;
}

function dirname(p: string): string {
  const s = p.replace(/[\\/]+$/, "");
  const idx = Math.max(s.lastIndexOf("\\"), s.lastIndexOf("/"));
  return idx <= 0 ? s : s.slice(0, idx);
}

function basename(p: string): string {
  const s = p.replace(/[\\/]+$/, "");
  const parts = s.split(/[\\/]/);
  return parts[parts.length - 1] || s;
}

function extOf(name: string): string {
  const idx = name.lastIndexOf(".");
  return idx > 0 ? name.slice(idx + 1).toLowerCase() : "";
}

function splitName(name: string): { stem: string; ext: string } {
  const idx = name.lastIndexOf(".");
  if (idx > 0) return { stem: name.slice(0, idx), ext: name.slice(idx) };
  return { stem: name, ext: "" };
}

function isSystemFile(name: string): boolean {
  const lower = name.toLowerCase();
  return lower === "desktop.ini" || lower === "thumbs.db" || lower === ".ds_store" || lower.startsWith("~$");
}

function sanitizeFolder(raw: string, fallback: string): string {
  const s = raw
    .trim()
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "")
    .replace(/^\.+|\.+$/g, "")
    .trim();
  return s || fallback;
}

function mkFile(name: string, sizeKB: number, ageDays: number, now: number): T.FileEntry {
  return {
    name,
    is_dir: false,
    size: Math.round(sizeKB * 1024),
    modified: new Date(now - ageDays * 86400000).toISOString(),
    ext: extOf(name),
  };
}

function mkDir(name: string, ageDays: number, now: number): T.FileEntry {
  return { name, is_dir: true, size: 0, modified: new Date(now - ageDays * 86400000).toISOString(), ext: "" };
}

function defaultRules(): T.ArchiveRules {
  return {
    version: 1,
    by_ext: true,
    by_time: true,
    older_days: 30,
    older_folder: "归档",
    target_root: "",
    include_public: true,
    categories: [
      { key: "doc", name: "文档", folder: "文档", exts: ["doc", "docx", "pdf", "txt", "md", "xls", "xlsx", "ppt", "pptx", "csv", "wps", "rtf", "odt", "ods"], enabled: true },
      { key: "image", name: "图片", folder: "图片", exts: ["jpg", "jpeg", "png", "gif", "bmp", "webp", "heic", "svg", "tif", "tiff", "psd"], enabled: true },
      { key: "archive", name: "压缩包", folder: "压缩包", exts: ["zip", "rar", "7z", "tar", "gz", "bz2", "xz"], enabled: true },
      { key: "installer", name: "安装包", folder: "安装包", exts: ["exe", "msi", "msix", "appx"], enabled: true },
      { key: "media", name: "音视频", folder: "音视频", exts: ["mp3", "wav", "flac", "aac", "m4a", "ogg", "mp4", "mkv", "avi", "mov", "wmv", "flv", "webm", "m4v", "wma"], enabled: true },
      { key: "other", name: "其他", folder: "其他", exts: ["lnk", "url", "iso", "ini", "log"], enabled: true },
    ],
  };
}

function defaultSettings(): T.Settings {
  return {
    version: 1,
    theme: "system",
    default_color: "yellow",
    default_opacity: 0.92,
    default_pinned: true,
    confirm_drop: true,
    box_view: "list",
    autostart: true,
    hotkey_toggle_all: "Ctrl+Alt+D",
    data_dir: "",
    backup_keep: 10,
    last_backup: null,
  };
}

function seedState(): MockState {
  const now = Date.now();
  const workFolder = joinPath(DESKTOP, "工作");
  const mediaFolder = joinPath(DESKTOP, "素材");
  return {
    boxes: [
      { id: "b-demo-1", name: "工作", color: "blue", folder: workFolder, opacity: 0.92, pinned: true, visible: true, window: null, created_at: nowIso() },
      { id: "b-demo-2", name: "素材", color: "pink", folder: mediaFolder, opacity: 0.92, pinned: true, visible: true, window: null, created_at: nowIso() },
    ],
    folders: {
      [workFolder]: [mkFile("周报.docx", 22, 1, now), mkFile("项目计划.xlsx", 40, 2, now), mkFile("客户名单.csv", 6, 3, now)],
      [mediaFolder]: [mkFile("封面.png", 900, 2, now), mkFile("背景.jpg", 1500, 4, now)],
    },
    desktop: [
      mkFile("会议纪要.docx", 24, 0.1, now),
      mkFile("预算表.xlsx", 18, 1, now),
      mkFile("截图_2026.png", 820, 0.2, now),
      mkFile("旅行照片.jpg", 2300, 2, now),
      mkFile("项目资料.zip", 15400, 0.3, now),
      mkFile("安装包_v2.exe", 68000, 1, now),
      mkFile("演示视频.mp4", 42000, 0.5, now),
      mkFile("微信.lnk", 1, 0.4, now),
      mkFile("网页.url", 1, 1, now),
      mkFile("2025年总结.docx", 30, 45, now),
      mkFile("旧项目备份.rar", 52000, 60, now),
      mkFile("desktop.ini", 1, 10, now),
      mkDir("临时文件夹", 5, now),
    ],
    publicDesktop: [mkFile("公共文档.pdf", 120, 2, now)],
    rules: defaultRules(),
    batches: [],
    settings: defaultSettings(),
  };
}

function load(): MockState {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as MockState;
      const base = seedState();
      parsed.settings = { ...defaultSettings(), ...parsed.settings };
      parsed.rules = { ...defaultRules(), ...parsed.rules };
      if (!Array.isArray(parsed.rules.categories) || parsed.rules.categories.length === 0) parsed.rules.categories = defaultRules().categories;
      if (!Array.isArray(parsed.boxes)) parsed.boxes = base.boxes;
      if (!parsed.folders) parsed.folders = base.folders;
      if (!Array.isArray(parsed.desktop)) parsed.desktop = base.desktop;
      if (!Array.isArray(parsed.publicDesktop)) parsed.publicDesktop = base.publicDesktop;
      if (!Array.isArray(parsed.batches)) parsed.batches = [];
      return parsed;
    }
  } catch {
    /* ignore */
  }
  const s = seedState();
  save(s);
  return s;
}

function save(s: MockState): void {
  localStorage.setItem(KEY, JSON.stringify(s));
}

function sortEntries(entries: T.FileEntry[]): T.FileEntry[] {
  return [...entries].sort((a, b) => Number(b.is_dir) - Number(a.is_dir) || a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
}

function boxDto(s: MockState, b: MockBox): T.BoxDto {
  const exists = Object.prototype.hasOwnProperty.call(s.folders, b.folder);
  const files = exists ? sortEntries(s.folders[b.folder]) : [];
  return { ...b, exists, files, count: files.length, truncated: false };
}

function arrayForDir(s: MockState, dir: string): T.FileEntry[] | undefined {
  const d = dir.toLowerCase();
  if (d === DESKTOP.toLowerCase()) return s.desktop;
  if (d === PUBLIC.toLowerCase()) return s.publicDesktop;
  if (s.folders[dir]) return s.folders[dir];
  const key = Object.keys(s.folders).find((k) => k.toLowerCase() === d);
  return key ? s.folders[key] : undefined;
}

function allocName(reserved: Set<string>, name: string): { name: string; renamed: boolean } {
  if (!reserved.has(name.toLowerCase())) {
    reserved.add(name.toLowerCase());
    return { name, renamed: false };
  }
  const { stem, ext } = splitName(name);
  for (let i = 1; i < 10000; i++) {
    const cand = ext ? `${stem} (${i})${ext}` : `${stem} (${i})`;
    if (!reserved.has(cand.toLowerCase())) {
      reserved.add(cand.toLowerCase());
      return { name: cand, renamed: true };
    }
  }
  const fallback = `${stem}-${Math.floor(Math.random() * 9000 + 1000)}`;
  reserved.add(fallback.toLowerCase());
  return { name: fallback, renamed: true };
}

function targetRootOf(rules: T.ArchiveRules): string {
  const t = rules.target_root.trim();
  if (!t) return joinPath(DESKTOP, "整理");
  if (/^[A-Za-z]:[\\/]/.test(t) || t.startsWith("/") || t.startsWith("\\\\")) return t;
  return joinPath(DESKTOP, t);
}

function classify(rules: T.ArchiveRules, name: string, ageDays: number): { category: string; folder: string } | null {
  const older = Math.max(1, Number(rules.older_days) || 1);
  if (rules.by_time && ageDays >= older) {
    return { category: "归档", folder: sanitizeFolder(rules.older_folder, "归档") };
  }
  if (!rules.by_ext) return null;
  const ext = extOf(name);
  if (ext) {
    for (const c of rules.categories) {
      if (!c.enabled || c.key === "other") continue;
      if (c.exts.some((e) => e.trim().replace(/^\./, "").toLowerCase() === ext)) {
        return { category: c.name || c.key, folder: sanitizeFolder(c.folder || c.name, c.key) };
      }
    }
  }
  const other = rules.categories.find((c) => c.key === "other" && c.enabled);
  if (other) return { category: other.name || "其他", folder: sanitizeFolder(other.folder || other.name, "其他") };
  return null;
}

function previewArchive(s: MockState): T.ArchivePreview {
  const target = targetRootOf(s.rules);
  const items: T.ArchiveItem[] = [];
  const skipped: T.SkippedItem[] = [];
  const reservedByDir: Record<string, Set<string>> = {};
  const now = Date.now();
  const dirs: { dir: string; entries: T.FileEntry[]; fromPublic: boolean }[] = [{ dir: DESKTOP, entries: s.desktop, fromPublic: false }];
  if (s.rules.include_public) dirs.push({ dir: PUBLIC, entries: s.publicDesktop, fromPublic: true });
  for (const { dir, entries, fromPublic } of dirs) {
    for (const e of sortEntries(entries)) {
      const src = joinPath(dir, e.name);
      if (isSystemFile(e.name)) {
        skipped.push({ name: e.name, path: src, reason: "系统文件" });
        continue;
      }
      if (e.is_dir) {
        skipped.push({ name: e.name, path: src, reason: "文件夹" });
        continue;
      }
      const ageDays = Math.max(0, Math.floor((now - new Date(e.modified).getTime()) / 86400000));
      const m = classify(s.rules, e.name, ageDays);
      if (!m) {
        skipped.push({ name: e.name, path: src, reason: "没有匹配的规则" });
        continue;
      }
      const folderDir = joinPath(target, m.folder);
      if (!reservedByDir[folderDir]) reservedByDir[folderDir] = new Set((s.folders[folderDir] || []).map((x) => x.name.toLowerCase()));
      const alloc = allocName(reservedByDir[folderDir], e.name);
      items.push({
        src,
        dst: joinPath(folderDir, alloc.name),
        name: e.name,
        category: m.category,
        size: e.size,
        modified: e.modified,
        age_days: ageDays,
        renamed: alloc.renamed,
        from_public: fromPublic,
      });
    }
  }
  return {
    items,
    skipped,
    target_root: target,
    desktop_dir: DESKTOP,
    public_dir: s.rules.include_public ? PUBLIC : "",
  };
}

function canUndo(b: T.MoveBatch): boolean {
  return b.items.some((i) => i.status === "moved" && !i.undone);
}

function pushBatch(s: MockState, batch: T.MoveBatch): void {
  if (!batch.items.some((i) => i.status === "moved" || i.status === "failed")) return;
  s.batches.unshift(batch);
  s.batches = s.batches.slice(0, 200);
}

function undoBatchInternal(s: MockState, batch: T.MoveBatch): T.UndoResult {
  if (!canUndo(batch)) throw new Error("这条记录已经撤销过了");
  let restored = 0;
  const skipped: T.UndoSkip[] = [];
  for (const item of batch.items) {
    if (item.status !== "moved" || item.undone) continue;
    const dstDir = dirname(item.dst);
    const dstName = basename(item.dst);
    const arr = arrayForDir(s, dstDir);
    const idx = arr ? arr.findIndex((e) => e.name.toLowerCase() === dstName.toLowerCase()) : -1;
    if (!arr || idx < 0) {
      item.undo_message = "目标位置找不到文件";
      skipped.push({ path: item.dst, reason: item.undo_message });
      continue;
    }
    const srcDir = dirname(item.src);
    const srcName = basename(item.src);
    const srcArr = arrayForDir(s, srcDir);
    if (!srcArr) {
      item.undo_message = "原位置找不到文件夹";
      skipped.push({ path: item.src, reason: item.undo_message });
      continue;
    }
    if (srcArr.some((e) => e.name.toLowerCase() === srcName.toLowerCase())) {
      item.undo_message = "原位置已有同名文件";
      skipped.push({ path: item.src, reason: item.undo_message });
      continue;
    }
    const [entry] = arr.splice(idx, 1);
    srcArr.push(entry);
    item.undone = true;
    item.undo_message = "";
    restored++;
  }
  if (restored > 0) batch.undone_at = nowIso();
  return { restored, skipped, batch };
}

function newBatchId(): string {
  return `b-${Date.now().toString(36)}-${Math.floor(Math.random() * 0xffff).toString(16).padStart(4, "0")}`;
}

function mockPaths(): T.PathsInfo {
  return {
    root_dir: "%APPDATA%\\桌面整理",
    data_dir: "%APPDATA%\\桌面整理",
    backups_dir: "%APPDATA%\\桌面整理\\backups",
    program_dir: "%LOCALAPPDATA%\\Programs\\桌面整理",
    webview_dir: "%LOCALAPPDATA%\\com.desktidy.app",
    desktop_dir: DESKTOP,
    public_desktop_dir: PUBLIC,
  };
}

export async function mockInvoke(cmd: string, args: Record<string, any>): Promise<any> {
  const s = load();
  switch (cmd) {
    case "bootstrap":
      return {
        settings: s.settings,
        boxes: s.boxes.map((b) => boxDto(s, b)),
        rules: s.rules,
        paths: mockPaths(),
        version: "0.1.0",
      } satisfies T.Bootstrap;
    case "list_boxes":
      return s.boxes.map((b) => boxDto(s, b));
    case "get_box": {
      const b = s.boxes.find((x) => x.id === args.id);
      if (!b) throw new Error("盒子不存在");
      return boxDto(s, b);
    }
    case "save_box": {
      const inp: T.BoxInput = args.input || { name: "" };
      const name = String(inp.name || "").trim().slice(0, 40);
      if (!name) throw new Error("名称不能为空");
      const folder = String(inp.folder || "").trim() || joinPath(DESKTOP, sanitizeFolder(name, "盒子"));
      s.folders[folder] = s.folders[folder] || [];
      if (inp.id) {
        const b = s.boxes.find((x) => x.id === inp.id);
        if (!b) throw new Error("盒子不存在");
        b.name = name;
        if (inp.color) b.color = inp.color;
        b.folder = folder;
        if (inp.opacity != null) b.opacity = Math.min(1, Math.max(0.3, inp.opacity));
        if (inp.pinned != null) b.pinned = inp.pinned;
        save(s);
        emit("boxes-changed");
        return boxDto(s, b);
      }
      const b: MockBox = {
        id: `b-${Date.now().toString(36)}`,
        name,
        color: inp.color || s.settings.default_color,
        folder,
        opacity: inp.opacity != null ? Math.min(1, Math.max(0.3, inp.opacity)) : s.settings.default_opacity,
        pinned: inp.pinned != null ? inp.pinned : s.settings.default_pinned,
        visible: true,
        window: null,
        created_at: nowIso(),
      };
      s.boxes.push(b);
      save(s);
      emit("boxes-changed");
      return boxDto(s, b);
    }
    case "delete_box": {
      const before = s.boxes.length;
      s.boxes = s.boxes.filter((b) => b.id !== args.id);
      if (s.boxes.length === before) throw new Error("盒子不存在");
      save(s);
      emit("boxes-changed");
      return null;
    }
    case "set_box_visible": {
      const b = s.boxes.find((x) => x.id === args.id);
      if (!b) throw new Error("盒子不存在");
      b.visible = Boolean(args.visible);
      save(s);
      emit("boxes-changed");
      return null;
    }
    case "show_all_boxes":
      s.boxes.forEach((b) => (b.visible = true));
      save(s);
      emit("boxes-changed");
      return null;
    case "hide_all_boxes":
      s.boxes.forEach((b) => (b.visible = false));
      save(s);
      emit("boxes-changed");
      return null;
    case "toggle_all_boxes": {
      const any = s.boxes.some((b) => b.visible);
      s.boxes.forEach((b) => (b.visible = !any));
      save(s);
      emit("boxes-changed");
      return !any;
    }
    case "set_box_window_state": {
      const b = s.boxes.find((x) => x.id === args.id);
      if (b) {
        b.window = args.winState;
        save(s);
      }
      return null;
    }
    case "open_box_folder":
      return null;
    case "drop_files_to_box": {
      const b = s.boxes.find((x) => x.id === args.id);
      if (!b) throw new Error("盒子不存在");
      s.folders[b.folder] = s.folders[b.folder] || [];
      const items: T.MoveRecord[] = [];
      const reserved = new Set(s.folders[b.folder].map((e) => e.name.toLowerCase()));
      for (const raw of (args.paths || []) as string[]) {
        const p = String(raw || "").trim();
        if (!p) continue;
        const dir = dirname(p);
        const name = basename(p);
        if (dir.toLowerCase() === b.folder.toLowerCase()) {
          items.push({ src: p, dst: joinPath(b.folder, name), status: "skipped", message: "已经在盒子里", undone: false, undo_message: "" });
          continue;
        }
        const arr = arrayForDir(s, dir);
        const idx = arr ? arr.findIndex((e) => e.name.toLowerCase() === name.toLowerCase()) : -1;
        if (!arr || idx < 0) {
          items.push({ src: p, dst: joinPath(b.folder, name), status: "skipped", message: "文件不存在", undone: false, undo_message: "" });
          continue;
        }
        const entry = arr[idx];
        if (entry.is_dir) {
          items.push({ src: p, dst: joinPath(b.folder, name), status: "skipped", message: "只移动文件，文件夹请在资源管理器里移动", undone: false, undo_message: "" });
          continue;
        }
        const alloc = allocName(reserved, name);
        arr.splice(idx, 1);
        s.folders[b.folder].push({ ...entry, name: alloc.name });
        items.push({ src: p, dst: joinPath(b.folder, alloc.name), status: "moved", message: "", undone: false, undo_message: "" });
      }
      const batch: T.MoveBatch = { id: newBatchId(), kind: "drop", title: `拖入「${b.name}」`, created_at: nowIso(), items, undone_at: null };
      pushBatch(s, batch);
      save(s);
      emit("boxes-changed");
      emit("logs-changed");
      return batch;
    }
    case "get_rules":
      return s.rules;
    case "save_rules": {
      const r: T.ArchiveRules = { ...defaultRules(), ...(args.rules || {}) };
      r.older_days = Math.min(3650, Math.max(1, Number(r.older_days) || 1));
      r.older_folder = sanitizeFolder(r.older_folder, "归档");
      r.target_root = String(r.target_root || "").trim();
      r.categories = (r.categories || []).map((c) => ({
        ...c,
        key: String(c.key || "other").trim().toLowerCase(),
        name: String(c.name || "").trim(),
        folder: String(c.folder || "").trim(),
        exts: Array.from(new Set((c.exts || []).map((e) => String(e).trim().replace(/^\./, "").toLowerCase()).filter((e) => e && !/[\\/*?\s]/.test(e)))),
      }));
      s.rules = r;
      save(s);
      emit("rules-changed");
      return r;
    }
    case "preview_archive":
      return previewArchive(s);
    case "execute_archive": {
      const items: T.ArchiveItem[] = args.items || [];
      if (!items.length) throw new Error("没有要移动的文件");
      const records: T.MoveRecord[] = [];
      const reservedByDir: Record<string, Set<string>> = {};
      for (const it of items) {
        const srcDir = dirname(it.src);
        const srcName = basename(it.src);
        const arr = arrayForDir(s, srcDir);
        const idx = arr ? arr.findIndex((e) => e.name.toLowerCase() === srcName.toLowerCase()) : -1;
        if (!arr || idx < 0) {
          records.push({ src: it.src, dst: it.dst, status: "skipped", message: "源文件不存在", undone: false, undo_message: "" });
          continue;
        }
        const dstDir = dirname(it.dst);
        s.folders[dstDir] = s.folders[dstDir] || [];
        if (!reservedByDir[dstDir]) reservedByDir[dstDir] = new Set(s.folders[dstDir].map((e) => e.name.toLowerCase()));
        const alloc = allocName(reservedByDir[dstDir], basename(it.dst));
        const entry = arr.splice(idx, 1)[0];
        s.folders[dstDir].push({ ...entry, name: alloc.name });
        records.push({ src: it.src, dst: joinPath(dstDir, alloc.name), status: "moved", message: "", undone: false, undo_message: "" });
      }
      const batch: T.MoveBatch = { id: newBatchId(), kind: "archive", title: `一键归档（${items.length} 个文件）`, created_at: nowIso(), items: records, undone_at: null };
      pushBatch(s, batch);
      save(s);
      emit("boxes-changed");
      emit("logs-changed");
      return batch;
    }
    case "list_batches":
      return s.batches;
    case "undo_batch": {
      const batch = s.batches.find((b) => b.id === args.id);
      if (!batch) throw new Error("找不到这条记录");
      const res = undoBatchInternal(s, batch);
      save(s);
      emit("boxes-changed");
      emit("logs-changed");
      return res;
    }
    case "undo_last": {
      const batch = s.batches.find((b) => canUndo(b));
      if (!batch) throw new Error("没有可以撤销的操作");
      const res = undoBatchInternal(s, batch);
      save(s);
      emit("boxes-changed");
      emit("logs-changed");
      return res;
    }
    case "window_ready":
      return null;
    case "take_manager_tab":
      return new URLSearchParams(location.search).get("tab");
    case "get_settings":
      return s.settings;
    case "save_settings": {
      const old = s.settings;
      const next = { ...s.settings, ...args.settings, last_backup: old.last_backup, data_dir: old.data_dir };
      next.hotkey_toggle_all = String(next.hotkey_toggle_all || "").trim() || "Ctrl+Alt+D";
      next.box_view = next.box_view === "grid" ? "grid" : "list";
      next.theme = ["light", "dark", "system"].includes(next.theme) ? next.theme : "system";
      s.settings = next;
      save(s);
      emit("settings-changed", s.settings);
      return s.settings;
    }
    case "get_hotkey_errors":
      return [];
    case "set_data_dir":
      throw new Error("浏览器预览不支持修改数据目录");
    case "data_usage": {
      const raw = JSON.stringify(s);
      const backupsBytes = (s.settings.last_backup ? 1 : 0) * 1024;
      return {
        paths: mockPaths(),
        data_bytes: raw.length,
        backups_bytes: backupsBytes,
        backup_count: s.settings.last_backup ? 1 : 0,
        webview_bytes: 0,
        program_bytes: 0,
        box_count: s.boxes.length,
        batch_count: s.batches.length,
      } satisfies T.DataUsage;
    }
    case "backup_now":
      s.settings.last_backup = nowIso();
      save(s);
      emit("data-changed");
      return "（浏览器预览）备份已完成";
    case "clear_backups":
      s.settings.last_backup = null;
      save(s);
      emit("data-changed");
      return null;
    case "clear_webview_cache":
      return 0;
    case "open_folder":
      return null;
    case "export_data":
      return "桌面整理-导出.zip";
    case "import_path":
      return { boxes: 0, batches: 0, skipped: 0 } satisfies T.ImportResult;
    case "open_url":
      window.open(args.url, "_blank", "noopener");
      return null;
    case "open_settings":
      if (localStorage.getItem("desktidy-mock-no-popup") !== "1") {
        window.open("/?view=settings", "settings", "width=860,height=720");
      }
      return null;
    case "quit_app":
    case "uninstall_app":
      return null;
    default:
      throw new Error(`mock 未实现命令：${cmd}`);
  }
}
