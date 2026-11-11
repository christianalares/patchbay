import { randomBytes } from "node:crypto";
import {
  consumerEnrollmentInputSchema,
  raycastIosCallback,
} from "@patchbay/contracts";
import { OperationError, tryCatch } from "@patchbay/utils";
import type Provider from "oidc-provider";
import { z } from "zod";
import type { ConsumerService } from "./consumer-profile.js";

import { consumerContentSecurityPolicy } from "./consumer-profile.js";

const entrySchema = z.object({
  groupId: z.string(),
  generation: z.number(),
  expiresAt: z.number(),
  id: z.string(),
});
const bundleSchema = z.object({ entries: z.array(entrySchema) });
const interactionSchema = z.object({
  nonce: z.string(),
  groupId: z.string(),
  generation: z.number(),
  clientId: z.string(),
  redirect: z.string(),
  resource: z.string(),
  done: z.boolean(),
});
const inputSchema = z.strictObject({
  nonce: z.string(),
  password: consumerEnrollmentInputSchema.shape.password.optional(),
});

export function consumerInteractions(
  provider: Provider,
  service: ConsumerService,
  origin: string,
  cookieSuffix: string,
  development: boolean,
  body: (request: import("node:http").IncomingMessage) => unknown,
  peer: (request: import("node:http").IncomingMessage) => string,
): Parameters<Provider["use"]>[0] {
  const cookieName = `pb_consumer_proof${cookieSuffix}`;
  return async (ctx, next) => {
    const matched =
      /^\/interaction\/([^/]+)(?:\/(enroll|approve|cancel|forget))?$/.exec(
        ctx.path,
      );
    if (!matched) {
      await next();
      return;
    }
    ctx.set("Cache-Control", "no-store");
    ctx.set("Referrer-Policy", "no-referrer");
    ctx.set("Content-Security-Policy", consumerContentSecurityPolicy);
    const uid = matched[1] ?? "";
    const action = matched[2];
    const savedState = service.records.get("EnrollmentInteraction", uid);
    if (ctx.method === "POST" && action === "enroll") {
      service.reserve(
        "enroll",
        peer(ctx.req),
        typeof savedState?.groupId === "string"
          ? savedState.groupId
          : undefined,
      );
    }
    const details = await provider.interactionDetails(ctx.req, ctx.res);
    if (
      details.uid !== uid ||
      typeof details.params.resource !== "string" ||
      typeof details.params.client_id !== "string" ||
      typeof details.params.redirect_uri !== "string"
    ) {
      throw new OperationError(
        "INVALID_ENROLLMENT",
        "Start client authorization again.",
      );
    }
    const resource = details.params.resource;
    const groupId = resource.slice(`${origin}/mcp/`.length);
    const group = service.currentGroup(groupId);
    if (!group || resource !== `${origin}/mcp/${group.id}`) {
      throw new OperationError(
        "INVALID_ENROLLMENT",
        "Start client authorization again.",
      );
    }
    const existing = savedState;
    const state = existing
      ? interactionSchema.parse(existing)
      : {
          nonce: randomBytes(32).toString("base64url"),
          groupId,
          generation: group.generation,
          clientId: details.params.client_id,
          redirect: details.params.redirect_uri,
          resource,
          done: false,
        };
    if (
      state.done ||
      state.groupId !== group.id ||
      state.generation !== group.generation ||
      state.clientId !== details.params.client_id ||
      state.redirect !== details.params.redirect_uri ||
      state.resource !== resource
    ) {
      throw new OperationError(
        "INVALID_ENROLLMENT",
        "This interaction is no longer available. Start again.",
      );
    }
    if (!existing) {
      service.records.set(
        "EnrollmentInteraction",
        uid,
        state,
        Math.max(
          0,
          (details.exp ?? Math.floor(Date.now() / 1000) + 600) -
            Math.floor(Date.now() / 1000),
        ),
      );
    }
    const handle = ctx.cookies.get(cookieName, { signed: false });
    const storedBundle = handle && service.records.get("BrowserBundle", handle);
    const entries = storedBundle
      ? bundleSchema
          .parse(storedBundle)
          .entries.filter(
            (entry) =>
              entry.expiresAt > Date.now() &&
              service.currentGroup(entry.groupId)?.generation ===
                entry.generation,
          )
      : [];
    const proven = entries.some(
      (entry) =>
        entry.groupId === group.id && entry.generation === group.generation,
    );
    function rotate(nextEntries: typeof entries) {
      const id = randomBytes(32).toString("base64url");
      service.records.set(
        "BrowserBundle",
        id,
        { entries: nextEntries },
        7 * 86400,
      );
      if (handle) {
        service.records.remove("BrowserBundle", handle);
      }
      ctx.cookies.set(cookieName, id, {
        signed: false,
        httpOnly: true,
        secure: !development,
        sameSite: "lax",
        path: "/oauth",
        maxAge: 7 * 86400_000,
      });
    }
    if (ctx.method === "GET" && !action) {
      if (details.prompt.name === "login" && proven) {
        await provider.interactionFinished(
          ctx.req,
          ctx.res,
          { login: { accountId: service.account(group.id, group.generation) } },
          { mergeWithLastSubmission: false },
        );
        ctx.respond = false;
        return;
      }
      const client = await provider.Client.find(state.clientId);
      const redirect = new URL(state.redirect);
      const boot = {
        uid,
        nonce: state.nonce,
        stage:
          proven && details.prompt.name === "consent" ? "consent" : "enroll",
        clientName: client?.clientName ?? state.clientId,
        redirectHost:
          state.redirect === raycastIosCallback
            ? state.redirect
            : redirect.host,
        loopback: ["127.0.0.1", "localhost", "[::1]"].includes(
          redirect.hostname,
        ),
        resource,
        groupName: proven ? group.name : null,
        refresh: client?.grantTypeAllowed("refresh_token") ?? false,
        connections: proven ? service.preview(group.id) : [],
      };
      ctx.type = "html";
      ctx.body = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Authorize a client · Patchbay</title><link rel="stylesheet" href="/assets/consumer.css"></head><body><div id="consumer-root"></div><script type="application/json" id="consumer-data">${JSON.stringify(boot).replace(/</g, "\\u003c")}</script><script type="module" src="/assets/consumer.js"></script></body></html>`;
      return;
    }
    if (
      ctx.method !== "POST" ||
      !action ||
      ctx.get("origin") !== origin ||
      ctx.get("sec-fetch-site") === "cross-site" ||
      ctx.get("x-patchbay-request") !== "1" ||
      ctx.get("content-type").split(";")[0]?.trim() !== "application/json"
    ) {
      ctx.status = 403;
      ctx.body = {
        error: {
          code: "FORBIDDEN",
          message: "Use this browser's same-origin authorization page.",
        },
      };
      return;
    }
    const input = inputSchema.safeParse(body(ctx.req));
    if (
      !input.success ||
      input.data.nonce !== state.nonce ||
      (action !== "enroll" && input.data.password !== undefined)
    ) {
      ctx.status = 403;
      ctx.body = {
        error: {
          code: "FORBIDDEN",
          message: "Refresh this authorization page and try again.",
        },
      };
      return;
    }
    if (action === "enroll") {
      if (
        !input.data.password ||
        !service.verifyPassword(group.id, input.data.password)
      ) {
        ctx.status = 401;
        ctx.body = {
          error: {
            code: "INVALID_ENROLLMENT",
            message:
              "The Enrollment Password is invalid. Ask the Owner for the current password.",
          },
        };
        return;
      }
      rotate([
        ...entries.filter((entry) => entry.groupId !== group.id),
        {
          groupId: group.id,
          generation: group.generation,
          expiresAt: Date.now() + 7 * 86400_000,
          id: randomBytes(32).toString("base64url"),
        },
      ]);
      const location = await provider.interactionResult(
        ctx.req,
        ctx.res,
        { login: { accountId: service.account(group.id, group.generation) } },
        { mergeWithLastSubmission: false },
      );
      ctx.body = { location };
      return;
    }
    if (action === "cancel") {
      state.done = true;
      service.records.set("EnrollmentInteraction", uid, state, 600);
      const location = await provider.interactionResult(
        ctx.req,
        ctx.res,
        {
          error: "access_denied",
          error_description: "Authorization was cancelled.",
        },
        { mergeWithLastSubmission: false },
      );
      ctx.body = { location };
      return;
    }
    if (action === "forget") {
      rotate(entries.filter((entry) => entry.groupId !== group.id));
      ctx.body = { location: `/oauth/interaction/${uid}` };
      return;
    }
    if (
      !proven ||
      details.prompt.name !== "consent" ||
      details.session?.accountId !== service.account(group.id, group.generation)
    ) {
      ctx.status = 403;
      ctx.body = {
        error: {
          code: "INVALID_ENROLLMENT",
          message: "Verify the group's Enrollment Password again.",
        },
      };
      return;
    }
    state.done = true;
    service.records.set("EnrollmentInteraction", uid, state, 600);
    const grant = new provider.Grant({
      clientId: state.clientId,
      accountId: service.account(group.id, group.generation),
    });
    const client = await provider.Client.find(state.clientId);
    grant.addResourceScope(resource, "mcp");
    grant.addOIDCScope("mcp");
    if (
      typeof details.params.scope === "string" &&
      details.params.scope.split(" ").includes("offline_access")
    ) {
      grant.addOIDCScope("offline_access");
    }
    const id = await grant.save();
    service.createAuthorization(
      id,
      group.id,
      group.generation,
      state.clientId,
      resource,
      client?.clientName ?? state.clientId,
    );
    const [error, location] = await tryCatch(() =>
      provider.interactionResult(
        ctx.req,
        ctx.res,
        { consent: { grantId: id } },
        { mergeWithLastSubmission: true },
      ),
    );
    if (error) {
      service.revoke(id);
      throw error;
    }
    ctx.body = { location };
  };
}
