import { randomUUID } from "node:crypto";
import {
  assignableInvitationRoles,
  workspaceInvitationAcceptSchema,
  workspaceInvitationCreateSchema,
  workspaceInvitationGrantsSchema,
  workspaceInvitationIdSchema,
} from "@patchbay/contracts";
import { OperationError } from "@patchbay/utils";
import { and, eq, gt, lte } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import type { createCollaborativeAuthDatabase } from "./collaborative-auth-database.js";
import {
  collaborativeAccount,
  collaborativeInvitation,
  collaborativeMember,
  collaborativeOrganization,
  workspace,
  workspaceInvitationConsent,
} from "./collaborative-schema.js";
import { findPersonalWorkspace } from "./collaborative-workspaces.js";
import { resolveConnectionGrantSelections } from "./connection-grant-policy.js";
import { restrictedRestoredWorkspaces } from "./restore-repairs.js";
import { connection, memberConnectionGrant } from "./schema.js";

const invitationLifetime = 7 * 24 * 60 * 60 * 1000;
const consentLifetime = 10 * 60 * 1000;

type InvitationMatch = Omit<
  typeof workspaceInvitationConsent.$inferSelect,
  "id" | "sessionId"
>;

type SignedInUser = {
  session: { id: string };
  user: { id: string; name: string };
};
type ReadSession = () => Promise<SignedInUser | null>;

export function createWorkspaceInvitations(
  db: BetterSQLite3Database,
  persistence: ReturnType<typeof createCollaborativeAuthDatabase>,
) {
  function currentGrants(
    workspaceId: string,
    grants: typeof workspaceInvitationGrantsSchema._output,
  ) {
    const policies = [];
    for (const grant of grants) {
      const target = db
        .select({ id: connection.id })
        .from(connection)
        .where(
          and(
            eq(connection.id, grant.connectionId),
            eq(connection.workspaceId, workspaceId),
          ),
        )
        .get();
      if (!target) {
        return null;
      }

      const selections = resolveConnectionGrantSelections(db, grant);
      if (!selections) {
        return null;
      }
      policies.push({
        connectionId: grant.connectionId,
        mode: grant.mode,
        selections,
      });
    }
    return policies;
  }

  function eligibleInvitation(id: string) {
    const pending = db
      .select({
        invitation: collaborativeInvitation,
        workspaceId: workspace.id,
        workspaceName: collaborativeOrganization.name,
        inviterRole: collaborativeMember.role,
      })
      .from(collaborativeInvitation)
      .innerJoin(
        workspace,
        eq(workspace.organizationId, collaborativeInvitation.organizationId),
      )
      .innerJoin(
        collaborativeOrganization,
        eq(
          collaborativeOrganization.id,
          collaborativeInvitation.organizationId,
        ),
      )
      .innerJoin(
        collaborativeMember,
        and(
          eq(
            collaborativeMember.organizationId,
            collaborativeInvitation.organizationId,
          ),
          eq(collaborativeMember.userId, collaborativeInvitation.inviterId),
        ),
      )
      .where(
        and(
          eq(collaborativeInvitation.id, id),
          eq(collaborativeInvitation.status, "pending"),
          gt(collaborativeInvitation.expiresAt, new Date()),
        ),
      )
      .get();
    if (!pending || restrictedRestoredWorkspaces(db).has(pending.workspaceId)) {
      return null;
    }
    const role = assignableInvitationRoles(pending.inviterRole).find(
      (role) => role === pending.invitation.role,
    );
    if (!role) {
      return null;
    }
    const grants = workspaceInvitationGrantsSchema.safeParse(
      pending.invitation.initialGrants,
    );
    const policies = grants.success
      ? currentGrants(pending.workspaceId, grants.data)
      : null;
    return policies ? { ...pending, role, policies } : null;
  }

  function matchesPending(
    match: InvitationMatch,
    pending: NonNullable<ReturnType<typeof eligibleInvitation>>,
  ) {
    return (
      pending.invitation.id === match.invitationId &&
      pending.workspaceId === match.workspaceId &&
      pending.invitation.email === match.email &&
      pending.role === match.role &&
      match.expiresAt.getTime() > Date.now()
    );
  }

  function isCurrentMatch(match: InvitationMatch) {
    const pending = eligibleInvitation(match.invitationId);
    return pending !== null && matchesPending(match, pending);
  }

  function readConsent(invitationId: string, proof: SignedInUser) {
    return db
      .select({ consent: workspaceInvitationConsent })
      .from(workspaceInvitationConsent)
      .innerJoin(
        collaborativeAccount,
        and(
          eq(collaborativeAccount.providerId, "github"),
          eq(
            collaborativeAccount.accountId,
            workspaceInvitationConsent.githubAccountId,
          ),
          eq(collaborativeAccount.userId, proof.user.id),
        ),
      )
      .where(
        and(
          eq(workspaceInvitationConsent.sessionId, proof.session.id),
          eq(workspaceInvitationConsent.invitationId, invitationId),
        ),
      )
      .get()?.consent;
  }

  return {
    async issue(input: unknown, readSession: ReadSession) {
      const parsed = workspaceInvitationCreateSchema.safeParse(input);
      if (!parsed.success) {
        throw new OperationError(
          "INPUT_INVALID",
          "Check the recipient email, Workspace role, and initial grants.",
        );
      }
      const { workspaceId, personalId, email, role, grants } = parsed.data;
      return persistence.transaction(async () => {
        const proof = await readSession();
        if (!proof) {
          throw new OperationError(
            "UNAUTHORIZED",
            "Sign in with GitHub to continue.",
          );
        }
        if (findPersonalWorkspace(db, proof.user.id)?.id !== personalId) {
          throw new OperationError(
            "WORKSPACE_SESSION_CHANGED",
            "Your GitHub session changed. Reopen the invitation form.",
          );
        }
        const actor = db
          .select({
            organizationId: collaborativeMember.organizationId,
            role: collaborativeMember.role,
          })
          .from(workspace)
          .innerJoin(
            collaborativeMember,
            and(
              eq(collaborativeMember.organizationId, workspace.organizationId),
              eq(collaborativeMember.userId, proof.user.id),
            ),
          )
          .where(eq(workspace.id, workspaceId))
          .get();
        if (!actor || restrictedRestoredWorkspaces(db).has(workspaceId)) {
          throw new OperationError(
            "WORKSPACE_UNAVAILABLE",
            "Shared Workspace not found.",
          );
        }
        if (!assignableInvitationRoles(actor.role).includes(role)) {
          throw new OperationError(
            "FORBIDDEN",
            "You cannot invite someone to this Workspace role.",
          );
        }
        if (!currentGrants(workspaceId, grants)) {
          throw new OperationError(
            "TOOL_POLICY_CHANGED",
            "A Connection or tool selection changed. Review the initial grants before trying again.",
          );
        }

        const id = randomUUID();
        const createdAt = new Date();
        db.insert(collaborativeInvitation)
          .values({
            id,
            organizationId: actor.organizationId,
            email,
            role,
            status: "pending",
            createdAt,
            expiresAt: new Date(createdAt.getTime() + invitationLifetime),
            inviterId: proof.user.id,
            initialGrants: grants,
          })
          .run();
        return { invitationId: id };
      });
    },
    async inspect(input: unknown, readSession: ReadSession) {
      const parsed = workspaceInvitationIdSchema.safeParse(input);
      if (!parsed.success) {
        return null;
      }
      const { invitationId } = parsed.data;
      const proof = await readSession();
      return persistence.serialize(() => {
        const pending = eligibleInvitation(invitationId);
        if (!pending) {
          return null;
        }
        const consent = proof && readConsent(invitationId, proof);
        return {
          recipient:
            proof && consent && matchesPending(consent, pending)
              ? {
                  workspaceName: pending.workspaceName,
                  role: pending.role,
                  consentId: consent.id,
                  githubLogin: proof.user.name,
                  email: consent.email,
                }
              : null,
        };
      });
    },
    async begin(input: unknown) {
      const parsed = workspaceInvitationIdSchema.safeParse(input);
      if (!parsed.success) {
        throw invitationUnavailable();
      }
      const { invitationId } = parsed.data;
      const pending = await persistence.serialize(() =>
        eligibleInvitation(invitationId),
      );
      if (!pending) {
        throw invitationUnavailable();
      }
      return invitationId;
    },
    match(id: string, identity: { id: string; verifiedEmails: string[] }) {
      return persistence.serialize(() => {
        const pending = eligibleInvitation(id);
        if (
          !pending ||
          !identity.verifiedEmails.includes(pending.invitation.email)
        ) {
          return null;
        }
        return {
          invitationId: id,
          workspaceId: pending.workspaceId,
          githubAccountId: identity.id,
          email: pending.invitation.email,
          role: pending.role,
          expiresAt: new Date(
            Math.min(
              pending.invitation.expiresAt.getTime(),
              Date.now() + consentLifetime,
            ),
          ),
        };
      });
    },
    // Better Auth calls this during the adapter transaction that creates the User.
    allowsRegistration(match: InvitationMatch) {
      return isCurrentMatch(match);
    },
    recordConsent(sessionId: string, match: InvitationMatch) {
      return persistence.serialize(() => {
        if (!isCurrentMatch(match)) {
          return;
        }
        db.delete(workspaceInvitationConsent)
          .where(lte(workspaceInvitationConsent.expiresAt, new Date()))
          .run();
        db.insert(workspaceInvitationConsent)
          .values({ ...match, id: randomUUID(), sessionId })
          .run();
      });
    },
    async accept(input: unknown, readSession: ReadSession) {
      const parsed = workspaceInvitationAcceptSchema.safeParse(input);
      if (!parsed.success) {
        throw consentRequired();
      }
      const { invitationId, consentId } = parsed.data;
      return persistence.transaction(async () => {
        const proof = await readSession();
        const pending = eligibleInvitation(invitationId);
        if (!pending) {
          throw invitationUnavailable();
        }
        if (!proof) {
          throw consentRequired();
        }
        const consent = readConsent(invitationId, proof);
        if (consent?.id !== consentId || !matchesPending(consent, pending)) {
          throw consentRequired();
        }

        const organizationId = pending.invitation.organizationId;
        const existing = db
          .select({ id: collaborativeMember.id })
          .from(collaborativeMember)
          .where(
            and(
              eq(collaborativeMember.organizationId, organizationId),
              eq(collaborativeMember.userId, proof.user.id),
            ),
          )
          .get();
        if (existing) {
          throw new OperationError(
            "INVITATION_ALREADY_MEMBER",
            "You are already a member of this Shared Workspace.",
          );
        }

        const memberId = randomUUID();
        db.insert(collaborativeMember)
          .values({
            id: memberId,
            organizationId,
            userId: proof.user.id,
            role: pending.role,
            createdAt: new Date(),
          })
          .run();
        for (const policy of pending.policies) {
          db.insert(memberConnectionGrant)
            .values({ ...policy, memberId, revision: randomUUID() })
            .run();
        }
        db.update(collaborativeInvitation)
          .set({ status: "accepted" })
          .where(eq(collaborativeInvitation.id, invitationId))
          .run();
        db.delete(workspaceInvitationConsent)
          .where(eq(workspaceInvitationConsent.sessionId, proof.session.id))
          .run();
        return { workspaceId: pending.workspaceId };
      });
    },
  };
}

function invitationUnavailable() {
  return new OperationError(
    "INVITATION_UNAVAILABLE",
    "This invitation is no longer available. Ask for a new invitation.",
  );
}

function consentRequired() {
  return new OperationError(
    "INVITATION_CONSENT_REQUIRED",
    "Confirm your GitHub account for this invitation again.",
  );
}
