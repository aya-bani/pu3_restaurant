import { CheckCircle2 } from "lucide-react";

import { withGst } from "@/lib/food-orders";
import { COMPLIMENTARY_LINE, type MiniLine } from "@/lib/mini-buffet";
import { formatSGD } from "@/lib/tingkat";

type Totals = {
  packages: MiniLine[];
  totalPax: number;
  foodSubtotalCents: number;
  deliveryFeeCents: number;
  gstRateBp: number;
  gstCents: number;
  totalCents: number;
  complimentary: boolean;
};

/**
 * Prices exactly as the database returned them, GST-inclusive first and before-GST second.
 * Nothing here is worked out: the inclusive figures only add the database's own GST rate.
 */
export function MiniSummary({ t }: { t: Totals }) {
  const fee = withGst(t.deliveryFeeCents, t.gstRateBp);
  const food = t.totalCents - fee;
  return (
    <div data-testid="mini-summary">
      <ul className="divide-y divide-border text-sm" aria-label="Packages">
        {t.packages.map((l) => (
          <li key={l.package_code} className="flex gap-3 py-2" data-testid="summary-package">
            <span className="min-w-0 flex-1">
              <span className="block font-medium">{l.package_name}</span>
              <span className="block text-xs text-muted-foreground">{l.pax} pax</span>
            </span>
            <span className="shrink-0 text-right tabular-nums">
              <span className="block" data-testid="summary-line-incl">
                {formatSGD(withGst(l.line_subtotal_cents, t.gstRateBp))}
              </span>
              <span className="block text-xs text-muted-foreground">
                {formatSGD(l.line_subtotal_cents)} before GST
              </span>
            </span>
          </li>
        ))}
        {t.complimentary && (
          <li className="flex gap-3 py-2" data-testid="complimentary-line">
            <span className="min-w-0 flex-1 font-medium">{COMPLIMENTARY_LINE}</span>
            <span className="shrink-0 tabular-nums">{formatSGD(0)}</span>
          </li>
        )}
      </ul>
      <dl className="mt-3 space-y-1.5 border-t border-border pt-3 text-sm">
        <Line label="Total pax" value={String(t.totalPax)} />
        <Line
          label="Food"
          value={formatSGD(food)}
          sub={`${formatSGD(t.foodSubtotalCents)} before GST`}
        />
        <Line
          label="Delivery"
          value={formatSGD(fee)}
          sub={`${formatSGD(t.deliveryFeeCents)} before GST`}
        />
        <Line label="GST included" value={formatSGD(t.gstCents)} muted />
        <div className="flex items-baseline justify-between gap-3 border-t border-border pt-2 text-base font-semibold">
          <dt>Total (incl. GST)</dt>
          <dd className="tabular-nums" data-testid="summary-total">
            {formatSGD(t.totalCents)}
          </dd>
        </div>
      </dl>
    </div>
  );
}

function Line({
  label,
  value,
  sub,
  muted,
}: {
  label: string;
  value: string;
  sub?: string;
  muted?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className={muted ? "text-muted-foreground" : undefined}>{label}</dt>
      <dd className="text-right tabular-nums">
        <span className={muted ? "text-muted-foreground" : undefined}>{value}</span>
        {sub && <span className="block text-xs text-muted-foreground">{sub}</span>}
      </dd>
    </div>
  );
}

export function PackageContents({ items }: { items: readonly string[] }) {
  return (
    <ul className="grid gap-x-4 gap-y-0.5 text-sm sm:grid-cols-2" aria-label="Included dishes">
      {items.map((i) => (
        <li key={i} className="flex items-start gap-1.5">
          <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
          {i}
        </li>
      ))}
    </ul>
  );
}
