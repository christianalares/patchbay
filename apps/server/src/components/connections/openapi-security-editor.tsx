import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { mutationOptions } from "../../mutations";
import type { QueryOutput } from "../../queries";
import { OpenapiSecurityForm } from "../forms/openapi-security-form";
import {
  PageContent,
  PageDescription,
  PageFooter,
  PageHeader,
  PageTitle,
} from "../page";
import { Button } from "../ui/button";
export function OpenapiSecurityEditor({
  connection,
  operationKey,
}: {
  connection: QueryOutput["connections"]["list"][number];
  operationKey: string;
}) {
  const navigate = useNavigate();
  const editMutation = useMutation(mutationOptions.connections.edit());
  return (
    <PageContent>
      <PageHeader>
        <PageTitle>Operation security</PageTitle>
        <PageDescription className="break-all">{operationKey}</PageDescription>
      </PageHeader>
      <OpenapiSecurityForm
        id="openapi-security"
        defaults={{
          operationKey,
          scheme:
            connection.securitySelections[operationKey] ??
            connection.securityScheme,
        }}
        pending={editMutation.isPending}
        error={editMutation.error?.message}
        onSubmit={({ operationKey, scheme }) => {
          editMutation.mutate(
            {
              id: connection.id,
              revision: connection.revision,
              adapter: connection.adapter,
              name: connection.name,
              providerName: connection.providerName,
              endpoint: connection.endpoint,
              network: connection.network,
              protocolVersion: connection.protocolVersion,
              allowPlaintextCredentials: connection.allowPlaintextCredentials,
              securityScheme: connection.securityScheme,
              securitySelections: {
                ...connection.securitySelections,
                [operationKey]: scheme,
              },
              credential:
                connection.credential.type === "header"
                  ? {
                      type: "header",
                      headerName: connection.credential.headerName ?? "",
                    }
                  : { type: connection.credential.type },
            },
            {
              onSuccess: () => {
                return navigate({
                  to: "/connections/$connectionId",
                  params: { connectionId: connection.id },
                });
              },
            },
          );
        }}
      />
      <PageFooter>
        <Button
          variant="outline"
          disabled={editMutation.isPending}
          onClick={() => {
            return navigate({
              to: "/connections/$connectionId",
              params: { connectionId: connection.id },
            });
          }}
        >
          Cancel
        </Button>
        <Button
          type="submit"
          form="openapi-security"
          disabled={editMutation.isPending}
        >
          Save operation security
        </Button>
      </PageFooter>
    </PageContent>
  );
}
