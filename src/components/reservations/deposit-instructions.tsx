import {
  DEPOSIT_PAYMENT,
  depositPaymentReference,
  type CustomerReservation,
} from "@/lib/reservations";
import { formatSGD } from "@/lib/tingkat";

/** How to pay the reservation deposit. PU3's payment details are public by design. */
export function DepositInstructions({ reservation: r }: { reservation: CustomerReservation }) {
  const amount = formatSGD(r.depositAmountCents);
  return (
    <section
      aria-label="How to pay the deposit"
      className="mt-4 space-y-3 rounded-lg border border-border bg-background p-4 text-sm"
    >
      <dl className="grid gap-3 sm:grid-cols-2">
        <div>
          <dt className="text-muted-foreground">Deposit amount</dt>
          <dd className="text-lg font-bold">{amount}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">PayNow</dt>
          <dd>
            UEN <span className="font-mono font-semibold">{DEPOSIT_PAYMENT.paynowUen}</span>
            <br />
            {DEPOSIT_PAYMENT.paynowName}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">OCBC bank transfer</dt>
          <dd>
            Account <span className="font-mono font-semibold">{DEPOSIT_PAYMENT.ocbcAccount}</span>
            <br />
            {DEPOSIT_PAYMENT.paynowName}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Payment reference</dt>
          <dd>
            Customer name + reservation date
            <br />
            Yours:{" "}
            <span className="font-mono font-semibold">
              {depositPaymentReference(r.name, r.date)}
            </span>
            <span className="block text-xs text-muted-foreground">Example: Sarah Tan 18 Dec</span>
          </dd>
        </div>
      </dl>
      <p className="font-medium">
        Your {amount} deposit will be offset against your final restaurant bill.
      </p>
    </section>
  );
}
