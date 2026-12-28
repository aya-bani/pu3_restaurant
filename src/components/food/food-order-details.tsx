import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, CheckCircle2, Clock, Info, MapPin, Truck } from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { Note } from "@/components/reservations/reservation-details";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  canCustomerCancelFood,
  FOOD_OUTCOME_LABELS,
  foodOutcomeMessage,
  fulfilmentLabel,
  PAYMENT_STATUS_LABELS,
  pendingReviews,
  rejectedReview,
  type CustomerFoodOrder,
} from "@/lib/food-orders";
import {
  cancelGuestFoodOrder,
  cancelMyFoodOrder,
  getMyFoodOrder,
  lookupGuestFoodOrder,
} from "@/lib/food-orders.functions";
import { formatDateLong, formatTime12 } from "@/lib/reservations";
import { foodOrderKey, MY_FOOD_ORDERS_KEY, type FoodAccess } from "./access";
import { PaymentPanel } from "./payment-panel";
import { PriceBreakdown, PricedLines } from "./price-breakdown";
import { FoodStatusBadge } from "./status-badge";

export const SPECIFIC_TIME_NOTICE =
  "Specific-time delivery is subject to logistics availability. You will only be asked to pay after PU3 approves the request.";

/** Keeps one order fresh from the database, starting from what the caller already has. */
export function useLiveFoodOrder(initial: CustomerFoodOrder, access: FoodAccess) {
  const queryClient = useQueryClient();
  const lookup = useServerFn(lookupGuestFoodOrder);
  const mine = useServerFn(getMyFoodOrder);
  const key = foodOrderKey(initial.reference);
  const query = useQuery({
    queryKey: key,
    initialData: initial,
    staleTime: 15_000,
    // While PU3 is reviewing, check now and then so an approval shows without a reload.
    refetchInterval: (q) => (q.state.data?.status === "PENDING_REVIEW" ? 30_000 : false),
    queryFn: async () => {
      const found =
        access.kind === "guest"
          ? (
              await lookup({
                data: { reference: initial.reference, mobile: access.mobile, email: access.email },
              })
            ).order
          : (await mine({ data: { reference: initial.reference } })).order;
      return found ?? queryClient.getQueryData<CustomerFoodOrder>(key) ?? initial;
    },
  });
  return {
    order: query.data,
    refreshing: query.isFetching,
    refresh: () => query.refetch(),
    replace: (o: CustomerFoodOrder) => {
      queryClient.setQueryData(key, o);
      if (access.kind === "mine")
        void queryClient.invalidateQueries({ queryKey: MY_FOOD_ORDERS_KEY });
    },
  };
}

/** Everything a customer can see and do with one Delivery or Takeaway order. */
export function FoodOrderDetails({
  initial,
  access,
  justCreated = false,
}: {
  initial: CustomerFoodOrder;
  access: FoodAccess;
  justCreated?: boolean;
}) {
  const { order: o, refresh, refreshing, replace } = useLiveFoodOrder(initial, access);
  const d = o.delivery;

  return (
    <article
      aria-label={`Order ${o.reference}`}
      className="overflow-hidden rounded-2xl border border-border bg-card shadow-soft"
    >
      <header className="border-b border-border bg-primary/5 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
            {o.type === "DELIVERY" ? "Delivery order" : "Takeaway order"}
          </p>
          <FoodStatusBadge status={o.status} />
        </div>
        <p
          className="mt-1 font-mono text-2xl font-bold tracking-wider text-primary sm:text-3xl"
          data-testid="order-reference"
        >
          {o.reference}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          Keep this reference. You'll need it with your mobile and email to find this order.
        </p>
      </header>

      <div className="space-y-5 p-5 sm:p-6">
        <StatusMessage o={o} justCreated={justCreated} />
        <PaymentPanel order={o} />

        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-3">
          <Fact label="Date">{formatDateLong(o.date)}</Fact>
          <Fact label="Time">{fulfilmentLabel(o)}</Fact>
          <Fact label="Payment">{PAYMENT_STATUS_LABELS[o.paymentStatus]}</Fact>
          <Fact label="Name">{o.name}</Fact>
          {o.type === "TAKEAWAY" && <Fact label="Pickup">PU3 Restaurant</Fact>}
          {d && (
            <Fact label="Deliver to" wide>
              {d.address}
              {d.unitNumber ? `, ${d.unitNumber}` : ""}, Singapore {d.postalCode}
              {d.instructions && (
                <span className="block text-xs font-normal text-muted-foreground">
                  {d.instructions}
                </span>
              )}
            </Fact>
          )}
        </dl>

        <section aria-label="Items">
          <h2 className="mb-1 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            Your order
          </h2>
          <PricedLines
            lines={o.items.map((i) => ({
              name: i.name,
              quantity: i.quantity,
              modifiers: i.modifiers,
              notes: i.notes,
              lineTotalCents: i.lineTotalCents,
            }))}
            gstRateBp={o.gstRateBp}
          />
          <PriceBreakdown
            className="mt-3 border-t border-border pt-3"
            subtotalCents={o.subtotalCents}
            deliveryFeeCents={o.deliveryFeeCents}
            extraDeliveryFeeCents={o.extraDeliveryFeeCents}
            gstRateBp={o.gstRateBp}
            gstCents={o.gstCents}
            totalCents={o.totalCents}
            totalIsFinal={o.totalIsFinal}
            isDelivery={o.type === "DELIVERY"}
            feeLabel={d?.isSpecificTime ? "specific time" : undefined}
          />
        </section>

        {o.customerNotes && (
          <div className="text-sm">
            <p className="text-muted-foreground">Your notes</p>
            <p className="mt-0.5 whitespace-pre-line">{o.customerNotes}</p>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3 border-t border-border pt-4">
          <Button
            variant="outline"
            className="h-11"
            onClick={() => void refresh()}
            disabled={refreshing}
          >
            {refreshing ? "Checking…" : "Refresh status"}
          </Button>
          <CancelSection o={o} access={access} onCancelled={replace} />
        </div>
      </div>
    </article>
  );
}

function StatusMessage({ o, justCreated }: { o: CustomerFoodOrder; justCreated: boolean }) {
  const reviews = pendingReviews(o);
  const d = o.delivery;
  switch (o.status) {
    case "PENDING_REVIEW":
      return (
        <div className="space-y-3">
          <Note icon={<Clock className="size-5" />} tone="brass" strong>
            {justCreated ? "Thank you — your order request has been sent. " : ""}
            PU3 is reviewing your order. It is not confirmed and you won't be asked to pay until PU3
            approves it.
            {reviews.specificTime && reviews.restricted && (
              <> Both reviews below need to be approved before payment opens.</>
            )}
          </Note>
          {(reviews.specificTime || d?.specificTimeStatus === "APPROVED") && d?.requestedTime && (
            <Note
              icon={<Truck className="size-5" />}
              tone={reviews.specificTime ? "muted" : "good"}
            >
              <span className="font-semibold">
                Specific-time request: {formatTime12(d.requestedTime)} ·{" "}
                {reviews.specificTime ? "waiting for PU3" : "approved"}
              </span>
              <br />
              {SPECIFIC_TIME_NOTICE}
            </Note>
          )}
          {reviews.restricted && (
            <Note icon={<MapPin className="size-5" />} tone="muted">
              <span className="font-semibold">Delivery quote required</span>
              <br />
              PU3 needs to confirm the additional delivery charge for this address before payment.
              We'll update your total once it's confirmed.
            </Note>
          )}
        </div>
      );
    case "AWAITING_PAYMENT":
    case "PAYMENT_FAILED":
      return justCreated ? (
        <Note icon={<CheckCircle2 className="size-5" />} tone="good" strong>
          Your order has been created. It will be confirmed once payment is complete.
        </Note>
      ) : null;
    case "PAID":
      return (
        <Note icon={<CheckCircle2 className="size-5" />} tone="good" strong>
          Payment received. PU3 will confirm your order shortly.
        </Note>
      );
    case "CONFIRMED":
      return (
        <Note icon={<CheckCircle2 className="size-5" />} tone="good" strong>
          Your order is confirmed. Thank you!
        </Note>
      );
    case "PREPARING":
      return (
        <Note icon={<CheckCircle2 className="size-5" />} tone="good" strong>
          The kitchen is preparing your order.
        </Note>
      );
    case "READY":
      return (
        <Note icon={<CheckCircle2 className="size-5" />} tone="good" strong>
          {o.type === "TAKEAWAY"
            ? "Your order is ready for pickup at PU3 Restaurant."
            : "Your order is ready and will be on its way soon."}
        </Note>
      );
    case "OUT_FOR_DELIVERY":
      return (
        <Note icon={<Truck className="size-5" />} tone="good" strong>
          Your order is out for delivery.
        </Note>
      );
    case "COMPLETED":
      return (
        <Note icon={<CheckCircle2 className="size-5" />} tone="muted" strong>
          This order is complete. Thank you for ordering from PU3.
        </Note>
      );
    case "CANCELLED": {
      const rejected = rejectedReview(o);
      if (rejected) {
        return (
          <Note icon={<AlertTriangle className="size-5" />} tone="warn" strong>
            {rejected === "specificTime"
              ? "Sorry — PU3 couldn't fulfil the exact delivery time you requested, so this request was closed. Nothing was charged."
              : "Sorry — PU3 couldn't arrange delivery to this address, so this request was closed. Nothing was charged."}{" "}
            <Link to="/order-food" className="font-semibold underline underline-offset-4">
              {rejected === "specificTime"
                ? "Start a new order with a standard delivery window"
                : "Start a new order"}
            </Link>
            .
          </Note>
        );
      }
      return (
        <Note icon={<Info className="size-5" />} tone="muted" strong>
          This order was cancelled.
          {o.cancellationOutcome && (
            <>
              {" "}
              <span className="font-semibold" data-testid="cancellation-outcome">
                {FOOD_OUTCOME_LABELS[o.cancellationOutcome]}.
              </span>{" "}
              {foodOutcomeMessage(o.cancellationOutcome)}
            </>
          )}
        </Note>
      );
    }
    case "DRAFT":
      return null;
  }
}

function CancelSection({
  o,
  access,
  onCancelled,
}: {
  o: CustomerFoodOrder;
  access: FoodAccess;
  onCancelled: (o: CustomerFoodOrder) => void;
}) {
  const cancelGuest = useServerFn(cancelGuestFoodOrder);
  const cancelMine = useServerFn(cancelMyFoodOrder);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!canCustomerCancelFood(o)) return null;
  const paid = o.paymentStatus === "PAID";

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      const input = { reference: o.reference, reason: reason.trim() || null };
      const result =
        access.kind === "guest"
          ? await cancelGuest({ data: { ...input, mobile: access.mobile, email: access.email } })
          : await cancelMine({ data: input });
      if (!result.ok) {
        setError(result.message);
        return;
      }
      onCancelled(result.order);
      setOpen(false);
      toast.success("Your order is cancelled");
    } catch {
      setError("We couldn't cancel just now. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button variant="outline" className="h-11" onClick={() => setOpen(true)}>
        Cancel order
      </Button>
      <AlertDialog open={open} onOpenChange={(v) => !busy && setOpen(v)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cancel order {o.reference}?</AlertDialogTitle>
            <AlertDialogDescription>
              {formatDateLong(o.date)} · {fulfilmentLabel(o)}.{" "}
              {paid
                ? "This order has been paid. PU3 records the outcome when you cancel: more than 24 hours ahead is normally refund eligible; closer to the time, PU3 normally issues a credit note instead. You'll see the result straight away."
                : "No payment has been taken, so nothing is charged."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div>
            <Label htmlFor={`cancel-reason-${o.reference}`}>
              Reason <span className="font-normal text-muted-foreground">(optional)</span>
            </Label>
            <Textarea
              id={`cancel-reason-${o.reference}`}
              className="mt-1.5"
              maxLength={1000}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
          {error && (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Keep order</AlertDialogCancel>
            <Button variant="destructive" onClick={confirm} disabled={busy}>
              {busy ? "Cancelling…" : "Yes, cancel"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function Fact({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? "col-span-2 sm:col-span-3" : undefined}>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-medium">{children}</dd>
    </div>
  );
}
