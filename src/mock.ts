import { AI_BASE_URL_ERROR, validAiBaseUrl } from "./config";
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
  locked: boolean;
  window: T.WindowState | null;
  created_at: string;
}

interface MockState {
  boxes: MockBox[];
  folders: Record<string, T.FileEntry[]>;
  desktop: T.FileEntry[];
  publicDesktop: T.FileEntry[];
  brokenShortcuts: T.BrokenShortcut[];
  rules: T.ArchiveRules;
  batches: T.MoveBatch[];
  settings: T.Settings;
  aiHistory: T.AiHistoryEntry[];
  pendingAutoArchive: T.ArchiveItem[];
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

const WIN_RESERVED_NAME = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

function sanitizeFolder(raw: string, fallback: string): string {
  let s = raw
    .trim()
    .replace(/[<>:"/\\|?*\u0000-\u001f\u007f-\u009f]/g, "")
    .replace(/^\.+|\.+$/g, "")
    .trim();
  if (!s) return fallback;
  if (WIN_RESERVED_NAME.test(s)) s = `_${s}`;
  return s;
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
  const mk = (key: string, name: string, exts: string[]): T.CategoryRule => ({
    key,
    name,
    folder: name,
    exts,
    enabled: true,
    keywords: [],
    regex: "",
    min_size_mb: null,
    max_size_mb: null,
    older_than_days: null,
  });
  return {
    version: 1,
    by_ext: true,
    by_time: true,
    older_days: 30,
    older_folder: "归档",
    target_root: "",
    include_public: true,
    extra_dirs: [],
    categories: [
      mk("doc", "文档", ["doc", "docx", "pdf", "txt", "md", "xls", "xlsx", "ppt", "pptx", "csv", "wps", "rtf", "odt", "ods"]),
      mk("image", "图片", ["jpg", "jpeg", "png", "gif", "bmp", "webp", "heic", "svg", "tif", "tiff", "psd"]),
      mk("archive", "压缩包", ["zip", "rar", "7z", "tar", "gz", "bz2", "xz"]),
      mk("installer", "安装包", ["exe", "msi", "msix", "appx"]),
      mk("media", "音视频", ["mp3", "wav", "flac", "aac", "m4a", "ogg", "mp4", "mkv", "avi", "mov", "wmv", "flv", "webm", "m4v", "wma"]),
      mk("other", "其他", ["lnk", "url", "iso", "ini", "log"]),
    ],
  };
}

function defaultAi(): T.AiSettings {
  return { enabled: true, mode: "standard", base_url: "", model: "", api_key: "" };
}

function validAiMode(m: any): T.AiMode {
  return m === "fast" || m === "precise" ? m : "standard";
}

function normalizeAi(raw: any): T.AiSettings {
  const ai = { ...defaultAi(), ...(raw || {}) };
  ai.enabled = ai.enabled !== false;
  ai.mode = validAiMode(ai.mode);
  ai.base_url = String(ai.base_url || "").trim();
  ai.model = String(ai.model || "").trim();
  ai.api_key = String(ai.api_key || "").trim();
  return ai;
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
    conflict_policy: "rename",
    auto_archive_enabled: false,
    auto_archive_time: "21:00",
    last_auto_archive: null,
    ai: defaultAi(),
    layouts: [],
    auto_archive_preview: false,
    broken_check_daily: true,
  };
}

function seedState(): MockState {
  const now = Date.now();
  const workFolder = joinPath(DESKTOP, "工作");
  const mediaFolder = joinPath(DESKTOP, "素材");
  const downloadsFolder = "C:\\Users\\你\\Downloads";
  return {
    boxes: [
      { id: "b-demo-1", name: "工作", color: "blue", folder: workFolder, opacity: 0.92, pinned: true, visible: true, locked: false, window: null, created_at: nowIso() },
      { id: "b-demo-2", name: "素材", color: "pink", folder: mediaFolder, opacity: 0.92, pinned: true, visible: true, locked: false, window: null, created_at: nowIso() },
    ],
    folders: {
      [workFolder]: [mkFile("周报.docx", 22, 1, now), mkFile("项目计划.xlsx", 40, 2, now), mkFile("客户名单.csv", 6, 3, now)],
      [mediaFolder]: [mkFile("封面.png", 900, 2, now), mkFile("背景.jpg", 1500, 4, now)],
      [downloadsFolder]: [mkFile("下载文档.pdf", 200, 1, now), mkFile("下载图片.png", 1600, 2, now)],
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
    brokenShortcuts: [
      { name: "旧版工具.lnk", path: joinPath(DESKTOP, "旧版工具.lnk"), target: "C:\\Program Files\\旧版工具\\tool.exe" },
      { name: "已删除的项目.url", path: joinPath(DESKTOP, "已删除的项目.url"), target: "C:\\Users\\你\\Documents\\已删除的项目" },
    ],
    rules: defaultRules(),
    batches: [],
    settings: defaultSettings(),
    aiHistory: [],
    pendingAutoArchive: [],
  };
}

function load(): MockState {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as MockState;
      const base = seedState();
      parsed.settings = { ...defaultSettings(), ...parsed.settings };
      parsed.settings.ai = normalizeAi(parsed.settings.ai);
      parsed.rules = { ...defaultRules(), ...parsed.rules };
      if (!Array.isArray(parsed.rules.categories) || parsed.rules.categories.length === 0) parsed.rules.categories = defaultRules().categories;
      parsed.rules.categories = parsed.rules.categories.map((c) => ({
        ...c,
        keywords: Array.isArray(c.keywords) ? c.keywords : [],
        regex: typeof c.regex === "string" ? c.regex : "",
        min_size_mb: c.min_size_mb ?? null,
        max_size_mb: c.max_size_mb ?? null,
        older_than_days: c.older_than_days ?? null,
      }));
      if (!Array.isArray(parsed.rules.extra_dirs)) parsed.rules.extra_dirs = [];
      if (!Array.isArray(parsed.boxes)) parsed.boxes = base.boxes;
      parsed.boxes.forEach((b) => {
        if (typeof b.locked !== "boolean") b.locked = false;
      });
      if (!parsed.folders) parsed.folders = base.folders;
      else parsed.folders = { ...base.folders, ...parsed.folders };
      if (!Array.isArray(parsed.desktop)) parsed.desktop = base.desktop;
      if (!Array.isArray(parsed.publicDesktop)) parsed.publicDesktop = base.publicDesktop;
      if (!Array.isArray(parsed.brokenShortcuts)) parsed.brokenShortcuts = base.brokenShortcuts;
      if (!Array.isArray(parsed.batches)) parsed.batches = [];
      if (!Array.isArray(parsed.aiHistory)) parsed.aiHistory = [];
      if (!Array.isArray(parsed.pendingAutoArchive)) parsed.pendingAutoArchive = [];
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

function policyOf(s: MockState): T.ConflictPolicy {
const p = s.settings.conflict_policy;
  return p === "skip" || p === "overwrite" ? p : "rename";
}

function runArchive(s: MockState, items: T.ArchiveItem[]): T.MoveBatch {
  const policy = policyOf(s);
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
    const dstArr = s.folders[dstDir];
    if (!reservedByDir[dstDir]) reservedByDir[dstDir] = new Set(dstArr.map((e) => e.name.toLowerCase()));
    const reserved = reservedByDir[dstDir];
    const dstName = basename(it.dst);
    const existingIdx = dstArr.findIndex((e) => e.name.toLowerCase() === dstName.toLowerCase());
    if (policy === "skip" && existingIdx >= 0) {
      records.push({ src: it.src, dst: it.dst, status: "skipped", message: "目标已存在，按策略跳过", undone: false, undo_message: "" });
      continue;
    }
    if (policy === "overwrite" && existingIdx >= 0) {
      const entry = arr.splice(idx, 1)[0];
      dstArr[existingIdx] = { ...entry, name: dstName };
      records.push({ src: it.src, dst: it.dst, status: "moved", message: "已覆盖目标位置同名文件", undone: false, undo_message: "" });
      continue;
    }
    const alloc = policy === "rename" ? allocName(reserved, dstName) : { name: dstName, renamed: false };
    const entry = arr.splice(idx, 1)[0];
    dstArr.push({ ...entry, name: alloc.name });
    reserved.add(alloc.name.toLowerCase());
    records.push({ src: it.src, dst: joinPath(dstDir, alloc.name), status: "moved", message: "", undone: false, undo_message: "" });
  }
  const batch: T.MoveBatch = { id: newBatchId(), kind: "archive", title: `归档（${items.length} 个文件）`, created_at: nowIso(), items: records, undone_at: null };
  pushBatch(s, batch);
  return batch;
}


function regexMatches(pattern: string, name: string): boolean {
  const p = String(pattern || "").trim();
  if (!p) return true;
  try {
    return new RegExp(p, "i").test(name);
  } catch {
    return false;
  }
}

function hasConditions(c: T.CategoryRule): boolean {
  return (
    (c.keywords || []).some((k) => String(k).trim()) ||
    !!String(c.regex || "").trim() ||
    c.min_size_mb != null ||
    c.max_size_mb != null ||
    c.older_than_days != null
  );
}

function ruleMatches(c: T.CategoryRule, name: string, size: number, ageDays: number): boolean {
  const exts = c.exts || [];
  const cond = hasConditions(c);
  if (!exts.length && !cond) return false;
  if (exts.length) {
    const ext = extOf(name);
    if (!ext || !exts.some((e) => e.trim().replace(/^\./, "").toLowerCase() === ext)) return false;
  }
  const keywords = (c.keywords || []).map((k) => String(k).trim()).filter(Boolean);
  if (keywords.length) {
    const lower = name.toLowerCase();
    if (!keywords.some((k) => lower.includes(k.toLowerCase()))) return false;
  }
  if (!regexMatches(c.regex || "", name)) return false;
  const sizeMb = size / (1024 * 1024);
  if (c.min_size_mb != null && sizeMb < c.min_size_mb) return false;
  if (c.max_size_mb != null && sizeMb > c.max_size_mb) return false;
  if (c.older_than_days != null && ageDays < c.older_than_days) return false;
  return true;
}

function classify(rules: T.ArchiveRules, name: string, size: number, ageDays: number): { category: string; folder: string } | null {
  const rawOlder = Number(rules.older_days);
  const older = Number.isFinite(rawOlder) && rawOlder >= 0 ? rawOlder : 1;
  if (rules.by_time && ageDays >= older) {
    return { category: "归档", folder: sanitizeFolder(rules.older_folder, "归档") };
  }
  if (!rules.by_ext) return null;
  for (const c of rules.categories) {
    if (!c.enabled || c.key === "other") continue;
    if (ruleMatches(c, name, size, ageDays)) {
      return { category: c.name || c.key, folder: sanitizeFolder(c.folder || c.name, c.key) };
    }
  }
  const other = rules.categories.find((c) => c.key === "other" && c.enabled);
  if (other) return { category: other.name || "其他", folder: sanitizeFolder(other.folder || other.name, "其他") };
  return null;
}

// 去掉「- 副本」「(1)」这类后缀，让同内容不同名的文件归到一组
function dupBaseName(name: string): string {
  return name
    .replace(/\s*[-_—]\s*副本(?:\s*\(\d+\))?(?=\.[^.]+$|$)/, "")
    .replace(/\s*\(\d+\)(?=\.[^.]+$|$)/, "")
    .trim()
    .toLowerCase();
}

function mockFileHash(name: string, size: number): string {
  const text = `${dupBaseName(name)}:${size}`;
  let h = 0xcbf29ce484222325n;
  for (const ch of text) {
    h ^= BigInt(ch.codePointAt(0) || 0);
    h = (h * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return h.toString(16).padStart(16, "0");
}

function previewArchive(s: MockState): T.ArchivePreview {
  const target = targetRootOf(s.rules);
  const policy = policyOf(s);
  const items: T.ArchiveItem[] = [];
  const skipped: T.SkippedItem[] = [];
  const reservedByDir: Record<string, Set<string>> = {};
  const now = Date.now();
  const dirs: { dir: string; entries: T.FileEntry[]; fromPublic: boolean }[] = [{ dir: DESKTOP, entries: s.desktop, fromPublic: false }];
  const seen = new Set([DESKTOP.toLowerCase()]);
  if (s.rules.include_public && !seen.has(PUBLIC.toLowerCase())) {
    seen.add(PUBLIC.toLowerCase());
    dirs.push({ dir: PUBLIC, entries: s.publicDesktop, fromPublic: true });
  }
  for (const raw of s.rules.extra_dirs || []) {
    const dir = String(raw || "").trim();
    if (!dir || seen.has(dir.toLowerCase())) continue;
    const entries = arrayForDir(s, dir);
    if (!entries) continue;
    seen.add(dir.toLowerCase());
    dirs.push({ dir, entries, fromPublic: false });
  }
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
      const m = classify(s.rules, e.name, e.size, ageDays);
      if (!m) {
        skipped.push({ name: e.name, path: src, reason: "没有匹配的规则" });
        continue;
      }
      const folderDir = joinPath(target, m.folder);
      if (!reservedByDir[folderDir]) reservedByDir[folderDir] = new Set((s.folders[folderDir] || []).map((x) => x.name.toLowerCase()));
      const reserved = reservedByDir[folderDir];
      const conflict = reserved.has(e.name.toLowerCase());
      let dstName = e.name;
      let renamed = false;
      let overwrite = false;
      let conflictSkip = false;
      if (policy === "skip" && conflict) {
        conflictSkip = true;
        reserved.add(e.name.toLowerCase());
      } else if (policy === "overwrite" && conflict) {
        overwrite = true;
        reserved.add(e.name.toLowerCase());
      } else {
        const alloc = allocName(reserved, e.name);
        dstName = alloc.name;
        renamed = alloc.renamed;
      }
      items.push({
        src,
        dst: joinPath(folderDir, dstName),
        name: e.name,
        category: m.category,
        size: e.size,
        modified: e.modified,
        age_days: ageDays,
        renamed,
        from_public: fromPublic,
        source_dir: dir,
        overwrite,
        conflict_skip: conflictSkip,
        hash: e.size > 0 ? mockFileHash(e.name, e.size) : "",
      });
    }
  }
  return {
    items,
    skipped,
    target_root: target,
    desktop_dir: DESKTOP,
    public_dir: s.rules.include_public ? PUBLIC : "",
    conflict_policy: policy,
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

// ---------- 智能增强（浏览器 mock） ----------

function mockAiError(message: string): never {
  throw new Error(message);
}

function tokenizeDsl(line: string): string[] {
  const tokens: string[] = [];
  let cur = "";
  let inToken = false;
  let inQuote = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inQuote) {
      if (c === '"') inQuote = false;
      else if (c === "\\") {
        const n = line[++i];
        if (n === '"') cur += '"';
        else if (n === "\\") cur += "\\";
        else if (n === "n") cur += "\n";
        else if (n === "t") cur += "\t";
        else if (n === undefined) mockAiError("引号里的转义不完整");
        else cur += "\\" + n;
      } else cur += c;
    } else if (c === '"') {
      inQuote = true;
      inToken = true;
    } else if (/\s/.test(c)) {
      if (inToken) {
        tokens.push(cur);
        cur = "";
        inToken = false;
      }
    } else {
      cur += c;
      inToken = true;
    }
  }
  if (inQuote) mockAiError("引号没有闭合");
  if (inToken) tokens.push(cur);
  return tokens;
}

interface MockDslOp {
  op: "mkdir" | "rename" | "move";
  args: string[];
  line: number;
}

function parseMockPlan(plan: string): MockDslOp[] {
  const ops: MockDslOp[] = [];
  const lines = String(plan || "").split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    const ln = i + 1;
    if (!line || line.startsWith("#")) continue;
    let tokens: string[];
    try {
      tokens = tokenizeDsl(line);
    } catch (e) {
      mockAiError(`第 ${ln} 行：${(e as Error).message}`);
    }
    if (!tokens.length) continue;
    const op = tokens[0];
    const args = tokens.slice(1);
    if (op === "mkdir") {
      if (args.length !== 1) mockAiError(`第 ${ln} 行：mkdir 需要 1 个文件夹名，例如 mkdir "工作"`);
      ops.push({ op, args: [args[0]], line: ln });
    } else if (op === "rename" || op === "move") {
      if (args.length !== 3 || args[1] !== "->") mockAiError(`第 ${ln} 行：${op} 的写法是 ${op} "旧名" -> "新名"`);
      ops.push({ op, args: [args[0], args[2]], line: ln });
    } else {
      mockAiError(`第 ${ln} 行：不支持的操作「${op}」，只支持 mkdir、rename、move`);
    }
  }
  return ops;
}

function mockFolderSegments(raw: string): string[] {
  const t = String(raw || "").trim();
  if (!t) mockAiError("文件夹名不能为空");
  if (t.startsWith("/") || t.startsWith("\\") || t.includes(":")) mockAiError("文件夹名不能用绝对路径");
  const out: string[] = [];
  for (const part of t.split(/[\\/]+/)) {
    const seg = part.trim();
    if (!seg) continue;
    if (seg === "." || seg.includes("..")) mockAiError("文件夹名不能包含 . 或 ..");
    const cleaned = sanitizeFolder(seg, "");
    if (!cleaned) mockAiError(`文件夹名无效：${seg}`);
    out.push(cleaned);
  }
  if (!out.length) mockAiError("文件夹名不能为空");
  return out;
}

function mockDirectName(raw: string): string {
  const t = String(raw || "").trim();
  if (!t) mockAiError("名称不能为空");
  if (t.includes("/") || t.includes("\\")) mockAiError("名称不能包含路径分隔符");
  if (t === "." || t === ".." || t.includes("..")) mockAiError("名称不能包含 . 或 ..");
  return t;
}

function ensureMockDirs(
  s: MockState,
  baseDir: string,
  segs: string[],
  messages: string[],
  announceExisting: boolean,
  created: string[] = [],
): string {
  let parentDir = baseDir;
  let rel = "";
  for (const seg of segs) {
    const full = joinPath(parentDir, seg);
    rel = rel ? `${rel}/${seg}` : seg;
    const parentArr = s.folders[parentDir] || (s.folders[parentDir] = []);
    const existing = parentArr.find((e) => e.name.toLowerCase() === seg.toLowerCase());
    if (existing && !existing.is_dir) mockAiError(`已存在同名文件：${rel}`);
    if (!existing) {
      parentArr.push(mkDir(seg, 0, Date.now()));
      messages.push(`已新建文件夹：${rel}`);
      if (!created.includes(rel)) created.push(rel);
    } else if (announceExisting) {
      messages.push(`文件夹已存在：${rel}`);
    }
    if (!s.folders[full]) s.folders[full] = [];
    parentDir = full;
  }
  return parentDir;
}

function mockChoiceOf(instruction: string): string {
  const t = String(instruction || "");
  if (/重命名|改名|改为|改成/.test(t)) return "rename";
  if (/新建|创建/.test(t)) return "folder";
  if (/整理|分类|移到|移动到|整理到|放进|放到|移入|归类/.test(t)) return "tidy";
  return "tidy";
}

function localTimestamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function mockAiPlan(s: MockState, box: MockBox, instruction: string): T.AiPlan {
  const ai = normalizeAi(s.settings.ai);
  const mode = validAiMode(ai.mode);
  const entries = arrayForDir(s, box.folder) || [];
  const files = entries.filter((e) => !e.is_dir);
  const ops: string[] = [];

  if (/新建文件夹|创建文件夹|新建|创建/.test(instruction)) {
    const m = /(?:新建文件夹|创建文件夹|新建|创建)\s*[「"'《]?([^\s"」'》》，。；;]+)/.exec(instruction);
    let name = m ? m[1].replace(/文件夹$/, "") : "";
    if (!name) name = "新文件夹";
    const line = `mkdir "${name}"`;
    if (!ops.includes(line)) ops.push(line);
  }

  if (/重命名|改名|改为|改成/.test(instruction)) {
    const mentioned = entries.find((e) => instruction.includes(e.name) || (splitName(e.name).stem && instruction.includes(splitName(e.name).stem)));
    const target = mentioned || files[0] || entries[0];
    if (target) {
      const m = /(?:重命名为|重命名成|重命名|改名为|改名|改为|改成)\s*[「"'《]?([^\s"」'》》，。；;]+)/.exec(instruction);
      let newName = m ? m[1] : "";
      if (!newName || /重命名|改名|改为|改成/.test(newName)) newName = `新名称`;
      if (!target.is_dir && extOf(target.name) && !extOf(newName)) newName = `${newName}.${extOf(target.name)}`;
      ops.push(`rename "${target.name}" -> "${newName}"`);
    }
  }

  if (/移到|移动到|整理到|放进|放到|移入|分类/.test(instruction)) {
    const m = /(?:移动到|移到|整理到|放进|放到|移入|分类到|分类)\s*[「"'《]?([^\s"」'》》，。；;]+)/.exec(instruction);
    let folder = m ? m[1].replace(/文件夹$/, "") : "";
    if (!folder || /^(文件夹|文件)$/.test(folder)) folder = "整理";
    if (files.length) {
      for (const f of files) {
        const line = `move "${f.name}" -> "${folder}"`;
        if (!ops.includes(line)) ops.push(line);
      }
    } else if (!ops.some((x) => x.startsWith("mkdir "))) {
      ops.push(`mkdir "${folder}"`);
    }
  }

  if (!ops.length) {
    if (files.length) {
      for (const f of files) ops.push(`move "${f.name}" -> "整理"`);
    } else {
      ops.push('mkdir "整理"');
    }
  }

  const review =
    mode === "fast"
      ? "快速模式：直接生成，未做复核"
      : mode === "precise"
        ? "精准模式：多轮复核通过，计划可以执行"
        : "标准模式：已复核，计划可以执行";
  const planRounds = mode === "fast" ? 1 : mode === "precise" ? 3 : 2;
  const rounds = planRounds + 1;
  const choice = mockChoiceOf(instruction);
  return { mode, plan: ops.join("\n"), review, authorized: true, rounds, choice };
}

function mockAiApply(s: MockState, box: MockBox, instruction: string, plan: T.AiPlan | string): T.AiApplyResult {
  const planText = typeof plan === "string" ? plan : String(plan?.plan || "");
  const planMeta = typeof plan === "string" ? null : plan;
  const ops = parseMockPlan(planText);
  if (!ops.length) mockAiError("计划里没有可执行的操作");
  const root = box.folder;
  s.folders[root] = s.folders[root] || [];
  const messages: string[] = [];
  const records: T.MoveRecord[] = [];
  const createdDirs: string[] = [];
  const policy = policyOf(s);

  for (const item of ops) {
    if (item.op === "mkdir") {
      const segs = mockFolderSegments(item.args[0]);
      ensureMockDirs(s, root, segs, messages, true, createdDirs);
      continue;
    }
    if (item.op === "rename") {
      const fromName = mockDirectName(item.args[0]);
      const toName = mockDirectName(item.args[1]);
      if (fromName === toName) mockAiError(`第 ${item.line} 行：新旧名称相同`);
      const arr = s.folders[root];
      const idx = arr.findIndex((e) => e.name.toLowerCase() === fromName.toLowerCase());
      if (idx < 0) mockAiError(`找不到要重命名的项目：${fromName}`);
      if (arr.some((e) => e.name.toLowerCase() === toName.toLowerCase())) mockAiError("目标已存在");
      const entry = arr[idx];
      const oldFull = joinPath(root, entry.name);
      entry.name = toName;
      entry.modified = nowIso();
      if (entry.is_dir) {
        const newFull = joinPath(root, toName);
        const oldSlash = oldFull.replace(/\\/g, "/") + "/";
        const oldBack = oldFull.replace(/\//g, "\\") + "\\";
        const keys = Object.keys(s.folders).filter((k) => k === oldFull || k.startsWith(oldSlash) || k.startsWith(oldBack));
        for (const k of keys) {
          const suffix = k.slice(oldFull.length);
          s.folders[newFull + suffix] = s.folders[k];
          delete s.folders[k];
        }
        if (!s.folders[newFull]) s.folders[newFull] = [];
      }
      records.push({ src: oldFull, dst: joinPath(root, toName), status: "moved", message: "", undone: false, undo_message: "" });
      messages.push(`已重命名：${fromName} → ${toName}`);
      continue;
    }
    // move
    const fromName = mockDirectName(item.args[0]);
    const segs = mockFolderSegments(item.args[1]);
    const arr = s.folders[root];
    const idx = arr.findIndex((e) => e.name.toLowerCase() === fromName.toLowerCase());
    if (idx < 0) mockAiError(`找不到要移动的文件：${fromName}`);
    if (arr[idx].is_dir) mockAiError(`只能移动文件，不能移动文件夹：${fromName}`);
    const destDir = ensureMockDirs(s, root, segs, messages, false, createdDirs);
    const destArr = s.folders[destDir] || (s.folders[destDir] = []);
    const srcPath = joinPath(root, arr[idx].name);
    const existingIdx = destArr.findIndex((e) => e.name.toLowerCase() === fromName.toLowerCase());
    if (policy === "skip" && existingIdx >= 0) {
      records.push({
        src: srcPath,
        dst: joinPath(destDir, fromName),
        status: "skipped",
        message: "目标已存在，按策略跳过",
        undone: false,
        undo_message: "",
      });
      messages.push(`跳过：${fromName}（目标已存在，按策略跳过）`);
      continue;
    }
    const [entry] = arr.splice(idx, 1);
    if (policy === "overwrite" && existingIdx >= 0) {
      destArr[existingIdx] = { ...entry, name: fromName };
      records.push({
        src: srcPath,
        dst: joinPath(destDir, fromName),
        status: "moved",
        message: "已覆盖目标位置同名文件",
        undone: false,
        undo_message: "",
      });
      messages.push(`已移动：${fromName} → ${segs.join("/")}/${fromName}`);
    } else {
      const reserved = new Set(destArr.map((e) => e.name.toLowerCase()));
      const alloc = policy === "rename" ? allocName(reserved, fromName) : { name: fromName, renamed: false };
      destArr.push({ ...entry, name: alloc.name });
      records.push({
        src: srcPath,
        dst: joinPath(destDir, alloc.name),
        status: "moved",
        message: "",
        undone: false,
        undo_message: "",
      });
      messages.push(`已移动：${fromName} → ${segs.join("/")}/${alloc.name}`);
    }
  }

  let batchId = "";
  if (records.length) {
    const batch: T.MoveBatch = {
      id: newBatchId(),
      kind: "ai",
      title: `智能增强（${records.length} 项）`,
      created_at: nowIso(),
      items: records,
      undone_at: null,
    };
    const useful = batch.items.some((i) => i.status === "moved" || i.status === "failed");
    pushBatch(s, batch);
    if (useful) batchId = batch.id;
  }
  const now = new Date();
  const historyId = `h-${now.getTime()}`;
  const entry: T.AiHistoryEntry = {
    id: historyId,
    at: localTimestamp(now),
    instruction: String(instruction || "").trim().slice(0, 500),
    mode: validAiMode(planMeta?.mode || s.settings.ai.mode),
    plan: planText,
    review: String(planMeta?.review || ""),
    authorized: planMeta?.authorized ?? true,
    rounds: Number(planMeta?.rounds) || 1,
    choice: String(planMeta?.choice || mockChoiceOf(instruction)),
    messages: [...messages],
    undoable: true,
    undone: false,
    undo_note: "",
    undo_data: JSON.stringify({ batch_id: batchId, created_dirs: createdDirs, folder: root, box_id: box.id }),
  };
  s.aiHistory = [entry, ...(s.aiHistory || [])].slice(0, 100);
  save(s);
  emit("boxes-changed");
  emit("logs-changed");
  return { messages, history_id: historyId } satisfies T.AiApplyResult;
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
        version: "0.1.2",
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
      const rawName = String(inp.name || "").trim();
      if (!rawName) throw new Error("名称不能为空");
      const name = Array.from(rawName).slice(0, 40).join("");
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
        if (inp.locked != null) b.locked = Boolean(inp.locked);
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
        locked: Boolean(inp.locked),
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
    case "apply_layout": {
      const plan = args.plan || {};
      const used = new Set<string>();
      let moved = 0;
      for (const lb of Array.isArray(plan.boxes) ? plan.boxes : []) {
        const name = String(lb?.name || "").trim();
        if (!name) continue;
        const b = s.boxes.find((x) => !used.has(x.id) && x.name.trim() === name);
        if (!b) continue;
        const old = b.window;
        const clamp = (v: any, lo: number, hi: number, fb: number) => {
          const n = Number(v);
          return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : fb;
        };
        b.window = {
          x: clamp(lb.x, -20000, 20000, 0),
          y: clamp(lb.y, -20000, 20000, 0),
          w: clamp(lb.w, 100, 4000, 280),
          h: clamp(lb.h, 80, 4000, 320),
          monitor: old?.monitor || "",
          scale: old?.scale || 1,
        };
        used.add(b.id);
        moved++;
      }
      if (moved) {
        save(s);
        emit("boxes-changed");
      }
      return moved;
    }
    case "open_box_folder":
      return null;
    case "open_box_file": {
      const b = s.boxes.find((x) => x.id === args.id);
      if (!b) throw new Error("盒子不存在");
      const name = String(args.name || "");
      const entries = s.folders[b.folder] || [];
      if (!entries.some((e) => e.name === name && !e.is_dir)) throw new Error("文件不存在");
      return null;
    }
    case "drop_files_to_box": {
      const b = s.boxes.find((x) => x.id === args.id);
      if (!b) throw new Error("盒子不存在");
      const policy = policyOf(s);
      s.folders[b.folder] = s.folders[b.folder] || [];
      const folderArr = s.folders[b.folder];
      const items: T.MoveRecord[] = [];
      const reserved = new Set(folderArr.map((e) => e.name.toLowerCase()));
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
        const existingIdx = folderArr.findIndex((e) => e.name.toLowerCase() === name.toLowerCase());
        if (policy === "skip" && existingIdx >= 0) {
          items.push({ src: p, dst: joinPath(b.folder, name), status: "skipped", message: "目标已存在，按策略跳过", undone: false, undo_message: "" });
          continue;
        }
        if (policy === "overwrite" && existingIdx >= 0) {
          arr.splice(idx, 1);
          folderArr[existingIdx] = { ...entry, name };
          items.push({ src: p, dst: joinPath(b.folder, name), status: "moved", message: "已覆盖目标位置同名文件", undone: false, undo_message: "" });
          continue;
        }
        const alloc = allocName(reserved, name);
        arr.splice(idx, 1);
        folderArr.push({ ...entry, name: alloc.name });
        reserved.add(alloc.name.toLowerCase());
        items.push({ src: p, dst: joinPath(b.folder, alloc.name), status: "moved", message: "", undone: false, undo_message: "" });
      }
      const batch: T.MoveBatch = { id: newBatchId(), kind: "drop", title: `拖入「${b.name}」`, created_at: nowIso(), items, undone_at: null };
      pushBatch(s, batch);
      save(s);
      emit("boxes-changed");
      emit("logs-changed");
      return batch;
    }
    case "return_box_file_to_desktop": {
      const b = s.boxes.find((x) => x.id === args.id);
      if (!b) throw new Error("盒子不存在");
      const name = String(args.name || "");
      const arr = s.folders[b.folder] || [];
      const idx = arr.findIndex((e) => e.name === name && !e.is_dir);
      if (idx < 0) throw new Error("文件不存在");
      s.folders[DESKTOP] = s.folders[DESKTOP] || [];
      const reserved = new Set(s.folders[DESKTOP].map((e) => e.name.toLowerCase()));
      const alloc = allocName(reserved, name);
      const entry = arr.splice(idx, 1)[0];
      s.folders[DESKTOP].push({ ...entry, name: alloc.name });
      const batch: T.MoveBatch = {
        id: newBatchId(),
        kind: "drop",
        title: `移回桌面（${b.name}）`,
        created_at: nowIso(),
        items: [
          {
            src: joinPath(b.folder, name),
            dst: joinPath(DESKTOP, alloc.name),
            status: "moved",
            message: "",
            undone: false,
            undo_message: "",
          },
        ],
        undone_at: null,
      };
      pushBatch(s, batch);
      save(s);
      emit("boxes-changed");
      emit("logs-changed");
      return batch;
    }
    case "rename_box_file": {
      const b = s.boxes.find((x) => x.id === args.id);
      if (!b) throw new Error("盒子不存在");
      const name = String(args.name || "");
      const newName = String(args.newName || "").trim();
      if (!newName || /[\\/:*?"<>|]/.test(newName)) throw new Error("文件名包含不合法的字符");
      const arr = s.folders[b.folder] || [];
      const idx = arr.findIndex((e) => e.name === name);
      if (idx < 0) throw new Error("文件不存在");
      if (arr.some((e) => e.name.toLowerCase() === newName.toLowerCase() && e.name !== name)) throw new Error("已有同名文件");
      arr[idx] = { ...arr[idx], name: newName, ext: extOf(newName) };
      const batch: T.MoveBatch = {
        id: newBatchId(),
        kind: "drop",
        title: `重命名（${b.name}）`,
        created_at: nowIso(),
        items: [
          {
            src: joinPath(b.folder, name),
            dst: joinPath(b.folder, newName),
            status: "moved",
            message: "",
            undone: false,
            undo_message: "",
          },
        ],
        undone_at: null,
      };
      pushBatch(s, batch);
      save(s);
      emit("boxes-changed");
      emit("logs-changed");
      return batch;
    }
    case "find_broken_shortcuts":
      return s.brokenShortcuts || [];
    case "move_broken_shortcuts": {
      const list: T.BrokenShortcut[] = args.items || [];
      if (!list.length) throw new Error("没有要移动的快捷方式");
      const destDir = joinPath(DESKTOP, "_失效快捷方式");
      s.folders[destDir] = s.folders[destDir] || [];
      const reserved = new Set(s.folders[destDir].map((e) => e.name.toLowerCase()));
      const records: T.MoveRecord[] = [];
      for (const it of list) {
        const name = basename(it.path);
        const alloc = allocName(reserved, name);
        s.folders[destDir].push({ name: alloc.name, is_dir: false, size: 1, modified: nowIso(), ext: extOf(alloc.name) });
        records.push({ src: it.path, dst: joinPath(destDir, alloc.name), status: "moved", message: "", undone: false, undo_message: "" });
      }
      s.brokenShortcuts = (s.brokenShortcuts || []).filter((b) => !list.some((x) => x.path === b.path));
      const batch: T.MoveBatch = {
        id: newBatchId(),
        kind: "shortcuts",
        title: `失效快捷方式（${list.length} 个）`,
        created_at: nowIso(),
        items: records,
        undone_at: null,
      };
      pushBatch(s, batch);
      save(s);
      emit("boxes-changed");
      emit("logs-changed");
      return batch;
    }
    case "ai_plan_tidy": {
      const instruction = String(args.instruction || "").trim();
      if (!instruction) throw new Error("先输入整理指令");
      if (instruction.length > 500) throw new Error("整理指令太长，最多 500 字");
      const ai = normalizeAi(s.settings.ai);
      if (!ai.enabled) throw new Error("智能增强未开启，请先到设置里开启");
      const b = s.boxes.find((x) => x.id === args.boxId);
      if (!b) throw new Error("盒子不存在");
      if (!String(b.folder || "").trim()) throw new Error("这个盒子还没设置文件夹");
      return mockAiPlan(s, b, instruction);
    }
    case "ai_apply_tidy": {
      const b = s.boxes.find((x) => x.id === args.boxId);
      if (!b) throw new Error("盒子不存在");
      if (!String(b.folder || "").trim()) throw new Error("这个盒子还没设置文件夹");
      return mockAiApply(s, b, String(args.instruction || ""), args.plan);
    }
    case "ai_history_list":
      return (s.aiHistory || []).slice(0, 100);
    case "ai_history_undo": {
      const id = String(args.id || "");
      const entry = (s.aiHistory || []).find((e) => e.id === id);
      if (!entry) throw new Error("找不到这条记录");
      if (entry.undone) throw new Error("这条记录已经撤回过了");
      let data: { batch_id?: string; created_dirs?: string[]; folder?: string; box_id?: string } = {};
      try {
        data = JSON.parse(entry.undo_data || "{}");
      } catch {
        data = {};
      }
      const messages: string[] = [];
      if (data.batch_id) {
        const batch = s.batches.find((b) => b.id === data.batch_id);
        if (!batch) messages.push("移动记录已无法撤销：找不到这条记录");
        else if (!canUndo(batch)) messages.push("移动记录已无法撤销：这条记录已经撤销过了");
        else {
          const res = undoBatchInternal(s, batch);
          messages.push(`已还原 ${res.restored} 个文件`);
          for (const sk of res.skipped) messages.push(`跳过 ${sk.path}：${sk.reason}`);
        }
      }
      const box = data.box_id ? s.boxes.find((b) => b.id === data.box_id) : undefined;
      const folder = String(data.folder || box?.folder || "");
      if (folder) {
        const dirs = Array.isArray(data.created_dirs) ? data.created_dirs : [];
        for (const rel of [...dirs].reverse()) {
          const full = rel
            .split("/")
            .filter(Boolean)
            .reduce((acc, seg) => joinPath(acc, seg), folder);
          const arr = arrayForDir(s, full);
          if (!arr) continue;
          if (arr.length > 0) {
            messages.push(`文件夹 ${rel} 非空，保留`);
            continue;
          }
          const parent = dirname(full);
          const name = basename(full);
          const parentArr = arrayForDir(s, parent);
          if (parentArr) {
            const idx = parentArr.findIndex((e) => e.is_dir && e.name.toLowerCase() === name.toLowerCase());
            if (idx >= 0) parentArr.splice(idx, 1);
          }
          const key = Object.keys(s.folders).find((k) => k.toLowerCase() === full.toLowerCase());
          if (key) delete s.folders[key];
          messages.push(`已移除空文件夹：${rel}`);
        }
      }
      const note = messages.length ? messages.join("；") : "已撤回";
      entry.undone = true;
      entry.undo_note = note;
      save(s);
      emit("boxes-changed");
      emit("logs-changed");
      return note;
    }
    case "get_rules":
      return s.rules;
    case "save_rules": {
      const r: T.ArchiveRules = { ...defaultRules(), ...(args.rules || {}) };
      const rawOlderDays = Number(r.older_days);
      r.older_days = Number.isFinite(rawOlderDays) && rawOlderDays >= 0 ? Math.min(3650, Math.round(rawOlderDays)) : 1;
      r.older_folder = sanitizeFolder(r.older_folder, "归档");
      r.target_root = String(r.target_root || "").trim();
      const extraSeen = new Set<string>();
      r.extra_dirs = [];
      for (const raw of (args.rules?.extra_dirs || []) as string[]) {
        const d = String(raw || "").trim();
        if (!d || extraSeen.has(d.toLowerCase())) continue;
        extraSeen.add(d.toLowerCase());
        r.extra_dirs.push(d);
        if (r.extra_dirs.length >= 20) break;
      }
      const numOrNull = (v: any): number | null => {
        if (v === null || v === undefined || v === "") return null;
        const n = Number(v);
        return Number.isFinite(n) && n >= 0 ? n : null;
      };
      r.categories = (r.categories || []).map((c) => {
        const min = numOrNull(c.min_size_mb);
        const max = numOrNull(c.max_size_mb);
        const [lo, hi] = min != null && max != null && min > max ? [max, min] : [min, max];
        const older = numOrNull(c.older_than_days);
        return {
          ...c,
          key: String(c.key || "other").trim().toLowerCase(),
          name: String(c.name || "").trim(),
          folder: String(c.folder || "").trim(),
          exts: Array.from(new Set((c.exts || []).map((e) => String(e).trim().replace(/^\./, "").toLowerCase()).filter((e) => e && !/[\\/*?\s]/.test(e)))),
          keywords: Array.from(new Set((c.keywords || []).map((k) => String(k).trim()).filter(Boolean))),
          regex: String(c.regex || "").trim(),
          min_size_mb: lo,
          max_size_mb: hi,
          older_than_days: older != null ? Math.min(3650, Math.round(older)) : null,
        };
      });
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
      const batch = runArchive(s, items);
      save(s);
      emit("boxes-changed");
      emit("logs-changed");
      return batch;
    }
    case "move_duplicates": {
      const reqs: T.DuplicateMove[] = Array.isArray(args.items) ? args.items : [];
      if (!reqs.length) throw new Error("没有要移动的文件");
      const destDir = joinPath(DESKTOP, "_重复项");
      s.folders[destDir] = s.folders[destDir] || [];
      const dstArr = s.folders[destDir];
      const srcArr = arrayForDir(s, DESKTOP) || [];
      const records: T.MoveRecord[] = [];
      for (const it of reqs) {
        const src = String(it?.src || "");
        const name = basename(src);
        if (!src || dirname(src).toLowerCase() !== DESKTOP.toLowerCase()) {
          records.push({ src, dst: joinPath(destDir, name), status: "skipped", message: "只能移动桌面上的文件", undone: false, undo_message: "" });
          continue;
        }
        const idx = srcArr.findIndex((e) => e.name === name);
        if (idx < 0) {
          records.push({ src, dst: joinPath(destDir, name), status: "skipped", message: "文件不存在", undone: false, undo_message: "" });
          continue;
        }
        if (dstArr.some((e) => e.name.toLowerCase() === name.toLowerCase())) {
          records.push({ src, dst: joinPath(destDir, name), status: "skipped", message: "已存在同名文件", undone: false, undo_message: "" });
          continue;
        }
        const entry = srcArr.splice(idx, 1)[0];
        dstArr.push(entry);
        records.push({ src, dst: joinPath(destDir, name), status: "moved", message: "", undone: false, undo_message: "" });
      }
      const batch: T.MoveBatch = { id: newBatchId(), kind: "duplicates", title: `重复文件（${records.filter((r) => r.status === "moved").length} 个）`, created_at: nowIso(), items: records, undone_at: null };
      pushBatch(s, batch);
      save(s);
      emit("boxes-changed");
      emit("logs-changed");
      return batch;
    }
    case "pending_auto_archive":
      return Array.isArray(s.pendingAutoArchive) ? s.pendingAutoArchive.length : 0;
    case "confirm_auto_archive": {
      const items = Array.isArray(s.pendingAutoArchive) ? s.pendingAutoArchive : [];
      if (!items.length) throw new Error("没有待确认的自动归档");
      s.pendingAutoArchive = [];
      const batch = runArchive(s, items);
      save(s);
      emit("boxes-changed");
      emit("logs-changed");
      return batch;
    }
    case "cancel_auto_archive":
      s.pendingAutoArchive = [];
      save(s);
      return null;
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
      const next = { ...s.settings, ...args.settings, last_backup: old.last_backup, data_dir: old.data_dir, last_auto_archive: old.last_auto_archive };
      next.hotkey_toggle_all = String(next.hotkey_toggle_all || "").trim();
      if (!next.hotkey_toggle_all) throw new Error("热键不能为空");
      next.box_view = next.box_view === "grid" ? "grid" : "list";
      next.theme = ["light", "dark", "system"].includes(next.theme) ? next.theme : "system";
      next.conflict_policy = ["rename", "skip", "overwrite"].includes(next.conflict_policy) ? next.conflict_policy : "rename";
      next.auto_archive_enabled = Boolean(next.auto_archive_enabled);
      const time = String(next.auto_archive_time || "").trim();
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error("自动归档时间请填 HH:MM，例如 21:00");
      next.auto_archive_time = time;
      next.auto_archive_preview = Boolean(next.auto_archive_preview);
      next.broken_check_daily = next.broken_check_daily !== false;
      const layoutPlans: T.LayoutPlan[] = [];
      for (const plan of Array.isArray(next.layouts) ? next.layouts : []) {
        const name = Array.from(String(plan?.name || "").trim()).slice(0, 20).join("");
        if (!name) continue;
        const boxes: T.LayoutBox[] = [];
        for (const b of Array.isArray(plan?.boxes) ? plan.boxes : []) {
          const bname = Array.from(String(b?.name || "").trim()).slice(0, 40).join("");
          if (!bname) continue;
          const num = (v: unknown, lo: number, hi: number, fallback: number) => {
            const n = Number(v);
            return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : fallback;
          };
          boxes.push({ name: bname, x: num(b.x, -20000, 20000, 0), y: num(b.y, -20000, 20000, 0), w: num(b.w, 100, 4000, 280), h: num(b.h, 100, 4000, 320) });
          if (boxes.length >= 30) break;
        }
        if (!boxes.length) continue;
        const dupIdx = layoutPlans.findIndex((x) => x.name === name);
        if (dupIdx >= 0) layoutPlans[dupIdx] = { name, boxes };
        else layoutPlans.push({ name, boxes });
        if (layoutPlans.length >= 5 && dupIdx < 0) break;
      }
      next.layouts = layoutPlans.slice(0, 5);
      const ai = normalizeAi(next.ai);
      ai.base_url = ai.base_url.replace(/\/+$/, "");
      if (!validAiBaseUrl(ai.base_url)) throw new Error(AI_BASE_URL_ERROR);
      if (ai.base_url.length > 300) throw new Error("接口地址太长");
      if (Array.from(ai.model).length > 60) throw new Error("模型名太长，最多 60 个字符");
      if (Array.from(ai.api_key).length > 200) throw new Error("密钥太长");
      if (ai.base_url) {
        if (!ai.api_key) throw new Error("自定义接口地址时必须填写自己的 API 密钥（使用内置模型请留空地址）");
        if (!ai.model) throw new Error("自定义接口地址时请填写模型名（使用内置模型请留空地址）");
      }
      next.ai = ai;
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
        data_bytes: new TextEncoder().encode(raw).length,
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
