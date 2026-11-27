import { useMutation } from "@tanstack/react-query";
import type { ConnectionWorkspace } from "../../lib/connection-workspace";
import { mutationOptions } from "../../mutations";
import { alerts } from "../../overlays";
import type { QueryOutput } from "../../queries";
import {
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../ui/alert-dialog";

export function RevokeBotToken({
  scope,
  botId,
  token,
}: {
  scope: ConnectionWorkspace;
  botId: string;
  token: Pick<QueryOutput["bots"]["inspect"]["tokens"][number], "id" | "name">;
}) {
  const revokeMutation = useMutation(mutationOptions.bots.revoke(scope));
  return (
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>Revoke Bot token?</AlertDialogTitle>
        <AlertDialogDescription>
          {token.name} will stop working immediately. Work already sent to a
          provider can finish.
        </AlertDialogDescription>
      </AlertDialogHeader>
      {revokeMutation.error && (
        <p role="alert">{revokeMutation.error.message}</p>
      )}
      <AlertDialogFooter>
        <AlertDialogCancel disabled={revokeMutation.isPending}>
          Cancel
        </AlertDialogCancel>
        <AlertDialogAction
          variant="destructive"
          disabled={revokeMutation.isPending}
          onClick={() => {
            revokeMutation.mutate(
              { botId, tokenId: token.id },
              { onSuccess: () => alerts.popModal() },
            );
          }}
        >
          {revokeMutation.isPending ? "Revoking…" : "Confirm revocation"}
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  );
}
