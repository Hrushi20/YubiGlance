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

    // Delete github.com -> runs `ykman fido credentials delete cred_gh_01 --pin 123456 --force`
    const githubRow = page
      .locator("div.group", { hasText: "github.com" })
      .first();
    await githubRow.hover();
    await githubRow.locator("button").click();

    await expect(page.getByText("github.com")).toBeHidden();
    await expect(page.getByRole("button", { name: /2\/100/ })).toBeVisible();

    // Reload and verify 2/100 persisted on CLI side
    await page.reload();
    await expect(page.getByRole("button", { name: /2\/100/ })).toBeVisible();
  });
});
