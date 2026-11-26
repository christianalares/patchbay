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
    return { status: response.status, body: await response.json() };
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
) {
  const old = (args: string[], input?: string) =>
    installation.launch(args, false, input, {}, launcher);
  const serveArgs = (dataDir: string) => [
    "serve",
    "--data-dir",
    dataDir,
    "--origin",
    installation.url,
    "--port",
    String(installation.port),
  ];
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
  const request = management(installation, await login(installation.url));
  const work = await request("connections", "POST", settings("Notion.Work"));
  expect(work.status).toBe(200);
  const personal = await request("connections", "POST", settings(secondName));
  expect(personal.status).toBe(200);
  const connections = (await request("connections")).body;
  const group = await request("access-groups", "POST", {
    name: "Retained policy",
  });
  expect(group.status).toBe(200);
  const groupPath = `access-groups/${group.body.id}`;
  const firstGrant = await request(
    `${groupPath}/grants/${work.body.id}`,
    "PUT",
    { revision: group.body.revision, mode: "read-only" },
  );
  expect(firstGrant.status).toBe(200);
  const grants = await request(
    `${groupPath}/grants/${personal.body.id}`,
    "PUT",
    {
      revision: firstGrant.body.revision,
      mode: "selected",
    },
  );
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
    restore: (dataDir = destination) =>
      installation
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
        .result(),
    expectRetained: async () => {
      expect(await installation.status()).toEqual(status);
      const current = management(installation, await login(installation.url));
      expect(await current("connections")).toEqual({
        status: 200,
        body: connections,
      });
      expect(await current(groupPath)).toEqual({
        status: 200,
        body: grants.body,
      });
      return current;
    },
  };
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
  const retained = await retainedInstallation(
    installation,
    retainedLauncher,
    "Notion.Private",
  );
  const upgraded = retained.startCurrent(installation.dataDir);
  await upgraded.ready();
  const current = await retained.expectRetained();
  const duplicate = await current(
    "connections",
    "POST",
    settings(" NOTION--Work "),
  );
  expect(duplicate.status).toBe(409);
  expect(duplicate.body.error.code).toBe("CONNECTION_SHORTCUT_NAME_CONFLICT");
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
          (grant: { connectionId: string; mode: string }) =>
            expect.objectContaining({
              connectionId: grant.connectionId,
              mode: grant.mode,
            }),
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
  const restoredDuplicate = await restoredManagement(
    "connections",
    "POST",
    settings("Notion Private"),
  );
  expect(restoredDuplicate.status).toBe(409);
  expect(restoredDuplicate.body.error.code).toBe(
    "CONNECTION_SHORTCUT_NAME_CONFLICT",
  );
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
  expect(await installation.status()).toEqual(retained.status);
  const upgraded = management(installation, await login(installation.url));
  const saved = await upgraded(`connections/${original.id}`);
  expect(saved.status).toBe(200);
  expect(saved.body).toMatchObject(renamed.body);
  const grants = await upgraded(`access-groups/${retained.grants.id}`);
  expect(grants).toEqual({ status: 200, body: retained.grants });
});
