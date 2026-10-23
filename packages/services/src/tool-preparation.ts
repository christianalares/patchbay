import { Worker } from "node:worker_threads";
import { OperationError } from "@patchbay/utils";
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

let active = 0;
export function prepareTools(
  tools: unknown[],
  targetRevision: number,
  signal: AbortSignal,
  credentialHeader: string | null,
  validation?: { value: unknown; output: boolean },
) {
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
      workerData: {
        tools,
        targetRevision,
        credentialHeader,
        validation,
      },
      resourceLimits: {
        maxOldGenerationSizeMb: 64,
      },
      execArgv: [],
    },
  );
  return new Promise<z.infer<typeof preparedToolsSchema>>((resolve, reject) => {
    let settled = false;
    const finish = (error?: Error, value?: unknown) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      void worker.terminate().finally(() => {
        active -= 1;
      });

      if (error) {
        reject(error);
        return;
      }

      const parsed = preparedToolsSchema.safeParse(value);
      if (!parsed.success) {
        reject(invalid());
        return;
      }
      resolve(parsed.data);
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
) {
  const results = await prepareTools([definition], 0, signal, null, {
    value,
    output,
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
