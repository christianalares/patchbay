import {
  createDecipheriv,
  createHash,
  createPrivateKey,
  hkdfSync,
} from "node:crypto";
import { slackSessionSchema } from "@patchbay/contracts";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { z } from "zod";
import { consumerSecrets } from "./consumer-secrets.js";
import { restoreFailure, restoreJson } from "./restore-format.js";
import {
  validateRestoreConnectionSettings,
  validateRestorePin,
} from "./restore-profiles.js";
import {
  camelRestoreRecord,
  restoredAccountSchema,
  restoredAttemptSchema,
  restoredBootstrapSchema,
  restoredConnectionSchema,
  restoredConsumerRecordSchema,
  restoredEnrollmentSchema,
  restoredManagementSchema,
  restoredSessionSchema,
  restoredUpdatePayloadSchema,
  restoredUpdateSchema,
} from "./restore-records.js";
import {
  account,
  connectionUpdate,
  consumerEnrollment,
  consumerRecord,
  managementCredential,
  ownerBootstrap,
  restoreHistory,
  upstreamOAuthSetup,
} from "./schema.js";
import { validateSlackWorkspace } from "./slack-session.js";
import { grantSchema, preparedSetupSchema } from "./upstream-oauth-profile.js";
import {
  type OAuthSecretBinding,
  upstreamOAuthCredentialAad,
  upstreamOAuthCredentialKey,
} from "./upstream-oauth-secret.js";

function plaintext(
  value: string,
  encryptionKey: Buffer,
  aad: unknown[] | Buffer,
  encoding: "base64" | "base64url",
) {
  const parts = z
    .tuple([z.string(), z.string(), z.string()])
    .parse(restoreJson(Buffer.from(value), 2));
  const bytes = parts.map((part) => {
    const decoded = Buffer.from(part, encoding);
    if (decoded.toString(encoding) !== part) {
      throw restoreFailure();
    }
    return decoded;
  });
  const [nonce, encrypted, tag] = bytes;
  if (
    !nonce ||
    !encrypted ||
    !tag ||
    nonce.length !== 12 ||
    tag.length !== 16
  ) {
    throw restoreFailure();
  }
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey, nonce, {
    authTagLength: 16,
  });
  decipher.setAAD(
    Buffer.isBuffer(aad) ? aad : Buffer.from(JSON.stringify(aad)),
  );
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]);
}
function boundedObject(value: unknown) {
  return z.record(z.string().max(1024), z.unknown()).parse(value);
}
function protocolPayload(model: string, value: unknown) {
  const payload = boundedObject(value);
  if (model === "Keys") {
    const keys = z
      .strictObject({
        keys: z.array(z.record(z.string(), z.unknown())).min(1).max(2),
        cookies: z
          .array(z.string().regex(/^[A-Za-z0-9_-]{43}$/))
          .min(1)
          .max(2),
      })
      .parse(payload);
    for (const jwk of keys.keys) {
      if (
        jwk.kty !== "RSA" ||
        jwk.alg !== "RS256" ||
        jwk.use !== "sig" ||
        typeof jwk.kid !== "string" ||
        jwk.kid.length > 128
      ) {
        throw restoreFailure("BACKUP_INCOMPATIBLE");
      }
      const privateKey = createPrivateKey({ key: jwk, format: "jwk" });
      if (privateKey.asymmetricKeyDetails?.modulusLength !== 2048) {
        throw restoreFailure();
      }
    }
  } else if (model === "Client") {
    z.object({
      client_id: z.string().min(1).max(2048),
      redirect_uris: z.array(z.url().max(2048)).min(1).max(10),
      token_endpoint_auth_method: z.enum([
        "none",
        "client_secret_basic",
        "client_secret_post",
      ]),
      grant_types: z
        .array(z.enum(["authorization_code", "refresh_token"]))
        .max(2),
      response_types: z.array(z.literal("code")).length(1),
      client_secret: z.string().max(4096).optional(),
    }).parse(payload);
  } else if (model === "BrowserBundle") {
    z.strictObject({
      entries: z
        .array(
          z.strictObject({
            groupId: z.uuid(),
            generation: z.int().positive(),
            expiresAt: z.int().nonnegative(),
            id: z.string().max(128),
          }),
        )
        .max(2000),
    }).parse(payload);
  } else if (model === "EnrollmentInteraction") {
    z.strictObject({
      nonce: z.string().max(128),
      groupId: z.uuid(),
      generation: z.int().positive(),
      clientId: z.string().max(2048),
      redirect: z.url().max(2048),
      resource: z.url().max(2048),
      done: z.boolean(),
    }).parse(payload);
  } else if (
    ["AccessToken", "RefreshToken", "AuthorizationCode"].includes(model)
  ) {
    z.object({
      grantId: z.string().min(1).max(2048),
      clientId: z.string().min(1).max(2048),
      accountId: z.string().min(1).max(512),
    }).parse(payload);
  } else if (model === "Grant") {
    z.object({
      clientId: z.string().min(1).max(2048),
      accountId: z.string().min(1).max(512),
    }).parse(payload);
  } else if (model === "Interaction") {
    z.object({
      uid: z.string().min(1).max(2048),
      params: z.record(z.string(), z.unknown()),
      patchbayAccountId: z.string().max(512),
    }).parse(payload);
  } else if (model === "Session") {
    z.strictObject({
      kind: z.literal("Session"),
      jti: z.string().min(1).max(2048),
      iat: z.int().nonnegative(),
      exp: z.int().nonnegative(),
      uid: z.string().min(1).max(2048),
      acr: z.string().max(2048).optional(),
      amr: z.array(z.string().max(2048)).max(32).optional(),
      accountId: z.string().max(512).optional(),
      loginTs: z.int().nonnegative().optional(),
      transient: z.boolean().optional(),
      state: z.record(z.string(), z.unknown()).optional(),
      authorizations: z
        .record(z.string(), z.record(z.string(), z.unknown()))
        .optional(),
    }).parse(payload);
  } else {
    throw restoreFailure("BACKUP_INCOMPATIBLE");
  }
  return payload;
}
export function restoreOAuthValue(
  key: Buffer,
  installationId: string,
  purpose: string,
  binding: OAuthSecretBinding,
  value: string,
) {
  const encryptionKey = upstreamOAuthCredentialKey(key, installationId);
  try {
    const bytes = plaintext(
      value,
      encryptionKey,
      upstreamOAuthCredentialAad(installationId, purpose, binding),
      "base64",
    );
    try {
      return restoreJson(bytes);
    } finally {
      bytes.fill(0);
    }
  } finally {
    encryptionKey.fill(0);
  }
}
const sqliteBoolean = z
  .union([z.literal(0), z.literal(1)])
  .transform((value) => value === 1);

function restoreConnectionRow(value: unknown) {
  const saved = camelRestoreRecord(value);
  const json = (value: unknown) => {
    const text = z.string().parse(value);
    return restoreJson(Buffer.from(text));
  };
  return {
    ...saved,
    allowPlaintextCredentials: sqliteBoolean.parse(
      saved.allowPlaintextCredentials,
    ),
    oauthRefreshPending: sqliteBoolean.parse(saved.oauthRefreshPending),
    workspaceCredentialPaused:
      saved.workspaceCredentialPaused === undefined
        ? undefined
        : sqliteBoolean.parse(saved.workspaceCredentialPaused),
    securitySelections: json(saved.securitySelections),
    oauthBinding: saved.oauthBinding === null ? null : json(saved.oauthBinding),
    credentialScopes:
      saved.credentialScopes === undefined ? [] : json(saved.credentialScopes),
  };
}

export function validateRestoreCredentials(
  db: BetterSQLite3Database,
  key: Buffer,
  installationId: string,
) {
  const histories = db.all<{ category: string; value: string }>(
    "SELECT name FROM sqlite_schema WHERE name = 'restore_history'",
  ).length
    ? db.select().from(restoreHistory).all()
    : [];
  const archived = (category: string) => {
    return histories
      .filter((entry) => entry.category === category)
      .map((entry) => {
        return camelRestoreRecord(restoreJson(Buffer.from(entry.value)));
      });
  };
  const staticKey = Buffer.from(
    hkdfSync(
      "sha256",
      key,
      installationId,
      "patchbay-connection-static-credential-v1",
      32,
    ),
  );
  function validateConnection(input: unknown, scopeConnectionId?: string) {
    const saved = restoredConnectionSchema.parse(input);
    const settings = validateRestoreConnectionSettings(saved);
    if (
      saved.credentialScopes.length > 0 &&
      (!saved.sourceIdentity ||
        saved.adapter !== "remote-mcp" ||
        !["bearer", "header"].includes(saved.credentialType) ||
        new Set(saved.credentialScopes.map((scope) => scope.id)).size !==
          saved.credentialScopes.length)
    ) {
      throw restoreFailure();
    }
    for (const { label: _label, ...scope } of saved.credentialScopes) {
      validateConnection(
        {
          ...saved,
          ...scope,
          credentialScopes: [],
          sourceIdentity: null,
        },
        saved.id,
      );
    }
    if (!saved.encryptedCredential) {
      return;
    }
    if (saved.credentialType === "oauth") {
      if (!saved.oauthBinding) {
        throw restoreFailure();
      }
      const grant = grantSchema.parse(
        restoreOAuthValue(
          key,
          installationId,
          "grant",
          {
            connectionId: saved.id,
            ...saved.oauthBinding,
            generation: saved.credentialGeneration,
          },
          saved.encryptedCredential,
        ),
      );
      if (
        grant.tokens.issuer !== saved.oauthBinding.issuer ||
        grant.prepared.setup.issuer !== saved.oauthBinding.issuer ||
        grant.prepared.client.issuer !== saved.oauthBinding.issuer ||
        grant.prepared.metadata.issuer !== saved.oauthBinding.issuer ||
        grant.prepared.setup.appId !== saved.oauthBinding.appId ||
        (grant.prepared.resource ?? "") !== saved.oauthBinding.resource
      ) {
        throw restoreFailure();
      }
    } else if (
      ["bearer", "header", "slack-session"].includes(saved.credentialType)
    ) {
      const bytes = plaintext(
        saved.encryptedCredential,
        staticKey,
        [
          "patchbay-connection-static-credential-v1",
          installationId,
          ...(scopeConnectionId ? ["credential-scope", scopeConnectionId] : []),
          saved.id,
          ...(saved.adapter === "openapi" ? ["openapi"] : []),
          ...(saved.adapter === "slack-browser" ? ["slack-browser"] : []),
          saved.endpoint,
          saved.network,
          saved.protocolVersion,
          saved.credentialType,
          saved.headerName,
          saved.credentialGeneration,
        ],
        "base64",
      );
      try {
        const secret = new TextDecoder("utf-8", {
          fatal: true,
          ignoreBOM: true,
        }).decode(bytes);
        if (
          secret.length < 1 ||
          secret.length > 4096 ||
          Array.from(secret).some(
            (char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127,
          )
        ) {
          throw restoreFailure();
        }
        if (saved.credentialType === "slack-session") {
          const session = slackSessionSchema.parse(
            restoreJson(Buffer.from(secret)),
          );
          if (
            session.workspaceUrl !== validateSlackWorkspace(settings, true) ||
            saved.sourceIdentity !== `slack:${session.teamId}/${session.userId}`
          ) {
            throw restoreFailure();
          }
        }
      } finally {
        bytes.fill(0);
      }
    } else {
      throw restoreFailure("BACKUP_INCOMPATIBLE");
    }
  }
  try {
    // The release-owned schema is already matched, but newer columns may not
    // exist until migration. Authenticate every historical row before migrating.
    for (const saved of db.all<unknown>("SELECT * FROM connection")) {
      validateConnection(restoreConnectionRow(saved));
    }
    for (const saved of db.select().from(upstreamOAuthSetup).all()) {
      const prepared = preparedSetupSchema.parse(
        restoreOAuthValue(key, installationId, "setup", saved, saved.encrypted),
      );
      if (
        prepared.setup.issuer !== saved.issuer ||
        prepared.setup.appId !== saved.appId ||
        prepared.client.issuer !== saved.issuer ||
        (prepared.resource ?? "") !== saved.resource
      ) {
        throw restoreFailure();
      }
    }
    for (const input of [
      ...db
        .all<unknown>("SELECT * FROM upstream_oauth_attempt")
        .map(camelRestoreRecord),
      ...archived("upstream_oauth_attempt"),
    ]) {
      const saved = restoredAttemptSchema.parse(input);
      if (
        !saved.encrypted &&
        ["consumed", "cancelled"].includes(saved.status)
      ) {
        continue;
      }
      const binding = { ...saved, generation: saved.setupGeneration };
      const purpose =
        saved.status === "staged"
          ? `staged:${saved.id}`
          : `attempt:${saved.id}`;
      const value = restoreOAuthValue(
        key,
        installationId,
        purpose,
        binding,
        saved.encrypted,
      );
      if (saved.status === "staged") {
        grantSchema.parse(value);
      } else {
        z.strictObject({
          prepared: preparedSetupSchema,
          codeVerifier: z.string().min(43).max(128),
        }).parse(value);
      }
    }
    for (const input of [
      ...db.select().from(connectionUpdate).all(),
      ...archived("connection_update"),
    ]) {
      const saved = restoredUpdateSchema.parse(input);
      const value = restoreOAuthValue(
        key,
        installationId,
        `update:${saved.id}`,
        {
          connectionId: saved.connectionId,
          issuer: "catalog-update",
          appId: saved.id,
          resource: saved.authorityBinding,
          generation: saved.connectionRevision,
        },
        saved.encrypted,
      );
      const payload = restoredUpdatePayloadSchema.parse(value);
      if (
        payload.expected.id !== saved.connectionId ||
        payload.expected.revision !== saved.connectionRevision
      ) {
        throw restoreFailure();
      }
      validateRestorePin(payload.snapshot);
      validateConnection(payload.expected);
      if (payload.prepared) {
        validateConnection(payload.prepared.saved);
      }
    }
    for (const input of [
      ...db.select().from(consumerEnrollment).all(),
      ...archived("consumer_enrollment"),
    ]) {
      const saved = restoredEnrollmentSchema.parse(input);
      const encryptionKey = Buffer.from(
        hkdfSync(
          "sha256",
          key,
          installationId,
          `patchbay-consumer-v1:${saved.epoch}:encryption`,
          32,
        ),
      );
      const bytes = plaintext(
        saved.encryptedPassword,
        encryptionKey,
        [
          "patchbay-consumer-v1",
          installationId,
          saved.epoch,
          "enrollment",
          `${saved.groupId}:${saved.generation}`,
        ],
        "base64url",
      );
      encryptionKey.fill(0);
      const password = z
        .string()
        .regex(/^pb_enroll_[A-Za-z0-9_-]{43}$/)
        .parse(restoreJson(bytes));
      bytes.fill(0);
      const digest = createHash("sha256")
        .update(
          JSON.stringify([
            "patchbay-enrollment-v1",
            installationId,
            saved.epoch,
            saved.groupId,
            saved.generation,
            password,
          ]),
        )
        .digest("hex");
      if (digest !== saved.digest) {
        throw restoreFailure();
      }
    }
    for (const input of [
      ...db.select().from(consumerRecord).all(),
      ...archived("consumer_record"),
    ]) {
      const saved = restoredConsumerRecordSchema.parse(input);
      const parts =
        /^(https?:\/\/[^/]+\/oauth):([a-f0-9]{64}):([A-Za-z]+)$/.exec(
          saved.model,
        );
      const issuer = parts?.[1];
      const epoch = parts?.[2];
      const model = parts?.[3];
      if (!issuer || !epoch || !model) {
        throw restoreFailure("BACKUP_INCOMPATIBLE");
      }
      const encryptionKey = Buffer.from(
        hkdfSync(
          "sha256",
          key,
          installationId,
          `patchbay-consumer-v1:${epoch}:encryption`,
          32,
        ),
      );
      const bytes = plaintext(
        saved.payload,
        encryptionKey,
        [
          "patchbay-consumer-v1",
          installationId,
          epoch,
          `model:${saved.model}`,
          saved.id,
        ],
        "base64url",
      );
      encryptionKey.fill(0);
      const payload = protocolPayload(model, restoreJson(bytes));
      bytes.fill(0);
      const secrets = consumerSecrets(key, installationId, epoch);
      if (
        typeof payload.grantId === "string" &&
        saved.grantId !==
          secrets.index(`grant:${issuer}:${epoch}`, payload.grantId)
      ) {
        throw restoreFailure();
      }
      if (
        typeof payload.uid === "string" &&
        saved.uid !== secrets.index(`uid:${saved.model}`, payload.uid)
      ) {
        throw restoreFailure();
      }
      const id =
        model === "Keys"
          ? issuer
          : model === "Client"
            ? payload.client_id
            : payload.jti;
      if (
        typeof id === "string" &&
        saved.id !== secrets.index(`model:${saved.model}`, id)
      ) {
        throw restoreFailure();
      }
    }
    for (const input of archived("owner-password")) {
      const saved = restoredAccountSchema.parse(input);
      if (saved.accountId !== saved.userId) {
        throw restoreFailure();
      }
    }
    for (const input of [
      ...db
        .all<Record<string, unknown>>("SELECT * FROM session")
        .map(camelRestoreRecord),
      ...archived("session"),
    ]) {
      restoredSessionSchema.parse(input);
    }
    for (const input of [
      ...db.select().from(managementCredential).all(),
      ...archived("management_credential"),
    ]) {
      const saved = restoredManagementSchema.parse(input);
      if (saved.expiresAt <= saved.createdAt) {
        throw restoreFailure();
      }
    }
    for (const input of [
      ...db.select().from(ownerBootstrap).all(),
      ...archived("owner_bootstrap"),
    ]) {
      restoredBootstrapSchema.parse(input);
    }
    for (const saved of db.select().from(account).all()) {
      if (
        saved.providerId !== "credential" ||
        saved.accountId !== saved.userId ||
        !saved.password ||
        !/^[a-f0-9]{32}:[a-f0-9]{128}$/.test(saved.password) ||
        [
          saved.accessToken,
          saved.refreshToken,
          saved.idToken,
          saved.scope,
        ].some((value) => value !== null)
      ) {
        throw restoreFailure("BACKUP_INCOMPATIBLE");
      }
    }
  } finally {
    staticKey.fill(0);
  }
}
