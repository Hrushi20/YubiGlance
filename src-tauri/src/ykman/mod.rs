pub mod parsers;
pub mod types;

use std::path::PathBuf;
use std::process::Command;

use parsers::{
    parse_fido_credentials, parse_fido_info, parse_oath_codes, parse_oath_list, parse_otp_info,
    parse_piv_info, parse_ykman_info,
};
use types::{CapacityStat, DeviceCapacities, OathAccount, OpenPgpStat, YubiKeyDevice};

/// Resolves the bundled `ykman` sidecar binary shipped inside the Tauri app.
///
/// In release builds (`not(debug_assertions)`), ONLY the bundled sidecar is
/// permitted—there is NO fallback to `PATH` or Homebrew (prevents PATH
/// hijacking and version drift on end-user machines).
pub fn resolve_ykman_bin() -> Option<PathBuf> {
    let target_name = if cfg!(all(target_os = "macos", target_arch = "aarch64")) {
        "ykman-aarch64-apple-darwin"
    } else if cfg!(all(target_os = "macos", target_arch = "x86_64")) {
        "ykman-x86_64-apple-darwin"
    } else if cfg!(all(target_os = "linux", target_arch = "x86_64")) {
        "ykman-x86_64-unknown-linux-gnu"
    } else {
        "ykman"
    };

    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let candidates = [
                dir.join("ykman"),
                dir.join(target_name),
                dir.join("../Resources/ykman"),
                dir.join("../Resources").join(target_name),
                dir.join("../Resources/binaries/ykman"),
                dir.join("../Resources/binaries").join(target_name),
            ];
            for path in candidates {
                if path.is_file() {
                    return Some(path);
                }
            }
        }
    }

    // Debug-only convenience for `npm run tauri dev` before bundling the sidecar
    #[cfg(debug_assertions)]
    {
        for candidate in ["/opt/homebrew/bin/ykman", "/usr/local/bin/ykman"] {
            let p = PathBuf::from(candidate);
            if p.is_file() {
                return Some(p);
            }
        }
        return Some(PathBuf::from("ykman"));
    }

    #[cfg(not(debug_assertions))]
    None
}

fn run_ykman(args: &[&str]) -> Option<String> {
    let bin = resolve_ykman_bin()?;
    let out = Command::new(bin).args(args).output().ok()?;
    if !out.status.success() {
        return None;
    }
    Some(String::from_utf8_lossy(&out.stdout).to_string())
}

pub fn scan_connected_device(
    fido_pin: Option<&str>,
    expected_serial: Option<&str>,
) -> Option<YubiKeyDevice> {
    let info = parse_ykman_info(&run_ykman(&["info"])?)?;

    let has = |name: &str| info.enabled_interfaces.iter().any(|p| p == name);
    let (supports_fido, supports_oath, supports_piv, supports_pgp) =
        (has("FIDO2"), has("OATH"), has("PIV"), has("OpenPGP"));

    // Inventory scan lists OATH account labels only — live 6-digit codes are
    // fetched strictly on demand via `fetch_oath_codes()` when 2FA tray is open.
    let oath_accounts = if supports_oath {
        run_ykman(&["oath", "accounts", "list"])
            .map(|o| parse_oath_list(&o))
            .unwrap_or_default()
    } else {
        Vec::new()
    };

    let (fido_pin_set, fido_remaining) = if supports_fido {
        run_ykman(&["fido", "info"])
            .map(|o| parse_fido_info(&o))
            .unwrap_or((false, None))
    } else {
        (false, None)
    };

    // Safety guard: NEVER send a FIDO PIN if the connected key's serial does
    // not match `expected_serial` (prevents consuming PIN retries after key swap).
    let serial_matches = expected_serial
        .map(|expected| expected == info.serial)
        .unwrap_or(false);

    let (passkeys, fido_pin_error) = match (supports_fido, fido_pin, serial_matches) {
        (true, Some(pin), true) if !pin.is_empty() => {
            match run_ykman(&["fido", "credentials", "list", "--pin", pin]) {
                Some(out) => (parse_fido_credentials(&out), None),
                None => (Vec::new(), Some("Invalid FIDO2 PIN".to_string())),
            }
        }
        _ => (Vec::new(), None),
    };

    let fido_used = if !passkeys.is_empty() {
        passkeys.len() as u32
    } else if let Some(rem) = fido_remaining {
        info.fido2_max.saturating_sub(rem)
    } else {
        0
    };

    let piv_slots = if supports_piv {
        run_ykman(&["piv", "info"])
            .map(|o| parse_piv_info(&o))
            .unwrap_or_default()
    } else {
        Vec::new()
    };

    // Always query OTP slots when supported, or preserve placeholder slot info
    // when USB OTP is muted so the user can still toggle Touch Guard back off.
    let supports_otp = !info.model.to_lowercase().contains("security key")
        && !info.model.to_lowercase().contains("bio");
    let otp_slots = if info.otp_usb_enabled {
        run_ykman(&["otp", "info"])
            .map(|o| parse_otp_info(&o))
            .unwrap_or_default()
    } else if supports_otp {
        vec![types::OtpSlotInfo {
            slot: 1,
            trigger: "Short Touch".to_string(),
            configured: true,
            type_label: "Muted (USB OTP off)".to_string(),
        }]
    } else {
        Vec::new()
    };

    Some(YubiKeyDevice {
        id: format!("yk-{}", info.serial),
        nickname: info.model.replace("YubiKey ", ""),
        role: "Primary".to_string(),
        model: info.model,
        form_factor: info.form_factor,
        serial: info.serial,
        firmware: info.firmware,
        connected: true,
        last_seen: "Just now".to_string(),
        transports: info.transports,
        enabled_interfaces: info.enabled_interfaces,
        otp_usb_enabled: info.otp_usb_enabled,
        fido_pin_set,
        fido_pin_error,
        capacities: DeviceCapacities {
            fido2: CapacityStat {
                used: fido_used,
                max: info.fido2_max,
                supported: supports_fido,
            },
            oath: CapacityStat {
                used: oath_accounts.len() as u32,
                max: info.oath_max,
                supported: supports_oath,
            },
            piv: CapacityStat {
                used: piv_slots.len() as u32,
                max: 4,
                supported: supports_piv,
            },
            openpgp: OpenPgpStat {
                active: supports_pgp,
                supported: supports_pgp,
            },
        },
        oath_accounts,
        passkeys,
        piv_slots,
        otp_slots,
    })
}

pub fn set_otp_usb_interface(enabled: bool) -> bool {
    let Some(bin) = resolve_ykman_bin() else {
        return false;
    };
    let flag = if enabled { "--enable" } else { "--disable" };
    Command::new(bin)
        .args(["config", "usb", flag, "OTP", "--force"])
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
}

pub fn delete_fido_passkey(
    credential_id: &str,
    fido_pin: &str,
    expected_serial: &str,
) -> bool {
    let Some(info) = run_ykman(&["info"]).and_then(|o| parse_ykman_info(&o)) else {
        return false;
    };
    if info.serial != expected_serial {
        return false;
    }
    let Some(bin) = resolve_ykman_bin() else {
        return false;
    };
    Command::new(bin)
        .args([
            "fido",
            "credentials",
            "delete",
            credential_id,
            "--pin",
            fido_pin,
            "--force",
        ])
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
}

pub fn fetch_oath_codes() -> Vec<OathAccount> {
    run_ykman(&["oath", "accounts", "code"])
        .map(|o| parse_oath_codes(&o))
        .unwrap_or_default()
}

pub fn fetch_oath_touch_code(label: &str) -> Option<String> {
    let out = run_ykman(&["oath", "accounts", "code", label])?;
    parse_oath_codes(&out).into_iter().next().map(|a| a.code)
}
