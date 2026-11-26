import { access, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type createInstallation, expect, test } from "./installation.js";
import { browserHeaders, identifier, login, password } from "./management.js";
import {
  damageRequiredSnapshot,
  transformArtifact,
} from "./restore-artifact.js";
import {
  restoreBackupSecret,
  restoreOwnerPassword,
} from "./restore-fixture.js";
import { upstreamFixture } from "./upstream.js";

async function retainedRestore(
  installation: Awaited<ReturnType<typeof createInstallation>>,
  launcher: string,
) {
  const old = (args: string[], input?: string) => {
    return installation.launch(args, false, input, {}, launcher);
  };
  const upstream = await upstreamFixture();
  try {
    const setup = await old(
      [
        "owner",
        "setup",
        "--data-dir",
        installation.dataDir,
        "--identifier",
        identifier,
        "--password-stdin",
        "--json",
      ],
      password,
    ).result();
    expect(setup.code, setup.stderr).toBe(0);
    const original = old([
      "serve",
      "--data-dir",
      installation.dataDir,
      "--origin",
      installation.url,
      "--port",
      String(installation.port),
    ]);
    await original.ready();
    const status = await installation.status();
    const ownerCookie = await login(installation.url);
    const headers = browserHeaders(installation.url, ownerCookie);
    const ids: string[] = [];
    for (const name of ["Private", "Work"]) {
      const created = await fetch(
        `${installation.url}/api/management/v1/connections`,
        {
          method: "POST",
          headers,
          body: JSON.stringify({
            name,
            providerName: "Notes",
            endpoint: upstream.endpoint,
            network: "internal",
            allowPlaintextCredentials: true,
            protocolVersion: "2026-07-28",
            credential: { type: "bearer", secret: `${name}-retained-secret` },
          }),
        },
      );
      expect(created.status).toBe(200);
      const createdConnection = await created.json();
      ids.push(createdConnection.id);
    }
    const groupResponse = await fetch(
      `${installation.url}/api/management/v1/access-groups`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({ name: "Retained Work policy" }),
      },
    );
    expect(groupResponse.status).toBe(200);
    const group = await groupResponse.json();
    const grant = await fetch(
      `${installation.url}/api/management/v1/access-groups/${group.id}/grants/${ids[1]}`,
      {
        method: "PUT",
        headers,
        body: JSON.stringify({
          revision: group.revision,
          mode: "read-only",
        }),
      },
    );
    expect(grant.status).toBe(200);
    await original.stop();
    const archive = join(installation.directory, "real-t22.pby");
    const exported = await old(
      [
        "backup",
        "export",
        "--data-dir",
        installation.dataDir,
        "--output",
        archive,
        "--backup-secret-stdin",
        "--json",
      ],
      restoreBackupSecret,
    ).result();
    expect(exported.code, exported.stderr).toBe(0);
    const secretFile = join(installation.directory, "new-password");
    await writeFile(secretFile, restoreOwnerPassword, { mode: 0o600 });
    const destination = join(installation.directory, "migrated");
    const restored = await installation
      .launch(
        [
          "backup",
          "restore",
          "--input",
          archive,
          "--data-dir",
          destination,
          "--origin",
          installation.url,
          "--backup-secret-stdin",
          "--password-file",
          secretFile,
          "--yes",
          "--json",
        ],
        false,
        restoreBackupSecret,
      )
      .result();
    expect(restored.code, restored.stderr).toBe(0);
    const report = JSON.parse(restored.stdout);
    expect(report.installationId).toBe(status.installationId);
    expect(
      report.connections.map((entry: { id: string }) => entry.id).sort(),
    ).toEqual(ids.sort());
    expect(report.groups[0].policy[0].mode).toBe("read-only");
    const current = installation.launch([
      "serve",
      "--data-dir",
      destination,
      "--origin",
      installation.url,
      "--port",
      String(installation.port),
    ]);
    await current.ready();
    const signedIn = await fetch(`${installation.url}/api/auth/sign-in/email`, {
      method: "POST",
      headers: browserHeaders(installation.url),
      body: JSON.stringify({
        email: identifier,
        password: restoreOwnerPassword,
      }),
    });
    expect(signedIn.status).toBe(200);
    const cookie = signedIn.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; ");
    const currentHeaders = browserHeaders(installation.url, cookie);
    const listed = await fetch(
      `${installation.url}/api/management/v1/connections`,
      { headers: currentHeaders },
    );
    const connections = await listed.json();
    expect(connections.map((entry: { id: string }) => entry.id).sort()).toEqual(
      ids,
    );
    expect(upstream.calls.length).toBe(0);
    const work = connections.find(
      (entry: { name: string }) => entry.name === "Work",
    );
    const binding = report.connections.find(
      (entry: { id: string }) => entry.id === work.id,
    );
    const review = await fetch(
      `${installation.url}/api/management/v1/restore/connection`,
      {
        method: "POST",
        headers: currentHeaders,
        body: JSON.stringify({
          id: work.id,
          revision: work.revision,
          endpoint: binding.endpoint,
          network: binding.network,
          account: binding.account,
          resource: binding.resource,
          currentPassword: restoreOwnerPassword,
          confirm: true,
        }),
      },
    );
    expect(review.status).toBe(200);
    const probe = await fetch(
      `${installation.url}/api/management/v1/connections/${work.id}/probe`,
      { method: "POST", headers: currentHeaders, body: "{}" },
    );
    expect(probe.status).toBe(200);
    expect(
      upstream.calls.some(
        (call) => call.authorization === "Bearer Work-retained-secret",
      ),
    ).toBe(true);
    const repairs = await fetch(
      `${installation.url}/api/management/v1/restore`,
      { headers: currentHeaders },
    );
    const repaired = await repairs.json();
    expect(
      repaired.connections.find((entry: { id: string }) => entry.id === work.id)
        .state,
    ).toBe("repaired");
    expect(
      repaired.connections.find((entry: { id: string }) => entry.id !== work.id)
        .state,
    ).toBe("review-required");
    await current.stop();
  } finally {
    await upstream.close();
  }
}

for (const { label, variable } of [
  { label: "T22", variable: "PATCHBAY_T22_LAUNCHER" },
  { label: "pre-scope", variable: "PATCHBAY_PRE43_LAUNCHER" },
  { label: "pilot base", variable: "PATCHBAY_PILOT_BASE_LAUNCHER" },
]) {
  test(`retained ${label} launcher creates and exports a real installation migrated by the current restore`, async ({
    installation,
  }) => {
    const launcher = process.env[variable];
    test.skip(
      !launcher,
      "Requires the independently retained release launcher for this migration profile.",
    );
    test.setTimeout(90_000);
    if (!launcher) {
      return;
    }
    await retainedRestore(installation, launcher);
  });
}

test("an ownerless encrypted installation restores with normal first Owner setup", async ({
  installation,
}) => {
  const initial = installation.serve(["--origin", installation.url]);
  await initial.ready();
  await initial.stop();
  const archive = join(installation.directory, "ownerless.pby");
  const exported = await installation
    .launch(
      [
        "backup",
        "export",
        "--data-dir",
        installation.dataDir,
        "--output",
        archive,
        "--backup-secret-stdin",
      ],
      false,
      restoreBackupSecret,
    )
    .result();
  expect(exported.code, exported.stderr).toBe(0);
  const destination = join(installation.directory, "ownerless-copy");
  const restored = await installation
    .launch(
      [
        "backup",
        "restore",
        "--input",
        archive,
        "--data-dir",
        destination,
        "--origin",
        installation.url,
        "--backup-secret-stdin",
        "--yes",
        "--json",
      ],
      false,
      restoreBackupSecret,
    )
    .result();
  expect(restored.code, restored.stderr).toBe(0);
  expect(JSON.parse(restored.stdout).owner).toBe("setup-required");
  const setup = await installation
    .launch(
      [
        "owner",
        "setup",
        "--data-dir",
        destination,
        "--identifier",
        identifier,
        "--password-stdin",
        "--json",
      ],
      false,
      restoreOwnerPassword,
    )
    .result();
  expect(setup.code, setup.stderr).toBe(0);
});

test("restore retains Owner throttle counters and the original retry window", async ({
  installation,
}) => {
  await installation.advanceClock(0);
  const { restoreFixture } = await import("./restore-fixture.js");
  const fixture = await restoreFixture(installation, async () => {
    let status = 0;
    for (let attempt = 0; attempt < 12 && status !== 429; attempt++) {
      const rejected = await fetch(
        `${installation.url}/api/auth/sign-in/email`,
        {
          method: "POST",
          headers: browserHeaders(installation.url),
          body: JSON.stringify({
            email: identifier,
            password: "incorrect Owner password",
          }),
        },
      );
      status = rejected.status;
    }
    expect(status).toBe(429);
  });
  await installation.advanceClock(150_000);
  const destination = join(installation.directory, "throttled-copy");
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
  ]);
  await server.ready();
  const signIn = () => {
    return fetch(`${installation.url}/api/auth/sign-in/email`, {
      method: "POST",
      headers: browserHeaders(installation.url),
      body: JSON.stringify({
        email: identifier,
        password: restoreOwnerPassword,
      }),
    });
  };
  const blocked = await signIn();
  expect(blocked.status).toBe(429);
  await installation.advanceClock(151_000);
  const accepted = await signIn();
  expect(accepted.status).toBe(200);
  await server.stop();
});

test("restore preserves real applied OpenAPI recipes and cancels a prepared catalog update as validated history", async ({
  installation,
}) => {
  test.setTimeout(60_000);
  const { updateHarness } = await import("./provider-updates.js");
  const h = await updateHarness(installation);
  try {
    const catalog = await h.request("catalog");
    const notion = catalog.body.providers.find(
      (entry: { origin: string; providerId: string }) => {
        return entry.origin === "bundled" && entry.providerId === "notion";
      },
    );
    const input = {
      origin: "bundled",
      providerId: notion.providerId,
      revision: notion.revision,
      digest: notion.digest,
      setupId: "internal-rest",
      name: "Retained Notion",
      account: "Unverified restored integration",
      resource: "Explicitly shared page roots",
      network: "public",
      allowPlaintextCredentials: false,
      acknowledgeStale: false,
      secret: "retained-notion-private-canary",
    };
    const preview = await h.request("catalog/create/preview", input);
    expect(preview.status).toBe(200);
    const created = await h.request("catalog/create", {
      ...input,
      confirmation: preview.body.confirmation,
    });
    expect(created.status).toBe(200);
    const pending = await h.stage();
    await h.server.stop();
    const traffic = h.upstream.calls.length;
    const archive = join(installation.directory, "recipes.pby");
    const exported = await installation
      .launch(
        [
          "backup",
          "export",
          "--data-dir",
          installation.dataDir,
          "--output",
          archive,
          "--backup-secret-stdin",
        ],
        false,
        restoreBackupSecret,
      )
      .result();
    expect(exported.code, exported.stderr).toBe(0);
    const passwordFile = join(installation.directory, "recipe-owner");
    await writeFile(passwordFile, restoreOwnerPassword, { mode: 0o600 });
    const destination = join(installation.directory, "recipe-copy");
    const restored = await installation
      .launch(
        [
          "backup",
          "restore",
          "--input",
          archive,
          "--data-dir",
          destination,
          "--origin",
          installation.url,
          "--backup-secret-stdin",
          "--password-file",
          passwordFile,
          "--yes",
          "--json",
        ],
        false,
        restoreBackupSecret,
      )
      .result();
    expect(restored.code, restored.stderr).toBe(0);
    const report = JSON.parse(restored.stdout);
    expect(report.resetCounts.connection_update).toBe(1);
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
    const signedIn = await fetch(`${installation.url}/api/auth/sign-in/email`, {
      method: "POST",
      headers: browserHeaders(installation.url),
      body: JSON.stringify({
        email: identifier,
        password: restoreOwnerPassword,
      }),
    });
    expect(signedIn.status).toBe(200);
    const cookie = signedIn.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; ");
    const headers = browserHeaders(installation.url, cookie);
    const inspected = await fetch(
      `${installation.url}/api/management/v1/connections/${created.body.id}`,
      { headers },
    );
    expect(inspected.status).toBe(200);
    const saved = await inspected.json();
    expect(saved.adapter).toBe("openapi");
    expect(saved.catalog.applied.digest).toBe(notion.digest);
    const cancelled = await fetch(
      `${installation.url}/api/management/v1/catalog/update/apply`,
      { method: "POST", headers, body: JSON.stringify(pending.apply) },
    );
    expect(cancelled.status).not.toBe(200);
    expect(h.upstream.calls.length).toBe(traffic);
    expect(restored.stdout).not.toContain("retained-notion-private-canary");
    await server.stop();
    const historyArchive = join(installation.directory, "recipe-history.pby");
    const historyExport = await installation
      .launch(
        [
          "backup",
          "export",
          "--data-dir",
          destination,
          "--output",
          historyArchive,
          "--backup-secret-stdin",
        ],
        false,
        restoreBackupSecret,
      )
      .result();
    expect(historyExport.code, historyExport.stderr).toBe(0);
    const historyPasswordFile = join(
      installation.directory,
      "history-owner-password",
    );
    await writeFile(
      historyPasswordFile,
      "Another restored Owner password 123!",
      { mode: 0o600 },
    );
    for (const location of [
      "applied-cache",
      "applied",
      "pending",
      "history",
    ] as const) {
      for (const field of ["version", "profile"] as const) {
        const label = `${location}-${field}`;
        const invalid = join(installation.directory, `${label}.pby`);
        await transformArtifact(
          location === "history" ? historyArchive : archive,
          invalid,
          restoreBackupSecret,
          async (value) => {
            await damageRequiredSnapshot(
              value.components,
              join(installation.directory, `${label}.sqlite`),
              report.installationId,
              location,
              field,
            );
          },
        );
        const rejectedDirectory = join(
          installation.directory,
          `unsupported-${label}`,
        );
        const rejected = await installation
          .launch(
            [
              "backup",
              "restore",
              "--input",
              invalid,
              "--data-dir",
              rejectedDirectory,
              "--origin",
              installation.url,
              "--backup-secret-stdin",
              "--password-file",
              location === "history" ? historyPasswordFile : passwordFile,
              "--yes",
              "--json",
            ],
            false,
            restoreBackupSecret,
          )
          .result();
        expect(rejected.code, label).toBe(1);
        const failure = JSON.parse(rejected.stderr);
        expect(failure.error.code, label).toBe("BACKUP_INCOMPATIBLE");
        await expect(access(rejectedDirectory)).rejects.toThrow();
      }
    }
  } finally {
    await h.close();
  }
});

test("a reviewed restored OpenAPI Connection can finish its missing description without changing identity", async ({
  installation,
}) => {
  const { restoreFixture } = await import("./restore-fixture.js");
  const { openapiFixture, description } = await import("./openapi.js");
  const upstream = await openapiFixture();
  let id = "";
  try {
    const fixture = await restoreFixture(installation, async (headers) => {
      const created = await fetch(
        `${installation.url}/api/management/v1/connections`,
        {
          method: "POST",
          headers,
          body: JSON.stringify({
            adapter: "openapi",
            securityScheme: "",
            securitySelections: {},
            name: "Unfinished API",
            providerName: "Controlled API",
            endpoint: upstream.endpoint,
            network: "internal",
            allowPlaintextCredentials: false,
            protocolVersion: "2026-07-28",
            credential: { type: "none" },
          }),
        },
      );
      expect(created.status).toBe(200);
      const saved = await created.json();
      id = saved.id;
    });
    const destination = join(installation.directory, "unfinished-copy");
    const restored = await fixture.restore(destination).result();
    expect(restored.code, restored.stderr).toBe(0);
    const report = JSON.parse(restored.stdout);
    const server = installation.launch([
      "serve",
      "--data-dir",
      destination,
      "--port",
      String(installation.port),
      "--origin",
      installation.url,
    ]);
    await server.ready();
    const signedIn = await fetch(`${installation.url}/api/auth/sign-in/email`, {
      method: "POST",
      headers: browserHeaders(installation.url),
      body: JSON.stringify({
        email: identifier,
        password: restoreOwnerPassword,
      }),
    });
    expect(signedIn.status).toBe(200);
    const cookie = signedIn.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; ");
    const headers = browserHeaders(installation.url, cookie);
    const inspected = await fetch(
      `${installation.url}/api/management/v1/connections/${id}`,
      { headers },
    );
    const saved = await inspected.json();
    const binding = report.connections[0];
    const review = await fetch(
      `${installation.url}/api/management/v1/restore/connection`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          id,
          revision: saved.revision,
          endpoint: saved.endpoint,
          network: saved.network,
          account: binding.account,
          resource: binding.resource,
          currentPassword: restoreOwnerPassword,
          confirm: true,
        }),
      },
    );
    expect(review.status).toBe(200);
    const imported = await fetch(
      `${installation.url}/api/management/v1/connections/${id}/openapi?revision=${saved.revision}`,
      {
        method: "PUT",
        headers,
        body: JSON.stringify(description(upstream.endpoint)),
      },
    );
    expect(imported.status).toBe(200);
    const probe = await fetch(
      `${installation.url}/api/management/v1/connections/${id}/probe`,
      { method: "POST", headers, body: "{}" },
    );
    expect(probe.status).toBe(200);
    const repaired = await fetch(
      `${installation.url}/api/management/v1/restore`,
      { headers },
    );
    const repairedReport = await repaired.json();
    expect(repairedReport.connections[0]).toMatchObject({
      id,
      state: "repaired",
    });
    await server.stop();
  } finally {
    await upstream.close();
  }
});
