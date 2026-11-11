import { createHash } from "node:crypto";
import { parentPort, workerData } from "node:worker_threads";
import { isReservedUpstreamHeader } from "@patchbay/contracts/upstream-headers";
import { tryCatch } from "@patchbay/utils";
import { Ajv } from "ajv";
import { Ajv2020 } from "ajv/dist/2020.js";
import { compileOpenapi } from "./openapi-definition.js";

const schemaKeys = new Set([
  "$schema",
  "$ref",
  "$defs",
  "definitions",
  "type",
  "properties",
  "required",
  "additionalProperties",
  "items",
  "enum",
  "const",
  "minimum",
  "maximum",
  "exclusiveMinimum",
  "exclusiveMaximum",
  "multipleOf",
  "minLength",
  "maxLength",
  "minItems",
  "maxItems",
  "minProperties",
  "maxProperties",
  "allOf",
  "anyOf",
  "oneOf",
  "not",
  "title",
  "description",
  "default",
  "examples",
  "deprecated",
  "readOnly",
  "writeOnly",
  "format",
  "pattern",
  "propertyNames",
  "x-mcp-header",
]);

const validationOptions = {
  strictSchema: true,
  strictNumbers: true,
  strictTypes: false,
  strictTuples: false,
  strictRequired: false,
  allErrors: false,
  validateFormats: false,
  logger: false as const,
};
const ajv = new Ajv2020(validationOptions);
const draft7 = new Ajv(validationOptions);

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonical).join(",")}]`;
  }

  if (object(value)) {
    return `{${Object.keys(value)
      .sort()
      .map((key) => {
        return `${JSON.stringify(key)}:${canonical(value[key])}`;
      })
      .join(",")}}`;
  }

  return JSON.stringify(value);
}

function prepareSchema(root: unknown, credentialHeader: string | null) {
  let nodes = 0;
  const mirrors = new Set<string>();
  function walk(
    value: unknown,
    depth: number,
    refs: Set<string>,
    mirrorReachable: boolean,
  ): unknown {
    nodes += 1;
    if (nodes > 10_000 || depth > 32) {
      throw new Error("Schema work bound");
    }

    if (typeof value === "boolean") {
      return value;
    }

    if (!object(value)) {
      throw new Error("Invalid schema");
    }

    if ("$ref" in value) {
      if (
        typeof value.$ref !== "string" ||
        !/^#\/(?:\$defs|definitions)\//.test(value.$ref) ||
        Object.keys(value).length !== 1 ||
        refs.has(value.$ref)
      ) {
        throw new Error("Unsupported reference");
      }
      let target: unknown = root;
      for (const segment of value.$ref.slice(2).split("/")) {
        if (!object(target)) {
          throw new Error("Missing reference");
        }

        const key = segment.replace(/~1/g, "/").replace(/~0/g, "~");
        if (!Object.hasOwn(target, key)) {
          throw new Error("Missing reference");
        }
        target = target[key];
      }

      return walk(target, depth + 1, new Set([...refs, value.$ref]), false);
    }

    const output: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      if (!schemaKeys.has(key)) {
        throw new Error("Unsupported schema keyword");
      }

      if (
        key === "$schema" &&
        item !== "https://json-schema.org/draft/2020-12/schema" &&
        item !== "http://json-schema.org/draft-07/schema#"
      ) {
        throw new Error("Unsupported dialect");
      }

      if (
        key === "pattern" &&
        (typeof item !== "string" || item.length > 512)
      ) {
        throw new Error("Pattern bound");
      }
      if (key === "x-mcp-header") {
        if (
          !mirrorReachable ||
          typeof item !== "string" ||
          !/^[A-Za-z][A-Za-z0-9-]{0,63}$/.test(item) ||
          isReservedUpstreamHeader(item) ||
          mirrors.has(item.toLowerCase()) ||
          (credentialHeader !== null &&
            [item.toLowerCase(), `mcp-param-${item.toLowerCase()}`].includes(
              credentialHeader.toLowerCase(),
            )) ||
          !["string", "number", "integer", "boolean"].includes(
            String(value.type),
          )
        ) {
          throw new Error("Unsupported header mirror");
        }
        mirrors.add(item.toLowerCase());
      } else if (["properties", "$defs", "definitions"].includes(key)) {
        if (!object(item)) {
          throw new Error("Invalid schema map");
        }
        output[key] = Object.fromEntries(
          Object.entries(item).map(([name, child]) => {
            return [
              name,
              walk(child, depth + 1, refs, key === "properties" && depth === 0),
            ];
          }),
        );
      } else if (
        ["items", "additionalProperties", "propertyNames", "not"].includes(key)
      ) {
        output[key] = walk(item, depth + 1, refs, false);
      } else if (["allOf", "anyOf", "oneOf"].includes(key)) {
        if (!Array.isArray(item) || item.length > 16) {
          throw new Error("Combinator bound");
        }
        output[key] = item.map((child) => {
          return walk(child, depth + 1, refs, false);
        });
      } else {
        output[key] = item;
      }
    }

    return output;
  }

  const prepared = walk(root, 0, new Set(), false);
  const expanded = JSON.stringify(prepared);
  const pending = [{ value: prepared, depth: 0 }];
  let expandedNodes = 0;
  while (pending.length > 0) {
    const item = pending.pop();
    if (!item) {
      break;
    }
    expandedNodes += 1;
    if (expandedNodes > 10_000 || item.depth > 32) {
      throw new Error("Expanded schema work bound");
    }
    if (typeof item.value === "object" && item.value !== null) {
      for (const value of Object.values(item.value)) {
        pending.push({ value, depth: item.depth + 1 });
        if (pending.length > 10_000) {
          throw new Error("Expanded schema node bound");
        }
      }
    }
  }
  if (Buffer.byteLength(expanded) > 256 * 1024) {
    throw new Error("Expanded schema bound");
  }

  if (!object(prepared) && typeof prepared !== "boolean") {
    throw new Error("Invalid schema");
  }
  const dialect = object(root) ? root.$schema : undefined;
  return (
    dialect === "http://json-schema.org/draft-07/schema#" ? draft7 : ajv
  ).compile(prepared);
}

const input: unknown = workerData;
if (object(input) && object(input.catalog)) {
  const { catalog } = input;
  const [error, result] = await tryCatch(async () => {
    const validation = await import("./catalog-validation.js");
    if (catalog.kind === "seedDigest") {
      return {
        digest: validation.digest(
          validation.canonical(["patchbay.bundled-seed.v1", catalog.value]),
        ),
      };
    }
    if (
      catalog.kind === "snapshot" &&
      typeof catalog.envelope === "string" &&
      Array.isArray(catalog.publicKeys)
    ) {
      return validation.verifyCatalog(catalog.envelope, catalog.publicKeys);
    }
    if (catalog.kind === "definition") {
      const { parseStrictJson } = await import("./strict-json.js");
      const value =
        typeof catalog.document === "string"
          ? parseStrictJson(catalog.document, 32)
          : catalog.value;
      if (
        typeof catalog.localId === "string" &&
        typeof catalog.localRevision === "number" &&
        object(value)
      ) {
        return validation.validateDefinition(
          {
            ...value,
            providerId: catalog.localId,
            revision: catalog.localRevision,
          },
          prepareSchema,
        );
      }
      return validation.validateDefinition(value, prepareSchema);
    }
    throw new Error("Invalid catalog job");
  });
  parentPort?.postMessage(error ? { catalogError: true } : result);
  process.exit(0);
}
if (object(input) && typeof input.document === "string") {
  const document = input.document;
  const [error, tools] = await tryCatch(() =>
    compileOpenapi(document, input.openapi),
  );
  if (error) {
    parentPort?.postMessage({ openapiError: true });
    process.exit(0);
  }
  input.tools = tools;
}
if (
  !object(input) ||
  !Array.isArray(input.tools) ||
  typeof input.targetRevision !== "number"
) {
  throw new Error("Invalid work");
}

const adapter =
  typeof input.document === "string" ||
  (object(input.validation) && input.validation.adapter === "openapi")
    ? "openapi"
    : input.toolAdapter === "slack-browser"
      ? "slack-browser"
      : "remote-mcp";

const names = input.tools.map((tool) => {
  return object(tool) ? tool.name : undefined;
});

const results = await Promise.all(
  input.tools.map(async (tool) => {
    if (
      !object(tool) ||
      typeof tool.name !== "string" ||
      tool.name.length < 1 ||
      tool.name.length > (adapter === "openapi" ? 4096 : 128) ||
      [...tool.name].some((char) => {
        return char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127;
      })
    ) {
      throw new Error("Malformed tool identity");
    }

    const [error, fingerprint] = await tryCatch(() => {
      if (typeof tool.unavailableReason === "string") {
        throw new Error(tool.unavailableReason);
      }
      if (
        names.filter((name) => {
          return name === tool.name;
        }).length !== 1 ||
        (tool.execution !== undefined &&
          (!object(tool.execution) ||
            Object.values(tool.execution).some((value) => {
              return value !== false && value !== "forbidden";
            })))
      ) {
        throw new Error("Unsupported tool");
      }
      prepareSchema(
        tool.inputSchema,
        typeof input.credentialHeader === "string"
          ? input.credentialHeader
          : null,
      );
      if (tool.outputSchema !== undefined) {
        prepareSchema(
          tool.outputSchema,
          typeof input.credentialHeader === "string"
            ? input.credentialHeader
            : null,
        );
      }

      if (
        adapter === "openapi" &&
        object(tool.openapi) &&
        Array.isArray(tool.openapi.responses)
      ) {
        for (const response of tool.openapi.responses) {
          if (object(response) && response.schema !== undefined) {
            prepareSchema(response.schema, null);
          }
        }
      }
      const manifest = {
        version: 1,
        adapter,
        tool,
        targetRevision: input.targetRevision,
      };
      return `sha256:${createHash("sha256").update(canonical(manifest)).digest("hex")}`;
    });

    if (error) {
      return {
        name: tool.name,
        available: false,
        fingerprint: null,
        reason:
          typeof tool.unavailableReason === "string"
            ? tool.unavailableReason
            : "Unsupported or ambiguous tool definition. Review the upstream schema and required capabilities.",
      };
    }

    return {
      name: tool.name,
      available: true,
      fingerprint,
      reason: null,
      definition: tool,
      ...(object(input.validation)
        ? {
            valid:
              prepareSchema(
                input.validation.output
                  ? (tool.outputSchema ?? true)
                  : tool.inputSchema,
                null,
              )(input.validation.value) === true,
          }
        : {}),
    };
  }),
);
parentPort?.postMessage(results);
