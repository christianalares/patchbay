import { createHash } from "node:crypto";
import { parentPort, workerData } from "node:worker_threads";
import { isReservedUpstreamHeader } from "@patchbay/contracts";
import { tryCatch } from "@patchbay/utils";
import { Ajv2020 } from "ajv/dist/2020.js";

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
  "x-mcp-header",
]);

const ajv = new Ajv2020({
  strictSchema: true,
  strictNumbers: true,
  strictTypes: false,
  strictTuples: false,
  strictRequired: false,
  allErrors: false,
  validateFormats: false,
  logger: false,
});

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
        item !== "https://json-schema.org/draft/2020-12/schema"
      ) {
        throw new Error("Unsupported dialect");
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
      } else if (["items", "additionalProperties", "not"].includes(key)) {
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
  if (Buffer.byteLength(JSON.stringify(prepared)) > 256 * 1024) {
    throw new Error("Expanded schema bound");
  }

  if (!object(prepared) && typeof prepared !== "boolean") {
    throw new Error("Invalid schema");
  }
  return ajv.compile(prepared);
}

const input: unknown = workerData;
if (
  !object(input) ||
  !Array.isArray(input.tools) ||
  typeof input.targetRevision !== "number"
) {
  throw new Error("Invalid work");
}

const names = input.tools.map((tool) => {
  return object(tool) ? tool.name : undefined;
});

const results = await Promise.all(
  input.tools.map(async (tool) => {
    if (
      !object(tool) ||
      typeof tool.name !== "string" ||
      tool.name.length < 1 ||
      tool.name.length > 128 ||
      [...tool.name].some((char) => {
        return char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127;
      })
    ) {
      throw new Error("Malformed tool identity");
    }

    const [error, fingerprint] = await tryCatch(() => {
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

      const manifest = {
        version: 1,
        adapter: "remote-mcp",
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
          "Unsupported or ambiguous tool definition. Review the upstream schema and required capabilities.",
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
