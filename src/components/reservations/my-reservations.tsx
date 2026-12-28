import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { CalendarPlus } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  effectiveStatus,
  formatDateShort,
  formatTime12,
  sgInstant,
  type CustomerReservation,
} from "@/lib/reservations";
import { getMyReservations } from "@/lib/reservations.functions";
import { MY_RESERVATIONS_KEY } from "./access";
import { ReservationDetails } from "./reservation-details";
import { ReservationStatusBadge } from "./status-badge";

const OPEN = new Set([
  "CONFIRMED",
  "AWAITING_DEPOSIT",
  "DEPOSIT_SUBMITTED",
  "PENDING_REVIEW",
  "LARGE_PARTY_INQUIRY",
]);

/** Upcoming open bookings first (soonest first), then everything else (latest first). */
export function sortMyReservations(list: readonly CustomerReservation[], now: number) {
  const upcoming = (r: CustomerReservation) =>
    OPEN.has(effectiveStatus(r, now)) && sgInstant(r.date, r.startTime) > now;
  const at = (r: CustomerReservation) => sgInstant(r.date, r.startTime);
  return [
    ...list.filter(upcoming).sort((a, b) => at(a) - at(b)),
    ...list.filter((r) => !upcoming(r)).sort((a, b) => at(b) - at(a)),
  ];
}

/** The signed-in customer's own bookings (the database returns only theirs). */
export function MyReservations() {
  const load = useServerFn(getMyReservations);
  const query = useQuery({ queryKey: MY_RESERVATIONS_KEY, queryFn: () => load() });
  const [open, setOpen] = useState<CustomerReservation | null>(null);
  const now = Date.now();
  const list = sortMyReservations(query.data ?? [], now);

  return (
    <section aria-labelledby="reservations-heading">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="reservations-heading" className="text-xl font-semibold">
            Reservations
          </h2>
          <p className="text-sm text-muted-foreground">Your table bookings at PU3.</p>
        </div>
        <Button asChild>
          <Link to="/reserve">
            <CalendarPlus className="size-4" aria-hidden="true" />
            Reserve a table
          </Link>
        </Button>
      </div>
      {query.isPending && (
        <p className="mt-4 text-sm text-muted-foreground">Loading reservations…</p>
      )}
      {query.isError && (
        <p className="mt-4 text-sm text-destructive">
          Your reservations didn't load.{" "}
          <button type="button" className="underline" onClick={() => query.refetch()}>
            Try again
          </button>
        </p>
      )}
      {query.data && list.length === 0 && (
        <p className="mt-4 rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
          No reservations yet.
        </p>
      )}
      {list.length > 0 && (
        <ul className="mt-4 divide-y divide-border rounded-xl border border-border bg-card">
          {list.map((r) => (
            <li key={r.reference} className="flex flex-wrap items-center gap-3 p-4">
              <div className="min-w-0 flex-1">
                <p className="font-semibold">
                  {formatDateShort(r.date)} · {formatTime12(r.startTime)}
                </p>
                <p className="text-sm text-muted-foreground">
                  {r.pax} {r.pax === 1 ? "guest" : "guests"} ·{" "}
                  <span className="font-mono">{r.reference}</span>
                </p>
              </div>
              <ReservationStatusBadge status={effectiveStatus(r, now)} />
              <Button variant="outline" size="sm" className="h-10" onClick={() => setOpen(r)}>
                View details
              </Button>
            </li>
          ))}
        </ul>
      )}
      <Dialog open={open !== null} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto p-0 sm:max-w-2xl">
          <DialogHeader className="sr-only">
            <DialogTitle>Reservation {open?.reference}</DialogTitle>
            <DialogDescription>Details of your reservation</DialogDescription>
          </DialogHeader>
          {open && <ReservationDetails initial={open} access={{ kind: "mine" }} />}
        </DialogContent>
      </Dialog>
    </section>
  );
}
