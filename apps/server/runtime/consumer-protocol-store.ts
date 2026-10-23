import { generateKeyPairSync, randomBytes } from "node:crypto";
import type { Installation } from "@patchbay/services";
import { type Adapter, type AdapterPayload, errors } from "oidc-provider";
import { z } from "zod";
import { consumerResourceGroup } from "./consumer-resource.js";

const payloadSchema = z.record(z.string(), z.unknown());
const keySchema = z.object({
  keys: z.array(z.record(z.string(), z.unknown())),
  cookies: z.array(z.string()),
});
export function consumerProtocolStore(
  service: Installation["consumer"],
  issuer: string,
) {
  const records = service.records;
  const storedKeys = records.get("Keys", issuer);
  if (
    !storedKeys &&
    ["Client", "Grant", "Session", "BrowserBundle"].some(
      (model) => records.list(model).length > 0,
    )
  ) {
    throw new Error(
      "Consumer protocol keys are missing. Restore the installation state before serving.",
    );
  }
  const keys = storedKeys
    ? keySchema.parse(storedKeys)
    : (() => {
        const privateKey = generateKeyPairSync("rsa", {
          modulusLength: 2048,
        }).privateKey.export({ format: "jwk" });
        const value = {
          keys: [
            {
              ...privateKey,
              kid: randomBytes(16).toString("hex"),
              alg: "RS256",
              use: "sig",
            },
          ],
          cookies: [randomBytes(32).toString("base64url")],
        };
        records.set("Keys", issuer, value);
        return value;
      })();
  function usable(
    model: string,
    id: string,
    value: AdapterPayload | undefined,
  ) {
    if (!value) {
      return undefined;
    }
    if (
      model === "Interaction" &&
      (typeof value.patchbayAccountId !== "string" ||
        !service.groupForAccount(value.patchbayAccountId))
    ) {
      return undefined;
    }
    const grantId = model === "Grant" ? id : value.grantId;
    if (grantId && !service.binding(grantId)) {
      return undefined;
    }
    if (
      ["AccessToken", "RefreshToken", "AuthorizationCode"].includes(model) &&
      !grantId
    ) {
      return undefined;
    }
    if (value.accountId && !service.groupForAccount(value.accountId)) {
      return undefined;
    }
    return value;
  }
  return {
    keys,
    adapter: (model: string): Adapter => ({
      async upsert(id, payload, expiresIn) {
        if (
          model !== "Grant" &&
          payload.grantId &&
          !service.binding(payload.grantId)
        ) {
          throw new errors.InvalidGrant("Authorization is no longer available");
        }
        if (model === "Interaction") {
          const params = z
            .object({ resource: z.string() })
            .safeParse(payload.params);
          const group = consumerResourceGroup(
            service,
            new URL(issuer).origin,
            params.success ? params.data.resource : undefined,
          );
          const existing = records.get(model, id);
          const accountId =
            group && service.account(group.id, group.generation);
          if (
            !accountId ||
            (existing && existing.patchbayAccountId !== accountId)
          ) {
            throw new errors.InvalidGrant("Enrollment is no longer available");
          }
          records.set(
            model,
            id,
            { ...payload, patchbayAccountId: accountId },
            expiresIn,
          );
        } else if (model === "Client") {
          service.pruneRegistrations();
          const active = service.activeClientIds();
          if (
            records
              .list("Client")
              .filter(
                (client) =>
                  typeof client.client_id === "string" &&
                  !active.has(client.client_id),
              ).length >= 1000
          ) {
            throw Object.assign(
              new errors.TemporarilyUnavailable(
                "Registration capacity reached. Ask the Owner to remove unused registrations.",
              ),
              { status: 503, statusCode: 503 },
            );
          }
          records.set(model, id, {
            ...payload,
            patchbayCreatedAt: Date.now(),
          });
        } else {
          records.set(model, id, payload, expiresIn);
        }
      },
      async find(id) {
        if (model === "Client") {
          service.pruneRegistrations();
        }
        const value = records.get(model, id);
        return usable(
          model,
          id,
          value ? payloadSchema.parse(value) : undefined,
        );
      },
      async findByUid(uid) {
        const value = records.byUid(model, uid);
        return value
          ? usable(model, String(value.jti ?? ""), payloadSchema.parse(value))
          : undefined;
      },
      async findByUserCode() {
        return undefined;
      },
      async consume(id) {
        records.consume(model, id);
      },
      async destroy(id) {
        if (model === "Grant") {
          service.revoke(id);
        } else {
          records.remove(model, id);
        }
      },
      async revokeByGrantId(id) {
        service.revoke(id);
      },
    }),
  };
}
