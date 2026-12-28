import type { ReactNode } from "react";

import type { OrderModifier } from "@/lib/food-orders";
import { dateFlagLabel, gstPercent, inclGstRows, withGst } from "@/lib/food-orders";
import { formatSGD } from "@/lib/tingkat";
import { cn } from "@/lib/utils";

export type PricedLine = {
  name: string;
  quantity: number;
  modifiers: OrderModifier[];
  notes: string | null;
  lineTotalCents: number;
  /** The database's GST flag for the line, when it returned one (quotes do, saved orders don't). */
  gstApplicable?: boolean | undefined;
};

/**
 * Item lines exactly as the database priced them. With the database's GST rate and a line's GST
 * flag the GST-inclusive amount is shown first; a line without a flag is labelled before GST.
 */
export function PricedLines({
  lines,
  gstRateBp,
}: {
  lines: PricedLine[];
  /** Customer screens pass the order's rate; staff screens leave it out and see before-GST lines. */
  gstRateBp?: number | undefined;
}) {
  return (
    <ul className="divide-y divide-border text-sm">
      {lines.map((l, i) => {
        const known = l.gstApplicable !== undefined;
        const main =
          l.gstApplicable && gstRateBp !== undefined
            ? withGst(l.lineTotalCents, gstRateBp)
            : l.lineTotalCents;
        return (
          <li key={i} className="flex gap-3 py-2">
            <span className="w-7 shrink-0 font-semibold tabular-nums">{l.quantity}×</span>
            <span className="min-w-0 flex-1">
              <span className="block font-medium">{l.name}</span>
              {l.modifiers.length > 0 && (
                <span className="block text-xs text-muted-foreground">
                  {l.modifiers.map((m) => m.name).join(", ")}
                </span>
              )}
              {l.notes && (
                <span className="block text-xs italic text-muted-foreground">“{l.notes}”</span>
              )}
            </span>
            <span className="shrink-0 text-right tabular-nums" data-testid="priced-line">
              <span className="block">{formatSGD(main)}</span>
              {gstRateBp !== undefined && (
                <span className="block text-xs text-muted-foreground">
                  {!known ? "before GST" : l.gstApplicable ? "incl. GST" : "no GST"}
                </span>
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The database's figures, GST-inclusive first. Delivery fees and PU3's extra charges always
 * carry GST in the database, so each is shown with GST added at the database's rate and its
 * before-GST amount beside it; the items row is the rest of the database's total, so the rows
 * add up to the total exactly. The GST line underneath shows the database's own GST figure.
 * When the total isn't final yet (a restricted address waiting for PU3's quote) it says so
 * instead of implying a price.
 */
export function PriceBreakdown({
  subtotalCents,
  deliveryFeeCents,
  extraDeliveryFeeCents,
  gstRateBp,
  gstCents,
  totalCents,
  totalIsFinal,
  isDelivery,
  feeLabel,
  dateFlag,
  className,
}: {
  subtotalCents: number;
  deliveryFeeCents: number;
  extraDeliveryFeeCents: number;
  gstRateBp: number;
  gstCents: number;
  totalCents: number;
  totalIsFinal: boolean;
  isDelivery: boolean;
  feeLabel?: string | undefined;
  dateFlag?: string | null;
  className?: string;
}) {
  const flag = dateFlagLabel(dateFlag);
  const incl = inclGstRows({ totalCents, deliveryFeeCents, extraDeliveryFeeCents, gstRateBp });
  return (
    <dl className={cn("space-y-1.5 text-sm", className)} aria-label="Price breakdown">
      <Row label="Items" testId="items-row" before={subtotalCents}>
        {formatSGD(incl.items)}
      </Row>
      {isDelivery ? (
        <Row
          label={`Delivery fee${feeLabel ? ` (${feeLabel})` : ""}${flag ? ` · ${flag}` : ""}`}
          testId="delivery-fee-row"
          before={deliveryFeeCents}
        >
          {formatSGD(incl.deliveryFee)}
        </Row>
      ) : (
        <Row label="Delivery fee">No delivery fee (takeaway)</Row>
      )}
      {extraDeliveryFeeCents > 0 && (
        <Row
          label="Additional delivery charge"
          testId="extra-fee-row"
          before={extraDeliveryFeeCents}
        >
          {formatSGD(incl.extraDeliveryFee)}
        </Row>
      )}
      {isDelivery && !totalIsFinal && (
        <Row label="Additional delivery charge">To be confirmed by PU3</Row>
      )}
      <div className="flex items-baseline justify-between gap-3 border-t border-border pt-2">
        <dt className="text-base font-semibold">
          {totalIsFinal ? "Total (incl. GST)" : "Total so far (incl. GST)"}
        </dt>
        <dd className="text-xl font-bold tabular-nums" data-testid="order-total">
          {formatSGD(totalCents)}
        </dd>
      </div>
      <div className="flex items-baseline justify-between gap-3 text-xs text-muted-foreground">
        <dt>Includes GST ({gstPercent(gstRateBp)})</dt>
        <dd className="tabular-nums" data-testid="gst-amount">
          {formatSGD(gstCents)}
        </dd>
      </div>
      {!totalIsFinal && (
        <p className="text-xs text-muted-foreground">
          The final total will include the additional delivery charge PU3 confirms.
        </p>
      )}
    </dl>
  );
}

function Row({
  label,
  children,
  before,
  testId,
}: {
  label: string;
  children: ReactNode;
  /** The amount before GST, shown under the GST-inclusive one. */
  before?: number;
  testId?: string;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3" data-testid={testId}>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right tabular-nums">
        <span className="block font-medium">
          {children}
          {before !== undefined && (
            <span className="font-normal text-muted-foreground"> incl. GST</span>
          )}
        </span>
        {before !== undefined && (
          <span className="block text-xs text-muted-foreground">
            {formatSGD(before)} before GST
          </span>
        )}
      </dd>
    </div>
  );
}
