import {
  catalogOAuthPublicSetup,
  providerDefinitionSchema,
  upstreamOAuthSetupSchema,
} from "@patchbay/contracts";
import { definition } from "./catalog.js";
import { consumerInstallation } from "./consumer-installation.js";
import { expect, test } from "./installation.js";
import { upstreamOAuthFixture } from "./upstream-oauth.js";

for (const provider of [
  { id: "notion", name: "Notion", endpoint: "https://mcp.notion.com/mcp" },
  { id: "railway", name: "Railway", endpoint: "https://mcp.railway.com" },
  { id: "neon", name: "Neon", endpoint: "https://mcp.neon.tech/mcp" },
  {
    id: "cloudflare",
    name: "Cloudflare",
    endpoint: "https://mcp.cloudflare.com/mcp",
  },
]) {
  test(`${provider.name} opens consent without app credentials and keeps two authorizations independent`, async ({
    installation,
    page,
  }) => {
    test.setTimeout(60_000);
    const app = await consumerInstallation(installation);
    const upstream = await upstreamOAuthFixture(true);
    await app.server.stop();
    const server = installation.serve([
      "--origin",
      installation.url,
      "--dev-consumer-oauth",
      "--dev-upstream-oauth",
      "--dev-catalog",
    ]);
    await server.ready();
    async function request(path: string, input?: unknown) {
      const response = await fetch(
        `${installation.url}/api/management/v1/${path}`,
        {
          method: input === undefined ? "GET" : "POST",
          headers: app.headers,
          ...(input === undefined ? {} : { body: JSON.stringify(input) }),
        },
      );
      const body = await response.json();
      expect(response.status, JSON.stringify(body)).toBe(200);
      return body;
    }
    try {
      const catalog = await request("catalog");
      const released = catalog.providers.find(
        (entry: { origin: string; providerId: string }) => {
          return entry.origin === "bundled" && entry.providerId === provider.id;
        },
      );
      expect(released.setups[0]).toMatchObject({
        id: "hosted-mcp",
        profile: "mcp-http-v1",
        authentication: "oauth-code",
        endpoint: provider.endpoint,
      });
      const fork = await request("catalog/local/fork", {
        origin: "bundled",
        providerId: provider.id,
        revision: released.revision,
        digest: released.digest,
      });
      const definition = providerDefinitionSchema.parse(
        JSON.parse(fork.definitionJson),
      );
      const setup = definition.setups.find(
        (entry) => entry.id === "hosted-mcp",
      );
      if (
        !setup ||
        !("url" in setup.target) ||
        setup.authentication.type !== "oauth-code"
      ) {
        throw new Error("Missing released Notion OAuth setup");
      }
      // Owner-controlled test fork: retain the release's authentication recipe,
      // replacing only its exact destinations with one controlled upstream origin.
      definition.setups = [setup];
      setup.target.url = upstream.resource.endpoint;
      const oauth = setup.authentication.setup;
      oauth.issuer = upstream.origin;
      oauth.resource = upstream.resource.endpoint;
      oauth.metadataEndpoint = `${upstream.origin}/metadata`;
      oauth.resourceMetadataEndpoint = `${upstream.origin}/resource-metadata`;
      oauth.authorizationEndpoint = `${upstream.origin}/authorize`;
      oauth.tokenEndpoint = `${upstream.origin}/token`;
      oauth.registrationEndpoint = `${upstream.origin}/register`;
      upstream.controls.scope = oauth.scopes.join(" ");
      upstream.controls.uniqueTokens = true;
      const local = await request(
        `catalog/local/import?providerId=${fork.providerId}&revision=1`,
        definition,
      );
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
      const ids: string[] = [];
      for (const account of ["private", "work"]) {
        upstream.controls.account = account;
        upstream.controls.registrationMode =
          account === "work" ? "denied" : "normal";
        await page.goto(`${installation.url}/connections`);
        await page
          .getByRole("link", { name: "Add Connection", exact: true })
          .click();
        await expect(
          page.getByRole("link", { name: provider.name, exact: true }),
        ).toHaveCount(1);
        await page
          .getByRole("link", {
            name: `${provider.name} (custom app)`,
            exact: true,
          })
          .click();
        await expect(
          page.getByLabel("Integration token", { exact: true }),
        ).toHaveCount(0);
        await page
          .getByLabel("Connection name", { exact: true })
          .fill(`${provider.name} ${account}`);
        await page
          .getByLabel("Account or workspace", { exact: true })
          .fill(account);
        await page
          .getByLabel("Pages or resources to share", { exact: true })
          .fill("Chosen at consent");
        await page.getByText("Advanced settings", { exact: true }).click();
        await page.getByLabel("Network permission", { exact: true }).click();
        await page
          .getByRole("option", {
            name: "Explicit internal destination permission",
            exact: true,
          })
          .click();
        await page
          .getByRole("checkbox", {
            name: "Allow sending this token over unencrypted HTTP",
            exact: true,
          })
          .check();
        await page
          .getByRole("button", { name: "Continue", exact: true })
          .click();
        await page
          .getByRole("button", {
            name: `Continue to ${provider.name}`,
            exact: true,
          })
          .click();
        if (account === "work") {
          await expect(page.getByRole("alert")).toBeVisible();
          await expect(page.getByRole("main")).not.toContainText(
            "registration-secret-canary",
          );
          await expect(
            page.getByRole("button", { name: "Save app setup", exact: true }),
          ).toHaveCount(0);
          const connections = await request("connections");
          expect(connections).toHaveLength(2);
          const awaiting = connections.find(
            (entry: { name: string }) => entry.name === `${provider.name} work`,
          );
          expect(awaiting.credential.configured).toBe(false);
          const previous = await request(`connections/${ids[0]}`);
          expect(previous.credential.configured).toBe(true);

          // An Owner cannot replace the recipe's pinned resource metadata URL
          // during setup, even with a reachable destination on the same origin.
          const wrongSetup = upstreamOAuthSetupSchema.parse(
            catalogOAuthPublicSetup(setup),
          );
          for (const endpoint of [
            wrongSetup.metadataEndpoint,
            wrongSetup.resourceMetadataEndpoint,
            wrongSetup.authorizationEndpoint,
            wrongSetup.tokenEndpoint,
            wrongSetup.registrationEndpoint,
          ]) {
            if (endpoint) {
              endpoint.network = "internal";
              endpoint.allowLoopbackHttp = true;
            }
          }
          if (!wrongSetup.resourceMetadataEndpoint) {
            throw new Error("Missing resource metadata endpoint");
          }
          wrongSetup.resourceMetadataEndpoint.url = `${upstream.origin}/unapproved-metadata`;
          const before = upstream.traffic.length;
          const rejected = await fetch(
            `${installation.url}/api/management/v1/connections/${awaiting.id}/oauth/setup`,
            {
              method: "POST",
              headers: app.headers,
              body: JSON.stringify({
                revision: awaiting.revision,
                setup: wrongSetup,
              }),
            },
          );
          expect(rejected.status).toBe(503);
          const failure = await rejected.json();
          expect(failure.error.code).toBe("UPSTREAM_OAUTH_INVALID");
          expect(upstream.traffic).toHaveLength(before);
          upstream.controls.registrationMode = "normal";
          await page
            .getByRole("button", {
              name: `Sign in to ${provider.name}`,
              exact: true,
            })
            .click();
        }
        await expect(
          page.getByRole("heading", {
            name: "Confirm upstream account",
            exact: true,
          }),
        ).toBeVisible();
        await page
          .getByRole("button", {
            name: "Confirm and use this account",
            exact: true,
          })
          .click();
        await page
          .getByRole("button", { name: "Refresh tools", exact: true })
          .click();
        await expect(page.getByRole("status")).toContainText("Tools refreshed");
        const connections = await request("connections");
        const connection = connections.find(
          (entry: { name: string }) =>
            entry.name === `${provider.name} ${account}`,
        );
        expect(connection.catalog.applied.providerId).toBe(local.providerId);
        expect(connection.credential.configured).toBe(true);
        ids.push(connection.id);
        await page.keyboard.press("Escape");
      }
      expect(new Set(ids).size).toBe(2);
      expect(
        upstream.traffic.filter((call) => call.path === "/register"),
      ).toHaveLength(3);
      expect(
        upstream.traffic.filter((call) => call.path === "/token"),
      ).toHaveLength(2);
      const authorizations = upstream.traffic.filter(
        (call) => call.path === "/authorize",
      );
      expect(authorizations).toHaveLength(2);
      for (const call of authorizations) {
        const query = new URL(call.url).searchParams;
        expect(query.get("code_challenge_method")).toBe("S256");
        expect(query.get("resource")).toBe(upstream.resource.endpoint);
        expect(query.get("scope")).toBe(oauth.scopes.join(" "));
      }
      expect(
        new URL(authorizations[0]?.url ?? "").searchParams.get("state"),
      ).not.toBe(
        new URL(authorizations[1]?.url ?? "").searchParams.get("state"),
      );
      expect(
        new URL(authorizations[0]?.url ?? "").searchParams.get("client_id"),
      ).not.toBe(
        new URL(authorizations[1]?.url ?? "").searchParams.get("client_id"),
      );
      const credentials = upstream.resource.calls
        .filter((call) => call.method === "tools/list")
        .map((call) => call.authorization);
      expect(credentials).toHaveLength(2);
      expect(credentials[0]).toContain("access-private-");
      expect(credentials[1]).toContain("access-work-");
      expect(credentials[0]).not.toBe(credentials[1]);
      // Browser consent navigations share the loopback hostname with this test
      // installation. Backend metadata, registration and token requests must not
      // forward its cookies, even in this controlled same-host fixture.
      expect(
        upstream.traffic
          .filter((call) => call.path !== "/authorize")
          .every((call) => !call.cookie),
      ).toBe(true);
    } finally {
      await server.stop();
      await upstream.close();
    }
  });
}

test("custom catalog OAuth can explicitly approve an internal issuer on another origin", async ({
  installation,
  page,
}) => {
  const app = await consumerInstallation(installation);
  const upstream = await upstreamOAuthFixture();
  await app.server.stop();
  const server = installation.serve([
    "--origin",
    installation.url,
    "--dev-consumer-oauth",
    "--dev-upstream-oauth",
    "--dev-catalog",
  ]);
  await server.ready();
  try {
    const {
      clientId: _id,
      clientSecret: _secret,
      ...baseSetup
    } = upstream.setup("work");
    const setup = {
      ...baseSetup,
      registration: "dynamic",
      clientAuthMethod: "none",
      registrationEndpoint: {
        url: `${upstream.origin}/register`,
        network: "internal",
        allowLoopbackHttp: true,
      },
    };
    const provider = {
      ...definition("internal-oauth", 1, upstream.resource.endpoint),
      name: "Internal OAuth",
      setups: [
        {
          ...definition().setups[0],
          target: {
            url: upstream.resource.endpoint,
            protocolVersion: "2026-07-28",
          },
          authentication: {
            type: "oauth-code",
            setup: {
              ...setup,
              metadataEndpoint: setup.metadataEndpoint.url,
              resourceMetadataEndpoint: setup.resourceMetadataEndpoint.url,
              authorizationEndpoint: setup.authorizationEndpoint.url,
              tokenEndpoint: setup.tokenEndpoint.url,
              registrationEndpoint: setup.registrationEndpoint.url,
            },
          },
        },
      ],
    };
    const imported = await fetch(
      `${installation.url}/api/management/v1/catalog/local/import`,
      {
        method: "POST",
        headers: app.headers,
        body: JSON.stringify(provider),
      },
    );
    expect(imported.status).toBe(200);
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
    await page.goto(`${installation.url}/connections`);
    await page
      .getByRole("link", { name: "Add Connection", exact: true })
      .click();
    await page
      .getByRole("link", { name: "Internal OAuth (custom app)", exact: true })
      .click();
    await page
      .getByLabel("Connection name", { exact: true })
      .fill("Internal OAuth");
    await page.getByLabel("Account or workspace", { exact: true }).fill("Work");
    await page
      .getByLabel("Pages or resources to share", { exact: true })
      .fill("Provider consent");
    await page.getByText("Advanced settings", { exact: true }).click();
    await page.getByLabel("Network permission", { exact: true }).click();
    await page
      .getByRole("option", {
        name: "Explicit internal destination permission",
        exact: true,
      })
      .click();
    await page
      .getByRole("checkbox", {
        name: "Allow sending this token over unencrypted HTTP",
        exact: true,
      })
      .check();
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page
      .getByRole("button", { name: "Continue to Internal OAuth", exact: true })
      .click();
    await expect(page.getByRole("alert")).toBeVisible();
    expect(upstream.traffic).toHaveLength(0);
    await expect(
      page.getByLabel("OAuth app setup JSON", { exact: true }),
    ).toBeHidden();
    await page.getByText("Advanced OAuth setup", { exact: true }).click();
    await page
      .getByLabel("OAuth app setup JSON", { exact: true })
      .fill(JSON.stringify(setup));
    await page
      .getByRole("button", { name: "Save advanced app setup", exact: true })
      .click();
    await expect(
      page.getByText("Saved app setup — review before authorization", {
        exact: true,
      }),
    ).toBeAttached();
    await page
      .getByRole("button", { name: "Sign in to Internal OAuth", exact: true })
      .click();
    await expect(
      page.getByRole("heading", {
        name: "Confirm upstream account",
        exact: true,
      }),
    ).toBeVisible();
    await page
      .getByRole("button", {
        name: "Confirm and use this account",
        exact: true,
      })
      .click();
    await page
      .getByRole("button", { name: "Refresh tools", exact: true })
      .click();
    await expect(page.getByRole("status")).toContainText("Tools refreshed");
    expect(
      upstream.traffic.filter((call) => call.path === "/register"),
    ).toHaveLength(1);
  } finally {
    await server.stop();
    await upstream.close();
  }
});
