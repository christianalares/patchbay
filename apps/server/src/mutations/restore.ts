import type { restoreReviewSchema } from "@patchbay/contracts";
import { mutationOptions } from "@tanstack/react-query";
import { unwrapOwnerResult } from "../lib/owner-client";
import { queryOptions } from "../queries";
import { serverFns } from "../server-fns";

export function review() {
  return mutationOptions({
    gcTime: 0,
    mutationFn: async (input: typeof restoreReviewSchema._input) => {
      const result = await serverFns.restore.review({
        data: input,
        headers: { "X-Patchbay-Request": "1" },
      });
      return unwrapOwnerResult(result);
    },
    onSuccess: async (_data, _input, _result, context) => {
      await context.client.invalidateQueries(queryOptions.backup.status());
    },
  });
}
