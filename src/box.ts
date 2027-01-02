import { PhysicalSize } from "@tauri-apps/api/dpi";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { api, onEvent } from "./api";
import { isTauri } from "./env";
import { applyAppTheme, applyBoxTheme, BOX_COLORS } from "./theme";
import { computeSnap } from "./snap";
import type { BoxDto, BoxInput, Settings } from "./types";
import { $, basename, debounce, escapeHtml, formatBytes, formatRelative, iconSvg, modalConfirm, modalPrompt, toast, toastAction, validateBoxName } from "./ui";
import {
  currentMonitorRect,
  currentRect,
  onCloseRequested,
  onDragDropFiles,
  onMoved,
  onResized,
  setPhysicalPos,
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
  let rolled = false;
  let expandedH = 0;
  let fileMenu: { name: string; x: number; y: number } | null = null;
  let dragAlt = false;
  let snapping = false;
  let snapTimer = 0;

  root.innerHTML = `
    <div class="box-shell">
      <div class="box-card" id="box-card">
        <header class="box-bar" id="box-bar">
          <span class="box-grip">${iconSvg("box", 14)}</span>
          <span class="box-name" id="box-name"></span>
          <span class="box-count" id="box-count"></span>
          <button class="bar-btn" data-act="roll" title="卷起" aria-label="卷起到标题栏">${iconSvg("chevron", 13)}</button>
          <button class="bar-btn" data-act="refresh" title="刷新" aria-label="刷新">${iconSvg("refresh", 13)}</button>
          <button class="bar-btn" data-act="folder" title="打开文件夹" aria-label="打开文件夹">${iconSvg("folder", 13)}</button>
          <button class="bar-btn" data-act="menu" title="菜单" aria-label="菜单">${iconSvg("more", 13)}</button>
        </header>
        <div class="box-files" id="box-files"></div>
        <footer class="box-foot"><span class="box-folder" id="box-folder"></span></footer>
        <div class="box-menu hidden" id="box-menu"></div>
        <div class="file-menu hidden" id="file-menu"></div>
      </div>
      ${RESIZE_DIRS.map(([key]) => `<div class="resize-handle rh-${key}" data-resize="${key}"></div>`).join("")}
      <div class="snap-line snap-x" id="snap-x"></div>
      <div class="snap-line snap-y" id="snap-y"></div>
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
      return `<div class="box-empty"><div>空盒子</div><div class="box-empty-sub">拖入文件将移到<br>${escapeHtml(box.folder)}</div></div>`;
    }
    const grid = settings?.box_view === "grid";
    const items = box.files
      .map(
        (f) => `<div class="file-item ${f.is_dir ? "is-dir" : ""}" role="button" tabindex="0" data-file="${escapeHtml(f.name)}" data-dir="${f.is_dir ? "1" : "0"}" title="${escapeHtml(f.name)} · ${f.is_dir ? "文件夹" : formatBytes(f.size)}">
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
    card.classList.toggle("rolled", rolled);
    $("#box-bar", root).title = box.locked ? "已锁定位置，右键菜单可解锁" : "";
    $("#box-files", root).innerHTML = filesHtml();
    menu.classList.toggle("hidden", !menuOpen);
    if (menuOpen) menu.innerHTML = menuHtml();
    const fm = $("#file-menu", root);
    fm.classList.toggle("hidden", !fileMenu);
    if (fileMenu) {
      fm.innerHTML = `<div class="file-menu-title">${escapeHtml(fileMenu.name)}</div>
        <button class="menu-item" data-fmenu="open">打开</button>
        <button class="menu-item" data-fmenu="locate">打开所在文件夹</button>
        <button class="menu-item" data-fmenu="copy">复制路径</button>
        <button class="menu-item" data-fmenu="return">移回桌面</button>
        <button class="menu-item" data-fmenu="rename">重命名</button>`;
      fm.style.left = `${Math.max(6, Math.min(window.innerWidth - 150, fileMenu.x))}px`;
      fm.style.top = `${Math.max(6, Math.min(window.innerHeight - 190, fileMenu.y))}px`;
    }
  }

  async function toggleRolled(next = !rolled): Promise<void> {
    if (!box || !box.exists) return;
    if (rolled === next) return;
    card.classList.toggle("rolled", next);
    if (!isTauri) {
      rolled = next;
      return;
    }
    try {
      const win = getCurrentWindow();
      const rect = await currentRect();
      const scale = rect?.scale || 1;
      if (!rect) {
        rolled = next;
        return;
      }
      if (next) {
        expandedH = rect.h;
        rolled = true;
        const barH = Math.round(44 * scale);
        await win.setSize(new PhysicalSize(rect.w, barH));
        await win.setMinSize(new PhysicalSize(220, barH));
      } else {
        rolled = false;
        await win.setSize(new PhysicalSize(rect.w, expandedH || Math.round(320 * scale)));
        await win.setMinSize(new PhysicalSize(220, Math.round(220 * scale)));
      }
    } catch {
      rolled = next;
      card.classList.toggle("rolled", rolled);
    }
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
      if (!isTauri) toast("预览模式下请在管理窗口填写路径");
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
        toastAction(`已移动 ${moved} 个文件`, "撤销", () => {
          void (async () => {
            try {
              const r = await api.undoBatch(batch.id);
              toast(r.restored > 0 ? `已撤销，移回 ${r.restored} 个文件` : "没有可撤销的文件");
              await refresh();
            } catch (err) {
              toast(String(err));
            }
          })();
        });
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
    dragAlt = e.altKey;
    void startDragging();
  });
  // 双击标题栏卷起 / 展开
  $("#box-bar", root).addEventListener("dblclick", (e) => {
    const t = e.target as HTMLElement;
    if (t.closest("button")) return;
    void toggleRolled();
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
      dragAlt = e.altKey;
      void startResize(el.dataset.resize as ResizeDir);
    });
  });

  // 右键菜单：文件上弹出文件动作，其它位置弹出盒子菜单
  card.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    const item = (e.target as HTMLElement).closest(".file-item") as HTMLElement | null;
    if (item?.dataset.file && box) {
      menuOpen = false;
      fileMenu = { name: item.dataset.file, x: e.clientX, y: e.clientY };
      render();
      return;
    }
    fileMenu = null;
    menuOpen = true;
    render();
  });

  // 菜单打开时窗口失焦 / 隐藏就关闭，避免残留
  const closeMenu = () => {
    if (!menuOpen && !fileMenu) return;
    menuOpen = false;
    fileMenu = null;
    render();
  };
  window.addEventListener("blur", closeMenu);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) closeMenu();
  });

  // 点击
  root.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    const fmAct = (t.closest("[data-fmenu]") as HTMLElement | null)?.dataset.fmenu;
    if (fmAct && fileMenu && box) {
      const name = fileMenu.name;
      const targetBox = box;
      fileMenu = null;
      render();
      if (fmAct === "open") void api.openBoxFile(targetBox.id, name).catch((err) => toast(String(err)));
      else if (fmAct === "locate") void api.openBoxFolder(targetBox.id).catch((err) => toast(String(err)));
      else if (fmAct === "copy") {
        const full = `${targetBox.folder.replace(/[\\/]+$/, "")}\\${name}`;
        const done = () => toast("已复制路径");
        if (navigator.clipboard?.writeText) void navigator.clipboard.writeText(full).then(done).catch(() => toast("复制失败"));
        else toast("复制失败");
      } else if (fmAct === "return") {
        void api
          .returnBoxFile(targetBox.id, name)
          .then(() => {
            toast("已移回桌面");
            return refresh();
          })
          .catch((err) => toast(String(err)));
      } else if (fmAct === "rename") {
        void (async () => {
          const v = await modalPrompt({ title: "重命名", value: name, placeholder: "新的文件名", confirmText: "重命名" });
          if (!v || v.trim() === name) return;
          try {
            await api.renameBoxFile(targetBox.id, name, v.trim());
            toast("已重命名");
            await refresh();
          } catch (err) {
            toast(String(err));
          }
        })();
      }
      return;
    }
    if (fileMenu && !t.closest(".file-menu")) {
      fileMenu = null;
      render();
      return;
    }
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
      case "roll":
        void toggleRolled();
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
      onEnter: () => {
        if (rolled) void toggleRolled(false);
        card.classList.add("drag-over");
      },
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

  // 参考线：吸附时在本窗口内闪一下
  function flashGuide(kind: "x" | "y", pos: number): void {
    const line = root.querySelector(kind === "x" ? "#snap-x" : "#snap-y") as HTMLElement | null;
    const shell = root.querySelector(".box-shell") as HTMLElement | null;
    if (!line || !shell) return;
    const limit = kind === "x" ? shell.clientWidth : shell.clientHeight;
    if (pos < 0 || pos > limit) return;
    line.style[kind === "x" ? "left" : "top"] = `${Math.round(pos)}px`;
    line.classList.add("on");
    window.setTimeout(() => line.classList.remove("on"), 520);
  }

  // 位置尺寸记忆：停稳后吸附一次再保存，不在每帧写盘；按住 Alt 时不吸附
  async function settleAfterMove(): Promise<void> {
    if (!box || rolled) return;
    const rect = await currentRect();
    if (!rect) return;
    let target = toWindowState(rect);
    if (!dragAlt && !box.locked && !snapping) {
      const mon = await currentMonitorRect();
      const others = (await api.listBoxes().catch(() => [] as BoxDto[]))
        .filter((b) => b.id !== box!.id && b.visible && b.window)
        .map((b) => ({ x: b.window!.x, y: b.window!.y, w: b.window!.w, h: b.window!.h }));
      const targets = mon ? [{ x: mon.x, y: mon.y, w: mon.w, h: mon.h }, ...others] : others;
      if (targets.length) {
        const threshold = Math.max(4, Math.round(8 * (rect.scale || 1)));
        const res = computeSnap({ x: rect.x, y: rect.y, w: rect.w, h: rect.h }, targets, threshold);
        if (res.dx !== 0 || res.dy !== 0) {
          snapping = true;
          await setPhysicalPos(rect.x + res.dx, rect.y + res.dy);
          target = { ...target, x: target.x + res.dx, y: target.y + res.dy };
          window.setTimeout(() => {
            snapping = false;
          }, 240);
        }
        if (res.guideX != null) flashGuide("x", res.guideX - (rect.x + res.dx));
        if (res.guideY != null) flashGuide("y", res.guideY - (rect.y + res.dy));
      }
    }
    try {
      await api.setBoxWindowState(box.id, target);
    } catch {
      /* ignore */
    }
  }

  const scheduleSettle = (): void => {
    if (snapping) return;
    window.clearTimeout(snapTimer);
    snapTimer = window.setTimeout(() => void settleAfterMove(), 260);
  };
  await onMoved(scheduleSettle);
  await onResized(scheduleSettle);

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
