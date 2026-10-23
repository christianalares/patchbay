import type { dataTagSymbol } from "@tanstack/react-query";
import { status } from "./installation";

export const queryOptions = { installation: { status } };
export type QueryInput = {
  installation: { status: Parameters<typeof status> };
};
export type QueryOutput = {
  installation: {
    status: ReturnType<typeof status>["queryKey"][typeof dataTagSymbol];
  };
};
