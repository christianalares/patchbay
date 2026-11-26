import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import Database from "better-sqlite3";
import { z } from "zod";
import { connectionSecretStore } from "../../../packages/services/dist/connection-secret.js";
import { expect, test } from "./installation.js";
import { memoriesConsumer, memoriesJson, memoryPayload } from "./memories.js";
import { externalSearchItems } from "./search-inventory.js";

const endpoint = "https://memories-production-6bae.up.railway.app/mcp";
const bindingSchema = z.object({
  adapter: z.literal("remote-mcp"),
  id: z.uuid(),
  endpoint: z.literal(endpoint),
  network: z.literal("public"),
  protocolVersion: z.literal("2025-11-25"),
  credentialType: z.literal("bearer"),
  headerName: z.null(),
  credentialGeneration: z.int().positive(),
  encryptedCredential: z.string().min(1),
  credentialStatus: z.literal("ready"),
  credentialScopes: z.literal("[]"),
});

test("real Memories write credential permits explicitly Selected reads and live denial without modifying stored knowledge", async ({
  installation,
  page,
}) => {
  const directory = process.env.PATCHBAY_REAL_MEMORIES_DATA_DIR;
  const environment = process.env.PATCHBAY_REAL_MEMORIES_ENV;
  test.skip(
    !directory || !environment,
    "Requires operator-authorized retained Memories binding and private role verification; fixtures do not prove real stored-data access.",
  );
  test.setTimeout(120_000);
  if (!directory || !environment) {
    return;
  }
  const database = new Database(join(directory, "patchbay.sqlite"), {
    readonly: true,
    fileMustExist: true,
  });
  const key = await readFile(join(directory, "installation.key"));
  let secret: string;
  try {
    const identity = z
      .object({ installationId: z.uuid() })
      .parse(
        database
          .prepare("select installation_id as installationId from installation")
          .get(),
      );
    const saved = bindingSchema.parse(
      database
        .prepare(
          "select adapter,id,endpoint,network,protocol_version as protocolVersion,credential_type as credentialType,header_name as headerName,credential_generation as credentialGeneration,encrypted_credential as encryptedCredential,credential_status as credentialStatus,credential_scopes as credentialScopes from connection where name=? and endpoint=?",
        )
        .get("memories", endpoint),
    );
    secret = await connectionSecretStore(key, identity.installationId).decrypt(
      saved,
      saved.encryptedCredential,
    );
    const privateConfiguration = await readFile(environment, "utf8");
    const parsedConfiguration = await memoriesJson(privateConfiguration);
    const configuration = z
      .object({
        MEMORIES_WRITE_TOKEN: z.string(),
        MEMORIES_ADMIN_TOKEN: z.string(),
        MEMORIES_READ_TOKEN: z.string(),
      })
      .parse(parsedConfiguration);
    expect(secret === configuration.MEMORIES_WRITE_TOKEN).toBe(true);
    expect(
      secret === configuration.MEMORIES_ADMIN_TOKEN ||
        secret === configuration.MEMORIES_READ_TOKEN,
    ).toBe(false);
  } finally {
    key.fill(0);
    database.close();
  }
  const reads = ["memories_list", "memories_get", "memories_search"];
  const consumer = await memoriesConsumer(
    installation,
    page,
    endpoint,
    secret,
    reads,
  );
  secret = "";
  try {
    expect(consumer.connection.tools.length).toBe(11);
    expect(consumer.connection.tools.every((tool) => tool.available)).toBe(
      true,
    );
    const discovery = await consumer.rpc("patchbay.search", {});
    const visible = z
      .object({
        items: z.array(
          z.object({
            connectionId: z.string(),
            toolId: z.string(),
            toolName: z.string(),
            definitionFingerprint: z.string(),
          }),
        ),
      })
      .parse(discovery.result?.structuredContent);
    expect(
      externalSearchItems(visible.items)
        .map((tool) => tool.toolName)
        .sort(),
    ).toEqual([...reads].sort());
    const list = await consumer.call("memories_list", { limit: 1 });
    const listedPayload = await memoryPayload(list);
    const records = z
      .object({
        memories: z.array(z.object({ id: z.string(), title: z.string() })),
      })
      .parse(listedPayload);
    expect(records.memories.length > 0).toBe(true);
    const record = records.memories[0];
    if (!record) {
      throw new Error("The retained archive returned no memory");
    }
    const got = await consumer.call("memories_get", { id: record.id });
    const fetchedPayload = await memoryPayload(got);
    const fetched = z.object({ id: z.string() }).parse(fetchedPayload);
    expect(fetched.id === record.id).toBe(true);
    const searched = await consumer.call("memories_search", {
      query: record.title.slice(0, 4000),
      limit: 5,
    });
    const searchedPayload = await memoryPayload(searched);
    const matches = z
      .object({ hits: z.array(z.object({ id: z.string() })) })
      .parse(searchedPayload);
    expect(matches.hits.length > 0).toBe(true);
    const denied = await consumer.call("memories_create", {});
    expect(denied.error?.data?.code).toBe("TOOL_UNAVAILABLE");
    await consumer.select("memories_get", false);
    const revoked = await consumer.call("memories_get", { id: record.id });
    expect(revoked.error?.data?.code).toBe("TOOL_UNAVAILABLE");
    await writeFile(
      "/tmp/patchbay-44-real-provider-evidence.json",
      JSON.stringify(
        {
          endpoint,
          protocolVersion: "2025-11-25",
          exactSavedCredentialRole: "write",
          usableTools: 11,
          disposableInstallation: true,
          normallyEnrolledConsumer: true,
          selectedReads: reads,
          realReadCallsPassed: 3,
          mutationDenied: true,
          liveSelectionRemovalDenied: true,
          realKnowledgeMutationsAttempted: 0,
          retainedClientInteroperabilityVerified: false,
        },
        null,
        2,
      ),
      { mode: 0o600 },
    );
  } finally {
    await consumer.client.close();
  }
});
