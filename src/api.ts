import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { isTauri } from "./env";
import { mockInvoke, mockListen } from "./mock";
import type * as T from "./types";

export async function call<Res>(cmd: string, args?: Record<string, unknown>): Promise<Res> {
  if (isTauri) return invoke<Res>(cmd, args as Record<string, unknown>);
  return mockInvoke(cmd, args || {}) as Promise<Res>;
}

export function onEvent(name: string, cb: (payload: any) => void): Promise<UnlistenFn | (() => void)> {
  if (isTauri) return listen(name, (e) => cb(e.payload));
  return Promise.resolve(mockListen(name, cb));
}

function mockOpen(url: string, name: string, features: string): void {
  if (localStorage.getItem("desktidy-mock-no-popup") === "1") return;
  window.open(url, name, features);
}

export const api = {
  bootstrap: () => call<T.Bootstrap>("bootstrap"),
  listBoxes: () => call<T.BoxDto[]>("list_boxes"),
  getBox: (id: string) => call<T.BoxDto>("get_box", { id }),
  async saveBox(input: T.BoxInput): Promise<T.BoxDto> {
    const dto = await call<T.BoxDto>("save_box", { input });
    if (!isTauri && !input.id && dto.visible) mockOpen(`/?view=box&id=${encodeURIComponent(dto.id)}`, `box-${dto.id}`, "width=280,height=320");
    return dto;
  },
  deleteBox: (id: string) => call<void>("delete_box", { id }),
  async setBoxVisible(id: string, visible: boolean): Promise<void> {
    await call<void>("set_box_visible", { id, visible });
    if (!isTauri && visible) mockOpen(`/?view=box&id=${encodeURIComponent(id)}`, `box-${id}`, "width=280,height=320");
  },
  showAllBoxes: () => call<void>("show_all_boxes"),
  hideAllBoxes: () => call<void>("hide_all_boxes"),
  toggleAllBoxes: () => call<boolean>("toggle_all_boxes"),
  setBoxWindowState: (id: string, winState: T.WindowState) => call<void>("set_box_window_state", { id, winState }),
  applyLayout: (plan: T.LayoutPlan) => call<number>("apply_layout", { plan }),
  pendingAutoArchive: () => call<number>("pending_auto_archive"),
  openBoxFolder: (id: string) => call<void>("open_box_folder", { id }),
  openBoxFile: (id: string, name: string) => call<void>("open_box_file", { id, name }),
  dropFilesToBox: (id: string, paths: string[]) => call<T.MoveBatch>("drop_files_to_box", { id, paths }),
  returnBoxFile: (id: string, name: string) => call<T.MoveBatch>("return_box_file_to_desktop", { id, name }),
  renameBoxFile: (id: string, name: string, newName: string) => call<T.MoveBatch>("rename_box_file", { id, name, newName }),
  moveDuplicates: (items: T.DuplicateMove[]) => call<T.MoveBatch>("move_duplicates", { items }),
  confirmAutoArchive: () => call<T.MoveBatch>("confirm_auto_archive"),
  cancelAutoArchive: () => call<void>("cancel_auto_archive"),
  findBrokenShortcuts: () => call<T.BrokenShortcut[]>("find_broken_shortcuts"),
  moveBrokenShortcuts: (items: T.BrokenShortcut[]) => call<T.MoveBatch>("move_broken_shortcuts", { items }),
  getRules: () => call<T.ArchiveRules>("get_rules"),
  saveRules: (rules: T.ArchiveRules) => call<T.ArchiveRules>("save_rules", { rules }),
  previewArchive: () => call<T.ArchivePreview>("preview_archive"),
  executeArchive: (items: T.ArchiveItem[]) => call<T.MoveBatch>("execute_archive", { items }),
  aiPlanTidy: (boxId: string, instruction: string) => call<T.AiPlan>("ai_plan_tidy", { boxId, instruction }),
  aiApplyTidy: (boxId: string, instruction: string, plan: T.AiPlan) => call<T.AiApplyResult>("ai_apply_tidy", { boxId, instruction, plan }),
  aiHistoryList: () => call<T.AiHistoryEntry[]>("ai_history_list"),
  aiHistoryUndo: (id: string) => call<string>("ai_history_undo", { id }),
  listBatches: () => call<T.MoveBatch[]>("list_batches"),
  undoBatch: (id: string) => call<T.UndoResult>("undo_batch", { id }),
  undoLast: () => call<T.UndoResult>("undo_last"),
  windowReady: (label: string) => call<void>("window_ready", { label }),
  takeManagerTab: () => call<string | null>("take_manager_tab"),
  getSettings: () => call<T.Settings>("get_settings"),
  saveSettings: (settings: T.Settings) => call<T.Settings>("save_settings", { settings }),
  getHotkeyErrors: () => call<string[]>("get_hotkey_errors"),
  setDataDir: (dir: string) => call<T.Settings>("set_data_dir", { dir }),
  dataUsage: () => call<T.DataUsage>("data_usage"),
  backupNow: () => call<string>("backup_now"),
  clearBackups: () => call<void>("clear_backups"),
  clearWebviewCache: () => call<number>("clear_webview_cache"),
  openFolder: (kind: string) => call<void>("open_folder", { kind }),
  exportData: () => call<string>("export_data"),
  importPath: (path: string) => call<T.ImportResult>("import_path", { path }),
  openUrl: (url: string) => call<void>("open_url", { url }),
  openSettings: () => call<void>("open_settings"),
  quitApp: () => call<void>("quit_app"),
  uninstallApp: (deleteData: boolean) => call<void>("uninstall_app", { deleteData }),
  async pickImportPath(): Promise<string | null> {
    if (!isTauri) return null;
    const picked = await openDialog({ multiple: false, title: "导入数据（.zip 备份）", filters: [{ name: "zip", extensions: ["zip"] }] });
    return typeof picked === "string" ? picked : null;
  },
  async pickFolder(title = "选择文件夹"): Promise<string | null> {
    if (!isTauri) return null;
    const picked = await openDialog({ directory: true, multiple: false, title });
    return typeof picked === "string" ? picked : null;
  },
};
