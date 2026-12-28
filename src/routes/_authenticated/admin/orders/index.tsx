import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { NoPermission, PageHeading } from "@/components/admin/admin-shell";
import { ORDER_TODOS_KEY } from "@/components/admin/order-todos";
import { FoodStatusBadge } from "@/components/food/status-badge";
import { Button } from "@/components/ui/button";
import { formatSgPhone } from "@/lib/account";
import { formatWindow, PAYMENT_STATUS_LABELS } from "@/lib/food-orders";
import { formatDateShort, formatDateTime, formatTime12 } from "@/lib/reservations";
import { getFoodOrderList, getFoodOrderTodos } from "@/lib/staff-orders.functions";
import {
  ORDER_VIEW_IDS,
  ORDER_VIEWS,
  type OrderView,
  type StaffFoodOrder,
} from "@/lib/staff-orders";
import { formatSGD } from "@/lib/tingkat";
import { cn } from "@/lib/utils";

const searchSchema = z.object({
  view: z.enum(ORDER_VIEW_IDS).optional().catch(undefined),
});

export const Route = createFileRoute("/_authenticated/admin/orders/")({
  validateSearch: searchSchema,
  head: () => ({
    meta: [
      { title: "Delivery & Takeaway — PU3 Operations System" },
      { name: "description", content: "Delivery and takeaway orders for PU3 Restaurant staff." },
      { property: "og:title", content: "Delivery & Takeaway — PU3 Operations System" },
      {
        property: "og:description",
        content: "Delivery and takeaway orders for PU3 Restaurant staff.",
      },
      { property: "og:type", content: "website" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: OrdersPage,
});

const EMPTY: Record<OrderView, string> = {
  review: "No orders are waiting for a specific-time or delivery-quote review.",
  payment: "No orders are waiting for payment.",
  paid: "No paid or confirmed orders waiting for the kitchen.",
  preparing: "Nothing is being prepared.",
  ready: "No orders are ready.",
  out: "No orders are out for delivery.",
  today: "No orders for today.",
  upcoming: "No upcoming orders.",
  completed: "No completed orders yet.",
  closed: "Nothing cancelled and no payment failures.",
};

function whenLabel(o: StaffFoodOrder): string {
  if (o.type === "TAKEAWAY") return `Pickup ${formatTime12(o.time)}`;
  if (o.isSpecificTime && o.requestedTime) return `${formatTime12(o.requestedTime)} (specific)`;
  return formatWindow(o.windowStart ?? o.time, o.windowEnd);
}

/** The review(s) an order is waiting for, each named on its own. */
function ReviewTags({ o }: { o: StaffFoodOrder }) {
  if (o.status !== "PENDING_REVIEW") return null;
  return (
    <span className="mt-1 flex flex-wrap gap-1">
      {o.specificTimeStatus === "PENDING" && (
        <span className="rounded bg-brass/25 px-1.5 py-0.5 text-[11px] font-semibold text-brass-foreground">
          Specific time
        </span>
      )}
      {o.restrictedStatus === "PENDING" && (
        <span className="rounded bg-destructive/10 px-1.5 py-0.5 text-[11px] font-semibold text-destructive">
          Delivery quote
        </span>
      )}
    </span>
  );
}

function OrdersPage() {
  const { view = "review" } = Route.useSearch();
  const load = useServerFn(getFoodOrderList);
  const loadCounts = useServerFn(getFoodOrderTodos);
  const query = useQuery({
    queryKey: ["admin-food-orders", view],
    queryFn: () => load({ data: { view } }),
    refetchInterval: 30_000,
  });
  const counts = useQuery({
    queryKey: ORDER_TODOS_KEY,
    queryFn: () => loadCounts(),
    refetchInterval: 30_000,
  });
  const data = query.data;
  const c = counts.data?.allowed ? counts.data : null;
  const badge: Partial<Record<OrderView, number>> = c
    ? {
        review: c.specificReviews + c.restrictedQuotes,
        paid: c.paidToConfirm,
        closed: c.paymentFailed,
      }
    : {};

  if (data && !data.allowed) return <NoPermission what="orders" />;

  return (
    <div>
      <PageHeading
        title="Delivery & Takeaway"
        description={
          data?.allowed && !data.canManage
            ? "You can view orders. Approving, confirming and status changes need “Manage orders”."
            : "Reviews and paid orders that need someone come first."
        }
      />
      <nav aria-label="Order views" className="-mx-4 mb-4 overflow-x-auto px-4">
        <ul className="flex gap-1.5">
          {ORDER_VIEWS.map((v) => (
            <li key={v.id} className="shrink-0">
              <Link
                to="/admin/orders"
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

      {query.isPending && <p className="text-muted-foreground">Loading orders…</p>}
      {query.isError && !data && (
        <div>
          <p className="text-destructive">Orders didn't load.</p>
          <Button className="mt-3" onClick={() => query.refetch()}>
            Try again
          </Button>
        </div>
      )}
      {data?.allowed && data.orders.length === 0 && (
        <p className="rounded-xl border border-dashed border-border bg-card p-10 text-center text-muted-foreground">
          {EMPTY[view]}
        </p>
      )}
      {data?.allowed && data.orders.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full min-w-[52rem] text-sm">
            <thead className="border-b border-border bg-muted/70 text-left text-xs text-muted-foreground [&_th]:py-3 [&_th]:font-semibold">
              <tr>
                <th className="p-3">Reference</th>
                <th className="p-3">Customer</th>
                <th className="p-3">Type</th>
                <th className="p-3">When</th>
                <th className="p-3 text-right">Total</th>
                <th className="p-3">Status</th>
                <th className="p-3">Payment</th>
                <th className="p-3">Placed</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {data.orders.map((o) => (
                <tr key={o.id} className="align-top hover:bg-accent/40">
                  <td className="p-3">
                    <Link
                      to="/admin/orders/$orderId"
                      params={{ orderId: o.id }}
                      className="font-mono font-semibold whitespace-nowrap text-primary underline-offset-4 hover:underline"
                    >
                      {o.reference}
                    </Link>
                    <ReviewTags o={o} />
                  </td>
                  <td className="p-3">
                    <span className="block font-medium">{o.name}</span>
                    <span className="block text-xs text-muted-foreground">
                      {formatSgPhone(o.mobile)}
                      {o.isLinkedCustomer ? " · account" : " · guest"}
                    </span>
                  </td>
                  <td className="p-3">
                    {o.type === "DELIVERY" ? "Delivery" : "Takeaway"}
                    {o.postalCode && (
                      <span className="block text-xs text-muted-foreground">S{o.postalCode}</span>
                    )}
                  </td>
                  <td className="p-3 whitespace-nowrap">
                    {formatDateShort(o.date)}
                    <span className="block text-xs text-muted-foreground">{whenLabel(o)}</span>
                  </td>
                  <td className="p-3 text-right font-semibold tabular-nums">
                    {formatSGD(o.totalCents)}
                  </td>
                  <td className="p-3">
                    <FoodStatusBadge status={o.status} />
                  </td>
                  <td className="p-3 text-xs">{PAYMENT_STATUS_LABELS[o.paymentStatus]}</td>
                  <td className="p-3 text-xs whitespace-nowrap text-muted-foreground">
                    {formatDateTime(o.createdAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
