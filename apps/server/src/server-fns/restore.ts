import { restoreReviewSchema } from "@patchbay/contracts";
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { result } from "./result";

export const review = createServerFn({ method: "POST" })
  .validator(restoreReviewSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.ownerAuth.assertBrowserMutation(getRequest().headers);
      const authority = await context.ownerAuth.authorize(getRequest().headers);
      const { kind, ...input } = data;
      if (kind === "catalog") {
        return context.installation.catalog.reviewRestore(
          authority,
          input,
          context.peer,
        );
      }
      return context.installation.restore[kind](authority, input, context.peer);
    });
  });
