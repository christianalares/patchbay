import { createFileRoute } from "@tanstack/react-router";
import {
  loadOperatorConfirmation,
  OperatorConfirmation,
  OperatorConfirmationError,
} from "../../../../components/identity/operator-confirmation";

export const Route = createFileRoute("/_public/recovery/confirm/")({
  beforeLoad: ({ context }) => {
    return loadOperatorConfirmation(context.queryClient, "recovery");
  },
  errorComponent: OperatorConfirmationError,
  component: RecoveryConfirmation,
});

function RecoveryConfirmation() {
  const { account } = Route.useRouteContext();
  return <OperatorConfirmation purpose="recovery" account={account} />;
}
