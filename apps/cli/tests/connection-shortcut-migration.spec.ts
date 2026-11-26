import { access, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type createInstallation, expect, test } from "./installation.js";
import { browserHeaders, identifier, login, password } from "./management.js";
import {
  restoreBackupSecret,
  restoreOwnerPassword,
} from "./restore-fixture.js";

type Installation = Awaited<ReturnType<typeof createInstallation>>;
const retainedLauncher = process.env.PATCHBAY_PRE_SHORTCUT_NAMES_LAUNCHER;

function management(installation: Installation, cookie: string) {
  return async (path: string, method = "GET", input?: unknown) => {
    const response = await fetch(
      `${installation.url}/api/management/v1/${path}`,
      {
        method,
        headers: browserHeaders(installation.url, cookie),
        ...(input === undefined ? {} : { body: JSON.stringify(input) }),
      },
    );
    const body = await response.json();
    return { status: response.status, body };
  };
}

function settings(name: string) {
  return {
    name,
    providerName: "Notes",
    endpoint: "https://notes.example/mcp",
    network: "public",
    allowPlaintextCredentials: false,
    protocolVersion: "2026-07-28",
    credential: { type: "none" },
  };
}

async function retainedInstallation(
  installation: Installation,
  launcher: string,
  secondName: string,
  additionalNames: readonly string[] = [],
) {
  const old = (args: string[], input?: string) => {
    return installation.launch(args, false, input, {}, launcher);
  };
  const serveArgs = (dataDir: string) => {
    return [
      "serve",
      "--data-dir",
      dataDir,
      "--origin",
      installation.url,
      "--port",
      String(installation.port),
    ];
  };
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
  const source = old(serveArgs(installation.dataDir));
  await source.ready();
  const status = await installation.status();
  const cookie = await login(installation.url);
  const request = management(installation, cookie);
  async function create(name: string) {
    const created = await request("connections", "POST", settings(name));
    expect(created.status, JSON.stringify(name)).toBe(200);
    expect(created.body.name).toBe(name);
    return created.body;
  }
  const work = await create("Notion.Work");
  const personal = await create(secondName);
  for (const name of additionalNames) {
    await create(name);
  }
  const list = await request("connections");
  expect(list.status).toBe(200);
  const connections = list.body;
  const group = await request("access-groups", "POST", {
    name: "Retained policy",
  });
  expect(group.status).toBe(200);
  const groupPath = `access-groups/${group.body.id}`;
  const firstGrant = await request(`${groupPath}/grants/${work.id}`, "PUT", {
    revision: group.body.revision,
    mode: "read-only",
  });
  expect(firstGrant.status).toBe(200);
  const grants = await request(`${groupPath}/grants/${personal.id}`, "PUT", {
    revision: firstGrant.body.revision,
    mode: "selected",
  });
  expect(grants.status).toBe(200);
  await source.stop();

  const archive = join(installation.directory, "retained.pby");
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
  const passwordFile = join(installation.directory, "new-password");
  await writeFile(passwordFile, restoreOwnerPassword, { mode: 0o600 });
  const destination = join(installation.directory, "restored");

  return {
    connections,
    destination,
    grants: grants.body,
    status,
    startSource: () => old(serveArgs(installation.dataDir)),
    startCurrent: (dataDir: string) => installation.launch(serveArgs(dataDir)),
    restore: (dataDir = destination) => {
      return installation
        .launch(
          [
            "backup",
            "restore",
            "--input",
            archive,
            "--data-dir",
            dataDir,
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
    },
    expectRetained: async () => {
      const currentStatus = await installation.status();
      expect(currentStatus).toEqual(status);
      const cookie = await login(installation.url);
      const current = management(installation, cookie);
      const currentConnections = await current("connections");
      expect(currentConnections).toEqual({
        status: 200,
        body: connections,
      });
      const currentGrants = await current(groupPath);
      expect(currentGrants).toEqual({
        status: 200,
        body: grants.body,
      });
      return current;
    },
  };
}

async function expectReservations(
  request: ReturnType<typeof management>,
  labels: readonly string[],
) {
  for (const label of labels) {
    const duplicate = await request("connections", "POST", settings(label));
    expect(duplicate.status, JSON.stringify(label)).toBe(409);
    expect(duplicate.body.error.code).toBe("CONNECTION_SHORTCUT_NAME_CONFLICT");
  }
}

test("distinct retained Connection names reserve their shortcuts after upgrade and staged restore", async ({
  installation,
}) => {
  test.skip(
    !retainedLauncher,
    "Requires the pre-shortcut-names release launcher.",
  );
  if (!retainedLauncher) {
    return;
  }
  test.setTimeout(60_000);
  const retainedLabels = [
    ["---Build..  Logs!--", "build logs"],
    ["K東京", "..."],
    [`${"A".repeat(59)}-tail`, "a".repeat(59)],
    [`${"B".repeat(60)}2`, `${"b".repeat(60)}9`],
    ["Null\u0000Record", "Null Record"],
  ] as const;
  const collisions = [
    " NOTION--Work ",
    "Notion Private",
    ...retainedLabels.map(([, duplicate]) => duplicate),
  ];
  const retained = await retainedInstallation(
    installation,
    retainedLauncher,
    "Notion.Private",
    retainedLabels.map(([label]) => label),
  );
  const upgraded = retained.startCurrent(installation.dataDir);
  await upgraded.ready();
  const current = await retained.expectRetained();
  await expectReservations(current, collisions);
  await upgraded.stop();

  const restored = await retained.restore();
  expect(restored.code, restored.stderr).toBe(0);
  const report = JSON.parse(restored.stdout);
  expect(report.installationId).toBe(retained.status.installationId);
  expect(report.owner).toBe("new-login-required");
  expect(report.connections).toHaveLength(retained.connections.length);
  for (const { id, name } of retained.connections) {
    expect(report.connections).toContainEqual(
      expect.objectContaining({ id, name, state: "review-required" }),
    );
  }
  expect(report.groups).toEqual([
    expect.objectContaining({
      id: retained.grants.id,
      state: "review-required",
      policy: expect.arrayContaining(
        retained.grants.grants.map(
          (grant: { connectionId: string; mode: string }) => {
            return expect.objectContaining({
              connectionId: grant.connectionId,
              mode: grant.mode,
            });
          },
        ),
      ),
    }),
  ]);
  const restoredServer = retained.startCurrent(retained.destination);
  await restoredServer.ready();
  const response = await fetch(`${installation.url}/api/auth/sign-in/email`, {
    method: "POST",
    headers: browserHeaders(installation.url),
    body: JSON.stringify({ email: identifier, password: restoreOwnerPassword }),
  });
  expect(response.status).toBe(200);
  const cookie = response.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
  const restoredManagement = management(installation, cookie);
  await expectReservations(restoredManagement, collisions);
});

test("a collided migration leaves the restore unpublished and the source readable by its matching release", async ({
  installation,
}) => {
  test.skip(
    !retainedLauncher,
    "Requires the pre-shortcut-names release launcher.",
  );
  if (!retainedLauncher) {
    return;
  }
  test.setTimeout(60_000);
  const retained = await retainedInstallation(
    installation,
    retainedLauncher,
    "NOTION--Work",
  );
  const occupiedTarget = await retained.restore(installation.dataDir);
  expect(occupiedTarget.code).not.toBe(0);
  expect(JSON.parse(occupiedTarget.stderr).error.code).toBe(
    "RESTORE_DESTINATION_EXISTS",
  );
  const restored = await retained.restore();
  expect(restored.code).not.toBe(0);
  expect(restored.stdout).toBe("");
  expect(JSON.parse(restored.stderr).error).toMatchObject({
    code: "CONNECTION_SHORTCUT_NAME_CONFLICT",
    message: expect.stringMatching(/matching Patchbay release/i),
  });
  await expect(access(retained.destination)).rejects.toMatchObject({
    code: "ENOENT",
  });
  const entries = await readdir(installation.directory);
  expect(entries.some((entry) => entry.startsWith(".patchbay-restore-"))).toBe(
    false,
  );

  const failedUpgrade = await retained
    .startCurrent(installation.dataDir)
    .result();
  expect(failedUpgrade.code).not.toBe(0);
  expect(JSON.parse(failedUpgrade.stderr).error).toMatchObject({
    code: "CONNECTION_SHORTCUT_NAME_CONFLICT",
    message: expect.stringMatching(/matching Patchbay release/i),
  });
  const recovered = retained.startSource();
  await recovered.ready();
  const priorRelease = await retained.expectRetained();
  const original = retained.connections.find(
    (entry: { name: string }) => entry.name === "NOTION--Work",
  );
  expect(original).toBeDefined();
  const renamed = await priorRelease(`connections/${original.id}`, "PATCH", {
    ...settings("Recovered Private"),
    revision: original.revision,
  });
  expect(renamed.status).toBe(200);
  await recovered.stop();

  const retried = retained.startCurrent(installation.dataDir);
  await retried.ready();
  const currentStatus = await installation.status();
  expect(currentStatus).toEqual(retained.status);
  const cookie = await login(installation.url);
  const upgraded = management(installation, cookie);
  const saved = await upgraded(`connections/${original.id}`);
  expect(saved.status).toBe(200);
  expect(saved.body).toMatchObject(renamed.body);
  const grants = await upgraded(`access-groups/${retained.grants.id}`);
  expect(grants).toEqual({ status: 200, body: retained.grants });
});
