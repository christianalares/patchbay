import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { mutationOptions } from "../../mutations";
import type { QueryOutput } from "../../queries";
import { OpenapiImportForm } from "../forms/openapi-import-form";
import {
  PageContent,
  PageDescription,
  PageFooter,
  PageHeader,
  PageTitle,
} from "../page";
import { Button } from "../ui/button";
export function OpenapiImporter({
  connection,
}: {
  connection: QueryOutput["connections"]["list"][number];
}) {
  const navigate = useNavigate();
  const importMutation = useMutation(
    mutationOptions.connections.importOpenapi(),
  );
  return (
    <PageContent>
      <PageHeader>
        <PageTitle>Import OpenAPI for {connection.name}</PageTitle>
        <PageDescription>
          The description uses this Connection's saved target and credential
          profile. No operation is invoked during import.
        </PageDescription>
      </PageHeader>
      <OpenapiImportForm
        id="openapi-import"
        defaults={{ document: "" }}
        pending={importMutation.isPending}
        error={importMutation.error?.message}
        onSubmit={({ document }) => {
          importMutation.mutate(
            { id: connection.id, revision: connection.revision, document },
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
          disabled={importMutation.isPending}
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
          form="openapi-import"
          type="submit"
          disabled={importMutation.isPending}
        >
          {importMutation.isPending ? "Applying…" : "Apply description"}
        </Button>
      </PageFooter>
    </PageContent>
  );
}
