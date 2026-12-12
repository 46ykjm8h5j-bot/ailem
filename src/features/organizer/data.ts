import { queryOptions, infiniteQueryOptions } from "@tanstack/react-query";
import { readOrganizer, readShell, type ReadOrganizerInput } from "./functions";

// Real screens import only this source. Demo keeps its isolated sampleData-based screens.
export const shellQuery = queryOptions({
  queryKey: ["account", "shell"],
  queryFn: () => readShell(),
  staleTime: 30000,
  retry: 1,
});

export type ReadInput = ReadOrganizerInput;

export const organizerQuery = (input: Omit<ReadInput, "offset">, userId: string) =>
  infiniteQueryOptions({
    queryKey: ["organizer", userId, input],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => readOrganizer({ ...input, offset: pageParam }),
    getNextPageParam: (last, pages) =>
      last.more
        ? pages.length * (input.section === "calendar" ? 50 : (input.take ?? 50))
        : undefined,
    staleTime: 30000,
    retry: 1,
  });

export type OrganizerPage = Awaited<ReturnType<typeof readOrganizer>>;
export type LoadedEvent = OrganizerPage["events"][number];
export type TaskRow = OrganizerPage["tasks"][number];
export type ListRow = OrganizerPage["lists"][number];
export type ItemRow = OrganizerPage["items"][number];
