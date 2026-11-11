import {
  catalogSelectionSchema,
  upstreamOAuthSetupSchema,
} from "@patchbay/contracts";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useRef } from "react";
import { type MutationInput, mutationOptions } from "../../mutations";
import { type QueryOutput, queryOptions } from "../../queries";
import { CatalogUpdateForm } from "../forms/catalog-update-form";
import {
  PageContent,
  PageDescription,
  PageFooter,
  PageHeader,
  PageTitle,
} from "../page";
import { Button } from "../ui/button";

export function CatalogUpdate({
  id,
  attemptId = "",
  oauthAttemptId = "",
}: {
  id: string;
  attemptId?: string;
  oauthAttemptId?: string;
}) {
  const navigate = useNavigate();
  const connectionQuery = useQuery(queryOptions.connections.inspect(id));
  const catalogQuery = useQuery(queryOptions.catalog.browse());
  const attemptQuery = useQuery(
    queryOptions.catalog.updateAttempt(id, attemptId),
  );
  const oauthPreview = useQuery(
    queryOptions.upstreamOAuth.preview(id, oauthAttemptId),
  );
  const preview = useMutation(mutationOptions.catalog.updatePreview());
  const prepare = useMutation(mutationOptions.catalog.updatePrepare());
  const apply = useMutation(mutationOptions.catalog.updateApply());
  const cancel = useMutation(mutationOptions.catalog.updateCancel());
  const submitted = useRef<MutationInput["catalog"]["updatePrepare"] | null>(
    null,
  );
  const initialConnection = useRef<
    QueryOutput["connections"]["inspect"] | null
  >(null);
  const initialCatalog = useRef<QueryOutput["catalog"]["browse"] | null>(null);
  if (!initialConnection.current && connectionQuery.data) {
    initialConnection.current = connectionQuery.data;
  }
  if (!initialCatalog.current && catalogQuery.data) {
    initialCatalog.current = catalogQuery.data;
  }
  const connection = initialConnection.current;
  const catalog = initialCatalog.current;
  const pin = connection?.catalog?.applied;
  const candidates = (catalog?.providers ?? [])
    .filter((p) => p.available && p.status === "compatible")
    .flatMap((provider) => {
      return provider.setups.map((setup) => {
        return {
          value: JSON.stringify({
            origin: provider.origin,
            providerId: provider.providerId,
            revision: provider.revision,
            digest: provider.digest,
            setupId: setup.id,
          }),
          label: `${provider.name} r${provider.revision} · ${setup.id} · ${provider.origin}/${provider.providerId}`,
          endpoint: setup.endpoint,
          authentication: setup.authentication,
        };
      });
    });
  const preferred =
    candidates.find((candidate) => {
      const selection = JSON.parse(candidate.value);
      return (
        selection.origin === pin?.origin &&
        selection.providerId === pin?.providerId
      );
    }) ?? candidates[0];
  const held = attemptQuery.data;
  const preparedId = prepare.data?.attemptId ?? attemptId;
  const confirmation = prepare.data?.confirmation ?? held?.confirmation;
  const revision = prepare.data?.connectionRevision ?? held?.connectionRevision;
  const pending =
    preview.isPending ||
    prepare.isPending ||
    apply.isPending ||
    cancel.isPending;
  const error =
    connectionQuery.error ??
    catalogQuery.error ??
    attemptQuery.error ??
    preview.error ??
    prepare.error ??
    apply.error ??
    cancel.error ??
    (oauthAttemptId ? oauthPreview.error : null);
  return (
    <PageContent>
      <PageHeader>
        <PageTitle>
          Review provider update — {connection?.name ?? "Connection"}
        </PageTitle>
        <PageDescription>
          Preview, prepare, then explicitly apply one exact Provider Definition
          to this Connection. Account labels are unverified. Provider reference
          text is untrusted setup data.
        </PageDescription>
      </PageHeader>
      {connection && pin && preferred && !attemptId && (
        <CatalogUpdateForm
          id="catalog-update"
          candidates={candidates}
          defaults={{
            candidate: preferred.value,
            name: connection.name,
            account: pin.account,
            resource: pin.resource,
            network: connection.network,
            allowPlaintextCredentials: connection.allowPlaintextCredentials,
            acknowledgeStale: false,
            secret: "",
            oauthSetupJson: "",
          }}
          pending={pending}
          error={error?.message}
          onSubmit={({ candidate, oauthSetupJson, secret, ...settings }) => {
            const value: unknown = JSON.parse(candidate);
            const selection = catalogSelectionSchema
              .extend({ setupId: catalogSelectionSchema.shape.providerId })
              .parse(value);
            const input = {
              ...selection,
              ...settings,
              ...(secret ? { secret } : {}),
              id,
              connectionRevision: connection.revision,
              replaceCredential: !!secret || !!oauthSetupJson.trim(),
            };
            submitted.current = {
              ...input,
              confirmation: "",
              ...(oauthSetupJson.trim()
                ? {
                    oauthSetup: upstreamOAuthSetupSchema.parse(
                      JSON.parse(oauthSetupJson),
                    ),
                  }
                : {}),
            };
            prepare.reset();
            preview.mutate(input);
          }}
        />
      )}
      {preview.data && (
        <section className="min-w-0 space-y-2 rounded border p-3 text-sm">
          <h3 className="font-medium">Reviewed provider update</h3>
          <p className="break-all">
            Connection {preview.data.connectionId} · revision{" "}
            {preview.data.connectionRevision}
          </p>
          <p>
            {preview.data.changes.execution
              ? "Execution changes invalidate Selected/allow and Read-only approvals. Grants, modes and explicit blocks remain."
              : "Display/guidance only: tool approvals remain."}
          </p>
          <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-all text-xs">
            {JSON.stringify(
              {
                applied: preview.data.applied,
                candidate: preview.data.candidate,
                diff: preview.data.diff,
                grants: preview.data.grants,
                affectedApprovals: preview.data.approvals,
              },
              null,
              2,
            )}
          </pre>
        </section>
      )}
      {held && (
        <section className="min-w-0 space-y-2 text-sm">
          <h3 className="font-medium">Pinned update awaiting confirmation</h3>
          <p className="break-all">
            {held.candidate.origin} / {held.candidate.providerId} r
            {held.candidate.revision} · {held.candidate.digest}
          </p>
          <p>
            Account: {held.selection.account} (unverified). Resource:{" "}
            {held.selection.resource}.
          </p>
          <p>Candidate setup remains pending until this apply succeeds.</p>
        </section>
      )}
      {prepare.data?.oauth && (
        <pre className="max-h-52 overflow-auto whitespace-pre-wrap break-all text-xs">
          {JSON.stringify(prepare.data.oauth, null, 2)}
        </pre>
      )}
      {oauthPreview.data && (
        <section className="min-w-0 space-y-2 text-sm">
          <h3>Authorized candidate account</h3>
          <p>
            {oauthPreview.data.account} · scopes{" "}
            {oauthPreview.data.scopes?.join(", ") ?? "Not reported"}
          </p>
          <pre className="max-h-52 overflow-auto whitespace-pre-wrap break-all text-xs">
            {JSON.stringify(oauthPreview.data.binding, null, 2)}
          </pre>
          {oauthPreview.data.requiredScopesMissing && (
            <p role="alert">
              Required scopes are missing. Cancel and authorize again.
            </p>
          )}
        </section>
      )}
      {prepare.data && (
        <p role="status">
          {prepare.data.state === "prepared"
            ? "Candidate validated. Ready for explicit apply."
            : "Candidate authorization required. Consent and registration may have external effects."}
        </p>
      )}
      {error && (attemptId || !connection || !pin || !preferred) && (
        <p role="alert">{error.message}</p>
      )}
      <PageFooter className="flex-wrap">
        <Button
          variant="outline"
          disabled={pending}
          onClick={() => {
            return navigate({
              to: "/connections/$connectionId",
              params: { connectionId: id },
            });
          }}
        >
          Close review
        </Button>
        {!attemptId && (
          <Button type="submit" form="catalog-update" disabled={pending}>
            Review exact update
          </Button>
        )}
        {preview.data && !prepare.data && (
          <Button
            disabled={pending}
            onClick={() => {
              if (submitted.current && preview.data) {
                prepare.mutate({
                  ...submitted.current,
                  confirmation: preview.data.confirmation,
                });
              }
            }}
          >
            Prepare update
          </Button>
        )}
        {prepare.data?.authorization && (
          <Button
            disabled={pending}
            onClick={() => {
              if (prepare.data?.authorization) {
                window.location.assign(
                  prepare.data.authorization.authorizationUrl,
                );
              }
            }}
          >
            Authorize candidate
          </Button>
        )}
        {preparedId && (
          <Button
            variant="outline"
            disabled={pending}
            onClick={() => {
              return cancel.mutate(
                { id, attemptId: preparedId },
                {
                  onSuccess: () => {
                    return navigate({
                      to: "/connections/$connectionId",
                      params: { connectionId: id },
                    });
                  },
                },
              );
            }}
          >
            Cancel prepared update
          </Button>
        )}
        {preparedId &&
          confirmation &&
          revision &&
          (!prepare.data?.authorization ||
            (oauthAttemptId &&
              oauthPreview.data &&
              !oauthPreview.data.requiredScopesMissing)) && (
            <Button
              disabled={pending}
              onClick={() => {
                return apply.mutate(
                  {
                    id,
                    connectionRevision: revision,
                    attemptId: preparedId,
                    confirmation,
                    acknowledgeStale:
                      submitted.current?.acknowledgeStale ??
                      held?.selection.acknowledgeStale ??
                      false,
                    confirmUnverifiedAccount: true,
                    ...(oauthAttemptId ? { oauthAttemptId } : {}),
                  },
                  {
                    onSuccess: () => {
                      return navigate({
                        to: "/connections/$connectionId",
                        params: { connectionId: id },
                      });
                    },
                  },
                );
              }}
            >
              Confirm and apply update
            </Button>
          )}
      </PageFooter>
    </PageContent>
  );
}
