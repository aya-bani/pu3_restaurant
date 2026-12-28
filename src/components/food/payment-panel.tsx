import { CreditCard } from "lucide-react";

import type { CustomerFoodOrder } from "@/lib/food-orders";
import { formatSGD } from "@/lib/tingkat";

/**
 * Where online payment will go. A later Stripe Checkout task plugs in here for orders the
 * database marks as payment due (AWAITING_PAYMENT or PAYMENT_FAILED). Until then there is no
 * way for a customer to pay or mark an order paid: only the server-side payment result
 * (`record_food_order_payment`) can do that.
 */
export function PaymentPanel({ order }: { order: CustomerFoodOrder }) {
  if (!order.paymentDue) return null;
  return (
    <section
      aria-label="Payment"
      className="rounded-xl border border-brass/60 bg-brass/10 p-4 sm:p-5"
    >
      <div className="flex items-start gap-3">
        <CreditCard className="mt-0.5 size-5 shrink-0 text-brass-foreground" aria-hidden="true" />
        <div>
          <h2 className="text-lg font-semibold">
            {order.status === "PAYMENT_FAILED" ? "Payment didn't go through" : "Ready for payment"}
          </h2>
          <p className="mt-1 text-sm">
            Your order is ready for payment. Online card payment is being connected.
          </p>
          <p className="mt-2 text-sm">
            Amount due: <span className="font-semibold">{formatSGD(order.totalCents)}</span> (incl.
            GST). Your order isn't confirmed until it's paid.
          </p>
        </div>
      </div>
    </section>
  );
}
