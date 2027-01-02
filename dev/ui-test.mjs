#!/usr/bin/env node
// 浏览器 mock 交互测试：先 npm run build，再跑本脚本。
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
mkdirSync(join(ROOT, "docs", "screenshots"), { recursive: true });
const PORT = 4300 + Math.floor(Math.random() * 400);
const BASE = `http://127.0.0.1:${PORT}`;
const KEY = "desktidy-mock-v1";

let failed = 0;
const pass = (m) => console.log(`  ok  ${m}`);
const fail = (m) => {
  failed++;
  console.error(`FAIL  ${m}`);
};
function check(cond, msg) {
  cond ? pass(msg) : fail(msg);
}

async function waitServer() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(BASE + "/");
      if (r.ok) return;
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("preview server not ready");
}

try {
  const snapOut = execFileSync(process.execPath, ["--experimental-strip-types", join(ROOT, "dev", "snap-test.mjs")], { encoding: "utf8" });
  check(snapOut.includes("全部通过"), "吸附计算：8px 内贴边、超阈值不吸、多目标取最近");
} catch (e) {
  fail(`吸附计算失败：${String(e && e.stderr ? e.stderr : e)}`);
}

const server = spawn(join(ROOT, "node_modules/.bin/vite"), ["preview", "--port", String(PORT), "--strictPort", "--host", "127.0.0.1"], {
  cwd: ROOT,
  stdio: "ignore",
  detached: process.platform !== "win32",
});

let browser;
try {
  await waitServer();
  browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 760 } });
  const errors = [];
  const attach = (page, name) => {
    page.on("pageerror", (e) => errors.push(`${name}: ${e.message}`));
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(`${name} console: ${m.text()}`);
    });
  };

  // 1. 管理窗口：盒子列表
  const page = await ctx.newPage();
  attach(page, "manager");
  await page.goto(`${BASE}/?view=manager`);
  await page.waitForSelector(".box-item");
  await page.evaluate(() => localStorage.setItem("desktidy-mock-no-popup", "1"));
  const baseStyle = await page.evaluate(() => {
    const body = getComputedStyle(document.body);
    const btn = getComputedStyle(document.querySelector(".side-foot .btn"));
    return { font: body.fontFamily, size: body.fontSize, lh: body.lineHeight, btnH: btn.height, btnR: btn.borderRadius };
  });
  check(baseStyle.font.includes("Microsoft YaHei UI") && baseStyle.size === "14px" && baseStyle.lh === "21px", "统一字体栈与正文 14px / 1.5");
  check(baseStyle.btnH === "32px" && baseStyle.btnR === "6px", "按钮统一 32px 高、6px 圆角");
  check((await page.locator(".box-item").count()) === 2, "管理窗口显示 2 个示例盒子");
  check((await page.locator(".box-item strong").first().textContent()) === "工作", "第一个盒子名称是 工作");
  check((await page.locator(".box-item .box-path").first().textContent()).includes("Desktop\\工作"), "盒子显示文件夹路径");
  // 键盘导航：J/K 移动选中，Del 触发删除确认
  await page.click('.box-item >> nth=0 >> .box-main');
  await page.waitForTimeout(200);
  await page.keyboard.press("j");
  await page.waitForTimeout(120);
  check(await page.locator('.box-item >> nth=0').evaluate((el) => el.classList.contains("kb-sel")), "J 从头开始选中盒子");
  await page.keyboard.press("j");
  await page.waitForTimeout(120);
  check(await page.locator('.box-item >> nth=1').evaluate((el) => el.classList.contains("kb-sel")), "再按 J 选中下一个盒子");
  await page.keyboard.press("k");
  await page.waitForTimeout(120);
  check(await page.locator('.box-item >> nth=0').evaluate((el) => el.classList.contains("kb-sel")), "K 选中上一个盒子");
  await page.keyboard.press("Delete");
  await page.waitForSelector(".modal-mask");
  check(((await page.locator(".modal-box").textContent()) || "").includes("只删除这个盒子"), "Del 触发删除确认弹窗");
  await page.click(".modal-mask [data-v='0']");
  await page.waitForTimeout(150);
  check((await page.locator(".box-item").count()) === 2, "取消删除后盒子还在");
  const iconAria = await page.evaluate(() => {
    const card = document.querySelector(".box-item");
    const eye = card?.querySelector('[data-act="toggle-visible"]');
    const del = card?.querySelector('[data-act="delete-box"]');
    return {
      eye: eye?.getAttribute("aria-label") || "",
      eyeTitle: eye?.getAttribute("title") || "",
      del: del?.getAttribute("aria-label") || "",
      delTitle: del?.getAttribute("title") || "",
    };
  });
  check(iconAria.eye.includes("工作") && iconAria.eye.includes("盒子") && !!iconAria.eyeTitle, "眼睛图标按钮带盒子名 aria-label 和 title");
  check(iconAria.del.includes("工作") && iconAria.delTitle === "删除盒子", "删除图标按钮带盒子名 aria-label 和 title");
  // 示例数据截图（S-12：保持与默认示例一致，先拍再改动数据）
  await page.waitForTimeout(200);
  await page.screenshot({ path: join(ROOT, "docs", "screenshots", "01-manager.png") });

  // 新建盒子：字数、非法字符、保留名、遮罩不关闭
  await page.click('.side-foot [data-act="new-box"]');
  await page.waitForSelector(".modal-form");
  check((await page.locator(".in-name").getAttribute("maxlength")) === "40" && (await page.locator(".name-count").count()) === 1, "新建盒子名称输入限制 40 字并显示字数");
  await page.fill(".in-name", "CON");
  await page.click('.modal-form [data-v="save"]');
  await page.waitForTimeout(80);
  let boxNameToast = (await page.locator("#app-toast").textContent()) || "";
  check(boxNameToast.includes("保留设备名") && (await page.locator(".modal-form").count()) === 1, "新建盒子拒绝 Windows 保留设备名");
  check(await page.evaluate(() => document.activeElement?.classList.contains("in-name")), "保留名被拒绝后焦点回到名称输入框");
  await page.fill(".in-name", "我的<盒子>");
  await page.click('.modal-form [data-v="save"]');
  await page.waitForTimeout(80);
  boxNameToast = (await page.locator("#app-toast").textContent()) || "";
  check(boxNameToast.includes("非法字符") && (await page.locator(".modal-form").count()) === 1, "新建盒子拒绝非法字符");
  await page.locator(".modal-mask").click({ position: { x: 6, y: 6 } });
  await page.waitForTimeout(80);
  check((await page.locator(".modal-form").count()) === 1, "新建盒子弹窗点击遮罩不关闭");
  await page.fill(".in-name", "待处理");
  await page.fill(".in-folder", "C:\\Users\\你\\Desktop\\待处理");
  await page.click('.modal-form [data-v="save"]');
  await page.waitForFunction(() => document.querySelectorAll(".box-item").length === 3);
  check(true, "新建盒子后列表增加到 3 个");
  const newBox = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)).boxes.find((b) => b.name === "待处理"), KEY);
  check(!!newBox && newBox.folder === "C:\\Users\\你\\Desktop\\待处理", "新盒子写入本地数据");
  check(!!newBox && newBox.color === "yellow", "新盒子用默认颜色");

  // 编辑盒子：改名、换色
  await page.click('.box-item [data-act="edit"]');
  await page.waitForSelector(".modal-form");
  await page.fill(".in-name", "工作区");
  await page.click('.modal-form [data-box-color="green"]');
  await page.click('.modal-form [data-v="save"]');
  await page.waitForFunction(() => document.querySelector(".box-item strong")?.textContent === "工作区");
  const edited = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)).boxes.find((b) => b.name === "工作区"), KEY);
  check(edited?.color === "green", "编辑盒子：改名和换色生效");

  // 删除盒子不删文件夹
  await page.locator(".box-item").nth(2).locator('[data-act="delete-box"]').click();
  await page.waitForSelector(".modal-box [data-v=\"1\"]");
  await page.click('.modal-box [data-v="1"]');
  await page.waitForFunction(() => document.querySelectorAll(".box-item").length === 2);
  const afterDelete = await page.evaluate((k) => {
    const s = JSON.parse(localStorage.getItem(k));
    return { boxes: s.boxes.length, folderKept: Object.prototype.hasOwnProperty.call(s.folders, "C:\\Users\\你\\Desktop\\待处理") };
  }, KEY);
  check(afterDelete.boxes === 2 && afterDelete.folderKept, "删除盒子保留文件夹");

  // 2. 盒子窗口：显示文件、拖入移动、撤销
  const boxPage = await ctx.newPage();
  attach(boxPage, "box");
  await boxPage.setViewportSize({ width: 300, height: 340 });
  await boxPage.goto(`${BASE}/?view=box&id=b-demo-1`);
  await boxPage.waitForSelector(".file-item");
  check((await boxPage.locator("#box-name").textContent()) === "工作区", "盒子窗口显示名称");
  check((await boxPage.locator(".file-item").count()) === 3, "盒子窗口显示 3 个文件");
  check((await boxPage.locator("#box-count").textContent()).includes("3"), "盒子窗口显示数量");

  // 模拟把桌面文件拖到盒子上（浏览器 mock：拖路径文本）
  await boxPage.evaluate(() => {
    const card = document.querySelector(".box-card");
    const dt = new DataTransfer();
    dt.setData("text/plain", "C:\\Users\\你\\Desktop\\会议纪要.docx");
    card.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: dt }));
    card.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt }));
  });
  await boxPage.waitForSelector(".modal-box");
  check((await boxPage.locator(".modal-box h3").textContent()).includes("移动到「工作区」"), "拖入前弹出确认");
  check((await boxPage.locator(".modal-box p").textContent()).includes("Desktop\\工作"), "确认框写明目标文件夹");
  await boxPage.click('.modal-box [data-v="1"]');
  await boxPage.waitForFunction(() => document.querySelectorAll(".file-item").length === 4);
  check((await boxPage.locator(".file-item").allTextContents()).some((t) => t.includes("会议纪要.docx")), "拖入后盒子列表出现文件");
  const afterDrop = await boxPage.evaluate((k) => {
    const s = JSON.parse(localStorage.getItem(k));
    return {
      inBox: (s.folders["C:\\Users\\你\\Desktop\\工作"] || []).some((f) => f.name === "会议纪要.docx"),
      onDesktop: s.desktop.some((f) => f.name === "会议纪要.docx"),
      batch: s.batches[0],
    };
  }, KEY);
  check(afterDrop.inBox && !afterDrop.onDesktop, "拖入后文件移动到盒子文件夹");
  check(afterDrop.batch.kind === "drop" && afterDrop.batch.title === "拖入「工作区」", "拖入写入移动日志");

  // 右键菜单：换颜色
  await boxPage.click("#box-card", { button: "right" });
  await boxPage.waitForSelector(".box-menu:not(.hidden)");
  await boxPage.click('.box-menu [data-color="purple"]');
  await boxPage.waitForFunction((k) => JSON.parse(localStorage.getItem(k)).boxes.find((b) => b.id === "b-demo-1").color === "purple", KEY);
  check(true, "盒子右键菜单换颜色");

  // 锁定位置：锁定后状态写入 boxes，解锁恢复
  await boxPage.click("#box-card", { button: "right" });
  await boxPage.waitForSelector(".box-menu:not(.hidden)");
  await boxPage.locator("#menu-locked").check();
  await boxPage.waitForFunction((k) => JSON.parse(localStorage.getItem(k)).boxes.find((b) => b.id === "b-demo-1").locked === true, KEY);
  check((await boxPage.locator(".box-card.locked").count()) === 1, "盒子可以锁定位置");
  await boxPage.click("#box-card", { button: "right" });
  await boxPage.waitForSelector(".box-menu:not(.hidden)");
  await boxPage.locator("#menu-locked").uncheck();
  await boxPage.waitForFunction((k) => JSON.parse(localStorage.getItem(k)).boxes.find((b) => b.id === "b-demo-1").locked === false, KEY);
  check(true, "盒子可以解锁位置");

  // 极窄 220×220：右键菜单四边在卡片内且能滚到删除盒子
  await boxPage.click("#box-name");
  await boxPage.waitForFunction(() => document.getElementById("box-menu")?.classList.contains("hidden"));
  await boxPage.setViewportSize({ width: 220, height: 220 });
  await boxPage.click("#box-card", { button: "right", position: { x: 20, y: 10 } });
  await boxPage.waitForSelector(".box-menu:not(.hidden)");
  const menuGeo = await boxPage.evaluate(() => {
    const card = document.getElementById("box-card").getBoundingClientRect();
    const menuEl = document.getElementById("box-menu");
    const menu = menuEl.getBoundingClientRect();
    return {
      card: { left: card.left, right: card.right, top: card.top, bottom: card.bottom },
      menu: { left: menu.left, right: menu.right, top: menu.top, bottom: menu.bottom },
      scrollable: menuEl.scrollHeight > menuEl.clientHeight,
    };
  });
  check(
    menuGeo.menu.left >= menuGeo.card.left - 0.5 &&
      menuGeo.menu.right <= menuGeo.card.right + 0.5 &&
      menuGeo.menu.top >= menuGeo.card.top - 0.5 &&
      menuGeo.menu.bottom <= menuGeo.card.bottom + 0.5,
    "220×220 盒子菜单四边都在卡片内",
  );
  await boxPage.locator('.box-menu [data-act="delete"]').scrollIntoViewIfNeeded();
  const deleteGeo = await boxPage.evaluate(() => {
    const menu = document.getElementById("box-menu").getBoundingClientRect();
    const del = document.querySelector('.box-menu [data-act="delete"]').getBoundingClientRect();
    return { inMenu: del.top >= menu.top - 1 && del.bottom <= menu.bottom + 1 && del.left >= menu.left - 1 && del.right <= menu.right + 1, inView: del.top < window.innerHeight && del.bottom > 0 };
  });
  check(menuGeo.scrollable && deleteGeo.inMenu && deleteGeo.inView, "220×220 盒子菜单可滚动到删除盒子");
  await boxPage.setViewportSize({ width: 300, height: 340 });
  await boxPage.evaluate(() => window.dispatchEvent(new Event("blur")));
  await boxPage.waitForFunction(() => document.getElementById("box-menu")?.classList.contains("hidden"));
  check(true, "盒子菜单在窗口失焦时关闭");

  // 双击 / 键盘打开盒子里的文件
  await boxPage.click("#box-name");
  await boxPage.waitForFunction(() => document.getElementById("box-menu")?.classList.contains("hidden"));
  check((await boxPage.locator("#box-name").getAttribute("title")) === "工作区", "#box-name 带 title 全文");
  await boxPage.locator('.file-item[data-file="周报.docx"]').dblclick();
  await boxPage.waitForTimeout(120);
  const dblToast = (await boxPage.locator("#app-toast").textContent().catch(() => "")) || "";
  check(!dblToast.includes("不存在") && !dblToast.includes("失败"), "双击盒子里的文件调用打开方式");
  const fileAttrs = await boxPage.evaluate(() => {
    const el = document.querySelector(".file-item");
    return { role: el?.getAttribute("role"), tabindex: el?.getAttribute("tabindex") };
  });
  check(fileAttrs.role === "button" && fileAttrs.tabindex === "0", "文件项 role=button 且可 Tab 聚焦");
  await boxPage.locator('.file-item[data-file="周报.docx"]').focus();
  await boxPage.keyboard.press("Enter");
  await boxPage.waitForTimeout(120);
  const enterToast = (await boxPage.locator("#app-toast").textContent().catch(() => "")) || "";
  check(!enterToast.includes("不存在") && !enterToast.includes("失败"), "文件项按 Enter 打开");

  // 盒子截图（等提示条消失，画面干净）
  await boxPage.click("#box-card", { position: { x: 10, y: 10 } });
  await boxPage.waitForTimeout(2700);
  await boxPage.screenshot({ path: join(ROOT, "docs", "screenshots", "03-box.png"), omitBackground: true });
  await boxPage.close();

  // 3. 归档：预览、勾选、执行
  await page.reload();
  await page.waitForSelector(".box-item");
  await page.click('.nav-item[data-tab="archive"]');
  await page.waitForSelector("#rule-table");
  check((await page.locator("#rule-table tbody[data-cat]").count()) === 6, "归档规则有 6 个分类");
  await page.click("#preview-btn");
  await page.waitForSelector(".pv-table tbody tr");
  const rowCount = await page.locator(".pv-table tbody tr").count();
  check(rowCount === 11, `预览列出 11 个文件（实际 ${rowCount}）`);
  const tableText = await page.locator(".pv-table").textContent();
  check(tableText.includes("预算表.xlsx") && tableText.includes("文档\\预算表.xlsx"), "预览显示源文件和目标路径");
  check(tableText.includes("2025年总结.docx") && tableText.includes("归档"), "超过 30 天的文件归到归档");
  check(tableText.includes("公共文档.pdf") && tableText.includes("公共桌面"), "公共桌面文件也列入预览");
  const skippedText = await page.locator(".skipped-box summary").textContent();
  check(skippedText.includes("跳过 2 项"), "跳过系统文件和文件夹（2 项）");

  // 取消勾选一项
  await page.locator(".pv-check").first().uncheck();
  await page.waitForFunction(() => document.getElementById("execute-btn")?.textContent.includes("（10 个）"));
  check(true, "取消勾选后执行数量变为 10");
  await page.locator(".pv-check").first().check();
  await page.waitForFunction(() => document.getElementById("execute-btn")?.textContent.includes("（11 个）"));

  // 归档截图（拉高视口，把规则和预览都拍进去）
  await page.setViewportSize({ width: 1100, height: 1280 });
  await page.waitForTimeout(150);
  await page.screenshot({ path: join(ROOT, "docs", "screenshots", "02-archive.png") });
  await page.setViewportSize({ width: 1100, height: 760 });

  await page.click("#execute-btn");
  await page.waitForSelector(".modal-box [data-v=\"1\"]");
  check((await page.locator(".modal-box h3").textContent()) === "执行归档", "执行前弹出确认");
  await page.click('.modal-box [data-v="1"]');
  await page.waitForSelector(".batch-item");
  const afterArchive = await page.evaluate((k) => {
    const s = JSON.parse(localStorage.getItem(k));
    const docDir = "C:\\Users\\你\\Desktop\\整理\\文档";
    const oldDir = "C:\\Users\\你\\Desktop\\整理\\归档";
    return {
      doc: (s.folders[docDir] || []).map((f) => f.name),
      old: (s.folders[oldDir] || []).map((f) => f.name),
      desktopNames: s.desktop.map((f) => f.name),
      batch: s.batches[0],
    };
  }, KEY);
  check(afterArchive.doc.includes("预算表.xlsx") && afterArchive.doc.includes("公共文档.pdf"), "归档：文档移入 整理\\文档");
  check(afterArchive.old.includes("2025年总结.docx") && afterArchive.old.includes("旧项目备份.rar"), "归档：旧文件移入 整理\\归档");
  check(!afterArchive.desktopNames.includes("预算表.xlsx"), "归档：桌面不再有已移动文件");
  check(afterArchive.desktopNames.includes("desktop.ini") && afterArchive.desktopNames.includes("临时文件夹"), "归档：系统文件和文件夹没动");
  check(afterArchive.batch.kind === "archive" && afterArchive.batch.items.filter((i) => i.status === "moved").length === 11, "归档写入 11 条移动记录");

  // 4. 移动日志：逐批撤销
  check((await page.locator(".batch-item").count()) === 2, "日志里有拖入和归档两批");
  check((await page.locator(".batch-item").first().textContent()).includes("未撤销"), "最新一批状态为未撤销");
  await page.locator(".batch-item").first().locator('[data-act="undo-batch"]').click();
  await page.waitForSelector(".modal-box [data-v=\"1\"]");
  await page.click('.modal-box [data-v="1"]');
  await page.waitForFunction(
    (k) => {
      const s = JSON.parse(localStorage.getItem(k));
      const b = s.batches.find((x) => x.kind === "archive");
      return !!b?.undone_at && (document.querySelector(".batch-item")?.textContent || "").includes("已撤销");
    },
    KEY,
  );
  const afterUndo = await page.evaluate((k) => {
    const s = JSON.parse(localStorage.getItem(k));
    const docDir = "C:\\Users\\你\\Desktop\\整理\\文档";
    return {
      desktopNames: s.desktop.map((f) => f.name),
      publicNames: s.publicDesktop.map((f) => f.name),
      docLeft: (s.folders[docDir] || []).map((f) => f.name),
      batch: s.batches.find((b) => b.kind === "archive"),
    };
  }, KEY);
  check(afterUndo.desktopNames.includes("预算表.xlsx") && afterUndo.publicNames.includes("公共文档.pdf"), "撤销归档：文件回到原位");
  check(!afterUndo.docLeft.includes("预算表.xlsx"), "撤销归档：目标位置不再有文件");
  check(!!afterUndo.batch.undone_at, "撤销后批次标记已撤销");
  const firstBatchText = await page.locator(".batch-item").first().textContent();
  check(firstBatchText.includes("已撤销"), "日志显示已撤销");

  // 撤销上一批（拖入）
  await page.click('[data-act="undo-last"]');
  await page.waitForSelector(".modal-box [data-v=\"1\"]");
  await page.click('.modal-box [data-v="1"]');
  await page.waitForFunction((k) => {
    const s = JSON.parse(localStorage.getItem(k));
    return s.desktop.some((f) => f.name === "会议纪要.docx");
  }, KEY);
  const afterUndo2 = await page.evaluate((k) => {
    const s = JSON.parse(localStorage.getItem(k));
    return {
      inBox: (s.folders["C:\\Users\\你\\Desktop\\工作"] || []).some((f) => f.name === "会议纪要.docx"),
      allUndone: s.batches.every((b) => b.undone_at),
    };
  }, KEY);
  check(!afterUndo2.inBox && afterUndo2.allUndone, "撤销上一批：拖入的文件回到桌面");
  check(await page.locator('[data-act="undo-last"]').isDisabled(), "全部撤销后「撤销上一批」禁用");

  // 5. 回到盒子页
  await page.click('.nav-item[data-tab="boxes"]');
  await page.waitForSelector(".box-item");

  // 5.1 检查失效快捷方式：列出清单，移到 _失效快捷方式 文件夹，写移动日志
  await page.click('[data-act="check-shortcuts"]');
  await page.waitForSelector(".shortcut-modal");
  check((await page.locator(".shortcut-modal .shortcut-list li").count()) === 2, "检查失效快捷方式列出 2 项");
  check(
    await page.evaluate(() => document.activeElement?.getAttribute("data-v") === "move" && document.activeElement?.hasAttribute("data-autofocus")),
    "失效快捷方式弹窗优先聚焦主操作按钮",
  );
  const brokenText = await page.locator(".shortcut-modal").textContent();
  check(brokenText.includes("旧版工具.lnk") && brokenText.includes("Program Files"), "失效快捷方式显示名称和目标");
  await page.click('.shortcut-modal [data-v="move"]');
  await page.waitForFunction((k) => {
    const s = JSON.parse(localStorage.getItem(k));
    return (s.folders["C:\\Users\\你\\Desktop\\_失效快捷方式"] || []).length === 2;
  }, KEY);
  const afterShortcuts = await page.evaluate((k) => {
    const s = JSON.parse(localStorage.getItem(k));
    return {
      folder: (s.folders["C:\\Users\\你\\Desktop\\_失效快捷方式"] || []).map((f) => f.name),
      broken: s.brokenShortcuts.length,
      batch: s.batches[0],
    };
  }, KEY);
  check(afterShortcuts.folder.includes("旧版工具.lnk") && afterShortcuts.folder.includes("已删除的项目.url"), "失效快捷方式移到 _失效快捷方式 文件夹");
  check(afterShortcuts.broken === 0 && afterShortcuts.batch.kind === "shortcuts", "失效快捷方式写入移动日志");
  await page.click('[data-act="check-shortcuts"]');
  await page.waitForSelector(".modal-box");
  check((await page.locator(".modal-box p").textContent()).includes("没有发现失效"), "再次检查提示没有失效快捷方式");
  await page.click('.modal-box [data-v="1"]');

  // 5.2 归档规则条件与额外来源目录
  await page.click('.nav-item[data-tab="archive"]');
  await page.waitForSelector("#rule-table");
  await page.fill('tbody[data-cat="doc"] [data-cat-keywords]', "预算");
  await page.click("#preview-btn");
  await page.waitForSelector(".pv-table tbody tr");
  const condPreview = await page.evaluate(() => {
    const rows = Array.from(document.querySelectorAll(".pv-table tbody tr"));
    const catOf = (name) => {
      const tr = rows.find((r) => r.querySelector(".pv-name")?.textContent === name);
      return tr ? tr.querySelectorAll("td")[2]?.textContent?.trim() || "" : "";
    };
    return { budget: catOf("预算表.xlsx"), minutes: catOf("会议纪要.docx") };
  });
  check(condPreview.budget === "文档" && condPreview.minutes === "其他", "分类关键词条件生效");
  await page.fill('tbody[data-cat="doc"] [data-cat-keywords]', "");
  await page.fill("#extra-dir-input", "C:\\Users\\你\\Downloads");
  await page.click('[data-act="add-extra-dir"]');
  await page.click("#preview-btn");
  await page.waitForFunction(() => document.querySelectorAll(".pv-table tbody tr").length === 14);
  const extraText = await page.locator(".pv-table").textContent();
  check(extraText.includes("下载文档.pdf") && extraText.includes("Downloads"), "额外来源目录列入预览");
  await page.click('[data-act="remove-extra-dir"]');
  await page.click("#preview-btn");
  await page.waitForFunction(() => document.querySelectorAll(".pv-table tbody tr").length === 12);
  check(true, "移除额外目录后恢复 12 个文件");

  // 5.2.1 归档规则非法数字拒绝（不静默回退旧值）
  await page.fill("#rule-older-days", "-1");
  await page.click("#save-rules");
  await page.waitForTimeout(100);
  let ruleToast = (await page.locator("#app-toast").textContent()) || "";
  check(ruleToast.includes("非负数字") && (await page.evaluate(() => document.activeElement?.id)) === "rule-older-days", "归档天数非法时提示并聚焦输入框");
  check((await page.evaluate((k) => JSON.parse(localStorage.getItem(k)).rules.older_days, KEY)) === 30, "归档天数非法时不保存");
  await page.fill("#rule-older-days", "0");
  await page.click("#save-rules");
  await page.waitForFunction((k) => JSON.parse(localStorage.getItem(k)).rules.older_days === 0, KEY);
  check(true, "归档天数允许填 0");
  await page.fill("#rule-older-days", "30");
  await page.click("#save-rules");
  await page.waitForFunction((k) => JSON.parse(localStorage.getItem(k)).rules.older_days === 30, KEY);
  await page.fill('tbody[data-cat="doc"] [data-cat-min]', "5");
  await page.fill('tbody[data-cat="doc"] [data-cat-max]', "1");
  await page.click("#save-rules");
  await page.waitForTimeout(100);
  ruleToast = (await page.locator("#app-toast").textContent()) || "";
  check(ruleToast.includes("最小大小不能大于最大大小") && (await page.evaluate(() => document.activeElement?.getAttribute("data-cat-max"))) !== null, "归档最小大小大于最大时提示并聚焦");
  const docLimits = await page.evaluate((k) => {
    const s = JSON.parse(localStorage.getItem(k));
    const doc = s.rules.categories.find((c) => c.key === "doc");
    return { min: doc?.min_size_mb, max: doc?.max_size_mb };
  }, KEY);
  check(docLimits.min == null && docLimits.max == null, "归档非法大小范围不保存");
  await page.fill('tbody[data-cat="doc"] [data-cat-min]', "");
  await page.fill('tbody[data-cat="doc"] [data-cat-max]', "");

  // 5.2.2 归档预览冲突跳过项不可选，全选与计数只算可选
  const prevConflict = await page.evaluate((k) => {
    const s = JSON.parse(localStorage.getItem(k));
    const docDir = "C:\\Users\\你\\Desktop\\整理\\文档";
    const prev = { had: Object.prototype.hasOwnProperty.call(s.folders, docDir), arr: s.folders[docDir] || null, policy: s.settings.conflict_policy };
    s.settings.conflict_policy = "skip";
    s.folders[docDir] = [{ name: "预算表.xlsx", is_dir: false, size: 18432, modified: new Date().toISOString(), ext: "xlsx" }];
    localStorage.setItem(k, JSON.stringify(s));
    return prev;
  }, KEY);
  await page.click("#preview-btn");
  await page.waitForFunction(() => document.querySelectorAll(".pv-table tbody tr").length === 12);
  const conflictState = await page.evaluate(() => {
    const rows = Array.from(document.querySelectorAll(".pv-table tbody tr"));
    const disabled = rows.filter((r) => r.querySelector(".pv-check")?.disabled);
    const cb = document.getElementById("pv-all");
    return {
      disabledCount: disabled.length,
      disabledTitle: disabled[0]?.querySelector(".pv-check")?.getAttribute("title") || "",
      allChecked: cb?.checked,
      indeterminate: cb?.indeterminate,
      btn: document.getElementById("execute-btn")?.textContent || "",
      countText: document.querySelector(".pv-count")?.textContent || "",
    };
  });
  check(conflictState.disabledCount === 1 && conflictState.disabledTitle.includes("跳过"), "冲突跳过行复选框禁用并说明");
  check(conflictState.allChecked && !conflictState.indeterminate && conflictState.btn.includes("（11 个）"), "冲突跳过时主复选框按可选集合计算且执行计数不含跳过项");
  check(conflictState.countText.includes("已选 11 / 11") && conflictState.countText.includes("另有 1 个将跳过"), "归档预览显示已选与将跳过数量");
  await page.locator(".pv-check:not(:disabled)").first().uncheck();
  await page.waitForFunction(() => document.getElementById("execute-btn")?.textContent.includes("（10 个）"));
  const partialState = await page.evaluate(() => {
    const cb = document.getElementById("pv-all");
    return { checked: cb?.checked, indeterminate: cb?.indeterminate, countText: document.querySelector(".pv-count")?.textContent || "" };
  });
  check(!partialState.checked && partialState.indeterminate && partialState.countText.includes("已选 10 / 11"), "部分勾选时主复选框为 indeterminate");
  await page.locator("#pv-all").check();
  await page.waitForFunction(() => document.getElementById("execute-btn")?.textContent.includes("（11 个）"));
  const allAgain = await page.evaluate(() => {
    const rows = Array.from(document.querySelectorAll(".pv-table tbody tr"));
    const disabled = rows.find((r) => r.querySelector(".pv-check")?.disabled);
    return { disabledChecked: !!disabled?.querySelector(".pv-check")?.checked, countText: document.querySelector(".pv-count")?.textContent || "" };
  });
  check(!allAgain.disabledChecked && allAgain.countText.includes("已选 11 / 11"), "全选只遍历可选集合，冲突项仍不可选");
  await page.evaluate(({ k, prev }) => {
    const s = JSON.parse(localStorage.getItem(k));
    const docDir = "C:\\Users\\你\\Desktop\\整理\\文档";
    s.settings.conflict_policy = prev.policy;
    if (prev.had) s.folders[docDir] = prev.arr;
    else delete s.folders[docDir];
    localStorage.setItem(k, JSON.stringify(s));
  }, { k: KEY, prev: prevConflict });

  // 5.3 智能增强：Esc 关闭、生成计划、复核授权、确认执行后弹窗保持打开
  await page.click('.nav-item[data-tab="boxes"]');
  await page.waitForSelector('[data-act="ai-enhance"]');
  await page.click('[data-act="ai-enhance"]');
  await page.waitForSelector(".ai-modal");
  check((await page.locator(".ai-modal h3").textContent()) === "智能增强", "打开 智能增强弹窗");
  check((await page.locator(".ai-tip").textContent()).includes("确认后执行，只整理选中的盒子"), "AI 弹窗说明简短平实");
  await page.waitForFunction(() => (document.querySelector(".ai-history-list")?.textContent || "").includes("还没有操作记录。"));
  check(true, "AI 操作记录为空时提示简短");
  const modalStyle = await page.evaluate(() => {
    const el = document.querySelector(".ai-modal");
    const cs = getComputedStyle(el);
    return { width: el.getBoundingClientRect().width, radius: cs.borderRadius };
  });
  check(modalStyle.width <= 520 && modalStyle.radius === "8px", "AI 弹窗宽度不超过 520px、圆角 8px");
  check(await page.evaluate(() => document.activeElement?.classList.contains("ai-box")), "AI 弹窗打开聚焦首个可聚焦元素");
  const ariaLabelled = await page.evaluate(() => {
    const dlg = document.querySelector(".ai-modal");
    const id = dlg?.getAttribute("aria-labelledby") || "";
    return { id, text: id ? document.getElementById(id)?.textContent || "" : "" };
  });
  check(!!ariaLabelled.id && ariaLabelled.text === "智能增强", "弹窗 aria-labelledby 自动关联标题");
  for (let i = 0; i < 16; i++) await page.keyboard.press("Tab");
  check(await page.evaluate(() => !!document.activeElement?.closest(".ai-modal")), "Tab 焦点不逃出弹窗");
  await page.keyboard.press("Shift+Tab");
  check(await page.evaluate(() => !!document.activeElement?.closest(".ai-modal")), "Shift+Tab 焦点不逃出弹窗");
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => document.querySelectorAll(".ai-modal").length === 0);
  check(true, "AI 弹窗按 Escape 关闭");
  check(await page.evaluate(() => document.activeElement?.getAttribute("data-act") === "ai-enhance"), "关闭 AI 弹窗后还原焦点");

  await page.click('[data-act="ai-enhance"]');
  await page.waitForSelector(".ai-modal");
  await page.fill(".ai-input", "新建文件夹 工作");
  await page.click(".ai-generate");
  await page.waitForFunction(() => (document.querySelector(".ai-plan")?.textContent || "").includes("mkdir"));
  const plan1 = await page.locator(".ai-plan").textContent();
  check(plan1.includes('mkdir "工作"'), "智能增强生成 mkdir 计划");
  check((await page.locator(".ai-review").textContent()).includes("检查通过"), "智能增强显示检查通过");
  check(await page.locator(".ai-review.pass").count() === 1, "复核状态只用文字色区分");
  const choice1 = await page.locator(".ai-choice").textContent();
  check(choice1.includes("策略：新建文件夹并把文件移进去") && choice1.includes("3 轮"), "智能增强显示策略和含选择轮的轮数");
  // 改指令后旧计划立即作废、确认按钮禁用
  await page.fill(".ai-input", "把文件整理到 文档 文件夹");
  await page.waitForTimeout(60);
  check(
    (await page.locator(".ai-result").evaluate((el) => el.classList.contains("hidden"))) && (await page.locator(".ai-confirm").isDisabled()),
    "AI 修改指令后旧计划作废且确认按钮禁用",
  );
  // 重新生成后绕过 input 事件改值再点确认：执行前快照校验应拒绝
  await page.fill(".ai-input", "新建文件夹 工作");
  await page.click(".ai-generate");
  await page.waitForFunction(() => (document.querySelector(".ai-plan")?.textContent || "").includes("mkdir"));
  await page.evaluate(() => {
    document.querySelector(".ai-input").value = "把文件整理到 文档 文件夹";
  });
  await page.click(".ai-confirm");
  await page.waitForFunction(() => (document.querySelector(".ai-err")?.textContent || "").includes("指令已修改"));
  check(
    (await page.locator(".ai-confirm").isDisabled()) && (await page.locator(".ai-result").evaluate((el) => el.classList.contains("hidden"))),
    "AI 执行前校验快照不一致并拒绝执行",
  );
  await page.fill(".ai-input", "新建文件夹 工作");
  await page.click(".ai-generate");
  await page.waitForFunction(() => (document.querySelector(".ai-plan")?.textContent || "").includes("mkdir"));
  await page.click(".ai-confirm");
  await page.waitForFunction((k) => {
    const s = JSON.parse(localStorage.getItem(k));
    return (s.folders["C:\\Users\\你\\Desktop\\工作"] || []).some((f) => f.name === "工作" && f.is_dir);
  }, KEY);
  await page.waitForSelector(".ai-history-item.highlight");
  check((await page.locator(".ai-modal").count()) === 1, "确认执行后弹窗保持打开");
  check(
    (await page.locator(".ai-result").evaluate((el) => el.classList.contains("hidden"))) && (await page.locator(".ai-confirm").isDisabled()),
    "AI 执行成功后清空并隐藏旧计划",
  );
  const firstHistory = await page.locator(".ai-history-item").first().textContent();
  check(firstHistory.includes("已新建文件夹") && firstHistory.includes("可撤回"), "执行后最新操作记录可见并高亮");
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => document.querySelectorAll(".ai-modal").length === 0);

  await page.click('[data-act="ai-enhance"]');
  await page.waitForSelector(".ai-modal");
  await page.fill(".ai-input", "把文件整理到 文档 文件夹");
  await page.click(".ai-generate");
  await page.waitForFunction(() => (document.querySelector(".ai-plan")?.textContent || "").includes("move"));
  const plan2 = await page.locator(".ai-plan").textContent();
  check(plan2.includes('move "周报.docx" -> "文档"'), "智能增强生成 move 计划");
  check((await page.locator(".ai-choice").textContent()).includes("策略：按文件类型分类移动到对应子文件夹"), "智能增强显示 tidy 策略");
  await page.click(".ai-confirm");
  await page.waitForFunction((k) => {
    const s = JSON.parse(localStorage.getItem(k));
    return (s.folders["C:\\Users\\你\\Desktop\\工作\\文档"] || []).length >= 1;
  }, KEY);
  await page.waitForFunction(() => document.querySelectorAll(".ai-history-item").length === 2 && !!document.querySelector(".ai-history-item.highlight"));
  check((await page.locator(".ai-modal").count()) === 1, "第二次执行后弹窗仍保持打开");
  const afterAi = await page.evaluate((k) => {
    const s = JSON.parse(localStorage.getItem(k));
    const boxArr = s.folders["C:\\Users\\你\\Desktop\\工作"] || [];
    const docArr = s.folders["C:\\Users\\你\\Desktop\\工作\\文档"] || [];
    return { boxNames: boxArr.map((f) => f.name), docNames: docArr.map((f) => f.name), batch: s.batches[0] };
  }, KEY);
  check(afterAi.docNames.includes("周报.docx") && !afterAi.boxNames.includes("周报.docx"), "智能增强移动文件到 文档 文件夹");
  check(afterAi.batch.kind === "ai" && afterAi.batch.title.includes("智能增强"), "智能增强写入移动日志");

  // 5.4 AI 操作记录与撤回（弹窗保持打开）
  check((await page.locator(".ai-history-item").count()) === 2, "AI 操作记录显示 2 条");
  const historyText = await page.locator(".ai-history-list").textContent();
  check(historyText.includes("可撤回") && historyText.includes("把文件整理到 文档 文件夹"), "操作记录显示指令摘要和可撤回状态");
  check(historyText.includes("已移动"), "操作记录显示执行消息");
  await page.locator(".ai-history-item").first().locator("[data-history-undo]").click();
  await page.waitForFunction(
    (k) => {
      const s = JSON.parse(localStorage.getItem(k));
      const boxArr = s.folders["C:\\Users\\你\\Desktop\\工作"] || [];
      return boxArr.some((f) => f.name === "周报.docx") && s.aiHistory[0]?.undone === true;
    },
    KEY,
  );
  const afterUndoAi = await page.evaluate((k) => {
    const s = JSON.parse(localStorage.getItem(k));
    const boxArr = s.folders["C:\\Users\\你\\Desktop\\工作"] || [];
    return {
      boxNames: boxArr.map((f) => f.name),
      docFolder: Object.prototype.hasOwnProperty.call(s.folders, "C:\\Users\\你\\Desktop\\工作\\文档"),
      batch: s.batches.find((b) => b.kind === "ai"),
      entry: s.aiHistory[0],
    };
  }, KEY);
  check(afterUndoAi.boxNames.includes("周报.docx") && !afterUndoAi.boxNames.includes("文档"), "AI 撤回：文件还原并清理新建空文件夹");
  check(!afterUndoAi.docFolder, "AI 撤回：空文件夹从 mock 目录移除");
  check(!!afterUndoAi.batch.undone_at, "AI 撤回：移动日志标记已撤销");
  check(afterUndoAi.entry.undone && afterUndoAi.entry.undo_note.includes("已还原"), "AI 撤回：操作记录标记已撤回并写说明");
  await page.waitForFunction(() => {
    const first = document.querySelector(".ai-history-item");
    return !!first && first.textContent.includes("已撤回") && !first.querySelector("[data-history-undo]");
  });
  check(true, "AI 操作记录界面显示已撤回");
  await page.click('.ai-modal [data-v="cancel"]');
  await page.waitForFunction(() => document.querySelectorAll(".ai-modal").length === 0);

  // 5b. 重复项移到 _重复项 与自动归档确认
  await page.evaluate((k) => {
    const s = JSON.parse(localStorage.getItem(k));
    s.desktop.push({ name: "旅行照片 - 副本.jpg", is_dir: false, size: 2300 * 1024, modified: new Date().toISOString(), ext: "jpg" });
    localStorage.setItem(k, JSON.stringify(s));
  }, KEY);
  await page.click('.nav-item[data-tab="archive"]');
  await page.waitForSelector("#preview-btn");
  await page.click("#preview-btn");
  await page.waitForSelector("#dup-move-btn");
  const dupBtnText = await page.locator("#dup-move-btn").textContent();
  check(dupBtnText.includes("其余移到 _重复项（1 个）"), "归档预览把副本归为可能重复并提供移动按钮");
  await page.click("#dup-move-btn");
  await page.waitForSelector('.modal-box [data-v="1"]');
  check((await page.locator(".modal-box h3").textContent()) === "其余移到 _重复项", "移动重复项前弹出确认");
  await page.click('.modal-box [data-v="1"]');
  await page.waitForFunction((k) => (JSON.parse(localStorage.getItem(k)).folders["C:\\Users\\你\\Desktop\\_重复项"] || []).length > 0, KEY, { timeout: 5000 });
  await page.waitForFunction(() => !document.querySelector("#dup-move-btn"), null, { timeout: 5000 }).catch(() => {});
  const afterDup = await page.evaluate((k) => {
    const s = JSON.parse(localStorage.getItem(k));
    return {
      dup: (s.folders["C:\\Users\\你\\Desktop\\_重复项"] || []).map((f) => f.name),
      desktop: s.desktop.map((f) => f.name),
      batch: s.batches[0],
    };
  }, KEY);
  check(afterDup.dup.includes("旅行照片 - 副本.jpg") && !afterDup.desktop.includes("旅行照片 - 副本.jpg"), "重复副本移到 桌面\\_重复项，桌面不再有");
  check(afterDup.batch.kind === "duplicates" && afterDup.batch.items[0].status === "moved", "移动重复项写入移动日志");
  check(!(await page.locator("#dup-move-btn").count()), "移动后重复提示消失");
  await page.click("#app-toast .toast-act");
  await page.waitForFunction((k) => JSON.parse(localStorage.getItem(k)).desktop.some((f) => f.name === "旅行照片 - 副本.jpg"), KEY, { timeout: 5000 });
  const afterDupUndo = await page.evaluate((k) => {
    const s = JSON.parse(localStorage.getItem(k));
    return {
      batch: s.batches.find((b) => b.kind === "duplicates"),
      dup: (s.folders["C:\\Users\\你\\Desktop\\_重复项"] || []).map((f) => f.name),
    };
  }, KEY);
  check(!!afterDupUndo.batch.undone_at && !afterDupUndo.dup.includes("旅行照片 - 副本.jpg"), "撤销重复项移动：副本回到桌面");

  // 自动归档确认条：忽略
  const mkPending = (name, size) => ({
    src: "C:\\Users\\你\\Desktop\\" + name,
    dst: "C:\\Users\\你\\Desktop\\整理\\文档\\" + name,
    name,
    category: "文档",
    size,
    modified: new Date().toISOString(),
    age_days: 0,
    renamed: false,
    from_public: false,
    source_dir: "C:\\Users\\你\\Desktop",
    overwrite: false,
    conflict_skip: false,
  });
  await page.evaluate(
    ({ k, items }) => {
      const s = JSON.parse(localStorage.getItem(k));
      s.pendingAutoArchive = items;
      localStorage.setItem(k, JSON.stringify(s));
    },
    { k: KEY, items: [mkPending("会议纪要.docx", 24576), mkPending("预算表.xlsx", 18432)] },
  );
  await page.reload();
  await page.waitForSelector("#auto-pending-bar:not(.hidden)");
  check((await page.locator("#auto-pending-text").textContent()).includes("2 个文件等待自动归档"), "自动归档待确认提示条显示文件数");
  await page.click("#auto-pending-skip");
  await page.waitForFunction(() => document.querySelector("#auto-pending-bar")?.classList.contains("hidden"), null, { timeout: 5000 });
  check((await page.evaluate((k) => JSON.parse(localStorage.getItem(k)).pendingAutoArchive.length, KEY)) === 0, "忽略后清空待确认项");

  // 自动归档确认条：执行
  await page.evaluate(
    ({ k, items }) => {
      const s = JSON.parse(localStorage.getItem(k));
      s.pendingAutoArchive = items;
      localStorage.setItem(k, JSON.stringify(s));
    },
    { k: KEY, items: [mkPending("预算表.xlsx", 18432)] },
  );
  await page.reload();
  await page.waitForSelector("#auto-pending-bar:not(.hidden)");
  await page.click("#auto-pending-go");
  await page.waitForFunction((k) => JSON.parse(localStorage.getItem(k)).pendingAutoArchive.length === 0, KEY, { timeout: 5000 });
  const afterConfirm = await page.evaluate((k) => {
    const s = JSON.parse(localStorage.getItem(k));
    return {
      doc: (s.folders["C:\\Users\\你\\Desktop\\整理\\文档"] || []).map((f) => f.name),
      desktop: s.desktop.map((f) => f.name),
      batch: s.batches[0],
      hidden: document.querySelector("#auto-pending-bar")?.classList.contains("hidden"),
    };
  }, KEY);
  check(afterConfirm.doc.includes("预算表.xlsx") && !afterConfirm.desktop.includes("预算表.xlsx"), "确认后按规则移动文件");
  check(afterConfirm.batch.kind === "archive" && afterConfirm.batch.items[0].status === "moved", "确认自动归档写入移动日志");
  check(afterConfirm.hidden === true, "确认后提示条隐藏");

  // 6. 设置窗口
  const settings = await ctx.newPage();
  attach(settings, "settings");
  await settings.goto(`${BASE}/?view=settings`);
  await settings.waitForSelector(".panel");
  check((await settings.locator("#hk-toggle").inputValue()) === "Ctrl+Alt+D", "默认热键 Ctrl+Alt+D");
  await settings.fill("#hk-toggle", "");
  await settings.click("#save-hotkeys");
  await settings.waitForTimeout(100);
  const hotkeyToast = (await settings.locator("#app-toast").textContent()) || "";
  check(hotkeyToast.includes("热键不能为空"), "空热键提示与 Rust 一致");
  check((await settings.evaluate((k) => JSON.parse(localStorage.getItem(k)).settings.hotkey_toggle_all, KEY)) === "Ctrl+Alt+D", "空热键不覆盖默认热键");
  await settings.fill("#hk-toggle", "Ctrl+Alt+D");

  // 重名处理与自动归档设置
  check((await settings.locator("#conflict-seg .seg-btn.on").textContent()) === "保留两者", "默认重名处理是保留两者");
  await settings.click('[data-conflict="skip"]');
  await settings.waitForFunction((k) => JSON.parse(localStorage.getItem(k)).settings.conflict_policy === "skip", KEY);
  check(true, "重名处理可切换为跳过");
  await settings.click('[data-conflict="rename"]');
  await settings.waitForFunction((k) => JSON.parse(localStorage.getItem(k)).settings.conflict_policy === "rename", KEY);
  check(!(await settings.locator("#set-auto-archive").isChecked()), "自动归档默认关闭");
  check((await settings.locator("#set-auto-archive-time").inputValue()) === "21:00", "自动归档默认时间 21:00");
  await settings.locator("#set-auto-archive").check();
  await settings.waitForFunction((k) => JSON.parse(localStorage.getItem(k)).settings.auto_archive_enabled === true, KEY);
  check(true, "自动归档开关保存");
  await settings.fill("#set-auto-archive-time", "22:30");
  await settings.waitForFunction((k) => JSON.parse(localStorage.getItem(k)).settings.auto_archive_time === "22:30", KEY);
  check(true, "自动归档时间保存");
  await settings.locator("#set-auto-archive").uncheck();
  await settings.waitForFunction((k) => JSON.parse(localStorage.getItem(k)).settings.auto_archive_enabled === false, KEY);
  check(true, "自动归档可以关闭");

  // 自动归档前确认、每日检查与布局方案
  check(!(await settings.locator("#set-auto-archive-preview").isChecked()), "自动归档前确认默认关闭");
  await settings.locator("#set-auto-archive-preview").check();
  await settings.waitForFunction((k) => JSON.parse(localStorage.getItem(k)).settings.auto_archive_preview === true, KEY);
  check(true, "自动归档前确认开关保存");
  await settings.locator("#set-auto-archive-preview").uncheck();
  await settings.waitForFunction((k) => JSON.parse(localStorage.getItem(k)).settings.auto_archive_preview === false, KEY);
  check(await settings.locator("#set-broken-check").isChecked(), "每日检查失效快捷方式默认开启");
  await settings.locator("#set-broken-check").uncheck();
  await settings.waitForFunction((k) => JSON.parse(localStorage.getItem(k)).settings.broken_check_daily === false, KEY);
  await settings.locator("#set-broken-check").check();
  await settings.waitForFunction((k) => JSON.parse(localStorage.getItem(k)).settings.broken_check_daily === true, KEY);
  check(true, "每日检查开关保存");

  await settings.evaluate((k) => {
    const s = JSON.parse(localStorage.getItem(k));
    s.boxes[0].window = { x: 100, y: 120, w: 280, h: 320, monitor: "", scale: 1 };
    s.boxes[1].window = { x: 420, y: 120, w: 280, h: 320, monitor: "", scale: 1 };
    localStorage.setItem(k, JSON.stringify(s));
  }, KEY);
  await settings.fill("#layout-new-name", "工作");
  await settings.click("#save-layout");
  await settings.waitForSelector(".layout-row");
  const savedLayout = await settings.evaluate((k) => JSON.parse(localStorage.getItem(k)).settings.layouts, KEY);
  check(savedLayout.length === 1 && savedLayout[0].name === "工作" && savedLayout[0].boxes.length === 2, "保存当前摆放为布局方案");
  check((await settings.locator(".layout-row .muted-line").textContent()).includes("2 个盒子"), "布局列表显示盒子数量");
  check((await settings.locator(".layout-row .layout-name").inputValue()) === "工作", "布局列表显示方案名");
  await settings.fill('[data-layout-name="0"]', "演示");
  await settings.press('[data-layout-name="0"]', "Tab");
  await settings.waitForFunction((k) => JSON.parse(localStorage.getItem(k)).settings.layouts[0].name === "演示", KEY, { timeout: 5000 });
  await settings.waitForFunction(() => document.querySelector(".layout-row .layout-name")?.value === "演示", null, { timeout: 5000 }).catch(() => {});
  check((await settings.locator(".layout-row .layout-name").inputValue()) === "演示", "布局可以改名");
  await settings.evaluate((k) => {
    const s = JSON.parse(localStorage.getItem(k));
    s.boxes[0].window = { x: 0, y: 0, w: 200, h: 200, monitor: "", scale: 1 };
    localStorage.setItem(k, JSON.stringify(s));
  }, KEY);
  await settings.click('[data-layout-apply="0"]');
  await settings.waitForFunction((k) => JSON.parse(localStorage.getItem(k)).boxes[0].window.x === 100, KEY, { timeout: 5000 });
  const appliedWin = await settings.evaluate((k) => JSON.parse(localStorage.getItem(k)).boxes[0].window, KEY);
  check(appliedWin.x === 100 && appliedWin.y === 120 && appliedWin.w === 280 && appliedWin.h === 320, "套用布局：盒子回到保存的位置和尺寸");
  check((await settings.locator("#app-toast").textContent()).includes("已按「演示」归位 2 个盒子"), "套用布局后有提示");
  await settings.click('[data-layout-del="0"]');
  await settings.waitForSelector('.modal-box [data-v="1"]');
  await settings.click('.modal-box [data-v="1"]');
  await settings.waitForFunction((k) => JSON.parse(localStorage.getItem(k)).settings.layouts.length === 0, KEY, { timeout: 5000 });
  await settings.waitForFunction(() => !document.querySelector(".layout-row"), null, { timeout: 5000 }).catch(() => {});
  check((await settings.locator(".layout-row").count()) === 0, "删除布局后列表清空");

  // 智能增强设置：三档模式保存
  await settings.click('.nav-item[data-tab="ai"]');
  await settings.waitForSelector("#ai-mode-seg");
  check((await settings.locator("#save-ai").textContent()) === "保存设置", "AI 设置页保存按钮叫「保存设置」");
  const aiPanelText = await settings.locator("#content").textContent();
  check(aiPanelText.includes("启用") && aiPanelText.includes("不读图片") && aiPanelText.includes("备份和导出时不带密钥"), "AI 设置页保留必要说明");
  check((await settings.locator("#ai-mode-seg .seg-btn.on").textContent()) === "标准", "智能增强默认标准模式");
  // 未保存的接口草稿不应因模式点击保存重绘而丢失
  await settings.fill("#ai-base", "https://api.example.com/v1");
  await settings.fill("#ai-model", "draft-model");
  await settings.fill("#ai-key", "draft-key");
  await settings.click('[data-ai-mode="precise"]');
  await settings.waitForFunction((k) => JSON.parse(localStorage.getItem(k)).settings.ai.mode === "precise", KEY);
  await settings.waitForTimeout(80);
  const modeToast = (await settings.locator("#app-toast").textContent()) || "";
  check(modeToast.includes("模式已保存") && (await settings.locator("#ai-mode-seg .seg-btn.on").textContent()) === "精准", "AI 模式点击立即保存并提示");
  check(
    (await settings.locator("#ai-base").inputValue()) === "https://api.example.com/v1" &&
      (await settings.locator("#ai-model").inputValue()) === "draft-model" &&
      (await settings.locator("#ai-key").inputValue()) === "draft-key",
    "AI 模式保存重绘后保留未保存的接口草稿",
  );
  await settings.click('.nav-item[data-tab="general"]');
  await settings.waitForSelector("#hk-toggle");
  await settings.click('.nav-item[data-tab="ai"]');
  await settings.waitForSelector("#ai-mode-seg");
  check(
    (await settings.locator("#ai-mode-seg .seg-btn.on").textContent()) === "精准" &&
      (await settings.locator("#ai-base").inputValue()) === "https://api.example.com/v1" &&
      (await settings.evaluate((k) => JSON.parse(localStorage.getItem(k)).settings.ai.mode, KEY)) === "precise",
    "AI 模式即时保存后切换页签仍保持",
  );
  await settings.fill("#ai-base", "");
  await settings.fill("#ai-model", "");
  await settings.fill("#ai-key", "");
  await settings.click("#save-ai");
  await settings.waitForTimeout(120);
  await settings.click('[data-ai-mode="standard"]');
  await settings.waitForFunction((k) => JSON.parse(localStorage.getItem(k)).settings.ai.mode === "standard", KEY);
  check(true, "智能增强切回标准模式并即时保存");
  await settings.waitForTimeout(120);
  // mock 自定义接口校验与 Rust 文案一致
  await settings.fill("#ai-base", "https://api.example.com/v1");
  await settings.fill("#ai-model", "");
  await settings.fill("#ai-key", "");
  await settings.click("#save-ai");
  await settings.waitForTimeout(100);
  let aiErrToast = (await settings.locator("#app-toast").textContent()) || "";
  check(aiErrToast.includes("自定义接口地址时必须填写自己的 API 密钥"), "自定义接口缺密钥被拒绝（mock 对齐 Rust）");
  check((await settings.evaluate((k) => JSON.parse(localStorage.getItem(k)).settings.ai.base_url, KEY)) === "", "缺密钥时未写入接口地址");
  await settings.fill("#ai-key", "some-key");
  await settings.click("#save-ai");
  await settings.waitForTimeout(100);
  aiErrToast = (await settings.locator("#app-toast").textContent()) || "";
  check(aiErrToast.includes("自定义接口地址时请填写模型名"), "自定义接口缺模型被拒绝（mock 对齐 Rust）");
  check((await settings.evaluate((k) => JSON.parse(localStorage.getItem(k)).settings.ai.base_url, KEY)) === "", "缺模型时未写入接口地址");
  await settings.fill("#ai-base", "");
  await settings.fill("#ai-key", "");
  await settings.click("#save-ai");
  await settings.waitForTimeout(120);
  await settings.fill("#ai-base", "http://example.com/v1");
  await settings.click("#save-ai");
  await settings.waitForTimeout(100);
  const baseErrToast = (await settings.locator("#app-toast").textContent()) || "";
  check(baseErrToast.includes("接口地址需使用 https://"), "设置页拒绝非 https 接口地址");
  const badBaseSaved = await settings.evaluate((k) => JSON.parse(localStorage.getItem(k)).settings.ai.base_url, KEY);
  check(badBaseSaved === "", "非法接口地址没有写入设置");
  await settings.fill("#ai-base", "");
  await settings.click("#save-ai");
  await settings.waitForTimeout(100);

  await settings.click('.nav-item[data-tab="appearance"]');
  await settings.waitForSelector("#theme-seg");
  await settings.click('[data-theme="dark"]');
  await settings.waitForTimeout(200);
  check((await settings.evaluate(() => document.documentElement.dataset.theme)) === "dark", "切换深色主题");
  await settings.click('[data-theme="light"]');
  await settings.waitForTimeout(200);
  await settings.click('[data-box-view="grid"]');
  await settings.waitForTimeout(200);
  const boxView = await settings.evaluate((k) => JSON.parse(localStorage.getItem(k)).settings.box_view, KEY);
  check(boxView === "grid", "切换盒子内网格显示");
  await settings.click('[data-box-view="list"]');
  await settings.waitForTimeout(150);

  await settings.click('.nav-item[data-tab="data"]');
  await settings.waitForSelector(".usage-grid");
  check((await settings.locator(".path-list code").first().textContent()).includes("桌面整理"), "数据页显示数据路径");
  check((await settings.locator(".usage-grid").textContent()).includes("分区盒子"), "数据页显示盒子数量");
  await settings.click("#backup-now");
  await settings.waitForTimeout(2700);
  await settings.screenshot({ path: join(ROOT, "docs", "screenshots", "04-settings-data.png") });

  await settings.click('.nav-item[data-tab="about"]');
  await settings.waitForSelector(".qr-row img");
  await settings
    .waitForFunction(
      () => Array.from(document.querySelectorAll(".qr-row img")).every((i) => i.complete && i.naturalWidth > 0),
      { timeout: 5000 },
    )
    .catch(() => {});
  const imgOk = await settings.evaluate(() => Array.from(document.querySelectorAll(".qr-row img")).every((i) => i.complete && i.naturalWidth > 0));
  check(imgOk, "关于页收款码加载");
  check((await settings.locator(".log-item").count()) >= 1, "关于页有更新日志");
  const works = await settings.locator(".link-row button").allTextContents();
  check(works.some((w) => w.includes("便签贴")) && works.some((w) => w.includes("北风")), "关于页列出其他作品");

  // 7. 控制台错误
  check(errors.length === 0, `页面无报错${errors.length ? "：" + errors.slice(0, 5).join(" | ") : ""}`);
} catch (e) {
  fail(String(e && e.stack ? e.stack : e));
} finally {
  if (browser) await browser.close();
  try {
    if (process.platform !== "win32" && server.pid) process.kill(-server.pid, "SIGTERM");
    else server.kill();
  } catch {
    server.kill();
  }
}

console.log(failed ? `\n${failed} 项未通过` : "\n全部通过");
process.exit(failed ? 1 : 0);
