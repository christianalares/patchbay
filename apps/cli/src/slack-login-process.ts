import { spawn } from "node:child_process";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { OperationError } from "@patchbay/utils";

export function runSlackLogin(options: {
  executable?: string;
  browser?: string;
  signal?: AbortSignal;
  quiet?: boolean;
}) {
  const executable =
    options.executable ?? join(homedir(), ".local", "bin", "slackcli");
  if (
    !isAbsolute(executable) ||
    (options.browser && !isAbsolute(options.browser))
  ) {
    throw new OperationError(
      "INPUT_INVALID",
      "SlackCLI and browser executable paths must be absolute.",
    );
  }
  return new Promise<void>((resolve, reject) => {
    const child = spawn(
      executable,
      ["auth", "login-auto", "--secret-backend", "file", "--timeout", "600"],
      {
        stdio: options.quiet ? "ignore" : "inherit",
        shell: false,
        env: {
          ...process.env,
          ...(options.browser ? { SLACKCLI_BROWSER: options.browser } : {}),
          SLACKCLI_BROWSER_PROFILE: join(
            homedir(),
            ".config",
            "slackcli",
            "patchbay-browser-profile",
          ),
        },
      },
    );
    let force: ReturnType<typeof setTimeout> | undefined;
    const stop = () => {
      child.kill("SIGTERM");
      force ??= setTimeout(() => child.kill("SIGKILL"), 5000);
      force.unref();
    };
    const timer = setTimeout(stop, 610_000);
    timer.unref();
    options.signal?.addEventListener("abort", stop, { once: true });
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
    if (options.signal?.aborted) {
      stop();
    }
    child.once("error", () =>
      reject(
        new OperationError(
          "SLACK_CLI_UNAVAILABLE",
          "Install SlackCLI or set its absolute executable path, then try again.",
        ),
      ),
    );
    child.once("close", (code) => {
      clearTimeout(timer);
      clearTimeout(force);
      options.signal?.removeEventListener("abort", stop);
      process.off("SIGINT", stop);
      process.off("SIGTERM", stop);
      if (code === 0 && !options.signal?.aborted) {
        resolve();
      } else {
        reject(
          new OperationError(
            "SLACK_LOGIN_FAILED",
            "Slack sign-in did not finish. Return to Patchbay and start sign-in again.",
          ),
        );
      }
    });
  });
}
