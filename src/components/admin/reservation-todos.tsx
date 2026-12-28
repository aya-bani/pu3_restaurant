import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { reservationQueueItems, type ModuleQueue } from "@/lib/operations";
import { canAccess, type StaffAccess } from "@/lib/permissions";
import { getReservationTodos } from "@/lib/staff-reservations.functions";

export const RESERVATION_TODOS_KEY = ["reservation-todos"] as const;

/**
 * The Reservations module's queues for Operations Home, or null when this person can't see
 * reservations. The server checks reservations.read / .manage again before counting.
 */
export function useReservationQueue(access: StaffAccess | undefined): ModuleQueue | null {
  const allowed = access != null && canAccess(access, ["reservations.read", "reservations.manage"]);
  const load = useServerFn(getReservationTodos);
  const query = useQuery({
    queryKey: RESERVATION_TODOS_KEY,
    queryFn: () => load(),
    enabled: allowed,
    refetchInterval: 30_000,
  });
  if (!allowed) return null;
  const base = {
    id: "reservations",
    title: "Reservations",
    open: {
      label: "Open Reservations",
      link: { to: "/admin/reservations", search: { view: "upcoming" } },
    },
  } as const;
  if (query.data?.allowed) {
    return { ...base, status: "ready", items: reservationQueueItems(query.data) };
  }
  // Refused by the server, or failed: say so rather than claiming nothing is waiting.
  return { ...base, status: query.isPending ? "loading" : "error", items: [] };
}
