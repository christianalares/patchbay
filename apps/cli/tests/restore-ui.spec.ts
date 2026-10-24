import { join } from "node:path";
import { catalogFixture } from "./catalog.js";
import { expect, test } from "./installation.js";
import { identifier } from "./management.js";
import { restoreFixture, restoreOwnerPassword } from "./restore-fixture.js";
import { upstreamFixture } from "./upstream.js";

test("Owner Settings and CLI expose the same repair report and failed review retains safe input", async ({
  installation,
  page,
}) => {
  test.setTimeout(60_000);
  const source = await catalogFixture();
  const upstream = await upstreamFixture();
  try {
    const fixture = await restoreFixture(
      installation,
      async (headers) => {
        const created = await fetch(
          `${installation.url}/api/management/v1/access-groups`,
          {
            method: "POST",
            headers,
            body: JSON.stringify({ name: "Archived policy" }),
          },
        );
        expect(created.status).toBe(200);
        const group = await created.json();
        const saved = await fetch(
          `${installation.url}/api/management/v1/connections`,
          {
            method: "POST",
            headers,
            body: JSON.stringify({
              name: "Work notes",
              providerName: "Notes",
              endpoint: upstream.endpoint,
              network: "internal",
              allowPlaintextCredentials: true,
              protocolVersion: "2026-07-28",
              credential: {
                type: "bearer",
                secret: "private-ui-recovery-canary",
              },
            }),
          },
        );
        expect(saved.status).toBe(200);
        const connection = await saved.json();
        const granted = await fetch(
          `${installation.url}/api/management/v1/access-groups/${group.id}/grants/${connection.id}`,
          {
            method: "PUT",
            headers,
            body: JSON.stringify({
              revision: group.revision,
              mode: "read-only",
            }),
          },
        );
        expect(granted.status).toBe(200);
        const catalogBase = `${installation.url}/api/management/v1/catalog`;
        const catalogResponse = await fetch(catalogBase, { headers });
        const current = await catalogResponse.json();
        const input = {
          revision: current.source.revision,
          source: {
            url: source.url,
            catalogId: "controlled",
            publicKeys: [source.key.publicKey],
            enabled: true,
            development: true,
          },
        };
        const preview = await fetch(`${catalogBase}/source/preview`, {
          method: "POST",
          headers,
          body: JSON.stringify(input),
        });
        expect(preview.status).toBe(200);
        const sourcePreview = await preview.json();
        const configured = await fetch(`${catalogBase}/source`, {
          method: "POST",
          headers,
          body: JSON.stringify({
            ...input,
            confirmation: sourcePreview.confirmation,
          }),
        });
        expect(configured.status).toBe(200);
        const refreshed = await fetch(`${catalogBase}/refresh`, {
          method: "POST",
          headers,
          body: "{}",
        });
        expect(refreshed.status).toBe(200);
      },
      ["--dev-catalog"],
    );
    const destination = join(installation.directory, "browser-copy");
    const restored = await fixture.restore(destination).result();
    expect(restored.code, restored.stderr).toBe(0);
    const server = installation.launch([
      "serve",
      "--data-dir",
      destination,
      "--port",
      String(installation.port),
      "--origin",
      installation.url,
      "--dev-catalog",
    ]);
    await server.ready();
    await page.goto(`${installation.url}/login`);
    await page.getByLabel("Owner identifier", { exact: true }).fill(identifier);
    await page
      .getByLabel("Password", { exact: true })
      .fill(restoreOwnerPassword);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.getByRole("link", { name: "Settings", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Recovery review", exact: true }),
    ).toBeVisible();
    await page.screenshot({
      path: test
        .info()
        .outputPath("restore-settings-review-required-desktop.png"),
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({
      path: test
        .info()
        .outputPath("restore-settings-review-required-mobile.png"),
      fullPage: true,
    });
    await page.setViewportSize({ width: 1280, height: 800 });
    const group = page.getByRole("region", {
      name: "Access Group Archived policy",
    });
    await group
      .getByLabel("Current Owner password", { exact: true })
      .fill("wrong but valid length password");
    const confirmation = group.getByRole("checkbox", {
      name: "I reviewed this group's current policy and the archived snapshot",
    });
    await group
      .getByRole("button", { name: "Review group policy", exact: true })
      .click();
    await expect(confirmation).toHaveAttribute("aria-invalid", "true");
    const confirmationErrorId =
      await confirmation.getAttribute("aria-describedby");
    await expect(group.locator(`[id="${confirmationErrorId}"]`)).toContainText(
      "Confirm your review",
    );
    await confirmation.check();
    await group
      .getByRole("button", { name: "Review group policy", exact: true })
      .click();
    await expect(group.getByRole("alert")).toContainText("incorrect");
    await expect(
      group.getByLabel("Current Owner password", { exact: true }),
    ).toHaveValue("wrong but valid length password");
    await group
      .getByLabel("Current Owner password", { exact: true })
      .fill(restoreOwnerPassword);
    await group
      .getByRole("button", { name: "Review group policy", exact: true })
      .click();
    await expect(group.getByText("reviewed", { exact: true })).toBeVisible();
    const credentials = await page.request.post(
      `${installation.url}/api/management/v1/credentials`,
      {
        headers: { Origin: installation.url, "X-Patchbay-Request": "1" },
        data: { label: "Repair CLI", password: restoreOwnerPassword, days: 30 },
      },
    );
    expect(credentials.status()).toBe(200);
    const credential = await credentials.json();
    const cli = await installation
      .launch(
        ["backup", "repairs", "--url", installation.url, "--json"],
        false,
        undefined,
        { PATCHBAY_MANAGEMENT_TOKEN: credential.token },
      )
      .result();
    expect(cli.code, cli.stderr).toBe(0);
    expect(JSON.parse(cli.stdout).groups[0].state).toBe("reviewed");
    expect(cli.stdout).not.toContain(credential.token);
    await page.screenshot({
      path: test.info().outputPath("restore-settings-desktop.png"),
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({
      path: test.info().outputPath("restore-settings-mobile.png"),
      fullPage: true,
    });
    await server.stop();
  } finally {
    await source.close();
    await upstream.close();
  }
});
