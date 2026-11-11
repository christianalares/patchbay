import { slackLoginApproveSchema } from "@patchbay/contracts";
import { createFileRoute } from "@tanstack/react-router";
import { SlackLocalLogin } from "../../../../components/connections/slack-local-login";

export const Route = createFileRoute("/_protected/connections/slack-login/")({
  validateSearch: slackLoginApproveSchema.pick({
    attemptId: true,
    challenge: true,
    id: true,
  }),
  component: Screen,
});
function Screen() {
  const search = Route.useSearch();
  return (
    <main>
      <SlackLocalLogin {...search} />
    </main>
  );
}
