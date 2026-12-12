import { queryOptions } from "@tanstack/react-query";
import { readAccount } from "./functions";
export const accountQuery = queryOptions({
  queryKey: ["account"],
  queryFn: () => readAccount(),
  staleTime: 0,
  retry: 1,
});
