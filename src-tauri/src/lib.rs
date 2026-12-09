mod ykman;

use tauri::{
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Manager, WindowEvent,
};
use ykman::types::YubiKeyDevice;

#[cfg(target_os = "macos")]
use window_vibrancy::{apply_vibrancy, NSVisualEffectMaterial, NSVisualEffectState};

#[tauri::command]
fn scan_yubikey(fido_pin: Option<String>) -> Option<YubiKeyDevice> {
    ykman::scan_connected_device(fido_pin.as_deref())
}

#[tauri::command]
fn toggle_otp_interface(enabled: bool) -> bool {
    ykman::set_otp_usb_interface(enabled)
}

#[tauri::command]
fn delete_passkey(credential_id: String, fido_pin: String) -> bool {
    ykman::delete_fido_passkey(&credential_id, &fido_pin)
}

#[tauri::command]
fn fetch_oath_touch_code(label: String) -> Option<String> {
    ykman::fetch_oath_touch_code(&label)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            scan_yubikey,
            toggle_otp_interface,
            delete_passkey,
            fetch_oath_touch_code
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

            let _tray = TrayIconBuilder::new()
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip("YubiKey Visualizer")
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
