import { existsSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isMainThread, Worker } from "node:worker_threads";

// External process scheduling fault: hold one real large Worker result, without
// inspecting the message's fields or changing the Worker, its data or its limits.
if (isMainThread) {
  const directory = process.env.WORKER_EVENT_GATE_DIRECTORY;
  const arm = join(directory, "armed");
  const release = join(directory, "release");
  const emit = Worker.prototype.emit;
  let used = false;
  let held;

  Worker.prototype.emit = function (event, ...args) {
    if (
      held?.worker === this &&
      ["message", "exit", "error", "messageerror"].includes(event)
    ) {
      held.events.push([event, args]);
      return true;
    }
    if (!used && event === "message" && existsSync(arm)) {
      const bytes = Buffer.byteLength(JSON.stringify(args[0]) ?? "", "utf8");
      if (bytes >= 256 * 1024) {
        used = true;
        unlinkSync(arm);
        const started = performance.now();
        const events = [[event, args]];
        held = { worker: this, events };
        writeFileSync(join(directory, "held.json"), JSON.stringify({ bytes }));
        const flush = (reason) => {
          clearInterval(poll);
          clearTimeout(deadline);
          held = undefined;
          writeFileSync(
            join(directory, "released.json"),
            JSON.stringify({
              reason,
              elapsedMs: performance.now() - started,
              events: events.map(([name]) => name),
            }),
          );
          // Node delivers message before exit. Retain and replay the subsequent
          // real lifecycle events in that same order, including an immediate exit.
          for (const [name, values] of events) {
            emit.call(this, name, ...values);
          }
        };
        const poll = setInterval(() => {
          if (existsSync(release)) {
            flush("released");
          }
        }, 1);
        // Leave margin inside the application's existing one-second job budget.
        const deadline = setTimeout(() => flush("timeout"), 750);
        return true;
      }
    }
    return emit.call(this, event, ...args);
  };
}
