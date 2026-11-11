import { Worker } from "node:worker_threads";
import type { ConnectionSettings } from "@patchbay/contracts";
import { OperationError, tryCatch } from "@patchbay/utils";
import { z } from "zod";

const preparedToolsSchema = z.array(
  z.object({
    name: z.string(),
    available: z.boolean(),
    fingerprint: z.string().nullable(),
    reason: z.string().nullable(),
    valid: z.boolean().optional(),
    definition: z.record(z.string(), z.unknown()).optional(),
  }),
);

type Validation = {
  value: unknown;
  output: boolean;
  adapter: "remote-mcp" | "openapi";
};
type PreparationWork = {
  toolAdapter?: "slack-browser" | undefined;
  tools?: unknown[];
  targetRevision: number;
  credentialHeader?: string | null;
  validation?: Validation | undefined;
  document?: string;
  openapi?: {
    endpoint: string;
    securityScheme: string;
    securitySelections: Record<string, string>;
    credentialType: string;
    credentialHeader: string | null;
    oauth?:
      | {
          issuer: string;
          authorizationEndpoint: string;
          tokenEndpoint: string;
          scopes: string[];
        }
      | undefined;
  };
};
let active = 0;
export function prepareTools(
  tools: unknown[],
  targetRevision: number,
  signal: AbortSignal,
  credentialHeader: string | null,
  validation?: Validation,
  toolAdapter?: "slack-browser",
) {
  return runPreparation(
    { tools, targetRevision, credentialHeader, validation, toolAdapter },
    signal,
  );
}

function runPreparation(work: PreparationWork, signal: AbortSignal) {
  return runBoundedPreparation(work, signal).then((value) => {
    if (
      typeof value === "object" &&
      value !== null &&
      "openapiError" in value
    ) {
      throw new OperationError(
        "OPENAPI_INVALID",
        "Description rejected: use unambiguous strict JSON OpenAPI 3.0/3.1 with the supported paths, security and schema profile.",
      );
    }
    const parsed = preparedToolsSchema.safeParse(value);
    if (!parsed.success) {
      throw invalid();
    }
    return parsed.data;
  });
}

export function runBoundedPreparation(
  work: PreparationWork | { catalog: unknown },
  signal: AbortSignal,
) {
  const validation = "validation" in work ? work.validation : undefined;
  if (validation) {
    assertValueDepth(validation.value, validation.output);
  }
  if (active >= 2) {
    throw new OperationError(
      "SERVER_BUSY",
      "Tool preparation is busy. Retry shortly.",
    );
  }
  signal.throwIfAborted();
  active += 1;
  const worker = new Worker(
    new URL("./tool-preparation-worker.js", import.meta.url),
    {
      workerData: work,
      resourceLimits: {
        maxOldGenerationSizeMb: 64,
      },
      execArgv: [],
    },
  );
  return new Promise<unknown>((resolve, reject) => {
    let settled = false;
    const finish = (error?: Error, value?: unknown) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      const complete = async () => {
        const [terminationError] = await tryCatch(() => worker.terminate());
        active -= 1;
        if (error || terminationError) {
          reject(error ?? invalid());
          return;
        }
        resolve(value);
      };
      void complete();
    };
    const abort = () => {
      return finish(
        new OperationError(
          "CALL_TIMEOUT",
          "Discovery timed out. Check the endpoint and retry explicitly.",
        ),
      );
    };
    const timer = setTimeout(() => {
      return finish(invalid());
    }, 1_000);
    signal.addEventListener("abort", abort, {
      once: true,
    });
    worker.once("message", (value) => {
      return finish(undefined, value);
    });
    worker.once("error", () => {
      return finish(invalid());
    });
    worker.once("exit", () => {
      if (!settled) {
        finish(invalid());
      }
    });
  });
}

function invalid() {
  return new OperationError(
    "UPSTREAM_INVALID_RESULT",
    "Tool definitions could not be prepared within the supported schema and work bounds.",
  );
}

export async function validateToolValue(
  definition: unknown,
  value: unknown,
  output: boolean,
  signal: AbortSignal,
  adapter: "remote-mcp" | "openapi" = "remote-mcp",
) {
  const results = await prepareTools([definition], 0, signal, null, {
    value,
    output,
    adapter,
  });
  if (!results[0]?.available || results[0].valid !== true) {
    throw new OperationError(
      output ? "UPSTREAM_INVALID_RESULT" : "INPUT_INVALID",
      output
        ? "The upstream result does not match the declared output schema."
        : "Tool arguments do not match the current input schema.",
    );
  }
}

function assertValueDepth(value: unknown, output: boolean) {
  const pending = [{ value, depth: 0 }];
  while (pending.length > 0) {
    const item = pending.pop();
    if (!item) {
      break;
    }
    if (typeof item.value === "number" && !Number.isFinite(item.value)) {
      throw new OperationError(
        output ? "UPSTREAM_INVALID_RESULT" : "INPUT_INVALID",
        "Tool data must contain finite JSON numbers.",
      );
    }
    if (item.depth > 32) {
      throw new OperationError(
        output ? "UPSTREAM_INVALID_RESULT" : "INPUT_INVALID",
        "Tool data exceeds the supported nesting depth.",
      );
    }
    if (typeof item.value === "object" && item.value !== null) {
      for (const child of Object.values(item.value)) {
        pending.push({ value: child, depth: item.depth + 1 });
      }
    }
  }
}

export function prepareOpenapi(
  document: string,
  settings: ConnectionSettings,
  targetRevision: number,
  signal: AbortSignal,
  oauth?: NonNullable<PreparationWork["openapi"]>["oauth"],
) {
  return runPreparation(
    {
      document,
      targetRevision,
      openapi: {
        endpoint: settings.endpoint,
        securityScheme: settings.securityScheme,
        securitySelections: settings.securitySelections,
        credentialType: settings.credential.type,
        oauth,
        credentialHeader:
          settings.credential.type === "header"
            ? settings.credential.headerName
            : null,
      },
    },
    signal,
  );
}
