import type { dataTagSymbol } from "@tanstack/react-query";
import * as accessGroups from "./access-groups";
import * as connections from "./connections";
import { status } from "./installation";
import * as management from "./management";
import { current } from "./owner";

export const queryOptions = {
  accessGroups,
  connections,
  management,
  installation: { status },
  owner: { current },
};
export type QueryInput = {
  accessGroups: {
    list: Parameters<typeof accessGroups.list>;
    inspect: Parameters<typeof accessGroups.inspect>;
  };
  management: { list: Parameters<typeof management.list> };
  connections: {
    list: Parameters<typeof connections.list>;
    inspect: Parameters<typeof connections.inspect>;
  };
  installation: { status: Parameters<typeof status> };
  owner: { current: Parameters<typeof current> };
};
export type QueryOutput = {
  accessGroups: {
    list: ReturnType<
      typeof accessGroups.list
    >["queryKey"][typeof dataTagSymbol];
    inspect: ReturnType<
      typeof accessGroups.inspect
    >["queryKey"][typeof dataTagSymbol];
  };
  management: {
    list: ReturnType<typeof management.list>["queryKey"][typeof dataTagSymbol];
  };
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
