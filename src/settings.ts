import { api, onEvent } from "./api";
import { AI_BASE_URL_ERROR, APP_NAME, APP_VERSION, CHANGELOG, OTHER_WORKS, RELEASES_API, RELEASES_PAGE, validAiBaseUrl } from "./config";
import { applyAppTheme, BOX_COLORS } from "./theme";
import type { AiMode, DataUsage, Settings } from "./types";
import { $, escapeHtml, formatBytes, iconSvg, modalConfirm, openModal, toast } from "./ui";
import { windowReady } from "./win";

type STab = "general" | "ai" | "appearance" | "data" | "about";

function normalizeAiMode(mode: string | undefined): AiMode {
  return mode === "fast" || mode === "precise" ? mode : "standard";
}

export async function mountSettings(root: HTMLElement, label: string): Promise<void> {
  let settings: Settings | null = null;
  let usage: DataUsage | null = null;
  let tab: STab = "general";
  let hotkeyErrors: string[] = [];
  let aiDraft: { enabled: boolean; base_url: string; model: string; api_key: string } | null = null;
  let saveChain: Promise<boolean> = Promise.resolve(true);

  root.innerHTML = `
    <div class="app-shell settings-shell">
      <aside class="sidebar">
        <div class="brand"><span class="brand-mark">${iconSvg("gear", 18)}</span><span>设置</span></div>
        <nav class="nav">
          <button class="nav-item" data-tab="general">通用</button>
          <button class="nav-item" data-tab="ai">智能增强</button>
          <button class="nav-item" data-tab="appearance">外观</button>
          <button class="nav-item" data-tab="data">数据</button>
          <button class="nav-item" data-tab="about">关于</button>
        </nav>
        <div class="side-foot"><div class="version-line">${APP_NAME} v${APP_VERSION}</div></div>
      </aside>
      <main class="main"><div class="content" id="content"></div></main>
    </div>`;

  const content = $("#content", root);

  async function load(): Promise<void> {
    const boot = await api.bootstrap();
    settings = boot.settings;
    applyAppTheme(settings.theme);
    hotkeyErrors = await api.getHotkeyErrors();
    usage = await api.dataUsage().catch(() => null);
    render();
  }

  function setTab(t: STab): void {
    tab = t;
    document.querySelectorAll(".nav-item").forEach((el) => el.classList.toggle("active", (el as HTMLElement).dataset.tab === t));
    render();
  }

  function save(patch: Partial<Settings>, message?: string): Promise<boolean> {
    saveChain = saveChain.then(async () => {
      if (!settings) return false;
      try {
        const saved = await api.saveSettings({ ...settings, ...patch });
        settings = saved;
        applyAppTheme(saved.theme);
        if (message) toast(message);
        render();
        return true;
      } catch (e) {
        toast(String(e));
        return false;
      }
    });
    return saveChain;
  }

  function captureAiDraft(): void {
    const base = document.getElementById("ai-base") as HTMLInputElement | null;
    if (!base) return;
    aiDraft = {
      enabled: (document.getElementById("ai-enabled") as HTMLInputElement | null)?.checked ?? true,
      base_url: base.value,
      model: (document.getElementById("ai-model") as HTMLInputElement | null)?.value ?? "",
      api_key: (document.getElementById("ai-key") as HTMLInputElement | null)?.value ?? "",
    };
  }

  function render(): void {
    if (!settings) return;
    document.querySelectorAll(".nav-item").forEach((el) => el.classList.toggle("active", (el as HTMLElement).dataset.tab === tab));
    if (tab === "general") renderGeneral();
    if (tab === "ai") renderAi();
    if (tab === "appearance") renderAppearance();
    if (tab === "data") renderData();
    if (tab === "about") renderAbout();
  }

  function layoutListHtml(): string {
    const plans = settings?.layouts || [];
    if (!plans.length) return `<div class="muted-line">还没有保存的布局。</div>`;
    return `<div class="layout-list">${plans
      .map(
        (p, i) => `<div class="layout-row" data-layout="${i}">
          <input type="text" class="layout-name" data-layout-name="${i}" value="${escapeHtml(p.name)}" maxlength="20" />
          <span class="muted-line">${p.boxes.length} 个盒子</span>
          <button class="btn btn-sm" data-layout-apply="${i}">套用</button>
          <button class="btn btn-sm" data-layout-del="${i}">删除</button>
        </div>`,
      )
      .join("")}</div>`;
  }

  function renderGeneral(): void {
    const s = settings!;
    const policyHint =
      s.conflict_policy === "overwrite"
        ? "覆盖会替换目标位置的同名文件，撤销也不能恢复被覆盖的文件。"
        : s.conflict_policy === "skip"
          ? "目标位置已有同名文件时，这个文件不动。"
          : "自动加 (1)(2)，两个文件都保留。";
    content.innerHTML = `
      <header class="topbar"><div><h1>通用</h1><p class="sub">启动、拖入确认、归档和快捷键</p></div></header>
      <div class="panel">
        <label class="switch-row"><div><b>开机自启</b><span>在「启动」文件夹放快捷方式，不写注册表</span></div>
          <input type="checkbox" id="set-autostart" ${s.autostart ? "checked" : ""} /></label>
        <label class="switch-row"><div><b>拖入前确认</b><span>把文件拖到盒子上时，先确认再移动</span></div>
          <input type="checkbox" id="set-confirm-drop" ${s.confirm_drop ? "checked" : ""} /></label>
      </div>
      <div class="panel">
        <h3>归档</h3>
        <div class="switch-row"><div><b>目标重名时怎么处理</b><span>归档和把文件拖进盒子都按这个来</span></div>
          <div class="seg" id="conflict-seg">
            <button class="seg-btn ${s.conflict_policy === "rename" ? "on" : ""}" data-conflict="rename">保留两者</button>
            <button class="seg-btn ${s.conflict_policy === "skip" ? "on" : ""}" data-conflict="skip">跳过</button>
            <button class="seg-btn ${s.conflict_policy === "overwrite" ? "on" : ""}" data-conflict="overwrite">覆盖目标</button>
          </div>
        </div>
        <p class="panel-sub">${policyHint}</p>
        <label class="switch-row"><div><b>每天自动归档</b><span>到点后按当前规则整理，可撤销</span></div>
          <input type="checkbox" id="set-auto-archive" ${s.auto_archive_enabled ? "checked" : ""} /></label>
        <div class="form-grid">
          <label>自动归档时间（HH:MM）<input type="time" id="set-auto-archive-time" value="${escapeHtml(s.auto_archive_time)}" /></label>
        </div>
        <label class="switch-row"><div><b>自动归档前先确认</b><span>到点先列出要移动的文件，确认后才动</span></div>
          <input type="checkbox" id="set-auto-archive-preview" ${s.auto_archive_preview ? "checked" : ""} /></label>
        <p class="panel-sub">开启后到点自动归档一次，结果写入移动日志。</p>
      </div>
      <div class="panel">
        <h3>布局方案</h3>
        <p class="panel-sub">把当前各盒子的位置和大小存成方案，换场景时一键套用。最多 5 套。</p>
        ${layoutListHtml()}
        <div class="row-input"><input type="text" id="layout-new-name" placeholder="布局名称，例如 工作" maxlength="20" /><button class="btn" id="save-layout">保存当前摆放</button></div>
      </div>
      <div class="panel">
        <h3>检查</h3>
        <label class="switch-row"><div><b>每天检查失效快捷方式</b><span>只在托盘提示数量，不自动移动</span></div>
          <input type="checkbox" id="set-broken-check" ${s.broken_check_daily ? "checked" : ""} /></label>
      </div>
      <div class="panel">
        <h3>全局热键</h3>
        <p class="panel-sub">显示 / 隐藏全部盒子，例如 <code>Ctrl+Alt+D</code>，需含修饰键。</p>
        <div class="form-grid">
          <label>显示 / 隐藏全部盒子<input type="text" id="hk-toggle" value="${escapeHtml(s.hotkey_toggle_all)}" /></label>
        </div>
        <div class="row-actions"><button class="btn" id="save-hotkeys">保存热键</button></div>
        ${hotkeyErrors.length ? `<div class="error-box">${hotkeyErrors.map((e) => `<div>${escapeHtml(e)}</div>`).join("")}</div>` : ""}
      </div>
      <div class="panel">
        <h3>数据</h3>
        <p class="panel-sub">数据目录：<code>${escapeHtml(s.data_dir || usage?.paths.data_dir || "%APPDATA%\\桌面整理")}</code></p>
        <div class="row-actions"><button class="btn" data-go="data">打开数据管理</button></div>
      </div>`;
  }

  function renderAi(): void {
    const s = settings!;
    const ai = s.ai || { enabled: true, mode: "standard" as AiMode, base_url: "", model: "", api_key: "" };
    const mode: AiMode = normalizeAiMode(ai.mode);
    const aiEnabled = aiDraft ? aiDraft.enabled : ai.enabled;
    const aiBase = aiDraft ? aiDraft.base_url : ai.base_url;
    const aiModel = aiDraft ? aiDraft.model : ai.model;
    const aiKey = aiDraft ? aiDraft.api_key : ai.api_key;
    content.innerHTML = `
      <header class="topbar"><div><h1>智能增强</h1><p class="sub">选盒子，输入要求，确认后执行</p></div></header>
      <div class="panel">
        <h3>启用</h3>
        <label class="switch-row"><div><b>启用</b><span>关闭后入口不可用</span></div>
          <input type="checkbox" id="ai-enabled" ${aiEnabled ? "checked" : ""} /></label>
      </div>
      <div class="panel">
        <h3>模式</h3>
        <p class="panel-sub">快速：一轮；标准：复核一轮（默认）；精准：多轮复核</p>
        <div class="seg" id="ai-mode-seg">
          <button class="seg-btn ${mode === "fast" ? "on" : ""}" data-ai-mode="fast">快速</button>
          <button class="seg-btn ${mode === "standard" ? "on" : ""}" data-ai-mode="standard">标准</button>
          <button class="seg-btn ${mode === "precise" ? "on" : ""}" data-ai-mode="precise">精准</button>
        </div>
      </div>
      <div class="panel">
        <h3>接口</h3>
        <p class="panel-sub">留空使用内置模型（讯飞星火 lite），或填写自己的 OpenAI 兼容接口。</p>
        <div class="form-grid">
          <label>接口地址<input type="text" id="ai-base" placeholder="留空使用内置地址" value="${escapeHtml(aiBase)}" /></label>
          <label>模型<input type="text" id="ai-model" placeholder="留空使用内置模型" value="${escapeHtml(aiModel)}" /></label>
          <label>密钥<input type="password" id="ai-key" placeholder="留空使用内置密钥" value="${escapeHtml(aiKey)}" /></label>
        </div>
        <p class="panel-sub">只做纯文本，不读图片；密钥只保存在本机 settings.json，备份和导出时不带密钥。</p>
        <div class="row-actions"><button class="btn" id="save-ai">保存设置</button></div>
      </div>`;
  }

  function renderAppearance(): void {
    const s = settings!;
    content.innerHTML = `
      <header class="topbar"><div><h1>外观</h1><p class="sub">主题和盒子外观</p></div></header>
      <div class="panel">
        <h3>主题</h3>
        <div class="seg" id="theme-seg">
          ${(["light", "dark", "system"] as const)
            .map((t) => `<button class="seg-btn ${s.theme === t ? "on" : ""}" data-theme="${t}">${t === "light" ? "浅色" : t === "dark" ? "深色" : "跟随系统"}</button>`)
            .join("")}
        </div>
      </div>
      <div class="panel">
        <h3>新建盒子默认值</h3>
        <div class="field-row"><span>颜色</span><div class="swatches">${BOX_COLORS.map(
          (c) => `<button class="swatch ${c.key === s.default_color ? "on" : ""}" data-color="${c.key}" title="${c.name}" style="background:${c.light.paper}"></button>`,
        ).join("")}</div></div>
        <label class="range-row"><span>透明度 <b id="op-val">${Math.round(s.default_opacity * 100)}%</b></span>
          <input type="range" id="set-opacity" min="0.35" max="1" step="0.01" value="${s.default_opacity}" /></label>
        <label class="check"><input type="checkbox" id="set-pinned" ${s.default_pinned ? "checked" : ""} /> 新盒子默认置顶</label>
      </div>
      <div class="panel">
        <h3>盒子里的文件</h3>
        <div class="seg" id="view-seg">
          <button class="seg-btn ${s.box_view === "list" ? "on" : ""}" data-box-view="list">列表</button>
          <button class="seg-btn ${s.box_view === "grid" ? "on" : ""}" data-box-view="grid">网格</button>
        </div>
      </div>`;
  }

  function renderData(): void {
    const s = settings!;
    const u = usage;
    content.innerHTML = `
      <header class="topbar"><div><h1>数据</h1><p class="sub">数据保存在本机</p></div>
        <div class="toolbar"><button class="btn" id="refresh-usage">刷新占用</button></div></header>
      <div class="panel">
        <h3>占用</h3>
        ${u ? `<div class="usage-grid">
          <div><span>分区盒子</span><b>${u.box_count} 个</b></div>
          <div><span>移动记录</span><b>${u.batch_count} 批</b></div>
          <div><span>备份</span><b>${u.backup_count} 份 · ${formatBytes(u.backups_bytes)}</b></div>
          <div><span>WebView 缓存</span><b>${formatBytes(u.webview_bytes)}</b></div>
          <div><span>数据总计</span><b>${formatBytes(u.data_bytes)}</b></div>
          <div><span>程序</span><b>${formatBytes(u.program_bytes)}</b></div>
        </div>` : `<div class="muted-line">正在统计…</div>`}
        <div class="path-list">
          <div><span>数据目录</span><code>${escapeHtml(u?.paths.data_dir || s.data_dir || "")}</code><button class="btn btn-sm" data-folder="data">打开</button></div>
          <div><span>备份目录</span><code>${escapeHtml(u?.paths.backups_dir || "")}</code><button class="btn btn-sm" data-folder="backups">打开</button></div>
          <div><span>缓存目录</span><code>${escapeHtml(u?.paths.webview_dir || "")}</code><button class="btn btn-sm" data-folder="webview">打开</button></div>
          <div><span>桌面</span><code>${escapeHtml(u?.paths.desktop_dir || "")}</code><button class="btn btn-sm" data-folder="desktop">打开</button></div>
        </div>
        <div class="row-actions wrap">
          <button class="btn" id="backup-now">备份</button>
          <button class="btn" id="export-all">导出数据（zip）</button>
          <button class="btn" id="import-all">导入数据（zip）</button>
          <button class="btn" id="clear-backups">清理旧备份</button>
          <button class="btn" id="clear-cache">清理 WebView 缓存</button>
        </div>
      </div>
      <div class="panel">
        <h3>修改数据文件夹</h3>
        <p class="panel-sub">改目录时请选空文件夹，现有数据会移过去。</p>
        <div class="row-input"><input type="text" id="new-data-dir" placeholder="例如 D:\\桌面整理数据" value="${escapeHtml(s.data_dir || "")}" /><button class="btn" id="apply-data-dir">应用</button></div>
      </div>
      <div class="panel danger-zone">
        <h3>卸载</h3>
        <p class="panel-sub">删除快捷方式和程序本体，之后可选择是否保留数据。</p>
        <button class="btn btn-danger" id="uninstall-btn">卸载桌面整理</button>
      </div>`;
  }

  function renderAbout(): void {
    content.innerHTML = `
      <header class="topbar"><div><h1>关于</h1><p class="sub">${APP_NAME} v${APP_VERSION}</p></div>
        <div class="toolbar"><button class="btn" id="check-update">检查更新</button></div></header>
      <div class="panel">
        <h3>${APP_NAME}</h3>
        <p class="panel-sub">桌面分区盒与自动归档。只移动文件，可整批撤销。</p>
        <div class="update-result" id="update-result"></div>
      </div>
      <div class="panel">
        <h3>更新日志</h3>
        ${CHANGELOG.map((c) => `<div class="log-item"><div class="log-head"><b>v${escapeHtml(c.version)}</b><span>${escapeHtml(c.date)}</span></div><ul>${c.items.map((i) => `<li>${escapeHtml(i)}</li>`).join("")}</ul></div>`).join("")}
      </div>
      <div class="panel">
        <h3>求打赏</h3>
        <p class="panel-sub">如果它帮到你，可以请我喝杯奶茶。</p>
        <div class="qr-row">
          <img src="/support-wechat.png" alt="微信收款码" data-zoom="微信收款码" />
          <img src="/support-alipay.jpg" alt="支付宝收款码" data-zoom="支付宝收款码" />
        </div>
      </div>
      <div class="panel">
        <h3>其他作品</h3>
        ${OTHER_WORKS.length ? OTHER_WORKS.map((w) => `<div class="link-row"><button class="btn btn-sm" data-url="${escapeHtml(w.url)}">${escapeHtml(w.name)}</button></div>`).join("") : `<p class="panel-sub">陆续上线。</p>`}
        <p class="panel-sub">开源协议：MIT</p>
      </div>`;
  }

  function parseVersion(release: { tag_name?: string; name?: string }): string {
    const raw = `${release.tag_name || ""} ${release.name || ""}`;
    const m = /(\d+\.\d+\.\d+)/.exec(raw);
    return m ? m[1] : "";
  }

  function versionNewer(latest: string, current: string): boolean {
    const a = latest.split(".").map(Number);
    const b = current.split(".").map(Number);
    for (let i = 0; i < 3; i++) {
      if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
    }
    return false;
  }

  async function checkUpdate(): Promise<void> {
    const box = document.getElementById("update-result");
    if (!box) return;
    box.textContent = "正在检查…";
    const ctl = new AbortController();
    const timer = window.setTimeout(() => ctl.abort(), 8000);
    try {
      const res = await fetch(RELEASES_API, { headers: { Accept: "application/vnd.github+json" }, signal: ctl.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const latest = parseVersion(data);
      if (latest && versionNewer(latest, APP_VERSION)) {
        const rawUrl = String(data.html_url || "");
        const safeUrl = /^https:\/\/github\.com\/jugu513\/desk-tidy\//.test(rawUrl) ? rawUrl : RELEASES_PAGE;
        box.innerHTML = `发现新版本 v${escapeHtml(latest)} <button class="btn btn-sm" data-url="${escapeHtml(safeUrl)}">下载</button>`;
      } else {
        box.textContent = "已经是最新版本。";
      }
    } catch {
      box.textContent = "检查失败，稍后再试。";
    } finally {
      window.clearTimeout(timer);
    }
  }

  async function openUninstallDialog(): Promise<void> {
    const wrap = document.createElement("div");
    wrap.className = "modal-mask";
    wrap.innerHTML = `
      <div class="modal-box" role="dialog" aria-modal="true">
        <h3>卸载桌面整理</h3>
        <p>将删除快捷方式和程序本体。要同时删除盒子配置、归档规则和移动日志吗？桌面上的文件不会被动。</p>
        <div class="modal-actions three">
          <button class="btn" data-v="cancel">取消</button>
          <button class="btn" data-v="keep">保留数据</button>
          <button class="btn btn-danger" data-v="delete">删除数据</button>
        </div>
      </div>`;
    const close = openModal(wrap);
    wrap.addEventListener("click", (e) => {
      const v = (e.target as HTMLElement).closest("[data-v]")?.getAttribute("data-v");
      if (!v) return;
      close();
      if (v === "cancel") return;
      void (async () => {
        const deleteData = v === "delete";
        const ok = await modalConfirm({
          title: deleteData ? "确认卸载并删除数据" : "确认卸载",
          message: deleteData ? "程序本体和盒子配置、归档规则、移动日志都会被删除，不能恢复。桌面上的文件不受影响。" : "只删除程序本体和快捷方式，数据保留在数据目录。",
          confirmText: "卸载",
          danger: true,
        });
        if (!ok) return;
        try {
          await api.uninstallApp(deleteData);
        } catch (err) {
          toast(String(err));
        }
      })();
    });
  }

  root.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    const nav = t.closest(".nav-item") as HTMLElement | null;
    if (nav?.dataset.tab) {
      setTab(nav.dataset.tab as STab);
      return;
    }
    const go = t.closest("[data-go]") as HTMLElement | null;
    if (go?.dataset.go) {
      setTab(go.dataset.go as STab);
      return;
    }
    const themeBtn = t.closest("button[data-theme]") as HTMLElement | null;
    if (themeBtn?.dataset.theme) {
      void save({ theme: themeBtn.dataset.theme as Settings["theme"] });
      return;
    }
    const viewBtn = t.closest("button[data-box-view]") as HTMLElement | null;
    if (viewBtn?.dataset.boxView) {
      void save({ box_view: viewBtn.dataset.boxView as Settings["box_view"] });
      return;
    }
    const conflictBtn = t.closest("button[data-conflict]") as HTMLElement | null;
    if (conflictBtn?.dataset.conflict) {
      void save({ conflict_policy: conflictBtn.dataset.conflict as Settings["conflict_policy"] }, "已保存");
      return;
    }
    const aiModeBtn = t.closest("button[data-ai-mode]") as HTMLElement | null;
    if (aiModeBtn?.dataset.aiMode) {
      captureAiDraft();
      const mode = normalizeAiMode(aiModeBtn.dataset.aiMode);
      root.querySelectorAll("#ai-mode-seg .seg-btn").forEach((el) => el.classList.toggle("on", el === aiModeBtn));
      const currentAi = settings?.ai || { enabled: true, mode: "standard" as AiMode, base_url: "", model: "", api_key: "" };
      void save({ ai: { ...currentAi, mode } }, "模式已保存");
      return;
    }
    const colorBtn = t.closest("button.swatch[data-color]") as HTMLElement | null;
    if (colorBtn?.dataset.color) {
      void save({ default_color: colorBtn.dataset.color });
      return;
    }
    const folder = t.closest("button[data-folder]") as HTMLElement | null;
    if (folder?.dataset.folder) {
      void api.openFolder(folder.dataset.folder).catch((err) => toast(String(err)));
      return;
    }
    const zoom = t.closest("img[data-zoom]") as HTMLImageElement | null;
    if (zoom) {
      const mask = document.createElement("div");
      mask.className = "modal-mask zoom-mask";
      mask.setAttribute("role", "dialog");
      mask.setAttribute("aria-modal", "true");
      mask.setAttribute("aria-label", zoom.alt || "图片预览");
      mask.innerHTML = `<img src="${zoom.src}" alt="${zoom.alt}" />`;
      const close = openModal(mask);
      mask.addEventListener("click", () => close());
      return;
    }
    const urlBtn = t.closest("button[data-url]") as HTMLElement | null;
    if (urlBtn?.dataset.url) {
      void api.openUrl(urlBtn.dataset.url);
      return;
    }
    const id = t.id;
    if (id === "save-ai") {
      const enabled = (document.getElementById("ai-enabled") as HTMLInputElement)?.checked ?? true;
      const base_url = (document.getElementById("ai-base") as HTMLInputElement)?.value.trim() || "";
      const model = (document.getElementById("ai-model") as HTMLInputElement)?.value.trim() || "";
      const api_key = (document.getElementById("ai-key") as HTMLInputElement)?.value.trim() || "";
      const mode: AiMode = normalizeAiMode(settings?.ai?.mode);
      if (!validAiBaseUrl(base_url)) {
        toast(AI_BASE_URL_ERROR);
        return;
      }
      if (base_url.length > 300) {
        toast("接口地址太长");
        return;
      }
      if (Array.from(model).length > 60) {
        toast("模型名太长，最多 60 个字符");
        return;
      }
      if (Array.from(api_key).length > 200) {
        toast("密钥太长");
        return;
      }
      void save({ ai: { enabled, mode, base_url, model, api_key } }, "设置已保存").then((ok) => {
        if (ok) aiDraft = null;
      });
      return;
    }
    if (id === "save-hotkeys") {
      void save({ hotkey_toggle_all: (document.getElementById("hk-toggle") as HTMLInputElement).value }, "热键已保存").then(async () => {
        hotkeyErrors = await api.getHotkeyErrors();
        if (hotkeyErrors.length) toast("热键注册失败");
        render();
      });
      return;
    }
    if (id === "refresh-usage") {
      void api.dataUsage().then((u) => {
        usage = u;
        render();
      });
      return;
    }
    if (id === "backup-now") {
      void api
        .backupNow()
        .then((p) => {
          toast(`已备份：${p}`);
          return api.dataUsage();
        })
        .then((u) => {
          usage = u;
          render();
        })
        .catch((err) => toast(String(err)));
      return;
    }
    if (id === "export-all") {
      void api
        .exportData()
        .then((p) => toast(`已导出：${p}`))
        .catch((err) => toast(String(err)));
      return;
    }
    if (id === "import-all") {
      void (async () => {
        const path = await api.pickImportPath();
        if (!path) return;
        try {
          const r = await api.importPath(path);
          toast(`导入 ${r.boxes} 个盒子、${r.batches} 批日志，跳过 ${r.skipped} 项`);
          usage = await api.dataUsage().catch(() => usage);
          render();
        } catch (err) {
          toast(String(err));
        }
      })();
      return;
    }
    if (id === "clear-backups") {
      void (async () => {
        const ok = await modalConfirm({ title: "清理旧备份", message: "删除全部备份 zip 文件。", confirmText: "清理", danger: true });
        if (!ok) return;
        await api.clearBackups();
        usage = await api.dataUsage().catch(() => usage);
        toast("备份已清理");
        render();
      })();
      return;
    }
    if (id === "clear-cache") {
      void api
        .clearWebviewCache()
        .then((freed) => {
          toast(`已清理 ${formatBytes(freed)}`);
          return api.dataUsage();
        })
        .then((u) => {
          usage = u;
          render();
        })
        .catch((err) => toast(String(err)));
      return;
    }
    if (id === "apply-data-dir") {
      const dir = (document.getElementById("new-data-dir") as HTMLInputElement).value.trim();
      void (async () => {
        const ok = await modalConfirm({
          title: "修改数据文件夹",
          message: dir ? `把数据移动到：${dir}\n目标必须是空文件夹。` : "恢复默认 AppData 目录（目标需为空）。",
          confirmText: "移动",
        });
        if (!ok) return;
        try {
          settings = await api.setDataDir(dir);
          usage = await api.dataUsage().catch(() => usage);
          toast("数据目录已更新");
          render();
        } catch (err) {
          toast(String(err));
        }
      })();
      return;
    }
    const applyLayoutBtn = t.closest("[data-layout-apply]") as HTMLElement | null;
    if (applyLayoutBtn?.dataset.layoutApply != null) {
      const i = Number(applyLayoutBtn.dataset.layoutApply);
      const plan = settings?.layouts?.[i];
      if (!plan) return;
      void api
        .applyLayout(plan)
        .then((n) => toast(n > 0 ? `已按「${plan.name}」归位 ${n} 个盒子` : `「${plan.name}」里没有匹配的盒子`))
        .catch((err) => toast(String(err)));
      return;
    }
    const delLayoutBtn = t.closest("[data-layout-del]") as HTMLElement | null;
    if (delLayoutBtn?.dataset.layoutDel != null) {
      const i = Number(delLayoutBtn.dataset.layoutDel);
      const plan = settings?.layouts?.[i];
      if (!plan) return;
      void (async () => {
        const ok = await modalConfirm({
          title: "删除布局",
          message: `删除布局「${plan.name}」？盒子本身不受影响。`,
          confirmText: "删除",
          danger: true,
        });
        if (!ok) return;
        void save({ layouts: (settings?.layouts || []).filter((_, k) => k !== i) }, "布局已删除");
      })();
      return;
    }
    if (id === "save-layout") {
      const input = document.getElementById("layout-new-name") as HTMLInputElement | null;
      const name = (input?.value || "").trim();
      if (!name) {
        toast("先填布局名称");
        input?.focus();
        return;
      }
      void (async () => {
        try {
          const list = await api.listBoxes();
          const boxes = list
            .filter((b) => b.visible && b.window)
            .map((b) => ({ name: b.name, x: b.window!.x, y: b.window!.y, w: b.window!.w, h: b.window!.h }));
          if (!boxes.length) {
            toast("还没有能保存位置的盒子");
            return;
          }
          const cur = settings?.layouts || [];
          const plan = { name, boxes };
          const idx = cur.findIndex((p) => p.name === name);
          const next = idx >= 0 ? cur.map((p, k) => (k === idx ? plan : p)) : [...cur, plan];
          void save({ layouts: next }, `已保存布局「${name}」`);
        } catch (err) {
          toast(String(err));
        }
      })();
      return;
    }
    if (id === "uninstall-btn") {
      void openUninstallDialog();
      return;
    }
    if (id === "check-update") {
      void checkUpdate();
      return;
    }
  });

  root.addEventListener("change", (e) => {
    const t = e.target as HTMLElement;
    if (t.id === "ai-enabled") captureAiDraft();
    if (t.id === "set-autostart") void save({ autostart: (t as HTMLInputElement).checked }, "已保存");
    if (t.id === "set-confirm-drop") void save({ confirm_drop: (t as HTMLInputElement).checked }, "已保存");
    if (t.id === "set-pinned") void save({ default_pinned: (t as HTMLInputElement).checked });
    if (t.id === "set-auto-archive") void save({ auto_archive_enabled: (t as HTMLInputElement).checked }, "已保存");
    if (t.id === "set-auto-archive-preview") void save({ auto_archive_preview: (t as HTMLInputElement).checked }, "已保存");
    if (t.id === "set-broken-check") void save({ broken_check_daily: (t as HTMLInputElement).checked }, "已保存");
    const layoutNameInput = t.closest("[data-layout-name]") as HTMLInputElement | null;
    if (layoutNameInput?.dataset.layoutName != null) {
      const i = Number(layoutNameInput.dataset.layoutName);
      const v = layoutNameInput.value.trim();
      if (!v) {
        toast("布局名称不能为空");
        render();
        return;
      }
      const next = (settings?.layouts || []).map((p, k) => (k === i ? { ...p, name: v } : p));
      void save({ layouts: next }, "布局已改名");
    }
    if (t.id === "set-auto-archive-time") {
      const v = (t as HTMLInputElement).value.trim();
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) {
        toast("时间格式是 HH:MM，例如 21:00");
        return;
      }
      void save({ auto_archive_time: v }, "已保存");
    }
  });

  root.addEventListener("input", (e) => {
    const t = e.target as HTMLElement;
    if (t.id === "ai-base" || t.id === "ai-model" || t.id === "ai-key") captureAiDraft();
    if (t.id === "set-opacity") {
      const val = Number((t as HTMLInputElement).value);
      const label = document.getElementById("op-val");
      if (label) label.textContent = `${Math.round(val * 100)}%`;
      if (settings) settings.default_opacity = val;
    }
  });

  root.addEventListener("pointerup", (e) => {
    const t = e.target as HTMLElement;
    if (t.id === "set-opacity" && settings) {
      void save({ default_opacity: settings.default_opacity });
    }
  });

  await onEvent("switch-settings-tab", (t: STab) => {
    if (["general", "ai", "appearance", "data", "about"].includes(t)) setTab(t);
  });
  await onEvent("data-changed", async () => {
    usage = await api.dataUsage().catch(() => usage);
    if (tab === "data") render();
  });
  await onEvent("settings-changed", (s: Settings) => {
    settings = s;
    applyAppTheme(s.theme);
    render();
  });

  await load();
  setTab("general");
  await windowReady(label);
}
