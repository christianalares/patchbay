export function hasControlCharacters(value: string) {
  return [...value].some((char) => {
    return char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127;
  });
}
export function assertOpenapiPathValue(value: string) {
  let decoded = value;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    if (
      [".", ".."].includes(decoded) ||
      /[/\\]/.test(decoded) ||
      hasControlCharacters(decoded)
    ) {
      throw new Error("Unsafe path value");
    }
    if (!decoded.includes("%")) {
      return;
    }
    decoded = decodeURIComponent(decoded);
  }
  throw new Error("Unsupported nested path encoding");
}
