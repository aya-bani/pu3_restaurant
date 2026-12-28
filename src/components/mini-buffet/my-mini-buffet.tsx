import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";

import { Button } from "@/components/ui/button";
import { MINI_PAYMENT_LABELS, type MiniOrder } from "@/lib/mini-buffet";
import { getMyMiniBuffetOrders } from "@/lib/mini-buffet.functions";
import { formatDateShort } from "@/lib/reservations";
import { formatSGD } from "@/lib/tingkat";
import { MiniStatusBadge } from "./order-details";
import { MY_MINI_ORDERS_KEY } from "./remembered";

const CLOSED = new Set(["COMPLETED", "CANCELLED"]);

/** Open orders first (soonest first), then closed ones (latest first). */
export function sortMyMiniOrders(list: readonly MiniOrder[]) {
  const open = (o: MiniOrder) => !CLOSED.has(o.status);
  return [
    ...list.filter(open).sort((a, b) => a.delivery_date.localeCompare(b.delivery_date)),
    ...list.filter((o) => !open(o)).sort((a, b) => b.delivery_date.localeCompare(a.delivery_date)),
  ];
}

/** The signed-in customer's own Mini Buffet orders. Loads on its own: a failure stays here. */
export function MyMiniBuffet() {
  const load = useServerFn(getMyMiniBuffetOrders);
  const query = useQuery({ queryKey: MY_MINI_ORDERS_KEY, queryFn: () => load() });
  const list = sortMyMiniOrders(query.data ?? []);

  return (
    <section aria-labelledby="mini-buffet-heading">
      <div>
        <h2 id="mini-buffet-heading" className="text-xl font-semibold">
          Mini Buffet
        </h2>
        <p className="text-sm text-muted-foreground">Your Mini Buffet orders.</p>
      </div>
      {query.isPending && <p className="mt-4 text-sm text-muted-foreground">Loading orders…</p>}
      {query.isError && (
        <p className="mt-4 text-sm text-destructive">
          Your Mini Buffet orders didn't load.{" "}
          <button type="button" className="underline" onClick={() => query.refetch()}>
            Try again
          </button>
        </p>
      )}
      {query.data && list.length === 0 && (
        <p className="mt-4 rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
          No Mini Buffet orders yet.
        </p>
      )}
      {list.length > 0 && (
        <ul
          aria-label="My Mini Buffet orders"
          className="mt-4 divide-y divide-border rounded-xl border border-border bg-card"
        >
          {list.map((o) => (
            <li key={o.order_reference} className="flex flex-wrap items-center gap-3 p-4">
              <div className="min-w-0 flex-1">
                <p className="font-semibold">
                  {o.packages.map((p) => p.package_name).join(", ")} ·{" "}
                  {formatDateShort(o.delivery_date)}
                </p>
                <p className="text-sm text-muted-foreground">
                  <span className="font-mono">{o.order_reference}</span> · {o.total_pax} pax
                </p>
                <p className="text-sm">
                  <span className="font-medium">{formatSGD(o.total_cents)}</span> incl. GST ·{" "}
                  <span className="text-muted-foreground">
                    Payment: {MINI_PAYMENT_LABELS[o.payment_status]}
                  </span>
                </p>
              </div>
              <MiniStatusBadge status={o.status} />
              <Button asChild variant="outline" size="sm" className="h-10">
                <Link to="/mini-buffet/order" search={{ ref: o.order_reference }}>
                  View
                </Link>
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
