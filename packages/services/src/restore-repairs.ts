import { OperationError } from "@patchbay/utils";
import { eq } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { z } from "zod";
import type { BackupFence } from "./backup-fence.js";
import type { createOwnerService, OwnerAuthority } from "./owner.js";
import { type RestoreReport, restoreReportSchema } from "./restore-report.js";
import { accessGroup, connection, restoreState } from "./schema.js";

export function restoreReport(db: BetterSQLite3Database) {
  const saved = db.select().from(restoreState).get();
  return saved ? restoreReportSchema.parse(saved.value) : null;
}
export function restoreReviewRequired() {
  return new OperationError(
    "RESTORE_REVIEW_REQUIRED",
    "Review the archived exact policy or Connection binding in Owner Settings recovery before enrollment, discovery, credential use or dispatch. OAuth requires fresh consent; static credentials require a bounded test.",
  );
}
export function restoreGroupReady(db: BetterSQLite3Database, id: string) {
  return (
    restoreReport(db)?.groups.find((group) => group.id === id)?.state !==
    "review-required"
  );
}
export function restoreConnectionGate(
  db: BetterSQLite3Database,
  id: string,
  purpose: "use" | "test" | "consent" = "use",
) {
  const repair = restoreReport(db)?.connections.find(
    (saved) => saved.id === id,
  );
  if (
    repair &&
    repair.state !== "repaired" &&
    !(purpose === "test" && repair.state === "test-required") &&
    !(purpose === "consent" && repair.state === "consent-required")
  ) {
    throw restoreReviewRequired();
  }
}
export function updateRestoreReport(
  db: BetterSQLite3Database,
  change: (report: RestoreReport) => void,
) {
  const report = restoreReport(db);
  if (report) {
    change(report);
    db.update(restoreState)
      .set({ value: report })
      .where(eq(restoreState.singleton, 1))
      .run();
  }
}
export function restoredConnectionVerified(
  db: BetterSQLite3Database,
  id: string,
  kind: "test" | "consent",
) {
  updateRestoreReport(db, (report) => {
    const repair = report.connections.find((saved) => saved.id === id);
    if (
      repair &&
      ((kind === "test" && repair.state === "test-required") ||
        (kind === "consent" && repair.state === "consent-required"))
    ) {
      repair.state = kind === "consent" ? "test-required" : "repaired";
    }
  });
}
const proofSchema = z.strictObject({
  id: z.uuid(),
  revision: z.int().positive(),
  currentPassword: z.string().min(1).max(128),
  confirm: z.literal(true),
});
const connectionReviewSchema = proofSchema.extend({
  endpoint: z.string().max(2048),
  network: z.enum(["public", "internal"]),
  account: z.string().max(2000),
  resource: z.string().max(2048),
});

export function createRestoreRepairService(
  db: BetterSQLite3Database,
  owner: ReturnType<typeof createOwnerService>,
  work: BackupFence,
  coordinator: ReturnType<
    typeof import("./consumer-coordinator.js").createConsumerCoordinator
  >,
) {
  return {
    status(authority: OwnerAuthority) {
      authority.assert();
      return restoreReport(db);
    },
    async group(authority: OwnerAuthority, input: unknown, peer: string) {
      return work.run(async () => {
        const parsed = proofSchema.parse(input);
        const proof = await owner.verifyCurrentPassword(
          parsed.currentPassword,
          peer,
          authority,
        );
        return coordinator.run(() => {
          proof.assert();
          const group = db
            .select()
            .from(accessGroup)
            .where(eq(accessGroup.id, parsed.id))
            .get();
          if (!group || group.revision !== parsed.revision) {
            throw restoreReviewRequired();
          }
          updateRestoreReport(db, (report) => {
            const repair = report.groups.find((saved) => saved.id === group.id);
            if (repair) {
              repair.state = "reviewed";
              repair.revision = group.revision;
            }
          });
          return { reviewed: true, id: group.id };
        });
      });
    },
    async connection(authority: OwnerAuthority, input: unknown, peer: string) {
      return work.run(async () => {
        const parsed = connectionReviewSchema.parse(input);
        const proof = await owner.verifyCurrentPassword(
          parsed.currentPassword,
          peer,
          authority,
        );
        return coordinator.run(() => {
          proof.assert();
          const saved = db
            .select()
            .from(connection)
            .where(eq(connection.id, parsed.id))
            .get();
          const report = restoreReport(db);
          const repair = report?.connections.find(
            (entry) => entry.id === parsed.id,
          );
          if (
            !saved ||
            !repair ||
            saved.revision !== parsed.revision ||
            saved.endpoint !== parsed.endpoint ||
            saved.network !== parsed.network ||
            repair.account !== parsed.account ||
            repair.resource !== parsed.resource
          ) {
            throw restoreReviewRequired();
          }
          updateRestoreReport(db, (report) => {
            const current = report.connections.find(
              (entry) => entry.id === saved.id,
            );
            if (current) {
              current.state =
                current.category === "oauth-fresh-consent"
                  ? "consent-required"
                  : "test-required";
            }
          });
          return {
            reviewed: true,
            id: saved.id,
            required:
              repair.category === "oauth-fresh-consent"
                ? "fresh-consent"
                : "test",
          };
        });
      });
    },
  };
}
