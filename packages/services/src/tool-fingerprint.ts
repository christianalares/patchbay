import { createHash } from "node:crypto";

function canonical(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonical).join(",")}]`;
  }

  if (typeof value === "object" && value !== null) {
    return `{${Object.keys(value)
      .sort()
      .map((key) => {
        return `${JSON.stringify(key)}:${canonical(Reflect.get(value, key))}`;
      })
      .join(",")}}`;
  }

  return JSON.stringify(value);
}

export function toolDefinitionFingerprint(
  adapter: string,
  tool: unknown,
  targetRevision: unknown,
) {
  const manifest = { version: 1, adapter, tool, targetRevision };
  return `sha256:${createHash("sha256").update(canonical(manifest)).digest("hex")}`;
}
