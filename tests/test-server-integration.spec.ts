import { expect, test } from "@playwright/test";

const TEST_SERVER = "http://127.0.0.1:4120";
const APP_URL = `/?testServer=${encodeURIComponent(TEST_SERVER)}`;

test.describe("Test-Server Real CLI Integration (fake-ykman subprocess)", () => {
  test.beforeEach(async ({ request }) => {
    const res = await request.post(`${TEST_SERVER}/api/reset`);
    expect(res.ok()).toBeTruthy();
  });

  test("scans device via real CLI stdout and hides browser simulator dock", async ({
    page,
  }) => {
    await page.goto(APP_URL);

    await expect(page.getByText("YubiKey 5C NFC")).toBeVisible();
    await expect(page.getByRole("button", { name: /3\/100/ })).toBeVisible();
    // Simulator dock must NOT appear when connected to test-server
    await expect(
      page.getByRole("button", { name: "5C Nano (5.4)", exact: true }),
    ).toBeHidden();
  });

  test("Touch Guard executes ykman config usb and persists across page reload", async ({
    page,
  }) => {
    await page.goto(APP_URL);

    const touchGuard = page.getByRole("button", { name: /Touch Guard/ });
    await expect(touchGuard).toContainText("Off");

    // Click Touch Guard -> runs `ykman config usb --disable OTP --force`
    await touchGuard.click();
    await expect(touchGuard).toContainText("On");

    // Reload browser -> fresh `ykman info` scan proves state persisted on CLI side
    await page.reload();
    await expect(
      page.getByRole("button", { name: /Touch Guard/ }),
    ).toContainText("On");
  });

  test("Touch 2FA credential fetches live code from ykman CLI", async ({
    page,
  }) => {
    await page.goto(APP_URL);

    const awsRow = page.getByRole("button", { name: /AWS Root/ });
    await expect(awsRow).toContainText("Touch");

    await awsRow.click();
    await expect(awsRow).toContainText("739 204");

    // Close 2FA tray -> Quick 2FA tile stays enabled and fetches single code on click
    await page.getByRole("button", { name: /2FA Codes/ }).click();
    const quickTile = page.getByRole("button", { name: /GitHub/ }).first();
    await expect(quickTile).toBeEnabled();
    await expect(quickTile).toContainText("Tap to copy");
    await quickTile.click();
    await expect(quickTile).toContainText("Copied");
  });

  test("FIDO PIN unlock lists real passkeys and deletion persists across reload", async ({
    page,
  }) => {
    await page.goto(APP_URL);

    // Open Passkeys & Certs tray -> starts locked in non-simulator mode
    await page.getByRole("button", { name: /Passkeys & Certs/ }).click();
    const pinInput = page.getByPlaceholder("FIDO2 PIN");
    await expect(pinInput).toBeVisible();

    // Wrong PIN must show error and stay locked (not look like an empty key)
    await pinInput.fill("000000");
    await page.getByRole("button", { name: "Unlock FIDO PIN" }).click();
    await expect(page.getByRole("alert")).toContainText("Invalid FIDO2 PIN");
    await expect(pinInput).toBeVisible();

    // Enter valid PIN (123456) and unlock
    await pinInput.fill("123456");
    await page.getByRole("button", { name: "Unlock FIDO PIN" }).click();

    await expect(page.getByText("github.com")).toBeVisible();
    await expect(page.getByText("stripe.com")).toBeVisible();

    // Delete github.com -> requires inline confirmation before running `ykman fido credentials delete`
    const githubRow = page
      .locator("div.group", { hasText: "github.com" })
      .first();
    await githubRow.hover();
    await githubRow.locator("button").click();

    // Cancel must keep github.com intact
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(page.getByText("github.com")).toBeVisible();
    await expect(page.getByRole("button", { name: /3\/100/ })).toBeVisible();

    // Confirm Delete removes github.com and persists across reload
    await githubRow.hover();
    await githubRow.locator("button").click();
    await page.getByRole("button", { name: "Delete", exact: true }).click();

    await expect(page.getByText("github.com")).toBeHidden();
    await expect(page.getByRole("button", { name: /2\/100/ })).toBeVisible();

    // Reload and verify 2/100 persisted on CLI side
    await page.reload();
    await expect(page.getByRole("button", { name: /2\/100/ })).toBeVisible();
  });

  test("hardware mode does not compare against demo mock keys until a 2nd real key is scanned", async ({
    page,
  }) => {
    await page.goto(APP_URL);
    await page.evaluate(() => window.localStorage.clear());
    await page.reload();

    await expect(page.getByText("YubiKey 5C NFC")).toBeVisible();
    // Backup Sync tile must show "—" (no fake 69% diff against mock 5C Nano)
    const backupTile = page.getByRole("button", { name: /Backup Sync/ });
    await expect(backupTile).toContainText("—");
    await expect(backupTile).not.toContainText("%");
    await expect(
      page.getByRole("button", { name: /Backup Diff/ }),
    ).toBeHidden();
  });

  test("security: rejects untrusted origins, omits live OATH codes from /api/scan, and enforces serial-bound PINs", async ({
    request,
  }) => {
    // 1. Untrusted browser Origin must be rejected with 403
    const forbidden = await request.post(`${TEST_SERVER}/api/scan`, {
      headers: { Origin: "https://evil.example" },
      data: {},
    });
    expect(forbidden.status()).toBe(403);

    // 2. Background /api/scan must NOT return live 6-digit OATH codes
    const scanRes = await request.post(`${TEST_SERVER}/api/scan`, {
      data: {},
    });
    expect(scanRes.ok()).toBeTruthy();
    const scanJson = await scanRes.json();
    expect(scanJson.device.oathAccounts.length).toBeGreaterThan(0);
    for (const acc of scanJson.device.oathAccounts) {
      expect(acc.code).toBe("");
    }

    // 3. On-demand /api/oath-codes returns live codes
    const codesRes = await request.post(`${TEST_SERVER}/api/oath-codes`);
    expect(codesRes.ok()).toBeTruthy();
    const codesJson = await codesRes.json();
    expect(codesJson.accounts[0].code).toMatch(/^\d{6}$/);

    // 4. Serial-binding guard: mismatched expectedSerial must NOT send PIN or delete passkey
    const wrongSerialScan = await request.post(`${TEST_SERVER}/api/scan`, {
      data: { fidoPin: "123456", expectedSerial: "99999999" },
    });
    const wrongSerialJson = await wrongSerialScan.json();
    expect(wrongSerialJson.device.passkeys).toEqual([]);
    expect(wrongSerialJson.device.fidoPinError).toBeNull();

    // 5. Matching serial parses `--csv` named columns into exact id, rpId, userName fields
    const unlockedScan = await request.post(`${TEST_SERVER}/api/scan`, {
      data: { fidoPin: "123456", expectedSerial: "28491042" },
    });
    const unlockedJson = await unlockedScan.json();
    expect(unlockedJson.device.passkeys[0]).toEqual({
      id: "cred_gh_01",
      rpId: "github.com",
      userName: "indiebuilder",
    });

    const wrongSerialDel = await request.post(
      `${TEST_SERVER}/api/delete-passkey`,
      {
        data: {
          credentialId: "cred_gh_01",
          fidoPin: "123456",
          expectedSerial: "99999999",
        },
      },
    );
    const wrongSerialDelJson = await wrongSerialDel.json();
    expect(wrongSerialDelJson.ok).toBe(false);
  });
});
