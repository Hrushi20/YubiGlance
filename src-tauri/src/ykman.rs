use serde::Serialize;
use std::process::Command;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct YubiKeyInfoParsed {
    pub model: String,
    pub serial: String,
    pub firmware: String,
    pub form_factor: String,
    pub enabled_interfaces: Vec<String>,
    pub otp_usb_enabled: bool,
    pub fido2_max: u32,
    pub oath_max: u32,
}

/// Parse real `ykman info` stdout into structured fields.
pub fn parse_ykman_info(output: &str) -> Option<YubiKeyInfoParsed> {
    let mut model = String::new();
    let mut serial = String::new();
    let mut firmware = String::new();
    let mut form_factor = "usb-c-keychain".to_string();
    let mut enabled_interfaces = Vec::new();
    let mut otp_usb_enabled = false;

    for line in output.lines() {
        let trimmed = line.trim();
        if let Some(val) = trimmed.strip_prefix("Device type:") {
            model = val.trim().to_string();
        } else if let Some(val) = trimmed.strip_prefix("Serial number:") {
            serial = val.trim().to_string();
        } else if let Some(val) = trimmed.strip_prefix("Firmware version:") {
            firmware = val.trim().to_string();
        } else if let Some(val) = trimmed.strip_prefix("Form factor:") {
            let lower = val.to_lowercase();
            if lower.contains("nano") {
                form_factor = "usb-c-nano".to_string();
            } else if lower.contains("bio") {
                form_factor = "usb-a-bio".to_string();
            }
        } else if trimmed.starts_with("Enabled USB interfaces:") {
            let val = trimmed.trim_start_matches("Enabled USB interfaces:").trim();
            for proto in ["FIDO2", "OATH", "PIV", "OpenPGP", "OTP"] {
                if val.contains(proto) {
                    enabled_interfaces.push(proto.to_string());
                    if proto == "OTP" {
                        otp_usb_enabled = true;
                    }
                }
            }
        }
    }

    if model.is_empty() {
        return None;
    }

    if model.to_lowercase().contains("security key") {
        form_factor = "security-key-nfc".to_string();
    } else if model.to_lowercase().contains("bio") {
        form_factor = "usb-a-bio".to_string();
    }

    // Firmware 5.7+ increased FIDO2 (100) and OATH (64) limits
    let is_5_7_plus = firmware
        .split('.')
        .take(2)
        .filter_map(|p| p.parse::<u32>().ok())
        .collect::<Vec<_>>()
        .as_slice()
        >= [5, 7].as_slice();

    let (fido2_max, oath_max) = if is_5_7_plus { (100, 64) } else { (25, 32) };

    Some(YubiKeyInfoParsed {
        model,
        serial,
        firmware,
        form_factor,
        enabled_interfaces,
        otp_usb_enabled,
        fido2_max,
        oath_max,
    })
}

/// Runs system `ykman` (or future bundled sidecar) to inspect a connected YubiKey.
pub fn run_ykman_info() -> Option<YubiKeyInfoParsed> {
    let out = Command::new("ykman").arg("info").output().ok()?;
    if !out.status.success() {
        return None;
    }
    let stdout = String::from_utf8_lossy(&out.stdout);
    parse_ykman_info(&stdout)
}

pub fn set_otp_usb_interface(enabled: bool) -> bool {
    let flag = if enabled { "--enable" } else { "--disable" };
    Command::new("ykman")
        .args(["config", "usb", flag, "OTP", "--force"])
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_5c_nfc_fw_5_7() {
        let sample = "\
Device type: YubiKey 5C NFC
Serial number: 28491042
Firmware version: 5.7.1
Form factor: Keychain (USB-C)
Enabled USB interfaces: OTP, FIDO, CCID
";
        let parsed = parse_ykman_info(sample).expect("should parse");
        assert_eq!(parsed.model, "YubiKey 5C NFC");
        assert_eq!(parsed.serial, "28491042");
        assert_eq!(parsed.fido2_max, 100);
        assert_eq!(parsed.oath_max, 64);
        assert!(parsed.otp_usb_enabled);
    }

    #[test]
    fn parses_5c_nano_fw_5_4() {
        let sample = "\
Device type: YubiKey 5C Nano
Serial number: 19304418
Firmware version: 5.4.3
Form factor: Nano (USB-C)
Enabled USB interfaces: OTP, FIDO, CCID
";
        let parsed = parse_ykman_info(sample).expect("should parse");
        assert_eq!(parsed.form_factor, "usb-c-nano");
        assert_eq!(parsed.fido2_max, 25);
        assert_eq!(parsed.oath_max, 32);
    }
}
