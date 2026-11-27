import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import {
  lstat,
  mkdir,
  open,
  readFile,
  realpath,
  rmdir,
  unlink,
} from "node:fs/promises";
import { createServer } from "node:net";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, relative } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { installationStatusSchema } from "@patchbay/contracts";
import { openInstallation, readServerConfiguration } from "@patchbay/services";
import { isOperationError, OperationError, tryCatch } from "@patchbay/utils";
import { z } from "zod";
import type {
  ServerConfiguration,
  ServiceManager,
  ServiceReceipt,
} from "./service-manager.js";
import { supportedServiceRuntime } from "./service-runtime.js";

const execute = promisify(execFile);
const metadataSchema = z
  .object({
    version: z.literal(1),
    node: z.string(),
    entry: z.string(),
    installationId: z.uuid(),
    args: z.array(z.string()),
  })
  .strict();
type Metadata = z.infer<typeof metadataSchema>;

function failure(code: string, message: string) {
  return new OperationError(code, message);
}
function unsafe() {
  return failure(
    "SERVICE_UNSAFE",
    "Service files must be owned regular single-link private files (0600) in an owned private service directory (0700). Remove unsafe substitutions before retrying.",
  );
}
async function information(path: string) {
  const [error, value] = await tryCatch(() => lstat(path));
  if (error && "code" in error && error.code === "ENOENT") {
    return undefined;
  }
  if (error) {
    throw unsafe();
  }
  return value;
}
async function privateFile(path: string) {
  const info = await information(path);
  if (
    !info?.isFile() ||
    info.nlink !== 1 ||
    info.uid !== process.getuid?.() ||
    (info.mode & 0o077) !== 0
  ) {
    throw unsafe();
  }
}
async function directory(path: string, privateMode: boolean) {
  const info = await information(path);
  if (
    !info?.isDirectory() ||
    info.uid !== process.getuid?.() ||
    (info.mode & (privateMode ? 0o077 : 0o022)) !== 0
  ) {
    throw unsafe();
  }
}
async function syncDirectory(path: string) {
  const handle = await open(path, constants.O_RDONLY);
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}
async function publish(path: string, contents: string) {
  const file = await open(path, "wx", 0o600);
  try {
    await file.writeFile(contents);
    await file.sync();
  } finally {
    await file.close();
  }
  await syncDirectory(dirname(path));
}
function safeObservationCode(error: Error) {
  return isOperationError(error) ? error.code : "SERVICE_OBSERVATION_FAILED";
}
async function recordPendingObservation(path: string, error: Error) {
  await privateFile(path);
  const file = await open(
    path,
    constants.O_WRONLY | constants.O_APPEND | constants.O_NOFOLLOW,
  );
  try {
    const info = await file.stat();
    if (
      !info.isFile() ||
      info.nlink !== 1 ||
      info.uid !== process.getuid?.() ||
      (info.mode & 0o077) !== 0
    ) {
      throw unsafe();
    }
    await file.writeFile(
      `${JSON.stringify({ event: "service-start-observation-pending", code: safeObservationCode(error) })}\n`,
    );
    await file.sync();
  } finally {
    await file.close();
  }
}
async function launchctl(args: string[]) {
  return execute("/bin/launchctl", args, {
    timeout: 10_000,
    maxBuffer: 1024 * 1024,
    env: { HOME: homedir(), PATH: "/usr/bin:/bin:/usr/sbin:/sbin" },
  });
}
async function probe(args: string[], missingCode: 112 | 113) {
  const [error] = await tryCatch(() => launchctl(args));
  if (!error) {
    return true;
  }

  // Installed launchctl error/help distinguishes missing domain112/service113.
  // Timeout, signals, spawn failures and every other error are unknown, not absence.
  const result = z
    .object({
      code: z.literal(missingCode),
      killed: z.literal(false),
      signal: z.null(),
    })
    .safeParse(error);
  if (result.success) {
    return false;
  }

  throw failure(
    "SERVICE_OBSERVATION_FAILED",
    "Could not confirm launchd state. Run as the logged-in service user and check launchctl availability; service files and jobs were left unchanged.",
  );
}
async function loaded(target: string) {
  return probe(["print", target], 113);
}
async function processExists(pid: number) {
  const [error] = await tryCatch(() => process.kill(pid, 0));
  if (!error) {
    return true;
  }
  if ("code" in error && error.code === "ESRCH") {
    return false;
  }
  throw failure(
    "SERVICE_OBSERVATION_FAILED",
    "Could not confirm the owned process exited. Service files were preserved; inspect the logged-in user's job before retrying.",
  );
}
// The stable system shell can classify an unavailable Node/adapter before any
// release JavaScript executes. Arguments stay separate and are never evaluated.
const launchScript = `child=; trap 'if [ -n "$child" ]; then kill -TERM "$child" 2>/dev/null; wait "$child"; fi; exit 0' TERM INT; "$@" & child=$!; wait "$child"; result=$?; if [ "$result" -eq 75 ] || [ "$result" -gt 128 ]; then exit 1; fi; exit 0`;
function programArguments(metadata: Metadata) {
  return [
    "/bin/sh",
    "-c",
    launchScript,
    "patchbay-service",
    metadata.node,
    metadata.entry,
    ...metadata.args,
  ];
}
function paths(serviceDir: string) {
  const label = `io.patchbay.${createHash("sha256").update(serviceDir).digest("hex").slice(0, 24)}`;
  return {
    label,
    target: `gui/${process.getuid?.()}/${label}`,
    plist: join(homedir(), "Library", "LaunchAgents", `${label}.plist`),
    metadata: join(serviceDir, "service.json"),
    out: join(serviceDir, "stdout.log"),
    err: join(serviceDir, "stderr.log"),
  };
}
function xml(value: string) {
  if (
    [...value].some((character) => {
      return (
        character.charCodeAt(0) < 32 &&
        ![9, 10, 13].includes(character.charCodeAt(0))
      );
    })
  ) {
    throw unsafe();
  }
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}
function plist(serviceDir: string, metadata: Metadata) {
  const location = paths(serviceDir);
  const args = programArguments(metadata);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict>
<key>Label</key><string>${location.label}</string>
<key>ProgramArguments</key><array>${args.map((arg) => `<string>${xml(arg)}</string>`).join("")}</array>
<key>WorkingDirectory</key><string>/</string>
<key>RunAtLoad</key><true/>
<key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
<key>ThrottleInterval</key><integer>2</integer>
<key>ExitTimeOut</key><integer>10</integer>
<key>Umask</key><integer>63</integer>
<key>EnvironmentVariables</key><dict><key>NODE_ENV</key><string>production</string><key>NODE_OPTIONS</key><string></string></dict>
<key>StandardOutPath</key><string>${xml(location.out)}</string>
<key>StandardErrorPath</key><string>${xml(location.err)}</string>
</dict></plist>\n`;
}
function contains(parent: string, child: string) {
  const relation = relative(parent, child);
  return (
    relation === "" ||
    (!isAbsolute(relation) && relation !== ".." && !relation.startsWith("../"))
  );
}
function argumentsFor(config: ServerConfiguration) {
  return [
    "--data-dir",
    config.dataDir,
    "--host",
    config.host,
    "--port",
    String(config.port),
    "--origin",
    config.origin,
    "--slackcli-file",
    config.slackCliWorkspaceFile,
    ...(config.activityTrustedProxies.length
      ? ["--activity-trusted-proxies", config.activityTrustedProxies.join(",")]
      : []),
    ...(config.publicIngress
      ? [
          "--public-origin",
          config.publicIngress.origin,
          ...(config.publicIngress.kind === "bot"
            ? ["--public-bot", config.publicIngress.botId]
            : ["--public-access-group", config.publicIngress.accessGroupId]),
          "--public-port",
          String(config.publicIngress.port),
        ]
      : []),
    ...(config.devConsumerOAuth ? ["--dev-consumer-oauth"] : []),
    ...(config.devUpstreamOAuth ? ["--dev-upstream-oauth"] : []),
    ...(config.devCatalog ? ["--dev-catalog"] : []),
  ];
}
async function read(serviceDir: string) {
  const location = paths(serviceDir);
  const serviceDirectory = await information(serviceDir);
  if (!serviceDirectory) {
    const existingPlist = await information(location.plist);
    const existingJob = await loaded(location.target);
    if (existingPlist || existingJob) {
      throw failure(
        "SERVICE_COLLISION",
        "A service label or plist already exists without this installation's service configuration. Leave it untouched; choose another --service-dir.",
      );
    }
    return undefined;
  }
  await directory(serviceDir, true);
  await privateFile(location.metadata);
  const [error, metadata] = await tryCatch(async () => {
    const text = await readFile(location.metadata, "utf8");
    return metadataSchema.parse(JSON.parse(text));
  });
  if (error) {
    throw unsafe();
  }
  await privateFile(location.plist);
  await privateFile(location.out);
  await privateFile(location.err);
  const plistContents = await readFile(location.plist, "utf8");
  if (plistContents !== plist(serviceDir, metadata)) {
    throw failure(
      "SERVICE_COLLISION",
      "The service plist no longer matches its owned configuration. Restore the matching files or inspect the conflicting service; no job was changed.",
    );
  }
  return metadata;
}
async function job(serviceDir: string) {
  const location = paths(serviceDir);
  const isLoaded = await loaded(location.target);
  if (!isLoaded) {
    return { loaded: false, pid: undefined };
  }
  // list's documented three-column output supplies PID without parsing print's diagnostic structure.
  const listed = await launchctl(["list"]);
  const row = listed.stdout
    .split("\n")
    .map((line) => line.trim().split(/\s+/))
    .find((parts) => parts[2] === location.label);
  if (!row) {
    throw failure(
      "SERVICE_UNAVAILABLE",
      "Cannot observe this GUI service from the current login context. Run as the logged-in service user.",
    );
  }
  const pid = row[0] && /^\d+$/.test(row[0]) ? Number(row[0]) : undefined;
  return { loaded: isLoaded, pid };
}
async function verifyProcess(pid: number, metadata: Metadata) {
  const result = await execute(
    "/bin/ps",
    ["-ww", "-p", String(pid), "-o", "uid=,command="],
    { timeout: 5_000 },
  );
  const expected = `${process.getuid?.()} ${programArguments(metadata).join(" ")}`;
  if (result.stdout.trim().replace(/^([0-9]+)\s+/, "$1 ") !== expected) {
    throw failure(
      "SERVICE_COLLISION",
      "The loaded label runs a different process. It was left untouched. Inspect the existing job or choose a different --service-dir.",
    );
  }
}
async function observations(
  serviceDir: string,
  metadata?: Metadata,
): Promise<ServiceReceipt> {
  const location = paths(serviceDir);
  const { loaded, pid } = await job(serviceDir);
  const running = pid !== undefined;
  if (pid && metadata) {
    await verifyProcess(pid, metadata);
  }
  let ready = false;
  if (metadata && running) {
    const config = await readServerConfiguration(metadata.args.slice(1), {});
    const host = ["0.0.0.0", "::"].includes(config.host)
      ? "127.0.0.1"
      : config.host;
    const url = `http://${host.includes(":") ? `[${host}]` : host}:${config.port}/api/installation/status`;
    const [error, status] = await tryCatch(async () => {
      const response = await fetch(url, {
        signal: AbortSignal.timeout(750),
        redirect: "error",
      });
      if (!response.ok) {
        throw new Error("unavailable");
      }
      const body: unknown = await response.json();
      return installationStatusSchema.parse(body);
    });
    ready = !error && status.installationId === metadata.installationId;
  }
  return {
    label: location.label,
    installed: !!metadata,
    loaded,
    running,
    ready,
    state: ready
      ? "running"
      : loaded
        ? "failed"
        : metadata
          ? "stopped"
          : "absent",
    ...(metadata ? { installationId: metadata.installationId } : {}),
  };
}
async function runtime(metadata: Metadata) {
  const [error] = await tryCatch(async () => {
    for (const entry of [metadata.entry, metadata.args[0]]) {
      if (!entry) {
        throw new Error("entry missing");
      }
      const info = await lstat(entry);
      if (!info.isFile()) {
        throw new Error("entry missing");
      }
    }
    const result = await execute(
      metadata.node,
      ["-p", "process.versions.node"],
      { timeout: 5_000, env: { PATH: "/usr/bin:/bin" } },
    );
    if (!supportedServiceRuntime(result.stdout)) {
      throw new Error("unsupported Node");
    }
  });
  if (error) {
    throw failure(
      "SERVICE_RUNTIME_UNAVAILABLE",
      "The service needs its original complete release and absolute Node.js 24.15–24.x executable. Restore those paths, or uninstall and reinstall from a supported release/runtime.",
    );
  }
}
async function preflight(metadata: Metadata) {
  await runtime(metadata);
  const config = await readServerConfiguration(metadata.args.slice(1), {});
  const socket = createServer();
  const [portError] = await tryCatch(() => {
    return new Promise<void>((resolve, reject) => {
      socket.once("error", reject);
      socket.listen(config.port, config.host, () => {
        socket.close((error) => {
          if (error) {
            reject(error);
            return;
          }
          resolve();
        });
      });
    });
  });
  if (portError) {
    throw failure(
      "LISTEN_FAILED",
      "The service host/port is unavailable. Stop the occupying server or reinstall with another --host/--port.",
    );
  }
  const installation = await openInstallation(config.dataDir);
  try {
    if (
      metadata.installationId &&
      installation.getStatus().installationId !== metadata.installationId
    ) {
      throw failure(
        "SERVICE_IDENTITY_CHANGED",
        "The configured data directory belongs to a different installation. Restore its matching state before starting this service.",
      );
    }
    return installation.getStatus().installationId;
  } finally {
    await installation.close();
  }
}
async function stop(
  serviceDir: string,
  metadata: Metadata,
  bootstrappedHere = false,
) {
  const location = paths(serviceDir);
  const { loaded: jobLoaded, pid } = await job(serviceDir);
  if (!jobLoaded) {
    return;
  }
  if (pid) {
    await verifyProcess(pid, metadata);
  } else if (!bootstrappedHere) {
    throw failure(
      "SERVICE_UNAVAILABLE",
      "The loaded service has no observable process to verify. Inspect this label with launchctl as the logged-in user before manually unloading it; no uncertain job was changed.",
    );
  }
  await launchctl(["bootout", location.target]);
  const deadline = Date.now() + 12_000;
  while (Date.now() < deadline) {
    const processRunning = pid ? await processExists(pid) : false;
    const jobLoaded = await loaded(location.target);
    if (!processRunning && !jobLoaded) {
      return;
    }
    await delay(100);
  }
  throw failure(
    "SERVICE_STOP_FAILED",
    "The service did not finish stopping within twelve seconds. Inspect the owned job and private logs before retrying; service files and installation data were preserved.",
  );
}
async function start(serviceDir: string, metadata: Metadata) {
  const location = paths(serviceDir);
  const current = await observations(serviceDir, metadata);
  if (current.ready) {
    return current;
  }
  if (current.loaded) {
    await stop(serviceDir, metadata);
  }
  await privateFile(location.out);
  await privateFile(location.err);
  await preflight(metadata);
  const [bootstrapError] = await tryCatch(() => {
    return launchctl([
      "bootstrap",
      `gui/${process.getuid?.()}`,
      location.plist,
    ]);
  });
  if (bootstrapError) {
    throw failure(
      "SERVICE_START_FAILED",
      "launchd could not load the owned Agent. Check the logged-in GUI session, service collisions and private file permissions; no running receipt was issued.",
    );
  }
  const deadline = Date.now() + 12_000;
  while (Date.now() < deadline) {
    const [observationError, observed] = await tryCatch(() => {
      return observations(serviceDir, metadata);
    });
    if (observationError) {
      // bootstrap succeeded for our exact plist. Registration/exec observations
      // may still be pending; never convert their failure into absence or success.
      await recordPendingObservation(location.err, observationError);
    } else if (observed.ready) {
      return observed;
    }
    await delay(150);
  }
  await stop(serviceDir, metadata, true);
  throw failure(
    "SERVICE_START_FAILED",
    "The service did not become ready. It was unloaded to prevent restart loops. Inspect the private service logs and restore the release/runtime/data or free its port, then run service start.",
  );
}

export const macosServiceManager: ServiceManager = {
  async run(operation, inputDir, config) {
    const userId = process.getuid?.();
    if (userId === 0) {
      throw failure(
        "SERVICE_UNAVAILABLE",
        "Run native service commands as the logged-in user without sudo. Root/system service installation is not supported.",
      );
    }
    const domainAvailable = await probe(["print", `gui/${userId}`], 112);
    if (!domainAvailable) {
      throw failure(
        "SERVICE_UNAVAILABLE",
        "A logged-in macOS GUI launchd domain is required. Run as that user after login; use foreground serve with your host supervisor or Docker otherwise.",
      );
    }

    const parent = await realpath(dirname(inputDir));
    const serviceDir = join(parent, basename(inputDir));
    const location = paths(serviceDir);
    const metadata = await read(serviceDir);

    if (operation === "status") {
      return observations(serviceDir, metadata);
    }

    if (operation === "install") {
      if (metadata) {
        throw failure(
          "SERVICE_INSTALLED",
          "This service is already installed. Use status/start/stop/restart, or uninstall before installing different startup configuration.",
        );
      }

      if (!config) {
        throw unsafe();
      }
      if (
        contains(serviceDir, config.dataDir) ||
        contains(config.dataDir, serviceDir)
      ) {
        throw failure(
          "CONFIG_INVALID",
          "Keep --service-dir and --data-dir separate, without nesting either inside the other; uninstall preserves installation data.",
        );
      }

      const node = await realpath(process.execPath);
      const candidate: Metadata = {
        version: 1,
        node,
        entry: fileURLToPath(new URL("./service-host.js", import.meta.url)),
        args: [
          fileURLToPath(
            new URL("../../server/dist/runtime/start.js", import.meta.url),
          ),
          ...argumentsFor(config),
        ],
        installationId: "00000000-0000-0000-0000-000000000000",
      };
      // Preflight a real installation before publishing host configuration; never adopt another listener.
      candidate.installationId = "";
      candidate.installationId = await preflight(candidate);

      const agentsDir = dirname(location.plist);
      await mkdir(agentsDir, { recursive: true, mode: 0o755 });
      await directory(agentsDir, false);
      await mkdir(serviceDir, { mode: 0o700 });

      const created: string[] = [];
      try {
        for (const [path, contents] of [
          [location.metadata, `${JSON.stringify(candidate)}\n`],
          [location.out, ""],
          [location.err, ""],
          [location.plist, plist(serviceDir, candidate)],
        ] as const) {
          await publish(path, contents);
          created.push(path);
        }
        const receipt = await start(serviceDir, candidate);
        return receipt;
      } catch (error) {
        const jobStillLoaded = await loaded(location.target);
        if (jobStillLoaded) {
          throw failure(
            "SERVICE_ROLLBACK_UNCONFIRMED",
            `A job still uses this service label after failed startup (${safeObservationCode(error instanceof Error ? error : new Error("failed"))}). Service files and data were preserved. Inspect it as the logged-in user before retrying service stop/uninstall.`,
          );
        }
        for (const path of created.reverse()) {
          await unlink(path);
          await syncDirectory(dirname(path));
        }
        await rmdir(serviceDir);
        throw error;
      }
    }

    if (!metadata) {
      if (operation === "uninstall" || operation === "stop") {
        return observations(serviceDir);
      }
      throw failure(
        "SERVICE_NOT_INSTALLED",
        "Install this service first with service install and its local startup configuration.",
      );
    }

    if (operation === "start") {
      return start(serviceDir, metadata);
    }

    await stop(serviceDir, metadata);

    if (operation === "restart") {
      return start(serviceDir, metadata);
    }

    if (operation === "uninstall") {
      for (const path of [location.out, location.err]) {
        await privateFile(path);
      }
      for (const path of [
        location.plist,
        location.out,
        location.err,
        location.metadata,
      ]) {
        await unlink(path);
        await syncDirectory(dirname(path));
      }
      await rmdir(serviceDir);
      return observations(serviceDir);
    }

    return observations(serviceDir, metadata);
  },
};
