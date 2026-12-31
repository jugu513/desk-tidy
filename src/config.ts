export const APP_NAME = "桌面整理";
export const APP_VERSION = "0.1.0";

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
    version: "0.1.0",
    date: "2027-01-01",
    items: [
      "桌面分区盒子：半透明圆角窗口，可拖动缩放、置顶、锁定位置、记住位置和颜色；双击盒子里的文件直接打开",
      "把桌面文件拖到盒子上，移动到对应文件夹，写入移动日志",
      "一键归档：按扩展名、修改时间和文件名条件整理桌面，执行前先预览，可加额外来源目录",
      "分类规则可加条件：文件名关键词、正则、大小范围（MB）、修改时间超过 N 天",
      "目标重名可选保留两者（默认）、跳过或覆盖目标，覆盖会在预览里标出",
      "检查失效快捷方式：列出指向已不存在目标的 .lnk / .url，一键移到桌面 _失效快捷方式 文件夹，可撤销",
      "可选每天定时自动归档（默认关闭），到点按当前规则执行一次，写入移动日志",
      "移动日志：逐批撤销，把文件移回原位，原位置被占用时跳过并说明",
      "AI 智能增强：选一个分区盒子输入整理指令，生成 DSL 计划（新建文件夹、重命名、移动到子文件夹）并复核授权，确认后执行；三档模式，默认内置讯飞星火 lite，可换自己的接口；只整理盒子内文件，移动和重命名写入移动日志可撤销",
      "AI 智能增强操作留痕与撤回：严格选择 folder / rename / tidy 策略，输出不合要求会轮询重试并校验计划；每次执行写入 ai-history.json，可在操作记录里一键撤回移动/重命名并清理新建的空文件夹",
      "托盘菜单、全局热键 Ctrl+Alt+D、开机自启、每日备份、导出导入、主题",
    ],
  },
];
