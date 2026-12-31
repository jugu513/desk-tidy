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
    date: "2026-12-31",
    items: [
      "桌面分区盒子：半透明圆角窗口，可拖动缩放、置顶、记住位置和颜色",
      "把桌面文件拖到盒子上，移动到对应文件夹，写入移动日志",
      "一键归档：按扩展名和修改时间整理桌面，执行前先预览",
      "移动日志：逐批撤销，把文件移回原位，原位置被占用时跳过并说明",
      "托盘菜单、全局热键 Ctrl+Alt+D、开机自启、每日备份、导出导入、主题",
    ],
  },
];
