import { consumerInstallation } from "./consumer-installation.js";
import { expect, test } from "./installation.js";
import { upstreamFixture } from "./upstream.js";

test("simplified dashboard adds an MCP header, retains failed input, and replaces its token", async ({
  installation,
  page,
}, testInfo) => {
  const app = await consumerInstallation(installation);
  const upstream = await upstreamFixture();
  try {
    await page.context().addCookies(
      app.cookie.split("; ").map((pair) => {
        const at = pair.indexOf("=");
        return {
          name: pair.slice(0, at),
          value: pair.slice(at + 1),
          url: installation.url,
        };
      }),
    );
    await page.goto(`${installation.url}/catalog`);
    await expect(page).toHaveURL(`${installation.url}/connections`);
    await expect(
      page.getByRole("link", { name: "Provider Catalog" }),
    ).toHaveCount(0);
    await page
      .getByRole("button", { name: "Add Connection", exact: true })
      .click();
    for (const name of ["Notion", "Gmail", "Calendar"]) {
      await expect(
        page.getByRole("button", { name: new RegExp(`^${name}`) }),
      ).toBeVisible();
    }
    await expect(
      page.getByRole("button", { name: "Configure source" }),
    ).toHaveCount(0);
    await page.screenshot({
      path: testInfo.outputPath("add-connection-desktop.png"),
    });
    await page.getByRole("button", { name: /^Add MCP server/ }).click();
    await page.getByLabel("Connection name", { exact: true }).fill("Memories");
    await page
      .getByLabel("Server URL", { exact: true })
      .fill(upstream.endpoint);
    await expect(
      page.getByLabel("Protocol revision", { exact: true }),
    ).toBeHidden();
    await page.getByLabel("Authentication", { exact: true }).click();
    await page
      .getByRole("option", { name: "HTTP header", exact: true })
      .click();
    await page.getByLabel("Header name", { exact: true }).fill("X-Account-Key");
    await page
      .getByLabel("Header value or token", { exact: true })
      .fill("first-dashboard-key");
    await page
      .getByRole("button", { name: "Save Connection", exact: true })
      .click();
    await expect(page.getByRole("alert")).toContainText("Public access");
    await expect(
      page.getByLabel("Header value or token", { exact: true }),
    ).toHaveValue("first-dashboard-key");
    await page.getByText("Advanced settings", { exact: true }).click();
    await page.getByLabel("Network access", { exact: true }).click();
    await page
      .getByRole("option", { name: "Internal target", exact: true })
      .click();
    await page.getByRole("checkbox").check();
    await page
      .getByRole("button", { name: "Save Connection", exact: true })
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page
      .getByRole("button", { name: "Inspect Memories", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Test connection", exact: true })
      .click();
    await expect(page.getByRole("status")).toContainText("Connection checked");
    expect(
      upstream.calls
        .filter((call) => call.method === "tools/list")
        .map((call) => call.apiKey),
    ).toEqual(["first-dashboard-key"]);
    await page
      .getByRole("button", { name: "Update token", exact: true })
      .click();
    await page
      .getByLabel("New token", { exact: true })
      .fill("replacement-dashboard-key");
    await page
      .getByRole("button", { name: "Save Connection", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "Test connection", exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Test connection", exact: true })
      .click();
    await expect(page.getByRole("status")).toContainText("Connection checked");
    expect(
      upstream.calls
        .filter((call) => call.method === "tools/list")
        .map((call) => call.apiKey),
    ).toEqual(["first-dashboard-key", "replacement-dashboard-key"]);
    await expect(page.getByRole("dialog")).not.toContainText(
      "replacement-dashboard-key",
    );
    await page.keyboard.press("Escape");
    const group = await app.group("Admin");
    await page
      .getByRole("link", { name: "Access Groups", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Inspect Admin", exact: true })
      .click();
    await page.getByLabel("Add a connection", { exact: true }).click();
    await page
      .getByRole("option", { name: "Memories · MCP server", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Grant All tools", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "Remove Memories grant", exact: true }),
    ).toBeVisible();
    await expect(page.getByText(group.resource, { exact: true })).toBeVisible();
    await page
      .context()
      .grantPermissions(["clipboard-read", "clipboard-write"], {
        origin: installation.url,
      });
    await page
      .getByRole("button", { name: "Copy MCP URL", exact: true })
      .click();
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toBe(group.resource);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({
      path: testInfo.outputPath("access-group-mobile.png"),
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  } finally {
    await app.server.stop();
    await upstream.close();
  }
});
