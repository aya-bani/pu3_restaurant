import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { getStaffContext } from "@/lib/staff.functions";

export const STAFF_CONTEXT_KEY = ["staff-context"] as const;

/** Who is signed in and what they may open. For menus only: each page checks again. */
export function useStaffContext() {
  const load = useServerFn(getStaffContext);
  return useQuery({
    queryKey: STAFF_CONTEXT_KEY,
    queryFn: () => load(),
    staleTime: 30_000,
  });
}
