import type {
  slackLoginApproveSchema,
  slackLoginIdSchema,
  slackLoginSelectSchema,
} from "@patchbay/contracts";
import { mutationOptions } from "@tanstack/react-query";
import { unwrapOwnerResult } from "../lib/owner-client";
import { queryOptions } from "../queries";
import { serverFns } from "../server-fns";

const headers = { "X-Patchbay-Request": "1" };
export function approve() {
  return mutationOptions({
    mutationFn: async (input: typeof slackLoginApproveSchema._input) => {
      const result = await serverFns.slackLogin.approve({
        data: input,
        headers,
      });
      return unwrapOwnerResult(result);
    },
    onSuccess: (data, _input, _result, context) => {
      context.client.setQueryData(
        queryOptions.slackLogin.status(data.attemptId).queryKey,
        data,
      );
    },
  });
}
export function select() {
  return mutationOptions({
    mutationFn: async (input: typeof slackLoginSelectSchema._input) => {
      const result = await serverFns.slackLogin.select({
        data: input,
        headers,
      });
      return unwrapOwnerResult(result);
    },
    onSuccess: (data, _input, _result, context) => {
      context.client.setQueryData(
        queryOptions.slackLogin.status(data.attemptId).queryKey,
        data,
      );
    },
  });
}
export function cancel() {
  return mutationOptions({
    mutationFn: async (input: typeof slackLoginIdSchema._input) => {
      const result = await serverFns.slackLogin.cancel({
        data: input,
        headers,
      });
      return unwrapOwnerResult(result);
    },
    onSuccess: (data, _input, _result, context) => {
      context.client.setQueryData(
        queryOptions.slackLogin.status(data.attemptId).queryKey,
        data,
      );
    },
  });
}
