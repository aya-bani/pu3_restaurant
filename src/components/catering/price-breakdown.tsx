import { formatCents, gstPercentLabel, perPaxInclusive } from "@/lib/catering";
import { formatDateLong } from "@/lib/reservations";

/** The fields a quote and a saved order share. */
export type PricedCatering = {
  packageName: string;
  pax: number;
  basePricePerPaxCents: number;
  optionsPerPaxCents: number;
  foodSubtotalCents: number;
  setupFeeCents: number;
  adjustmentsCents: number;
  gstRateBp: number;
  gstCents: number;
  totalCents: number;
  depositDueCents: number;
  balanceAfterDepositCents: number;
  balanceDueOn: string;
  eventDate: string;
  selections: { courseName: string; optionName: string; surchargePerPaxCents: number }[];
};

function Row({ label, value, muted }: { label: string; value: string; muted?: boolean }) {
  return (
    <div
      className={
        muted ? "flex justify-between gap-4 text-muted-foreground" : "flex justify-between gap-4"
      }
    >
      <dt>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}

/**
 * Price lines for a quote or a request. The total including GST leads; amounts before GST
 * are secondary. Every figure comes from the database.
 */
export function CateringPriceBreakdown({
  p,
  estimate = true,
  deposit = true,
}: {
  p: PricedCatering;
  /** An estimate until PU3 approves the request. */
  estimate?: boolean;
  deposit?: boolean;
}) {
  const surcharged = p.selections.filter((s) => s.surchargePerPaxCents !== 0);
  return (
    <section
      aria-label="Price"
      className="rounded-2xl border border-border bg-card p-5 shadow-soft"
    >
      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
        {estimate ? "Estimated price" : "Price"}
      </p>
      <p className="mt-1 text-3xl font-semibold text-primary" data-testid="catering-total">
        {formatCents(p.totalCents)}
      </p>
      <p className="text-sm text-muted-foreground">
        {estimate ? "Estimated total" : "Total"}, including {gstPercentLabel(p.gstRateBp)} GST
      </p>
      <dl className="mt-4 space-y-1.5 text-sm">
        <Row
          label={`${p.packageName} · ${p.pax} pax`}
          value={`${perPaxInclusive(p.basePricePerPaxCents, p.gstRateBp)} incl. GST`}
        />
        {surcharged.map((s) => (
          <Row
            key={`${s.courseName}-${s.optionName}`}
            label={`${s.optionName}`}
            value={`${s.surchargePerPaxCents > 0 ? "+" : ""}${perPaxInclusive(s.surchargePerPaxCents, p.gstRateBp)}`}
          />
        ))}
        <Row label="Food subtotal" value={`${formatCents(p.foodSubtotalCents)} before GST`} muted />
        <Row
          label="Setup and teardown"
          value={`${formatCents(p.setupFeeCents)} before GST`}
          muted
        />
        {p.adjustmentsCents !== 0 && (
          <Row label="Adjustments" value={`${formatCents(p.adjustmentsCents)} before GST`} muted />
        )}
        <Row
          label={`GST (${gstPercentLabel(p.gstRateBp)})`}
          value={formatCents(p.gstCents)}
          muted
        />
        <div className="flex justify-between gap-4 border-t border-border pt-2 font-semibold">
          <dt>{estimate ? "Estimated total" : "Total"}</dt>
          <dd className="tabular-nums">{formatCents(p.totalCents)}</dd>
        </div>
      </dl>
      {deposit && (
        <dl className="mt-4 space-y-1.5 rounded-xl bg-muted/50 p-3 text-sm">
          <Row label="Deposit (50%)" value={formatCents(p.depositDueCents)} />
          <Row label="Balance" value={formatCents(p.balanceAfterDepositCents)} />
          <Row label="Balance due by" value={formatDateLong(p.balanceDueOn)} muted />
        </dl>
      )}
      <p className="mt-3 text-xs text-muted-foreground">
        Event on {formatDateLong(p.eventDate)}.{" "}
        {estimate ? "This is an estimate, not a confirmed price or booking." : null}
      </p>
    </section>
  );
}
