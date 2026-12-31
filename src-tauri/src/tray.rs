use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::AppHandle;

const ICON: &[u8] = include_bytes!("../icons/icon.png");

pub fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let toggle = MenuItem::with_id(app, "toggle", "显示 / 隐藏全部盒子  Ctrl+Alt+D", true, None::<&str>)?;
    let manager = MenuItem::with_id(app, "manager", "管理", true, None::<&str>)?;
    let archive = MenuItem::with_id(app, "archive", "归档", true, None::<&str>)?;
    let settings = MenuItem::with_id(app, "settings", "设置", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "退出", true, None::<&str>)?;
    let sep1 = PredefinedMenuItem::separator(app)?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(app, &[&toggle, &sep1, &manager, &archive, &settings, &sep2, &quit])?;

    TrayIconBuilder::with_id("main")
        .icon(tauri::image::Image::from_bytes(ICON)?)
        .tooltip("桌面整理")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| {
            handle_menu(app, event.id().as_ref());
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::DoubleClick {
                button: MouseButton::Left,
                ..
            }
            | TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                let _ = crate::commands::toggle_all_boxes_internal(tray.app_handle());
            }
        })
        .build(app)?;
    Ok(())
}

fn handle_menu(app: &AppHandle, id: &str) {
    match id {
        "toggle" => {
            let _ = crate::commands::toggle_all_boxes_internal(app);
        }
        "manager" => {
            let _ = crate::windows::create_manager_window(app, Some("boxes"));
        }
        "archive" => {
            let _ = crate::windows::create_manager_window(app, Some("archive"));
        }
        "settings" => {
            let _ = crate::windows::create_settings_window(app);
        }
        "quit" => {
            crate::commands::quit_internal(app);
        }
        _ => {}
    }
}
