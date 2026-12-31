#!/usr/bin/env node
// 浏览器 mock 交互测试：先 npm run build，再跑本脚本。
import { spawn } from "node:child_process";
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
  check((await page.locator(".box-item").count()) === 2, "管理窗口显示 2 个示例盒子");
  check((await page.locator(".box-item strong").first().textContent()) === "工作", "第一个盒子名称是 工作");
  check((await page.locator(".box-item .box-path").first().textContent()).includes("Desktop\\工作"), "盒子显示文件夹路径");

  // 新建盒子
  await page.click('.side-foot [data-act="new-box"]');
  await page.waitForSelector(".modal-form");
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
  check((await page.locator("#rule-table tbody tr").count()) === 6, "归档规则有 6 个分类");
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

  // 5. 管理窗口截图（盒子页）
  await page.click('.nav-item[data-tab="boxes"]');
  await page.waitForSelector(".box-item");
  await page.waitForTimeout(2700);
  await page.screenshot({ path: join(ROOT, "docs", "screenshots", "01-manager.png") });

  // 6. 设置窗口
  const settings = await ctx.newPage();
  attach(settings, "settings");
  await settings.goto(`${BASE}/?view=settings`);
  await settings.waitForSelector(".panel");
  check((await settings.locator("#hk-toggle").inputValue()) === "Ctrl+Alt+D", "默认热键 Ctrl+Alt+D");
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
