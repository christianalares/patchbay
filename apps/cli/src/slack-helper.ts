import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import {
  chmod,
  copyFile,
  lstat,
  mkdir,
  open,
  rename,
  unlink,
  writeFile,
} from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, promisify } from "node:util";
import { OperationError, tryCatch } from "@patchbay/utils";
import { z } from "zod";
import { slackInstallation, slackTarget } from "./slack-target.js";

const configuration = z.strictObject({
  origin: z.url(),
  installationId: z.uuid(),
  executable: z.string(),
  browser: z.string().optional(),
});
const directory = join(homedir(), ".patchbay-slack-helper");
async function privateDirectory(path = directory) {
  const info = await lstat(path);
  if (
    !info.isDirectory() ||
    info.uid !== process.getuid?.() ||
    (info.mode & 0o077) !== 0
  ) {
    throw new OperationError(
      "SLACK_HELPER_UNSAFE",
      "The Slack helper directory must be an owned private directory without a symlink.",
    );
  }
}
export async function readSlackHelper() {
  await privateDirectory();
  const file = await open(
    join(directory, "configuration.json"),
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const info = await file.stat();
    if (
      !info.isFile() ||
      info.nlink !== 1 ||
      info.uid !== process.getuid?.() ||
      (info.mode & 0o077) !== 0 ||
      info.size > 4096
    ) {
      throw new OperationError(
        "SLACK_HELPER_UNSAFE",
        "Install the Slack helper again using a private configuration file.",
      );
    }
    const text = await file.readFile("utf8");
    return configuration.parse(JSON.parse(text));
  } finally {
    await file.close();
  }
}
export async function installSlackHelper(args: string[]) {
  if (process.platform !== "darwin") {
    throw new OperationError(
      "SLACK_HELPER_UNSUPPORTED",
      "The dashboard launcher is available on macOS. Use patchbay slack connect --url HTTPS_ORIGIN on this platform.",
    );
  }
  const { values } = parseArgs({
    args,
    options: {
      url: { type: "string" },
      executable: { type: "string" },
      browser: { type: "string" },
      json: { type: "boolean" },
    },
  });
  const origin = slackTarget(values.url ?? "");
  const installation = await slackInstallation(origin);
  const executable =
    values.executable ?? join(homedir(), ".local", "bin", "slackcli");
  if (
    !isAbsolute(executable) ||
    (values.browser && !isAbsolute(values.browser))
  ) {
    throw new OperationError(
      "INPUT_INVALID",
      "SlackCLI and browser executable paths must be absolute.",
    );
  }
  const native = fileURLToPath(
    new URL("./slack-helper-native", import.meta.url),
  );
  const [nativeError] = await tryCatch(() => lstat(native));
  if (nativeError) {
    throw new OperationError(
      "SLACK_HELPER_UNAVAILABLE",
      "Use a macOS Patchbay release containing the Slack helper launcher.",
    );
  }
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await privateDirectory();
  const app = join(directory, "Patchbay Slack Login.app");
  const contents = join(app, "Contents");
  const macos = join(contents, "MacOS");
  const resources = join(contents, "Resources");
  for (const path of [app, contents, macos, resources]) {
    await mkdir(path, { recursive: true, mode: 0o700 });
    await privateDirectory(path);
  }
  const stagedBinary = join(macos, `.slack-helper-${randomUUID()}`);
  await copyFile(native, stagedBinary, constants.COPYFILE_EXCL);
  await chmod(stagedBinary, 0o700);
  await rename(stagedBinary, join(macos, "slack-helper"));
  await publish(
    join(contents, "Info.plist"),
    `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>io.patchbay.slack-helper</string><key>CFBundleName</key><string>Patchbay Slack Login</string><key>CFBundleExecutable</key><string>slack-helper</string><key>CFBundlePackageType</key><string>APPL</string><key>CFBundleVersion</key><string>1</string><key>LSUIElement</key><true/><key>CFBundleURLTypes</key><array><dict><key>CFBundleURLName</key><string>Patchbay Slack Login</string><key>CFBundleURLSchemes</key><array><string>patchbay-slack</string></array></dict></array></dict></plist>`,
  );
  await publish(
    join(resources, "runner.json"),
    JSON.stringify({
      node: process.execPath,
      entry: fileURLToPath(new URL("./main.js", import.meta.url)),
    }),
  );
  await publish(
    join(directory, "configuration.json"),
    JSON.stringify({
      origin,
      installationId: installation.installationId,
      executable,
      ...(values.browser ? { browser: values.browser } : {}),
    }),
  );
  const execute = promisify(execFile);
  await execute(join(macos, "slack-helper"), ["--register", app], {
    timeout: 10_000,
  });
  process.stdout.write(
    `${JSON.stringify({ installed: true, origin, installationId: installation.installationId, app })}\n`,
  );
}

async function publish(path: string, contents: string) {
  const temporary = `${path}.${randomUUID()}`;
  try {
    await writeFile(temporary, contents, { mode: 0o600, flag: "wx" });
    await rename(temporary, path);
  } finally {
    await tryCatch(() => unlink(temporary));
  }
}
