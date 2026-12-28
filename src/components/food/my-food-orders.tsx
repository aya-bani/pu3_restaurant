import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { ShoppingBag } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { fulfilmentLabel, PAYMENT_STATUS_LABELS, type CustomerFoodOrder } from "@/lib/food-orders";
import { getMyFoodOrders } from "@/lib/food-orders.functions";
import { formatDateShort } from "@/lib/reservations";
import { formatSGD } from "@/lib/tingkat";
import { MY_FOOD_ORDERS_KEY } from "./access";
import { FoodOrderDetails } from "./food-order-details";
import { FoodStatusBadge } from "./status-badge";

const CLOSED = new Set(["COMPLETED", "CANCELLED"]);
const at = (o: CustomerFoodOrder) => Date.parse(`${o.date}T${o.time}:00+08:00`);

/** Open orders first (soonest first), then closed ones (latest first). */
export function sortMyFoodOrders(list: readonly CustomerFoodOrder[]) {
  const open = (o: CustomerFoodOrder) => !CLOSED.has(o.status);
  return [
    ...list.filter(open).sort((a, b) => at(a) - at(b)),
    ...list.filter((o) => !open(o)).sort((a, b) => at(b) - at(a)),
  ];
}

/** The signed-in customer's own Delivery and Takeaway orders (the database returns only theirs). */
export function MyFoodOrders() {
  const load = useServerFn(getMyFoodOrders);
  const query = useQuery({ queryKey: MY_FOOD_ORDERS_KEY, queryFn: () => load() });
  const [open, setOpen] = useState<CustomerFoodOrder | null>(null);
  const list = sortMyFoodOrders(query.data ?? []);

  return (
    <section aria-labelledby="food-orders-heading">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="food-orders-heading" className="text-xl font-semibold">
            Food orders
          </h2>
          <p className="text-sm text-muted-foreground">Your Delivery and Takeaway orders.</p>
        </div>
        <Button asChild>
          <Link to="/order-food">
            <ShoppingBag className="size-4" aria-hidden="true" />
            Order food
          </Link>
        </Button>
      </div>
      {query.isPending && <p className="mt-4 text-sm text-muted-foreground">Loading orders…</p>}
      {query.isError && (
        <p className="mt-4 text-sm text-destructive">
          Your orders didn't load.{" "}
          <button type="button" className="underline" onClick={() => query.refetch()}>
            Try again
          </button>
        </p>
      )}
      {query.data && list.length === 0 && (
        <p className="mt-4 rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
          No food orders yet.
        </p>
      )}
      {list.length > 0 && (
        <ul
          aria-label="My food orders"
          className="mt-4 divide-y divide-border rounded-xl border border-border bg-card"
        >
          {list.map((o) => (
            <li key={o.reference} className="flex flex-wrap items-center gap-3 p-4">
              <div className="min-w-0 flex-1">
                <p className="font-semibold">
                  {o.type === "DELIVERY" ? "Delivery" : "Takeaway"} · {formatDateShort(o.date)}
                </p>
                <p className="text-sm text-muted-foreground">
                  {fulfilmentLabel(o)} · <span className="font-mono">{o.reference}</span>
                </p>
                <p className="text-sm">
                  <span className="font-medium">{formatSGD(o.totalCents)}</span> incl. GST
                  {!o.totalIsFinal && " so far"} ·{" "}
                  <span className="text-muted-foreground">
                    Payment: {PAYMENT_STATUS_LABELS[o.paymentStatus]}
                  </span>
                </p>
              </div>
              <FoodStatusBadge status={o.status} />
              <Button variant="outline" size="sm" className="h-10" onClick={() => setOpen(o)}>
                View details
              </Button>
            </li>
          ))}
        </ul>
      )}
      <Dialog open={open !== null} onOpenChange={(v) => !v && setOpen(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto p-0 sm:max-w-2xl">
          <DialogHeader className="sr-only">
            <DialogTitle>Order {open?.reference}</DialogTitle>
            <DialogDescription>Details of your order</DialogDescription>
          </DialogHeader>
          {open && <FoodOrderDetails initial={open} access={{ kind: "mine" }} />}
        </DialogContent>
      </Dialog>
    </section>
  );
}
