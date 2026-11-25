import { consumerInstallation, initialize } from "./consumer-installation.js";
import { expect, test } from "./installation.js";

test("public native registration accepts inert logo metadata while preserving redirect and authority boundaries", async ({
  installation,
}) => {
  const app = await consumerInstallation(installation);
  const group = await app.group("Registration grants no access");
  const metadata = {
    client_name: "Hosted MCP client",
    logo_uri: "https://client-logo.example.test/logo.svg",
    redirect_uris: [
      "https://hosted-client.example.test/callback",
      "http://localhost:9133/callback",
    ],
    token_endpoint_auth_method: "none",
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    scope: "mcp offline_access",
  };
  const register = (value: unknown) => {
    return fetch(`${app.origin}/oauth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(value),
    });
  };
  const allowed = await register(metadata);
  expect(allowed.status).toBe(201);
  const receipt = await allowed.json();
  expect(receipt.application_type).toBe("native");
  expect(receipt.client_secret).toBeUndefined();
  expect(receipt.logo_uri).toBeUndefined();
  expect((await initialize(group.resource, receipt.client_id)).status).toBe(
    401,
  );
  expect(await app.authorizations(group.id)).toHaveLength(0);

  for (const invalid of [
    { ...metadata, application_type: "web" },
    { ...metadata, token_endpoint_auth_method: "client_secret_basic" },
    { ...metadata, token_endpoint_auth_method: undefined },
    { ...metadata, redirect_uris: ["http://localhost.example.test/callback"] },
    { ...metadata, redirect_uris: ["http://127.0.0.1.example.test/callback"] },
    {
      ...metadata,
      redirect_uris: [
        ...metadata.redirect_uris,
        "http://remote.example.test/callback",
      ],
    },
    { ...metadata, redirect_uris: ["http://user:canary@localhost/callback"] },
    { ...metadata, logo_uri: "http://client-logo.example.test/logo.svg" },
    {
      ...metadata,
      logo_uri: "https://user:canary@client-logo.example.test/logo",
    },
    { ...metadata, logo_uri: "https://client-logo.example.test/logo#fragment" },
    { ...metadata, jwks_uri: "https://metadata.example.test/keys" },
    { ...metadata, scope: "mcp openid" },
  ]) {
    const denied = await register(invalid);
    expect(denied.status).toBe(400);
  }
  const web = await register({
    ...metadata,
    redirect_uris: ["https://hosted-client.example.test/callback"],
  });
  expect(web.status).toBe(201);
  const webReceipt = await web.json();
  expect(webReceipt.application_type).toBe("web");
  expect(webReceipt.logo_uri).toBeUndefined();
});
