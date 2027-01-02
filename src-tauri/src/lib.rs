mod ai;
mod archive;
mod commands;
mod dsl;
mod install;
mod models;
mod mover;
mod paths;
mod shortcuts;
mod state;
mod store;
mod tray;
mod windows;

use models::{BoxMeta, Settings};
use state::AppState;
use store::Store;
use tauri::{AppHandle, Manager};

pub fn register_hotkeys(app: &AppHandle, settings: &Settings) {
    use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut};
    let state = app.state::<AppState>();
    let gs = app.global_shortcut();
    let _ = gs.unregister_all();
    let mut errors = Vec::new();
    let raw = settings.hotkey_toggle_all.trim();
    match raw.parse::<Shortcut>() {
        Ok(sc) => {
            if let Err(e) = gs.register(sc) {
                errors.push(format!("显示/隐藏全部盒子 {raw} 注册失败：{e}"));
            }
        }
        Err(e) => errors.push(format!("显示/隐藏全部盒子 {raw} 格式不对：{e}")),
    }
    *state.hotkey_errors.lock().unwrap() = errors;
}

fn handle_shortcut(app: &AppHandle, shortcut: &tauri_plugin_global_shortcut::Shortcut) {
    let settings = {
        let state = app.state::<AppState>();
        state
            .store
            .lock()
            .map(|s| s.settings.clone())
            .unwrap_or_default()
    };
    let matches = |raw: &str| {
        raw.parse::<tauri_plugin_global_shortcut::Shortcut>()
            .map(|x| &x == shortcut)
            .unwrap_or(false)
    };
    if matches(&settings.hotkey_toggle_all) {
        let _ = commands::toggle_all_boxes_internal(app);
    }
}

pub fn run() {
    #[cfg(windows)]
    {
        if install::maybe_relocate() {
            return;
        }
    }

    let store = Store::load();
    let autostart = store.settings.autostart;
    let state = AppState::new(store);

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            let _ = commands::show_all_boxes_internal(app);
            let _ = windows::create_manager_window(app, None);
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    if event.state() == tauri_plugin_global_shortcut::ShortcutState::Pressed {
                        handle_shortcut(app, shortcut);
                    }
                })
                .build(),
        )
        .manage(state)
        .invoke_handler(tauri::generate_handler![
            commands::bootstrap,
            commands::list_boxes,
            commands::get_box,
            commands::save_box,
            commands::delete_box,
            commands::set_box_visible,
            commands::show_all_boxes,
            commands::hide_all_boxes,
            commands::toggle_all_boxes,
            commands::set_box_window_state,
            commands::apply_layout,
            commands::open_box_folder,
            commands::open_box_file,
            commands::drop_files_to_box,
            commands::return_box_file_to_desktop,
            commands::rename_box_file,
            commands::find_broken_shortcuts,
            commands::move_broken_shortcuts,
            commands::get_rules,
            commands::save_rules,
            commands::preview_archive,
            commands::execute_archive,
            commands::ai_plan_tidy,
            commands::ai_apply_tidy,
            commands::ai_history_list,
            commands::ai_history_undo,
            commands::list_batches,
            commands::confirm_auto_archive,
            commands::pending_auto_archive,
            commands::cancel_auto_archive,
            commands::move_duplicates,
            commands::undo_batch,
            commands::undo_last,
            commands::window_ready,
            commands::take_manager_tab,
            commands::get_settings,
            commands::save_settings,
            commands::get_hotkey_errors,
            commands::set_data_dir,
            commands::data_usage,
            commands::backup_now,
            commands::clear_backups,
            commands::clear_webview_cache,
            commands::open_folder,
            commands::export_data,
            commands::import_path,
            commands::open_url,
            commands::open_settings,
            commands::quit_app,
            commands::uninstall_app,
        ])
        .setup(move |app| {
            let handle = app.handle().clone();

            if let Err(e) = install::ensure_shortcuts(autostart) {
                install::log_startup(&format!("创建快捷方式失败: {e}"));
            }
            if let Err(e) = tray::setup_tray(&handle) {
                install::log_startup(&format!("创建托盘失败: {e}"));
            }
            let settings = {
                let state = handle.state::<AppState>();
                state
                    .store
                    .lock()
                    .map(|s| s.settings.clone())
                    .unwrap_or_default()
            };
            register_hotkeys(&handle, &settings);

            let boxes_to_show: Vec<BoxMeta> = {
                let state = handle.state::<AppState>();
                let store = state.store.lock().unwrap();
                store.boxes.boxes.iter().filter(|b| b.visible).cloned().collect()
            };
            for meta in boxes_to_show {
                if let Err(e) = windows::create_box_window(&handle, &meta) {
                    install::log_startup(&format!("恢复盒子窗口失败 {}: {e}", meta.id));
                }
            }

            let backup_handle = handle.clone();
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_secs(6));
                let state = backup_handle.state::<AppState>();
                let due = state.store.lock().map(|s| s.backup_due()).unwrap_or(false);
                if due {
                    let ok = state
                        .store
                        .lock()
                        .map(|mut s| s.create_backup().is_ok())
                        .unwrap_or(false);
                    if ok {
                        use tauri::Emitter;
                        let _ = backup_handle.emit("data-changed", ());
                    }
                }
            });

            // 失效快捷方式：启动后 20 秒检查一次，之后每 24 小时一次，只在托盘提示数量
            let broken_handle = handle.clone();
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_secs(20));
                loop {
                    let enabled = broken_handle
                        .state::<AppState>()
                        .store
                        .lock()
                        .map(|s| s.settings.broken_check_daily)
                        .unwrap_or(false);
                    if enabled {
                        let count = std::thread::spawn(crate::shortcuts::find_broken_shortcuts)
                            .join()
                            .map(|v| v.len())
                            .unwrap_or(0);
                        crate::tray::set_broken_tip(&broken_handle, count);
                    }
                    std::thread::sleep(std::time::Duration::from_secs(24 * 60 * 60));
                }
            });

            // 自动归档：每 30 秒检查一次是否到点，默认关闭
            let auto_handle = handle.clone();
            std::thread::spawn(move || loop {
                std::thread::sleep(std::time::Duration::from_secs(30));
                if let Err(e) = commands::auto_archive_tick(&auto_handle) {
                    install::log_startup(&format!("自动归档失败: {e}"));
                }
            });

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
