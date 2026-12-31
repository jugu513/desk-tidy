# 桌面整理

把乱糟糟的桌面按规则收好，全程可以撤销。Windows 绿色 exe，双击直接用，不用安装。只移动文件，不删除文件。

![管理窗口](docs/screenshots/01-manager.png)

![归档预览](docs/screenshots/02-archive.png)

![桌面盒子](docs/screenshots/03-box.png)

## 下载

| 版本 | 文件 | 怎么用 |
|---|---|---|
| 最新版 | [DeskTidy_0.1.0_win64_portable.zip](https://github.com/jugu513/desk-tidy/releases/latest/download/DeskTidy_0.1.0_win64_portable.zip) | 解压，双击 `DeskTidy.exe` |

系统要求：Windows 10 / 11。Win11 自带 WebView2，Win10 多数已有；缺失时会提示安装。

## 功能

- 分区盒子：桌面上的半透明圆角分区，可拖动、缩放、置顶、隐藏，记住位置、尺寸、透明度和颜色
- 盒子里显示对应文件夹的文件名和数量，可刷新、可打开文件夹；删盒子不删文件
- 把桌面文件拖到盒子上，移动到该盒子对应的文件夹；默认先弹确认，移动写入移动日志，可撤销
- 一键归档：按扩展名（文档 / 图片 / 压缩包 / 安装包 / 音视频 / 其他）和修改时间（默认超过 30 天）整理桌面，分类名和目标文件夹都能改
- 执行归档前先预览：列出每个文件的来源、分类和目标位置，可勾选；目标重名自动加 `(1)(2)`，不覆盖
- 移动日志：每一批移动都有记录，「撤销上一批」或逐批撤销，把文件移回原位；原位置被占用时跳过并说明
- 只处理桌面和公共桌面里的文件，包括 `.lnk` 和 `.url` 快捷方式，跳过 `desktop.ini` 等系统文件和文件夹
- 托盘菜单：显示 / 隐藏全部盒子、管理、归档、设置、退出
- 全局热键 `Ctrl+Alt+D`：显示 / 隐藏全部盒子，可在设置里改
- 主题浅色 / 深色 / 跟随系统；开机自启（启动文件夹快捷方式，不写注册表）；每日备份保留 10 份；导出 / 导入 zip；数据目录可改

## 怎么用

1. 解压后双击 `DeskTidy.exe`。托盘会出现图标，右键可以打开管理窗口、归档、设置。
2. 管理窗口 →「分区盒子」→「新建盒子」：填名称、选颜色，文件夹留空就建在 `桌面\名称`。桌面上会出现一个半透明盒子。
3. 把桌面上的文件拖到盒子上，确认后文件移动到盒子对应的文件夹，盒子里马上能看到。
4. 「一键归档」：先看规则，点「预览将移动的文件」，确认清单后点「执行归档」。
5. 移错了就到「移动日志」里点「撤销」，文件回到原来的位置。
6. 设置 → 通用：开机自启、拖入前确认、全局热键；设置 → 数据：备份、导出、导入、改数据目录、卸载。

## 数据在哪里

默认在 `C:\Users\<用户名>\AppData\Roaming\桌面整理\`：

```text
桌面整理\
  boxes.json        分区盒子：名称、颜色、文件夹、透明度、窗口位置
  archive.json      归档规则
  moves.json        移动日志
  backups\          每日自动备份 zip，保留最近 10 份
  settings.json     设置
  logs\             启动日志
```

- 程序不主动扫描或移动文件：只有你把文件拖到盒子上、或者确认执行归档时才会移动。
- 数据只在本机，不上传，断网可用。
- 设置 → 数据可以改数据文件夹；把文件夹放进网盘就是同步。
- 卸载：设置 → 数据 → 卸载桌面整理，删除快捷方式和程序本体，再询问是否删除数据。桌面上的文件不受影响。

更多问题见 [docs/FAQ.md](docs/FAQ.md)。

## 求打赏

如果它帮到你，可以请我喝杯奶茶。

<img src="assets/support-wechat.png" alt="微信收款码" width="220"> <img src="assets/support-alipay.jpg" alt="支付宝收款码" width="220">

## 我的其他作品

- [便签贴 · 桌面便签](https://github.com/jugu513/desk-notes)
- [桌面日程](https://github.com/jugu513/desk-calendar)
- [北风 · 离线阅读器](https://github.com/jugu513/beifeng-reader)
- [纸鸢 · 离线阅读器](https://github.com/jugu513/Paper-Kites)
- [微信读书个人版](https://github.com/jugu513/weread-personal)

## 开发

```text
src/                前端（Vite + TypeScript）
src-tauri/          Rust（Tauri 2）
docs/DESIGN.md      设计方案
docs/FAQ.md         常见问题
dev/check.mjs       自检
dev/ui-test.mjs     浏览器 mock 交互测试 + 截图
dev/package.py      打 Windows 便携 zip
```

```bash
npm install
npm run build
node dev/check.mjs
node dev/ui-test.mjs
cargo test --manifest-path src-tauri/Cargo.toml
```

浏览器里预览界面（mock 数据，不写盘）：`npm run dev` 后打开 `http://localhost:1420/?view=manager`。

## 许可

MIT
