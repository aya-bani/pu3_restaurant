import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  getAdminDashboard,
  setChangeRequestResolved,
  updateOrderStatus,
  updatePaymentStatus,
} from "@/lib/admin.functions";
import {
  ORDER_STATUSES,
  PAX_OPTIONS,
  PAYMENT_STATUSES,
  formatSGD,
  summariseOrders,
  type OrderStatus,
  type PaymentStatus,
} from "@/lib/tingkat";
import { cn } from "@/lib/utils";

// The Ramadan Tingkat dashboard, moved out of the old single admin page unchanged so the
// admin shell can wrap it. Data, polling and status changes behave exactly as before.

export const DASHBOARD_KEY = ["admin-dashboard"] as const;

type DashboardResult = Awaited<ReturnType<typeof getAdminDashboard>>;
export type DashboardData = Extract<DashboardResult, { isAdmin: true }>;

const ORDER_TONE: Record<OrderStatus, string> = {
  "ORDER SUBMITTED": "bg-secondary text-secondary-foreground",
  "AWAITING PAYMENT": "bg-brass/30 text-brass-foreground",
  "PAYMENT CHECK": "bg-brass/30 text-brass-foreground",
  CONFIRMED: "bg-primary/10 text-primary",
  ACTIVE: "bg-primary text-primary-foreground",
  COMPLETED: "bg-muted text-muted-foreground",
  CANCELLED: "bg-destructive/10 text-destructive",
};

const PAYMENT_TONE: Record<PaymentStatus, string> = {
  UNPAID: "bg-brass/30 text-brass-foreground",
  PAID: "bg-primary/10 text-primary",
  REFUNDED: "bg-muted text-muted-foreground",
};

const selectClass =
  "h-9 w-full cursor-pointer rounded-md border border-transparent px-2 text-xs font-bold tracking-wide focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60";

function formatWhen(iso: string) {
  return new Date(iso).toLocaleString("en-SG", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function TingkatDashboard({ data }: { data: DashboardData }) {
  const queryClient = useQueryClient();
  const setOrderStatus = useServerFn(updateOrderStatus);
  const setPaymentStatus = useServerFn(updatePaymentStatus);
  const setResolved = useServerFn(setChangeRequestResolved);

  const refresh = () => queryClient.invalidateQueries({ queryKey: DASHBOARD_KEY });
  const orderMutation = useMutation({
    mutationFn: (input: { orderId: string; status: OrderStatus }) =>
      setOrderStatus({ data: input }),
    onSuccess: () => toast.success("Order status updated"),
    onError: () => toast.error("Couldn't update the order status"),
    onSettled: refresh,
  });
  const paymentMutation = useMutation({
    mutationFn: (input: { paymentId: string; status: PaymentStatus }) =>
      setPaymentStatus({ data: input }),
    onSuccess: () => toast.success("Payment status updated"),
    onError: () => toast.error("Couldn't update the payment status"),
    onSettled: refresh,
  });
  const resolveMutation = useMutation({
    mutationFn: (input: { id: string; resolved: boolean }) => setResolved({ data: input }),
    onError: () => toast.error("Couldn't update the change request"),
    onSettled: refresh,
  });

  const stats = summariseOrders(data.orders);
  const openRequests = data.changeRequests.filter((r) => r.status === "OPEN").length;

  return (
    <div className="space-y-8">
      <header>
        <h1 className="text-3xl font-medium sm:text-4xl">Ramadan Tingkat</h1>
        <p className="mt-1.5 text-muted-foreground">
          Orders, payments and change requests. New orders appear here by themselves.
        </p>
      </header>
      <section aria-label="Summary" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Total orders" value={String(stats.totalOrders)} />
        <Stat
          label="Confirmed revenue"
          value={formatSGD(stats.confirmedRevenueCents)}
          note="Orders marked paid"
        />
        <Stat
          label="Pending payments"
          value={formatSGD(stats.pendingPaymentCents)}
          note={`${stats.pendingPaymentCount} unpaid ${stats.pendingPaymentCount === 1 ? "order" : "orders"}`}
        />
        <Stat label="Open change requests" value={String(openRequests)} />
      </section>

      <section aria-labelledby="packages-heading">
        <h2 id="packages-heading" className="text-2xl font-medium">
          Package quantities
        </h2>
        <ul className="mt-3 grid grid-cols-5 gap-2 sm:gap-3">
          {PAX_OPTIONS.map((pax) => (
            <li key={pax} className="rounded-xl border border-border bg-card p-3 text-center">
              <p className="text-sm font-medium text-muted-foreground">{pax} pax</p>
              <p className="mt-1 font-display text-2xl font-semibold">
                {stats.packageQuantities[pax]}
              </p>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="orders-heading">
        <h2 id="orders-heading" className="text-2xl font-medium">
          Orders
        </h2>
        {data.orders.length === 0 ? (
          <p className="mt-3 rounded-xl border border-dashed border-border bg-card p-10 text-center text-muted-foreground">
            No orders yet. New orders appear here within a few seconds of being placed.
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto rounded-xl border border-border bg-card">
            <table className="w-full min-w-[64rem] text-left text-sm">
              <thead className="border-b border-border bg-muted/70 text-xs text-muted-foreground">
                <tr>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    Order
                  </th>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    Customer
                  </th>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    Package
                  </th>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    Delivery address
                  </th>
                  <th scope="col" className="w-48 px-4 py-3 font-semibold">
                    Order status
                  </th>
                  <th scope="col" className="w-36 px-4 py-3 font-semibold">
                    Payment
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.orders.map((o) => (
                  <tr key={o.id} className="align-top">
                    <td className="px-4 py-3">
                      <p className="font-bold whitespace-nowrap text-foreground">{o.orderNumber}</p>
                      <p className="text-xs whitespace-nowrap text-muted-foreground">
                        {formatWhen(o.createdAt)}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium">{o.customerName}</p>
                      <p className="text-xs text-muted-foreground">{o.customerPhone}</p>
                      <p className="text-xs text-muted-foreground">{o.customerEmail}</p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium whitespace-nowrap">{o.pax} pax</p>
                      <p className="text-xs whitespace-nowrap text-muted-foreground">
                        {formatSGD(o.priceCents)} nett
                      </p>
                    </td>
                    <td className="max-w-72 px-4 py-3">
                      <p className="break-words">
                        {o.address}
                        {o.unitNumber && `, ${o.unitNumber}`}
                      </p>
                      <p className="text-xs text-muted-foreground">Singapore {o.postalCode}</p>
                      {o.instructions && (
                        <p className="mt-1 break-words text-xs text-muted-foreground">
                          Note: {o.instructions}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <select
                        aria-label={`Order status for ${o.orderNumber}`}
                        value={o.status}
                        disabled={orderMutation.isPending}
                        onChange={(e) =>
                          orderMutation.mutate({
                            orderId: o.id,
                            status: e.target.value as OrderStatus,
                          })
                        }
                        className={cn(selectClass, ORDER_TONE[o.status])}
                      >
                        {ORDER_STATUSES.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-4 py-3">
                      {o.paymentId && o.paymentStatus ? (
                        <select
                          aria-label={`Payment status for ${o.orderNumber}`}
                          value={o.paymentStatus}
                          disabled={paymentMutation.isPending}
                          onChange={(e) => {
                            if (!o.paymentId) return;
                            paymentMutation.mutate({
                              paymentId: o.paymentId,
                              status: e.target.value as PaymentStatus,
                            });
                          }}
                          className={cn(selectClass, PAYMENT_TONE[o.paymentStatus])}
                        >
                          {PAYMENT_STATUSES.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby="requests-heading">
        <h2 id="requests-heading" className="text-2xl font-medium">
          Change requests
        </h2>
        {data.changeRequests.length === 0 ? (
          <p className="mt-3 rounded-xl border border-dashed border-border bg-card p-10 text-center text-muted-foreground">
            No change requests.
          </p>
        ) : (
          <ul className="mt-3 space-y-3">
            {data.changeRequests.map((r) => {
              const open = r.status === "OPEN";
              return (
                <li
                  key={r.id}
                  className="grid gap-3 rounded-xl border border-border bg-card p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start"
                >
                  <div className="min-w-0">
                    <p className="text-sm">
                      <span className="font-bold">{r.orderNumber}</span>
                      <span className="text-muted-foreground">
                        {" "}
                        · {r.customerName} · {r.customerPhone}
                      </span>
                    </p>
                    <p className="mt-1 break-words whitespace-pre-wrap">{r.message}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {formatWhen(r.createdAt)}
                      {" · "}
                      <span className={open ? "font-bold text-brass-foreground" : ""}>
                        {r.status}
                      </span>
                    </p>
                  </div>
                  <Button
                    variant={open ? "default" : "outline"}
                    size="sm"
                    disabled={resolveMutation.isPending}
                    onClick={() => resolveMutation.mutate({ id: r.id, resolved: open })}
                  >
                    {open ? "Mark resolved" : "Reopen"}
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-xl border border-border bg-card p-5">
      <p className="text-sm font-medium text-muted-foreground">{label}</p>
      <p className="mt-1 font-display text-2xl font-semibold sm:text-3xl">{value}</p>
      {note && <p className="mt-1 text-xs text-muted-foreground">{note}</p>}
    </div>
  );
}
