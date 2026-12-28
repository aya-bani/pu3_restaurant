import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { cateringQueueItems, type ModuleQueue } from "@/lib/operations";
import { canAccess, type StaffAccess } from "@/lib/permissions";
import { getCateringTodos } from "@/lib/staff-catering.functions";

export const CATERING_TODOS_KEY = ["catering-todos"] as const;

/** The Catering module's queues for Operations Home, or null without catering access. */
export function useCateringQueue(access: StaffAccess | undefined): ModuleQueue | null {
  const allowed = access != null && canAccess(access, ["catering.read", "catering.manage"]);
  const load = useServerFn(getCateringTodos);
  const query = useQuery({
    queryKey: CATERING_TODOS_KEY,
    queryFn: () => load(),
    enabled: allowed,
    refetchInterval: 30_000,
  });
  if (!allowed) return null;
  const base = {
    id: "catering",
    title: "Catering",
    open: {
      label: "Open Catering",
      link: { to: "/admin/catering", search: { view: "new" } },
    },
  } as const;
  if (query.data?.allowed) {
    return { ...base, status: "ready", items: cateringQueueItems(query.data) };
  }
  return { ...base, status: query.isPending ? "loading" : "error", items: [] };
}
