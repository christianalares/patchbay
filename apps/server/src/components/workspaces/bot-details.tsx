import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  type ConnectionWorkspace,
  workspaceAccessDenied,
} from "../../lib/connection-workspace";
import { RequestResultError } from "../../lib/request-result";
import { mutationOptions } from "../../mutations";
import { alerts } from "../../overlays";
import { type QueryOutput, queryOptions } from "../../queries";
import { QueryError } from "../dashboard/query-state";
import { BotTokenForm } from "../forms/bot-token-form";
import { Button } from "../ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { Input } from "../ui/input";
import { useBotTokenDelivery } from "./bot-token-delivery";

type BotToken = QueryOutput["bots"]["inspect"]["tokens"][number];

export function BotDetails({
  botId,
  scope,
}: {
  botId: string;
  scope: ConnectionWorkspace;
}) {
  const botQuery = useQuery(queryOptions.bots.inspect(botId, scope));
  const [formVersion, setFormVersion] = useState(0);
  const [rotation, setRotation] = useState<BotToken>();
  const {
    beginDelivery,
    revealed,
    awaitingReveal,
    showPending,
    abandon,
    dismiss,
  } = useBotTokenDelivery(botQuery.refetch);
  const issueMutation = useMutation(
    mutationOptions.bots.issue(scope, beginDelivery),
  );
  const rotateMutation = useMutation(
    mutationOptions.bots.rotate(scope, beginDelivery),
  );
  const mutationError = issueMutation.error ?? rotateMutation.error;
  const unavailable = [botQuery.error, mutationError].some(
    (error) =>
      workspaceAccessDenied(error) ||
      (error instanceof RequestResultError && error.code === "BOT_UNAVAILABLE"),
  );
  const revoked =
    revealed &&
    botQuery.data?.tokens.some(
      (token) => token.id === revealed.tokenId && token.revokedAt !== null,
    );
  useEffect(() => {
    if (unavailable) {
      abandon();
    } else if (revoked) {
      dismiss();
    }
  }, [unavailable, revoked, abandon, dismiss]);

  if (botQuery.isPending) {
    return <p role="status">Loading Bot…</p>;
  }
  if (!botQuery.data || unavailable) {
    return (
      <QueryError
        title="Bot unavailable"
        message={
          botQuery.error?.message ??
          mutationError?.message ??
          "Could not load the Bot."
        }
      />
    );
  }
  const bot = botQuery.data;
  return (
    <main className="space-y-5">
      <Link
        to="/workspaces/$workspaceId/bots"
        params={{ workspaceId: scope.workspaceId }}
        className="text-sm underline"
      >
        Bots
      </Link>
      <h1 className="text-2xl font-semibold">{bot.name}</h1>
      {botQuery.error && <p role="alert">{botQuery.error.message}</p>}
      <p className="text-sm text-muted-foreground">
        Use <code className="break-all">{bot.resource}</code> as the MCP URL and
        send <code>Authorization: Bearer &lt;token&gt;</code>.
      </p>
      <p className="text-sm text-muted-foreground">
        Grant tools from the Access page of a{" "}
        <Link
          to="/workspaces/$workspaceId/connections"
          params={{ workspaceId: scope.workspaceId }}
          className="underline"
        >
          Connection in this Workspace
        </Link>
        .
      </p>
      <Card>
        <CardHeader>
          <CardTitle>Tokens</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {awaitingReveal && (
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => void showPending()}
              >
                Show new token
              </Button>
              <Button type="button" variant="ghost" onClick={abandon}>
                Discard reveal
              </Button>
            </div>
          )}
          {revealed && !revoked && (
            <section
              aria-label="New Bot token"
              className="space-y-3 rounded-md border p-3"
            >
              <p role="status">Save this token now. It is shown only once.</p>
              <Input
                aria-label="Bot token"
                readOnly
                autoComplete="off"
                spellCheck={false}
                value={revealed.secret}
              />
              <Button type="button" variant="outline" onClick={dismiss}>
                Hide token
              </Button>
            </section>
          )}
          {bot.tokens.length ? (
            <ul className="divide-y rounded-md border">
              {bot.tokens.map((token) => (
                <li
                  key={token.id}
                  className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"
                >
                  <span className="font-medium">{token.name}</span>
                  <div className="flex flex-wrap items-center gap-2">
                    <TokenExpiry token={token} />
                    {token.revokedAt === null && (
                      <>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={
                            issueMutation.isPending ||
                            rotation !== undefined ||
                            awaitingReveal
                          }
                          onClick={() => {
                            rotateMutation.reset();
                            setRotation(token);
                          }}
                        >
                          Rotate token
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={
                            issueMutation.isPending || rotation !== undefined
                          }
                          onClick={() => {
                            alerts.pushModal("revokeBotToken", {
                              scope,
                              botId,
                              token,
                            });
                          }}
                        >
                          Revoke token
                        </Button>
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">No tokens yet.</p>
          )}
          {rotation && (
            <section
              aria-labelledby="rotate-bot-token-heading"
              className="space-y-4 rounded-md border p-4"
            >
              <h2 id="rotate-bot-token-heading" className="font-medium">
                Rotate {rotation.name}
              </h2>
              <p className="text-sm text-muted-foreground">
                The selected token stops working when its replacement is issued.
              </p>
              <BotTokenForm
                id="rotate-bot-token"
                existingName={rotation.name}
                pending={rotateMutation.isPending}
                error={rotateMutation.error?.message}
                onSubmit={({ lifetime }) => {
                  rotateMutation.mutate(
                    { botId, tokenId: rotation.id, lifetime },
                    {
                      onSuccess: () => setRotation(undefined),
                    },
                  );
                }}
              />
              <div className="flex gap-2">
                <Button
                  type="submit"
                  form="rotate-bot-token"
                  disabled={rotateMutation.isPending}
                >
                  {rotateMutation.isPending ? "Rotating…" : "Rotate token"}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={rotateMutation.isPending}
                  onClick={() => setRotation(undefined)}
                >
                  Cancel
                </Button>
              </div>
            </section>
          )}
          <div hidden={rotation !== undefined} className="space-y-4">
            <BotTokenForm
              key={formVersion}
              id="new-bot-token"
              pending={issueMutation.isPending || awaitingReveal}
              error={issueMutation.error?.message}
              onSubmit={(input) => {
                issueMutation.mutate(
                  { ...input, botId },
                  {
                    onSuccess: () => setFormVersion((version) => version + 1),
                  },
                );
              }}
            />
            <Button
              type="submit"
              form="new-bot-token"
              disabled={issueMutation.isPending || awaitingReveal}
            >
              {issueMutation.isPending ? "Creating…" : "Create token"}
            </Button>
          </div>
        </CardContent>
      </Card>
    </main>
  );
}

function TokenExpiry({ token }: { token: BotToken }) {
  if (token.revokedAt !== null) {
    return <span className="text-muted-foreground">Revoked</span>;
  }
  if (token.expiresAt === null) {
    return <span className="text-muted-foreground">Never expires</span>;
  }
  const expiry = new Date(token.expiresAt).toISOString();
  return (
    <span className="text-muted-foreground">
      Expires{" "}
      <time dateTime={expiry} title={expiry}>
        {expiry.slice(0, 10)} UTC
      </time>
    </span>
  );
}
