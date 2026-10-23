import type { dataTagSymbol } from "@tanstack/react-query";
import * as accessGroups from "./access-groups";
import * as connections from "./connections";
import * as consumer from "./consumer";
import { status } from "./installation";
import * as management from "./management";
import { current } from "./owner";
import * as toolPolicies from "./tool-policies";

export const queryOptions = {
  consumer,
  toolPolicies,
  accessGroups,
  connections,
  management,
  installation: { status },
  owner: { current },
};
export type QueryInput = {
  toolPolicies: { inventory: Parameters<typeof toolPolicies.inventory> };
  consumer: { registrations: Parameters<typeof consumer.registrations> };
  accessGroups: {
    list: Parameters<typeof accessGroups.list>;
    inspect: Parameters<typeof accessGroups.inspect>;
    authorizations: Parameters<typeof accessGroups.authorizations>;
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
  toolPolicies: {
    inventory: ReturnType<
      typeof toolPolicies.inventory
    >["queryKey"][typeof dataTagSymbol];
  };
  consumer: {
    registrations: ReturnType<
      typeof consumer.registrations
    >["queryKey"][typeof dataTagSymbol];
  };
  accessGroups: {
    authorizations: ReturnType<
      typeof accessGroups.authorizations
    >["queryKey"][typeof dataTagSymbol];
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
