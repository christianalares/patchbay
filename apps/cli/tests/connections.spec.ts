import { expect, test } from "./installation.js";

const password = "connection-owner-password-canary";
const identifier = "owner@example.test";
test("stopped local Owner creates a named Connection visible after restart", async ({
  installation,
  request,
}) => {
  const ownerSetupResult = await installation.setupOwner(identifier, password);
  expect(ownerSetupResult.code).toBe(0);
  const input = {
    password,
    connection: {
      name: "Memories Work",
      providerName: "Memories",
      endpoint: "https://example.com/mcp",
      network: "public",
      allowPlaintextCredentials: false,
      protocolVersion: "2026-07-28",
      credential: {
        type: "none",
      },
    },
  };
  const created = await installation
    .launch(
      [
        "connection",
        "create",
        "--data-dir",
        installation.dataDir,
        "--input-stdin",
        "--json",
      ],
      false,
      JSON.stringify(input),
    )
    .result();
  expect(created.code, created.stderr).toBe(0);
  const connection = JSON.parse(created.stdout);
  expect(connection).toMatchObject({
    name: "Memories Work",
    providerName: "Memories",
    credential: {
      type: "none",
      configured: false,
    },
  });
  expect(connection.id).toMatch(/^[a-f0-9-]{36}$/);
  for (const operation of ["inspect", "list"]) {
    const result = await installation
      .launch(
        [
          "connection",
          operation,
          "--data-dir",
          installation.dataDir,
          "--input-stdin",
          "--json",
          ...(operation === "inspect" ? ["--id", connection.id] : []),
        ],
        false,
        JSON.stringify({
          password,
        }),
      )
      .result();
    expect(result.code, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject(
      operation === "inspect" ? connection : [connection],
    );
  }

  const server = installation.serve(["--origin", installation.url]);
  await server.ready();
  const login = await request.post(
    `${installation.url}/api/auth/sign-in/email`,
    {
      headers: {
        Origin: installation.url,
        "X-Patchbay-Request": "1",
      },
      data: {
        email: identifier,
        password,
      },
    },
  );
  expect(login.status()).toBe(200);
  const listed = await request.get(
    `${installation.url}/api/management/v1/connections`,
  );
  expect(listed.status()).toBe(200);
  const listedBody = await listed.json();
  expect(listedBody).toEqual([connection]);
});

test("independent static credentials probe their selected Connection after restart", async ({
  installation,
  request,
}) => {
  const { upstreamFixture } = await import("./upstream.js");
  const fixture = await upstreamFixture();
  try {
    const ownerSetupResult = await installation.setupOwner(
      identifier,
      password,
    );
    expect(ownerSetupResult.code).toBe(0);
    const command = (operation: string, input: unknown, id?: string) => {
      return installation
        .launch(
          [
            "connection",
            operation,
            "--data-dir",
            installation.dataDir,
            "--input-stdin",
            "--json",
            ...(id ? ["--id", id] : []),
          ],
          false,
          JSON.stringify(input),
        )
        .result();
    };
    const settings = {
      name: "Private",
      providerName: "Memories",
      endpoint: fixture.endpoint,
      network: "internal",
      allowPlaintextCredentials: true,
      protocolVersion: "2026-07-28",
    };
    const privateResult = await command("create", {
      password,
      connection: {
        ...settings,
        credential: {
          type: "bearer",
          secret: "private-account-secret-canary",
        },
      },
    });
    expect(privateResult.code, privateResult.stderr).toBe(0);
    const privateConnection = JSON.parse(privateResult.stdout);
    const workResult = await command("create", {
      password,
      connection: {
        ...settings,
        name: "Work",
        credential: {
          type: "header",
          headerName: "X-Account-Key",
          secret: "work-account-secret-canary",
        },
      },
    });
    expect(workResult.code, workResult.stderr).toBe(0);
    const workConnection = JSON.parse(workResult.stdout);
    const denied = await command(
      "probe",
      {
        password: "incorrect-owner-password",
      },
      privateConnection.id,
    );
    expect(denied.code).toBe(1);
    expect(fixture.calls).toEqual([]);
    const probed = await command(
      "probe",
      {
        password,
      },
      privateConnection.id,
    );
    expect(probed.code, probed.stderr).toBe(0);
    expect(JSON.parse(probed.stdout).tools).toMatchObject([
      {
        name: "search",
        available: true,
      },
    ]);
    expect(
      fixture.calls.filter((call) => {
        return call.method === "tools/list";
      }),
    ).toEqual([
      expect.objectContaining({
        authorization: "Bearer private-account-secret-canary",
        apiKey: undefined,
        cookie: undefined,
      }),
    ]);
    const server = installation.serve(["--origin", installation.url]);
    await server.ready();
    const loginResponse = await request.post(
      `${installation.url}/api/auth/sign-in/email`,
      {
        headers: {
          Origin: installation.url,
          "X-Patchbay-Request": "1",
        },
        data: {
          email: identifier,
          password,
        },
      },
    );
    expect(loginResponse.status()).toBe(200);
    const workProbe = await request.post(
      `${installation.url}/api/management/v1/connections/${workConnection.id}/probe`,
      {
        headers: {
          Origin: installation.url,
          "X-Patchbay-Request": "1",
        },
        data: {},
      },
    );
    const workProbeText = await workProbe.text();
    expect(workProbe.status(), workProbeText).toBe(200);
    expect(
      fixture.calls.filter((call) => {
        return call.method === "tools/list";
      }),
    ).toEqual([
      expect.objectContaining({
        authorization: "Bearer private-account-secret-canary",
      }),
      expect.objectContaining({
        authorization: undefined,
        apiKey: "work-account-secret-canary",
        cookie: undefined,
      }),
    ]);
    const listed = await request.get(
      `${installation.url}/api/management/v1/connections`,
    );
    const text = await listed.text();
    expect(text).not.toContain("secret-canary");
    expect(
      privateResult.stdout + workResult.stdout + probed.stdout + denied.stderr,
    ).not.toContain("secret-canary");
  } finally {
    await fixture.close();
  }
});

test("Owner edits retain a credential until explicit replacement and remove the Connection", async ({
  installation,
  request,
}) => {
  const { upstreamFixture } = await import("./upstream.js");
  const fixture = await upstreamFixture();
  try {
    const ownerSetupResult = await installation.setupOwner(
      identifier,
      password,
    );
    expect(ownerSetupResult.code).toBe(0);
    const server = installation.serve(["--origin", installation.url]);
    await server.ready();
    const headers = {
      Origin: installation.url,
      "X-Patchbay-Request": "1",
    };
    const loginResponse = await request.post(
      `${installation.url}/api/auth/sign-in/email`,
      {
        headers,
        data: {
          email: identifier,
          password,
        },
      },
    );
    expect(loginResponse.status()).toBe(200);
    const base = `${installation.url}/api/management/v1/connections`;
    const settings = {
      name: "Private",
      providerName: "Memories",
      endpoint: fixture.endpoint,
      network: "internal",
      allowPlaintextCredentials: true,
      protocolVersion: "2025-11-25",
      credential: {
        type: "bearer",
        secret: "initial-secret-canary",
      },
    };
    const created = await request.post(base, {
      headers,
      data: settings,
    });
    expect(created.status()).toBe(200);
    const connection = await created.json();
    const edit = {
      ...settings,
      name: "Renamed",
      credential: {
        type: "bearer",
      },
      revision: connection.revision,
    };
    const edited = await request.patch(`${base}/${connection.id}`, {
      headers,
      data: edit,
    });
    expect(edited.status()).toBe(200);
    const postResponse = await request.post(`${base}/${connection.id}/probe`, {
      headers,
      data: {},
    });
    expect(postResponse.status()).toBe(200);
    expect(
      fixture.calls.find((call) => {
        return call.method === "tools/list";
      })?.authorization,
    ).toBe("Bearer initial-secret-canary");
    const inspected = await request.get(`${base}/${connection.id}`);
    expect(inspected.status()).toBe(200);
    const inspectedBody = await inspected.json();
    expect(inspectedBody.name).toBe("Renamed");
    const stale = await request.patch(`${base}/${connection.id}`, {
      headers,
      data: edit,
    });
    expect(stale.status()).toBe(409);
    await server.stop();
    const replacement = await installation
      .launch(
        [
          "connection",
          "edit",
          "--id",
          connection.id,
          "--data-dir",
          installation.dataDir,
          "--input-stdin",
          "--json",
        ],
        false,
        JSON.stringify({
          password,
          connection: {
            ...edit,
            revision: 2,
            credential: {
              type: "bearer",
              secret: "replacement-secret-canary",
            },
          },
        }),
      )
      .result();
    expect(replacement.code, replacement.stderr).toBe(0);
    const probed = await installation
      .launch(
        [
          "connection",
          "probe",
          "--id",
          connection.id,
          "--data-dir",
          installation.dataDir,
          "--input-stdin",
          "--json",
        ],
        false,
        JSON.stringify({
          password,
        }),
      )
      .result();
    expect(probed.code, probed.stderr).toBe(0);
    expect(
      fixture.calls
        .filter((call) => {
          return call.method === "tools/list";
        })
        .map((call) => {
          return call.authorization;
        }),
    ).toEqual([
      "Bearer initial-secret-canary",
      "Bearer replacement-secret-canary",
    ]);
    const removed = await installation
      .launch(
        [
          "connection",
          "remove",
          "--id",
          connection.id,
          "--data-dir",
          installation.dataDir,
          "--input-stdin",
          "--json",
        ],
        false,
        JSON.stringify({
          password,
          revision: 3,
        }),
      )
      .result();
    expect(removed.code).toBe(0);
    const restarted = installation.serve(["--origin", installation.url]);
    await restarted.ready();
    const getResponse = await request.get(base);
    const getResponseBody = await getResponse.json();
    expect(getResponseBody).toEqual([]);
    const absent = await request.post(`${base}/${connection.id}/probe`, {
      headers,
      data: {},
    });
    expect(absent.status()).toBe(409);
    expect(
      fixture.calls.filter((call) => {
        return call.method === "tools/list";
      }),
    ).toHaveLength(2);
  } finally {
    await fixture.close();
  }
});

test("dashboard retains failed Connection input and supports inspect, probe, edit and remove", async ({
  installation,
  page,
}, testInfo) => {
  const { upstreamFixture } = await import("./upstream.js");
  const fixture = await upstreamFixture();
  try {
    const ownerSetupResult = await installation.setupOwner(
      identifier,
      password,
    );
    expect(ownerSetupResult.code).toBe(0);
    const server = installation.serve(["--origin", installation.url]);
    await server.ready();
    await page.goto(`${installation.url}/login`);
    await page
      .getByLabel("Email", {
        exact: true,
      })
      .fill(identifier);
    await page
      .getByLabel("Password", {
        exact: true,
      })
      .fill(password);
    await page
      .getByRole("button", {
        name: "Sign in",
        exact: true,
      })
      .click();
    await page
      .getByRole("link", {
        name: "Add Connection",
        exact: true,
      })
      .click();
    await page.getByText("Advanced", { exact: true }).click();
    await page
      .getByRole("link", { name: "Advanced connection setup", exact: true })
      .click();
    const dialog = page.getByRole("main");
    await dialog
      .getByLabel("Connection name", {
        exact: true,
      })
      .fill("Memories Private");
    await dialog
      .getByLabel("Provider name", {
        exact: true,
      })
      .fill("Memories");
    await dialog
      .getByLabel("MCP endpoint", {
        exact: true,
      })
      .fill(fixture.endpoint);
    await page
      .getByRole("radio", {
        name: "Opaque Bearer",
        exact: true,
      })
      .click();
    await dialog
      .getByLabel("Credential secret", {
        exact: true,
      })
      .fill("dashboard-credential-secret-canary");
    await dialog
      .getByRole("button", {
        name: "Save Connection",
        exact: true,
      })
      .click();
    await expect(dialog.getByRole("alert")).toContainText("Public access");
    await expect(
      dialog.getByLabel("Credential secret", {
        exact: true,
      }),
    ).toHaveValue("dashboard-credential-secret-canary");
    await expect(
      dialog.getByLabel("Connection name", {
        exact: true,
      }),
    ).toHaveValue("Memories Private");
    await dialog
      .getByRole("combobox", {
        name: "Network access",
        exact: true,
      })
      .click();
    await page
      .getByRole("option", {
        name: "Internal target",
        exact: true,
      })
      .click();
    await dialog.getByRole("checkbox").check();
    await dialog
      .getByRole("button", {
        name: "Save Connection",
        exact: true,
      })
      .click();
    await expect(
      page.getByRole("heading", { name: "Overview", exact: true }),
    ).toBeVisible();
    await page
      .getByRole("link", { name: "← Connections", exact: true })
      .click();
    const workCreated = await page.request.post(
      `${installation.url}/api/management/v1/connections`,
      {
        headers: {
          Origin: installation.url,
          "X-Patchbay-Request": "1",
        },
        data: {
          name: "Memories Work",
          providerName: "Memories",
          endpoint: fixture.endpoint,
          network: "internal",
          allowPlaintextCredentials: false,
          protocolVersion: "2026-07-28",
          credential: {
            type: "none",
          },
        },
      },
    );
    expect(workCreated.status()).toBe(200);
    await page.reload();
    await expect(
      page.getByRole("link", { name: /^Inspect Memories/ }),
    ).toHaveCount(2);
    await page
      .getByRole("link", {
        name: "Inspect Memories Private",
        exact: true,
      })
      .click();
    await expect(page.getByRole("main")).toContainText(fixture.endpoint);
    const probeRequest = page.waitForRequest((request) => {
      return (
        request.url().includes("/_serverFn/") && request.method() === "POST"
      );
    });

    await page
      .getByRole("button", {
        name: "Refresh tools",
        exact: true,
      })
      .click();
    const recordedProbe = await probeRequest;
    await expect(page.getByRole("status")).toContainText("Tools refreshed");
    await page.getByRole("link", { name: "Tools", exact: true }).click();
    await expect(page.getByRole("main")).toContainText("search");
    await page.getByRole("link", { name: "Overview", exact: true }).click();
    expect(
      fixture.calls
        .filter((call) => {
          return call.method === "tools/list";
        })
        .map((call) => {
          return call.authorization;
        }),
    ).toEqual(["Bearer dashboard-credential-secret-canary"]);
    await page
      .getByRole("link", {
        name: "Edit settings",
        exact: true,
      })
      .click();
    await page
      .getByLabel("Connection name", {
        exact: true,
      })
      .fill("Memories Personal");
    await page
      .getByRole("button", {
        name: "Save Connection",
        exact: true,
      })
      .click();
    await page
      .getByRole("link", { name: "← Connections", exact: true })
      .click();
    await expect(
      page.getByRole("link", {
        name: "Inspect Memories Personal",
        exact: true,
      }),
    ).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.screenshot({
      animations: "disabled",
      path: testInfo.outputPath("t4-connections-desktop.png"),
      fullPage: true,
    });

    await page.setViewportSize({
      width: 390,
      height: 844,
    });

    await page
      .getByRole("link", {
        name: "Inspect Memories Personal",
        exact: true,
      })
      .click();
    await expect(page.getByRole("main")).toBeVisible();
    await expect(page.getByRole("main")).toContainText(fixture.endpoint);
    await page.screenshot({
      animations: "disabled",
      path: testInfo.outputPath("t4-connections-mobile.png"),
      fullPage: true,
    });

    await page
      .getByRole("button", {
        name: "Remove Connection",
        exact: true,
      })
      .click();
    await page
      .getByRole("button", {
        name: "Confirm removal",
        exact: true,
      })
      .click();
    await expect(page.getByRole("alertdialog")).toBeHidden();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page
      .getByRole("link", {
        name: "Inspect Memories Work",
        exact: true,
      })
      .click();
    await page
      .getByRole("button", {
        name: "Remove Connection",
        exact: true,
      })
      .click();
    await page
      .getByRole("button", {
        name: "Confirm removal",
        exact: true,
      })
      .click();
    await expect(
      page.getByRole("link", { name: "Inspect Memories Work", exact: true }),
    ).toHaveCount(0);
    await expect(
      page
        .getByRole("region", { name: "Built-in Connections" })
        .getByText("Installed", { exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("alertdialog")).toBeHidden();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page
      .getByRole("button", { name: "Toggle Sidebar", exact: true })
      .click();
    await page
      .getByRole("button", {
        name: "Sign out",
        exact: true,
      })
      .click();
    await expect(page).toHaveURL(`${installation.url}/login`);
    const replay = await fetch(recordedProbe.url(), {
      method: "POST",
      headers: {
        Origin: installation.url,
        "Content-Type":
          recordedProbe.headers()["content-type"] ?? "application/json",
        "X-Patchbay-Request": "1",
      },
      body: recordedProbe.postData(),
    });
    expect(replay.status).toBe(401);
    expect(
      fixture.calls.filter((call) => {
        return call.method === "tools/list";
      }),
    ).toHaveLength(1);
  } finally {
    await fixture.close();
  }
});

test("even internal Owner-selected targets deny AWS and GCP IPv6 metadata authority before traffic", async ({
  installation,
}) => {
  const ownerSetupResult = await installation.setupOwner(identifier, password);
  expect(ownerSetupResult.code).toBe(0);
  for (const endpoint of [
    "http://[fd00:ec2::254]/mcp",
    "http://[fd00:0ec2:0000:0000:0000:0000:0000:0254]/mcp",
    "http://[fd20:ce::254]/mcp",
    "http://[fd20:00ce:0000:0000:0000:0000:0000:0254]/mcp",
  ]) {
    const result = await installation
      .launch(
        [
          "connection",
          "create",
          "--data-dir",
          installation.dataDir,
          "--input-stdin",
          "--json",
        ],
        false,
        JSON.stringify({
          password,
          connection: {
            name: "Metadata",
            providerName: "Custom",
            endpoint,
            network: "internal",
            allowPlaintextCredentials: true,
            protocolVersion: "2026-07-28",
            credential: {
              type: "none",
            },
          },
        }),
      )
      .result();
    expect(result.code).toBe(1);
    expect(JSON.parse(result.stderr).error.code).toBe("TARGET_DENIED");
  }
});

test("MCP SSE depth bound covers a complete multiline event", async ({
  installation,
  request,
}) => {
  const { upstreamFixture } = await import("./upstream.js");
  const fixture = await upstreamFixture();
  try {
    const ownerSetupResult = await installation.setupOwner(
      identifier,
      password,
    );
    expect(ownerSetupResult.code).toBe(0);
    const server = installation.serve(["--origin", installation.url]);
    await server.ready();
    const headers = {
      Origin: installation.url,
      "X-Patchbay-Request": "1",
    };
    const loginResponse = await request.post(
      `${installation.url}/api/auth/sign-in/email`,
      {
        headers,
        data: {
          email: identifier,
          password,
        },
      },
    );
    expect(loginResponse.status()).toBe(200);
    const base = `${installation.url}/api/management/v1/connections`;
    const created = await request.post(base, {
      headers,
      data: {
        name: "SSE",
        providerName: "Memories",
        endpoint: fixture.endpoint,
        network: "internal",
        allowPlaintextCredentials: false,
        protocolVersion: "2026-07-28",
        credential: {
          type: "none",
        },
      },
    });
    expect(created.status()).toBe(200);
    const connection = await created.json();
    fixture.controls.mode = "sse";
    const postResponse = await request.post(`${base}/${connection.id}/probe`, {
      headers,
      data: {},
    });
    expect(postResponse.status()).toBe(200);
    fixture.controls.mode = "sse-deep";
    const rejected = await request.post(`${base}/${connection.id}/probe`, {
      headers,
      data: {},
    });
    expect(rejected.status()).toBe(503);
    const rejectedBody = await rejected.json();
    expect(rejectedBody.error.code).toBe("UPSTREAM_INVALID_RESULT");
  } finally {
    await fixture.close();
  }
});

test("tool quarantine rejects inherited JSON Pointers and credential header mirrors", async ({
  installation,
  request,
}) => {
  const { upstreamFixture } = await import("./upstream.js");
  const fixture = await upstreamFixture();
  try {
    const ownerSetupResult = await installation.setupOwner(
      identifier,
      password,
    );
    expect(ownerSetupResult.code).toBe(0);
    const server = installation.serve(["--origin", installation.url]);
    await server.ready();
    const headers = {
      Origin: installation.url,
      "X-Patchbay-Request": "1",
    };
    const loginResponse = await request.post(
      `${installation.url}/api/auth/sign-in/email`,
      {
        headers,
        data: {
          email: identifier,
          password,
        },
      },
    );
    expect(loginResponse.status()).toBe(200);
    const base = `${installation.url}/api/management/v1/connections`;
    const created = await request.post(base, {
      headers,
      data: {
        name: "Schema checks",
        providerName: "Memories",
        endpoint: fixture.endpoint,
        network: "internal",
        allowPlaintextCredentials: true,
        protocolVersion: "2026-07-28",
        credential: {
          type: "header",
          headerName: "X-Account-Key",
          secret: "schema-account-secret-canary",
        },
      },
    });
    expect(created.status()).toBe(200);
    const connection = await created.json();
    fixture.controls.tools = [
      {
        name: "safe",
        inputSchema: {
          type: "object",
        },
      },
      {
        name: "inherited",
        inputSchema: {
          type: "object",
          $defs: {},
          properties: {
            value: {
              $ref: "#/$defs/__proto__",
            },
          },
        },
      },
      {
        name: "credential_mirror",
        inputSchema: {
          type: "object",
          properties: {
            value: {
              type: "string",
              "x-mcp-header": "X-Account-Key",
            },
          },
        },
      },
      {
        name: "regex",
        inputSchema: {
          type: "object",
          properties: {
            value: {
              type: "string",
              patternProperties: { "^a": { type: "string" } },
            },
          },
        },
      },
      {
        name: "remote_ref",
        inputSchema: {
          type: "object",
          properties: {
            value: {
              $ref: "http://169.254.169.254/schema",
            },
          },
        },
      },
    ];
    const probe = await request.post(`${base}/${connection.id}/probe`, {
      headers,
      data: {},
    });
    expect(probe.status()).toBe(200);
    const probeBody = await probe.json();
    expect(probeBody.tools).toMatchObject([
      {
        name: "safe",
        available: true,
      },
      {
        name: "inherited",
        available: false,
      },
      {
        name: "credential_mirror",
        available: false,
      },
      {
        name: "regex",
        available: false,
      },
      {
        name: "remote_ref",
        available: false,
      },
    ]);
    expect(
      fixture.calls.map((call) => {
        return call.method;
      }),
    ).toEqual(["server/discover", "tools/list"]);
  } finally {
    await fixture.close();
  }
});

test("authentication rejection requires explicit credential replacement before another probe", async ({
  installation,
  request,
}) => {
  const { upstreamFixture } = await import("./upstream.js");
  const fixture = await upstreamFixture();
  try {
    const ownerSetupResult = await installation.setupOwner(
      identifier,
      password,
    );
    expect(ownerSetupResult.code).toBe(0);
    const server = installation.serve(["--origin", installation.url]);
    await server.ready();
    const headers = {
      Origin: installation.url,
      "X-Patchbay-Request": "1",
    };
    const loginResponse = await request.post(
      `${installation.url}/api/auth/sign-in/email`,
      {
        headers,
        data: {
          email: identifier,
          password,
        },
      },
    );
    expect(loginResponse.status()).toBe(200);
    const base = `${installation.url}/api/management/v1/connections`;
    const created = await request.post(base, {
      headers,
      data: {
        name: "Rejected credential",
        providerName: "Memories",
        endpoint: fixture.endpoint,
        network: "internal",
        allowPlaintextCredentials: true,
        protocolVersion: "2026-07-28",
        credential: {
          type: "bearer",
          secret: "rejected-secret-canary",
        },
      },
    });
    expect(created.status()).toBe(200);
    const connection = await created.json();
    fixture.controls.mode = "unauthorized";
    const rejected = await request.post(`${base}/${connection.id}/probe`, {
      headers,
      data: {},
    });
    expect(rejected.status()).toBe(503);
    const rejectedBody = await rejected.json();
    expect(rejectedBody.error.code).toBe("CONNECTION_REAUTH_REQUIRED");
    const count = fixture.calls.length;
    fixture.controls.mode = "normal";
    const second = await request.post(`${base}/${connection.id}/probe`, {
      headers,
      data: {},
    });

    const secondBody = await second.json();
    expect(secondBody.error.code).toBe("CONNECTION_REAUTH_REQUIRED");
    expect(fixture.calls).toHaveLength(count);
    const inspected = await request.get(`${base}/${connection.id}`);
    const inspectedBody = await inspected.json();
    expect(inspectedBody.credential.status).toBe("reauth-required");
  } finally {
    await fixture.close();
  }
});

test("Connection management shares persisted password limits and denies a running-installation lock", async ({
  installation,
  request,
}) => {
  // Budget the complete sequence of cold CLI commands and server restarts;
  // each command and readiness observation retains its five-second deadline.
  test.setTimeout(90_000);
  const { upstreamFixture } = await import("./upstream.js");
  const fixture = await upstreamFixture();
  try {
    const ownerSetupResult = await installation.setupOwner(
      identifier,
      password,
    );
    expect(ownerSetupResult.code).toBe(0);
    let server = installation.serve(["--origin", installation.url]);
    await server.ready();
    const headers = {
      Origin: installation.url,
      "X-Patchbay-Request": "1",
    };
    const loginResponse = await request.post(
      `${installation.url}/api/auth/sign-in/email`,
      {
        headers,
        data: {
          email: identifier,
          password,
        },
      },
    );
    expect(loginResponse.status()).toBe(200);
    const created = await request.post(
      `${installation.url}/api/management/v1/connections`,
      {
        headers,
        data: {
          name: "Locked",
          providerName: "Memories",
          endpoint: fixture.endpoint,
          network: "internal",
          allowPlaintextCredentials: false,
          protocolVersion: "2026-07-28",
          credential: {
            type: "none",
          },
        },
      },
    );
    expect(created.status()).toBe(200);
    const connection = await created.json();
    const probe = (supplied: string) => {
      return installation
        .launch(
          [
            "connection",
            "probe",
            "--id",
            connection.id,
            "--data-dir",
            installation.dataDir,
            "--input-stdin",
            "--json",
          ],
          false,
          JSON.stringify({
            password: supplied,
          }),
        )
        .result();
    };
    const locked = await probe(password);
    expect(locked.code).toBe(1);
    expect(JSON.parse(locked.stderr).error.code).toBe("INSTALLATION_BUSY");
    expect(fixture.calls).toEqual([]);
    await server.stop();
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const wrong = await probe("wrong-password");
      expect(wrong.code).toBe(1);
      expect(JSON.parse(wrong.stderr).error.code).toBe("INVALID_CREDENTIALS");
    }
    server = installation.serve(["--origin", installation.url]);
    await server.ready();
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const loginResponse3 = await request.post(
        `${installation.url}/api/auth/sign-in/email`,
        {
          headers,
          data: {
            email: identifier,
            password: "wrong-password",
          },
        },
      );
      expect(loginResponse3.status()).toBe(401);
    }

    await server.stop();
    const limited = await probe(password);
    expect(JSON.parse(limited.stderr).error.code).toBe("RATE_LIMITED");
    server = installation.serve(["--origin", installation.url]);
    await server.ready();
    const loginResponse2 = await request.post(
      `${installation.url}/api/auth/sign-in/email`,
      {
        headers,
        data: {
          email: identifier,
          password,
        },
      },
    );
    expect(loginResponse2.status()).toBe(429);
    expect(fixture.calls).toEqual([]);
  } finally {
    await fixture.close();
  }
});

test("local Owner recovery preserves two Connection IDs, configuration and account credentials", async ({
  installation,
}) => {
  const { upstreamFixture } = await import("./upstream.js");
  const fixture = await upstreamFixture();
  try {
    const ownerSetupResult = await installation.setupOwner(
      identifier,
      password,
    );
    expect(ownerSetupResult.code).toBe(0);
    const settings = {
      providerName: "Memories",
      endpoint: fixture.endpoint,
      network: "internal",
      allowPlaintextCredentials: true,
      protocolVersion: "2026-07-28",
    };
    for (const [name, secret] of [
      ["Private", "recovery-private-secret-canary"],
      ["Work", "recovery-work-secret-canary"],
    ]) {
      const created = await installation
        .launch(
          [
            "connection",
            "create",
            "--data-dir",
            installation.dataDir,
            "--input-stdin",
            "--json",
          ],
          false,
          JSON.stringify({
            password,
            connection: {
              ...settings,
              name,
              credential: {
                type: "bearer",
                secret,
              },
            },
          }),
        )
        .result();
      expect(created.code, created.stderr).toBe(0);
    }
    let server = installation.serve(["--origin", installation.url]);
    await server.ready();
    const login = async (secret: string, email = identifier) => {
      return fetch(`${installation.url}/api/auth/sign-in/email`, {
        method: "POST",
        headers: {
          Origin: installation.url,
          "Content-Type": "application/json",
          "X-Patchbay-Request": "1",
        },
        body: JSON.stringify({
          email,
          password: secret,
        }),
      });
    };
    const signedIn = await login(password);
    expect(signedIn.status).toBe(200);
    const cookie = signedIn.headers
      .getSetCookie()
      .map((value) => {
        return value.split(";")[0];
      })
      .join("; ");
    const httpResponse = await fetch(
      `${installation.url}/api/management/v1/connections`,
      {
        headers: {
          Cookie: cookie,
        },
      },
    );
    const before = await httpResponse.json();
    const httpResponse2 = await fetch(
      `${installation.url}/api/management/v1/owner`,
      {
        headers: {
          Cookie: cookie,
        },
      },
    );
    const ownerBefore = await httpResponse2.json();
    await server.stop();
    const recovered = await installation
      .launch(
        [
          "owner",
          "recover",
          "--data-dir",
          installation.dataDir,
          "--identifier",
          "recovered@example.test",
          "--yes",
          "--password-stdin",
          "--json",
        ],
        false,
        "recovered-connection-owner-password",
      )
      .result();
    expect(recovered.code, recovered.stderr).toBe(0);
    server = installation.serve(["--origin", installation.url]);
    await server.ready();
    const httpResponse3 = await fetch(
      `${installation.url}/api/management/v1/connections`,
      {
        headers: {
          Cookie: cookie,
        },
      },
    );
    expect(httpResponse3.status).toBe(401);
    const loginResponse = await login(password);
    expect(loginResponse.status).toBe(401);
    const freshLogin = await login(
      "recovered-connection-owner-password",
      "recovered@example.test",
    );
    expect(freshLogin.status).toBe(200);
    const freshCookie = freshLogin.headers
      .getSetCookie()
      .map((value) => {
        return value.split(";")[0];
      })
      .join("; ");
    const freshHeaders = {
      Cookie: freshCookie,
      Origin: installation.url,
      "Content-Type": "application/json",
      "X-Patchbay-Request": "1",
    };
    const httpResponse4 = await fetch(
      `${installation.url}/api/management/v1/connections`,
      {
        headers: freshHeaders,
      },
    );
    const after = await httpResponse4.json();
    expect(after).toEqual(before);
    const httpResponse5 = await fetch(
      `${installation.url}/api/management/v1/owner`,
      {
        headers: freshHeaders,
      },
    );
    const ownerAfter = await httpResponse5.json();
    expect(ownerAfter.ownerId).toBe(ownerBefore.ownerId);
    expect(ownerAfter.installationId).toBe(ownerBefore.installationId);
    for (const connection of after) {
      const httpResponse6 = await fetch(
        `${installation.url}/api/management/v1/connections/${connection.id}/probe`,
        {
          method: "POST",
          headers: freshHeaders,
          body: "{}",
        },
      );
      expect(httpResponse6.status).toBe(200);
    }
    expect(
      fixture.calls
        .filter((call) => {
          return call.method === "tools/list";
        })
        .map((call) => {
          return call.authorization;
        })
        .sort(),
    ).toEqual([
      "Bearer recovery-private-secret-canary",
      "Bearer recovery-work-secret-canary",
    ]);
    await server.stop();
    const logs = await server.result();
    expect(logs.stdout + logs.stderr).not.toContain("secret-canary");
    expect(JSON.stringify(after)).not.toContain("secret-canary");
  } finally {
    await fixture.close();
  }
});

test("bounded discovery fails safely without redirect, retry or stale available tools", async ({
  installation,
  request,
}) => {
  const { upstreamFixture } = await import("./upstream.js");
  const fixture = await upstreamFixture();
  try {
    const ownerSetupResult = await installation.setupOwner(
      identifier,
      password,
    );
    expect(ownerSetupResult.code).toBe(0);
    const server = installation.serve(["--origin", installation.url]);
    await server.ready();
    const headers = {
      Origin: installation.url,
      "X-Patchbay-Request": "1",
    };
    const loginResponse = await request.post(
      `${installation.url}/api/auth/sign-in/email`,
      {
        headers,
        data: {
          email: identifier,
          password,
        },
      },
    );
    expect(loginResponse.status()).toBe(200);
    const base = `${installation.url}/api/management/v1/connections`;
    const settings = {
      name: "Bounds",
      providerName: "Memories",
      endpoint: fixture.endpoint,
      network: "internal",
      allowPlaintextCredentials: true,
      protocolVersion: "2026-07-28",
      credential: {
        type: "bearer",
        secret: "bounds-secret-canary",
      },
    };
    const created = await request.post(base, {
      headers,
      data: settings,
    });
    expect(created.status()).toBe(200);
    const connection = await created.json();
    const probe = () => {
      return request.post(`${base}/${connection.id}/probe`, {
        headers,
        data: {},
      });
    };
    const first = await probe();
    expect(first.status()).toBe(200);
    const firstBody = await first.json();
    const observed = firstBody.tools[0];
    for (const [mode, code, requests] of [
      ["redirect", "UPSTREAM_REDIRECT", 1],
      ["malformed", "UPSTREAM_INVALID_RESULT", 1],
      ["oversize", "UPSTREAM_TOO_LARGE", 1],
      ["compressed-oversize", "UPSTREAM_TOO_LARGE", 1],
      ["wire-oversize", "UPSTREAM_TOO_LARGE", 1],
      ["cursor-cycle", "UPSTREAM_INVALID_RESULT", 3],
    ] as const) {
      fixture.controls.mode = mode;
      const before = fixture.calls.length;
      const rejected = await probe();
      expect(rejected.status()).toBe(503);
      const failure = await rejected.text();
      expect(JSON.parse(failure).error.code).toBe(code);
      expect(failure).not.toContain("secret-canary");
      expect(fixture.calls.length - before).toBe(requests);
      const inspected = await request.get(`${base}/${connection.id}`);
      const inspectedBody = await inspected.json();
      expect(inspectedBody.tools[0].available).toBe(false);
      const readinessResponse = await request.get(
        `${installation.url}/health/ready`,
      );
      expect(readinessResponse.status()).toBe(200);
    }
    fixture.controls.mode = "normal";
    const again = await probe();
    expect(again.status()).toBe(200);
    const againBody = await again.json();
    expect(againBody.tools[0]).toMatchObject({
      id: observed.id,
      fingerprint: observed.fingerprint,
    });
    fixture.controls.tools = [
      {
        name: "search",
        description: "A changed definition",
        inputSchema: {
          type: "object",
        },
      },
    ];
    const changed = await probe();
    expect(changed.status()).toBe(200);
    const changedBody = await changed.json();
    const currentTool = changedBody.tools[0];
    expect(currentTool.id).toBe(observed.id);
    expect(currentTool.fingerprint).not.toBe(observed.fingerprint);
    await server.stop();
    const logs = await server.result();
    expect(logs.stdout + logs.stderr).not.toContain("secret-canary");
    expect(
      fixture.calls.some((call) => {
        return call.method === "tools/call";
      }),
    ).toBe(false);
  } finally {
    await fixture.close();
  }
});

test("public DNS targets, credentials and browser authority fail closed before upstream traffic", async ({
  installation,
  request,
}) => {
  const { upstreamFixture } = await import("./upstream.js");
  const fixture = await upstreamFixture();
  try {
    const ownerSetupResult = await installation.setupOwner(
      identifier,
      password,
    );
    expect(ownerSetupResult.code).toBe(0);
    const server = installation.serve(["--origin", installation.url]);
    await server.ready();
    const headers = {
      Origin: installation.url,
      "X-Patchbay-Request": "1",
    };
    const base = `${installation.url}/api/management/v1/connections`;
    const getResponse = await request.get(base);
    expect(getResponse.status()).toBe(401);
    const loginResponse = await request.post(
      `${installation.url}/api/auth/sign-in/email`,
      {
        headers,
        data: {
          email: identifier,
          password,
        },
      },
    );
    expect(loginResponse.status()).toBe(200);
    const settings = {
      name: "Denied",
      providerName: "Memories",
      endpoint: fixture.endpoint,
      network: "public",
      allowPlaintextCredentials: false,
      protocolVersion: "2026-07-28",
      credential: {
        type: "none",
      },
    };
    for (const override of [
      {},
      {
        endpoint: "http://2130706433/mcp",
        network: "internal",
      },
      {
        endpoint: "http://169.254.169.254/mcp",
        network: "internal",
      },
      {
        endpoint: "http://[::ffff:127.0.0.1]/mcp",
        network: "internal",
      },
      {
        network: "internal",
        credential: {
          type: "bearer",
          secret: "plaintext-secret-canary",
        },
      },
      {
        network: "internal",
        allowPlaintextCredentials: true,
        credential: {
          type: "header",
          headerName: "Cookie",
          secret: "reserved-secret-canary",
        },
      },
    ]) {
      const denied = await request.post(base, {
        headers,
        data: {
          ...settings,
          ...override,
        },
      });
      expect(denied.status()).toBe(400);
      const deniedText = await denied.text();
      expect(deniedText).not.toContain("secret-canary");
    }

    const created = await request.post(base, {
      headers,
      data: {
        ...settings,
        endpoint: fixture.endpoint.replace("127.0.0.1", "localhost"),
      },
    });
    expect(created.status()).toBe(200);
    const connection = await created.json();
    const probe = `${base}/${connection.id}/probe`;
    const dnsDenied = await request.post(probe, {
      headers,
      data: {},
    });
    expect(dnsDenied.status()).toBe(400);
    const dnsDeniedBody = await dnsDenied.json();
    expect(dnsDeniedBody.error.code).toBe("TARGET_DENIED");
    const foreignOriginResponse = await request.post(probe, {
      headers: {
        ...headers,
        Origin: "https://foreign.example",
      },
      data: {},
    });
    expect(foreignOriginResponse.status()).toBe(403);
    const missingBrowserProofResponse = await request.post(probe, {
      data: {},
    });
    expect(missingBrowserProofResponse.status()).toBe(403);
    const ambiguousCredentialResponse = await request.post(probe, {
      headers: {
        ...headers,
        Authorization: "Bearer consumer-secret-canary",
      },
      data: {},
    });
    expect(ambiguousCredentialResponse.status()).toBe(401);
    const ambiguousCredentialBody = await ambiguousCredentialResponse.json();
    expect(ambiguousCredentialBody.error.code).toBe("UNAUTHORIZED");
    expect(fixture.calls).toEqual([]);
  } finally {
    await fixture.close();
  }
});

test("discovery deadlines release capacity and held upstream shutdown remains bounded", async ({
  installation,
  request,
}) => {
  const { tryCatch } = await import("@patchbay/utils");
  const { upstreamFixture } = await import("./upstream.js");
  const fixture = await upstreamFixture();
  try {
    const ownerSetupResult = await installation.setupOwner(
      identifier,
      password,
    );
    expect(ownerSetupResult.code).toBe(0);
    const server = installation.serve(["--origin", installation.url]);
    await server.ready();
    const headers = {
      Origin: installation.url,
      "X-Patchbay-Request": "1",
    };
    const loginResponse = await request.post(
      `${installation.url}/api/auth/sign-in/email`,
      {
        headers,
        data: {
          email: identifier,
          password,
        },
      },
    );
    expect(loginResponse.status()).toBe(200);
    const base = `${installation.url}/api/management/v1/connections`;
    const created = await request.post(base, {
      headers,
      data: {
        name: "Held discovery",
        providerName: "Memories",
        endpoint: fixture.endpoint,
        network: "internal",
        allowPlaintextCredentials: false,
        protocolVersion: "2026-07-28",
        credential: {
          type: "none",
        },
      },
    });
    expect(created.status()).toBe(200);
    const connection = await created.json();
    fixture.controls.mode = "hold";
    const probe = () => {
      return request.post(`${base}/${connection.id}/probe`, {
        headers,
        data: {},
      });
    };
    const started = Date.now();
    const pending = probe();
    await expect
      .poll(() => {
        return fixture.calls.length;
      })
      .toBe(1);
    const readinessResponse = await request.get(
      `${installation.url}/health/ready`,
    );
    expect(readinessResponse.status()).toBe(200);
    const rejected = await pending;
    expect(rejected.status()).toBe(503);
    const rejectedBody = await rejected.json();
    expect(rejectedBody.error.code).toBe("CALL_TIMEOUT");
    expect(Date.now() - started).toBeLessThan(13_000);
    expect(fixture.calls).toHaveLength(1);
    fixture.controls.mode = "normal";
    const probeResponse = await probe();
    expect(probeResponse.status()).toBe(200);
    fixture.controls.mode = "hold";
    const count = fixture.calls.length;
    const held = tryCatch(probe);
    await expect
      .poll(() => {
        return fixture.calls.length;
      })
      .toBe(count + 1);
    const stopping = Date.now();
    await server.stop();
    expect(Date.now() - stopping).toBeLessThan(6_500);
    await held;
  } finally {
    await fixture.close();
  }
});

test("each explicit legacy revision probes once and removal denies a later discovery handoff", async ({
  installation,
  request,
}) => {
  const { upstreamFixture } = await import("./upstream.js");
  const fixture = await upstreamFixture();
  try {
    const ownerSetupResult = await installation.setupOwner(
      identifier,
      password,
    );
    expect(ownerSetupResult.code).toBe(0);
    const server = installation.serve(["--origin", installation.url]);
    await server.ready();
    const headers = {
      Origin: installation.url,
      "X-Patchbay-Request": "1",
    };
    const loginResponse = await request.post(
      `${installation.url}/api/auth/sign-in/email`,
      {
        headers,
        data: {
          email: identifier,
          password,
        },
      },
    );
    expect(loginResponse.status()).toBe(200);
    const base = `${installation.url}/api/management/v1/connections`;
    const settings = {
      name: "Legacy",
      providerName: "Memories",
      endpoint: fixture.endpoint,
      network: "internal",
      allowPlaintextCredentials: false,
      credential: {
        type: "none",
      },
    };
    for (const protocolVersion of ["2025-11-25", "2025-06-18", "2025-03-26"]) {
      const created = await request.post(base, {
        headers,
        data: {
          ...settings,
          protocolVersion,
        },
      });
      expect(created.status()).toBe(200);
      const connection = await created.json();
      const probed = await request.post(`${base}/${connection.id}/probe`, {
        headers,
        data: {},
      });
      expect(probed.status()).toBe(200);
      const probedBody = await probed.json();
      expect(probedBody.tools[0]).toMatchObject({
        name: "search",
        available: true,
      });
    }
    expect(
      fixture.calls.filter((call) => {
        return call.method === "initialize";
      }),
    ).toHaveLength(3);
    expect(
      fixture.calls.filter((call) => {
        return call.method === "tools/list";
      }),
    ).toHaveLength(3);
    const unsupported = await request.post(base, {
      headers,
      data: {
        ...settings,
        protocolVersion: "2024-11-05",
      },
    });
    expect(unsupported.status()).toBe(400);
    const created = await request.post(base, {
      headers,
      data: {
        ...settings,
        name: "Held modern",
        protocolVersion: "2026-07-28",
      },
    });
    expect(created.status()).toBe(200);
    const connection = await created.json();
    fixture.controls.mode = "hold";
    const count = fixture.calls.length;
    const pending = request.post(`${base}/${connection.id}/probe`, {
      headers,
      data: {},
    });

    await expect
      .poll(() => {
        return fixture.calls.length;
      })
      .toBe(count + 1);
    const deleteResponse = await request.delete(`${base}/${connection.id}`, {
      headers,
      data: {
        revision: connection.revision,
      },
    });
    expect(deleteResponse.status()).toBe(200);
    fixture.controls.mode = "normal";
    fixture.release();
    const denied = await pending;
    expect(denied.status()).toBe(409);
    expect(fixture.calls).toHaveLength(count + 1);
  } finally {
    await fixture.close();
  }
});

test("concurrent credentialed probes reserve bounded discovery capacity before upstream work", async ({
  installation,
  request,
}) => {
  const { upstreamFixture } = await import("./upstream.js");
  const fixture = await upstreamFixture();
  try {
    const ownerSetup = await installation.setupOwner(identifier, password);
    expect(ownerSetup.code).toBe(0);
    const server = installation.serve(["--origin", installation.url]);
    await server.ready();
    const headers = { Origin: installation.url, "X-Patchbay-Request": "1" };
    const login = await request.post(
      `${installation.url}/api/auth/sign-in/email`,
      { headers, data: { email: identifier, password } },
    );
    expect(login.status()).toBe(200);
    const created = await request.post(
      `${installation.url}/api/management/v1/connections`,
      {
        headers,
        data: {
          name: "Concurrent",
          providerName: "Memories",
          endpoint: fixture.endpoint,
          network: "internal",
          allowPlaintextCredentials: true,
          protocolVersion: "2026-07-28",
          credential: { type: "bearer", secret: "concurrent-secret-canary" },
        },
      },
    );
    expect(created.status()).toBe(200);
    const connection = await created.json();
    const storage = await request.storageState();
    const cookie = storage.cookies
      .map((value) => {
        return `${value.name}=${value.value}`;
      })
      .join("; ");
    fixture.controls.mode = "hold";
    const attempts = [1, 2, 3].map(() => {
      return fetch(
        `${installation.url}/api/management/v1/connections/${connection.id}/probe`,
        {
          method: "POST",
          headers: {
            ...headers,
            Cookie: cookie,
            "Content-Type": "application/json",
          },
          body: "{}",
        },
      );
    });
    const busy = await Promise.race(attempts);
    expect(busy.status).toBe(503);
    const failure = await busy.json();
    expect(failure.error.code).toBe("SERVER_BUSY");
    await expect
      .poll(() => {
        return fixture.calls.length;
      })
      .toBe(2);
    fixture.controls.mode = "normal";
    fixture.release();
    const results = await Promise.all(attempts);
    expect(
      results
        .map((response) => {
          return response.status;
        })
        .sort(),
    ).toEqual([200, 200, 503]);
    expect(
      fixture.calls.filter((call) => {
        return call.method === "tools/list";
      }),
    ).toHaveLength(2);
  } finally {
    await fixture.close();
  }
});
