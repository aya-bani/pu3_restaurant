import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { ChefHat } from "lucide-react";

import { Button } from "@/components/ui/button";
import { formatCents, sortMyCateringOrders } from "@/lib/catering";
import { getMyCateringOrders } from "@/lib/catering.functions";
import { formatDateShort, formatTime12 } from "@/lib/reservations";
import { CateringPaymentBadge, CateringStatusBadge } from "./status-badge";

export const MY_CATERING_KEY = ["my-catering-orders"] as const;

/** The signed-in customer's own catering requests (the database returns only theirs). */
export function MyCatering() {
  const load = useServerFn(getMyCateringOrders);
  const query = useQuery({ queryKey: MY_CATERING_KEY, queryFn: () => load() });
  const list = sortMyCateringOrders(query.data ?? []);

  return (
    <section aria-labelledby="catering-heading">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="catering-heading" className="text-xl font-semibold">
            Catering
          </h2>
          <p className="text-sm text-muted-foreground">Your catering requests.</p>
        </div>
        <Button asChild>
          <Link to="/catering">
            <ChefHat className="size-4" aria-hidden="true" />
            Request catering
          </Link>
        </Button>
      </div>
      {query.isPending && (
        <p className="mt-4 text-sm text-muted-foreground">Loading catering requests…</p>
      )}
      {query.isError && (
        <p className="mt-4 text-sm text-destructive">
          Your catering requests didn't load.{" "}
          <button type="button" className="underline" onClick={() => query.refetch()}>
            Try again
          </button>
        </p>
      )}
      {query.data && list.length === 0 && (
        <p className="mt-4 rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
          No catering requests yet.
        </p>
      )}
      {list.length > 0 && (
        <ul className="mt-4 divide-y divide-border rounded-xl border border-border bg-card">
          {list.map((o) => (
            <li key={o.reference} className="flex flex-wrap items-center gap-3 p-4">
              <div className="min-w-0 flex-1">
                <p className="font-semibold">
                  {formatDateShort(o.eventDate)} · {formatTime12(o.serveTime)}
                </p>
                <p className="text-sm text-muted-foreground">
                  {o.packageName} · {o.pax} pax · <span className="font-mono">{o.reference}</span>
                </p>
                <p className="text-sm text-muted-foreground">
                  {formatCents(o.totalCents)} incl. GST
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <CateringStatusBadge status={o.status} />
                <CateringPaymentBadge status={o.paymentStatus} />
              </div>
              <Button asChild variant="outline" size="sm" className="h-10">
                <Link to="/catering/request" search={{ ref: o.reference }}>
                  View details
                </Link>
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
