import { constants } from "node:fs";
import { lstat, mkdir, open, unlink } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import {
  failureSchema,
  installationStatusSchema,
  ownerSummarySchema,
} from "@patchbay/contracts";
import { OperationError, tryCatch } from "@patchbay/utils";
import { z } from "zod";

const profileSchema = z.object({
  origin: z.url(),
  installationId: z.uuid(),
  token: z.string().regex(/^pb_manage_[a-f0-9]{32}\.[A-Za-z0-9_-]{43}$/),
  allowInsecureHttp: z.boolean(),
});
export type TargetFlags = {
  url?: string;
  profile?: string;
  "cli-dir"?: string;
  "allow-insecure-http"?: boolean;
};
export const targetOptions = {
  url: { type: "string" },
  profile: { type: "string" },
  "cli-dir": { type: "string" },
  "allow-insecure-http": { type: "boolean" },
} as const;

function canonicalOrigin(value: string, insecure: boolean) {
  const url = URL.canParse(value) ? new URL(value) : null;
  if (
    !url ||
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  ) {
    throw new OperationError(
      "TARGET_INVALID",
      "Choose an exact HTTP(S) origin without credentials, path, query or fragment.",
    );
  }
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol === "http:" && !loopback && !insecure) {
    throw new OperationError(
      "INSECURE_TARGET",
      "This HTTP target transmits secrets without TLS. Enroll explicitly with --allow-insecure-http only if intended.",
    );
  }
  return url.origin;
}
function profileName(value?: string) {
  const name = value ?? "default";
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(name)) {
    throw new OperationError(
      "PROFILE_INVALID",
      "Use a profile name of 1–64 letters, digits, underscores or hyphens.",
    );
  }
  return name;
}
async function privateDirectory(path?: string, create = false) {
  const directory = resolve(path ?? join(homedir(), ".patchbay-cli"));
  if (create) {
    const [error] = await tryCatch(() => mkdir(directory, { mode: 0o700 }));
    if (error && !("code" in error && error.code === "EEXIST")) {
      throw new OperationError(
        "PROFILE_UNAVAILABLE",
        "Create the CLI directory under a private writable parent directory.",
      );
    }
  }
  const [error, info] = await tryCatch(() => lstat(directory));
  if (
    error ||
    !info.isDirectory() ||
    info.isSymbolicLink() ||
    (info.mode & 0o777) !== 0o700 ||
    (process.getuid && info.uid !== process.getuid())
  ) {
    throw new OperationError(
      "PROFILE_UNSAFE",
      "CLI storage must be an owned directory with mode0700 and no symlink.",
    );
  }
  return directory;
}
async function readProfile(flags: TargetFlags) {
  const directory = await privateDirectory(flags["cli-dir"]);
  const path = join(directory, `${profileName(flags.profile)}.json`);
  const [error, file] = await tryCatch(() => {
    return open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  });
  if (error) {
    throw new OperationError(
      "PROFILE_UNAVAILABLE",
      "Enroll this profile using auth login, or check private CLI storage.",
    );
  }
  try {
    const info = await file.stat();
    if (
      !info.isFile() ||
      info.nlink !== 1 ||
      (info.mode & 0o777) !== 0o600 ||
      info.size > 4096 ||
      (process.getuid && info.uid !== process.getuid())
    ) {
      throw new OperationError(
        "PROFILE_UNSAFE",
        "CLI profiles must be owned regular mode0600 files without hardlinks or symlinks.",
      );
    }
    const text = await file.readFile("utf8");
    const [parseError, saved] = await tryCatch(() => {
      return profileSchema.parse(JSON.parse(text));
    });
    if (parseError) {
      throw new OperationError(
        "PROFILE_INVALID",
        "This profile is invalid. Remove it and enroll a new credential.",
      );
    }
    return { ...saved, path };
  } finally {
    await file.close();
  }
}
async function publicStatus(origin: string) {
  const [error, response] = await tryCatch(() => {
    return fetch(`${origin}/api/installation/status`, {
      redirect: "manual",
      signal: AbortSignal.timeout(3000),
    });
  });
  if (error) {
    throw unreachable();
  }
  if (!response.ok) {
    throw new OperationError(
      "TARGET_UNAVAILABLE",
      "Target status is unavailable or redirected. Check the exact origin; no credential was sent.",
    );
  }
  const [parseError, status] = await tryCatch(async () => {
    const input: unknown = await response.json();
    return installationStatusSchema.parse(input);
  });
  if (parseError) {
    throw new OperationError(
      "TARGET_INVALID",
      "Target did not return a valid Patchbay installation status.",
    );
  }
  return status;
}
async function authenticatedRequest(
  profile: typeof profileSchema._output,
  path: string,
  method = "GET",
  input?: unknown,
  document?: string,
) {
  const status = await publicStatus(profile.origin);
  if (status.installationId !== profile.installationId) {
    throw new OperationError(
      "INSTALLATION_CHANGED",
      "This origin now serves a different installation. No credential was sent. Enroll a new profile after checking the target.",
    );
  }
  const [error, response] = await tryCatch(() => {
    return fetch(`${profile.origin}/api/management/v1/${path}`, {
      method,
      redirect: "manual",
      headers: {
        Authorization: `Bearer ${profile.token}`,
        ...(method !== "GET" ? { "Content-Type": "application/json" } : {}),
      },
      ...(method === "GET"
        ? {}
        : { body: document ?? JSON.stringify(input ?? {}) }),
      signal: AbortSignal.timeout(path.startsWith("catalog") ? 35_000 : 15_000),
    });
  });
  if (error) {
    throw unreachable();
  }
  if (response.status >= 300 && response.status < 400) {
    throw new OperationError(
      "TARGET_REDIRECTED",
      "Authenticated redirects are refused. Enroll the exact configured origin.",
    );
  }
  const [parseError, result] = await tryCatch(
    (): Promise<unknown> => response.json(),
  );
  if (!response.ok) {
    const failure = failureSchema.safeParse(result);
    const code =
      failure.success && /^[A-Z_]{1,64}$/.test(failure.data.error.code)
        ? failure.data.error.code
        : "MANAGEMENT_FAILED";
    let message =
      "Management operation failed. Check current settings, revision and any required current-password proof.";
    if (path.startsWith("catalog")) {
      const catalogMessages: Record<string, string> = {
        CATALOG_UNCONFIGURED:
          "Configure an independently verified source URL, catalog identity and pinned Ed25519 public keys with source-preview/source-set before refreshing.",
        CATALOG_UNTRUSTED:
          "Catalog verification failed. Check the exact source and current pinned keys. The committed cache remains available; no Connection was changed.",
        CATALOG_INCOMPATIBLE:
          "Choose a supported compatible definition/setup from catalog list, or correct the complete local JSON definition and advance its revision.",
        CATALOG_STALE:
          "New source data must be fresh. For a retained stale choice, review its exact revision and explicitly set acknowledgeStale for creation.",
        CATALOG_SOURCE_CHANGED:
          "Refresh catalog list and preview the exact source or creation again using its current revision and confirmation.",
        CATALOG_ROLLBACK:
          "The catalog sequence or Provider revision is below retained history or reuses changed/withdrawn content. Publish a corrected greater revision/sequence; removal does not reset floors.",
        CATALOG_EQUIVOCATION:
          "The source reused a sequence with different bytes. Publish a corrected greater sequence; the committed cache remains available.",
        CATALOG_CLOCK:
          "Repair the installation clock before ingestion; it is behind the last verified acceptance. Replay history has been retained.",
        CATALOG_RATE_LIMITED:
          "Manual catalog refresh is limited to once per minute. Read catalog list for status before retrying.",
      };
      message =
        catalogMessages[code] ??
        "Catalog operation failed. Browse current source/Provider state, verify the exact revision and supported input, then retry explicitly.";
    } else if (path.includes("/openapi") && code === "OPENAPI_INVALID") {
      message =
        "Description rejected. Use strict JSON OpenAPI 3.0/3.1, an unambiguous supported operation/schema profile, and a document file under 4 MiB. Inspect the Connection after importing for quarantined operations.";
    } else if (code === "CONNECTION_CHANGED") {
      message =
        "The Connection changed. Refresh with connection inspect, review the current revision, and retry explicitly.";
    } else if (path.startsWith("activity") && code === "INPUT_INVALID") {
      message =
        "Activity filters or cursor are invalid. Use activity list --help, keep filters/page size unchanged, or restart pagination.";
    } else if (
      path.includes("/authorizations/") &&
      ["INPUT_INVALID", "CLIENT_AUTHORIZATION_UNAVAILABLE"].includes(code)
    ) {
      message =
        "Choose the exact Client Authorization ID from access-group authorizations --id GROUP_ID, then use revoke-authorization --id GROUP_ID --authorization-id AUTHORIZATION_ID. Refresh the list before retrying.";
    } else if (code === "INPUT_INVALID" && path.includes("/tools")) {
      message =
        "Supply current definitionFingerprint/observationRevision and selected/blocked with revision, or classificationRevision with classification (unknown/read-only/mutating). Refresh with tool-policy inspect before retrying.";
    } else if (code === "INPUT_INVALID" && path.startsWith("access-groups")) {
      message =
        'Supply valid Access Group JSON: create {name}, rename {name,revision}, grant {revision,mode:"all"|"selected"|"read-only"}, or remove/remove-grant {revision}. Resource commands require current UUIDs.';
    } else if (code === "OAUTH_CLIENT_IN_USE") {
      message =
        "This registration has active Client Authorizations. Inspect its groups and revoke those authorizations before removing it.";
    } else if (path.startsWith("oauth-clients") && response.status === 400) {
      message =
        "Client registration was rejected. Use native HTTP loopback or web HTTPS callbacks, code/refresh grants, mcp scope, and none/client_secret_basic/client_secret_post authentication. Remote metadata and private-use callbacks are unsupported.";
    } else if (code === "TOOL_POLICY_CHANGED") {
      message =
        "Tool policy or definition changed. Refresh with connection probe and tool-policy inspect, review the current definition/revisions, and try again.";
    } else if (code === "ACCESS_GROUP_CHANGED") {
      message =
        "This Access Group changed. Refresh with access-group inspect and retry with its current revision.";
    } else if (code === "ACCESS_GROUP_UNAVAILABLE") {
      message =
        "This Access Group is unavailable. Refresh with access-group list and use a current ID.";
    } else if (code === "CONNECTION_UNAVAILABLE") {
      message =
        "This Connection is unavailable. Refresh with connection list and use a current Connection ID.";
    } else if (response.status === 401) {
      message =
        code === "INVALID_CREDENTIALS"
          ? "The current Owner password is incorrect. Retry with the current Owner password."
          : "Management Credential is invalid, expired or revoked. Enroll again from Settings → CLI access.";
    } else if (response.status === 429) {
      message =
        "Password verification is throttled. Wait five minutes before trying again.";
    }
    throw new OperationError(code, message);
  }
  if (parseError) {
    throw new OperationError(
      "TARGET_INVALID",
      "Target returned an invalid management response.",
    );
  }
  return result;
}
export async function managementClient(flags: TargetFlags) {
  const environmentToken = process.env.PATCHBAY_MANAGEMENT_TOKEN;
  let profile: typeof profileSchema._output;
  if (environmentToken !== undefined) {
    if (!flags.url || flags.profile) {
      throw new OperationError(
        "TARGET_REQUIRED",
        "PATCHBAY_MANAGEMENT_TOKEN requires an explicit --url and no saved profile.",
      );
    }
    const origin = canonicalOrigin(
      flags.url,
      flags["allow-insecure-http"] === true,
    );
    const status = await publicStatus(origin);
    const parsed = profileSchema.safeParse({
      origin,
      installationId: status.installationId,
      token: environmentToken,
      allowInsecureHttp: flags["allow-insecure-http"] === true,
    });
    if (!parsed.success) {
      throw new OperationError(
        "UNAUTHORIZED",
        "Supply a valid Management Credential through the environment or enroll a private profile.",
      );
    }
    profile = parsed.data;
  } else {
    const saved = await checkedProfile(flags);
    profile = saved;
  }
  return {
    async backup(input: unknown, signal: AbortSignal) {
      const status = await publicStatus(profile.origin);
      if (status.installationId !== profile.installationId) {
        throw new OperationError(
          "INSTALLATION_CHANGED",
          "The target installation changed. Enroll again after checking its identity.",
        );
      }
      const response = await fetch(
        `${profile.origin}/api/management/v1/backup/export`,
        {
          method: "POST",
          redirect: "manual",
          headers: {
            Authorization: `Bearer ${profile.token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(input),
          signal,
        },
      );
      if (!response.ok) {
        const [error, input] = await tryCatch(
          (): Promise<unknown> => response.json(),
        );
        const failure = error ? null : failureSchema.safeParse(input);
        const code =
          failure?.success && /^[A-Z_]{1,64}$/.test(failure.data.error.code)
            ? failure.data.error.code
            : "BACKUP_FAILED";
        throw new OperationError(
          code,
          code === "INVALID_CREDENTIALS"
            ? "The current Owner password is incorrect."
            : code === "UNAUTHORIZED"
              ? "Enroll a current Management Credential from Settings → CLI access."
              : "Backup export did not complete. Check authority/private storage; for a large or busy installation, stop it and use local export. Retry explicitly, at most once per minute online.",
        );
      }
      if (
        response.headers.get("content-type") !== "application/octet-stream" ||
        !response.body
      ) {
        throw new OperationError(
          "BACKUP_INVALID",
          "The target did not return an encrypted backup.",
        );
      }
      const receipt = z
        .strictObject({
          exportId: z.uuid(),
          snapshotTime: z.iso.datetime(),
          byteCount: z
            .number()
            .int()
            .min(64)
            .max(1024 ** 3 + 128 * 1024),
        })
        .safeParse({
          exportId: response.headers.get("x-patchbay-export-id"),
          snapshotTime: response.headers.get("x-patchbay-snapshot-time"),
          byteCount: Number(response.headers.get("content-length")),
        });
      if (!receipt.success) {
        await response.body.cancel();
        throw new OperationError(
          "BACKUP_INVALID",
          "The target returned invalid encrypted-backup framing.",
        );
      }
      return {
        body: response.body,
        receipt: {
          ...receipt.data,
          completed: true,
          formatVersion: 1,
          producerVersion: "0.1.0",
        },
      };
    },
    importCatalog(path: string, document: string) {
      return authenticatedRequest(profile, path, "POST", undefined, document);
    },
    importOpenapi(path: string, document: string) {
      return authenticatedRequest(profile, path, "PUT", undefined, document);
    },
    request(path: string, method = "GET", input?: unknown) {
      return authenticatedRequest(profile, path, method, input);
    },
  };
}
export async function enrollProfile(flags: TargetFlags, token: string) {
  if (!flags.url) {
    throw new OperationError(
      "TARGET_REQUIRED",
      "auth login requires --url and a Management Credential from Settings → CLI access.",
    );
  }
  const origin = canonicalOrigin(
    flags.url,
    flags["allow-insecure-http"] === true,
  );
  const status = await publicStatus(origin);
  const parsed = profileSchema.safeParse({
    origin,
    installationId: status.installationId,
    token,
    allowInsecureHttp: flags["allow-insecure-http"] === true,
  });
  if (!parsed.success) {
    throw new OperationError(
      "UNAUTHORIZED",
      "Enter a Management Credential from Settings → CLI access.",
    );
  }
  const result = await authenticatedRequest(parsed.data, "owner");
  const summary = ownerSummarySchema.safeParse(result);
  if (
    !summary.success ||
    summary.data.installationId !== status.installationId
  ) {
    throw new OperationError(
      "TARGET_INVALID",
      "Target owner authority does not match its installation status.",
    );
  }
  const directory = await privateDirectory(flags["cli-dir"], true);
  const path = join(directory, `${profileName(flags.profile)}.json`);
  const [fileError, file] = await tryCatch(() => open(path, "wx", 0o600));
  if (fileError) {
    throw new OperationError(
      "PROFILE_EXISTS",
      "The profile already exists or cannot be created. Use auth logout before replacing it.",
    );
  }
  try {
    await file.writeFile(`${JSON.stringify(parsed.data)}\n`);
    await file.sync();
  } finally {
    await file.close();
  }
  return {
    enrolled: true,
    profile: profileName(flags.profile),
    origin,
    installationId: status.installationId,
    allowInsecureHttp: parsed.data.allowInsecureHttp,
  };
}
export async function logoutProfile(flags: TargetFlags) {
  const saved = await checkedProfile(flags);
  const [error] = await tryCatch(async () => {
    await authenticatedRequest(
      saved,
      `credentials/${saved.token.slice(10, 42)}/revoke`,
      "POST",
    );
  });
  await unlink(saved.path);
  if (error) {
    throw new OperationError(
      "REVOCATION_UNCONFIRMED",
      "Local credential erased; remote revocation is unconfirmed. Revoke it in Settings → CLI access when the target is available.",
    );
  }
  return { loggedOut: true, remoteRevoked: true };
}
function unreachable() {
  return new OperationError(
    "TARGET_UNAVAILABLE",
    "Could not reach the target with normal TLS verification. Check the exact origin, certificate and network.",
  );
}

async function checkedProfile(flags: TargetFlags) {
  const saved = await readProfile(flags);
  if (
    flags.url &&
    canonicalOrigin(flags.url, saved.allowInsecureHttp) !== saved.origin
  ) {
    throw new OperationError(
      "TARGET_MISMATCH",
      "A saved credential cannot be sent to a different origin. Enroll a separate profile for that target.",
    );
  }
  canonicalOrigin(saved.origin, saved.allowInsecureHttp);
  return saved;
}
