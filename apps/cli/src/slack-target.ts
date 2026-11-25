import { installationStatusSchema } from "@patchbay/contracts";
import { exceedsJsonDepth, OperationError } from "@patchbay/utils";

export function slackTarget(value: string) {
  const url = URL.canParse(value) ? new URL(value) : undefined;
  if (
    !url ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash ||
    (url.protocol !== "https:" &&
      !(
        url.protocol === "http:" &&
        ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)
      ))
  ) {
    throw new OperationError(
      "TARGET_INVALID",
      "Choose the exact HTTPS Patchbay origin. HTTP is supported only on loopback.",
    );
  }
  return url.origin;
}
export async function boundedJson(response: Response) {
  if (!response.body || !response.ok) {
    await response.body?.cancel();
    throw new OperationError(
      "SLACK_LOGIN_FAILED",
      "Patchbay could not continue this Slack sign-in. Check its setup page before trying again.",
    );
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) {
        break;
      }
      size += chunk.value.byteLength;
      if (size > 32_768) {
        throw new OperationError(
          "TARGET_INVALID",
          "Patchbay returned an invalid sign-in response.",
        );
      }
      chunks.push(chunk.value);
    }
    const text = Buffer.concat(chunks).toString("utf8");
    if (exceedsJsonDepth(text, 32)) {
      throw new OperationError(
        "TARGET_INVALID",
        "Patchbay returned an invalid sign-in response.",
      );
    }
    const value: unknown = JSON.parse(text);
    return value;
  } finally {
    await reader.cancel();
  }
}
export async function slackInstallation(origin: string) {
  const response = await fetch(`${origin}/api/installation/status`, {
    redirect: "error",
    signal: AbortSignal.timeout(5000),
  });
  const body = await boundedJson(response);
  return installationStatusSchema.parse(body);
}
