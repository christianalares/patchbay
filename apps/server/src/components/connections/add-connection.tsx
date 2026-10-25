import { useQuery } from "@tanstack/react-query";
import { modals } from "../../overlays";
import { queryOptions } from "../../queries";
import { Icon } from "../icon";
import { Button } from "../ui/button";
import {
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";

export function AddConnection() {
  const catalogQuery = useQuery(queryOptions.catalog.browse());
  return (
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>Add connection</DialogTitle>
        <DialogDescription>
          Choose an app or connect your own MCP server.
        </DialogDescription>
      </DialogHeader>
      <div className="grid gap-3">
        {catalogQuery.isPending && <p role="status">Loading apps…</p>}
        {catalogQuery.error && (
          <div role="alert">
            <p>Apps could not be loaded.</p>
            <Button
              variant="outline"
              onClick={() => void catalogQuery.refetch()}
            >
              Retry
            </Button>
          </div>
        )}
        {catalogQuery.data?.providers
          .filter((provider) => {
            return provider.available && provider.status === "compatible";
          })
          .map((provider) => {
            const setups =
              provider.origin === "bundled"
                ? provider.setups.slice(0, 1)
                : provider.setups;
            return setups.map((setup) => {
              return (
                <Button
                  key={`${provider.origin}:${provider.providerId}:${setup.id}`}
                  aria-label={`${provider.name}${provider.origin === "bundled" ? "" : " (custom app)"}${setups.length > 1 ? ` · ${setup.id}` : ""}`}
                  variant="outline"
                  className="h-auto justify-between px-4 py-4 text-left"
                  onClick={() => {
                    return modals.replaceWithModal("catalogCreate", {
                      provider,
                      setupId: setup.id,
                      simple: true,
                    });
                  }}
                >
                  <span>
                    <span className="block font-medium">{provider.name}</span>
                    <span className="mt-1 block text-xs font-normal text-muted-foreground">
                      {setup.authentication === "oauth-code"
                        ? "Connect with your account"
                        : setup.authentication === "none"
                          ? "No sign-in required"
                          : "Connect with a token or API key"}
                      {setups.length > 1 ? ` · ${setup.id}` : ""}
                      {provider.origin === "bundled" ? "" : " · Custom app"}
                    </span>
                  </span>
                  <Icon name="arrowRight" />
                </Button>
              );
            });
          })}
      </div>
      <Button
        variant="outline"
        className="h-auto justify-between px-4 py-4"
        onClick={() => {
          return modals.replaceWithModal("connectionEditor", {
            connection: undefined,
            simple: true,
          });
        }}
      >
        <span className="text-left">
          <span className="block">Add MCP server</span>
          <span className="mt-1 block text-xs font-normal text-muted-foreground">
            Server URL and optional authentication header
          </span>
        </span>
        <Icon name="plus" />
      </Button>
      <details>
        <summary className="cursor-pointer text-sm text-muted-foreground">
          Advanced
        </summary>
        <Button
          className="mt-3"
          variant="outline"
          onClick={() => {
            return modals.replaceWithModal("connectionEditor", {
              connection: undefined,
            });
          }}
        >
          Advanced connection setup
        </Button>
      </details>
    </DialogContent>
  );
}
