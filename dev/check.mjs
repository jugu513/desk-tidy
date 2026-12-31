#!/usr/bin/env node
// 自检：版本一致、文件齐全、文档口径。零依赖，离线可跑。
import { readFileSync, existsSync, statSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let failed = 0;
const ok = (msg) => console.log(`  ok  ${msg}`);
const bad = (msg) => {
  failed++;
  console.error(`FAIL  ${msg}`);
};
const check = (cond, msg) => (cond ? ok(msg) : bad(msg));

function read(rel) {
  return readFileSync(join(root, rel), "utf8");
}

// 版本号一致
const pkg = JSON.parse(read("package.json"));
const conf = JSON.parse(read("src-tauri/tauri.conf.json"));
const cargo = read("src-tauri/Cargo.toml");
const cargoVer = (cargo.match(/^version\s*=\s*"([^"]+)"/m) || [])[1];
const configTs = read("src/config.ts");
const configVer = (configTs.match(/APP_VERSION\s*=\s*"([^"]+)"/) || [])[1];
check(pkg.version === conf.version && conf.version === cargoVer && cargoVer === configVer, `版本号一致 ${pkg.version}`);

// 必备文件
const files = [
  "index.html",
  "src/main.ts",
  "src/box.ts",
  "src/manager.ts",
  "src/settings.ts",
  "src/mock.ts",
  "src/api.ts",
  "src-tauri/src/lib.rs",
  "src-tauri/src/store.rs",
  "src-tauri/src/ai.rs",
  "src-tauri/src/dsl.rs",
  "src-tauri/src/archive.rs",
  "src-tauri/src/mover.rs",
  "src-tauri/tauri.conf.json",
  "src-tauri/capabilities/default.json",
  "src-tauri/icons/icon.ico",
  "src-tauri/icons/icon.png",
  "src-tauri/icons/32x32.png",
  "src-tauri/icons/128x128.png",
  "src-tauri/icons/256x256.png",
  "src-tauri/icons/512x512.png",
  "README.md",
  "README.en.md",
  "LICENSE",
  "docs/FAQ.md",
  "assets/support-wechat.png",
  "assets/support-alipay.jpg",
  "THIRD-PARTY-NOTICES.md",
  "dev/make_icons.py",
  "dev/package.py",
  "dev/ui-test.mjs",
];
for (const f of files) check(existsSync(join(root, f)) && statSync(join(root, f)).size > 0, `文件存在 ${f}`);

// 截图（ui-test 生成）
for (const f of ["docs/screenshots/01-manager.png", "docs/screenshots/02-archive.png", "docs/screenshots/03-box.png", "docs/screenshots/04-settings-data.png"]) {
  check(existsSync(join(root, f)) && statSync(join(root, f)).size > 0, `截图存在 ${f}`);
}

// README 结构
const readme = read("README.md");
for (const h of ["## 下载", "## 功能", "## 怎么用", "## 数据在哪里", "## 求打赏", "## 开发", "## 许可"]) {
  check(readme.includes(h), `README 有 ${h}`);
}
const readmeEn = read("README.en.md");
for (const h of ["## Download", "## Features", "## How", "## Data", "## Tip jar", "## License"]) {
  check(readmeEn.includes(h), `README.en 有 ${h}`);
}
check(
  readme.includes("自动归档") && readme.includes("失效快捷方式") && readme.includes("重名"),
  "README 写清自动归档、失效快捷方式和重名处理",
);
check(/auto archive/i.test(readmeEn) && /broken shortcut/i.test(readmeEn) && /name clash/i.test(readmeEn), "README.en 写清新功能");
check(read("src/mock.ts").includes('case "find_broken_shortcuts"'), "mock 提供失效快捷方式示例");

// 下载地址与包名
const zipName = `DeskTidy_${conf.version}_win64_portable.zip`;
check(readme.includes(`https://github.com/jugu513/desk-tidy/releases/latest/download/${zipName}`), `README 下载链接 ${zipName}`);
check(read("dev/package.py").includes("DeskTidy_") && read("dev/package.py").includes('top = "桌面整理"'), "打包脚本：zip 名和顶层目录");

// 求打赏文案只出现固定两句
check(readme.includes("如果它帮到你，可以请我喝杯奶茶。"), "README 打赏文案");
check(readmeEn.includes("If it helps, you can buy me a milk tea."), "README.en 打赏文案");
check(readme.includes("support-wechat.png") && readme.includes("support-alipay.jpg"), "README 两张收款码");
check(!/支持作者|赞助|捐赠/.test(readme), "README 不出现「支持作者 / 赞助 / 捐赠」");

// 对外文档不提程序副本
for (const f of ["README.md", "README.en.md", "docs/FAQ.md"]) {
  const t = read(f);
  check(!/程序副本|备份程序本体|Programs\\桌面整理|Programs\/桌面整理/.test(t), `${f} 不提程序副本`);
}

// 项目身份
check(conf.identifier === "com.desktidy.app", "identifier 固定");
check(conf.bundle.active === false, "bundle.active = false（绿色 exe）");
check(conf.productName === "桌面整理", "productName 是 桌面整理");
check(configTs.includes('GITHUB_REPO = "jugu513/desk-tidy"'), "GITHUB_REPO");
for (const url of [
  "https://github.com/jugu513/desk-notes",
  "https://github.com/jugu513/desk-calendar",
  "https://github.com/jugu513/beifeng-reader",
  "https://github.com/jugu513/Paper-Kites",
  "https://github.com/jugu513/weread-personal",
]) {
  check(configTs.includes(url), `其他作品 ${url}`);
}
check(!/AI 对话|内置模型/.test(readme), "README 不写 AI 对话 / 内置模型");
check(readme.includes("AI 智能增强") && readme.includes("星火"), "README 写明 AI 智能增强与内置星火");
const faq = read("docs/FAQ.md");
check(faq.includes("AI 智能增强") && faq.includes("星火"), "FAQ 写明 AI 智能增强与内置星火");
const aiRs = read("src-tauri/src/ai.rs");
const dslRs = read("src-tauri/src/dsl.rs");
const libRs = read("src-tauri/src/lib.rs");
check(aiRs.includes("spark-api-open.xf-yun.com") && aiRs.includes("BUILTIN_KEY_BYTES"), "AI 智能增强内置接口是星火且带内置密钥");
check(aiRs.includes("plan_with") && aiRs.includes("valid_mode") && aiRs.includes("mode_label"), "AI 智能增强有生成 / 复核 / 三档模式");
check(dslRs.includes("mkdir") && dslRs.includes("rename") && dslRs.includes("move"), "dsl.rs 支持 mkdir / rename / move");
check(libRs.includes("mod ai;") && libRs.includes("mod dsl;"), "lib.rs 注册 ai / dsl 模块");
check(read("src/mock.ts").includes('case "ai_plan_tidy"') && read("src/mock.ts").includes('case "ai_apply_tidy"'), "mock 提供 AI 智能增强接口");
check(read("src/manager.ts").includes('data-act="ai-enhance"') && read("src/settings.ts").includes('data-tab="ai"'), "前端有 AI 智能增强入口和设置页");
check(aiRs.includes("choose_with") && aiRs.includes("plan_with_validate") && aiRs.includes("run_choose") && aiRs.includes("run_plan_checked"), "AI 智能增强有严格策略选择与校验轮询");
check(read("src-tauri/src/commands.rs").includes("ai_history_list") && read("src-tauri/src/commands.rs").includes("ai_history_undo"), "命令提供操作记录与撤回");
check(read("src-tauri/src/store.rs").includes("ai-history.json") && read("src-tauri/src/store.rs").includes("mark_ai_history_undone"), "Store 持久化 ai-history.json");
check(read("src/mock.ts").includes('case "ai_history_list"') && read("src/mock.ts").includes('case "ai_history_undo"'), "mock 提供操作记录与撤回");
check(read("src/manager.ts").includes("aiHistoryList") && read("src/manager.ts").includes("aiHistoryUndo") && read("src/manager.ts").includes("操作记录"), "前端有操作记录区与撤回");
check(readme.includes("留痕") && readme.includes("撤回") && readme.includes("操作记录") && readme.includes("ai-history.json"), "README 写清操作留痕、撤回与操作记录");
check(faq.includes("操作记录") && faq.includes("撤回") && faq.includes("轮询"), "FAQ 写清操作记录撤回与轮询重试");

// 安全口径：不提供删除文件
const managerTs = read("src/manager.ts");
const boxTs = read("src/box.ts");
const allFe = managerTs + boxTs + read("src/settings.ts");
check(!/deleteFile|remove_file.*desktop|删除文件/.test(allFe.replace(/不删除文件/g, "")), "前端没有删除文件功能");
check(/只移动|不删除/.test(managerTs), "管理窗口写明只移动不删除");

// 脚本语法
for (const f of ["dev/check.mjs", "dev/ui-test.mjs"]) {
  const r = spawnSync(process.execPath, ["--check", join(root, f)], { encoding: "utf8" });
  check(r.status === 0, `node --check ${f}`);
}

if (failed) {
  console.error(`\n${failed} 项未通过`);
  process.exit(1);
}
console.log("\n全部通过");
