# DeskTidy

Tidy up a messy Windows desktop with rules, and undo any move. Portable exe, no installer. Moves files only, never deletes them.

![Manager](docs/screenshots/01-manager.png)

![Archive preview](docs/screenshots/02-archive.png)

![Desktop box](docs/screenshots/03-box.png)

## Download

| Version | File | How |
|---|---|---|
| Latest | [DeskTidy_0.1.0_win64_portable.zip](https://github.com/jugu513/desk-tidy/releases/latest/download/DeskTidy_0.1.0_win64_portable.zip) | Unzip, double-click `DeskTidy.exe` |

Requires Windows 10 / 11 with WebView2 (built into Windows 11, present on most Windows 10).

## Features

- Desktop boxes: borderless, semi-transparent, rounded zones you can drag, resize, pin and hide; position, size, opacity and color are remembered
- Each box lists the files in its folder with a count; refresh or open the folder; deleting a box keeps the files
- Drop desktop files onto a box to move them into its folder; confirmation is on by default, every move is logged and can be undone
- One-click archive: sort by extension (documents, images, archives, installers, media, other) and by modified time (30 days by default); category names and target folders are editable
- Preview before archiving: lists source, category and destination, and lets you untick items; name clashes get `(1)(2)` instead of overwriting
- Move log: undo the last batch or any batch; files go back to where they were, occupied originals are skipped and reported
- Only touches files on the desktop and public desktop, including `.lnk` / `.url` shortcuts; skips `desktop.ini` and folders
- Tray menu: show / hide all boxes, manager, archive, settings, quit
- Global hotkey `Ctrl+Alt+D` toggles all boxes
- Light / dark / system theme; autostart via Startup folder shortcut (no registry); daily backups (keep 10); zip export / import; changeable data folder

## How

1. Unzip and double-click `DeskTidy.exe`. A tray icon appears; right-click for manager, archive and settings.
2. Manager → Boxes → New box: pick a name, color and folder (empty folder means `Desktop\<name>`). A translucent box appears on the desktop.
3. Drag desktop files onto a box and confirm; the files move into the box folder and show up in the list.
4. Archive: review the rules, click Preview, check the list, then Execute.
5. Wrong move? Open Move log and click Undo; files return to their original place.

## Data

Default: `C:\Users\<user>\AppData\Roaming\桌面整理\` — `boxes.json`, `archive.json`, `moves.json`, `backups\`, `settings.json`, `logs\`. Nothing leaves your machine. Change the folder in Settings → Data. Uninstall from Settings → Data; files on your desktop are not touched.

## Tip jar

If it helps, you can buy me a milk tea.

<img src="assets/support-wechat.png" alt="WeChat QR" width="220"> <img src="assets/support-alipay.jpg" alt="Alipay QR" width="220">

## License

MIT
