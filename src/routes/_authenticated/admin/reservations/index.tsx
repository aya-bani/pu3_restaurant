import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { NoPermission, PageHeading } from "@/components/admin/admin-shell";
import { RESERVATION_TODOS_KEY } from "@/components/admin/reservation-todos";
import { ReservationStatusBadge } from "@/components/reservations/status-badge";
import { useNow } from "@/components/reservations/use-now";
import { Button } from "@/components/ui/button";
import { formatSgPhone } from "@/lib/account";
import { formatDateShort, formatDateTime, formatTime12 } from "@/lib/reservations";
import { getReservationList, getReservationTodos } from "@/lib/staff-reservations.functions";
import {
  RESERVATION_VIEW_IDS,
  RESERVATION_VIEWS,
  staffDepositLabel,
  staffHoldState,
  type ReservationView,
} from "@/lib/staff-reservations";
import { cn } from "@/lib/utils";

const searchSchema = z.object({
  view: z.enum(RESERVATION_VIEW_IDS).optional().catch(undefined),
});

export const Route = createFileRoute("/_authenticated/admin/reservations/")({
  validateSearch: searchSchema,
  head: () => ({
    meta: [
      { title: "Reservations — PU3 Operations System" },
      { name: "description", content: "Table reservations for PU3 Restaurant staff." },
      { property: "og:title", content: "Reservations — PU3 Operations System" },
      { property: "og:description", content: "Table reservations for PU3 Restaurant staff." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ReservationsPage,
});

const EMPTY: Record<ReservationView, string> = {
  review: "No booking requests are waiting for review.",
  deposits: "No deposit proofs are waiting to be checked.",
  large: "No large-party inquiries.",
  today: "No bookings today.",
  upcoming: "No upcoming bookings.",
  confirmed: "No upcoming confirmed bookings.",
  closed: "Nothing cancelled, rejected or expired yet.",
};

function ReservationsPage() {
  const { view = "review" } = Route.useSearch();
  const load = useServerFn(getReservationList);
  const loadCounts = useServerFn(getReservationTodos);
  const query = useQuery({
    queryKey: ["admin-reservations", view],
    queryFn: () => load({ data: { view } }),
    refetchInterval: 30_000,
  });
  const counts = useQuery({
    queryKey: RESERVATION_TODOS_KEY,
    queryFn: () => loadCounts(),
    refetchInterval: 30_000,
  });
  const now = useNow(true, 30_000);
  const data = query.data;
  const c = counts.data?.allowed ? counts.data : null;
  const badge: Partial<Record<ReservationView, number>> = c
    ? { review: c.review, deposits: c.deposits, large: c.large }
    : {};

  if (data && !data.allowed) return <NoPermission what="reservations" />;

  return (
    <div>
      <PageHeading
        title="Reservations"
        description={
          data?.allowed && !data.canManage
            ? "You can view reservations. Approving, rejecting and verifying need “Manage reservations”."
            : "Requests and deposit proofs that need someone come first."
        }
      />
      <nav aria-label="Reservation views" className="-mx-4 mb-4 overflow-x-auto px-4">
        <ul className="flex gap-1.5">
          {RESERVATION_VIEWS.map((v) => (
            <li key={v.id} className="shrink-0">
              <Link
                to="/admin/reservations"
                search={{ view: v.id }}
                className={cn(
                  "inline-flex items-center gap-1.5 min-h-9 rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden",
                  view === v.id
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-card text-muted-foreground hover:border-primary/50 hover:text-foreground",
                )}
                aria-current={view === v.id ? "page" : undefined}
              >
                {v.label}
                {badge[v.id] ? (
                  <span
                    className={cn(
                      "rounded-full px-1.5 text-xs font-bold",
                      view === v.id
                        ? "bg-brass text-brass-foreground"
                        : "bg-brass/30 text-brass-foreground",
                    )}
                  >
                    {badge[v.id]}
                  </span>
                ) : null}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      {query.isPending && <p className="text-muted-foreground">Loading reservations…</p>}
      {query.isError && !data && (
        <div>
          <p className="text-destructive">Reservations didn't load.</p>
          <Button className="mt-3" onClick={() => query.refetch()}>
            Try again
          </Button>
        </div>
      )}
      {data?.allowed && data.reservations.length === 0 && (
        <p className="rounded-xl border border-dashed border-border bg-card p-10 text-center text-muted-foreground">
          {EMPTY[view]}
        </p>
      )}
      {data?.allowed && data.reservations.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full min-w-[56rem] text-sm">
            <thead className="border-b border-border bg-muted/70 text-left text-xs text-muted-foreground [&_th]:py-3 [&_th]:font-semibold">
              <tr>
                <th className="p-3">Reference</th>
                <th className="p-3">Guest</th>
                <th className="p-3">When</th>
                <th className="p-3 text-right">Pax</th>
                <th className="p-3">Status</th>
                <th className="p-3">Deposit</th>
                <th className="p-3">Preorder</th>
                <th className="p-3">Hold</th>
                <th className="p-3">Created</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {data.reservations.map((r) => {
                const hold = staffHoldState(r, now);
                return (
                  <tr key={r.id} className="align-top hover:bg-accent/40">
                    <td className="p-3">
                      <Link
                        to="/admin/reservations/$reservationId"
                        params={{ reservationId: r.id }}
                        className="font-mono font-semibold whitespace-nowrap text-primary underline-offset-4 hover:underline"
                      >
                        {r.reference}
                      </Link>
                    </td>
                    <td className="p-3">
                      <span className="block font-medium">{r.name}</span>
                      <span className="block text-xs text-muted-foreground">
                        {r.mobile ? formatSgPhone(r.mobile) : "—"}
                        {r.isLinkedCustomer ? " · account" : " · guest"}
                      </span>
                    </td>
                    <td className="p-3 whitespace-nowrap">
                      {formatDateShort(r.date)}
                      <span className="block text-xs text-muted-foreground">
                        {formatTime12(r.startTime)}–{formatTime12(r.endTime)}
                      </span>
                    </td>
                    <td className="p-3 text-right font-semibold tabular-nums">{r.pax}</td>
                    <td className="p-3">
                      <ReservationStatusBadge status={r.status} />
                    </td>
                    <td className="p-3 text-xs">
                      {r.requiresDeposit ? staffDepositLabel(r) : "—"}
                    </td>
                    <td className="p-3 text-xs">{r.requiresPreorder ? "Required" : "—"}</td>
                    <td className="p-3 text-xs">
                      {hold ? (
                        <span
                          className={
                            hold.held ? "text-foreground" : "font-semibold text-destructive"
                          }
                        >
                          {hold.label}
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="p-3 text-xs whitespace-nowrap text-muted-foreground">
                      {formatDateTime(r.createdAt)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
