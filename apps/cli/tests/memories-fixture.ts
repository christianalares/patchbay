import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import { z } from "zod";

export async function memoriesFixture(source: string, database: string) {
  const socket = createServer();
  socket.listen(0, "127.0.0.1");
  await once(socket, "listening");
  const address = socket.address();
  if (!address || typeof address === "string") {
    throw new Error("Fixture address unavailable");
  }
  socket.close();
  await once(socket, "close");
  const child = spawn(
    process.execPath,
    [
      fileURLToPath(new URL("./fixtures/memories-server.mjs", import.meta.url)),
      source,
      database,
      String(address.port),
    ],
    { cwd: source, stdio: ["ignore", "ignore", "pipe", "ipc"] },
  );
  let stderr = "";
  child.stderr?.on("data", (bytes) => {
    stderr += bytes;
  });
  const closed = once(child, "close");
  try {
    const ready = once(child, "message");
    const timeout = setTimeout(() => child.kill("SIGTERM"), 20_000);
    try {
      const message = await Promise.race([
        ready,
        closed.then(() => {
          throw new Error(`Memories fixture exited: ${stderr}`);
        }),
      ]);
      z.object({ ready: z.literal(true) }).parse(message[0]);
    } finally {
      clearTimeout(timeout);
    }
  } catch (error) {
    child.kill("SIGTERM");
    await closed;
    throw error;
  }
  return {
    endpoint: `http://127.0.0.1:${address.port}/mcp`,
    readToken: "r".repeat(64),
    writeToken: "w".repeat(64),
    async close() {
      child.kill("SIGTERM");
      const [code] = await closed;
      if (code !== 0) {
        throw new Error(`Memories fixture cleanup failed: ${stderr}`);
      }
    },
  };
}
