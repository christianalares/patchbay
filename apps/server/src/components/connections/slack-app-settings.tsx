import { useMutation, useSuspenseQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { mutationOptions } from "../../mutations";
import { queryOptions } from "../../queries";
import { OAuthAppForm } from "../forms/oauth-app-form";
import { Button } from "../ui/button";
import { Card, CardContent } from "../ui/card";

export function SlackAppSettings() {
  const app = useSuspenseQuery(queryOptions.connections.slackApp());
  const save = useMutation(mutationOptions.connections.saveSlackApp());
  const draft = useRef({
    clientId: app.data?.clientId ?? "",
    revision: app.data?.revision ?? 0,
  });
  const [formVersion, setFormVersion] = useState(0);
  return (
    <Card>
      <CardContent className="space-y-4">
        <h2 className="text-xl font-semibold">App registration</h2>
        <p className="text-sm text-muted-foreground">
          Save the Slack app registration once for this installation. New
          workspace Connections reuse it and receive their own user grants.
          Existing Connections keep their authorized app until explicitly
          reconfigured.
        </p>
        <OAuthAppForm
          key={formVersion}
          id="installation-slack-app"
          providerName="Slack"
          publicClient
          clientId={draft.current.clientId}
          pending={save.isPending}
          error={save.error?.message}
          onSubmit={(fields) => {
            save.mutate(
              { clientId: fields.clientId, revision: draft.current.revision },
              {
                onSuccess: (saved) => {
                  draft.current = saved;
                  setFormVersion((version) => version + 1);
                },
              },
            );
          }}
        />
        <Button
          type="submit"
          form="installation-slack-app"
          disabled={save.isPending}
        >
          {save.isPending ? "Saving…" : "Save Slack app"}
        </Button>
        {save.isSuccess && (
          <p role="status">Slack app saved for new workspace Connections.</p>
        )}
      </CardContent>
    </Card>
  );
}
