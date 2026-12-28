import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeft } from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { z } from "zod";

import { NoPermission } from "@/components/admin/admin-shell";
import { ORDER_TODOS_KEY } from "@/components/admin/order-todos";
import { PricedLines } from "@/components/food/price-breakdown";
import { FoodStatusBadge } from "@/components/food/status-badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { formatSgPhone } from "@/lib/account";
import {
  dateFlagLabel,
  FOOD_OUTCOME_LABELS,
  FOOD_STATUS_LABELS,
  formatWindow,
  gstPercent,
  PAYMENT_STATUS_LABELS,
} from "@/lib/food-orders";
import { formatDateLong, formatDateTime, formatTime12 } from "@/lib/reservations";
import {
  addStaffDeliveryCharge,
  approveFoodRestrictedQuote,
  approveFoodSpecificTime,
  cancelStaffFoodOrder,
  confirmStaffFoodOrder,
  getFoodOrderDetail,
  moveStaffFoodOrder,
  rejectFoodRestrictedQuote,
  rejectFoodSpecificTime,
} from "@/lib/staff-orders.functions";
import {
  CHARGE_REASON_LABELS,
  DELIVERY_CHARGE_REASONS,
  dollarsToCents,
  historyLabel,
  orderActions,
  REVIEW_STATUS_LABELS,
  STATUS_STEP,
  type ExtraChargeReason,
  type OrderAction,
  type StaffActionResult,
  type StaffFoodOrderDetail,
} from "@/lib/staff-orders";
import { formatSGD } from "@/lib/tingkat";

export const Route = createFileRoute("/_authenticated/admin/orders/$orderId")({
  head: () => ({
    meta: [
      { title: "Order — PU3 Operations System" },
      { name: "description", content: "Delivery or takeaway order details for PU3 staff." },
      { property: "og:title", content: "Order — PU3 Operations System" },
      { property: "og:description", content: "Delivery or takeaway order details for PU3 staff." },
      { property: "og:type", content: "website" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: OrderDetailPage,
});

const idSchema = z.string().uuid();

function OrderDetailPage() {
  const { orderId } = Route.useParams();
  const valid = idSchema.safeParse(orderId).success;
  const load = useServerFn(getFoodOrderDetail);
  const query = useQuery({
    queryKey: ["admin-food-order", orderId],
    queryFn: () => load({ data: { id: orderId } }),
    enabled: valid,
  });
  const back = (
    <Link
      to="/admin/orders"
      className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
    >
      <ArrowLeft className="size-4" aria-hidden="true" />
      Delivery &amp; Takeaway
    </Link>
  );
  const unavailable = (
    <div>
      {back}
      <p className="text-muted-foreground">This order isn't available.</p>
    </div>
  );

  if (!valid) return unavailable;
  if (query.isPending) return <p className="text-muted-foreground">Loading order…</p>;
  if (!query.data) {
    return (
      <div>
        {back}
        <p className="text-destructive">This order didn't load.</p>
        <Button className="mt-3" onClick={() => query.refetch()}>
          Try again
        </Button>
      </div>
    );
  }
  if (!query.data.allowed) return <NoPermission what="orders" />;
  const o = query.data.order;
  if (!o) return unavailable;
  const d = o.delivery;

  return (
    <div className="space-y-6">
      <div>
        {back}
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-mono text-2xl font-semibold sm:text-3xl">{o.reference}</h1>
          <FoodStatusBadge status={o.status} />
        </div>
        <p className="mt-1 text-muted-foreground">
          {o.type === "DELIVERY" ? "Delivery" : "Takeaway"} · {formatDateLong(o.date)} ·{" "}
          {o.type === "TAKEAWAY"
            ? `pickup ${formatTime12(o.time)}`
            : o.isSpecificTime && o.requestedTime
              ? `${formatTime12(o.requestedTime)} (specific time)`
              : formatWindow(o.windowStart, o.windowEnd)}
        </p>
      </div>

      <Actions o={o} canManage={query.data.canManage} />

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Customer">
          <Row label="Name">{o.name}</Row>
          <Row label="Email">{o.email}</Row>
          <Row label="Mobile">{formatSgPhone(o.mobile)}</Row>
          <Row label="Account">{o.isLinkedCustomer ? "Linked PU3 account" : "Guest"}</Row>
          <Row label="Placed by">{o.createdBy}</Row>
        </Panel>

        <Panel title="Fulfilment">
          <Row label="Type">{o.type === "DELIVERY" ? "Delivery" : "Takeaway"}</Row>
          <Row label="Date">{formatDateLong(o.date)}</Row>
          {o.type === "TAKEAWAY" ? (
            <Row label="Pickup time">{formatTime12(o.time)}</Row>
          ) : (
            d && (
              <>
                <Row label="Time">
                  {d && o.isSpecificTime && o.requestedTime
                    ? `Specific time requested: ${formatTime12(o.requestedTime)}`
                    : `Standard window ${formatWindow(o.windowStart, o.windowEnd)}`}
                </Row>
                <Row label="Address">
                  {d.address}
                  {d.unitNumber ? `, ${d.unitNumber}` : ""}
                  <span className="block text-muted-foreground">Singapore {d.postalCode}</span>
                  {d.usedSavedAddress && (
                    <span className="block text-xs text-muted-foreground">
                      From a saved address
                    </span>
                  )}
                </Row>
                <Row label="Instructions">
                  <span className="whitespace-pre-line">{d.instructions ?? "—"}</span>
                </Row>
                {dateFlagLabel(d.dateFlag) && (
                  <Row label="Date flag">{dateFlagLabel(d.dateFlag)}</Row>
                )}
              </>
            )
          )}
        </Panel>

        <Panel title="Workflow">
          <Row label="Order status">
            <FoodStatusBadge status={o.status} />
          </Row>
          <Row label="Payment">{PAYMENT_STATUS_LABELS[o.paymentStatus]}</Row>
          {o.paymentRequestedAt && (
            <Row label="Payment requested">{formatDateTime(o.paymentRequestedAt)}</Row>
          )}
          {o.paidAt && (
            <Row label="Paid">
              {formatDateTime(o.paidAt)}
              {o.paidAmountCents != null ? ` · ${formatSGD(o.paidAmountCents)}` : ""}
              {o.paymentProvider ? ` · ${o.paymentProvider}` : ""}
            </Row>
          )}
          {d && (
            <>
              <Row label="Specific-time review">
                {o.specificTimeStatus ? REVIEW_STATUS_LABELS[o.specificTimeStatus] : "—"}
                {d.specificTimeReviewedAt &&
                  ` · ${formatDateTime(d.specificTimeReviewedAt)} by ${d.specificTimeReviewedBy ?? "PU3 staff"}`}
                {d.specificTimeNote && (
                  <span className="block text-xs text-muted-foreground">{d.specificTimeNote}</span>
                )}
              </Row>
              <Row label="Delivery-quote review">
                {o.restrictedStatus ? REVIEW_STATUS_LABELS[o.restrictedStatus] : "—"}
                {d.restrictedConfirmedAt &&
                  ` · ${formatDateTime(d.restrictedConfirmedAt)} by ${d.restrictedConfirmedBy ?? "PU3 staff"}`}
                {d.restrictedReason && (
                  <span className="block text-xs text-muted-foreground">
                    Matched: {d.restrictedReason}
                  </span>
                )}
                {d.restrictedNote && (
                  <span className="block text-xs text-muted-foreground">{d.restrictedNote}</span>
                )}
              </Row>
            </>
          )}
          <Row label="Placed">{formatDateTime(o.createdAt)}</Row>
          <Row label="Last updated">{formatDateTime(o.updatedAt)}</Row>
        </Panel>

        <Panel title="Pricing">
          <Row label="Items subtotal">{formatSGD(o.subtotalCents)}</Row>
          {o.type === "DELIVERY" ? (
            <Row label="Base delivery fee">
              {formatSGD(o.deliveryFeeCents)}
              {d && (
                <span className="block text-xs text-muted-foreground">
                  {d.feeBasis === "SPECIFIC_TIME" ? "Specific-time rate" : "Standard rate"}
                  {d.holidaySurchargeCents > 0
                    ? ` incl. ${formatSGD(d.holidaySurchargeCents)} holiday surcharge`
                    : ""}
                </span>
              )}
            </Row>
          ) : (
            <Row label="Delivery fee">None (takeaway)</Row>
          )}
          {o.type === "DELIVERY" && (
            <Row label="Additional charge">
              {o.restrictedStatus === "PENDING" && o.status === "PENDING_REVIEW"
                ? "To be confirmed (delivery quote pending)"
                : formatSGD(o.extraDeliveryFeeCents)}
            </Row>
          )}
          <Row label={`GST (${gstPercent(o.gstRateBp)})`}>{formatSGD(o.gstCents)}</Row>
          <Row label="Total">
            <span className="text-base font-semibold" data-testid="staff-order-total">
              {formatSGD(o.totalCents)}
            </span>
          </Row>
        </Panel>

        <section
          aria-label="Items"
          className="rounded-lg border border-border bg-card lg:col-span-2"
        >
          <h2 className="border-b border-border px-3 py-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            Items
          </h2>
          <div className="px-3">
            <PricedLines
              lines={o.items.map((i) => ({
                name: `${i.name} · ${formatSGD(i.unitPriceCents + i.modifiersTotalCents)} each`,
                quantity: i.quantity,
                modifiers: i.modifiers,
                notes: i.notes,
                lineTotalCents: i.lineTotalCents,
              }))}
            />
          </div>
        </section>

        {o.charges.length > 0 && (
          <Panel title="Delivery charges">
            {o.charges.map((c) => (
              <Row key={c.id} label={CHARGE_REASON_LABELS[c.reason] ?? c.reason}>
                {formatSGD(c.amountCents)}
                <span className="block text-xs text-muted-foreground">
                  {c.includedInTotal ? "Included in total" : "Recorded only (after payment)"} ·{" "}
                  {formatDateTime(c.createdAt)} by {c.recordedBy ?? "PU3 staff"}
                </span>
                {c.note && <span className="block text-xs text-muted-foreground">{c.note}</span>}
              </Row>
            ))}
          </Panel>
        )}

        {o.cancelledAt && (
          <Panel title="Cancellation">
            <Row label="Cancelled by">{o.cancelledBy}</Row>
            <Row label="When">{formatDateTime(o.cancelledAt)}</Row>
            <Row label="Reason">{o.cancellationReason ?? "—"}</Row>
            <Row label="Outcome">
              <span data-testid="staff-cancellation-outcome">
                {o.cancellationOutcome ? FOOD_OUTCOME_LABELS[o.cancellationOutcome] : "—"}
              </span>
            </Row>
            <p className="p-3 text-xs text-muted-foreground">
              Outcome is a label only. No refund or credit note is created by this system.
            </p>
          </Panel>
        )}

        <Panel title="Notes">
          <Row label="Customer notes">
            <span className="whitespace-pre-line">{o.customerNotes ?? "—"}</span>
          </Row>
          <Row label="Internal notes">
            <span className="whitespace-pre-line">{o.internalNotes ?? "—"}</span>
          </Row>
        </Panel>

        <section
          aria-label="Status history"
          className="rounded-lg border border-border bg-card lg:col-span-2"
        >
          <h2 className="border-b border-border px-3 py-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            Status history
          </h2>
          <ol className="divide-y divide-border text-sm">
            {o.history.map((h) => (
              <li key={h.id} className="flex flex-wrap gap-x-3 gap-y-0.5 p-3">
                <span className="w-40 shrink-0 text-muted-foreground">
                  {formatDateTime(h.createdAt)}
                </span>
                <span className="font-medium">{historyLabel(h.action)}</span>
                <span className="text-muted-foreground">
                  {h.fromStatus ? `${FOOD_STATUS_LABELS[h.fromStatus]} → ` : ""}
                  {FOOD_STATUS_LABELS[h.toStatus]} · {h.actor}
                </span>
                {h.note && (
                  <span className="w-full text-xs text-muted-foreground sm:pl-43">{h.note}</span>
                )}
              </li>
            ))}
          </ol>
        </section>
      </div>
    </div>
  );
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="rounded-lg border border-border bg-card">
      <h2 className="border-b border-border px-3 py-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
        {title}
      </h2>
      <dl className="divide-y divide-border">{children}</dl>
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[9.5rem_minmax(0,1fr)] gap-3 p-3 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-medium break-words">{children}</dd>
    </div>
  );
}

// ===== Actions =====

type DialogKind = Exclude<
  OrderAction,
  "to_preparing" | "to_ready" | "to_out_for_delivery" | "to_completed"
>;

const DIALOG_TEXT: Record<
  DialogKind,
  { title: string; description: string; confirm: string; destructive?: boolean }
> = {
  approve_specific: {
    title: "Approve the specific delivery time?",
    description:
      "Confirm logistics can deliver at the requested time. If no other review is pending, the customer can then pay.",
    confirm: "Approve specific time",
  },
  reject_specific: {
    title: "Reject the specific delivery time?",
    description:
      "The order is cancelled (nothing has been paid). The customer is invited to order again with a standard window.",
    confirm: "Reject and cancel order",
    destructive: true,
  },
  approve_restricted: {
    title: "Approve the delivery quote",
    description:
      "Enter the real extra delivery charge before GST (0 if none). It is added to the order and GST and the total are recalculated by the database.",
    confirm: "Approve quote",
  },
  reject_restricted: {
    title: "Reject the delivery quote?",
    description:
      "PU3 can't deliver to this address. The order is cancelled (nothing has been paid).",
    confirm: "Reject and cancel order",
    destructive: true,
  },
  confirm: {
    title: "Confirm this paid order?",
    description: "The order goes to the kitchen queue.",
    confirm: "Confirm order",
  },
  add_charge: {
    title: "Record an extra delivery charge",
    description:
      "Before payment, the charge joins the order total. After payment it is only recorded; nothing collects it yet.",
    confirm: "Record charge",
  },
  cancel: {
    title: "Cancel this order?",
    description:
      "The order is closed. Any refund or credit note is handled outside this system for now.",
    confirm: "Cancel order",
    destructive: true,
  },
};

const NEEDS_REASON: DialogKind[] = ["reject_specific", "reject_restricted", "cancel"];

function Actions({ o, canManage }: { o: StaffFoodOrderDetail; canManage: boolean }) {
  const queryClient = useQueryClient();
  const fns = {
    approveSpecific: useServerFn(approveFoodSpecificTime),
    rejectSpecific: useServerFn(rejectFoodSpecificTime),
    approveRestricted: useServerFn(approveFoodRestrictedQuote),
    rejectRestricted: useServerFn(rejectFoodRestrictedQuote),
    confirm: useServerFn(confirmStaffFoodOrder),
    cancel: useServerFn(cancelStaffFoodOrder),
    move: useServerFn(moveStaffFoodOrder),
    charge: useServerFn(addStaffDeliveryCharge),
  };
  const [dialog, setDialog] = useState<DialogKind | null>(null);
  const [text, setText] = useState("");
  const [amount, setAmount] = useState("");
  const [chargeReason, setChargeReason] = useState<ExtraChargeReason>("WRONG_ADDRESS");
  const [error, setError] = useState<string | null>(null);

  const actions = orderActions(o, canManage);
  const viewOnly = orderActions(o, true);

  const mutation = useMutation({
    mutationFn: async (kind: OrderAction): Promise<StaffActionResult> => {
      const id = o.id;
      const note = text.trim() || null;
      const step = STATUS_STEP[kind];
      if (step) return fns.move({ data: { id, toStatus: step.to } });
      switch (kind) {
        case "approve_specific":
          return fns.approveSpecific({ data: { id, note } });
        case "reject_specific":
          return fns.rejectSpecific({ data: { id, reason: text } });
        case "approve_restricted": {
          const cents = dollarsToCents(amount);
          if (cents === null)
            return {
              ok: false,
              message: "Enter the extra charge in dollars, e.g. 15 or 15.50 (0 if none).",
            };
          return fns.approveRestricted({ data: { id, extraFeeCents: cents, note } });
        }
        case "reject_restricted":
          return fns.rejectRestricted({ data: { id, reason: text } });
        case "confirm":
          return fns.confirm({ data: { id, note } });
        case "cancel":
          return fns.cancel({ data: { id, reason: text } });
        case "add_charge": {
          const cents = dollarsToCents(amount);
          if (!cents)
            return { ok: false, message: "Enter the charge in dollars, e.g. 10 or 10.50." };
          return fns.charge({ data: { id, reason: chargeReason, amountCents: cents, note } });
        }
        default:
          return { ok: false, message: "That action isn't available." };
      }
    },
    onSuccess: async (result, kind) => {
      if (!result.ok) {
        setError(result.message);
        return;
      }
      toast.success(
        STATUS_STEP[kind]
          ? `Order moved to ${FOOD_STATUS_LABELS[STATUS_STEP[kind]!.to]}`
          : {
              approve_specific: "Specific time approved",
              reject_specific: "Specific time rejected — order cancelled",
              approve_restricted: "Delivery quote approved",
              reject_restricted: "Delivery quote rejected — order cancelled",
              confirm: "Order confirmed",
              add_charge: "Delivery charge recorded",
              cancel: "Order cancelled",
            }[kind as DialogKind],
      );
      setDialog(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin-food-order", o.id] }),
        queryClient.invalidateQueries({ queryKey: ["admin-food-orders"] }),
        queryClient.invalidateQueries({ queryKey: ORDER_TODOS_KEY }),
      ]);
    },
    onError: () => setError("That didn't work. Please refresh and try again."),
  });

  const open = (k: DialogKind) => {
    setText("");
    setAmount("");
    setChargeReason("WRONG_ADDRESS");
    setError(null);
    setDialog(k);
  };

  if (viewOnly.length === 0) return null;
  const d = o.delivery;
  const has = (a: OrderAction) => actions.includes(a);
  const specificPending = viewOnly.includes("approve_specific");
  const restrictedPending = viewOnly.includes("approve_restricted");
  const steps = actions.filter((a) => STATUS_STEP[a]);

  return (
    <section aria-label="Actions" className="space-y-3">
      {specificPending && d && (
        <ReviewPanel title="Specific-time request" testId="review-specific">
          <p>
            Requested <strong>{o.requestedTime ? formatTime12(o.requestedTime) : "—"}</strong> on{" "}
            {formatDateLong(o.date)} to {d.address}
            {d.unitNumber ? `, ${d.unitNumber}` : ""} (S{d.postalCode}).
          </p>
          <p>
            Delivery fee {formatSGD(o.deliveryFeeCents)} (
            {d.feeBasis === "SPECIFIC_TIME" ? "specific-time rate" : "standard rate"}
            {d.holidaySurchargeCents > 0 ? ", incl. holiday surcharge" : ""}). Customer: {o.name},{" "}
            {formatSgPhone(o.mobile)}, {o.email}.
          </p>
          {has("approve_specific") && (
            <div className="flex flex-wrap gap-2 pt-1">
              <Button onClick={() => open("approve_specific")}>Approve specific time</Button>
              <Button variant="outline" onClick={() => open("reject_specific")}>
                Reject specific time
              </Button>
            </div>
          )}
        </ReviewPanel>
      )}
      {restrictedPending && d && (
        <ReviewPanel title="Delivery quote required" testId="review-restricted">
          <p>
            Address {d.address}
            {d.unitNumber ? `, ${d.unitNumber}` : ""}, Singapore {d.postalCode} matched a restricted
            location{d.restrictedReason ? `: ${d.restrictedReason}` : ""}.
          </p>
          <p>
            Base delivery fee {formatSGD(o.deliveryFeeCents)}. Enter the real extra charge when you
            approve; no surcharge is assumed.
          </p>
          {has("approve_restricted") && (
            <div className="flex flex-wrap gap-2 pt-1">
              <Button onClick={() => open("approve_restricted")}>Approve with charge…</Button>
              <Button variant="outline" onClick={() => open("reject_restricted")}>
                Reject quote
              </Button>
            </div>
          )}
        </ReviewPanel>
      )}
      {specificPending && restrictedPending && (
        <p className="text-sm text-muted-foreground">
          Both reviews must be approved before the customer can pay. Rejecting either cancels the
          order.
        </p>
      )}
      {o.status === "PAID" && (
        <p className="text-sm">Payment received. Confirm the order to send it to the kitchen.</p>
      )}
      {canManage ? (
        (has("confirm") || steps.length > 0 || has("add_charge") || has("cancel")) && (
          <div className="flex flex-wrap gap-2 rounded-lg border border-border bg-card p-3">
            {has("confirm") && <Button onClick={() => open("confirm")}>Confirm order</Button>}
            {steps.map((a) => (
              <Button
                key={a}
                disabled={mutation.isPending}
                onClick={() => {
                  setError(null);
                  mutation.mutate(a);
                }}
              >
                {STATUS_STEP[a]!.label}
              </Button>
            ))}
            {has("add_charge") && (
              <Button variant="outline" onClick={() => open("add_charge")}>
                Record delivery charge
              </Button>
            )}
            {has("cancel") && (
              <Button variant="outline" className="text-destructive" onClick={() => open("cancel")}>
                Cancel order
              </Button>
            )}
            {error && dialog === null && (
              <p className="w-full text-sm text-destructive" role="alert">
                {error}
              </p>
            )}
          </div>
        )
      ) : (
        <p className="text-xs text-muted-foreground">
          You can view this order. Actions need the “Manage orders” permission.
        </p>
      )}

      <Dialog
        open={dialog !== null}
        onOpenChange={(v) => !v && !mutation.isPending && setDialog(null)}
      >
        <DialogContent>
          {dialog && (
            <>
              <DialogHeader>
                <DialogTitle>
                  {DIALOG_TEXT[dialog].title} <span className="font-mono">({o.reference})</span>
                </DialogTitle>
                <DialogDescription>{DIALOG_TEXT[dialog].description}</DialogDescription>
              </DialogHeader>
              {dialog === "add_charge" && (
                <div>
                  <Label htmlFor="charge-reason">Reason</Label>
                  <select
                    id="charge-reason"
                    className="mt-1.5 h-10 w-full rounded-md border border-input bg-card px-3 text-sm"
                    value={chargeReason}
                    onChange={(e) => setChargeReason(e.target.value as ExtraChargeReason)}
                  >
                    {DELIVERY_CHARGE_REASONS.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {(dialog === "approve_restricted" || dialog === "add_charge") && (
                <div>
                  <Label htmlFor="charge-amount">Extra charge before GST (S$)</Label>
                  <Input
                    id="charge-amount"
                    inputMode="decimal"
                    className="mt-1.5 h-10 w-40"
                    placeholder={dialog === "approve_restricted" ? "0.00" : "10.00"}
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                  />
                </div>
              )}
              <div>
                <Label htmlFor="action-text">
                  {NEEDS_REASON.includes(dialog) ? "Reason (required)" : "Note (optional)"}
                </Label>
                <Textarea
                  id="action-text"
                  className="mt-1.5"
                  maxLength={1000}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                />
              </div>
              {error && (
                <p className="text-sm text-destructive" role="alert">
                  {error}
                </p>
              )}
              <DialogFooter>
                <Button
                  variant="outline"
                  onClick={() => setDialog(null)}
                  disabled={mutation.isPending}
                >
                  Back
                </Button>
                <Button
                  variant={DIALOG_TEXT[dialog].destructive ? "destructive" : "default"}
                  disabled={
                    mutation.isPending ||
                    (NEEDS_REASON.includes(dialog) && text.trim() === "") ||
                    ((dialog === "approve_restricted" || dialog === "add_charge") &&
                      amount.trim() === "")
                  }
                  onClick={() => {
                    setError(null);
                    mutation.mutate(dialog);
                  }}
                >
                  {mutation.isPending ? "Saving…" : DIALOG_TEXT[dialog].confirm}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}

function ReviewPanel({
  title,
  testId,
  children,
}: {
  title: string;
  testId: string;
  children: ReactNode;
}) {
  return (
    <div
      className="space-y-1.5 rounded-lg border border-brass bg-brass/10 p-4 text-sm"
      data-testid={testId}
    >
      <h2 className="text-base font-semibold">{title}</h2>
      {children}
    </div>
  );
}
