import type { dataTagSymbol } from "@tanstack/react-query";
import { status } from "./installation";
import { current } from "./owner";

export const queryOptions = { installation: { status }, owner: { current } };
export type QueryInput = {
  installation: { status: Parameters<typeof status> };
  owner: { current: Parameters<typeof current> };
};
export type QueryOutput = {
  owner: {
    current: ReturnType<typeof current>["queryKey"][typeof dataTagSymbol];
  };
  installation: {
    status: ReturnType<typeof status>["queryKey"][typeof dataTagSymbol];
  };
};
