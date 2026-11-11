import { z } from "zod";
import { expect, test } from "./installation.js";
import { memoriesConsumer, memoryPayload } from "./memories.js";
import { memoriesFixture } from "./memories-fixture.js";

const names = [
  "memories_search",
  "memories_get",
  "memories_list",
  "memories_cues_list",
  "memories_create",
  "memories_update",
  "memories_delete",
  "memories_attachment_upload",
  "memories_attachment_delete",
  "memories_cue_create",
  "memories_cue_update",
];
const recordSchema = z.object({ id: z.string(), revision: z.number() });

for (const scenario of ["knowledge", "media"] as const) {
  test(`actual Memories ${scenario === "knowledge" ? "CRUD, sensitive recall, capability denial and live policy" : "signed attachments and encrypted cues"} work through Patchbay in an isolated database`, async ({
    installation,
    page,
  }) => {
    const source = process.env.PATCHBAY_MEMORIES_SOURCE;
    const database = process.env.PATCHBAY_MEMORIES_TEST_PG;
    test.skip(
      !source || !database,
      "Requires a built Memories checkout and a disposable loopback PostgreSQL/pgvector fixture; never use production PG.",
    );
    test.setTimeout(120_000);
    if (!source || !database) {
      return;
    }
    const upstream = await memoriesFixture(source, database);
    const consumer = await memoriesConsumer(
      installation,
      page,
      upstream.endpoint,
      upstream.writeToken,
      names,
      true,
    ).catch(async (error) => {
      await upstream.close();
      throw error;
    });
    try {
      expect(
        consumer.connection.tools
          .filter((tool) => tool.available)
          .map((tool) => tool.name)
          .sort(),
      ).toEqual([...names].sort());
      const call = async <S extends z.ZodType>(
        name: string,
        args: unknown,
        schema: S,
      ) => {
        const result = await consumer.call(name, args);
        const payload = await memoryPayload(result);
        return schema.parse(payload);
      };
      const input = {
        requestId: "fixture-memory-create",
        type: "fact",
        tier: "normal",
        title: "Opalescentnarwhal fixture",
        summary: "Isolated test knowledge",
        body: "Opalescentnarwhal has a violet bicycle.",
        tags: [],
      };
      let memory = await call("memories_create", input, recordSchema);
      if (scenario === "knowledge") {
        const repeated = await call("memories_create", input, recordSchema);
        expect(repeated.id).toBe(memory.id);
        memory = await call(
          "memories_update",
          {
            id: memory.id,
            expectedRevision: memory.revision,
            requestId: "fixture-memory-sensitive",
            tier: "sensitive",
          },
          recordSchema,
        );
        const recalled = await call(
          "memories_search",
          {
            query: "Opalescentnarwhal",
            limit: 10,
          },
          z.object({ hits: z.array(recordSchema) }),
        );
        expect(recalled.hits.some((hit) => hit.id === memory.id)).toBe(true);
        const unrelated = await call(
          "memories_search",
          {
            query: "unrelatedquartz",
            limit: 10,
          },
          z.object({ hits: z.array(recordSchema) }),
        );
        expect(unrelated.hits.some((hit) => hit.id === memory.id)).toBe(false);
        const fresh = await call(
          "memories_get",
          { id: memory.id },
          z.object({
            tier: z.literal("sensitive"),
            body: z.string(),
            location: z.null(),
          }),
        );
        expect(fresh.body).toBe(input.body);
      }

      if (scenario === "media") {
        const upload = await call(
          "memories_attachment_upload",
          {
            memoryId: memory.id,
            expectedRevision: memory.revision,
            requestId: "fixture-memory-upload",
            kind: "file",
            filename: "fixture.pdf",
            contentType: "application/pdf",
          },
          z.object({ uploadUrl: z.string(), attachmentId: z.string() }),
        );
        const uploaded = await fetch(upload.uploadUrl, {
          method: "POST",
          body: "%PDF-1.4 isolated fixture",
        });
        expect(uploaded.status).toBe(200);
        memory = await call("memories_get", { id: memory.id }, recordSchema);
        const attached = await call(
          "memories_get",
          { id: memory.id },
          z.object({ files: z.array(z.object({ url: z.string() })) }),
        );
        const media = attached.files[0];
        if (!media) {
          throw new Error("Fixture attachment missing");
        }
        const mediaResponse = await fetch(media.url);
        const mediaBytes = await mediaResponse.text();
        expect(mediaBytes).toBe("%PDF-1.4 isolated fixture");
        const cues = await call(
          "memories_cue_create",
          {
            memoryId: memory.id,
            expectedRevision: memory.revision,
            requestId: "fixture-memory-cue",
            kind: "time",
            condition: { type: "time", at: Date.now() + 100_000 },
          },
          z.object({
            dispatchEnabled: z.literal(false),
            cues: z.array(z.object({ id: z.string() })),
          }),
        );
        const cue = cues.cues[0];
        if (!cue) {
          throw new Error("Fixture cue missing");
        }
        memory = await call("memories_get", { id: memory.id }, recordSchema);
        const updated = await call(
          "memories_cue_update",
          {
            id: cue.id,
            memoryId: memory.id,
            expectedRevision: memory.revision,
            requestId: "fixture-memory-cue-update",
            status: "paused",
          },
          z.object({ cues: z.array(z.object({ status: z.string() })) }),
        );
        expect(updated.cues[0]?.status).toBe("paused");
        const listed = await call(
          "memories_cues_list",
          { memoryId: memory.id },
          z.object({ cues: z.array(z.object({ id: z.string() })) }),
        );
        expect(listed.cues[0]?.id).toBe(cue.id);
        memory = await call("memories_get", { id: memory.id }, recordSchema);
        await call(
          "memories_attachment_delete",
          {
            memoryId: memory.id,
            attachmentId: upload.attachmentId,
            kind: "file",
            expectedRevision: memory.revision,
            requestId: "fixture-memory-attachment-delete",
          },
          z.unknown(),
        );
        const removedMedia = await fetch(media.url);
        expect(removedMedia.status).toBe(404);
      }

      if (scenario === "knowledge") {
        const base = upstream.endpoint.slice(0, -4);
        const invalidCredential = await fetch(
          `${base}/api/get?id=${memory.id}`,
          {
            headers: { Authorization: "Bearer invalid-fixture-token" },
          },
        );
        expect(invalidCredential.status).toBe(401);
        const denied = await fetch(`${base}/api/delete`, {
          method: "POST",
          headers: { Authorization: `Bearer ${upstream.readToken}` },
          body: JSON.stringify({
            id: memory.id,
            expectedRevision: memory.revision,
            requestId: "fixture-read-denied",
          }),
        });
        expect(denied.status).toBe(403);
        const readRpc = async (method: string, params: unknown) => {
          const response = await fetch(upstream.endpoint, {
            method: "POST",
            headers: {
              Authorization: `Bearer ${upstream.readToken}`,
              "Content-Type": "application/json",
              Accept: "application/json, text/event-stream",
            },
            body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
          });
          const value: unknown = await response.json();
          return value;
        };
        const readInventory = await readRpc("tools/list", {});
        const reads = z
          .object({
            result: z.object({
              tools: z.array(z.object({ name: z.string() })),
            }),
          })
          .parse(readInventory);
        expect(reads.result.tools.map((tool) => tool.name).sort()).toEqual(
          names.slice(0, 4).sort(),
        );
        const forgedReply = await readRpc("tools/call", {
          name: "memories_delete",
          arguments: {
            id: memory.id,
            expectedRevision: memory.revision,
            requestId: "fixture-forged-read-delete",
          },
        });
        const forged = z
          .object({
            error: z.unknown().optional(),
            result: z.object({ isError: z.boolean().optional() }).optional(),
          })
          .parse(forgedReply);
        expect(Boolean(forged.error || forged.result?.isError)).toBe(true);
        memory = await call("memories_get", { id: memory.id }, recordSchema);
      }
      memory = await call("memories_get", { id: memory.id }, recordSchema);
      const deleted = await call(
        "memories_delete",
        {
          id: memory.id,
          expectedRevision: memory.revision,
          requestId: "fixture-memory-delete",
        },
        z.object({ deleted: z.literal(true) }),
      );
      expect(deleted.deleted).toBe(true);
      if (scenario === "knowledge") {
        const absent = await consumer.call("memories_get", { id: memory.id });
        expect(absent.result?.isError).toBe(true);
        await consumer.select("memories_create", false);
        const blocked = await consumer.call("memories_create", {
          ...input,
          requestId: "fixture-policy-denied",
        });
        expect(blocked.error?.data?.code).toBe("TOOL_UNAVAILABLE");
        const empty = await call(
          "memories_list",
          { limit: 10 },
          z.object({ memories: z.array(z.unknown()) }),
        );
        expect(empty.memories).toHaveLength(0);
      }
    } finally {
      await consumer.client.close();
      await upstream.close();
    }
  });
}
