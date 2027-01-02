export const BOX_NAME_MAX = 40;
export const WIN_RESERVED_NAME = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

export function validateBoxName(raw: string): string | null {
  const name = raw.trim();
  if (!name) return "名称不能为空";
  if (Array.from(name).length > BOX_NAME_MAX) return `名称最多 ${BOX_NAME_MAX} 个字符`;
  if (/[<>:"/\\|?*\u0000-\u001f\u007f-\u009f]/.test(name)) return "名称不能包含 \\ / : * ? \" < > | 等非法字符";
  if (WIN_RESERVED_NAME.test(name)) return "名称不能使用 Windows 保留设备名（如 CON、PRN、AUX、NUL、COM1、LPT1）";
  return null;
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function $(sel: string, root: ParentNode = document): HTMLElement {
  const el = root.querySelector(sel);
  if (!el) throw new Error(`missing element: ${sel}`);
  return el as HTMLElement;
}

export function debounce<A extends unknown[]>(fn: (...args: A) => void, ms: number): (...args: A) => void {
  let timer: number | undefined;
  return (...args: A) => {
    if (timer) window.clearTimeout(timer);
    timer = window.setTimeout(() => fn(...args), ms);
  };
}

let toastTimer: number | undefined;
export function toast(message: string, ms = 2400): void {
  let node = document.getElementById("app-toast");
  if (!node) {
    node = document.createElement("div");
    node.id = "app-toast";
    document.body.appendChild(node);
  }
  node.textContent = message;
  node.classList.add("show");
  if (toastTimer) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => node?.classList.remove("show"), ms);
}

/** 带一个操作按钮的提示条（如「已移动 3 个文件 · 撤销」） */
export function toastAction(message: string, actionLabel: string, onAction: () => void, ms = 7000): void {
  let node = document.getElementById("app-toast");
  if (!node) {
    node = document.createElement("div");
    node.id = "app-toast";
    document.body.appendChild(node);
  }
  node.className = "has-action";
  node.innerHTML = "";
  const span = document.createElement("span");
  span.textContent = message;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "toast-act";
  btn.textContent = actionLabel;
  btn.addEventListener("click", () => {
    node?.classList.remove("show");
    onAction();
  });
  node.append(span, btn);
  if (toastTimer) window.clearTimeout(toastTimer);
  void node.offsetWidth;
  node.classList.add("show");
  toastTimer = window.setTimeout(() => {
    node?.classList.remove("show");
    while (node?.firstChild) node.removeChild(node.firstChild);
    node?.classList.remove("has-action");
  }, ms);
}

const modalStack: Array<{ wrap: HTMLElement; close: () => void }> = [];
const FOCUSABLE_SELECTOR =
  'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';
let dialogTitleSeq = 0;

function visibleFocusables(wrap: HTMLElement): HTMLElement[] {
  return Array.from(wrap.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter((el) => el.getClientRects().length > 0);
}

function onModalKeydown(e: KeyboardEvent): void {
  if (!modalStack.length) return;
  const top = modalStack[modalStack.length - 1];
  if (!top.wrap.isConnected) {
    modalStack.pop();
    if (!modalStack.length) document.removeEventListener("keydown", onModalKeydown);
    return;
  }
  if (e.key === "Escape") {
    e.preventDefault();
    top.close();
    return;
  }
  if (e.key !== "Tab") return;
  const items = visibleFocusables(top.wrap);
  if (!items.length) {
    e.preventDefault();
    return;
  }
  const first = items[0];
  const last = items[items.length - 1];
  const active = document.activeElement as HTMLElement | null;
  if (!active || !items.includes(active)) {
    e.preventDefault();
    (e.shiftKey ? last : first).focus();
    return;
  }
  if (e.shiftKey && active === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && active === last) {
    e.preventDefault();
    first.focus();
  }
}

/// 挂载模态框：Esc 关闭、Tab 焦点陷阱、标题关联、打开时聚焦首个可聚焦元素、关闭后还原焦点；返回幂等的关闭函数。
export function openModal(wrap: HTMLElement, onClose?: () => void): () => void {
  const prev = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  document.body.appendChild(wrap);
  wrap.querySelectorAll<HTMLElement>('.modal-box[role="dialog"]').forEach((dlg) => {
    if (dlg.hasAttribute("aria-label") || dlg.hasAttribute("aria-labelledby")) return;
    const heading = dlg.querySelector<HTMLElement>("h2, h3");
    if (!heading) return;
    if (!heading.id) heading.id = `dlg-title-${++dialogTitleSeq}`;
    dlg.setAttribute("aria-labelledby", heading.id);
  });
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    const idx = modalStack.findIndex((m) => m.wrap === wrap);
    if (idx >= 0) modalStack.splice(idx, 1);
    if (!modalStack.length) document.removeEventListener("keydown", onModalKeydown);
    wrap.remove();
    if (prev && prev.isConnected) prev.focus();
    onClose?.();
  };
  modalStack.push({ wrap, close });
  if (modalStack.length === 1) document.addEventListener("keydown", onModalKeydown);
  const first =
    wrap.querySelector<HTMLElement>("[data-autofocus]") ||
    wrap.querySelector<HTMLElement>(FOCUSABLE_SELECTOR) ||
    wrap.querySelector<HTMLElement>(".modal-box") ||
    wrap;
  if (first) {
    if (!/^(BUTTON|INPUT|SELECT|TEXTAREA|A)$/.test(first.tagName) && !first.hasAttribute("tabindex")) first.setAttribute("tabindex", "-1");
    first.focus();
  }
  return close;
}

export function modalConfirm(opts: {
  title: string;
  message: string;
  details?: string[];
  more?: string;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
}): Promise<boolean> {
  return new Promise((resolve) => {
    const wrap = document.createElement("div");
    wrap.className = "modal-mask";
    const details =
      opts.details && opts.details.length
        ? `<ul class="modal-list">${opts.details.map((d) => `<li>${escapeHtml(d)}</li>`).join("")}</ul>${
            opts.more ? `<p class="modal-more">${escapeHtml(opts.more)}</p>` : ""
          }`
        : "";
    wrap.innerHTML = `
      <div class="modal-box" role="dialog" aria-modal="true">
        <h3>${escapeHtml(opts.title)}</h3>
        <p>${escapeHtml(opts.message)}</p>
        ${details}
        <div class="modal-actions">
          <button class="btn" data-v="0">${escapeHtml(opts.cancelText || "取消")}</button>
          <button class="btn ${opts.danger ? "btn-danger" : "btn-primary"}" data-v="1">${escapeHtml(opts.confirmText || "确定")}</button>
        </div>
      </div>`;
    let result = false;
    const close = openModal(wrap, () => resolve(result));
    const done = (v: boolean) => {
      result = v;
      close();
    };
    wrap.addEventListener("click", (e) => {
      const t = e.target as HTMLElement;
      if (t === wrap) done(false);
      const v = t.closest("[data-v]")?.getAttribute("data-v");
      if (v === "0") done(false);
      if (v === "1") done(true);
    });
  });
}

export function modalAlert(opts: { title: string; message: string; details?: string[]; buttonText?: string }): Promise<void> {
  return new Promise((resolve) => {
    const wrap = document.createElement("div");
    wrap.className = "modal-mask";
    const details =
      opts.details && opts.details.length
        ? `<ul class="modal-list">${opts.details.map((d) => `<li>${escapeHtml(d)}</li>`).join("")}</ul>`
        : "";
    wrap.innerHTML = `
      <div class="modal-box" role="dialog" aria-modal="true">
        <h3>${escapeHtml(opts.title)}</h3>
        <p>${escapeHtml(opts.message)}</p>
        ${details}
        <div class="modal-actions">
          <button class="btn btn-primary" data-v="1">${escapeHtml(opts.buttonText || "知道了")}</button>
        </div>
      </div>`;
    const close = openModal(wrap, () => resolve());
    wrap.addEventListener("click", (e) => {
      const t = e.target as HTMLElement;
      if (t === wrap || t.closest("[data-v]")) close();
    });
  });
}

export function modalPrompt(opts: { title: string; value?: string; placeholder?: string; confirmText?: string }): Promise<string | null> {
  return new Promise((resolve) => {
    const wrap = document.createElement("div");
    wrap.className = "modal-mask";
    wrap.innerHTML = `
      <div class="modal-box" role="dialog" aria-modal="true">
        <h3>${escapeHtml(opts.title)}</h3>
        <input class="modal-input" type="text" value="${escapeHtml(opts.value || "")}" placeholder="${escapeHtml(opts.placeholder || "")}" />
        <div class="modal-actions">
          <button class="btn" data-v="0">取消</button>
          <button class="btn btn-primary" data-v="1">${escapeHtml(opts.confirmText || "确定")}</button>
        </div>
      </div>`;
    const input = wrap.querySelector("input") as HTMLInputElement;
    let result: string | null = null;
    const close = openModal(wrap, () => resolve(result));
    const done = (v: string | null) => {
      result = v;
      close();
    };
    wrap.addEventListener("click", (e) => {
      const t = e.target as HTMLElement;
      if (t === wrap) done(null);
      const v = t.closest("[data-v]")?.getAttribute("data-v");
      if (v === "0") done(null);
      if (v === "1") done(input.value);
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") done(input.value);
    });
    input.focus();
    input.select();
  });
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function formatRelative(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  const diff = Date.now() - d.getTime();
  if (diff < 60_000) return "刚刚";
  if (diff < 3600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff < 86400_000) return `${Math.floor(diff / 3600_000)} 小时前`;
  const p = (n: number) => String(n).padStart(2, "0");
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return sameYear
    ? `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
    : `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export function basename(p: string): string {
  const parts = p.replace(/[\\/]+$/, "").split(/[\\/]/);
  return parts[parts.length - 1] || p;
}

export function iconSvg(name: string, size = 16): string {
  const paths: Record<string, string> = {
    eye: '<path d="M1 8s2.5-4.5 7-4.5S15 8 15 8s-2.5 4.5-7 4.5S1 8 1 8Z"/><circle cx="8" cy="8" r="2.2"/>',
    eyeOff: '<path d="M2 2l12 12M6.5 6.6a2.2 2.2 0 0 0 3 3M4 4.6C2.3 5.8 1 8 1 8s2.5 4.5 7 4.5c1.2 0 2.3-.3 3.2-.7M7 3.6c.3 0 .7-.1 1-.1 4.5 0 7 4.5 7 4.5s-.7 1.3-1.9 2.5"/>',
    edit: '<path d="M11.5 2.5l2 2L5 13H3v-2l8.5-8.5Z"/>',
    pin: '<path d="M9.5 1.5l5 5-1.8 1.8-1.2-.4-2.8 2.8.3 2.4-1.2 1.2-2.6-2.6L2 14.5l-1-1 2.8-3.2L1.2 7.7l1.2-1.2 2.4.3 2.8-2.8-.4-1.2L9.5 1.5Z"/>',
    more: '<circle cx="3" cy="8" r="1.3"/><circle cx="8" cy="8" r="1.3"/><circle cx="13" cy="8" r="1.3"/>',
    close: '<path d="M3.5 3.5l9 9M12.5 3.5l-9 9"/>',
    clock: '<circle cx="8" cy="8" r="6"/><path d="M8 4.5V8l2.5 1.5"/>',
    search: '<circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L14 14"/>',
    plus: '<path d="M8 3v10M3 8h10"/>',
    gear: '<circle cx="8" cy="8" r="2.2"/><path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M12.6 3.4l-1.4 1.4M4.8 11.2l-1.4 1.4"/>',
    trash: '<path d="M2.5 4.5h11M6 4.5V2.8h4v1.7M4 4.5l.7 9h6.6l.7-9"/>',
    folder: '<path d="M1.8 4.2h4.4l1.2 1.5h6.8v7.5H1.8V4.2Z"/>',
    box: '<rect x="2" y="2.5" width="5" height="5" rx="1"/><rect x="9" y="2.5" width="5" height="5" rx="1"/><rect x="2" y="9" width="5" height="5" rx="1"/><rect x="9" y="9" width="5" height="5" rx="1"/>',
    archive: '<rect x="1.8" y="3" width="12.4" height="3.2" rx="1"/><path d="M2.8 6.2v6.6h10.4V6.2M6.2 8.8h3.6"/>',
    logs: '<path d="M3 2.5h10v11H3z"/><path d="M5.5 5.5h5M5.5 8h5M5.5 10.5h3"/>',
    refresh: '<path d="M13.5 8a5.5 5.5 0 1 1-1.7-4M13.5 2.5v3.2h-3.2"/>',
    undo: '<path d="M3 6.5h6.5a3.5 3.5 0 0 1 0 7H6M3 6.5l2.8-2.8M3 6.5l2.8 2.8"/>',
    file: '<path d="M3.5 2h6l3 3v9h-9V2Z"/><path d="M9.5 2v3h3"/>',
    check: '<path d="M3 8.5l3.2 3.2L13 4.8"/>',
    chevron: '<path d="M4 6.5l4 4 4-4"/>',
    ai: '<path d="M8 1.8l1.7 4.1 4.5.4-3.4 2.9 1 4.4L8 11.3l-3.8 2.3 1-4.4L1.8 6.3l4.5-.4L8 1.8Z"/>',
  };
  return `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">${paths[name] || ""}</svg>`;
}
