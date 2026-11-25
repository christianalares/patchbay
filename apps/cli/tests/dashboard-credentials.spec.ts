import type { Route } from "@playwright/test";
import { consumerInstallation } from "./consumer-installation.js";
import { expect, test } from "./installation.js";
import { identifier, password } from "./management.js";
import { upstreamFixture } from "./upstream.js";

test("saved credential loading offers recovery without an empty verdict or lost draft", async ({
  installation,
  page,
}) => {
  const app = await consumerInstallation(installation);
  const upstream = await upstreamFixture();
  try {
    const connections = [];
    for (const name of ["Bank recovery fixture", "Books recovery fixture"]) {
      const response = await fetch(
        `${installation.url}/api/management/v1/connections`,
        {
          method: "POST",
          headers: app.headers,
          body: JSON.stringify({
            name,
            providerName: "Bank Data",
            endpoint: upstream.endpoint,
            network: "internal",
            allowPlaintextCredentials: true,
            protocolVersion: "2025-11-25",
            credential: { type: "bearer", secret: `${name}-fixture` },
          }),
        },
      );
      expect(response.status).toBe(200);
      connections.push(await response.json());
    }
    const connection = connections[0];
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
    const savedConnectionsRead = page.waitForResponse(async (response) => {
      if (
        response.request().method() !== "GET" ||
        !new URL(response.url()).pathname.startsWith("/_serverFn/")
      ) {
        return false;
      }
      const body = await response.text();
      return (
        body.includes("Bank recovery fixture") &&
        body.includes("Books recovery fixture")
      );
    });
    await page.goto(
      `${installation.url}/connections/${connection.id}/authentication`,
    );
    await expect(
      page.getByRole("link", { name: "Add credential", exact: true }),
    ).toBeVisible();
    await page.getByRole("link", { name: "Tools", exact: true }).click();
    await page
      .getByRole("link", { name: "Authentication", exact: true })
      .click();
    await expect(
      page.getByRole("link", { name: "Add credential", exact: true }),
    ).toBeVisible();
    const savedConnectionsResponse = await savedConnectionsRead;
    const savedConnectionsPath = new URL(savedConnectionsResponse.url())
      .pathname;
    let failures = 0;
    const failSavedConnections = (route: Route) => {
      if (
        route.request().method() === "GET" &&
        new URL(route.request().url()).pathname === savedConnectionsPath
      ) {
        failures++;
        return route.abort("failed");
      }
      return route.continue();
    };
    await page.route("**/_serverFn/**", failSavedConnections);
    await page
      .getByText("Consolidate a saved Connection", { exact: true })
      .click();
    await expect(page.getByRole("alert")).toContainText(
      "Could not refresh saved Connections",
    );
    await expect(page.getByText(/No compatible saved Connections/)).toHaveCount(
      0,
    );
    await page.unroute("**/_serverFn/**");
    await page
      .getByRole("button", { name: "Retry saved Connections", exact: true })
      .click();
    await expect(page.getByRole("alert")).toHaveCount(0);
    const label = page.getByLabel("Scope name", { exact: true });
    await label.fill("Bookkeeping draft");
    await page.route("**/_serverFn/**", failSavedConnections);
    const beforeRefetch = failures;
    await page.evaluate(() =>
      window.dispatchEvent(new Event("visibilitychange")),
    );
    await expect.poll(() => failures).toBeGreaterThan(beforeRefetch);
    await expect(page.getByRole("alert")).toContainText(
      "Your draft is retained",
    );
    await expect(label).toHaveValue("Bookkeeping draft");
    await page.unroute("**/_serverFn/**");
    await page
      .getByRole("button", { name: "Retry saved Connections", exact: true })
      .click();
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(label).toHaveValue("Bookkeeping draft");
  } finally {
    await upstream.close();
    await app.server.stop();
  }
});

test("credential cards and tool groups explain bank routing, and scoped token edits keep failed drafts", async ({
  installation,
  page,
}, info) => {
  test.setTimeout(60_000);
  const app = await consumerInstallation(installation);
  const upstream = await upstreamFixture();
  const bankTools = [
    "list_all_bank_accounts",
    "list_all_bank_transactions",
    "summarize_all_bank_transactions",
    "list_bookkeeping_transactions",
    "list_bookkeeping_invoices",
    "list_bookkeeping_documents",
    "list_bookkeeping_history",
  ];
  const bookTools = [
    "record_bookkeeping_document",
    "record_bookkeeping_invoice",
    "record_bookkeeping_transaction",
  ];
  const tools = (names: string[]) =>
    names.map((name) => ({
      name,
      inputSchema: { type: "object", properties: {} },
    }));
  upstream.controls.scopedTools = {
    "Bearer bank-fixture": tools(bankTools),
    "Bearer books-fixture": tools([...bankTools.slice(3), ...bookTools]),
  };
  try {
    const created = await fetch(
      `${installation.url}/api/management/v1/connections`,
      {
        method: "POST",
        headers: app.headers,
        body: JSON.stringify({
          name: "bank",
          providerName: "Bank Data",
          endpoint: upstream.endpoint,
          network: "internal",
          allowPlaintextCredentials: true,
          protocolVersion: "2025-11-25",
          credential: { type: "bearer", secret: "bank-fixture" },
        }),
      },
    );
    const connection = await created.json();
    expect(created.status).toBe(200);
    await fetch(
      `${installation.url}/api/management/v1/connections/${connection.id}/probe`,
      { method: "POST", headers: app.headers },
    );
    await page.goto(`${installation.url}/login`);
    await page.getByLabel("Email", { exact: true }).fill(identifier);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.getByRole("link", { name: "Inspect bank", exact: true }).click();
    await page
      .getByRole("link", { name: "Authentication", exact: true })
      .click();
    await page
      .getByRole("link", { name: "Add credential", exact: true })
      .click();
    await expect(page).toHaveURL(/\/credentials\/new$/);
    await page
      .getByLabel("Credential name", { exact: true })
      .fill("Bookkeeping");
    await page
      .getByLabel("Source account or resource", { exact: true })
      .fill("Bank Data service installation");
    await page
      .getByLabel("Bearer token", { exact: true })
      .fill("books-fixture");
    await page.getByRole("checkbox").check();
    await page
      .getByRole("button", { name: "Add credential", exact: true })
      .click();
    const primary = page.getByRole("article", {
      name: "Default token credential",
      exact: true,
    });
    const bookkeeping = page.getByRole("article", {
      name: "Bookkeeping credential",
      exact: true,
    });
    await expect(bookkeeping).toContainText("No tools currently assigned");
    await page
      .getByRole("button", { name: "Refresh tools", exact: true })
      .click();
    await expect(bookkeeping).toContainText("Used by 3 tools");
    await expect(primary).toContainText("Used by 7 tools");
    await expect(primary).toContainText("List bookkeeping invoices");
    await expect(bookkeeping).toContainText("Record bookkeeping invoice");
    await expect(bookkeeping).not.toContainText("List bookkeeping invoices");
    await page.setViewportSize({ width: 1440, height: 1100 });
    await page.screenshot({
      path: info.outputPath("bank-credentials-light.png"),
      fullPage: true,
      animations: "disabled",
    });
    await page
      .getByRole("combobox", { name: "Color theme", exact: true })
      .click();
    await page.getByRole("option", { name: "Dark", exact: true }).click();
    await page.screenshot({
      path: info.outputPath("bank-credentials-dark.png"),
      fullPage: true,
      animations: "disabled",
    });
    await page.setViewportSize({ width: 390, height: 844 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: info.outputPath("bank-credentials-mobile.png"),
      fullPage: true,
      animations: "disabled",
    });
    await page.getByRole("link", { name: "Tools", exact: true }).click();
    await expect(
      page.getByText("Uses Bookkeeping", { exact: true }),
    ).toHaveCount(3);
    await expect(
      page.getByText("Uses Default token", { exact: true }),
    ).toHaveCount(7);
    await page.getByLabel("Search tools", { exact: true }).fill("record");
    await expect(
      page.getByText("Uses Bookkeeping", { exact: true }),
    ).toHaveCount(3);
    await expect(
      page.getByText("Uses Default token", { exact: true }),
    ).toHaveCount(0);
    await page.setViewportSize({ width: 1440, height: 1100 });
    await page.getByLabel("Search tools", { exact: true }).fill("");
    await page.screenshot({
      path: info.outputPath("bank-tools-dark.png"),
      fullPage: true,
      animations: "disabled",
    });
    await page
      .getByRole("link", { name: "Authentication", exact: true })
      .click();
    await page
      .getByRole("link", { name: "Replace Bookkeeping token", exact: true })
      .click();
    await page.reload();
    await page
      .getByLabel("Replacement token", { exact: true })
      .fill("replacement-draft-canary");
    const current = await (
      await fetch(
        `${installation.url}/api/management/v1/connections/${connection.id}`,
        { headers: app.headers },
      )
    ).json();
    const edited = await fetch(
      `${installation.url}/api/management/v1/connections/${connection.id}`,
      {
        method: "PATCH",
        headers: app.headers,
        body: JSON.stringify({
          revision: current.revision,
          name: "bank changed",
          providerName: current.providerName,
          endpoint: current.endpoint,
          network: current.network,
          allowPlaintextCredentials: current.allowPlaintextCredentials,
          protocolVersion: current.protocolVersion,
          credential: { type: "bearer" },
        }),
      },
    );
    expect(edited.status).toBe(200);
    await page
      .getByRole("button", { name: "Save replacement token", exact: true })
      .click();
    await expect(page.getByRole("alert")).toContainText("changed");
    await expect(
      page.getByLabel("Replacement token", { exact: true }),
    ).toHaveValue("replacement-draft-canary");
    await page.getByRole("link", { name: "Cancel", exact: true }).click();
    await page
      .getByRole("button", { name: "Remove Bookkeeping", exact: true })
      .click();
    await expect(page.getByRole("alertdialog")).toContainText(
      "Remove Bookkeeping?",
    );
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(bookkeeping).toBeVisible();
    await page
      .getByRole("link", { name: "Connections", exact: true })
      .first()
      .click();
    await page
      .getByLabel("Search connections", { exact: true })
      .fill("Bookkeeping");
    await expect(
      page.getByRole("link", { name: "Inspect bank changed", exact: true }),
    ).toBeVisible();
    await page.screenshot({
      path: info.outputPath("connections-dark.png"),
      fullPage: true,
      animations: "disabled",
    });
  } finally {
    await upstream.close();
    await app.server.stop();
  }
});
