import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  CANCELLATION_OUTCOME_LABELS,
  balanceOutstandingCents,
  corporateNeedLabel,
  customerCanCancel,
  formatCents,
  setupLabel,
  statusMessage,
  type CustomerCateringOrder,
} from "@/lib/catering";
import { cancelGuestCatering, cancelMyCatering } from "@/lib/catering.functions";
import { formatDateLong, formatTime12 } from "@/lib/reservations";
import type { CateringAccess } from "./remembered-order";
import { CateringPriceBreakdown } from "./price-breakdown";
import { CateringPaymentBadge, CateringStatusBadge } from "./status-badge";

export function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 px-4 py-3 sm:flex-row sm:gap-4">
      <dt className="text-muted-foreground sm:w-40 sm:shrink-0">{label}</dt>
      <dd className="min-w-0 flex-1 whitespace-pre-line break-words">{children}</dd>
    </div>
  );
}

export function CateringRequestDetails({
  initial,
  access,
  justCreated,
}: {
  initial: CustomerCateringOrder;
  access: CateringAccess;
  justCreated: boolean;
}) {
  const [order, setOrder] = useState(initial);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cancelMine = useServerFn(cancelMyCatering);
  const cancelGuest = useServerFn(cancelGuestCatering);

  const cancel = async () => {
    setBusy(true);
    setError(null);
    try {
      const result =
        access.kind === "mine"
          ? await cancelMine({ data: { reference: order.reference, reason: null } })
          : await cancelGuest({
              data: {
                reference: order.reference,
                mobile: access.mobile,
                email: access.email,
                reason: null,
              },
            });
      if (result.ok) {
        setOrder(result.order);
        setConfirming(false);
      } else {
        setError(result.message);
      }
    } catch {
      setError("We couldn't cancel just now. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const open = !["COMPLETED", "DECLINED", "CANCELLED"].includes(order.status);
  const outstanding = balanceOutstandingCents(order);
  const showPaid =
    order.paidCents > 0 || ["CONFIRMED", "COMPLETED", "AWAITING_DEPOSIT"].includes(order.status);

  return (
    <article aria-label={`Catering request ${order.reference}`} className="space-y-5">
      <header className="rounded-2xl border border-border bg-card p-5 shadow-soft sm:p-6">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
          {justCreated ? "Request received" : "Catering request"}
        </p>
        <h1 className="mt-1 font-mono text-2xl font-bold tracking-wider text-primary sm:text-3xl">
          {order.reference}
        </h1>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <CateringStatusBadge status={order.status} />
          <CateringPaymentBadge status={order.paymentStatus} />
        </div>
        <p className="mt-3 text-sm">{statusMessage(order)}</p>
        {justCreated && (
          <p className="mt-2 text-sm text-muted-foreground">
            Keep your reference. To see this request again you'll need it with your mobile and
            email, or sign in to your PU3 account.
          </p>
        )}
      </header>

      <dl
        aria-label="Request details"
        className="divide-y divide-border rounded-2xl border border-border bg-card text-sm shadow-soft"
      >
        <Row label="Package">
          {order.packageName} · {order.pax} pax
        </Row>
        {order.selections.length > 0 && (
          <Row label="Menu">
            {order.selections.map((s) => `${s.courseName}: ${s.optionName}`).join("\n")}
          </Row>
        )}
        <Row label="Event">
          {formatDateLong(order.eventDate)}
          {order.eventType ? ` · ${order.eventType}` : ""}
          {"\n"}Serving {formatTime12(order.serveTime)} · Collection{" "}
          {formatTime12(order.collectionTime)}
          {order.collectionNextDay ? " the next day" : ""}
        </Row>
        <Row label="Venue">
          {order.venueName}
          {"\n"}
          {order.venueAddress}
          {order.unitNumber ? `, ${order.unitNumber}` : ""}, Singapore {order.postalCode}
        </Row>
        <Row label="Setup">
          {setupLabel(order.setupType)}
          {order.setupOther ? `\n${order.setupOther}` : ""}
        </Row>
        {order.companyName && (
          <Row label="Company">
            {order.companyName}
            {order.corporateNeeds.length > 0
              ? `\n${order.corporateNeeds.map(corporateNeedLabel).join(", ")}`
              : ""}
            {order.poNumber ? `\nPO ${order.poNumber}` : ""}
          </Row>
        )}
        {order.customerNotes && <Row label="Your notes">{order.customerNotes}</Row>}
      </dl>

      <CateringPriceBreakdown
        p={order}
        estimate={!order.priceIsFinal}
        deposit={order.paymentTerms === "DEPOSIT_50"}
      />

      {showPaid && (
        <dl
          aria-label="Payment"
          className="space-y-1.5 rounded-2xl border border-border bg-card p-5 text-sm shadow-soft"
        >
          <div className="flex justify-between gap-4">
            <dt>Paid so far</dt>
            <dd className="tabular-nums">{formatCents(order.paidCents)}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt>Balance outstanding</dt>
            <dd className="tabular-nums">{formatCents(outstanding)}</dd>
          </div>
          {order.paymentDueOn && (
            <div className="flex justify-between gap-4 text-muted-foreground">
              <dt>Payment due</dt>
              <dd>{formatDateLong(order.paymentDueOn)}</dd>
            </div>
          )}
        </dl>
      )}

      {order.status === "CANCELLED" && order.cancellationOutcome && (
        <p className="rounded-xl bg-muted p-3 text-sm" role="status">
          {CANCELLATION_OUTCOME_LABELS[order.cancellationOutcome] ??
            "PU3 will be in touch about next steps."}
        </p>
      )}

      {open && (
        <div className="space-y-3">
          {customerCanCancel(order.status) ? (
            confirming ? (
              <div className="rounded-xl border border-border p-4 text-sm">
                <p className="font-medium">Cancel this request?</p>
                <div className="mt-3 flex gap-3">
                  <Button variant="destructive" disabled={busy} onClick={cancel}>
                    Yes, cancel
                  </Button>
                  <Button variant="outline" disabled={busy} onClick={() => setConfirming(false)}>
                    Keep it
                  </Button>
                </div>
              </div>
            ) : (
              <Button variant="outline" className="h-11" onClick={() => setConfirming(true)}>
                Cancel request
              </Button>
            )
          ) : (
            <p className="text-sm text-muted-foreground">
              Please contact PU3 if you need to discuss changes or cancellation.
            </p>
          )}
          {error && (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          )}
        </div>
      )}
    </article>
  );
}
