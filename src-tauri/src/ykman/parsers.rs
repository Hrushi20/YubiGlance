use std::time::{SystemTime, UNIX_EPOCH};

use super::types::{FidoPasskey, OathAccount, OtpSlotInfo, ParsedInfo, PivSlot};

/// Computes whole days from today (UTC) until a `YYYY-MM-DD` or ISO-8601 `YYYY-MM-DDTHH:MM:SS...` date string.
fn days_until_iso_date(date_str: &str) -> i64 {
    let date_part = date_str
        .split(|c| c == ' ' || c == 'T')
        .next()
        .unwrap_or(date_str);
    let mut parts = date_part.split('-');
    let (Some(y), Some(m), Some(d)) = (
        parts.next().and_then(|s| s.parse::<i64>().ok()),
        parts.next().and_then(|s| s.parse::<i64>().ok()),
        parts.next().and_then(|s| s.parse::<i64>().ok()),
    ) else {
        return 0;
    };
    // Howard Hinnant's civil-from-days formula (days since 1970-01-01)
    let y_adj = if m <= 2 { y - 1 } else { y };
    let era = if y_adj >= 0 { y_adj } else { y_adj - 399 } / 400;
    let yoe = y_adj - era * 400;
    let doy = (153 * (m + if m > 2 { -3 } else { 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let target_days = era * 146097 + doe - 719468;

    let now_days = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|dur| (dur.as_secs() / 86400) as i64)
        .unwrap_or(target_days);

    target_days - now_days
}

/// Parse `ykman info` stdout.
pub fn parse_ykman_info(output: &str) -> Option<ParsedInfo> {
    let mut model = String::new();
    let mut serial = String::new();
    let mut firmware = String::new();
    let mut form_factor = "usb-c-keychain".to_string();
    let mut enabled_interfaces = Vec::new();
    let mut otp_usb_enabled = false;
    let mut has_nfc = false;
    let mut has_usb_a = false;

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
            if lower.contains("usb-a") {
                has_usb_a = true;
            }
        } else if let Some(val) = trimmed.strip_prefix("Enabled USB interfaces:") {
            if val.contains("FIDO") {
                enabled_interfaces.push("FIDO2".to_string());
            }
            if val.contains("CCID") {
                enabled_interfaces.extend(["OATH", "PIV", "OpenPGP"].map(String::from));
            }
            if val.contains("OTP") {
                enabled_interfaces.push("OTP".to_string());
                otp_usb_enabled = true;
            }
        } else if trimmed.starts_with("NFC transport is enabled")
            || trimmed.starts_with("Enabled NFC interfaces:")
        {
            has_nfc = true;
        } else {
            // ykman v5 `Applications` table rows: e.g. `FIDO2   Enabled   Enabled`
            let cols: Vec<&str> = trimmed.split_whitespace().collect();
            if cols.len() >= 2 && cols[1].eq_ignore_ascii_case("enabled") {
                let app_name = match cols[0] {
                    "OTP" => {
                        otp_usb_enabled = true;
                        Some("OTP")
                    }
                    "FIDO2" => Some("FIDO2"),
                    "OATH" => Some("OATH"),
                    "PIV" => Some("PIV"),
                    "OpenPGP" => Some("OpenPGP"),
                    _ => None,
                };
                if let Some(name) = app_name {
                    if !enabled_interfaces.iter().any(|p| p == name) {
                        enabled_interfaces.push(name.to_string());
                    }
                }
                if cols.get(2).is_some_and(|c| c.eq_ignore_ascii_case("enabled")) {
                    has_nfc = true;
                }
            }
        }
    }

    if model.is_empty() {
        return None;
    }

    let model_lower = model.to_lowercase();
    if model_lower.contains("security key") {
        form_factor = "security-key-nfc".to_string();
        enabled_interfaces.retain(|p| p == "FIDO2");
    } else if model_lower.contains("bio") {
        form_factor = "usb-a-bio".to_string();
        enabled_interfaces.retain(|p| p == "FIDO2");
    }
    if model_lower.contains("nfc") {
        has_nfc = true;
    }

    let mut transports = vec![if has_usb_a || model_lower.contains("security key") {
        "USB-A".to_string()
    } else {
        "USB-C".to_string()
    }];
    if has_nfc {
        transports.push("NFC".to_string());
    }

    let fw_parts: Vec<u32> = firmware
        .split('.')
        .take(2)
        .filter_map(|p| p.parse::<u32>().ok())
        .collect();
    let is_5_7_plus = fw_parts.as_slice() >= [5, 7].as_slice();
    let (fido2_max, oath_max) = if is_5_7_plus { (100, 64) } else { (25, 32) };

    Some(ParsedInfo {
        model,
        serial,
        firmware,
        form_factor,
        transports,
        enabled_interfaces,
        otp_usb_enabled,
        fido2_max,
        oath_max,
    })
}

/// Parse `ykman oath accounts list --oath-type --period --show-hidden` stdout.
/// Handles labels with optional trailing `TOTP`/`HOTP` and period (e.g. `GitHub:dev  TOTP  30`, `LegacyVPN:ops  HOTP`).
pub fn parse_oath_list(output: &str) -> Vec<OathAccount> {
    output
        .lines()
        .enumerate()
        .filter_map(|(idx, line)| {
            let trimmed = line.trim();
            if trimmed.is_empty() {
                return None;
            }
            let mut label_part = trimmed;
            let mut period: u32 = 30;
            let mut is_hotp = false;

            // Strip optional trailing integer period (e.g. `15`, `30`, `60`)
            if let Some((left, right)) = label_part.rsplit_once(char::is_whitespace) {
                if let Ok(p) = right.trim().parse::<u32>() {
                    if (10..=300).contains(&p) {
                        period = p;
                        label_part = left.trim();
                    }
                }
            }
            // Strip optional trailing OATH type (`TOTP` / `HOTP`)
            if let Some((left, right)) = label_part.rsplit_once(char::is_whitespace) {
                let token = right.trim();
                if token.eq_ignore_ascii_case("HOTP") {
                    is_hotp = true;
                    label_part = left.trim();
                } else if token.eq_ignore_ascii_case("TOTP") {
                    label_part = left.trim();
                }
            }

            let (issuer, account) = match label_part.split_once(':') {
                Some((iss, acc)) => (iss.trim().to_string(), acc.trim().to_string()),
                None => (label_part.to_string(), String::new()),
            };
            Some(OathAccount {
                id: format!("oath-{}", idx + 1),
                issuer,
                account,
                code: String::new(),
                period,
                requires_touch: is_hotp,
            })
        })
        .collect()
}

/// Parse `ykman oath accounts code` stdout.
pub fn parse_oath_codes(output: &str) -> Vec<OathAccount> {
    output
        .lines()
        .enumerate()
        .filter_map(|(idx, line)| {
            let trimmed = line.trim();
            if trimmed.is_empty() {
                return None;
            }

            let touch_suffix = [
                "[Requires Touch]",
                "[Touch Credential]",
                "[HOTP Credential]",
            ]
            .into_iter()
            .find(|s| trimmed.ends_with(s));
            let requires_touch = touch_suffix.is_some();
            let (label_part, code) = if let Some(suffix) = touch_suffix {
                let lbl = trimmed.strip_suffix(suffix)?.trim();
                (lbl, "000000".to_string())
            } else {
                let mut parts = trimmed.rsplitn(2, char::is_whitespace);
                let code_token = parts.next()?.trim();
                let lbl = parts.next()?.trim();
                if lbl.is_empty() || !code_token.chars().all(|c| c.is_ascii_digit()) {
                    return None;
                }
                (lbl, code_token.to_string())
            };

            let (issuer, account) = match label_part.split_once(':') {
                Some((iss, acc)) => (iss.trim().to_string(), acc.trim().to_string()),
                None => (label_part.to_string(), String::new()),
            };

            Some(OathAccount {
                id: format!("oath-{}", idx + 1),
                issuer,
                account,
                code,
                period: 30,
                requires_touch,
            })
        })
        .collect()
}

/// Parse `ykman fido info` for PIN status and remaining discoverable slots.
/// Supports both `PIN is set, with 8 tries left.` (ykman v5) and `PIN: Set`.
pub fn parse_fido_info(output: &str) -> (bool, Option<u32>) {
    let mut pin_set = false;
    let mut remaining = None;

    for line in output.lines() {
        let lower = line.trim().to_lowercase();
        if lower.starts_with("pin is ")
            || lower.starts_with("pin:")
            || lower.starts_with("fido pin:")
        {
            pin_set = lower.contains("set") && !lower.contains("not set");
        } else if lower.contains("remaining") && lower.contains("credential") {
            remaining = lower
                .split_whitespace()
                .find_map(|w| w.trim_matches(|c: char| !c.is_ascii_digit()).parse::<u32>().ok());
        }
    }

    (pin_set, remaining)
}

/// Minimal RFC 4180 CSV line splitter supporting quoted fields and `""` escapes.
fn split_csv_line(line: &str) -> Vec<String> {
    let mut cols = Vec::new();
    let mut cur = String::new();
    let mut in_quotes = false;
    let mut chars = line.chars().peekable();

    while let Some(ch) = chars.next() {
        match ch {
            '"' => {
                if in_quotes && chars.peek() == Some(&'"') {
                    chars.next();
                    cur.push('"');
                } else {
                    in_quotes = !in_quotes;
                }
            }
            ',' if !in_quotes => {
                cols.push(std::mem::take(&mut cur));
            }
            _ => cur.push(ch),
        }
    }
    cols.push(cur);
    cols
}

/// Parse `ykman fido credentials list --csv` stdout using its named header columns
/// (`credential_id,rp_id,user_name,user_display_name,user_id`).
pub fn parse_fido_credentials(output: &str) -> Vec<FidoPasskey> {
    let mut lines = output.lines().map(str::trim).filter(|l| !l.is_empty());
    let Some(header_line) = lines.next() else {
        return Vec::new();
    };

    let headers: Vec<String> = split_csv_line(header_line)
        .into_iter()
        .map(|h| h.trim().to_lowercase())
        .collect();

    let id_idx = headers.iter().position(|h| h == "credential_id");
    let rp_idx = headers.iter().position(|h| h == "rp_id");
    let user_idx = headers.iter().position(|h| h == "user_name");

    let (Some(id_i), Some(rp_i), Some(user_i)) = (id_idx, rp_idx, user_idx) else {
        return Vec::new();
    };

    lines
        .filter_map(|line| {
            let cols = split_csv_line(line);
            let id = cols.get(id_i)?.trim().to_string();
            let rp_id = cols.get(rp_i)?.trim().to_string();
            let user_name = cols.get(user_i).map(|s| s.trim().to_string()).unwrap_or_default();
            if id.is_empty() || rp_id.is_empty() {
                return None;
            }
            Some(FidoPasskey {
                id,
                rp_id,
                user_name,
            })
        })
        .collect()
}

/// Parse `ykman otp info` stdout.
pub fn parse_otp_info(output: &str) -> Vec<OtpSlotInfo> {
    let mut slots = Vec::new();
    for line in output.lines() {
        let trimmed = line.trim();
        for (prefix, slot_num, trigger) in [
            ("Slot 1:", 1u8, "Short Touch"),
            ("Slot 2:", 2u8, "Long Touch"),
        ] {
            if let Some(rest) = trimmed.strip_prefix(prefix) {
                let configured = rest.to_lowercase().contains("programmed");
                slots.push(OtpSlotInfo {
                    slot: slot_num,
                    trigger: trigger.to_string(),
                    configured,
                    type_label: if configured { "Programmed" } else { "Empty" }.to_string(),
                });
            }
        }
    }
    slots
}

/// Parse `ykman piv info` stdout for slots `9a`, `9c`, `9d`, `9e`.
/// Handles both `Slot 9A (AUTHENTICATION):` (ykman v5) and `Slot 9a: PIV Authentication`.
pub fn parse_piv_info(output: &str) -> Vec<PivSlot> {
    let mut slots = Vec::new();
    let mut current: Option<PivSlot> = None;

    for line in output.lines() {
        let trimmed = line.trim();
        if let Some(rest) = trimmed.strip_prefix("Slot ") {
            if let Some(slot) = current.take() {
                slots.push(slot);
            }
            let code_token = rest
                .split(|c: char| c.is_whitespace() || c == ':')
                .next()
                .unwrap_or("")
                .to_lowercase();
            if matches!(code_token.as_str(), "9a" | "9c" | "9d" | "9e") {
                let label = rest
                    .trim_start_matches(|c: char| c.is_ascii_alphanumeric())
                    .trim()
                    .trim_matches(|c| c == '(' || c == ')' || c == ':')
                    .trim()
                    .to_string();
                current = Some(PivSlot {
                    slot: code_token,
                    label,
                    subject: String::new(),
                    algorithm: "ECCP256".to_string(),
                    expires_at: String::new(),
                    days_until_expiry: 0,
                });
            }
        } else if let Some(slot) = current.as_mut() {
            if let Some(v) = trimmed
                .strip_prefix("Private key type:")
                .or_else(|| trimmed.strip_prefix("Public key type:"))
                .or_else(|| trimmed.strip_prefix("Algorithm:"))
            {
                slot.algorithm = v.trim().to_string();
            } else if let Some(v) = trimmed.strip_prefix("Subject DN:") {
                slot.subject = v.trim().to_string();
            } else if let Some(v) = trimmed.strip_prefix("Not after:") {
                let expiry = v.trim().to_string();
                slot.days_until_expiry = days_until_iso_date(&expiry);
                slot.expires_at = expiry;
            }
        }
    }

    if let Some(slot) = current {
        slots.push(slot);
    }
    slots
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
NFC transport is enabled
";
        let parsed = parse_ykman_info(sample).expect("should parse");
        assert_eq!(parsed.model, "YubiKey 5C NFC");
        assert_eq!(parsed.serial, "28491042");
        assert_eq!(parsed.fido2_max, 100);
        assert_eq!(parsed.oath_max, 64);
        assert!(parsed.otp_usb_enabled);
        assert!(parsed.transports.contains(&"NFC".to_string()));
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

    #[test]
    fn parses_oath_codes_and_touch_credentials() {
        let sample = "\
GitHub:dev@acme.io       482910
AWS Root:prod-admin      [Requires Touch]
Cloudflare:ops@acme.io   195847
";
        let accounts = parse_oath_codes(sample);
        assert_eq!(accounts.len(), 3);
        assert_eq!(accounts[0].issuer, "GitHub");
        assert_eq!(accounts[0].code, "482910");
        assert!(!accounts[0].requires_touch);
        assert!(accounts[1].requires_touch);
    }

    #[test]
    fn parses_fido_info_and_credentials() {
        let info = "PIN is set, with 8 tries left.\nRemaining discoverable credentials: 86\n";
        let (pin_set, remaining) = parse_fido_info(info);
        assert!(pin_set);
        assert_eq!(remaining, Some(86));

        let creds = "\
credential_id,rp_id,user_name,user_display_name,user_id
cred_abc123,github.com,indiebuilder,Indie Builder,0102
cred_xyz789,stripe.com,founder@acme.io,\"Founder, Inc\",0304
";
        let list = parse_fido_credentials(creds);
        assert_eq!(list.len(), 2);
        assert_eq!(list[0].id, "cred_abc123");
        assert_eq!(list[0].rp_id, "github.com");
        assert_eq!(list[0].user_name, "indiebuilder");
        assert_eq!(list[1].id, "cred_xyz789");
        assert_eq!(list[1].rp_id, "stripe.com");
    }

    #[test]
    fn parses_otp_and_piv_info() {
        let slots = parse_otp_info("Slot 1: programmed\nSlot 2: empty\n");
        assert_eq!(slots.len(), 2);
        assert!(slots[0].configured);
        assert!(!slots[1].configured);

        let piv = "Slot 9A (AUTHENTICATION):\n  Private key type: ECCP256\n  Subject DN: CN=SSH\n  Not after: 2027-01-01T00:00:00+00:00\n";
        let piv_slots = parse_piv_info(piv);
        assert_eq!(piv_slots.len(), 1);
        assert_eq!(piv_slots[0].slot, "9a");
        assert_eq!(piv_slots[0].algorithm, "ECCP256");
    }
}
