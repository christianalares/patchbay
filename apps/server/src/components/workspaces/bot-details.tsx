import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import {
  type ConnectionWorkspace,
  workspaceAccessDenied,
} from "../../lib/connection-workspace";
import { mutationOptions } from "../../mutations";
import { alerts } from "../../overlays";
import { type QueryOutput, queryOptions } from "../../queries";
import { QueryError } from "../dashboard/query-state";
import { BotTokenForm } from "../forms/bot-token-form";
import { Button } from "../ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { Input } from "../ui/input";

type BotToken = QueryOutput["bots"]["inspect"]["tokens"][number];

export function BotDetails({
  botId,
  scope,
}: {
  botId: string;
  scope: ConnectionWorkspace;
}) {
  const botQuery = useQuery(queryOptions.bots.inspect(botId, scope));
  const [secret, setSecret] = useState<string>();
  const [formVersion, setFormVersion] = useState(0);
  const [rotation, setRotation] = useState<BotToken>();
  function reveal(secret: string) {
    if (document.visibilityState === "visible") {
      setSecret(secret);
    }
  }
  const issueMutation = useMutation(mutationOptions.bots.issue(scope, reveal));
  const rotateMutation = useMutation(
    mutationOptions.bots.rotate(scope, reveal),
  );

  useEffect(() => {
    function clearSecret() {
      // Remove the secret before the browser can freeze a history entry.
      flushSync(() => setSecret(undefined));
    }
    function hideSecret() {
      if (document.visibilityState === "hidden") {
        clearSecret();
      }
    }
    window.addEventListener("pagehide", clearSecret);
    document.addEventListener("visibilitychange", hideSecret);
    return () => {
      window.removeEventListener("pagehide", clearSecret);
      document.removeEventListener("visibilitychange", hideSecret);
    };
  }, []);

  if (botQuery.isPending) {
    return <p role="status">Loading Bot…</p>;
  }
  const mutationError = issueMutation.error ?? rotateMutation.error;
  if (
    !botQuery.data ||
    workspaceAccessDenied(botQuery.error) ||
    workspaceAccessDenied(mutationError)
  ) {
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
          {secret && (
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
                value={secret}
              />
              <Button
                type="button"
                variant="outline"
                onClick={() => setSecret(undefined)}
              >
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
                            issueMutation.isPending || rotation !== undefined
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
                            setSecret(undefined);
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
          {rotation ? (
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
                  setSecret(undefined);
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
          ) : (
            <>
              <BotTokenForm
                key={formVersion}
                id="new-bot-token"
                pending={issueMutation.isPending}
                error={issueMutation.error?.message}
                onSubmit={(input) => {
                  setSecret(undefined);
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
                disabled={issueMutation.isPending}
              >
                {issueMutation.isPending ? "Creating…" : "Create token"}
              </Button>
            </>
          )}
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
