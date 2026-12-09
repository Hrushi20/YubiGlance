use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OathAccount {
    pub id: String,
    pub issuer: String,
    pub account: String,
    pub code: String,
    pub period: u32,
    pub requires_touch: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FidoPasskey {
    pub id: String,
    pub rp_id: String,
    pub user_name: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PivSlot {
    pub slot: String,
    pub label: String,
    pub subject: String,
    pub algorithm: String,
    pub expires_at: String,
    pub days_until_expiry: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OtpSlotInfo {
    pub slot: u8,
    pub trigger: String,
    pub configured: bool,
    pub type_label: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CapacityStat {
    pub used: u32,
    pub max: u32,
    pub supported: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenPgpStat {
    pub active: bool,
    pub supported: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceCapacities {
    pub fido2: CapacityStat,
    pub oath: CapacityStat,
    pub piv: CapacityStat,
    pub openpgp: OpenPgpStat,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct YubiKeyDevice {
    pub id: String,
    pub nickname: String,
    pub role: String,
    pub model: String,
    pub form_factor: String,
    pub serial: String,
    pub firmware: String,
    pub connected: bool,
    pub last_seen: String,
    pub transports: Vec<String>,
    pub enabled_interfaces: Vec<String>,
    pub otp_usb_enabled: bool,
    pub fido_pin_set: bool,
    pub fido_pin_error: Option<String>,
    pub oath_password_required: bool,
    pub capacities: DeviceCapacities,
    pub oath_accounts: Vec<OathAccount>,
    pub passkeys: Vec<FidoPasskey>,
    pub piv_slots: Vec<PivSlot>,
    pub otp_slots: Vec<OtpSlotInfo>,
}

#[derive(Debug, Clone)]
pub struct ParsedInfo {
    pub model: String,
    pub serial: String,
    pub firmware: String,
    pub form_factor: String,
    pub transports: Vec<String>,
    pub enabled_interfaces: Vec<String>,
    pub otp_usb_enabled: bool,
    pub fido2_max: u32,
    pub oath_max: u32,
}
