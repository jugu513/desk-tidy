import { api, onEvent } from "./api";
import { isTauri } from "./env";
import { applyAppTheme, applyBoxTheme, BOX_COLORS } from "./theme";
import type { BoxDto, BoxInput, Settings } from "./types";
import { $, basename, debounce, escapeHtml, formatBytes, formatRelative, iconSvg, modalConfirm, modalPrompt, toast, validateBoxName } from "./ui";
import {
  currentRect,
  onCloseRequested,
  onDragDropFiles,
  onMoved,
  onResized,
  startDragging,
  startResize,
  toWindowState,
  windowReady,
  type ResizeDir,
} from "./win";

const RESIZE_DIRS: [string, ResizeDir][] = [
  ["n", "North"],
  ["s", "South"],
  ["w", "West"],
  ["e", "East"],
  ["nw", "NorthWest"],
  ["ne", "NorthEast"],
  ["sw", "SouthWest"],
  ["se", "SouthEast"],
];

export async function mountBox(root: HTMLElement, id: string, label: string): Promise<void> {
  let box: BoxDto | null = null;
  let settings: Settings | null = null;
  let menuOpen = false;

  root.innerHTML = `
    <div class="box-shell">
      <div class="box-card" id="box-card">
        <header class="box-bar" id="box-bar">
          <span class="box-grip">${iconSvg("box", 14)}</span>
          <span class="box-name" id="box-name"></span>
          <span class="box-count" id="box-count"></span>
          <button class="bar-btn" data-act="refresh" title="刷新" aria-label="刷新">${iconSvg("refresh", 13)}</button>
          <button class="bar-btn" data-act="folder" title="打开文件夹" aria-label="打开文件夹">${iconSvg("folder", 13)}</button>
          <button class="bar-btn" data-act="menu" title="菜单" aria-label="菜单">${iconSvg("more", 13)}</button>
        </header>
        <div class="box-files" id="box-files"></div>
        <footer class="box-foot"><span class="box-folder" id="box-folder"></span></footer>
        <div class="box-menu hidden" id="box-menu"></div>
      </div>
      ${RESIZE_DIRS.map(([key]) => `<div class="resize-handle rh-${key}" data-resize="${key}"></div>`).join("")}
    </div>`;

  const card = $("#box-card", root);
  const menu = $("#box-menu", root);

  function applyTheme(): void {
    if (!settings) return;
    applyAppTheme(settings.theme);
    if (box) applyBoxTheme(card, box.color, box.opacity, settings.theme);
  }

  function menuHtml(): string {
    if (!box) return "";
    return `
      <div class="menu-label">颜色</div>
      <div class="menu-swatches">${BOX_COLORS.map(
        (c) =>
          `<button class="swatch ${c.key === box!.color ? "on" : ""}" data-color="${c.key}" title="${c.name}" style="background:${c.light.paper}"></button>`,
      ).join("")}</div>
      <div class="menu-sep"></div>
      <div class="menu-row"><span>透明度</span><input type="range" id="menu-opacity" min="0.35" max="1" step="0.01" value="${box.opacity}" /></div>
      <div class="menu-row"><label class="menu-check"><input type="checkbox" id="menu-pinned" ${box.pinned ? "checked" : ""} /> 置顶显示</label></div>
      <div class="menu-row"><label class="menu-check"><input type="checkbox" id="menu-locked" ${box.locked ? "checked" : ""} /> 锁定位置</label></div>
      <div class="menu-sep"></div>
      <div class="menu-grid">
        <button class="menu-item" data-act="rename">重命名</button>
        <button class="menu-item" data-act="change-folder">换文件夹</button>
        <button class="menu-item" data-act="open-folder">打开文件夹</button>
        <button class="menu-item" data-act="hide">隐藏盒子</button>
        <button class="menu-item danger" data-act="delete">删除盒子</button>
      </div>`;
  }

  function filesHtml(): string {
    if (!box) {
      return `<div class="box-empty"><div>这个盒子已经删除了</div><div class="box-empty-sub">文件夹和文件不受影响</div></div>`;
    }
    if (!box.exists) {
      return `<div class="box-empty"><div>文件夹不存在</div><div class="box-empty-sub">${escapeHtml(box.folder)}</div><button class="btn btn-sm" data-act="change-folder">选择文件夹</button></div>`;
    }
    if (!box.files.length) {
      return `<div class="box-empty"><div>空盒子</div><div class="box-empty-sub">把文件拖到这里，会移动到<br>${escapeHtml(box.folder)}</div></div>`;
    }
    const grid = settings?.box_view === "grid";
    const items = box.files
      .map(
        (f) => `<div class="file-item ${f.is_dir ? "is-dir" : ""}" role="button" tabindex="0" data-file="${escapeHtml(f.name)}" data-dir="${f.is_dir ? "1" : "0"}" title="${escapeHtml(f.name)} · ${f.is_dir ? "文件夹" : formatBytes(f.size)} · 双击打开">
          <span class="file-ic">${iconSvg(f.is_dir ? "folder" : "file", grid ? 20 : 14)}</span>
          <span class="file-name">${escapeHtml(f.name)}</span>
          ${grid ? "" : `<span class="file-meta">${formatRelative(f.modified)}</span>`}
        </div>`,
      )
      .join("");
    const more = box.truncated ? `<div class="box-more">只显示前 ${box.files.length} 项，共 ${box.count} 项</div>` : "";
    return `<div class="box-files-inner ${grid ? "grid" : "list"}">${items}</div>${more}`;
  }

  function render(): void {
    applyTheme();
    if (!box) {
      $("#box-name", root).textContent = "盒子不存在";
      $("#box-count", root).textContent = "";
      $("#box-folder", root).textContent = "";
      $("#box-files", root).innerHTML = filesHtml();
      menu.classList.add("hidden");
      return;
    }
    const nameEl = $("#box-name", root);
    nameEl.textContent = box.name;
    nameEl.title = box.name;
    $("#box-count", root).textContent = box.exists ? `${box.count} 项` : "";
    const folderEl = $("#box-folder", root);
    folderEl.textContent = box.folder;
    folderEl.title = box.folder;
    card.classList.toggle("locked", Boolean(box.locked));
    $("#box-bar", root).title = box.locked ? "已锁定位置，右键菜单可解锁" : "";
    $("#box-files", root).innerHTML = filesHtml();
    menu.classList.toggle("hidden", !menuOpen);
    if (menuOpen) menu.innerHTML = menuHtml();
  }

  async function refresh(): Promise<void> {
    try {
      box = await api.getBox(id);
    } catch {
      box = null;
    }
    render();
  }

  async function updateBox(patch: Partial<BoxInput>): Promise<void> {
    if (!box) return;
    try {
      box = await api.saveBox({
        id: box.id,
        name: box.name,
        color: box.color,
        folder: box.folder,
        opacity: box.opacity,
        pinned: box.pinned,
        locked: box.locked,
        ...patch,
      });
      render();
    } catch (e) {
      toast(String(e));
    }
  }

  async function renameBox(): Promise<void> {
    if (!box) return;
    const v = await modalPrompt({ title: "重命名盒子", value: box.name, placeholder: "盒子名称", confirmText: "保存" });
    if (v == null) return;
    const nameErr = validateBoxName(v);
    if (nameErr) {
      toast(nameErr);
      return;
    }
    menuOpen = false;
    await updateBox({ name: v.trim() });
  }

  async function changeFolder(): Promise<void> {
    if (!box) return;
    const picked = await api.pickFolder("选择盒子对应的文件夹");
    if (!picked) {
      if (!isTauri) toast("浏览器预览里请在管理窗口填写文件夹路径");
      return;
    }
    menuOpen = false;
    await updateBox({ folder: picked });
  }

  async function deleteBox(): Promise<void> {
    if (!box) return;
    const ok = await modalConfirm({ title: "删除盒子", message: "只删除这个盒子，文件夹和里面的文件都保留。", confirmText: "删除盒子", danger: true });
    if (!ok) return;
    menuOpen = false;
    try {
      await api.deleteBox(box.id);
    } catch (e) {
      toast(String(e));
    }
  }

  async function handleDrop(paths: string[]): Promise<void> {
    if (!box || !paths.length) return;
    const target = box;
    const names = paths.map((p) => basename(p));
    if (settings?.confirm_drop) {
      const ok = await modalConfirm({
        title: `移动到「${target.name}」`,
        message: `${names.length} 个文件会移动到：\n${target.folder}`,
        details: names.slice(0, 10),
        more: names.length > 10 ? `还有 ${names.length - 10} 个` : undefined,
        confirmText: "移动",
      });
      if (!ok) return;
    }
    try {
      const batch = await api.dropFilesToBox(target.id, paths);
      const moved = batch.items.filter((i) => i.status === "moved").length;
      const other = batch.items.filter((i) => i.status !== "moved");
      if (moved === 0) {
        toast(other[0] ? `没有移动：${other[0].message}` : "没有移动文件");
      } else {
        toast(`已移动 ${moved} 个文件，可在管理窗口撤销`);
      }
      await refresh();
    } catch (e) {
      toast(String(e));
    }
  }

  // 拖拽移动窗口（锁定位置后不能拖动，拖入文件不受影响）
  $("#box-bar", root).addEventListener("mousedown", (e) => {
    const t = e.target as HTMLElement;
    if (t.closest("button") || e.button !== 0) return;
    if (!box || box.locked) return;
    void startDragging();
  });

  // 双击或按 Enter/Space 打开文件；文件夹打开盒子文件夹
  const openFileItem = (item: HTMLElement): void => {
    if (!box) return;
    const name = item.dataset.file || "";
    if (!name) return;
    if (item.dataset.dir === "1") {
      void api.openBoxFolder(id).catch((err) => toast(String(err)));
    } else {
      void api.openBoxFile(box.id, name).catch((err) => toast(String(err)));
    }
  };
  root.addEventListener("dblclick", (e) => {
    const item = (e.target as HTMLElement).closest(".file-item") as HTMLElement | null;
    if (item) openFileItem(item);
  });
  root.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const item = (e.target as HTMLElement).closest(".file-item") as HTMLElement | null;
    if (!item) return;
    e.preventDefault();
    openFileItem(item);
  });

  // 缩放
  root.querySelectorAll<HTMLElement>("[data-resize]").forEach((el) => {
    el.addEventListener("mousedown", (e) => {
      e.preventDefault();
      void startResize(el.dataset.resize as ResizeDir);
    });
  });

  // 右键菜单
  card.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    menuOpen = true;
    render();
  });

  // 菜单打开时窗口失焦 / 隐藏就关闭，避免残留
  const closeMenu = () => {
    if (!menuOpen) return;
    menuOpen = false;
    render();
  };
  window.addEventListener("blur", closeMenu);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) closeMenu();
  });

  // 点击
  root.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    const colorBtn = t.closest("[data-color]") as HTMLElement | null;
    if (colorBtn?.dataset.color) {
      void updateBox({ color: colorBtn.dataset.color });
      return;
    }
    const actEl = t.closest("[data-act]") as HTMLElement | null;
    const act = actEl?.dataset.act;
    if (!act) {
      if (menuOpen && !t.closest(".box-menu")) {
        menuOpen = false;
        render();
      }
      return;
    }
    switch (act) {
      case "menu":
        menuOpen = !menuOpen;
        render();
        break;
      case "refresh":
        void refresh();
        break;
      case "folder":
        void api.openBoxFolder(id).catch((err) => toast(String(err)));
        break;
      case "open-folder":
        menuOpen = false;
        render();
        void api.openBoxFolder(id).catch((err) => toast(String(err)));
        break;
      case "rename":
        void renameBox();
        break;
      case "change-folder":
        void changeFolder();
        break;
      case "hide":
        menuOpen = false;
        void api.setBoxVisible(id, false).catch((err) => toast(String(err)));
        break;
      case "delete":
        void deleteBox();
        break;
      default:
        break;
    }
  });

  root.addEventListener("input", (e) => {
    const t = e.target as HTMLElement;
    if (t.id === "menu-opacity" && box) {
      box.opacity = Number((t as HTMLInputElement).value);
      applyTheme();
    }
  });

  const saveOpacity = debounce(() => {
    if (box) void updateBox({ opacity: box.opacity });
  }, 350);

  root.addEventListener("change", (e) => {
    const t = e.target as HTMLElement;
    if (t.id === "menu-opacity") saveOpacity();
    if (t.id === "menu-pinned" && box) void updateBox({ pinned: (t as HTMLInputElement).checked });
    if (t.id === "menu-locked" && box) void updateBox({ locked: (t as HTMLInputElement).checked });
  });

  // 拖入文件：Windows 上用 Tauri 的 drag-drop 事件拿路径
  if (isTauri) {
    await onDragDropFiles({
      onEnter: () => card.classList.add("drag-over"),
      onLeave: () => card.classList.remove("drag-over"),
      onDrop: (paths) => {
        card.classList.remove("drag-over");
        void handleDrop(paths);
      },
    });
  } else {
    // 浏览器预览：把路径文本拖进来也能演示
    card.addEventListener("dragover", (e) => {
      e.preventDefault();
      card.classList.add("drag-over");
    });
    card.addEventListener("dragleave", () => card.classList.remove("drag-over"));
    card.addEventListener("drop", (e) => {
      e.preventDefault();
      card.classList.remove("drag-over");
      const text = e.dataTransfer?.getData("text/plain") || "";
      const paths = text
        .split(/\r?\n/)
        .map((x) => x.trim())
        .filter(Boolean);
      if (paths.length) void handleDrop(paths);
    });
  }

  // 位置尺寸记忆
  const saveWinState = debounce(async () => {
    if (!box) return;
    const rect = await currentRect();
    if (rect) {
      try {
        await api.setBoxWindowState(box.id, toWindowState(rect));
      } catch {
        /* ignore */
      }
    }
  }, 350);
  await onMoved(() => saveWinState());
  await onResized(() => saveWinState());

  // 关窗 = 隐藏盒子
  await onCloseRequested(async () => {
    if (box) {
      try {
        await api.setBoxVisible(box.id, false);
      } catch {
        /* ignore */
      }
    }
  });

  await onEvent("box-changed", (payload: BoxDto) => {
    if (payload && payload.id === id) {
      box = payload;
      render();
    }
  });
  await onEvent("boxes-changed", () => void refresh());
  await onEvent("settings-changed", (s: Settings) => {
    settings = s;
    render();
  });

  const boot = await api.bootstrap();
  settings = boot.settings;
  box = boot.boxes.find((b) => b.id === id) || null;
  if (!box) {
    try {
      box = await api.getBox(id);
    } catch {
      box = null;
    }
  }
  applyAppTheme(settings.theme);
  if (window.matchMedia) {
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => applyTheme());
  }
  render();
  await windowReady(label);
}
