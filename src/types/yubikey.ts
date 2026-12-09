export type KeyFormFactor =
  | "usb-c-keychain"
  | "usb-c-nano"
  | "usb-a-bio"
  | "security-key-nfc";

export type InterfaceProtocol = "FIDO2" | "OATH" | "PIV" | "OpenPGP" | "OTP";

export interface OathAccount {
  id: string;
  issuer: string;
  account: string;
  code: string;
  period: number;
  requiresTouch: boolean;
  touched?: boolean;
}

export interface FidoPasskey {
  id: string;
  rpId: string;
  userName: string;
  createdAt?: string;
}

export interface PivSlot {
  slot: "9a" | "9c" | "9d" | "9e";
  label: string;
  subject: string;
  algorithm: string;
  expiresAt: string; // ISO date
  daysUntilExpiry: number;
}

export interface OtpSlotInfo {
  slot: 1 | 2;
  trigger: "Short Touch" | "Long Touch";
  configured: boolean;
  typeLabel: string;
}

export interface YubiKeyDevice {
  id: string;
  nickname: string;
  role: "Primary" | "Backup" | "Work" | "Spare";
  model: string;
  formFactor: KeyFormFactor;
  serial: string;
  firmware: string;
  connected: boolean;
  lastSeen: string;
  transports: ("USB-C" | "USB-A" | "NFC")[];
  enabledInterfaces: InterfaceProtocol[];
  otpUsbEnabled: boolean;
  fidoPinSet: boolean;
  fidoPinError?: string | null;
  oathPasswordRequired?: boolean;
  fingerprintsEnrolled?: { used: number; max: number };
  capacities: {
    fido2: { used: number; max: number; supported: boolean };
    oath: { used: number; max: number; supported: boolean };
    piv: { used: number; max: number; supported: boolean };
    openpgp: { active: boolean; supported: boolean; keyExpiryDays?: number };
  };
  oathAccounts: OathAccount[];
  passkeys: FidoPasskey[];
  pivSlots: PivSlot[];
  otpSlots: OtpSlotInfo[];
}

export type ActiveTab = "overview" | "codes" | "slots" | "diff";

export interface BackupDiffResult {
  primary: YubiKeyDevice;
  backup: YubiKeyDevice;
  missingPasskeys: FidoPasskey[];
  syncedPasskeys: FidoPasskey[];
  missingOath: OathAccount[];
  syncedOath: OathAccount[];
  syncPercent: number;
}
