import { api, onEvent } from "./api";
import { APP_NAME, APP_VERSION } from "./config";
import { isTauri } from "./env";
import { applyAppTheme, BOX_COLORS } from "./theme";
import type { AiHistoryEntry, AiPlan, ArchiveItem, ArchivePreview, ArchiveRules, BoxDto, BrokenShortcut, MoveBatch, Settings, UndoResult } from "./types";
import { $, BOX_NAME_MAX, basename, escapeHtml, formatBytes, formatDateTime, formatRelative, iconSvg, modalAlert, modalConfirm, openModal, toast, toastAction, validateBoxName } from "./ui";
import { windowReady } from "./win";

type Tab = "boxes" | "archive" | "logs";

export async function mountManager(root: HTMLElement, label: string): Promise<void> {
  let settings: Settings | null = null;
  let boxes: BoxDto[] = [];
  let rules: ArchiveRules | null = null;
  let batches: MoveBatch[] = [];
  let logFilter: "all" | "undoable" | "undone" = "all";
  let tab: Tab = "boxes";
  let preview: ArchivePreview | null = null;
  let selected: Set<string> = new Set();
  let extraDirs: string[] = [];
  let pendingAuto = 0;
  let kbId = "";

  root.innerHTML = `
    <div class="auto-pending hidden" id="auto-pending-bar">
      <span id="auto-pending-text"></span>
      <button class="btn btn-sm btn-primary" id="auto-pending-go">执行</button>
      <button class="btn btn-sm" id="auto-pending-skip">忽略</button>
    </div>
    <div class="app-shell">
      <aside class="sidebar">
        <div class="brand"><span class="brand-mark">${iconSvg("box", 18)}</span><span>桌面整理</span></div>
        <nav class="nav">
          <button class="nav-item" data-tab="boxes">${iconSvg("box", 15)}<span>分区盒子</span></button>
          <button class="nav-item" data-tab="archive">${iconSvg("archive", 15)}<span>归档</span></button>
          <button class="nav-item" data-tab="logs">${iconSvg("logs", 15)}<span>移动日志</span></button>
        </nav>
        <div class="side-foot">
          <button class="btn btn-block" data-act="new-box">${iconSvg("plus", 14)} 新建盒子</button>
          <button class="btn btn-block" data-act="settings">${iconSvg("gear", 14)} 设置</button>
          <div class="version-line">${APP_NAME} v${APP_VERSION}</div>
        </div>
      </aside>
      <main class="main"><div class="content" id="content"></div></main>
    </div>`;

  const content = $("#content", root);

  function setTab(t: Tab): void {
    tab = t;
    document.querySelectorAll(".nav-item").forEach((el) => el.classList.toggle("active", (el as HTMLElement).dataset.tab === t));
    render();
  }

  function render(): void {
    if (tab === "boxes") renderBoxes();
    if (tab === "archive") renderArchive();
    if (tab === "logs") renderLogs();
  }

  async function refreshBoxes(): Promise<void> {
    boxes = await api.listBoxes();
    if (tab === "boxes") render();
  }

  async function refreshBatches(): Promise<void> {
    batches = await api.listBatches();
    if (tab === "logs") render();
  }

  // ---------- 分区盒子 ----------

  function renderBoxes(): void {
    if (kbId && !boxes.some((b) => b.id === kbId)) kbId = "";
    const cards = boxes.length
      ? boxes
          .map((b) => {
            const c = BOX_COLORS.find((x) => x.key === b.color) || BOX_COLORS[0];
            const chips = b.files
              .slice(0, 3)
              .map((f) => `<span class="file-chip">${escapeHtml(f.name)}</span>`)
              .join("");
            return `<article class="box-item ${kbId === b.id ? "kb-sel" : ""}" data-id="${escapeHtml(b.id)}">
              <span class="box-swatch" style="background:${c.light.paper};color:${c.light.ink};border-color:${c.light.accent}">${iconSvg("box", 18)}</span>
              <div class="box-main" data-act="show">
                <div class="box-head">
                  <strong title="${escapeHtml(b.name)}">${escapeHtml(b.name)}</strong>
                  ${b.visible ? "" : `<span class="pill muted">已隐藏</span>`}
                  ${b.pinned ? `<span class="pill">置顶</span>` : ""}
                  ${b.locked ? `<span class="pill">已锁定</span>` : ""}
                  ${b.exists ? "" : `<span class="pill muted">文件夹不存在</span>`}
                </div>
                <div class="box-path" title="${escapeHtml(b.folder)}">${escapeHtml(b.folder)}</div>
                <div class="box-meta"><span>${b.count} 项</span>${chips}${b.count > 3 ? "<span>…</span>" : ""}</div>
              </div>
              <div class="box-actions">
                <button class="btn btn-sm" data-act="open-folder">打开文件夹</button>
                <button class="btn btn-sm" data-act="edit">编辑</button>
                <button class="icon-btn" data-act="toggle-visible" title="${b.visible ? "隐藏" : "显示"}" aria-label="${escapeHtml(b.name)}：${b.visible ? "隐藏盒子" : "显示盒子"}">${iconSvg(b.visible ? "eye" : "eyeOff", 14)}</button>
                <button class="icon-btn danger" data-act="delete-box" title="删除盒子" aria-label="删除盒子 ${escapeHtml(b.name)}">${iconSvg("trash", 14)}</button>
              </div>
            </article>`;
          })
          .join("")
      : `<div class="empty"><div class="empty-title">还没有分区盒子</div><div class="empty-sub">点「新建盒子」创建一个桌面分区</div></div>`;
    content.innerHTML = `
      <header class="topbar">
        <div><h1>分区盒子</h1><p class="sub">共 ${boxes.length} 个</p></div>
        <div class="toolbar">
          <button class="btn btn-primary" data-act="new-box">${iconSvg("plus", 14)} 新建盒子</button>
          <button class="btn" data-act="ai-enhance">${iconSvg("ai", 14)} 智能增强</button>
          <button class="btn" data-act="show-all">显示全部</button>
          <button class="btn" data-act="hide-all">隐藏全部</button>
          <button class="btn" data-act="check-shortcuts">检查失效快捷方式</button>
        </div>
      </header>
      <div class="box-grid">${cards}</div>`;
  }

  function openBoxDialog(existing?: BoxDto): void {
    const wrap = document.createElement("div");
    wrap.className = "modal-mask";
    const name = existing?.name || "";
    const folder = existing?.folder || "";
    const color = existing?.color || settings?.default_color || "yellow";
    const opacity = existing?.opacity ?? settings?.default_opacity ?? 0.92;
    const pinned = existing?.pinned ?? settings?.default_pinned ?? true;
    wrap.innerHTML = `
      <div class="modal-box modal-form" role="dialog" aria-modal="true">
        <h3>${existing ? "编辑盒子" : "新建盒子"}</h3>
        <label>名称<span class="name-row"><input type="text" class="in-name" maxlength="${BOX_NAME_MAX}" value="${escapeHtml(name)}" placeholder="例如：工作、素材、待处理" /><span class="name-count">${Array.from(name).length}/${BOX_NAME_MAX}</span></span></label>
        <label>文件夹
          <div class="row-input"><input type="text" class="in-folder" value="${escapeHtml(folder)}" placeholder="留空 = 桌面\\名称" /><button type="button" class="btn btn-sm" data-v="pick">选择…</button></div>
        </label>
        <div class="field-row"><span>颜色</span><div class="swatches">${BOX_COLORS.map(
          (c) => `<button type="button" class="swatch ${c.key === color ? "on" : ""}" data-box-color="${c.key}" title="${c.name}" style="background:${c.light.paper}"></button>`,
        ).join("")}</div></div>
        <div class="field-row"><span>透明度</span><input type="range" class="in-opacity" min="0.35" max="1" step="0.01" value="${opacity}" /><b class="op-val">${Math.round(opacity * 100)}%</b></div>
        <label class="check"><input type="checkbox" class="in-pinned" ${pinned ? "checked" : ""} /> 置顶显示</label>
        <div class="modal-actions">
          <button class="btn" data-v="cancel">取消</button>
          <button class="btn btn-primary" data-v="save">${existing ? "保存" : "创建"}</button>
        </div>
      </div>`;
    let picked = color;
    let closed = false;
    const close = openModal(wrap, () => {
      closed = true;
    });
    wrap.addEventListener("input", (e) => {
      const t = e.target as HTMLElement;
      if (t.classList.contains("in-opacity")) {
        const label = wrap.querySelector(".op-val");
        if (label) label.textContent = `${Math.round(Number((t as HTMLInputElement).value) * 100)}%`;
      }
      if (t.classList.contains("in-name")) {
        const count = wrap.querySelector(".name-count");
        if (count) count.textContent = `${Array.from((t as HTMLInputElement).value).length}/${BOX_NAME_MAX}`;
      }
    });
    wrap.addEventListener("click", (e) => {
      const t = e.target as HTMLElement;
      if (t.dataset.v === "cancel") return close();
      const sw = t.closest("[data-box-color]") as HTMLElement | null;
      if (sw) {
        picked = sw.dataset.boxColor || "yellow";
        wrap.querySelectorAll(".swatch").forEach((x) => x.classList.toggle("on", x === sw));
        return;
      }
      if (t.dataset.v === "pick") {
        void api.pickFolder("选择盒子对应的文件夹").then((p) => {
          if (p) (wrap.querySelector(".in-folder") as HTMLInputElement).value = p;
          else if (!isTauri) toast("浏览器预览里请直接填写文件夹路径");
        });
        return;
      }
      if (t.dataset.v === "save") {
        const nameInput = wrap.querySelector(".in-name") as HTMLInputElement;
        const nameVal = nameInput.value.trim();
        const nameErr = validateBoxName(nameVal);
        if (nameErr) {
          toast(nameErr);
          nameInput.focus();
          nameInput.select();
          return;
        }
        const folderVal = (wrap.querySelector(".in-folder") as HTMLInputElement).value.trim();
        const op = Number((wrap.querySelector(".in-opacity") as HTMLInputElement).value);
        const pin = (wrap.querySelector(".in-pinned") as HTMLInputElement).checked;
        void api
          .saveBox({ id: existing?.id ?? null, name: nameVal, color: picked, folder: folderVal, opacity: op, pinned: pin })
          .then(async () => {
            if (closed) return;
            close();
            await refreshBoxes();
            toast(existing ? "已保存" : "盒子已创建");
          })
          .catch((err) => {
            if (!closed) toast(String(err));
          });
      }
    });
  }

  // ---------- 智能增强 ----------

  function aiModeLabel(mode: string | undefined): string {
    if (mode === "fast") return "快速（一轮完成）";
    if (mode === "precise") return "精准（多轮复核直到通过）";
    return "标准（生成后复核一轮）";
  }

  function aiModeShort(mode: string | undefined): string {
    if (mode === "fast") return "快速";
    if (mode === "precise") return "精准";
    return "标准";
  }

  function aiChoiceLabel(choice: string | undefined): string {
    if (choice === "folder") return "新建文件夹并把文件移进去";
    if (choice === "rename") return "重命名文件";
    if (choice === "tidy") return "按文件类型分类移动到对应子文件夹";
    return "整理";
  }

  function clipText(text: string, max: number): string {
    const t = String(text || "").replace(/\s+/g, " ").trim();
    return t.length > max ? `${t.slice(0, max)}…` : t;
  }

  function openAiEnhanceDialog(): void {
    const ai = settings?.ai || { enabled: true, mode: "standard", base_url: "", model: "", api_key: "" };
    const enabled = ai.enabled !== false;
    const boxOptions = boxes
      .map((b, i) => `<option value="${escapeHtml(b.id)}" ${i === 0 ? "selected" : ""}>${escapeHtml(b.name)}（${escapeHtml(b.folder)}）</option>`)
      .join("");
    const wrap = document.createElement("div");
    wrap.className = "modal-mask";
    wrap.innerHTML = `
      <div class="modal-box modal-form ai-modal" role="dialog" aria-modal="true">
        <h3>智能增强</h3>
        <p class="ai-tip">确认后执行，只整理选中的盒子，不删除，可撤回。</p>
        <label>选择盒子<select class="ai-box" ${enabled && boxes.length ? "" : "disabled"}>${boxOptions || `<option value="">（还没有分区盒子）</option>`}</select></label>
        <label>整理指令<input type="text" class="ai-input" maxlength="500" placeholder="例如：把文件整理到 文档 文件夹" ${enabled ? "" : "disabled"} /></label>
        <div class="ai-examples">示例：
          <button type="button" class="ai-example" data-example="新建文件夹 工作">新建文件夹 工作</button>
          <button type="button" class="ai-example" data-example="把文件整理到 文档 文件夹">把文件整理到 文档 文件夹</button>
          <button type="button" class="ai-example" data-example="把第一个文件重命名为 新名字">把第一个文件重命名为 新名字</button>
        </div>
        <p class="ai-mode">当前模式：${escapeHtml(aiModeLabel(ai.mode))}</p>
        <div class="ai-err ${enabled ? "hidden" : ""}">${enabled ? "" : "智能增强未开启，请先到设置里开启"}</div>
        <div class="ai-result hidden">
          <div class="ai-choice"></div>
          <div class="ai-section"><b>计划</b><pre class="ai-plan"></pre></div>
          <div class="ai-section"><b>复核</b><div class="ai-review"></div></div>
        </div>
        <div class="ai-history">
          <div class="ai-history-head"><b>操作记录</b><span class="muted-line">最近 10 条，可撤回</span></div>
          <div class="ai-history-list"><div class="muted-line">加载中…</div></div>
        </div>
        <div class="modal-actions">
          <button class="btn" data-v="cancel">取消</button>
          <button class="btn btn-primary ai-generate" data-v="plan" ${enabled && boxes.length ? "" : "disabled"}>生成计划</button>
          <button class="btn btn-primary ai-confirm" data-v="confirm" disabled>确认执行</button>
        </div>
      </div>`;
    const boxSel = wrap.querySelector(".ai-box") as HTMLSelectElement;
    const input = wrap.querySelector(".ai-input") as HTMLInputElement;
    const errEl = wrap.querySelector(".ai-err") as HTMLElement;
    const resultEl = wrap.querySelector(".ai-result") as HTMLElement;
    const choiceEl = wrap.querySelector(".ai-choice") as HTMLElement;
    const planEl = wrap.querySelector(".ai-plan") as HTMLElement;
    const reviewEl = wrap.querySelector(".ai-review") as HTMLElement;
    const historyListEl = wrap.querySelector(".ai-history-list") as HTMLElement;
    const genBtn = wrap.querySelector(".ai-generate") as HTMLButtonElement;
    const confirmBtn = wrap.querySelector(".ai-confirm") as HTMLButtonElement;
    let current: AiPlan | null = null;
    let snapshot = "";
    let history: AiHistoryEntry[] = [];
    let closed = false;
    const close = openModal(wrap, () => {
      closed = true;
    });
    const showErr = (msg: string) => {
      errEl.textContent = msg;
      errEl.classList.remove("hidden");
    };
    const clearErr = () => {
      errEl.textContent = "";
      errEl.classList.add("hidden");
    };
    const clearPlan = () => {
      current = null;
      snapshot = "";
      resultEl.classList.add("hidden");
      choiceEl.textContent = "";
      planEl.textContent = "";
      reviewEl.textContent = "";
      reviewEl.classList.remove("pass", "warn");
      confirmBtn.disabled = true;
      confirmBtn.textContent = "确认执行";
    };
    function renderHistory(): void {
      const list = history.slice(0, 10);
      historyListEl.innerHTML = list.length
        ? list
            .map((e) => {
              const msg = (e.messages || []).join("；") || "没有消息";
              const note = e.undone && e.undo_note ? `（${e.undo_note}）` : "";
              const statusText = e.undone ? "已撤回" : e.undoable ? "可撤回" : "不可撤回";
              const noUndoNote = !e.undone && !e.undoable ? "（这条记录没有可撤回的文件变化）" : "";
              return `<div class="ai-history-item" data-history-id="${escapeHtml(e.id)}">
                <div class="ai-history-main">
                  <div class="ai-history-meta">
                    <span class="ai-history-time">${escapeHtml(e.at || "")}</span>
                    <span class="pill muted">${escapeHtml(aiModeShort(e.mode))}</span>
                    <span class="pill ${e.undone ? "muted" : ""}">${statusText}</span>
                  </div>
                  <div class="ai-history-ins">${escapeHtml(clipText(e.instruction || "（无指令）", 40))}</div>
                  <div class="ai-history-msg">${escapeHtml(clipText(msg + note, 72))}${noUndoNote ? `<span class="ai-history-note">${noUndoNote}</span>` : ""}</div>
                </div>
                ${!e.undone && e.undoable ? `<button type="button" class="btn btn-sm" data-history-undo="${escapeHtml(e.id)}">撤回</button>` : ""}
              </div>`;
            })
            .join("")
        : `<div class="muted-line">还没有操作记录。</div>`;
    }
    async function refreshHistory(): Promise<void> {
      try {
        history = await api.aiHistoryList();
      } catch {
        history = [];
      }
      renderHistory();
    }
    function highlightHistory(id?: string): void {
      const items = Array.from(historyListEl.querySelectorAll<HTMLElement>(".ai-history-item"));
      const target = (id ? items.find((el) => el.dataset.historyId === id) : undefined) || items[0];
      if (!target) return;
      target.classList.add("highlight");
      target.scrollIntoView({ block: "nearest" });
    }
    const submitPlan = () => {
      if (!enabled) {
        showErr("智能增强未开启，请先到设置里开启");
        return;
      }
      const boxId = boxSel?.value || "";
      if (!boxId) {
        showErr("还没有分区盒子，请先新建盒子");
        return;
      }
      const instruction = input.value.trim();
      if (!instruction) {
        showErr("先输入整理指令");
        return;
      }
      clearErr();
      clearPlan();
      genBtn.disabled = true;
      genBtn.textContent = "生成中…";
      void api
        .aiPlanTidy(boxId, instruction)
        .then((plan) => {
          if (closed) return;
          current = plan;
          snapshot = instruction;
          resultEl.classList.remove("hidden");
          choiceEl.textContent = `策略：${aiChoiceLabel(plan.choice)} · ${plan.rounds} 轮`;
          planEl.textContent = plan.plan || "（没有可执行的操作）";
          reviewEl.classList.toggle("pass", plan.authorized);
          reviewEl.classList.toggle("warn", !plan.authorized);
          reviewEl.textContent = `${plan.authorized ? "检查通过" : "需确认"} · ${plan.review}`;
          confirmBtn.disabled = !plan.plan.trim();
          genBtn.disabled = false;
          genBtn.textContent = "生成计划";
        })
        .catch((err) => {
          if (closed) return;
          genBtn.disabled = false;
          genBtn.textContent = "生成计划";
          showErr(String(err));
        });
    };
    const submitApply = () => {
      if (!current || !current.plan.trim()) return;
      const boxId = boxSel?.value || "";
      if (!boxId) return;
      const instruction = input.value.trim();
      if (instruction !== snapshot) {
        showErr("指令已修改，请重新生成计划");
        clearPlan();
        return;
      }
      clearErr();
      confirmBtn.disabled = true;
      confirmBtn.textContent = "执行中…";
      void api
        .aiApplyTidy(boxId, instruction, current)
        .then(async (res) => {
          if (closed) return;
          await refreshBoxes();
          if (closed) return;
          await refreshBatches();
          if (closed) return;
          await refreshHistory();
          if (closed) return;
          highlightHistory(res.history_id);
          clearPlan();
          toast(res.messages.length ? res.messages.join("；") : "已执行");
        })
        .catch((err) => {
          if (closed) return;
          confirmBtn.disabled = false;
          confirmBtn.textContent = "确认执行";
          showErr(String(err));
        });
    };
    wrap.addEventListener("click", (e) => {
      const t = e.target as HTMLElement;
      if (t === wrap) {
        close();
        return;
      }
      const undoBtn = t.closest("[data-history-undo]") as HTMLButtonElement | null;
      if (undoBtn) {
        const hid = undoBtn.dataset.historyUndo || "";
        if (!hid) return;
        undoBtn.disabled = true;
        void api
          .aiHistoryUndo(hid)
          .then(async (msg) => {
            if (closed) return;
            await refreshBoxes();
            if (closed) return;
            await refreshBatches();
            if (closed) return;
            await refreshHistory();
            if (closed) return;
            highlightHistory(hid);
            toast(msg || "已撤回");
          })
          .catch((err) => {
            if (closed) return;
            undoBtn.disabled = false;
            toast(String(err));
          });
        return;
      }
      const ex = t.closest("[data-example]") as HTMLElement | null;
      if (ex) {
        input.value = ex.dataset.example || "";
        input.focus();
        return;
      }
      const v = t.closest("[data-v]")?.getAttribute("data-v");
      if (v === "cancel") close();
      if (v === "plan") submitPlan();
      if (v === "confirm") submitApply();
    });
    boxSel?.addEventListener("change", () => {
      clearPlan();
      clearErr();
    });
    input?.addEventListener("input", () => {
      if (!current) return;
      clearPlan();
      clearErr();
    });
    input?.addEventListener("keydown", (e) => {
      if ((e as KeyboardEvent).key === "Enter") {
        e.preventDefault();
        submitPlan();
      }
    });
    void refreshHistory();
  }

  // ---------- 归档 ----------

  function policyLabel(p: string | undefined): string {
    if (p === "overwrite") return "覆盖目标";
    if (p === "skip") return "跳过";
    return "保留两者（自动加编号）";
  }

  function extraDirsHtml(): string {
    if (!extraDirs.length) return `<div class="muted-line">没有额外目录</div>`;
    return extraDirs
      .map(
        (d, i) => `<div class="dir-row" data-extra-dir="${i}"><code>${escapeHtml(d)}</code><button type="button" class="btn btn-sm" data-act="remove-extra-dir" data-index="${i}">移除</button></div>`,
      )
      .join("");
  }

  function renderExtraDirs(): void {
    const list = document.getElementById("extra-dir-list");
    if (list) list.innerHTML = extraDirsHtml();
  }

  function rulesFormHtml(r: ArchiveRules): string {
    const bodies = r.categories
      .map(
        (c) => `<tbody data-cat="${escapeHtml(c.key)}">
          <tr class="rule-main">
            <td><input type="checkbox" data-cat-enabled ${c.enabled ? "checked" : ""} /></td>
            <td><input type="text" data-cat-name value="${escapeHtml(c.name)}" /></td>
            <td><input type="text" data-cat-folder value="${escapeHtml(c.folder)}" /></td>
            <td><input type="text" data-cat-exts value="${escapeHtml(c.exts.join(", "))}" title="${escapeHtml(c.exts.join(", "))}" ${c.key === "other" ? 'placeholder="兜底：没匹配到的文件都归到这里"' : ""} /></td>
          </tr>
          <tr class="rule-cond">
            <td></td>
            <td colspan="3">
              <div class="cond-line">
                <label>关键词<input type="text" data-cat-keywords value="${escapeHtml((c.keywords || []).join(", "))}" placeholder="选填，逗号分隔" /></label>
                <label>正则<input type="text" data-cat-regex value="${escapeHtml(c.regex || "")}" placeholder="选填" /></label>
                <label>大小<input type="number" data-cat-min min="0" step="0.1" value="${c.min_size_mb ?? ""}" placeholder="最小" />–<input type="number" data-cat-max min="0" step="0.1" value="${c.max_size_mb ?? ""}" placeholder="最大" /> MB</label>
                <label>修改超过<input type="number" data-cat-older min="0" step="1" value="${c.older_than_days ?? ""}" placeholder="不限" /> 天</label>
              </div>
            </td>
          </tr>
        </tbody>`,
      )
      .join("");
    const policy = settings?.conflict_policy || "rename";
    const policyHint =
      policy === "overwrite"
        ? "覆盖会替换目标位置的同名文件，撤销也不能恢复被覆盖的文件。"
        : policy === "skip"
          ? "目标位置已有同名文件时，这个文件不动。"
          : "目标重名时自动加 (1)(2)，两个文件都保留。";
    return `
      <header class="topbar"><div><h1>归档</h1><p class="sub">先预览，确认后移动；只移动，不删除</p></div></header>
      <div class="panel">
        <h3>规则</h3>
        <p class="panel-sub">只处理桌面（可选公共桌面），不移动文件夹，跳过 desktop.ini 等系统文件。</p>
        <p class="rule-readback" id="rule-readback">${escapeHtml(describeRules(r))}</p>
        <label class="switch-row"><div><b>按扩展名归类</b><span>按下面的分类移动到对应文件夹</span></div><input type="checkbox" id="rule-by-ext" ${r.by_ext ? "checked" : ""} /></label>
        <label class="switch-row"><div><b>按修改时间归档</b><span>超过指定天数没修改的文件，优先移到归档文件夹</span></div><input type="checkbox" id="rule-by-time" ${r.by_time ? "checked" : ""} /></label>
        <div class="form-grid">
          <label>超过多少天没修改<input type="number" id="rule-older-days" min="0" max="3650" value="${r.older_days}" /></label>
          <label>归档文件夹名<input type="text" id="rule-older-folder" value="${escapeHtml(r.older_folder)}" /></label>
          <label>归档到哪里<input type="text" id="rule-target-root" value="${escapeHtml(r.target_root)}" placeholder="留空 = 桌面\\整理" /></label>
        </div>
        <label class="check"><input type="checkbox" id="rule-public" ${r.include_public ? "checked" : ""} /> 同时处理公共桌面（%PUBLIC%\\Desktop）</label>
        <div class="rule-table-wrap"><table class="rule-table" id="rule-table">
          <thead><tr><th>启用</th><th>分类</th><th>目标文件夹</th><th>扩展名（逗号分隔）</th></tr></thead>
          ${bodies}
        </table></div>
        <div class="extra-dirs">
          <div class="extra-head"><b>额外来源目录</b><span class="muted-line">默认只处理桌面和公共桌面</span></div>
          <div id="extra-dir-list">${extraDirsHtml()}</div>
          <div class="row-input"><input type="text" id="extra-dir-input" placeholder="例如 C:\\Users\\你\\Downloads" /><button type="button" class="btn btn-sm" data-act="pick-extra-dir">选择…</button><button type="button" class="btn btn-sm" data-act="add-extra-dir">添加</button></div>
        </div>
        <div class="row-actions"><button class="btn" id="save-rules">保存规则</button><span class="muted-line">改完规则先保存</span></div>
      </div>
      <div class="panel">
        <div class="panel-head"><h3>预览</h3><button class="btn" id="preview-btn">${iconSvg("search", 14)} 预览将移动的文件</button></div>
        <p class="panel-sub">预览只读，不动文件。重名处理：${policyLabel(policy)}（设置 → 通用可改）${policy === "overwrite" ? `。${policyHint}` : ""}</p>
        <div id="preview-area">${previewHtml()}</div>
      </div>`;
  }

  function describeRules(r: ArchiveRules): string {
    const sources = ["桌面"];
    if (r.include_public) sources.push("公共桌面");
    if (r.extra_dirs && r.extra_dirs.length) sources.push(...r.extra_dirs.map((d) => d.split(/[\\/]/).filter(Boolean).pop() || d));
    const ways: string[] = [];
    if (r.by_ext) {
      const cats = (r.categories || []).filter((c) => c.enabled && (c.exts.length || c.keywords.length || c.regex || c.min_size_mb != null || c.max_size_mb != null || c.older_than_days != null));
      ways.push(cats.length ? `按类型分成 ${cats.length} 类（${cats.map((c) => c.name || c.key).join("、")}）` : "按类型分类（还没启用分类）");
    }
    if (r.by_time) ways.push(`修改超过 ${r.older_days} 天的先移到「${r.older_folder || "归档"}」`);
    const root = (r.target_root || "").trim() || "桌面\\整理";
    if (!ways.length) return "还没有启用任何规则。";
    return `${sources.join("、")}里的文件，${ways.join("；")}，都移到 ${root}；只移动，不删除。`;
  }

  function matchReason(it: ArchiveItem, r: ArchiveRules): string {
    const parts: string[] = [];
    const cat = (r.categories || []).find((c) => c.enabled && (c.name || c.key) === it.category);
    if (cat) {
      if (cat.exts.length) parts.push(`扩展名 ${cat.exts.join("/")}`);
      if (cat.keywords.length) parts.push(`名称含 ${cat.keywords.join(" 或 ")}`);
      if (cat.regex) parts.push(`匹配 /${cat.regex}/`);
      if (cat.min_size_mb != null || cat.max_size_mb != null) parts.push(`大小 ${cat.min_size_mb ?? 0}–${cat.max_size_mb ?? "∞"} MB`);
      if (cat.older_than_days != null) parts.push(`修改超过 ${cat.older_than_days} 天`);
    } else if (r.by_time && (it.category === (r.older_folder || "归档") || it.category === "归档")) {
      parts.push(`修改超过 ${r.older_days} 天`);
    } else if (r.by_ext && it.category) {
      parts.push("兜底分类");
    }
    return parts.join(" · ") || "按规则分类";
  }

  interface DupGroup {
    items: ArchiveItem[];
    key: string;
  }

  // 按内容哈希分组；没有哈希时退回到大小相同
  function dupGroupsOf(p: ArchivePreview): { hashKnown: boolean; groups: DupGroup[] } {
    const hashKnown = p.items.some((it) => !!it.hash);
    const map = new Map<string, ArchiveItem[]>();
    for (const it of p.items) {
      if (!(it.size > 0)) continue;
      if (hashKnown && !it.hash) continue;
      const key = hashKnown ? `h:${it.hash}` : `s:${it.size}`;
      const arr = map.get(key) || [];
      arr.push(it);
      map.set(key, arr);
    }
    const groups: DupGroup[] = Array.from(map.entries())
      .filter(([, arr]) => arr.length > 1)
      .map(([key, items]) => ({ key, items }));
    return { hashKnown, groups };
  }

  // 名字里带「副本」「(1)」的排后面，移动时优先保留原件
  function isCopyName(name: string): boolean {
    return /(?:副本|\s*\(\d+\))(?:\.[^.]+)?$/.test(name);
  }

  // 每组保留一个原件，其余（且只在桌面上）才允许移到 _重复项
  function dupExtrasOf(p: ArchivePreview): ArchiveItem[] {
    const { groups } = dupGroupsOf(p);
    const desk = (p.desktop_dir || "").toLowerCase().replace(/[\\/]+$/, "");
    const out: ArchiveItem[] = [];
    for (const g of groups) {
      const ordered = [...g.items].sort((a, b) => Number(isCopyName(a.name)) - Number(isCopyName(b.name)));
      for (const it of ordered.slice(1)) {
        const clean = it.src.replace(/[\\/]+$/, "");
        const srcDir = clean.slice(0, clean.lastIndexOf("\\")).toLowerCase();
        if (desk && srcDir === desk) out.push(it);
      }
    }
    return out;
  }

  function previewHtml(): string {
    if (!preview) return `<div class="muted-line">点「预览」查看将要移动的文件</div>`;
    const p = preview;
    const total = p.items.length;
    const selectable = p.items.filter((it) => !it.conflict_skip);
    const selectedCount = selectable.filter((it) => selected.has(it.src)).length;
    const skipCount = total - selectable.length;
    const sizeCount = new Map<number, number>();
    for (const it of p.items) {
      if (it.size > 0) sizeCount.set(it.size, (sizeCount.get(it.size) || 0) + 1);
    }
    const hashKnown = p.items.some((it) => !!it.hash);
    const hashCount = new Map<string, number>();
    for (const it of p.items) {
      if (it.size > 0 && it.hash) hashCount.set(it.hash, (hashCount.get(it.hash) || 0) + 1);
    }
    const { groups: dupGroupsList } = dupGroupsOf(p);
    const dupItems = dupGroupsList.flatMap((g) => g.items);
    const dupGroups = dupGroupsList.length;
    const dupExtras = dupExtrasOf(p);
    const rows = p.items
      .map((it) => {
        const rel = it.dst.startsWith(p.target_root) ? it.dst.slice(p.target_root.length).replace(/^[\\/]+/, "") : it.dst;
        const mark = it.overwrite
          ? ` <span class="pill danger">目标已存在，将覆盖</span>`
          : it.conflict_skip
            ? ` <span class="pill muted">目标已存在，将跳过</span>`
            : it.renamed
              ? ` <span class="pill muted">重名已编号</span>`
              : "";
        const checkbox = it.conflict_skip
          ? `<input type="checkbox" class="pv-check" disabled title="目标位置已有同名文件，按当前策略跳过" />`
          : `<input type="checkbox" class="pv-check" ${selected.has(it.src) ? "checked" : ""} />`;
        return `<tr data-src="${escapeHtml(it.src)}">
          <td>${checkbox}</td>
          <td><span class="pv-name">${escapeHtml(it.name)}</span>${it.from_public ? ` <span class="pill muted">公共桌面</span>` : ""}${it.source_dir ? `<span class="pv-src" title="${escapeHtml(it.source_dir)}">${escapeHtml(it.source_dir)}</span>` : ""}</td>
          <td>${escapeHtml(it.category)}</td>
          <td class="pv-reason" title="${escapeHtml(matchReason(it, rules!))}">${escapeHtml(matchReason(it, rules!))}${
            it.size > 0 && it.hash && (hashCount.get(it.hash) || 0) > 1
              ? ` <span class="pv-dup" title="有 ${hashCount.get(it.hash)} 个文件内容相同，仅提示不处理">内容相同 ×${hashCount.get(it.hash)}</span>`
              : !hashKnown && it.size > 0 && (sizeCount.get(it.size) || 0) > 1
                ? ` <span class="pv-dup" title="有 ${sizeCount.get(it.size)} 个文件大小相同，尚未计算内容哈希">同大小 ×${sizeCount.get(it.size)}</span>`
                : ""
          }</td>
          <td class="pv-dst" title="${escapeHtml(it.dst)}">${escapeHtml(rel)}${mark}</td>
          <td class="pv-time">${formatRelative(it.modified)}</td>
        </tr>`;
      })
      .join("");
    const skipped = p.skipped.length
      ? `<details class="skipped-box"><summary>跳过 ${p.skipped.length} 项</summary><ul>${p.skipped
          .slice(0, 60)
          .map((s) => `<li><b>${escapeHtml(s.name)}</b> · ${escapeHtml(s.reason)}</li>`)
          .join("")}${p.skipped.length > 60 ? `<li>还有 ${p.skipped.length - 60} 项…</li>` : ""}</ul></details>`
      : "";
    const allSelected = selectable.length > 0 && selectedCount === selectable.length;
    const table = total
      ? `<div class="pv-table-wrap"><table class="pv-table">
          <thead><tr><th><input type="checkbox" id="pv-all" ${allSelected ? "checked" : ""} /></th><th>文件 / 来源</th><th>分类</th><th>原因</th><th>移动到</th><th>修改时间</th></tr></thead>
          <tbody>${rows}</tbody>
        </table></div>`
      : `<div class="muted-line">没有符合规则的文件</div>`;
    const overwriteCount = p.items.filter((it) => it.overwrite).length;
    return `
      <div class="pv-summary">
        <div><span>桌面</span><code>${escapeHtml(p.desktop_dir || "（未找到桌面）")}</code></div>
        <div><span>归档到</span><code>${escapeHtml(p.target_root || "—")}</code></div>
        <div><span>重名处理</span><b>${policyLabel(p.conflict_policy)}</b>${overwriteCount ? ` <span class="pill danger">${overwriteCount} 个会覆盖同名文件</span>` : ""}</div>
        <div><span>结果</span><b>将移动 ${total} 个文件（${formatBytes(p.items.reduce((n, it) => n + (it.size || 0), 0))}）</b>，跳过 ${p.skipped.length} 项</div>
        ${dupItems.length ? `<div><span>可能重复</span><b>${dupItems.length} 个文件分属 ${dupGroups} 组（${hashKnown ? "内容相同" : "大小相同"}）</b>${
          dupExtras.length
            ? ` <button class="btn btn-sm" id="dup-move-btn" title="每组保留第一个，其余移到桌面上的 _重复项 文件夹，不删除">其余移到 _重复项（${dupExtras.length} 个）</button>`
            : ""
        }</div>` : ""}
      </div>
      ${table}
      ${skipped}
      <div class="row-actions">
        <button class="btn btn-primary" id="execute-btn" ${selectedCount === 0 ? "disabled" : ""}>执行归档（${selectedCount} 个）</button>
        <span class="muted-line pv-count">已选 ${selectedCount} / ${selectable.length}${skipCount ? `（另有 ${skipCount} 个将跳过）` : ""}</span>
        <span class="muted-line">移动后可在「移动日志」里整批撤销。</span>
      </div>`;
  }

  function syncPvAll(): void {
    const cb = document.getElementById("pv-all") as HTMLInputElement | null;
    if (!cb || !preview) return;
    const selectable = preview.items.filter((it) => !it.conflict_skip);
    const n = selectable.filter((it) => selected.has(it.src)).length;
    cb.checked = selectable.length > 0 && n === selectable.length;
    cb.indeterminate = n > 0 && n < selectable.length;
  }

  function renderArchive(): void {
    if (!rules) return;
    extraDirs = [...(rules.extra_dirs || [])];
    content.innerHTML = rulesFormHtml(rules);
    syncPvAll();
  }

  function renderPreviewArea(): void {
    const area = document.getElementById("preview-area");
    if (area) area.innerHTML = previewHtml();
    syncPvAll();
  }

  class RuleInputError extends Error {}

  function rejectRuleInput(el: HTMLElement | null, message: string): never {
    toast(message);
    if (el) {
      el.focus();
      (el as HTMLInputElement).select?.();
    }
    throw new RuleInputError(message);
  }

  function collectRules(): ArchiveRules | null {
    if (!rules) return null;
    const val = (id: string) => (document.getElementById(id) as HTMLInputElement | null)?.value ?? "";
    const chk = (id: string) => Boolean((document.getElementById(id) as HTMLInputElement | null)?.checked);
    const bodies = Array.from(document.querySelectorAll<HTMLElement>("#rule-table tbody[data-cat]"));
    const numOrNull = (el: HTMLInputElement | null, label: string): number | null => {
      if (!el) return null;
      const t = el.value.trim();
      if (!t) return null;
      const n = Number(t);
      if (!Number.isFinite(n) || n < 0) rejectRuleInput(el, `${label}请填非负数字`);
      return n;
    };
    const olderEl = document.getElementById("rule-older-days") as HTMLInputElement | null;
    let olderDays = rules.older_days;
    const olderRaw = olderEl?.value.trim() ?? "";
    if (olderRaw !== "") {
      const n = Number(olderRaw);
      if (!Number.isFinite(n) || n < 0) rejectRuleInput(olderEl, "超过多少天没修改请填非负数字");
      olderDays = n;
    }
    const categories = bodies.map((tb) => {
      const q = (sel: string) => tb.querySelector(sel) as HTMLInputElement | null;
      const catLabel = (q("[data-cat-name]")?.value ?? "").trim() || tb.dataset.cat || "分类";
      const minEl = q("[data-cat-min]");
      const maxEl = q("[data-cat-max]");
      const min = numOrNull(minEl, `分类「${catLabel}」最小大小`);
      const max = numOrNull(maxEl, `分类「${catLabel}」最大大小`);
      if (min != null && max != null && min > max) {
        rejectRuleInput(maxEl, `分类「${catLabel}」最小大小不能大于最大大小`);
      }
      return {
        key: tb.dataset.cat || "",
        name: (q("[data-cat-name]")?.value ?? "").trim(),
        folder: (q("[data-cat-folder]")?.value ?? "").trim(),
        exts: (q("[data-cat-exts]")?.value ?? "")
          .split(/[,，\s]+/)
          .map((s) => s.trim().replace(/^\./, "").toLowerCase())
          .filter(Boolean),
        enabled: Boolean(q("[data-cat-enabled]")?.checked),
        keywords: (q("[data-cat-keywords]")?.value ?? "")
          .split(/[,，]/)
          .map((s) => s.trim())
          .filter(Boolean),
        regex: (q("[data-cat-regex]")?.value ?? "").trim(),
        min_size_mb: min,
        max_size_mb: max,
        older_than_days: numOrNull(q("[data-cat-older]"), `分类「${catLabel}」修改超过天数`),
      };
    });
    return {
      version: 1,
      by_ext: chk("rule-by-ext"),
      by_time: chk("rule-by-time"),
      older_days: olderDays,
      older_folder: val("rule-older-folder"),
      target_root: val("rule-target-root"),
      include_public: chk("rule-public"),
      extra_dirs: [...extraDirs],
      categories,
    };
  }

  async function saveRulesFromForm(showToast = false): Promise<ArchiveRules | null> {
    let r: ArchiveRules | null = null;
    try {
      r = collectRules();
    } catch {
      return null;
    }
    if (!r) return null;
    try {
      rules = await api.saveRules(r);
      if (showToast) toast("规则已保存");
      return rules;
    } catch (e) {
      toast(String(e));
      return null;
    }
  }

  async function doPreview(): Promise<void> {
    const saved = await saveRulesFromForm();
    if (!saved) return;
    try {
      preview = await api.previewArchive();
      // 按跳过策略会被跳过的先不勾选
      selected = new Set(preview.items.filter((it) => !it.conflict_skip).map((it) => it.src));
      render();
    } catch (e) {
      toast(String(e));
    }
  }

  async function doMoveDuplicates(): Promise<void> {
    if (!preview) return;
    const items = dupExtrasOf(preview);
    if (!items.length) return;
    const ok = await modalConfirm({
      title: "其余移到 _重复项",
      message: `每组保留第一个，把另外 ${items.length} 个文件移到桌面的 _重复项 文件夹。\n只移动，不删除，可在移动日志里撤销。`,
      details: items.slice(0, 8).map((it) => it.name),
      more: items.length > 8 ? `还有 ${items.length - 8} 个` : undefined,
      confirmText: `移动 ${items.length} 个文件`,
    });
    if (!ok) return;
    try {
      const batch = await api.moveDuplicates(items.map((it) => ({ src: it.src })));
      const moved = batch.items.filter((i) => i.status === "moved").length;
      const skipped = batch.items.filter((i) => i.status === "skipped").length;
      boxes = await api.listBoxes();
      batches = await api.listBatches();
      try {
        preview = await api.previewArchive();
        selected = new Set(preview.items.filter((it) => !it.conflict_skip).map((it) => it.src));
      } catch {
        /* 保留旧预览 */
      }
      render();
      toastAction(
        `已移动 ${moved} 个到 _重复项${skipped ? `，跳过 ${skipped} 个` : ""}`,
        "撤销",
        () => {
          void (async () => {
            try {
              const r = await api.undoBatch(batch.id);
              toast(r.restored > 0 ? `已撤销，移回 ${r.restored} 个文件` : "没有可撤销的文件");
              boxes = await api.listBoxes();
              batches = await api.listBatches();
              try {
                preview = await api.previewArchive();
              } catch {
                /* ignore */
              }
              render();
            } catch (err) {
              toast(String(err));
            }
          })();
        },
      );
    } catch (e) {
      toast(String(e));
    }
  }

  // ---------- 自动归档确认 ----------

  function renderPendingBar(): void {
    const bar = document.getElementById("auto-pending-bar");
    const txt = document.getElementById("auto-pending-text");
    if (!bar || !txt) return;
    bar.classList.toggle("hidden", pendingAuto <= 0);
    if (pendingAuto > 0) txt.textContent = `${pendingAuto} 个文件等待自动归档`;
  }

  async function refreshPendingAuto(): Promise<void> {
    try {
      pendingAuto = await api.pendingAutoArchive();
    } catch {
      pendingAuto = 0;
    }
    renderPendingBar();
  }

  async function doConfirmAutoArchive(): Promise<void> {
    try {
      const batch = await api.confirmAutoArchive();
      const moved = batch.items.filter((i) => i.status === "moved").length;
      const skipped = batch.items.filter((i) => i.status === "skipped").length;
      pendingAuto = 0;
      renderPendingBar();
      boxes = await api.listBoxes();
      batches = await api.listBatches();
      render();
      toastAction(
        `自动归档已移动 ${moved} 个${skipped ? `，跳过 ${skipped} 个` : ""}`,
        "撤销",
        () => {
          void (async () => {
            try {
              const r = await api.undoBatch(batch.id);
              toast(r.restored > 0 ? `已撤销，移回 ${r.restored} 个文件` : "没有可撤销的文件");
              boxes = await api.listBoxes();
              batches = await api.listBatches();
              render();
            } catch (err) {
              toast(String(err));
            }
          })();
        },
      );
    } catch (e) {
      toast(String(e));
      await refreshPendingAuto();
    }
  }

  async function doCancelAutoArchive(): Promise<void> {
    try {
      await api.cancelAutoArchive();
      pendingAuto = 0;
      renderPendingBar();
      toast("已忽略本次自动归档");
    } catch (e) {
      toast(String(e));
    }
  }

  async function doExecute(): Promise<void> {
    if (!preview || !selected.size) return;
    const p = preview;
    const items: ArchiveItem[] = p.items.filter((it) => !it.conflict_skip && selected.has(it.src));
    if (!items.length) return;
    const overwrites = items.filter((it) => it.overwrite).length;
    const ok = await modalConfirm({
      title: "执行归档",
      message: `将移动 ${items.length} 个文件到：\n${p.target_root}\n移动后可以在「移动日志」里整批撤销。${overwrites ? `\n其中 ${overwrites} 个会覆盖目标位置已有的同名文件。` : ""}`,
      details: items.slice(0, 8).map((it) => `${it.name} → ${it.category}`),
      more: items.length > 8 ? `还有 ${items.length - 8} 个` : undefined,
      confirmText: `移动 ${items.length} 个文件`,
    });
    if (!ok) return;
    try {
      const batch = await api.executeArchive(items);
      const moved = batch.items.filter((i) => i.status === "moved").length;
      const skipped = batch.items.filter((i) => i.status === "skipped").length;
      const failed = batch.items.filter((i) => i.status === "failed").length;
      preview = null;
      selected.clear();
      boxes = await api.listBoxes();
      batches = await api.listBatches();
      setTab("logs");
      toastAction(
        `已移动 ${moved} 个${skipped ? `，跳过 ${skipped} 个` : ""}${failed ? `，失败 ${failed} 个` : ""}`,
        "撤销",
        () => {
          void (async () => {
            try {
              const r = await api.undoBatch(batch.id);
              toast(r.restored > 0 ? `已撤销，移回 ${r.restored} 个文件` : "没有可撤销的文件");
              boxes = await api.listBoxes();
              batches = await api.listBatches();
              render();
            } catch (err) {
              toast(String(err));
            }
          })();
        },
      );
    } catch (e) {
      toast(String(e));
    }
  }

  // ---------- 移动日志 ----------

  function batchStatus(b: MoveBatch): { text: string; cls: string } {
    const moved = b.items.filter((i) => i.status === "moved").length;
    const undone = b.items.filter((i) => i.status === "moved" && i.undone).length;
    if (moved === 0) return { text: "没有移动", cls: "muted" };
    if (undone === 0) return { text: "未撤销", cls: "" };
    if (undone === moved) return { text: "已撤销", cls: "muted" };
    return { text: `部分撤销 ${undone}/${moved}`, cls: "muted" };
  }

  function renderLogs(): void {
    const anyUndo = batches.some((b) => b.items.some((i) => i.status === "moved" && !i.undone));
    const isUndoable = (b: MoveBatch) => b.items.some((i) => i.status === "moved" && !i.undone);
    const isUndone = (b: MoveBatch) => {
      const moved = b.items.filter((i) => i.status === "moved");
      return moved.length > 0 && moved.every((i) => i.undone);
    };
    const filtered = batches.filter((b) => (logFilter === "undoable" ? isUndoable(b) : logFilter === "undone" ? isUndone(b) : true));
    const filterChips = `<div class="tag-row log-filter">
      <button class="chip ${logFilter === "all" ? "on" : ""}" data-log-filter="all">全部 ${batches.length}</button>
      <button class="chip ${logFilter === "undoable" ? "on" : ""}" data-log-filter="undoable">可撤销 ${batches.filter(isUndoable).length}</button>
      <button class="chip ${logFilter === "undone" ? "on" : ""}" data-log-filter="undone">已撤销 ${batches.filter(isUndone).length}</button>
    </div>`;
    const list = filtered.length
      ? filtered
          .map((b) => {
            const moved = b.items.filter((i) => i.status === "moved").length;
            const skipped = b.items.filter((i) => i.status === "skipped").length;
            const failed = b.items.filter((i) => i.status === "failed").length;
            const can = b.items.some((i) => i.status === "moved" && !i.undone);
            const st = batchStatus(b);
            const items = b.items
              .map((it) => {
                const stLabel = it.status === "moved" ? (it.undone ? "已还原" : "已移动") : it.status === "skipped" ? "跳过" : "失败";
                const extra = it.status === "moved" ? (it.undone ? it.undo_message : "") : it.message;
                return `<li class="rec rec-${it.status} ${it.undone ? "rec-undone" : ""}">
                  <span class="rec-st">${stLabel}</span>
                  <span class="rec-name" title="${escapeHtml(it.src)}">${escapeHtml(basename(it.src))}</span>
                  <span class="rec-arrow">→</span>
                  <span class="rec-dst" title="${escapeHtml(it.dst)}">${escapeHtml(it.dst)}</span>
                  ${extra ? `<span class="rec-msg">${escapeHtml(extra)}</span>` : ""}
                </li>`;
              })
              .join("");
            const kindLabel = b.kind === "archive" ? "归档" : b.kind === "shortcuts" ? "失效快捷方式" : b.kind === "ai" ? "智能增强" : "拖入";
            return `<article class="batch-item" data-id="${escapeHtml(b.id)}">
              <div class="batch-head">
                <span class="pill">${kindLabel}</span>
                <strong>${escapeHtml(b.title)}</strong>
                <span class="batch-time">${formatDateTime(b.created_at)}</span>
                <span class="pill muted">成功 ${moved} · 跳过 ${skipped}${failed ? ` · 失败 ${failed}` : ""}</span>
                <span class="pill ${st.cls}">${st.text}</span>
                <span class="spacer"></span>
                ${can ? `<button class="btn btn-sm" data-act="undo-batch">${iconSvg("undo", 13)} 撤销</button>` : ""}
              </div>
              <details class="batch-items"><summary>查看明细（${b.items.length} 项）</summary><ul>${items}</ul></details>
            </article>`;
          })
          .join("")
      : batches.length
        ? `<div class="empty"><div class="empty-title">这个筛选下没有记录</div><div class="empty-sub">换个筛选看看</div></div>`
        : `<div class="empty"><div class="empty-title">还没有移动记录</div><div class="empty-sub">归档或拖入盒子后会显示在这里</div></div>`;
    content.innerHTML = `
      <header class="topbar">
        <div><h1>移动日志</h1><p class="sub">可整批撤销；原位被占用时跳过</p></div>
        <div class="toolbar">
          <button class="btn" data-act="undo-last" ${anyUndo ? "" : "disabled"}>${iconSvg("undo", 14)} 撤销上一批</button>
          <button class="btn" data-act="refresh-logs">${iconSvg("refresh", 14)} 刷新</button>
        </div>
      </header>
      ${filterChips}
      <div class="batch-list">${list}</div>`;
  }

  function undoResultDialog(res: UndoResult): void {
    if (!res.skipped.length) {
      toast(`已还原 ${res.restored} 个文件`);
      return;
    }
    const details = res.skipped.map((s) => `${basename(s.path)}：${s.reason}`);
    void modalAlert({
      title: "撤销完成（部分跳过）",
      message: `已还原 ${res.restored} 个文件，跳过 ${res.skipped.length} 个。跳过项留在原处，可重试。`,
      details,
    });
  }

  async function doUndo(batch: MoveBatch): Promise<void> {
    const moved = batch.items.filter((i) => i.status === "moved" && !i.undone).length;
    const ok = await modalConfirm({
      title: "撤销这一批",
      message: `把 ${moved} 个文件移回原位置：${batch.title}\n原位置有同名文件时会跳过。`,
      confirmText: "撤销",
    });
    if (!ok) return;
    try {
      const res = await api.undoBatch(batch.id);
      batches = await api.listBatches();
      boxes = await api.listBoxes();
      render();
      undoResultDialog(res);
    } catch (e) {
      toast(String(e));
    }
  }

  async function doUndoLast(): Promise<void> {
    const b = batches.find((x) => x.items.some((i) => i.status === "moved" && !i.undone));
    if (!b) {
      toast("没有可以撤销的操作");
      return;
    }
    const moved = b.items.filter((i) => i.status === "moved" && !i.undone).length;
    const ok = await modalConfirm({
      title: "撤销上一批",
      message: `把「${b.title}」里 ${moved} 个文件移回原位置。\n原位置有同名文件时会跳过。`,
      confirmText: "撤销",
    });
    if (!ok) return;
    try {
      const res = await api.undoLast();
      batches = await api.listBatches();
      boxes = await api.listBoxes();
      render();
      undoResultDialog(res);
    } catch (e) {
      toast(String(e));
    }
  }

  // ---------- 失效快捷方式 ----------

  function openBrokenShortcutsDialog(list: BrokenShortcut[]): void {
    if (!list.length) {
      void modalAlert({ title: "检查失效快捷方式", message: "桌面和公共桌面没有发现失效的快捷方式。" });
      return;
    }
    const wrap = document.createElement("div");
    wrap.className = "modal-mask";
    wrap.innerHTML = `
      <div class="modal-box shortcut-modal" role="dialog" aria-modal="true">
        <h3>失效的快捷方式（${list.length} 个）</h3>
        <p>这些快捷方式指向的文件或目录已经不存在，将移到桌面的 _失效快捷方式 文件夹，可撤销，不删除。</p>
        <ul class="modal-list shortcut-list">${list
          .map((s) => `<li><b>${escapeHtml(s.name)}</b><span class="shortcut-target">${escapeHtml(s.target || "（没有目标）")}</span></li>`)
          .join("")}</ul>
        <div class="modal-actions">
          <button class="btn" data-v="cancel">关闭</button>
          <button class="btn btn-primary" data-v="move" data-autofocus>移到 _失效快捷方式 文件夹</button>
        </div>
      </div>`;
    const close = openModal(wrap);
    wrap.addEventListener("click", (e) => {
      const t = e.target as HTMLElement;
      if (t === wrap) {
        close();
        return;
      }
      const v = t.closest("[data-v]")?.getAttribute("data-v");
      if (v === "cancel") close();
      if (v === "move") {
        close();
        void (async () => {
          try {
            const batch = await api.moveBrokenShortcuts(list);
            const moved = batch.items.filter((i) => i.status === "moved").length;
            toast(`已移动 ${moved} 个失效快捷方式，可在移动日志里撤销`);
            await refreshBoxes();
            await refreshBatches();
          } catch (err) {
            toast(String(err));
          }
        })();
      }
    });
  }

  // ---------- 事件 ----------

  function showBoxById(id: string): void {
    void api.setBoxVisible(id, true).then(refreshBoxes).catch((err) => toast(String(err)));
  }

  document.addEventListener("keydown", (e) => {
    const t = e.target as HTMLElement;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (t.matches("input, textarea, select, button") || t.isContentEditable) return;
    if (document.querySelector(".modal-mask")) return;
    if (tab !== "boxes" || !boxes.length) return;
    const idx = boxes.findIndex((b) => b.id === kbId);
    const key = e.key;
    if (key === "j" || key === "J" || key === "ArrowDown") {
      e.preventDefault();
      kbId = boxes[Math.min(boxes.length - 1, idx < 0 ? 0 : idx + 1)].id;
      render();
      root.querySelector(".box-item.kb-sel")?.scrollIntoView({ block: "nearest" });
      return;
    }
    if (key === "k" || key === "K" || key === "ArrowUp") {
      e.preventDefault();
      kbId = boxes[Math.max(0, idx < 0 ? 0 : idx - 1)].id;
      render();
      root.querySelector(".box-item.kb-sel")?.scrollIntoView({ block: "nearest" });
      return;
    }
    if (idx < 0) return;
    const id = kbId;
    if (key === "e" || key === "E") {
      e.preventDefault();
      root.querySelector(`.box-item[data-id="${CSS.escape(id)}"] [data-act="edit"]`)?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      return;
    }
    if (key === "Delete" || key === "Backspace") {
      e.preventDefault();
      root.querySelector(`.box-item[data-id="${CSS.escape(id)}"] [data-act="delete-box"]`)?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      return;
    }
    if (key === "Enter" || key === " ") {
      e.preventDefault();
      void showBoxById(id);
    }
  });

  root.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    const nav = t.closest(".nav-item") as HTMLElement | null;
    if (nav?.dataset.tab) {
      setTab(nav.dataset.tab as Tab);
      return;
    }
    const logChip = t.closest("[data-log-filter]") as HTMLElement | null;
    if (logChip?.dataset.logFilter) {
      logFilter = logChip.dataset.logFilter as typeof logFilter;
      renderLogs();
      return;
    }
    const actEl = t.closest("[data-act]") as HTMLElement | null;
    const act = actEl?.dataset.act;
    const card = t.closest(".box-item[data-id]") as HTMLElement | null;
    const boxId = card?.dataset.id || "";
    const batchEl = t.closest(".batch-item[data-id]") as HTMLElement | null;
    const batchId = batchEl?.dataset.id || "";
    if (!act) return;

    if (act === "settings") {
      void api.openSettings().catch((err) => toast(String(err)));
      return;
    }
    if (act === "new-box") {
      openBoxDialog();
      return;
    }
    if (act === "ai-enhance") {
      openAiEnhanceDialog();
      return;
    }
    if (act === "show-all") {
      void api.showAllBoxes().then(refreshBoxes).catch((err) => toast(String(err)));
      return;
    }
    if (act === "hide-all") {
      void api.hideAllBoxes().then(refreshBoxes).catch((err) => toast(String(err)));
      return;
    }
    if (act === "check-shortcuts") {
      void (async () => {
        try {
          const list = await api.findBrokenShortcuts();
          openBrokenShortcutsDialog(list);
        } catch (err) {
          toast(String(err));
        }
      })();
      return;
    }
    if (act === "add-extra-dir") {
      const input = document.getElementById("extra-dir-input") as HTMLInputElement | null;
      const v = input?.value.trim() || "";
      if (!v) {
        toast("请填写目录路径");
        return;
      }
      if (extraDirs.some((d) => d.toLowerCase() === v.toLowerCase())) {
        toast("这个目录已经在列表里");
        return;
      }
      extraDirs.push(v);
      if (input) input.value = "";
      renderExtraDirs();
      return;
    }
    if (act === "remove-extra-dir") {
      const idx = Number((actEl as HTMLElement).dataset.index);
      if (Number.isInteger(idx) && idx >= 0 && idx < extraDirs.length) {
        extraDirs.splice(idx, 1);
        renderExtraDirs();
      }
      return;
    }
    if (act === "pick-extra-dir") {
      void api.pickFolder("选择额外来源目录").then((p) => {
        if (p) {
          const input = document.getElementById("extra-dir-input") as HTMLInputElement | null;
          if (input) input.value = p;
        } else if (!isTauri) {
          toast("浏览器预览里请直接填写文件夹路径");
        }
      });
      return;
    }
    if (act === "show" && boxId) {
      void api.setBoxVisible(boxId, true).then(refreshBoxes).catch((err) => toast(String(err)));
      return;
    }
    if (act === "open-folder" && boxId) {
      void api.openBoxFolder(boxId).catch((err) => toast(String(err)));
      return;
    }
    if (act === "edit" && boxId) {
      const b = boxes.find((x) => x.id === boxId);
      if (b) openBoxDialog(b);
      return;
    }
    if (act === "toggle-visible" && boxId) {
      const b = boxes.find((x) => x.id === boxId);
      if (b) void api.setBoxVisible(boxId, !b.visible).then(refreshBoxes).catch((err) => toast(String(err)));
      return;
    }
    if (act === "delete-box" && boxId) {
      void (async () => {
        const ok = await modalConfirm({ title: "删除盒子", message: "只删除这个盒子，文件夹和里面的文件都保留。", confirmText: "删除盒子", danger: true });
        if (!ok) return;
        try {
          await api.deleteBox(boxId);
          await refreshBoxes();
          toast("盒子已删除，文件保留");
        } catch (err) {
          toast(String(err));
        }
      })();
      return;
    }
    if (act === "undo-batch" && batchId) {
      const b = batches.find((x) => x.id === batchId);
      if (b) void doUndo(b);
      return;
    }
    if (act === "undo-last") {
      void doUndoLast();
      return;
    }
    if (act === "refresh-logs") {
      void refreshBatches();
      return;
    }
  });

  root.addEventListener("change", (e) => {
    const t = e.target as HTMLElement;
    if (t.classList.contains("pv-check")) {
      if ((t as HTMLInputElement).disabled) return;
      const tr = t.closest("tr[data-src]") as HTMLElement | null;
      const src = tr?.dataset.src || "";
      if ((t as HTMLInputElement).checked) selected.add(src);
      else selected.delete(src);
      renderPreviewArea();
      return;
    }
    if (t.id === "pv-all") {
      const selectable = preview ? preview.items.filter((it) => !it.conflict_skip) : [];
      if ((t as HTMLInputElement).checked) selectable.forEach((it) => selected.add(it.src));
      else selected.clear();
      renderPreviewArea();
      return;
    }
    if (t.id === "rule-by-ext" || t.id === "rule-by-time" || t.id === "rule-public") {
      void saveRulesFromForm();
    }
  });

  // 委托点击：保存规则 / 预览 / 执行（按钮在内容区里，统一走这里）
  root.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    const btn = t.closest("button") as HTMLElement | null;
    if (!btn) return;
    if (btn.id === "save-rules") {
      void saveRulesFromForm(true).then((r) => {
        if (r) render();
      });
    } else if (btn.id === "preview-btn") {
      void doPreview();
    } else if (btn.id === "execute-btn") {
      void doExecute();
    } else if (btn.id === "dup-move-btn") {
      void doMoveDuplicates();
    } else if (btn.id === "auto-pending-go") {
      void doConfirmAutoArchive();
    } else if (btn.id === "auto-pending-skip") {
      void doCancelAutoArchive();
    }
  });

  // ---------- 启动与事件 ----------

  await onEvent("boxes-changed", () => void refreshBoxes());
  await onEvent("logs-changed", () => void refreshBatches());
  await onEvent("rules-changed", async () => {
    try {
      rules = await api.getRules();
      extraDirs = [...(rules.extra_dirs || [])];
      if (tab === "archive") render();
    } catch {
      /* ignore */
    }
  });
  await onEvent("settings-changed", (s: Settings) => {
    settings = s;
    applyAppTheme(s.theme);
  });
  await onEvent("data-changed", () => void refreshBatches());
  await onEvent("auto-archive-pending", (n: number) => {
    pendingAuto = Number(n) || 0;
    renderPendingBar();
  });
  await onEvent("switch-tab", (t: string) => {
    if (["boxes", "archive", "logs"].includes(t)) setTab(t as Tab);
  });

  const boot = await api.bootstrap();
  settings = boot.settings;
  boxes = boot.boxes;
  rules = boot.rules;
  await refreshPendingAuto();
  extraDirs = [...(rules.extra_dirs || [])];
  applyAppTheme(settings.theme);
  batches = await api.listBatches();
  const pending = await api.takeManagerTab();
  if (pending && ["boxes", "archive", "logs"].includes(pending)) setTab(pending as Tab);
  else setTab("boxes");
  await windowReady(label);
}
