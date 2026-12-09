import { expect, test } from "@playwright/test";

test.describe("YubiKey Menu Bar Visualizer", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
  });

  test("menu bar telemetry badge toggles anchored popover", async ({ page }) => {
    const trayBtn = page.getByRole("button", { name: /14\/100/ });
    await expect(trayBtn).toBeVisible();
    await expect(page.getByText("YubiKey 5C NFC")).toBeVisible();

    // Hide popover
    await trayBtn.click();
    await expect(page.getByText("YubiKey 5C NFC")).toBeHidden();

    // Reopen popover
    await trayBtn.click();
    await expect(page.getByText("YubiKey 5C NFC")).toBeVisible();
  });

  test("bottom simulator dock highlights ONLY the selected preset and switches models", async ({
    page,
  }) => {
    const cases = [
      { label: "5C Nano (5.4)", model: "YubiKey 5C Nano", telemetry: "21/25" },
      { label: "YubiKey Bio", model: "YubiKey Bio - FIDO", telemetry: "8/25" },
      { label: "Security Key", model: "Security Key NFC", telemetry: "6/100" },
      { label: "Unplugged", model: "No YubiKey", telemetry: "—" },
      { label: "5C NFC (5.7)", model: "YubiKey 5C NFC", telemetry: "14/100" },
    ];

    for (const c of cases) {
      const btn = page.getByRole("button", { name: c.label, exact: true });
      await btn.click();

      // Strictly ONE button has aria-pressed="true"
      await expect(btn).toHaveAttribute("aria-pressed", "true");
      await expect(page.locator('button[aria-pressed="true"]')).toHaveCount(1);

      await expect(page.getByText(c.model)).toBeVisible();
      await expect(
        page.getByRole("button", { name: new RegExp(c.telemetry) }),
      ).toBeVisible();
    }
  });

  test("light and dark macOS appearance toggle works", async ({ page }) => {
    const html = page.locator("html");
    await expect(html).toHaveAttribute("data-theme", "light");

    await page.getByTitle("Appearance").click();
    await expect(html).toHaveAttribute("data-theme", "dark");

    await page.getByTitle("Appearance").click();
    await expect(html).toHaveAttribute("data-theme", "light");
  });

  test("2x2 Control Center action tiles work (Touch Guard, Quick 2FA, Backup Sync, FIDO PIN)", async ({
    page,
  }) => {
    // 1. Touch Guard toggle
    const touchGuard = page.getByRole("button", { name: /Touch Guard/ });
    await expect(touchGuard).toContainText("Off");
    await touchGuard.click();
    await expect(touchGuard).toContainText("On");
    await touchGuard.click();
    await expect(touchGuard).toContainText("Off");

    // 2. Quick 2FA Copy tile
    const quickTile = page.getByRole("button", { name: /GitHub\s+\d{3}\s+\d{3}/ }).first();
    await quickTile.click();
    await expect(page.getByText("Copied").first()).toBeVisible();

    // 3. Backup Sync opens Diff tray and Copy Recovery List works
    await page.getByRole("button", { name: /Backup Sync/ }).click();
    await expect(page.getByText("aws.amazon.com")).toBeVisible();
    const exportBtn = page.getByRole("button", { name: /Copy Recovery List/ });
    await exportBtn.click();
    await expect(page.getByRole("button", { name: "Copied", exact: true })).toBeVisible();

    // 4. FIDO PIN toggle locks & unlocks Passkeys tray
    const pinTile = page.getByRole("button", { name: /FIDO PIN/ });
    await expect(pinTile).toContainText("Unlocked");
    await pinTile.click();
    await expect(pinTile).toContainText("Locked");

    await page.getByRole("button", { name: /Passkeys & Certs/ }).click();
    const unlockBtn = page.getByRole("button", { name: "Unlock FIDO PIN" });
    await expect(unlockBtn).toBeVisible();
    await unlockBtn.click();
    await expect(page.getByText("github.com")).toBeVisible();
  });

  test("2FA Codes tray filters, copies, and unlocks touch credentials", async ({
    page,
  }) => {
    const filter = page.getByPlaceholder("Filter");
    await expect(filter).toBeVisible();

    // Filter to Cloudflare
    await filter.fill("Cloudflare");
    await expect(page.getByRole("button", { name: /Cloudflare/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /Linear/ })).toBeHidden();

    // Copy Cloudflare code
    await page.getByRole("button", { name: /Cloudflare/ }).click();
    await expect(page.getByText("Copied")).toBeVisible();

    // Clear filter and unlock touch-protected AWS Root
    await filter.fill("AWS Root");
    const awsRow = page.getByRole("button", { name: /AWS Root/ });
    await expect(awsRow).toContainText("Touch");
    await awsRow.click();
    await expect(awsRow).not.toContainText("Touch");
    await expect(awsRow).toContainText(/\d{3}\s+\d{3}/);
  });

  test("Passkeys & Certs tray displays PIV expiry and deletes passkeys", async ({
    page,
  }) => {
    await page.getByRole("button", { name: /Passkeys & Certs/ }).click();
    await expect(page.getByText("github.com")).toBeVisible();
    await expect(page.getByText("PIV 9a · ECCP256")).toBeVisible();
    await expect(page.getByText("14d")).toBeVisible();

    // Delete first passkey (github.com) requires 2-step confirmation
    const githubRow = page.locator("div.group", { hasText: "github.com" }).first();
    await githubRow.hover();
    await githubRow.locator("button").click();

    // Cancel keeps the passkey intact
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(page.getByText("github.com")).toBeVisible();

    // Confirm Delete removes passkey and decrements telemetry 14/100 -> 13/100
    await githubRow.hover();
    await githubRow.locator("button").click();
    await page.getByRole("button", { name: "Delete", exact: true }).click();

    await expect(page.getByText("github.com")).toBeHidden();
    await expect(page.getByRole("button", { name: /13\/100/ })).toBeVisible();
  });

  test("Unplugged state opens Offline Vault on click", async ({ page }) => {
    await page.getByRole("button", { name: "Unplugged", exact: true }).click();
    await expect(page.getByText("Insert key or tap NFC")).toBeVisible();

    await page.getByRole("button", { name: "Vault", exact: true }).click();
    await expect(page.getByRole("button", { name: /Copy Recovery List/ })).toBeVisible();
  });
});
