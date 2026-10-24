import type { ConnectionSettings } from "@patchbay/contracts";
import {
  exceedsJsonDepth,
  isOperationError,
  OperationError,
  tryCatch,
} from "@patchbay/utils";
import { z } from "zod";
import {
  assertOpenapiPathValue,
  hasControlCharacters,
} from "./openapi-path.js";
import { validateToolValue } from "./tool-preparation.js";
import { createTargetFetch } from "./upstream-target.js";

const mappingSchema = z.object({
  securityScheme: z.string(),
  method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]),
  path: z.string(),
  bodyMedia: z.string().optional(),
  parameters: z.array(
    z.object({
      in: z.enum(["path", "query", "header"]),
      name: z.string(),
      explode: z.boolean(),
    }),
  ),
  responses: z.array(
    z.object({ status: z.string(), media: z.string(), schema: z.unknown() }),
  ),
});
function component(value: unknown) {
  return encodeURIComponent(String(value)).replace(/[!'()*]/g, (char) => {
    return `%${char.charCodeAt(0).toString(16).toUpperCase()}`;
  });
}
function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
export async function invokeOpenapiTool(
  settings: ConnectionSettings,
  secret: string | null,
  definition: { name: string },
  args: Record<string, unknown>,
  signal: AbortSignal,
  _deadline: number,
  _discoveryDeadline: number,
  assertPrepared: () => void,
  handoff: (start: () => Promise<Response>) => Promise<Response>,
) {
  const mapping = mappingSchema.parse(
    "openapi" in definition ? definition.openapi : null,
  );
  let path = mapping.path;
  const query: string[] = [];
  const headers = new Headers();
  for (const parameter of mapping.parameters) {
    const location = args[parameter.in === "header" ? "headers" : parameter.in];
    if (!object(location) || !Object.hasOwn(location, parameter.name)) {
      continue;
    }
    const value = location[parameter.name];
    if (parameter.in === "path") {
      const [error] = await tryCatch(() =>
        assertOpenapiPathValue(String(value)),
      );
      if (error) {
        throw new OperationError(
          "INPUT_INVALID",
          "Path values must be safe single segments without separators, dot segments, controls or malformed encoding.",
        );
      }
      path = path.replace(`{${parameter.name}}`, component(value));
    } else if (parameter.in === "query") {
      const values = Array.isArray(value) ? value : [value];
      if (parameter.explode) {
        for (const item of values) {
          query.push(`${component(parameter.name)}=${component(item)}`);
        }
      } else {
        query.push(
          `${component(parameter.name)}=${values.map(component).join(",")}`,
        );
      }
    } else {
      if (hasControlCharacters(String(value))) {
        throw new OperationError(
          "INPUT_INVALID",
          "Header parameters cannot contain control characters.",
        );
      }
      headers.set(parameter.name, String(value));
    }
  }
  const [pathError] = await tryCatch(() => {
    for (const segment of path.split("/").slice(1)) {
      assertOpenapiPathValue(segment);
    }
  });
  if (pathError) {
    throw new OperationError(
      "INPUT_INVALID",
      "The assembled operation path must contain safe single segments.",
    );
  }
  const url = new URL(
    `${settings.endpoint.replace(/\/$/, "")}${path}${query.length > 0 ? `?${query.join("&")}` : ""}`,
  );
  headers.set(
    "Accept",
    [
      ...new Set(
        mapping.responses.map((response) => response.media).filter(Boolean),
      ),
    ].join(", "),
  );
  if (
    mapping.securityScheme !== "" &&
    secret &&
    (settings.credential.type === "bearer" ||
      settings.credential.type === "oauth")
  ) {
    headers.set("Authorization", `Bearer ${secret}`);
  }
  if (
    mapping.securityScheme !== "" &&
    secret &&
    settings.credential.type === "header"
  ) {
    headers.set(settings.credential.headerName, secret);
  }
  let body: string | undefined;
  if (Object.hasOwn(args, "body")) {
    body = JSON.stringify(args.body);
    headers.set("Content-Type", mapping.bodyMedia ?? "application/json");
  }
  let used = false;
  const fetch = createTargetFetch(
    settings,
    signal,
    assertPrepared,
    (start) => {
      if (used) {
        throw invalid();
      }
      used = true;
      return handoff(start);
    },
    { url, responseProfile: "openapi" },
  );
  const [error, response] = await tryCatch(() => {
    return fetch(url, {
      method: mapping.method,
      headers,
      signal,
      ...(body === undefined ? {} : { body }),
    });
  });
  if (error) {
    throw isOperationError(error)
      ? error
      : new OperationError(
          "UPSTREAM_UNAVAILABLE",
          "The upstream connection was interrupted. Inspect provider state before retrying.",
        );
  }
  const statuses = mapping.responses.filter(
    (item) => item.status === String(response.status),
  );
  const ranges = mapping.responses.filter(
    (item) => item.status === `${Math.floor(response.status / 100)}XX`,
  );
  const candidates =
    statuses.length > 0
      ? statuses
      : ranges.length > 0
        ? ranges
        : mapping.responses.filter((item) => item.status === "default");
  if (response.status === 204 && candidates.some((item) => item.media === "")) {
    return { content: [] };
  }
  const media = response.headers
    .get("content-type")
    ?.split(";")[0]
    ?.trim()
    .toLowerCase();
  const selected = candidates.find((item) => item.media === media);
  if (!selected) {
    throw invalid();
  }
  const text = await response.text();
  let value: unknown = text;
  if (media !== "text/plain") {
    if (exceedsJsonDepth(text, 32)) {
      throw invalid();
    }
    const [parseError, parsed] = await tryCatch((): unknown =>
      JSON.parse(text),
    );
    if (parseError) {
      throw invalid();
    }
    value = parsed;
  }
  await validateToolValue(
    {
      name: "response",
      inputSchema: { type: "object" },
      outputSchema: selected.schema,
    },
    value,
    true,
    signal,
  );
  return media === "text/plain"
    ? { content: [{ type: "text" as const, text }] }
    : {
        content: [{ type: "text" as const, text: JSON.stringify(value) }],
        structuredContent: value,
      };
}
function invalid() {
  return new OperationError(
    "UPSTREAM_INVALID_RESULT",
    "The upstream did not return a complete response matching its declared status, media and schema.",
  );
}
