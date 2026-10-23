import type { dataTagSymbol } from "@tanstack/react-query";
import * as connections from "./connections";
import { status } from "./installation";
import { current } from "./owner";

export const queryOptions = {
  connections,
  installation: { status },
  owner: { current },
};
export type QueryInput = {
  connections: {
    list: Parameters<typeof connections.list>;
    inspect: Parameters<typeof connections.inspect>;
  };
  installation: { status: Parameters<typeof status> };
  owner: { current: Parameters<typeof current> };
};
export type QueryOutput = {
  connections: {
    list: ReturnType<typeof connections.list>["queryKey"][typeof dataTagSymbol];
    inspect: ReturnType<
      typeof connections.inspect
    >["queryKey"][typeof dataTagSymbol];
  };
  owner: {
    current: ReturnType<typeof current>["queryKey"][typeof dataTagSymbol];
  };
  installation: {
    status: ReturnType<typeof status>["queryKey"][typeof dataTagSymbol];
  };
};
