import crypto from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { join } from "node:path";

const createHash = crypto.createHash;
const clock = join(process.cwd(), "shortcut-catalog-clock");
const issuedAt = Number(
  readFileSync(join(process.cwd(), "shortcut-catalog-issued-at"), "utf8"),
);
let expired = false;
Date.now = () => {
  if (!existsSync(clock)) {
    return issuedAt;
  }
  const expiry = Number(readFileSync(clock, "utf8"));
  return expired ? expiry : expiry - 1;
};

// Move the server clock past the bearer lifetime while the CLI-served catalog
// hashes the first local bundle, after normal transport authentication.
crypto.createHash = (...args) => {
  const hash = createHash(...args);
  const update = hash.update.bind(hash);
  hash.update = (content, encoding) => {
    if (
      typeof content === "string" &&
      content.startsWith("---\nname: pbc-personal-catalog-expiry-probe\n")
    ) {
      expired = true;
    }
    return update(content, encoding);
  };
  return hash;
};
syncBuiltinESMExports();
