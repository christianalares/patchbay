import { queryOptions as createQueryOptions } from "@tanstack/react-query";
import { serverFns } from "../server-fns";

export function status() {
  return createQueryOptions({
    queryKey: ["installation", "status"],
    queryFn: () => serverFns.installation.status(),
  });
}
