import dns from "node:dns/promises";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { setTimeout } from "node:timers/promises";

const lookup = dns.lookup;
const gate = process.env.PATCHBAY_TEST_BOT_DNS_GATE;
const counter = `${gate}.count`;

dns.lookup = async (hostname, options) => {
  if (hostname === "mcp.notion.com" && existsSync(gate)) {
    const heldLookup = Number(readFileSync(gate, "utf8"));
    const count = Number(readFileSync(counter, "utf8")) + 1;
    writeFileSync(counter, String(count));
    // An expiring OAuth grant resolves the token endpoint first. An MCP call
    // with a fresh credential resolves discovery/list, invocation discovery, then the call.
    while (count === heldLookup && existsSync(gate)) {
      await setTimeout(10);
    }
  }
  return lookup(hostname, options);
};

syncBuiltinESMExports();
