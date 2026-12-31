# 桌面整理 · 设计说明

## 一句话

桌面上的分区盒子 + 一键归档。所有操作只移动文件，不删除文件；每次移动记日志，可整批撤销。

## 窗口

| 窗口 label | 用途 | 说明 |
|---|---|---|
| `box-<id>` | 分区盒子 | 无边框、透明、圆角、跳过任务栏、可置顶；位置尺寸透明度颜色写入 `boxes.json` |
| `manager` | 管理窗口 | 分区盒子 / 一键归档 / 移动日志 |
| `settings` | 设置 | 通用 / 外观 / 数据 / 关于 |

前端按窗口 label 路由（`src/env.ts`），不依赖 URL 参数。

## 数据结构（`src-tauri/src/models.rs`）

- `BoxMeta`：id、name、color、folder、opacity、pinned、visible、window（x/y/w/h/monitor/scale）
- `ArchiveRules`：by_ext、by_time、older_days、older_folder、target_root、include_public、categories（key/name/folder/exts/enabled）
- `MoveBatch`：id、kind（archive / drop）、title、created_at、items、undone_at
- `MoveRecord`：src、dst、status（moved / skipped / failed）、message、undone、undo_message

数据目录（默认 `%APPDATA%\桌面整理\`）：`boxes.json`、`archive.json`、`moves.json`、`backups\`、`settings.json`、`logs\`。

## 移动与撤销（`mover.rs`）

- `move_file`：同盘 `rename`；跨盘才复制、校验大小后删源文件。
- 重名：`unique_path_with` 依次尝试 `名字 (1).ext`、`名字 (2).ext`，同一批里用 reserved 集合防重复，不覆盖。
- 日志：`perform_moves` 生成一批记录，成功 / 跳过 / 失败都写入；保留最近 200 批。
- 撤销：`undo_batch_items` 逆序把 `moved` 项移回 `src`。目标不在、原位被占用、移动失败都跳过并在 `undo_message` 里说明，原批次只在至少还原 1 项时标记 `undone_at`。
- 「撤销上一批」= 最新一条还有 `moved && !undone` 项的批次。

## 归档（`archive.rs`）

1. 只扫描 `dirs::desktop_dir()`（处理 OneDrive 重定向）和 `%PUBLIC%\Desktop`。
2. 跳过系统文件（`desktop.ini`、`Thumbs.db`、`.DS_Store`、`~$*`）和文件夹。
3. 规则：先看修改时间（`age_days >= older_days` → 归档文件夹），再按扩展名匹配分类（`other` 兜底）。
4. 目标：`target_root`（留空 = `桌面\整理`）+ 分类文件夹；重名自动编号。
5. 预览只读；执行时前端把勾选的 `ArchiveItem` 传回，后端校验目标为绝对路径并重新做重名处理。

## 分区盒子拖放

- Windows 上用 `getCurrentWebview().onDragDropEvent` 拿真实路径（事件监听走 `core:event:default`）。
- 拖入只由用户触发：`drop_files_to_box` 校验盒子存在，文件夹跳过，已在盒子里跳过，其余移动到盒子文件夹并写入 `drop` 批次。
- 默认先弹确认（`settings.confirm_drop`），可在设置里关闭。
- 浏览器 mock 模式下支持把路径文本拖进盒子，方便演示与自动化测试。

## 底座（沿用便签贴）

- 单实例：第二次启动显示全部盒子并打开管理窗口。
- 自安装：从下载目录运行时复制到 `%LOCALAPPDATA%\Programs\桌面整理`，再从稳定目录启动。
- 快捷方式：桌面、开始菜单、启动文件夹（开机自启，不写注册表）。
- 每日备份：启动后检查距上次备份是否超过 24 小时，保留 `backup_keep`（默认 10）份。
- 导出 / 导入 zip、修改数据目录、占用统计、清理 WebView 缓存、卸载（先删快捷方式和程序本体，再询问是否删数据）。
- 全局热键默认 `Ctrl+Alt+D`；托盘菜单：显示 / 隐藏全部盒子、管理、归档、设置、退出。

## 安全边界

- 不提供删除文件功能；删盒子只删配置。
- 归档与拖入只移动文件；不移动文件夹。
- 撤销只移动文件，不删除归档时新建的空文件夹。
- 后端不信任前端传入的路径：文件名合法性、目标绝对路径、源文件存在性都会校验。
