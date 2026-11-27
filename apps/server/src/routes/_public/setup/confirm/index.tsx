import { createFileRoute } from "@tanstack/react-router";
import {
  loadOperatorConfirmation,
  OperatorConfirmation,
  OperatorConfirmationError,
} from "../../../../components/identity/operator-confirmation";

export const Route = createFileRoute("/_public/setup/confirm/")({
  beforeLoad: ({ context }) => {
    return loadOperatorConfirmation(context.queryClient, "setup");
  },
  errorComponent: OperatorConfirmationError,
  component: SetupConfirmation,
});

function SetupConfirmation() {
  const { account } = Route.useRouteContext();
  return <OperatorConfirmation purpose="setup" account={account} />;
}
