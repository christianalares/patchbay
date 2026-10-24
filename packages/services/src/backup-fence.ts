import { AsyncLocalStorage } from "node:async_hooks";
import { setTimeout as delay } from "node:timers/promises";
import { backupFailure } from "./backup.js";
import {
  serverStoppingFailure,
  toolCapacityFailure,
} from "./tool-execution.js";

/** Installation-owned admission and durable snapshot boundary, independent of
 * the policy coordinator's queue. A lease follows actual work through finally. */
export function createBackupFence() {
  const context = new AsyncLocalStorage<{ active: boolean }>();
  const deferred: (() => void)[] = [];
  let cancelCapture = async () => {};
  const listeners = new Set<() => void>();
  let phase: "open" | "draining" | "capturing" = "open";
  let stopping = false;
  let writers = 0;
  let completions = 0;
  function assertAdmission() {
    if (stopping) {
      throw serverStoppingFailure();
    }
    if (phase !== "open") {
      throw backupFailure("BACKUP_BUSY");
    }
  }
  function assertWritable() {
    if (
      phase === "capturing" ||
      (stopping && !context.getStore()?.active) ||
      (phase === "draining" && !context.getStore()?.active)
    ) {
      throw backupFailure("BACKUP_BUSY");
    }
  }
  async function run<T>(
    operation: (handoff: () => void) => T | Promise<T>,
  ): Promise<T> {
    assertWritable();
    const lease = { active: true };
    writers++;
    const release = () => {
      if (lease.active) {
        lease.active = false;
        writers--;
      }
    };
    try {
      return await context.run(lease, () => operation(release));
    } finally {
      release();
    }
  }
  return {
    assertAdmission,
    assertWritable,
    run,
    onCancelCapture(cancel: () => Promise<void>) {
      cancelCapture = cancel;
    },
    async beforeCredentialCompletion() {
      if (
        phase === "capturing" ||
        (phase === "draining" && !context.getStore()?.active)
      ) {
        await cancelCapture();
      }
    },
    async completeActivity(commit: () => void) {
      if (phase === "open") {
        commit();
        return;
      }
      if (deferred.length >= 16) {
        throw backupFailure("BACKUP_BUSY");
      }
      await new Promise<void>((resolve, reject) => {
        deferred.push(() => {
          try {
            commit();
            resolve();
          } catch (error) {
            reject(error);
          }
        });
      });
    },
    isPaused() {
      return stopping || phase !== "open";
    },
    onResume(listener: () => void) {
      listeners.add(listener);
    },
    reserveCompletion() {
      assertAdmission();
      if (completions >= 16) {
        throw toolCapacityFailure();
      }
      completions++;
      let held = true;
      return () => {
        if (held) {
          held = false;
          completions--;
        }
      };
    },
    async pause(signal: AbortSignal) {
      assertAdmission();
      phase = "draining";
      const resume = async () => {
        phase = "open";
        for (const commit of deferred.splice(0)) {
          commit();
        }
        for (const listener of listeners) {
          listener();
        }
      };
      try {
        const deadline = performance.now() + 10_000;
        while (writers > 0) {
          signal.throwIfAborted();
          if (performance.now() >= deadline) {
            throw backupFailure("BACKUP_DRAIN_TIMEOUT");
          }
          await delay(5, undefined, { signal });
        }
        signal.throwIfAborted();
        phase = "capturing";
        return resume;
      } catch (error) {
        await resume();
        throw error;
      }
    },
    stop() {
      stopping = true;
    },
  };
}
export type BackupFence = ReturnType<typeof createBackupFence>;
