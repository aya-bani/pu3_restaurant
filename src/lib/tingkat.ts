import { z } from "zod";

// Client-safe rules for Ramadan Tingkat 2027. The database repeats the price rule
// (public.tingkat_price_cents) so a customer can never set their own price.

export const PROGRAMME = {
  name: "Ramadan Tingkat 2027",
  dates: "8 February – 5 March 2027",
  days: "Monday to Friday",
  deliveryDays: 20,
} as const;

export const PAX_OPTIONS = [2, 3, 4, 5, 6] as const;
export type Pax = (typeof PAX_OPTIONS)[number];

const PRICE_CENTS: Record<Pax, number> = {
  2: 67800,
  3: 89800,
  4: 111800,
  5: 133800,
  6: 155800,
};

export function isPax(value: unknown): value is Pax {
  return typeof value === "number" && (PAX_OPTIONS as readonly number[]).includes(value);
}

export function priceCentsForPax(pax: Pax): number {
  return PRICE_CENTS[pax];
}

export function formatSGD(cents: number): string {
  const hasCents = cents % 100 !== 0;
  return `$${(cents / 100).toLocaleString("en-SG", {
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;
}

/** Price per person per delivery day, in cents. */
export function perPersonPerDayCents(pax: Pax): number {
  return Math.round(priceCentsForPax(pax) / (pax * PROGRAMME.deliveryDays));
}

export const ORDER_STATUSES = [
  "ORDER SUBMITTED",
  "AWAITING PAYMENT",
  "PAYMENT CHECK",
  "CONFIRMED",
  "ACTIVE",
  "COMPLETED",
  "CANCELLED",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const PAYMENT_STATUSES = ["UNPAID", "PAID", "REFUNDED"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

/** Accepts "+65 9123 4567", "6591234567" or "91234567" and returns the 8 digits. */
export function normalisePhone(input: string): string {
  const digits = input.replace(/[\s\-()+]/g, "");
  return digits.length === 10 && digits.startsWith("65") ? digits.slice(2) : digits;
}

const phoneSchema = z
  .string()
  .trim()
  .max(20, "Enter a valid Singapore mobile number")
  .transform(normalisePhone)
  .pipe(z.string().regex(/^[3689]\d{7}$/, "Enter a valid 8-digit Singapore number"));

export const orderSchema = z.object({
  pax: z.number().int().min(2).max(6),
  fullName: z.string().trim().min(1, "Enter your name").max(100, "Name is too long"),
  email: z.string().trim().email("Enter a valid email address").max(255, "Email is too long"),
  phone: phoneSchema,
  address: z.string().trim().min(1, "Enter your delivery address").max(300, "Address is too long"),
  postalCode: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Enter a 6-digit postal code"),
  unitNumber: z.string().trim().max(20, "Unit number is too long"),
  instructions: z.string().trim().max(500, "Keep instructions under 500 characters"),
});
export type OrderInput = z.input<typeof orderSchema>;

/**
 * Change-request lookup only: also drops dots, square brackets, slashes and the long
 * dashes phones insert, so "(65) 9272.0034" finds the same order as "92720034".
 * Saved numbers are always the plain 8 digits, so both sides end up in the same form.
 */
export function normaliseLookupPhone(input: string): string {
  return normalisePhone(input.replace(/[.\[\]/_\u2010-\u2015\u2212]/g, ""));
}

const lookupPhoneSchema = z
  .string()
  .trim()
  .max(20, "Enter a valid Singapore mobile number")
  .transform(normaliseLookupPhone)
  .pipe(z.string().regex(/^[3689]\d{7}$/, "Enter a valid 8-digit Singapore number"));

export const changeRequestSchema = z.object({
  orderNumber: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^RT27-\d{4,}$/, "Enter your order number, e.g. RT27-0001"),
  phone: lookupPhoneSchema,
  message: z
    .string()
    .trim()
    .min(1, "Tell us what you'd like to change")
    .max(1000, "Keep your message under 1000 characters"),
});
export type ChangeRequestInput = z.input<typeof changeRequestSchema>;

/** First error message per field, for showing under inputs. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "form");
    if (!(key in out)) out[key] = issue.message;
  }
  return out;
}

export type OrderForSummary = {
  pax: number;
  priceCents: number;
  status: OrderStatus;
  paymentStatus: PaymentStatus | null;
};

/**
 * Dashboard figures. Confirmed revenue counts only orders marked PAID.
 * Pending payments and package quantities leave out cancelled orders.
 */
export function summariseOrders(orders: OrderForSummary[]) {
  const packageQuantities: Record<Pax, number> = { 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
  let confirmedRevenueCents = 0;
  let pendingPaymentCents = 0;
  let pendingPaymentCount = 0;

  for (const order of orders) {
    const cancelled = order.status === "CANCELLED";
    if (order.paymentStatus === "PAID") confirmedRevenueCents += order.priceCents;
    if (!cancelled && order.paymentStatus !== "PAID" && order.paymentStatus !== "REFUNDED") {
      pendingPaymentCents += order.priceCents;
      pendingPaymentCount += 1;
    }
    if (!cancelled && isPax(order.pax)) packageQuantities[order.pax] += 1;
  }

  return {
    totalOrders: orders.length,
    confirmedRevenueCents,
    pendingPaymentCents,
    pendingPaymentCount,
    packageQuantities,
  };
}
