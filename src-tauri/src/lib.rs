mod ykman;

use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Manager, WindowEvent,
};
use ykman::types::{OathAccount, YubiKeyDevice};

#[cfg(target_os = "macos")]
use window_vibrancy::{apply_vibrancy, NSVisualEffectMaterial, NSVisualEffectState};

#[tauri::command]
async fn scan_yubikey(
    fido_pin: Option<String>,
    expected_serial: Option<String>,
) -> Option<YubiKeyDevice> {
    tauri::async_runtime::spawn_blocking(move || {
        ykman::scan_connected_device(fido_pin.as_deref(), expected_serial.as_deref())
    })
    .await
    .ok()
    .flatten()
}

#[tauri::command]
async fn toggle_otp_interface(enabled: bool, expected_serial: String) -> bool {
    tauri::async_runtime::spawn_blocking(move || {
        ykman::set_otp_usb_interface(enabled, &expected_serial)
    })
    .await
    .unwrap_or(false)
}

#[tauri::command]
async fn delete_passkey(
    credential_id: String,
    fido_pin: String,
    expected_serial: String,
) -> bool {
    tauri::async_runtime::spawn_blocking(move || {
        ykman::delete_fido_passkey(&credential_id, &fido_pin, &expected_serial)
    })
    .await
    .unwrap_or(false)
}

#[tauri::command]
async fn fetch_oath_codes(expected_serial: String) -> Vec<OathAccount> {
    tauri::async_runtime::spawn_blocking(move || ykman::fetch_oath_codes(&expected_serial))
        .await
        .unwrap_or_default()
}

#[tauri::command]
async fn fetch_oath_touch_code(label: String, expected_serial: String) -> Option<String> {
    tauri::async_runtime::spawn_blocking(move || {
        ykman::fetch_oath_touch_code(&label, &expected_serial)
    })
    .await
    .ok()
    .flatten()
}

#[tauri::command]
fn set_window_theme(window: tauri::WebviewWindow, theme: String) {
    let parsed = match theme.as_str() {
        "dark" => Some(tauri::Theme::Dark),
        "light" => Some(tauri::Theme::Light),
        _ => None,
    };
    let _ = window.set_theme(parsed);
}

#[tauri::command]
fn hide_popover(window: tauri::WebviewWindow) {
    let _ = window.hide();
}

#[tauri::command]
fn quit_app(app: tauri::AppHandle) {
    app.exit(0);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            scan_yubikey,
            toggle_otp_interface,
            delete_passkey,
            fetch_oath_codes,
            fetch_oath_touch_code,
            set_window_theme,
            hide_popover,
            quit_app
        ])
        .setup(|app| {
            #[cfg(target_os = "macos")]
            {
                app.set_activation_policy(tauri::ActivationPolicy::Accessory);
                if let Some(window) = app.get_webview_window("main") {
                    let _ = apply_vibrancy(
                        &window,
                        NSVisualEffectMaterial::Popover,
                        Some(NSVisualEffectState::Active),
                        Some(14.0),
                    );
                }
            }

            // Native menu bar behavior: auto-hide popover when clicking outside
            if let Some(window) = app.get_webview_window("main") {
                let win_clone = window.clone();
                window.on_window_event(move |event| {
                    if let WindowEvent::Focused(false) = event {
                        let _ = win_clone.hide();
                    }
                });
            }

            let show_item = MenuItem::with_id(app, "show", "Show YubiGlance", true, None::<&str>)?;
            let sep = PredefinedMenuItem::separator(app)?;
            let quit_item = MenuItem::with_id(app, "quit", "Quit YubiGlance", true, None::<&str>)?;
            let tray_menu = Menu::with_items(app, &[&show_item, &sep, &quit_item])?;

            let _tray = TrayIconBuilder::new()
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip("YubiGlance")
                .menu(&tray_menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => {
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.show();
                            let _ = window.set_focus();
                        }
                    }
                    "quit" => {
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        let app = tray.app_handle();
                        if let Some(window) = app.get_webview_window("main") {
                            if window.is_visible().unwrap_or(false) {
                                let _ = window.hide();
                            } else {
                                let _ = window.show();
                                let _ = window.set_focus();
                            }
                        }
                    }
                })
                .build(app)?;

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
