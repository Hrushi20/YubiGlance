pub mod parsers;
pub mod types;

use std::path::PathBuf;
use std::process::Command;

use parsers::{
    parse_fido_credentials, parse_fido_info, parse_oath_codes, parse_otp_info, parse_piv_info,
    parse_ykman_info,
};
use types::{CapacityStat, DeviceCapacities, OpenPgpStat, YubiKeyDevice};

/// Resolves the bundled `ykman` sidecar binary placed next to the executable
/// by Tauri's `externalBin`, then falls back to Homebrew / PATH for local dev.
pub fn resolve_ykman_bin() -> PathBuf {
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let bundled = dir.join("ykman");
            if bundled.is_file() {
                return bundled;
            }
        }
    }

    for candidate in ["/opt/homebrew/bin/ykman", "/usr/local/bin/ykman"] {
        let p = PathBuf::from(candidate);
        if p.is_file() {
            return p;
        }
    }

    PathBuf::from("ykman")
}

fn run_ykman(args: &[&str]) -> Option<String> {
    let out = Command::new(resolve_ykman_bin()).args(args).output().ok()?;
    if !out.status.success() {
        return None;
    }
    Some(String::from_utf8_lossy(&out.stdout).to_string())
}

pub fn scan_connected_device(fido_pin: Option<&str>) -> Option<YubiKeyDevice> {
    let info = parse_ykman_info(&run_ykman(&["info"])?)?;

    let has = |name: &str| info.enabled_interfaces.iter().any(|p| p == name);
    let (supports_fido, supports_oath, supports_piv, supports_pgp) =
        (has("FIDO2"), has("OATH"), has("PIV"), has("OpenPGP"));

    let oath_accounts = if supports_oath {
        run_ykman(&["oath", "accounts", "code"])
            .map(|o| parse_oath_codes(&o))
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

    let passkeys = match (supports_fido, fido_pin) {
        (true, Some(pin)) if !pin.is_empty() => {
            run_ykman(&["fido", "credentials", "list", "--pin", pin])
                .map(|o| parse_fido_credentials(&o))
                .unwrap_or_default()
        }
        _ => Vec::new(),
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
    let flag = if enabled { "--enable" } else { "--disable" };
    Command::new(resolve_ykman_bin())
        .args(["config", "usb", flag, "OTP", "--force"])
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
}

pub fn delete_fido_passkey(credential_id: &str, fido_pin: &str) -> bool {
    Command::new(resolve_ykman_bin())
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

pub fn fetch_oath_touch_code(label: &str) -> Option<String> {
    let out = run_ykman(&["oath", "accounts", "code", label])?;
    parse_oath_codes(&out).into_iter().next().map(|a| a.code)
}
