import { z } from "zod";

import { mobileSchema } from "./account";
import { withGst } from "./food-orders";
import { formatTime12 } from "./reservations";

// Browser-safe pieces of Mini Buffet ordering. Packages, prices, delivery fee, GST, the lead
// time and every refusal are decided by the database (`get_mini_buffet_packages`,
// `quote_mini_buffet_order`, `create_mini_buffet_order`). This file names its answers and words
// them for people. Where a rule is restated (15 pax, steps of 5) it is for guidance only.

export const MINI_BUFFET_STATUSES = [
  "AWAITING_PAYMENT",
  "PAID",
  "CONFIRMED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "COMPLETED",
  "CANCELLED",
  "PAYMENT_FAILED",
] as const;
export type MiniBuffetStatus = (typeof MINI_BUFFET_STATUSES)[number];

export const MINI_PAYMENT_STATUSES = [
  "NOT_REQUESTED",
  "AWAITING_PAYMENT",
  "PAID",
  "FAILED",
  "REFUNDED",
] as const;
export type MiniPaymentStatus = (typeof MINI_PAYMENT_STATUSES)[number];

export const MINI_STATUS_LABELS: Record<MiniBuffetStatus, string> = {
  AWAITING_PAYMENT: "Awaiting online payment",
  PAID: "Paid",
  CONFIRMED: "Confirmed",
  PREPARING: "Being prepared",
  OUT_FOR_DELIVERY: "Out for delivery",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
  PAYMENT_FAILED: "Payment didn't go through",
};

export const MINI_STATUS_TONES: Record<MiniBuffetStatus, "good" | "warn" | "muted" | "bad"> = {
  AWAITING_PAYMENT: "warn",
  PAID: "good",
  CONFIRMED: "good",
  PREPARING: "good",
  OUT_FOR_DELIVERY: "good",
  COMPLETED: "muted",
  CANCELLED: "muted",
  PAYMENT_FAILED: "bad",
};

export const MINI_PAYMENT_LABELS: Record<MiniPaymentStatus, string> = {
  NOT_REQUESTED: "Not requested",
  AWAITING_PAYMENT: "Awaiting payment",
  PAID: "Paid",
  FAILED: "Failed",
  REFUNDED: "Refunded",
};

export const MINI_OUTCOME_LABELS: Record<string, string> = {
  NOT_APPLICABLE: "Nothing was paid",
  REFUND_ELIGIBLE: "Refund eligible",
  CREDIT_NOTE_PREFERRED: "Credit note preferred",
};

/** The one complimentary item on every order, as the customer reads it. */
export const COMPLIMENTARY_LINE = "Complimentary: Hot Teh Tarik 3L × 1";

/** Guidance only: the database's own minimum and step decide (they come with each package). */
export const MINI_MIN_PAX = 15;
export const MINI_PAX_STEP = 5;

// ===== Packages (get_mini_buffet_packages) =====

const packageSchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  min_pax: z.number().int(),
  pax_step: z.number().int(),
  max_pax: z.number().int().nullable(),
  base_15_pax_cents: z.number().int(),
  add_5_pax_cents: z.number().int(),
  included_items: z.array(z.string()),
  gst_rate_bp: z.number().int(),
});
export type MiniPackage = z.infer<typeof packageSchema>;

export const miniPackagesSchema = z.object({
  pricing: z.object({
    gst_rate_bp: z.number().int(),
    min_lead_days: z.number().int(),
  }),
  packages: z.array(packageSchema),
});
export type MiniPackagesData = z.infer<typeof miniPackagesSchema>;

/** Display-only: what a package costs for `pax` people before GST (the quote is authoritative). */
export function displayPackageCents(p: MiniPackage, pax: number): number {
  return p.base_15_pax_cents + Math.max(0, (pax - p.min_pax) / p.pax_step) * p.add_5_pax_cents;
}

export const inclGst = withGst;

// ===== The customer's choices =====

export type PackageChoice = { code: string; pax: number };

/** Convenience check before asking the database. Returns a friendly problem, or null. */
export function paxProblem(p: MiniPackage, pax: number): string | null {
  if (!Number.isInteger(pax) || pax < p.min_pax) return `${p.name}: at least ${p.min_pax} pax.`;
  if ((pax - p.min_pax) % p.pax_step !== 0) {
    return `${p.name}: pax goes up in steps of ${p.pax_step} (${p.min_pax}, ${p.min_pax + p.pax_step}, …).`;
  }
  return null;
}

export function setPax(
  choices: readonly PackageChoice[],
  p: MiniPackage,
  pax: number,
): PackageChoice[] {
  const next = Math.max(p.min_pax, pax);
  return choices.map((c) => (c.code === p.code ? { ...c, pax: next } : c));
}

/** One row per package: adding one already chosen leaves the list as it was. */
export function addPackage(choices: readonly PackageChoice[], p: MiniPackage): PackageChoice[] {
  return choices.some((c) => c.code === p.code)
    ? [...choices]
    : [...choices, { code: p.code, pax: p.min_pax }];
}

export function removePackage(choices: readonly PackageChoice[], code: string): PackageChoice[] {
  return choices.filter((c) => c.code !== code);
}

// ===== Requests =====

const uuid = z.string().uuid();
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const miniOrderInputSchema = z.object({
  packages: z
    .array(z.object({ package_code: z.string().min(1).max(60), pax: z.number().int().min(1) }))
    .min(1)
    .max(20),
  delivery_date: dateStr,
  delivery_window_id: uuid,
  saved_address_id: uuid.optional(),
  delivery_address: z.string().trim().max(300).optional(),
  postal_code: z.string().trim().max(10).optional(),
  unit_number: z.string().trim().max(30).optional(),
  delivery_notes: z.string().trim().max(500).optional(),
  delivery_contact_name: z.string().trim().max(100).optional(),
  delivery_contact_mobile: z.string().trim().max(30).optional(),
  customer_notes: z.string().trim().max(1000).optional(),
});
export type MiniOrderInput = z.infer<typeof miniOrderInputSchema>;

export const miniGuestContactSchema = z.object({
  customer_name: z.string().trim().min(1, "Please enter your name.").max(100, "Name is too long."),
  customer_mobile: mobileSchema,
  customer_email: z
    .string()
    .trim()
    .toLowerCase()
    .min(1, "Please enter your email.")
    .max(255)
    .email("Please enter a valid email address."),
});
export type MiniGuestContact = z.infer<typeof miniGuestContactSchema>;

export const miniQuoteRequestSchema = z.object({ order: miniOrderInputSchema });
export const miniGuestCreateSchema = z.object({
  order: miniOrderInputSchema,
  contact: miniGuestContactSchema,
  requestId: uuid,
});
export const miniMyCreateSchema = z.object({ order: miniOrderInputSchema, requestId: uuid });
export const miniWindowsQuerySchema = z.object({ date: dateStr });

const referenceSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^PU3M-[A-Z2-9]{8}$/, "Enter your order reference, e.g. PU3M-ABCD2345");

/** A Mini Buffet reference from the address bar, or nothing if it isn't one. */
export function miniReferenceFromUrl(ref: string | undefined): string | undefined {
  const r = ref?.trim().toUpperCase();
  return r && /^PU3M-[A-Z2-9]{8}$/.test(r) ? r : undefined;
}

export const miniLookupSchema = z.object({
  reference: referenceSchema,
  mobile: mobileSchema,
  email: miniGuestContactSchema.shape.customer_email,
});
export type MiniLookup = z.infer<typeof miniLookupSchema>;

const cancelReason = z
  .string()
  .trim()
  .max(1000)
  .nullish()
  .transform((v) => v || null);
export const miniCancelGuestSchema = miniLookupSchema.extend({ reason: cancelReason });
export const miniCancelMineSchema = z.object({ reference: referenceSchema, reason: cancelReason });
export const miniReferenceSchema = z.object({ reference: referenceSchema });

// ===== The database's answers =====

const lineSchema = z.object({
  package_code: z.string(),
  package_name: z.string(),
  pax: z.number().int(),
  base_15_pax_cents: z.number().int(),
  add_5_pax_cents: z.number().int(),
  line_subtotal_cents: z.number().int(),
  included_items: z.array(z.string()),
});
export type MiniLine = z.infer<typeof lineSchema>;

const complimentarySchema = z.array(
  z.object({ code: z.string(), name: z.string(), quantity: z.number().int() }),
);

export const miniQuoteSchema = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true),
    packages: z.array(lineSchema),
    total_pax: z.number().int(),
    food_subtotal_cents: z.number().int(),
    delivery_fee_cents: z.number().int(),
    gst_rate_bp: z.number().int(),
    gst_cents: z.number().int(),
    total_cents: z.number().int(),
    delivery_date: z.string(),
    window_start: z.string().nullable(),
    window_end: z.string().nullable(),
    date_flag: z.string().nullable().optional(),
    complimentary_teh_tarik_3l: z.boolean(),
    complimentary_items: complimentarySchema,
  }),
  z.object({
    ok: z.literal(false),
    reason: z.string().nullable().optional(),
    package_code: z.string().optional(),
    min_pax: z.number().optional(),
    pax_step: z.number().optional(),
    min_lead_days: z.number().optional(),
  }),
]);
export type MiniQuote = z.infer<typeof miniQuoteSchema>;
export type MiniOkQuote = Extract<MiniQuote, { ok: true }>;

const nullableStr = z.string().nullable().optional();

export const miniOrderSchema = z.object({
  order_reference: z.string(),
  status: z.enum(MINI_BUFFET_STATUSES),
  payment_status: z.enum(MINI_PAYMENT_STATUSES),
  customer_name: z.string(),
  delivery_contact_name: nullableStr,
  delivery_contact_mobile: nullableStr,
  delivery_date: z.string(),
  window_start: nullableStr,
  window_end: nullableStr,
  is_specific_time: z.boolean().optional(),
  requested_specific_time: nullableStr,
  delivery_address: z.string(),
  postal_code: z.string(),
  unit_number: nullableStr,
  delivery_notes: nullableStr,
  customer_notes: nullableStr,
  created_at: z.string(),
  packages: z.array(lineSchema),
  total_pax: z.number().int(),
  complimentary_teh_tarik_3l: z.boolean(),
  food_subtotal_cents: z.number().int(),
  delivery_fee_cents: z.number().int(),
  gst_rate_bp: z.number().int(),
  gst_cents: z.number().int(),
  total_cents: z.number().int(),
  paid_cents: z.number().int(),
  can_cancel: z.boolean(),
  cancelled_at: nullableStr,
  cancellation_outcome: nullableStr,
});
export type MiniOrder = z.infer<typeof miniOrderSchema>;

export function parseMiniOrder(raw: unknown): MiniOrder {
  return miniOrderSchema.parse(raw);
}

export const miniWindowsSchema = z.object({
  date: z.string(),
  date_flag: z.enum(["PUBLIC_HOLIDAY", "EVE_OF_PUBLIC_HOLIDAY"]).nullable(),
  windows: z.array(
    z.object({
      id: z.string(),
      start_time: z.string(),
      end_time: z.string(),
      available: z.boolean(),
    }),
  ),
});

// ===== Wording =====

export function deliveryWindowLabel(o: {
  window_start?: string | null | undefined;
  window_end?: string | null | undefined;
  requested_specific_time?: string | null | undefined;
}): string {
  if (o.window_start && o.window_end) {
    return `${formatTime12(o.window_start)} – ${formatTime12(o.window_end)}`;
  }
  return o.requested_specific_time ? `At ${formatTime12(o.requested_specific_time)}` : "";
}

/** Friendly words for the database's refusal codes; never the raw database text. */
export function miniReasonMessage(
  reason: string | null | undefined,
  extra: {
    minLeadDays?: number | undefined;
    minPax?: number | undefined;
    paxStep?: number | undefined;
  } = {},
): string {
  switch (reason) {
    case "below_min_pax":
      return `Each package needs at least ${extra.minPax ?? MINI_MIN_PAX} pax.`;
    case "invalid_pax_step":
      return `Pax goes up in steps of ${extra.paxStep ?? MINI_PAX_STEP} (15, 20, 25 …).`;
    case "invalid_pax":
      return "Please enter a valid number of pax for each package.";
    case "above_max_pax":
      return "That is more pax than this package allows online. Please contact PU3.";
    case "duplicate_package":
      return "Each package can appear only once. Change its pax instead of adding it again.";
    case "package_required":
      return "Choose at least one package.";
    case "invalid_package":
    case "invalid_packages":
      return "One of the packages isn't available. Please refresh and choose again.";
    case "lead_time_too_short": {
      const n = extra.minLeadDays ?? 1;
      return n === 1
        ? "Mini Buffet needs at least 1 day's notice. Please choose tomorrow or a later date."
        : `Mini Buffet needs at least ${n} days' notice. Please choose a later date.`;
    }
    case "date_in_past":
      return "Please choose a date that hasn't passed.";
    case "delivery_date_required":
      return "Please choose a delivery date.";
    case "delivery_time_required":
      return "Please choose a delivery window.";
    case "invalid_delivery_window":
    case "delivery_window_unavailable":
      return "That delivery window isn't available on this day. Please choose another.";
    case "delivery_only":
      return "Mini Buffet is delivery only.";
    case "invalid_address":
      return "Please check the delivery address and 6-digit postal code.";
    case "invalid_delivery_contact":
      return "Please check the delivery contact's name and mobile number.";
    case "invalid_contact":
      return "Please check your name, email and mobile number.";
    case "duplicate_request":
      return "This order was already sent with different details. Please review it and try again.";
    case "order_too_large":
      return "That order is larger than we can take online. Please contact PU3.";
    case "not_linked":
      return "Please finish setting up your PU3 account, or continue as a guest.";
    default:
      return "We couldn't price this order just now. Please check your choices and try again.";
  }
}

export function miniOutcomeMessage(outcome: string): string {
  switch (outcome) {
    case "REFUND_ELIGIBLE":
      return "PU3 will contact you about the next step for any payment taken.";
    case "CREDIT_NOTE_PREFERRED":
      return "PU3 will contact you about the next step for any payment taken.";
    default:
      return "No payment had been taken, so nothing is owed either way.";
  }
}

export const PAYMENT_NOT_LIVE_TITLE = "Awaiting online payment";
export const PAYMENT_NOT_LIVE_COPY =
  "Online payment is being connected. PU3 will make this available before Mini Buffet online ordering goes live.";

export const BUILDER_BANNER =
  "Mini Buffet online ordering is being prepared. You can preview the packages and ordering flow, but online payment is not available yet.";
