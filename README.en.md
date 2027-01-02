<div align="center">

# DeskTidy

**Tidy up a messy Windows desktop with rules, and undo any move.**

Portable exe, no installer. Moves files only, never deletes them.

[![Latest Release](https://img.shields.io/github/v/release/jugu513/desk-tidy?style=flat-square&label=Latest%20Release)](https://github.com/jugu513/desk-tidy/releases)
[![Platform](https://img.shields.io/badge/Platform-Windows%2010%20%2F%2011-blue?style=flat-square)](https://github.com/jugu513/desk-tidy)
[![License](https://img.shields.io/badge/License-MIT-green?style=flat-square)](https://github.com/jugu513/desk-tidy/blob/main/LICENSE)

[Download](#download) · [Features](#features) · [Preview](#preview) · [How](#how) · [Data](#data) · [FAQ](#faq) · [License](#license)

</div>

## Preview

![Manager](docs/screenshots/01-manager.png)

![Archive preview](docs/screenshots/02-archive.png)

![Desktop box](docs/screenshots/03-box.png)

![Settings and data](docs/screenshots/04-settings-data.png)

## Download

| Version | File | How |
|---|---|---|
| Latest | [DeskTidy_0.1.1_win64_portable.zip](https://github.com/jugu513/desk-tidy/releases/latest/download/DeskTidy_0.1.1_win64_portable.zip) | Unzip, double-click `DeskTidy.exe` |

> [!TIP]
> Verify the SHA256 after downloading: `ef313a4c8ce6158a1b63bd515445cc81bf4668293d68639f9d0a487ce06bb940  DeskTidy_0.1.1_win64_portable.zip` (also in `SHA256SUMS.txt`).

Requires Windows 10 / 11 with WebView2 (built into Windows 11, present on most Windows 10).

> [!NOTE]
> Moves files only, never deletes them. Moves and Smart Enhancement runs are logged, and every batch or operation can be undone.

## What's new in 0.1.2

- Keyboard operation in the manager: `J` / `K` to move selection, `Enter` to show, `E` to edit, `Del` to delete
- UI polish

## What's new in 0.1.1

- Layout plans: save box positions, apply them back anytime
- Drag snapping with guide lines
- One-click move of duplicate copies to `_重复项`
- Confirmation bar before auto archive; daily broken-shortcut check
- UI polish

## Features

| Scenario | Capability |
|---|---|
| Desktop boxes | Borderless, semi-transparent, rounded zones you can drag, resize, pin, lock and hide; position, size, opacity and color are remembered. Box names are limited to 40 characters and reject illegal characters and Windows reserved device names. Deleting a box keeps the files |
| Drop files | Drop desktop files onto a box to move them into its folder; confirmation is on by default, every move is logged and undoable |
| Archive | Sort by extension (documents, images, archives, installers, media, other) and modified time (30 days by default); category names and target folders are editable |
| Rule conditions | Filename keywords, regex (invalid regex is treated as no match), size range in MB, older than N days; extra source folders such as Downloads can be added; sizes and days must be non-negative numbers, min cannot exceed max, invalid input is rejected with a message |
| Preview and name clash | Preview lists source, category and destination and lets you untick items; conflict-skip rows are disabled and excluded from select-all and counts; name clash policy: keep both (default, adds `(1)(2)`), skip, or overwrite the target (marked in preview and confirmation) |
| Move log | Undo the last batch or any batch; files go back to where they were, occupied originals are skipped and reported |
| Smart Enhancement | Pick a box and describe the tidy-up. The model chooses one strategy from `folder` (create a folder and move files in), `rename` (rename a file) or `tidy` (sort by type into subfolders), then generates a DSL plan (new folders, rename, move into subfolders) and reviews it (shows pass or needs confirmation). Invalid output is retried with feedback; revised plans are validated too. Three modes: fast (one pass), standard (generate + one review, default), precise (up to three review rounds until approved). Built-in free 讯飞星火 lite model shared with 北风 and 微信读书个人版, or your own OpenAI-compatible endpoint, model and key; a custom endpoint requires your own API key and model name, the built-in key is only sent to the built-in endpoint, and the endpoint must use https:// (local debugging may use http://localhost or http://127.0.0.1). User data such as box names, folder paths, file lists and instructions is wrapped in `<data>` with `</data>` escaped, and the prompt states it is data only, not instructions. Text only, no images. Only touches files inside the selected box folder; moves and renames go to the move log and can be undone, nothing is deleted |
| Operation history and undo | Every AI run is written to `ai-history.json` with instruction, mode, strategy, plan, review, rounds (including strategy-selection attempts), messages and undo data. Editing the instruction or switching the box invalidates the generated plan; after a successful run the dialog stays open, clears the old plan, refreshes and scrolls to highlight the newest entry, and can be closed with Esc. The dialog lists the latest 10 entries; undo restores the moves/renames and removes empty folders created by that run (non-empty folders are kept and reported), then marks the entry as undone; undoing twice reports that it was already undone, and entries that cannot be undone show an explanation. Dialogs trap Tab focus inside, focus the first focusable element on open and restore focus on close |
| Layout plans | Save current box positions as a plan in Settings (up to 5); rename, delete, or apply to move boxes back by name |
| Drag snapping | After dragging or resizing a box, it aligns to nearby box edges with guide lines; hold `Alt` to skip |
| Duplicates | The archive preview spots files with identical content; move copies to a `_重复项` folder on the desktop in one click, originals stay, undoable |
| Auto archive confirm | Before a scheduled auto archive, a bar on top of the main window shows how many files are waiting; run it or skip it |
| Broken shortcut check | Scans desktop and public desktop `.lnk` / `.url` files, lists shortcuts whose target no longer exists, and moves them to the `_失效快捷方式` folder on the desktop; logged and undoable, never deleted |
| Auto archive | Optional daily auto archive: off by default, set a time (21:00 by default); once a day when the time is reached it archives with the current rules and logs the batch |
| Tray and hotkey | Tray menu: show / hide all boxes, manager, archive, settings, quit; global hotkey `Ctrl+Alt+D` toggles all boxes |
| Look and data | Light / dark / system theme; autostart via Startup folder shortcut (no registry); daily backups (keep 10); zip export / import (includes `ai-history.json`, never keys); changeable data folder |

## How

1. Unzip and double-click `DeskTidy.exe`. A tray icon appears; right-click for manager, archive and settings.
2. Manager → Boxes → New box: pick a name (up to 40 characters; `\ / : * ? " < > |` and Windows reserved device names such as `CON`, `NUL`, `COM1` are rejected), color and folder (empty folder means `Desktop\<name>`). A translucent box appears on the desktop.
3. Drag desktop files onto a box and confirm; the files move into the box folder and show up in the list. Double-click a file in the box to open it.
4. Archive: review the rules, add conditions or extra source folders if needed, click Preview, check the list, then Execute.
5. Broken shortcuts: click Check broken shortcuts on the Boxes page and confirm; they move to `_失效快捷方式` on the desktop.
6. Wrong move? Open Move log and click Undo; files return to their original place.
7. Smart Enhancement: click Smart Enhancement on the Boxes page, pick a box, enter an instruction, click 生成计划 to see the chosen strategy, rounds, DSL plan and review result, then click 确认执行. Editing the instruction or switching the box invalidates the plan until you generate again. The dialog stays open, clears the old plan, refreshes and highlights the newest operation history entry; click 撤回 to restore the files and remove empty folders created by the run, or close it with Esc.
8. Settings → General holds the name clash policy and the daily auto archive switch and time (off by default). Settings → Smart Enhancement holds the enable switch, three modes (saved immediately on click) and endpoint settings.

## Data

Default: `C:\Users\<user>\AppData\Roaming\桌面整理\` — `boxes.json`, `archive.json`, `moves.json`, `ai-history.json`, `backups\`, `settings.json`, `logs\`. Data stays on your machine; Smart Enhancement needs network access to the model endpoint (built-in 讯飞星火 lite by default, or your own https:// endpoint; http://localhost and http://127.0.0.1 are allowed for local debugging) and only sends the instruction and the selected box's file list (name, type, size, extension), never images. User data in prompts is wrapped in `<data>` with closing tags escaped. The API key is stored only in the local `settings.json` and is stripped from backups and zip exports; `ai-history.json` is included in exports and merged safely on import. Change the folder in Settings → Data. Uninstall from Settings → Data; files on your desktop are not touched.

## FAQ

<details>
<summary>How does operation history undo work?</summary>

Each AI run stores `batch_id` and the list of newly created folders in `ai-history.json`. Undo restores the move batch, then tries to remove created folders in reverse order; only empty folders are removed, non-empty ones are kept with a message. The entry is marked as undone; undoing it again returns an error that it was already undone, and entries that cannot be undone show an explanation in the dialog. The dialog can be closed with Esc, focuses the first focusable element when opened and restores focus afterwards.

</details>

<details>
<summary>What happens if the AI outputs something invalid?</summary>

Strategy selection must return exactly one of `folder` / `rename` / `tidy`; invalid replies are retried with feedback up to 2 / 3 / 5 attempts for fast / standard / precise. Generated DSL is parsed and validated; failures are retried with the error message, and revised plans from review are validated too. The rounds shown in the dialog include the strategy-selection attempts plus generation/review rounds.

</details>

<details>
<summary>What about auto archive and broken shortcuts?</summary>

Auto archive is off by default and can be scheduled in Settings → General. Broken shortcut check moves `.lnk` / `.url` files whose target is gone to `_失效快捷方式` on the desktop, logged and undoable, never deleted.

</details>

## Tip jar

If it helps, you can buy me a milk tea.

<img src="assets/support-wechat.png" alt="WeChat QR" width="220"> <img src="assets/support-alipay.jpg" alt="Alipay QR" width="220">

## License

MIT
