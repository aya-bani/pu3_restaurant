import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { orderQueueItems, type ModuleQueue } from "@/lib/operations";
import { canAccess, type StaffAccess } from "@/lib/permissions";
import { getFoodOrderTodos } from "@/lib/staff-orders.functions";

export const ORDER_TODOS_KEY = ["food-order-todos"] as const;

/**
 * The Delivery + Takeaway module's queues for Operations Home, or null when this person
 * can't see orders. The server checks orders.read / .manage again before counting.
 */
export function useOrderQueue(access: StaffAccess | undefined): ModuleQueue | null {
  const allowed = access != null && canAccess(access, ["orders.read", "orders.manage"]);
  const load = useServerFn(getFoodOrderTodos);
  const query = useQuery({
    queryKey: ORDER_TODOS_KEY,
    queryFn: () => load(),
    enabled: allowed,
    refetchInterval: 30_000,
  });
  if (!allowed) return null;
  const base = {
    id: "orders",
    title: "Delivery & Takeaway",
    open: { label: "Open Orders", link: { to: "/admin/orders", search: { view: "today" } } },
  } as const;
  if (query.data?.allowed) {
    return { ...base, status: "ready", items: orderQueueItems(query.data) };
  }
  return { ...base, status: query.isPending ? "loading" : "error", items: [] };
}
