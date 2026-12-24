pub mod parsers;
pub mod types;

use std::io::Write;
use std::path::PathBuf;
use std::process::{Command, Stdio};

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
                dir.join("../Resources/binaries/ykman-bundle/ykman"),
                dir.join("../Resources/ykman-bundle/ykman"),
                dir.join("binaries/ykman-bundle/ykman"),
                dir.join("ykman-bundle/ykman"),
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

/// Runs `ykman` and pipes `stdin_data` over stdin so secrets (like FIDO PINs)
/// never appear in OS process arguments (`ps` / `/proc/<pid>/cmdline`).
/// Returns `Err(stderr)` on failure so callers can classify PIN vs transport errors.
fn run_ykman_with_stdin(args: &[&str], stdin_data: &str) -> Result<String, String> {
    let Some(bin) = resolve_ykman_bin() else {
        return Err("Bundled ykman binary not found".to_string());
    };
    let mut child = Command::new(bin)
        .args(args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| e.to_string())?;
    if let Some(mut stdin) = child.stdin.take() {
        let _ = writeln!(stdin, "{stdin_data}");
    }
    let out = child.wait_with_output().map_err(|e| e.to_string())?;
    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
        return Err(err);
    }
    Ok(String::from_utf8_lossy(&out.stdout).to_string())
}

fn classify_fido_error(stderr: &str) -> String {
    let lower = stderr.to_lowercase();
    if lower.contains("pin") && lower.contains("blocked") {
        "FIDO2 PIN is blocked".to_string()
    } else if lower.contains("pin")
        && (lower.contains("invalid")
            || lower.contains("incorrect")
            || lower.contains("wrong")
            || lower.contains("retries")
            || lower.contains("tries"))
    {
        "Invalid FIDO2 PIN".to_string()
    } else if lower.contains("failed to connect") || lower.contains("no yubikey") {
        "YubiKey disconnected".to_string()
    } else {
        "Unable to read passkeys from YubiKey".to_string()
    }
}

pub fn scan_connected_device(
    fido_pin: Option<&str>,
    expected_serial: Option<&str>,
) -> Option<YubiKeyDevice> {
    let info = parse_ykman_info(&run_ykman(&["info"])?)?;

    let has = |name: &str| info.enabled_interfaces.iter().any(|p| p == name);
    let (supports_fido, supports_oath, supports_piv, supports_pgp) =
        (has("FIDO2"), has("OATH"), has("PIV"), has("OpenPGP"));

    let serial = info.serial.as_str();

    // Inventory scan lists OATH account labels only — live 6-digit codes are
    // fetched strictly on demand via `fetch_oath_codes()` when 2FA tray is open.
    // If `oath accounts list` fails (e.g. OATH password-protected), surface
    // `oath_password_required = true` instead of silently showing 0 accounts.
    let (oath_accounts, oath_password_required) = if supports_oath {
        match run_ykman(&[
            "--device",
            serial,
            "oath",
            "accounts",
            "list",
            "--oath-type",
            "--period",
            "--show-hidden",
        ]) {
            Some(o) => (parse_oath_list(&o), false),
            None => (Vec::new(), true),
        }
    } else {
        (Vec::new(), false)
    };

    let (fido_pin_set, fido_remaining) = if supports_fido {
        run_ykman(&["--device", serial, "fido", "info"])
            .map(|o| parse_fido_info(&o))
            .unwrap_or((false, None))
    } else {
        (false, None)
    };

    // Safety guard: bind the FIDO PIN operation directly to `expected_serial`
    // via `ykman --device <SERIAL>` to eliminate TOCTOU key-swap races.
    let serial_matches = expected_serial
        .map(|expected| expected == serial)
        .unwrap_or(false);

    let (passkeys, fido_pin_error) = match (supports_fido, fido_pin, serial_matches) {
        (true, Some(pin), true) if !pin.is_empty() => {
            match run_ykman_with_stdin(
                &[
                    "--device",
                    serial,
                    "fido",
                    "credentials",
                    "list",
                    "--csv",
                    "--pin-stdin",
                ],
                pin,
            ) {
                Ok(out) => (parse_fido_credentials(&out), None),
                Err(stderr) => (Vec::new(), Some(classify_fido_error(&stderr))),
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
        run_ykman(&["--device", serial, "piv", "info"])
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
        run_ykman(&["--device", serial, "otp", "info"])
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
        oath_password_required,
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

pub fn set_otp_usb_interface(enabled: bool, expected_serial: &str) -> bool {
    let Some(bin) = resolve_ykman_bin() else {
        return false;
    };
    let flag = if enabled { "--enable" } else { "--disable" };
    Command::new(bin)
        .args(["--device", expected_serial, "config", "usb", flag, "OTP", "--force"])
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
}

pub fn delete_fido_passkey(
    credential_id: &str,
    fido_pin: &str,
    expected_serial: &str,
) -> bool {
    // Pass `--device <expected_serial>` directly to `ykman` so deletion can
    // never target a swapped key even under a key-swap race.
    run_ykman_with_stdin(
        &[
            "--device",
            expected_serial,
            "fido",
            "credentials",
            "delete",
            credential_id,
            "--pin-stdin",
            "--force",
        ],
        fido_pin,
    )
    .is_ok()
}

pub fn fetch_oath_codes(expected_serial: &str) -> Vec<OathAccount> {
    run_ykman(&["--device", expected_serial, "oath", "accounts", "code"])
        .map(|o| parse_oath_codes(&o))
        .unwrap_or_default()
}

pub fn fetch_oath_touch_code(label: &str, expected_serial: &str) -> Option<String> {
    let out = run_ykman(&["--device", expected_serial, "oath", "accounts", "code", label])?;
    parse_oath_codes(&out).into_iter().next().map(|a| a.code)
}
