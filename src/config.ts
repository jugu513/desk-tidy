export const APP_NAME = "桌面整理";
export const APP_VERSION = "0.1.2";

export const AI_BASE_URL_ERROR = "接口地址需使用 https://（本机调试可用 http://localhost 或 http://127.0.0.1）";

export function validAiBaseUrl(raw: string): boolean {
  const url = raw.trim();
  if (!url) return true;
  if (/^https:\/\//.test(url)) return true;
  return /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(url);
}

export const GITHUB_REPO = "jugu513/desk-tidy";
export const RELEASES_API = `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`;
export const RELEASES_PAGE = `https://github.com/${GITHUB_REPO}/releases`;

export const OTHER_WORKS: { name: string; url: string }[] = [
  { name: "便签贴 · 桌面便签", url: "https://github.com/jugu513/desk-notes" },
  { name: "桌面日程", url: "https://github.com/jugu513/desk-calendar" },
  { name: "北风 · 离线阅读器", url: "https://github.com/jugu513/beifeng-reader" },
  { name: "纸鸢 · 离线阅读器", url: "https://github.com/jugu513/Paper-Kites" },
  { name: "微信读书个人版", url: "https://github.com/jugu513/weread-personal" },
];

export const CHANGELOG: { version: string; date: string; items: string[] }[] = [
  {
    version: "0.1.2",
    date: "2027-01-08",
    items: [
      "管理窗口支持键盘操作：J / K 移动选中、Enter 显示盒子、E 编辑、Del 删除（带确认）",
      "界面细节打磨",
    ],
  },
  {
    version: "0.1.2",
    date: "2027-01-02",
    items: [
      "归档页用一句话回读当前规则（来源、分类方式、目标目录、只移动不删除）",
      "归档预览显示每个文件的命中原因，并汇总将移动数量与总大小",
      "归档完成、拖入盒子后右下角提示可一键「撤销」，托盘与移动日志仍可逐批撤销",
    ],
  },
  {
    version: "0.1.0",
    date: "2027-01-01",
    items: [
      "修复打包版打开后提示无法访问 localhost 的问题（发布构建启用内嵌前端资源）",
      "桌面分区盒子：半透明圆角窗口，可拖动缩放、置顶、锁定位置、记住位置和颜色；双击盒子里的文件直接打开",
      "把桌面文件拖到盒子上，移动到对应文件夹，写入移动日志",
      "归档：按扩展名、修改时间和文件名条件整理桌面，执行前先预览，可加额外来源目录",
      "分类规则可加条件：文件名关键词、正则、大小范围（MB）、修改时间超过 N 天",
      "目标重名可选保留两者（默认）、跳过或覆盖目标，覆盖会在预览里标出",
      "检查失效快捷方式：列出指向已不存在目标的 .lnk / .url，移到桌面 _失效快捷方式 文件夹，可撤销",
      "可选每天定时自动归档（默认关闭），到点按当前规则执行一次，写入移动日志",
      "移动日志：逐批撤销，把文件移回原位，原位置被占用时跳过并说明",
      "智能增强：选一个分区盒子输入整理指令，生成 DSL 计划（新建文件夹、重命名、移动到子文件夹）并复核授权，确认后执行；三档模式，默认内置讯飞星火 lite，可换自己的接口；只整理盒子内文件，移动和重命名写入移动日志可撤销",
      "智能增强操作留痕与撤回：只从 folder / rename / tidy 里选一种策略，输出不合要求会轮询重试并校验计划；每次执行写入 ai-history.json，可在操作记录里撤回移动/重命名并清理新建的空文件夹",
      "托盘菜单、全局热键 Ctrl+Alt+D、开机自启、每日备份、导出导入、主题",
      "智能增强安全加固：内置密钥只发给内置接口，自定义接口地址必须填写自己的密钥和模型；接口地址只允许 https://（本机调试可用 http://localhost 或 http://127.0.0.1）；盒子名称、文件清单和整理指令等用户数据用 <data> 包裹并转义结束标签，提示词声明只作为待处理内容",
      "智能增强体验与留痕：执行成功后弹窗保持打开并刷新、滚动高亮最新操作记录，支持 Esc 关闭和焦点还原；轮数计入策略选择尝试；重复撤回返回明确错误；不可撤回记录显示说明",
      "界面统一与文案精修：统一字体、字号、圆角、控件、弹窗和操作记录样式，去掉多余装饰；文案更简短平实，复核标签改为「检查通过 / 需确认」，策略显示为「策略：xxx · N 轮」",
      "修复审查发现的缺陷：AI 计划与指令快照绑定（改指令即作废旧计划）、归档预览冲突跳过项不可选并修正全选与计数、盒子小窗菜单自适应窄宽度、AI 模式点击即保存、弹窗焦点陷阱与标题关联、归档规则与盒子名称校验（含 Windows 保留名）、设置保存串行化、更新检查超时与下载地址校验、长文本截断、mock 与 Rust 校验对齐",
    ],
  },
];
