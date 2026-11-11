// All reference expansion and normalization executes within the bounded worker.
export function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
export function localReference(
  root: unknown,
  reference: string,
  kinds: string[],
) {
  if (
    !kinds.some((kind) => reference.startsWith(`#/${kind}/`)) ||
    /~(?![01])/.test(reference)
  ) {
    throw new Error("Unsupported reference");
  }
  let target = root;
  for (const segment of reference.slice(2).split("/")) {
    const key = segment.replace(/~1/g, "/").replace(/~0/g, "~");
    if (!record(target) || !Object.hasOwn(target, key)) {
      throw new Error("Missing reference");
    }
    target = target[key];
  }
  return target;
}
export function normalizeOpenapiSchema(
  root: unknown,
  schema: unknown,
  old: boolean,
  budget = { nodes: 0, bytes: 0 },
) {
  function walk(value: unknown, depth: number, refs: Set<string>): unknown {
    budget.nodes += 1;
    if (budget.nodes > 10_000 || depth > 32) {
      throw new Error("Schema work bound");
    }
    if (typeof value === "boolean" && !old) {
      return value;
    }
    if (!record(value)) {
      throw new Error("Invalid schema");
    }
    if ("$ref" in value) {
      if (
        typeof value.$ref !== "string" ||
        Object.keys(value).length !== 1 ||
        refs.has(value.$ref)
      ) {
        throw new Error("Ambiguous reference");
      }
      const target = localReference(root, value.$ref, [
        "components/schemas",
        "$defs",
        "definitions",
      ]);
      return walk(target, depth + 1, new Set([...refs, value.$ref]));
    }
    const output: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      if (old && key === "nullable") {
        if (
          typeof item !== "boolean" ||
          (item && typeof value.type !== "string")
        ) {
          throw new Error("Ambiguous nullable");
        }
      } else if (
        old &&
        ["exclusiveMinimum", "exclusiveMaximum"].includes(key)
      ) {
        if (typeof item !== "boolean") {
          throw new Error("Invalid exclusive bound");
        }
        if (item) {
          const bound =
            key === "exclusiveMinimum" ? value.minimum : value.maximum;
          if (typeof bound !== "number") {
            throw new Error("Missing exclusive bound");
          }
          output[key] = bound;
        }
      } else if (
        old &&
        ((key === "minimum" && value.exclusiveMinimum === true) ||
          (key === "maximum" && value.exclusiveMaximum === true))
      ) {
      } else if (["properties", "$defs", "definitions"].includes(key)) {
        if (!record(item)) {
          throw new Error("Invalid schema map");
        }
        output[key] = Object.fromEntries(
          Object.entries(item).map(([name, child]) => {
            return [name, walk(child, depth + 1, refs)];
          }),
        );
      } else if (["items", "additionalProperties", "not"].includes(key)) {
        // OAS 3.0 permits boolean additionalProperties even though its schemas are objects.
        output[key] =
          typeof item === "boolean" && key === "additionalProperties"
            ? item
            : walk(item, depth + 1, refs);
      } else if (["allOf", "anyOf", "oneOf"].includes(key)) {
        if (!Array.isArray(item) || item.length > 16) {
          throw new Error("Combinator bound");
        }
        output[key] = item.map((child) => {
          return walk(child, depth + 1, refs);
        });
      } else {
        Object.defineProperty(output, key, {
          value: item,
          enumerable: true,
          writable: true,
          configurable: true,
        });
      }
    }
    if (old && value.nullable === true) {
      output.type = [value.type, "null"];
    }
    return output;
  }
  const normalized = walk(schema, 0, new Set());
  budget.bytes += Buffer.byteLength(JSON.stringify(normalized));
  if (budget.bytes > 256 * 1024) {
    throw new Error("Expanded schema bound");
  }
  return normalized;
}
