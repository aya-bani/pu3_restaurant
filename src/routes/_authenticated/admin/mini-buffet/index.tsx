import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { z } from "zod";

import { NoPermission, PageHeading } from "@/components/admin/admin-shell";
import { MINI_TODOS_KEY } from "@/components/admin/mini-buffet-todos";
import { MiniStatusBadge } from "@/components/mini-buffet/order-details";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatSgPhone } from "@/lib/account";
import { deliveryWindowLabel, MINI_PAYMENT_LABELS } from "@/lib/mini-buffet";
import { formatDateShort, formatDateTime } from "@/lib/reservations";
import { getMiniOrderList, getMiniOrderTodos } from "@/lib/staff-mini-buffet.functions";
import { MINI_VIEW_IDS, MINI_VIEWS, type MiniView } from "@/lib/staff-mini-buffet";
import { formatSGD } from "@/lib/tingkat";
import { cn } from "@/lib/utils";

const searchSchema = z.object({
  view: z.enum(MINI_VIEW_IDS).optional().catch(undefined),
  q: z.string().max(60).optional().catch(undefined),
});

export const Route = createFileRoute("/_authenticated/admin/mini-buffet/")({
  validateSearch: searchSchema,
  head: () => ({
    meta: [
      { title: "Mini Buffet — PU3 Operations System" },
      { name: "description", content: "Mini Buffet orders for PU3 Restaurant staff." },
      { property: "og:title", content: "Mini Buffet — PU3 Operations System" },
      { property: "og:type", content: "website" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: MiniBuffetAdminPage,
});

const EMPTY: Record<MiniView, string> = {
  payment: "No Mini Buffet orders are waiting for payment.",
  paid: "No paid or confirmed Mini Buffet orders waiting for the kitchen.",
  preparing: "Nothing is being prepared.",
  out: "No orders are out for delivery.",
  completed: "No completed orders yet.",
  closed: "Nothing cancelled and no payment failures.",
  upcoming: "No upcoming Mini Buffet orders.",
  all: "No Mini Buffet orders yet.",
};

function MiniBuffetAdminPage() {
  const { view = "payment", q } = Route.useSearch();
  const navigate = useNavigate();
  const [text, setText] = useState(q ?? "");
  useEffect(() => setText(q ?? ""), [q]);
  const load = useServerFn(getMiniOrderList);
  const loadCounts = useServerFn(getMiniOrderTodos);
  const query = useQuery({
    queryKey: ["admin-mini-orders", view, q ?? ""],
    queryFn: () => load({ data: { view, ...(q ? { q } : {}) } }),
    refetchInterval: 30_000,
  });
  const counts = useQuery({
    queryKey: MINI_TODOS_KEY,
    queryFn: () => loadCounts(),
    refetchInterval: 30_000,
  });
  const data = query.data;
  const c = counts.data?.allowed ? counts.data : null;
  const badge: Partial<Record<MiniView, number>> = c
    ? {
        payment: c.awaitingPayment,
        preparing: c.preparing,
        out: c.outForDelivery,
        closed: c.paymentFailed,
      }
    : {};

  if (data && !data.allowed) return <NoPermission what="orders" />;

  return (
    <div>
      <PageHeading
        title="Mini Buffet"
        description={
          data?.allowed && !data.canManage
            ? "You can view Mini Buffet orders. Changes need “Manage orders”."
            : "Online payment isn't connected yet: payments are recorded by hand for now."
        }
      />
      <form
        role="search"
        className="mb-4 flex max-w-md gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void navigate({
            to: "/admin/mini-buffet",
            search: { view, ...(text.trim() ? { q: text.trim() } : {}) },
          });
        }}
      >
        <Input
          aria-label="Search by reference, name or mobile"
          placeholder="Reference, name or mobile"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <Button type="submit" variant="outline">
          Search
        </Button>
      </form>
      <nav aria-label="Mini Buffet views" className="-mx-4 mb-4 overflow-x-auto px-4">
        <ul className="flex gap-1.5">
          {MINI_VIEWS.map((v) => (
            <li key={v.id} className="shrink-0">
              <Link
                to="/admin/mini-buffet"
                search={{ view: v.id, ...(q ? { q } : {}) }}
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
          {q ? "No Mini Buffet orders match that search." : EMPTY[view]}
        </p>
      )}
      {data?.allowed && data.orders.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full min-w-[60rem] text-sm">
            <thead className="border-b border-border bg-muted/70 text-left text-xs text-muted-foreground [&_th]:py-3 [&_th]:font-semibold">
              <tr>
                <th className="p-3">Reference</th>
                <th className="p-3">Delivery</th>
                <th className="p-3">Packages</th>
                <th className="p-3">Customer</th>
                <th className="p-3">Address</th>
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
                      to="/admin/mini-buffet/$orderId"
                      params={{ orderId: o.id }}
                      className="font-mono font-semibold whitespace-nowrap text-primary underline-offset-4 hover:underline"
                    >
                      {o.reference}
                    </Link>
                  </td>
                  <td className="p-3 whitespace-nowrap">
                    {formatDateShort(o.date)}
                    <span className="block text-xs text-muted-foreground">
                      {deliveryWindowLabel({
                        window_start: o.windowStart,
                        window_end: o.windowEnd,
                        requested_specific_time: o.requestedTime,
                      })}
                    </span>
                  </td>
                  <td className="p-3">
                    {o.packageSummary}
                    <span className="block text-xs text-muted-foreground">{o.totalPax} pax</span>
                  </td>
                  <td className="p-3">
                    <span className="block font-medium">{o.name}</span>
                    <span className="block text-xs text-muted-foreground">
                      {formatSgPhone(o.mobile)}
                      {o.isLinkedCustomer ? " · account" : " · guest"}
                    </span>
                  </td>
                  <td className="p-3 text-xs">
                    {o.address}
                    <span className="block text-muted-foreground">S{o.postalCode}</span>
                  </td>
                  <td className="p-3 text-right font-semibold tabular-nums">
                    {formatSGD(o.totalCents)}
                  </td>
                  <td className="p-3">
                    <MiniStatusBadge status={o.status} />
                  </td>
                  <td className="p-3 text-xs">{MINI_PAYMENT_LABELS[o.paymentStatus]}</td>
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
