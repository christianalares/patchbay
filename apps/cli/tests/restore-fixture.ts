import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { createInstallation } from "./installation.js";
import { expect } from "./installation.js";
import { browserHeaders, identifier, login, password } from "./management.js";

export const restoreBackupSecret =
  "restore backup passphrase with exact spaces  ";
export const restoreOwnerPassword = "New restored Owner password 123!";
export async function restoreFixture(
  installation: Awaited<ReturnType<typeof createInstallation>>,
  beforeExport?: (headers: Record<string, string>) => Promise<void>,
  runtime: string[] = [],
) {
  const setup = await installation.setupOwner(identifier, password);
  expect(setup.code, setup.stderr).toBe(0);
  const server = installation.serve(["--origin", installation.url, ...runtime]);
  await server.ready();
  const identity = await installation.status();
  if (beforeExport) {
    const cookie = await login(installation.url);
    await beforeExport(browserHeaders(installation.url, cookie));
  }
  await server.stop();
  const archive = join(installation.directory, "source.pby");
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
  const passwordFile = join(installation.directory, "new-password");
  await writeFile(passwordFile, restoreOwnerPassword, { mode: 0o600 });
  return {
    archive,
    identity,
    passwordFile,
    restore(
      destination: string,
      input = archive,
      secret = restoreBackupSecret,
      environment: Record<string, string> = {},
    ) {
      return installation.launch(
        [
          "backup",
          "restore",
          "--input",
          input,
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
        secret,
        environment,
      );
    },
  };
}
