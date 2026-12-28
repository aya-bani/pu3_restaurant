import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, CheckCircle2, Clock, Info, Truck } from "lucide-react";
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
import { formatSgPhone } from "@/lib/account";
import { CONTACT } from "@/lib/contact";
import {
  deliveryWindowLabel,
  MINI_OUTCOME_LABELS,
  MINI_PAYMENT_LABELS,
  MINI_STATUS_LABELS,
  MINI_STATUS_TONES,
  miniOutcomeMessage,
  PAYMENT_NOT_LIVE_COPY,
  PAYMENT_NOT_LIVE_TITLE,
  type MiniOrder,
} from "@/lib/mini-buffet";
import {
  cancelGuestMiniBuffet,
  cancelMyMiniBuffet,
  getMyMiniBuffetOrder,
  lookupGuestMiniBuffet,
} from "@/lib/mini-buffet.functions";
import { formatDateLong } from "@/lib/reservations";
import { cn } from "@/lib/utils";
import { miniOrderKey, MY_MINI_ORDERS_KEY, type MiniAccess } from "./remembered";
import { MiniSummary, PackageContents } from "./summary";

const TONES = {
  good: "bg-primary/10 text-primary",
  warn: "bg-brass/30 text-brass-foreground",
  muted: "bg-muted text-muted-foreground",
  bad: "bg-destructive/10 text-destructive",
};

export function MiniStatusBadge({ status }: { status: MiniOrder["status"] }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap",
        TONES[MINI_STATUS_TONES[status]],
      )}
    >
      {MINI_STATUS_LABELS[status]}
    </span>
  );
}

/** Keeps one order fresh from the database, starting from what the caller already has. */
export function useLiveMiniOrder(initial: MiniOrder, access: MiniAccess) {
  const queryClient = useQueryClient();
  const lookup = useServerFn(lookupGuestMiniBuffet);
  const mine = useServerFn(getMyMiniBuffetOrder);
  const key = miniOrderKey(initial.order_reference);
  const query = useQuery({
    queryKey: key,
    initialData: initial,
    staleTime: 15_000,
    queryFn: async () => {
      const found =
        access.kind === "guest"
          ? (
              await lookup({
                data: {
                  reference: initial.order_reference,
                  mobile: access.mobile,
                  email: access.email,
                },
              })
            ).order
          : (await mine({ data: { reference: initial.order_reference } })).order;
      return found ?? queryClient.getQueryData<MiniOrder>(key) ?? initial;
    },
  });
  return {
    order: query.data,
    refreshing: query.isFetching,
    refresh: () => query.refetch(),
    replace: (o: MiniOrder) => {
      queryClient.setQueryData(key, o);
      if (access.kind === "mine")
        void queryClient.invalidateQueries({ queryKey: MY_MINI_ORDERS_KEY });
    },
  };
}

/** Everything a customer can see and do with one Mini Buffet order. */
export function MiniOrderDetails({
  initial,
  access,
  justCreated = false,
}: {
  initial: MiniOrder;
  access: MiniAccess;
  justCreated?: boolean;
}) {
  const { order: o, refresh, refreshing, replace } = useLiveMiniOrder(initial, access);
  const when = deliveryWindowLabel(o);

  return (
    <article
      aria-label={`Order ${o.order_reference}`}
      className="overflow-hidden rounded-2xl border border-border bg-card shadow-soft"
    >
      <header className="border-b border-border bg-primary/5 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
            Mini Buffet order
          </p>
          <MiniStatusBadge status={o.status} />
        </div>
        <p
          className="mt-1 font-mono text-2xl font-bold tracking-wider text-primary sm:text-3xl"
          data-testid="order-reference"
        >
          {o.order_reference}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          Keep this reference. You'll need it with your mobile and email to find this order.
        </p>
      </header>

      <div className="space-y-5 p-5 sm:p-6">
        <StatusMessage o={o} justCreated={justCreated} />

        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-3">
          <Fact label="Delivery date">{formatDateLong(o.delivery_date)}</Fact>
          <Fact label="Delivery window">{when}</Fact>
          <Fact label="Payment">{MINI_PAYMENT_LABELS[o.payment_status]}</Fact>
          <Fact label="Name">{o.customer_name}</Fact>
          {o.delivery_contact_name && (
            <Fact label="Delivery contact">
              {o.delivery_contact_name}
              {o.delivery_contact_mobile ? ` · ${formatSgPhone(o.delivery_contact_mobile)}` : ""}
            </Fact>
          )}
          <Fact label="Total pax">{o.total_pax}</Fact>
          <Fact label="Deliver to" wide>
            {o.delivery_address}
            {o.unit_number ? `, ${o.unit_number}` : ""}, Singapore {o.postal_code}
            {o.delivery_notes && (
              <span className="block text-xs font-normal text-muted-foreground">
                {o.delivery_notes}
              </span>
            )}
          </Fact>
        </dl>

        <section aria-label="Packages" className="space-y-4">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            Your order
          </h2>
          {o.packages.map((l) => (
            <div
              key={l.package_code}
              className="rounded-xl border border-border p-3"
              data-testid="order-package"
            >
              <p className="font-medium">
                {l.package_name}{" "}
                <span className="font-normal text-muted-foreground">· {l.pax} pax</span>
              </p>
              <div className="mt-2">
                <PackageContents items={l.included_items} />
              </div>
            </div>
          ))}
          <MiniSummary
            t={{
              packages: o.packages,
              totalPax: o.total_pax,
              foodSubtotalCents: o.food_subtotal_cents,
              deliveryFeeCents: o.delivery_fee_cents,
              gstRateBp: o.gst_rate_bp,
              gstCents: o.gst_cents,
              totalCents: o.total_cents,
              complimentary: o.complimentary_teh_tarik_3l,
            }}
          />
        </section>

        {o.customer_notes && (
          <div className="text-sm">
            <p className="text-muted-foreground">Your notes</p>
            <p className="mt-0.5 whitespace-pre-line">{o.customer_notes}</p>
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
        {!o.can_cancel && o.status !== "CANCELLED" && o.status !== "COMPLETED" && (
          <p className="text-xs text-muted-foreground" data-testid="contact-to-cancel">
            To change or cancel this order, please contact PU3 on {CONTACT.phoneDisplay}.
          </p>
        )}
      </div>
    </article>
  );
}

function StatusMessage({ o, justCreated }: { o: MiniOrder; justCreated: boolean }) {
  switch (o.status) {
    case "AWAITING_PAYMENT":
      return (
        <div className="space-y-3">
          {justCreated && (
            <Note icon={<CheckCircle2 className="size-5" />} tone="good" strong>
              Your Mini Buffet order has been saved. It is not confirmed yet.
            </Note>
          )}
          <Note icon={<Clock className="size-5" />} tone="brass" strong>
            <span data-testid="awaiting-payment">{PAYMENT_NOT_LIVE_TITLE}</span>
            <br />
            <span className="font-normal">{PAYMENT_NOT_LIVE_COPY}</span>
          </Note>
        </div>
      );
    case "PAYMENT_FAILED":
      return (
        <Note icon={<AlertTriangle className="size-5" />} tone="warn" strong>
          Payment didn't go through. Please contact PU3 on {CONTACT.phoneDisplay}.
        </Note>
      );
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
    case "CANCELLED":
      return (
        <Note icon={<Info className="size-5" />} tone="muted" strong>
          This order was cancelled.
          {o.cancellation_outcome && (
            <>
              {" "}
              <span className="font-semibold" data-testid="cancellation-outcome">
                {MINI_OUTCOME_LABELS[o.cancellation_outcome] ?? o.cancellation_outcome}.
              </span>{" "}
              {miniOutcomeMessage(o.cancellation_outcome)}
            </>
          )}
        </Note>
      );
  }
}

function CancelSection({
  o,
  access,
  onCancelled,
}: {
  o: MiniOrder;
  access: MiniAccess;
  onCancelled: (o: MiniOrder) => void;
}) {
  const cancelGuest = useServerFn(cancelGuestMiniBuffet);
  const cancelMine = useServerFn(cancelMyMiniBuffet);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Only while the database says so (nothing paid, not yet confirmed).
  if (!o.can_cancel) return null;

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      const input = { reference: o.order_reference, reason: reason.trim() || null };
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
            <AlertDialogTitle>Cancel order {o.order_reference}?</AlertDialogTitle>
            <AlertDialogDescription>
              {formatDateLong(o.delivery_date)} · {deliveryWindowLabel(o)}. No payment has been
              taken, so nothing is charged.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div>
            <Label htmlFor={`cancel-reason-${o.order_reference}`}>
              Reason <span className="font-normal text-muted-foreground">(optional)</span>
            </Label>
            <Textarea
              id={`cancel-reason-${o.order_reference}`}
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
