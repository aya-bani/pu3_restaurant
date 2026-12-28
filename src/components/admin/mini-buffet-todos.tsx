import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { miniQueueItems, type ModuleQueue } from "@/lib/operations";
import { canAccess, type StaffAccess } from "@/lib/permissions";
import { getMiniOrderTodos } from "@/lib/staff-mini-buffet.functions";

export const MINI_TODOS_KEY = ["mini-buffet-todos"] as const;

/** The Mini Buffet module's queues for Operations Home, or null without orders access. */
export function useMiniBuffetQueue(access: StaffAccess | undefined): ModuleQueue | null {
  const allowed = access != null && canAccess(access, ["orders.read", "orders.manage"]);
  const load = useServerFn(getMiniOrderTodos);
  const query = useQuery({
    queryKey: MINI_TODOS_KEY,
    queryFn: () => load(),
    enabled: allowed,
    refetchInterval: 30_000,
  });
  if (!allowed) return null;
  const base = {
    id: "miniBuffet",
    title: "Mini Buffet",
    open: {
      label: "Open Mini Buffet",
      link: { to: "/admin/mini-buffet", search: { view: "upcoming" } },
    },
  } as const;
  if (query.data?.allowed) {
    return { ...base, status: "ready", items: miniQueueItems(query.data) };
  }
  return { ...base, status: query.isPending ? "loading" : "error", items: [] };
}
