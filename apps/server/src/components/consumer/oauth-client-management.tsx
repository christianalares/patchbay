import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { type MutationInput, mutationOptions } from "../../mutations";
import { queryOptions } from "../../queries";
import { OAuthClientForm } from "../forms/oauth-client-form";
import { Button } from "../ui/button";
import { Card, CardContent } from "../ui/card";
import { Field, FieldLabel } from "../ui/field";
import { Input } from "../ui/input";

const defaults: MutationInput["consumer"]["register"] = {
  client_name: "",
  application_type: "native",
  redirect_uris: [""],
  token_endpoint_auth_method: "none",
  grant_types: ["authorization_code", "refresh_token"],
  response_types: ["code"],
  scope: "mcp",
};
export function OAuthClientManagement() {
  const [showSecret, setShowSecret] = useState(false);
  const clientsQuery = useQuery(queryOptions.consumer.registrations());
  const registerMutation = useMutation(mutationOptions.consumer.register());
  const removeMutation = useMutation(
    mutationOptions.consumer.removeRegistration(),
  );
  return (
    <Card>
      <CardContent className="space-y-5">
        <div>
          <h2 className="text-xl font-semibold">OAuth clients</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Pre-register consumer software with the same callback profile as
            dynamic registration. Client names are self-asserted; Client
            Authorizations remain separate under each Access Group.
          </p>
        </div>
        {registerMutation.data ? (
          <div className="space-y-4">
            <p role="status">Client registered.</p>
            <p className="break-all text-sm">
              Client ID: {registerMutation.data.client_id}
            </p>
            {registerMutation.data.client_secret && (
              <>
                <p>
                  Save this confidential client secret privately. It is shown
                  only here.
                </p>
                <Field>
                  <FieldLabel htmlFor="new-oauth-secret">
                    OAuth client secret
                  </FieldLabel>
                  <Input
                    id="new-oauth-secret"
                    type={showSecret ? "text" : "password"}
                    autoComplete="off"
                    value={registerMutation.data.client_secret}
                    readOnly
                  />
                </Field>
                <Button
                  variant="outline"
                  onClick={() => setShowSecret(!showSecret)}
                >
                  {showSecret ? "Hide secret" : "Show secret"}
                </Button>
              </>
            )}
            <Button
              onClick={() => {
                setShowSecret(false);
                registerMutation.reset();
              }}
            >
              Done
            </Button>
          </div>
        ) : (
          <OAuthClientForm
            defaults={defaults}
            pending={registerMutation.isPending}
            error={registerMutation.error?.message}
            onSubmit={(input) => {
              registerMutation.mutate(input);
            }}
          />
        )}
        <Button
          variant="outline"
          onClick={() => {
            void clientsQuery.refetch();
          }}
        >
          Refresh clients
        </Button>
        {clientsQuery.error && <p role="alert">{clientsQuery.error.message}</p>}
        {clientsQuery.isPending && <p role="status">Loading clients…</p>}
        <ul className="space-y-3">
          {clientsQuery.data?.map((client) => {
            return (
              <li
                key={client.clientId}
                className="rounded-lg border p-3 text-sm"
              >
                <p className="font-medium">{client.label}</p>
                <p className="mt-1 break-all text-xs text-muted-foreground">
                  {client.clientId}
                </p>
                <p>{client.authentication}</p>
                {client.redirectUris.map((uri) => {
                  return (
                    <p className="break-all" key={uri}>
                      {uri}
                    </p>
                  );
                })}
                <Button
                  className="mt-3"
                  variant="outline"
                  disabled={removeMutation.isPending}
                  onClick={() => {
                    removeMutation.mutate({ id: client.clientId });
                  }}
                >
                  Remove unused registration
                </Button>
              </li>
            );
          })}
        </ul>
        {removeMutation.error && (
          <p role="alert">{removeMutation.error.message}</p>
        )}
      </CardContent>
    </Card>
  );
}
