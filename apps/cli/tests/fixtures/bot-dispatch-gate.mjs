import dns from "node:dns/promises";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { setTimeout } from "node:timers/promises";

const lookup = dns.lookup;
const gate = process.env.PATCHBAY_TEST_BOT_DNS_GATE;
const counter = `${gate}.count`;

dns.lookup = async (hostname, options) => {
  if (hostname === "mcp.notion.com" && existsSync(gate)) {
    const count = Number(readFileSync(counter, "utf8")) + 1;
    writeFileSync(counter, String(count));
    // Remote MCP v2 resolves discovery/list, invocation discovery, then the call.
    while (count === 4 && existsSync(gate)) {
      await setTimeout(10);
    }
  }
  return lookup(hostname, options);
};

syncBuiltinESMExports();
