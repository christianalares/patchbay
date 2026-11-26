import { readFile, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { controlledClient } from "./consumer-client.js";
import { expect, test } from "./installation.js";
import { updateHarness, updateRpc } from "./provider-updates.js";
import { upstreamFixture } from "./upstream.js";

for (const winner of ["apply", "call"] as const) {
  test(`${winner} wins the provider update versus final native invocation handoff`, async ({
    installation,
    page,
  }) => {
    test.setTimeout(60_000);
    const h = await updateHarness(installation);
    const next = await upstreamFixture();
    const client = await controlledClient(installation.url);
    let server = h.server;
    const hold = join(installation.directory, "dns-hold");
    const counter = join(installation.directory, "dns-counter");
    try {
      const hostnameTarget = h.upstream.endpoint.replace(
        "127.0.0.1",
        "patchbay-fixture.test",
      );
      const provider = await h.importRevision({
        ...h.definitionValue,
        setups: h.definitionValue.setups.map((s) => {
          return {
            ...s,
            target: { ...s.target, url: hostnameTarget },
          };
        }),
      });
      await server.stop();
      const preload = join(installation.directory, "controlled-dns.mjs");
      await writeFile(counter, "0");
      await writeFile(
        preload,
        `import dns from "node:dns/promises";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { setTimeout } from "node:timers/promises";
const original = dns.lookup;
dns.lookup = async (hostname, options) => {
  if (hostname !== "patchbay-fixture.test") { return original(hostname, options); }
  const count = Number(readFileSync(${JSON.stringify(counter)}, "utf8")) + 1;
  writeFileSync(${JSON.stringify(counter)}, String(count));
  while (count === 4 && existsSync(${JSON.stringify(hold)})) { await setTimeout(10); }
  return [{ address: "127.0.0.1", family: 4 }];
};
syncBuiltinESMExports();`,
      );
      server = installation.launch(
        [
          "serve",
          "--data-dir",
          installation.dataDir,
          "--port",
          String(installation.port),
          "--origin",
          installation.url,
          "--dev-consumer-oauth",
          "--dev-catalog",
        ],
        false,
        undefined,
        { NODE_OPTIONS: `--import ${preload}` },
      );
      await server.ready();
      const selected = await h.stage(h.work, provider);
      const appliedUpdate = await h.request(
        "catalog/update/apply",
        selected.apply,
      );
      expect(appliedUpdate.status).toBe(200);
      const connectionProbe = await h.request(
        `connections/${h.work.id}/probe`,
        {},
      );
      expect(connectionProbe.status).toBe(200);
      const group = await h.group("Dispatch consumers");
      await h.grant(group, h.work.id);
      const tokens = await client.enroll(page, group.resource, group.password);
      const searched = await updateRpc(
        group.resource,
        tokens.access_token,
        "patchbay.search",
        { connectionId: h.work.id },
      );
      const item = searched.result.structuredContent.items[0];
      await h.importRevision({
        ...h.definitionValue,
        setups: h.definitionValue.setups.map((s) => {
          return {
            ...s,
            target: { ...s.target, url: next.endpoint },
          };
        }),
      });
      const staged = await h.stage();
      await writeFile(counter, "0");
      if (winner === "apply") {
        await writeFile(hold, "Hold final DNS");
      } else {
        h.upstream.controls.callMode = "hold";
      }
      const calling = updateRpc(
        group.resource,
        tokens.access_token,
        "patchbay.call",
        {
          connectionId: h.work.id,
          toolId: item.toolId,
          definitionFingerprint: item.definitionFingerprint,
          arguments: { query: "race" },
        },
      );
      if (winner === "apply") {
        await expect
          .poll(async () => {
            const counterText = await readFile(counter, "utf8");
            return Number(counterText);
          })
          .toBe(4);
        expect(h.upstream.sideEffects()).toBe(0);
      } else {
        await expect.poll(() => h.upstream.sideEffects()).toBe(1);
      }
      const applied = await h.request("catalog/update/apply", staged.apply);
      expect(applied.status, JSON.stringify(applied.body)).toBe(200);
      if (winner === "apply") {
        await unlink(hold);
      } else {
        h.upstream.release();
      }
      const result = await calling;
      if (winner === "apply") {
        expect(result.error?.data.code).toBe("TOOL_UNAVAILABLE");
        expect(h.upstream.sideEffects()).toBe(0);
        expect(next.sideEffects()).toBe(0);
      } else {
        expect(result.result).toBeDefined();
        expect(h.upstream.sideEffects()).toBe(1);
      }
      const latest = await updateRpc(
        group.resource,
        tokens.access_token,
        "patchbay.search",
        { connectionId: h.work.id },
      );
      const tool = latest.result.structuredContent.items[0];
      expect(tool.toolId).toBe(item.toolId);
      const useful = await updateRpc(
        group.resource,
        tokens.access_token,
        "patchbay.call",
        {
          connectionId: h.work.id,
          toolId: tool.toolId,
          definitionFingerprint: tool.definitionFingerprint,
          arguments: { query: "fresh setup" },
        },
      );
      expect(useful.result.content).toEqual([
        { type: "text", text: "Selected account result" },
      ]);
      expect(next.sideEffects()).toBe(1);
    } finally {
      await unlink(hold).catch(() => undefined);
      h.upstream.release();
      await client.close();
      await server.stop();
      await h.close();
      await next.close();
    }
  });
}
