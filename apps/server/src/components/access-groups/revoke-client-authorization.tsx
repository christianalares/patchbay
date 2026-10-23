import { useMutation } from "@tanstack/react-query";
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

export function RevokeClientAuthorization({
  id,
  authorization,
}: {
  id: string;
  authorization: QueryOutput["accessGroups"]["authorizations"][number];
}) {
  const revokeAuthorizationMutation = useMutation(
    mutationOptions.accessGroups.revokeAuthorization(),
  );
  return (
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>Revoke Client Authorization?</AlertDialogTitle>
        <AlertDialogDescription>
          This ends only this authorization's access and refresh family. Other
          authorizations remain usable. Work already sent upstream may finish.
          Remembered enrollment or the Enrollment Password can authorize a new
          client after explicit consent.
        </AlertDialogDescription>
      </AlertDialogHeader>
      <dl className="space-y-1 break-all text-sm">
        <dt className="text-muted-foreground">
          Client label (not verified identity)
        </dt>
        <dd>{authorization.label}</dd>
        <dt className="text-muted-foreground">Client Authorization ID</dt>
        <dd>{authorization.id}</dd>
        <dt className="text-muted-foreground">Client ID</dt>
        <dd>{authorization.clientId}</dd>
        <dt className="text-muted-foreground">Access Group ID</dt>
        <dd>{id}</dd>
      </dl>
      {revokeAuthorizationMutation.error && (
        <p role="alert">
          {revokeAuthorizationMutation.error.message} The selected authorization
          stays available here. Check the installation and retry, or cancel to
          refresh its authorization list.
        </p>
      )}
      <AlertDialogFooter>
        <AlertDialogCancel disabled={revokeAuthorizationMutation.isPending}>
          Cancel
        </AlertDialogCancel>
        <AlertDialogAction
          variant="destructive"
          disabled={revokeAuthorizationMutation.isPending}
          onClick={() => {
            revokeAuthorizationMutation.mutate(
              { id, authorizationId: authorization.id },
              { onSuccess: () => alerts.popModal() },
            );
          }}
        >
          {revokeAuthorizationMutation.isPending
            ? "Revoking…"
            : "Confirm revocation"}
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  );
}
