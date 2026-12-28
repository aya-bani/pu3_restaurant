import { z } from "zod";

// Catering V1, customer side: shapes, validation and wording shared by the pages and their
// server functions. The database (`get_catering_packages`, `quote_catering_order`,
// `create_catering_order`, ...) decides every rule and every price; nothing here is
// authoritative. Prices are integer cents before GST unless a name says otherwise.

// ===== Wording tables =====

export const CORPORATE_NEEDS = [
  { id: "CREDIT_TERMS_30", label: "30-day credit terms" },
  { id: "PURCHASE_ORDER", label: "Purchase order required" },
  { id: "E_INVOICING", label: "InvoiceNow / e-invoicing" },
  { id: "FORMAL_QUOTATION", label: "Formal quotation required" },
  { id: "OTHER", label: "Other procurement requirement" },
] as const;
export type CorporateNeed = (typeof CORPORATE_NEEDS)[number]["id"];
export const CORPORATE_NEED_IDS = CORPORATE_NEEDS.map((n) => n.id) as [
  CorporateNeed,
  ...CorporateNeed[],
];
export const corporateNeedLabel = (id: string) =>
  CORPORATE_NEEDS.find((n) => n.id === id)?.label ?? id;

export const UNLOADING_DISTANCES = [
  { id: "UNDER_20M", label: "Under 20 m from where we can park" },
  { id: "20_TO_50M", label: "20 – 50 m" },
  { id: "OVER_50M", label: "More than 50 m" },
  { id: "UNSURE", label: "I'm not sure" },
] as const;
export type UnloadingDistance = (typeof UNLOADING_DISTANCES)[number]["id"];
export const unloadingLabel = (id: string) =>
  UNLOADING_DISTANCES.find((d) => d.id === id)?.label ?? id;

export const SETUP_TYPES = [
  { id: "STANDARD", label: "Standard setup", hint: "Tables, buffet line and clearing included." },
  { id: "NO_TABLE", label: "No-table setup", hint: "You provide the tables. Same setup fee." },
] as const;
export type SetupType = (typeof SETUP_TYPES)[number]["id"];
export const setupLabel = (id: string) => SETUP_TYPES.find((s) => s.id === id)?.label ?? id;

export type CateringStatus =
  | "PENDING_REVIEW"
  | "CORPORATE_REVIEW"
  | "AWAITING_CUSTOMER"
  | "AWAITING_DEPOSIT"
  | "CONFIRMED"
  | "COMPLETED"
  | "DECLINED"
  | "CANCELLED";
export type CateringPriority = "STANDARD" | "CAPACITY_CHECK" | "URGENT";
export type CateringPaymentStatus =
  "NOT_DUE" | "DEPOSIT_DUE" | "DEPOSIT_PAID" | "PAID_IN_FULL" | "ON_TERMS";

const STATUSES: readonly CateringStatus[] = [
  "PENDING_REVIEW",
  "CORPORATE_REVIEW",
  "AWAITING_CUSTOMER",
  "AWAITING_DEPOSIT",
  "CONFIRMED",
  "COMPLETED",
  "DECLINED",
  "CANCELLED",
];
const PAYMENT_STATUSES: readonly CateringPaymentStatus[] = [
  "NOT_DUE",
  "DEPOSIT_DUE",
  "DEPOSIT_PAID",
  "PAID_IN_FULL",
  "ON_TERMS",
];
export const isCateringStatus = (v: unknown): v is CateringStatus =>
  STATUSES.includes(v as CateringStatus);
export const isCateringPaymentStatus = (v: unknown): v is CateringPaymentStatus =>
  PAYMENT_STATUSES.includes(v as CateringPaymentStatus);

/** What the customer sees for each status: never the raw enum. */
export const CUSTOMER_STATUS_LABELS: Record<CateringStatus, string> = {
  PENDING_REVIEW: "Under review",
  CORPORATE_REVIEW: "Corporate review",
  AWAITING_CUSTOMER: "Waiting for your response",
  AWAITING_DEPOSIT: "Awaiting deposit",
  CONFIRMED: "Confirmed",
  COMPLETED: "Completed",
  DECLINED: "Unable to accept",
  CANCELLED: "Cancelled",
};

export const CUSTOMER_PAYMENT_LABELS: Record<CateringPaymentStatus, string> = {
  NOT_DUE: "No payment due yet",
  DEPOSIT_DUE: "Deposit due",
  DEPOSIT_PAID: "Deposit received",
  PAID_IN_FULL: "Paid in full",
  ON_TERMS: "Invoiced on agreed terms",
};

/** The staff wording for the same states. */
export const STAFF_STATUS_LABELS: Record<CateringStatus, string> = {
  PENDING_REVIEW: "Pending review",
  CORPORATE_REVIEW: "Corporate review",
  AWAITING_CUSTOMER: "Awaiting customer",
  AWAITING_DEPOSIT: "Awaiting deposit",
  CONFIRMED: "Confirmed",
  COMPLETED: "Completed",
  DECLINED: "Declined",
  CANCELLED: "Cancelled",
};
export const STAFF_PAYMENT_LABELS: Record<CateringPaymentStatus, string> = {
  NOT_DUE: "Not due",
  DEPOSIT_DUE: "Deposit due",
  DEPOSIT_PAID: "Deposit paid",
  PAID_IN_FULL: "Paid in full",
  ON_TERMS: "On credit terms",
};
export const PRIORITY_LABELS: Record<CateringPriority, string> = {
  STANDARD: "Standard",
  CAPACITY_CHECK: "Capacity check",
  URGENT: "Urgent",
};

export const CANCELLATION_OUTCOME_LABELS: Record<string, string> = {
  NOTHING_PAYABLE: "Nothing payable",
  HALF_PAYABLE: "50% of the invoice payable",
  FULL_PAYABLE: "100% of the invoice payable",
};

/** A request can be cancelled online only until PU3 confirms it. */
export const CUSTOMER_CANCELLABLE: readonly CateringStatus[] = [
  "PENDING_REVIEW",
  "CORPORATE_REVIEW",
  "AWAITING_CUSTOMER",
  "AWAITING_DEPOSIT",
];
export const customerCanCancel = (status: CateringStatus) => CUSTOMER_CANCELLABLE.includes(status);

// ===== Money =====

/** Cents before GST → cents including GST (rounded to the nearest cent). */
export const withGst = (cents: number, gstRateBp: number) =>
  Math.round((cents * (10000 + gstRateBp)) / 10000);

export const formatCents = (cents: number): string =>
  `${cents < 0 ? "−" : ""}$${(Math.abs(cents) / 100).toFixed(2)}`;

/** "+$1.09/pax" style text for a per-pax amount including GST. */
export const perPaxInclusive = (cents: number, gstRateBp: number) =>
  `${formatCents(withGst(cents, gstRateBp))}/pax`;

export const gstPercentLabel = (gstRateBp: number) =>
  `${Number.isInteger(gstRateBp / 100) ? gstRateBp / 100 : (gstRateBp / 100).toFixed(1)}%`;

// ===== Catalogue (get_catering_packages) =====

const optionSchema = z.object({
  id: z.string(),
  name: z.string(),
  surcharge_per_pax_cents: z.number().int(),
});
const courseSchema = z.object({
  id: z.string(),
  name: z.string(),
  choose_count: z.number().int(),
  options: z.array(optionSchema),
});
const packageSchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  course_label: z.string().nullable(),
  base_price_per_pax_cents: z.number().int(),
  min_pax: z.number().int(),
  pax_step: z.number().int(),
  max_pax: z.number().int().nullable(),
  courses: z.array(courseSchema),
});
export const cateringCatalogueSchema = z.object({
  pricing: z.object({
    gst_rate_bp: z.number().int(),
    setup_fee_standard_cents: z.number().int(),
    setup_fee_late_cents: z.number().int(),
    setup_late_from_minutes: z.number().int(),
    deposit_bp: z.number().int(),
    balance_due_days_before: z.number().int(),
    preferred_lead_days: z.number().int(),
    urgent_working_days: z.number().int(),
  }),
  packages: z.array(packageSchema),
});

export type CateringOption = { id: string; name: string; surchargeCents: number };
export type CateringCourse = {
  id: string;
  name: string;
  chooseCount: number;
  options: CateringOption[];
};
export type CateringPackage = {
  id: string;
  code: string;
  name: string;
  courseLabel: string | null;
  basePriceCents: number;
  minPax: number;
  paxStep: number;
  maxPax: number | null;
  courses: CateringCourse[];
};
export type CateringPricing = {
  gstRateBp: number;
  setupFeeStandardCents: number;
  setupFeeLateCents: number;
  setupLateFromMinutes: number;
  depositBp: number;
  balanceDueDaysBefore: number;
  preferredLeadDays: number;
  urgentWorkingDays: number;
};
export type CateringCatalogue = { pricing: CateringPricing; packages: CateringPackage[] };

export function toCatalogue(data: unknown): CateringCatalogue {
  const c = cateringCatalogueSchema.parse(data);
  return {
    pricing: {
      gstRateBp: c.pricing.gst_rate_bp,
      setupFeeStandardCents: c.pricing.setup_fee_standard_cents,
      setupFeeLateCents: c.pricing.setup_fee_late_cents,
      setupLateFromMinutes: c.pricing.setup_late_from_minutes,
      depositBp: c.pricing.deposit_bp,
      balanceDueDaysBefore: c.pricing.balance_due_days_before,
      preferredLeadDays: c.pricing.preferred_lead_days,
      urgentWorkingDays: c.pricing.urgent_working_days,
    },
    packages: c.packages.map((p) => ({
      id: p.id,
      code: p.code,
      name: p.name,
      courseLabel: p.course_label,
      basePriceCents: p.base_price_per_pax_cents,
      minPax: p.min_pax,
      paxStep: p.pax_step,
      maxPax: p.max_pax,
      courses: p.courses.map((co) => ({
        id: co.id,
        name: co.name,
        chooseCount: co.choose_count,
        options: co.options.map((o) => ({
          id: o.id,
          name: o.name,
          surchargeCents: o.surcharge_per_pax_cents,
        })),
      })),
    })),
  };
}

// ===== The request sent to the database =====

const HH_MM = /^([01]\d|2[0-3]):[0-5]\d$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const text = (max: number) => z.string().max(max).nullish();

/**
 * What `quote_catering_order` / `create_catering_order` receive. Only what the customer
 * chose: prices, fees and totals are never sent (the database ignores them anyway).
 */
export const cateringRequestSchema = z.object({
  package_code: z.string().min(1).max(60),
  pax: z.number().int().min(0).max(100000),
  selections: z
    .array(
      z.object({
        course_id: z.string().uuid(),
        option_ids: z.array(z.string().uuid()).max(10),
      }),
    )
    .max(40),
  event_date: z.string().regex(ISO_DATE),
  serve_time: z.string().regex(HH_MM),
  collection_time: z.string().regex(HH_MM),
  collection_next_day: z.boolean(),
  event_type: text(100),
  venue_name: z.string().max(150),
  venue_address: z.string().max(300),
  postal_code: z.string().max(6),
  unit_number: text(30),
  saved_address_id: z.string().uuid().nullish(),
  setup_type: z.enum(["STANDARD", "NO_TABLE"]),
  extra_tables_requested: z.number().int().min(0).max(999),
  extra_chairs_requested: z.number().int().min(0).max(9999),
  setup_other_request: text(1000),
  has_direct_lift: z.boolean().nullable(),
  unloading_distance: z.enum(["UNDER_20M", "20_TO_50M", "OVER_50M", "UNSURE"]),
  difficult_access: z.boolean(),
  security_check: z.boolean(),
  pass_exchange: z.boolean(),
  escort_required: z.boolean(),
  access_notes: text(1000),
  onsite_contact_name: text(100),
  onsite_contact_mobile: text(30),
  company_name: text(200),
  corporate_needs: z.array(z.enum(CORPORATE_NEED_IDS)).max(5),
  company_uen: text(20),
  billing_address: text(300),
  po_number: text(60),
  corporate_notes: text(2000),
  customer_notes: text(2000),
  contact_name: text(100),
  contact_email: text(255),
  contact_mobile: text(30),
});
export type CateringRequest = z.infer<typeof cateringRequestSchema>;

export const guestCateringCreateSchema = z.object({
  order: cateringRequestSchema,
  requestId: z.string().uuid(),
});
export const guestCateringQuoteSchema = z.object({ order: cateringRequestSchema });

export const cateringReferenceSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^PU3C-[A-Z0-9]{8}$/, "Enter your catering reference.");

export const cateringLookupSchema = z.object({
  reference: cateringReferenceSchema,
  mobile: z.string().trim().min(1).max(30),
  email: z.string().trim().toLowerCase().email().max(255),
});
export type CateringLookup = z.infer<typeof cateringLookupSchema>;

export const guestCateringCancelSchema = cateringLookupSchema.extend({
  reason: z.string().trim().max(1000).nullable(),
});
export const myCateringReferenceSchema = z.object({ reference: cateringReferenceSchema });
export const myCateringCancelSchema = z.object({
  reference: cateringReferenceSchema,
  reason: z.string().trim().max(1000).nullable(),
});

/** A reference from the address bar in the form orders use, or undefined. */
export function cateringReferenceFromUrl(ref: string | undefined): string | undefined {
  const r = ref?.trim().toUpperCase();
  return r && /^PU3C-[A-Z0-9]{8}$/.test(r) ? r : undefined;
}

// ===== Quote / order views =====

export type ReviewPriority = CateringPriority;

export type CateringQuote = {
  packageName: string;
  pax: number;
  basePricePerPaxCents: number;
  optionsPerPaxCents: number;
  pricePerPaxCents: number;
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
  status: CateringStatus;
  priority: CateringPriority;
  logisticsAttention: boolean;
  corporate: boolean;
  selections: { courseName: string; optionName: string; surchargePerPaxCents: number }[];
};

const num = z.number().int();
const quoteSchema = z.object({
  package_name: z.string(),
  pax: num,
  base_price_per_pax_cents: num,
  options_per_pax_cents: num,
  price_per_pax_cents: num,
  food_subtotal_cents: num,
  setup_fee_cents: num,
  adjustments_cents: num,
  gst_rate_bp: num,
  gst_cents: num,
  total_cents: num,
  deposit_due_cents: num,
  balance_after_deposit_cents: num,
  balance_due_on: z.string(),
  event_date: z.string(),
  status: z.string(),
  review_priority: z.string(),
  logistics_attention: z.boolean(),
  corporate_needs: z.array(z.string()),
  selections: z.array(
    z.object({
      course_name: z.string(),
      option_name: z.string(),
      surcharge_per_pax_cents: num,
    }),
  ),
});

export function toCateringQuote(data: unknown): CateringQuote {
  const q = quoteSchema.parse(data);
  return {
    packageName: q.package_name,
    pax: q.pax,
    basePricePerPaxCents: q.base_price_per_pax_cents,
    optionsPerPaxCents: q.options_per_pax_cents,
    pricePerPaxCents: q.price_per_pax_cents,
    foodSubtotalCents: q.food_subtotal_cents,
    setupFeeCents: q.setup_fee_cents,
    adjustmentsCents: q.adjustments_cents,
    gstRateBp: q.gst_rate_bp,
    gstCents: q.gst_cents,
    totalCents: q.total_cents,
    depositDueCents: q.deposit_due_cents,
    balanceAfterDepositCents: q.balance_after_deposit_cents,
    balanceDueOn: q.balance_due_on,
    eventDate: q.event_date,
    status: isCateringStatus(q.status) ? q.status : "PENDING_REVIEW",
    priority: (["STANDARD", "CAPACITY_CHECK", "URGENT"] as const).includes(
      q.review_priority as CateringPriority,
    )
      ? (q.review_priority as CateringPriority)
      : "STANDARD",
    logisticsAttention: q.logistics_attention,
    corporate: q.corporate_needs.length > 0,
    selections: q.selections.map((s) => ({
      courseName: s.course_name,
      optionName: s.option_name,
      surchargePerPaxCents: s.surcharge_per_pax_cents,
    })),
  };
}

export type CustomerCateringOrder = {
  reference: string;
  status: CateringStatus;
  paymentStatus: CateringPaymentStatus;
  paymentTerms: "DEPOSIT_50" | "CREDIT_TERMS";
  contactName: string;
  companyName: string | null;
  corporateNeeds: string[];
  poNumber: string | null;
  paymentDueOn: string | null;
  eventDate: string;
  serveTime: string;
  collectionTime: string;
  collectionNextDay: boolean;
  eventType: string | null;
  venueName: string;
  venueAddress: string;
  postalCode: string;
  unitNumber: string | null;
  setupType: string;
  extraTables: number;
  extraChairs: number;
  setupOther: string | null;
  packageCode: string;
  packageName: string;
  pax: number;
  customerNotes: string | null;
  createdAt: string;
  basePricePerPaxCents: number;
  optionsPerPaxCents: number;
  pricePerPaxCents: number;
  foodSubtotalCents: number;
  setupFeeCents: number;
  adjustmentsCents: number;
  gstRateBp: number;
  gstCents: number;
  totalCents: number;
  depositDueCents: number;
  balanceAfterDepositCents: number;
  paidCents: number;
  balanceDueOn: string;
  priceIsFinal: boolean;
  cancelledAt: string | null;
  cancellationOutcome: string | null;
  cancellationAmountPayableCents: number;
  selections: { courseName: string; optionName: string; surchargePerPaxCents: number }[];
  adjustments: { label: string; amountCents: number; gstApplicable: boolean }[];
};

const nstr = z.string().nullable();
const customerViewSchema = z.object({
  order_reference: z.string(),
  status: z.string(),
  payment_status: z.string(),
  payment_terms: z.string(),
  contact_name: z.string(),
  company_name: nstr,
  corporate_needs: z.array(z.string()),
  po_number: nstr,
  payment_due_on: nstr,
  event_date: z.string(),
  serve_time: z.string(),
  collection_time: z.string(),
  collection_next_day: z.boolean(),
  event_type: nstr,
  venue_name: z.string(),
  venue_address: z.string(),
  postal_code: z.string(),
  unit_number: nstr,
  setup_type: z.string(),
  extra_tables_requested: num,
  extra_chairs_requested: num,
  setup_other_request: nstr,
  package_code: z.string(),
  package_name: z.string(),
  pax: num,
  customer_notes: nstr,
  created_at: z.string(),
  base_price_per_pax_cents: num,
  options_per_pax_cents: num,
  price_per_pax_cents: num,
  food_subtotal_cents: num,
  setup_fee_cents: num,
  adjustments_cents: num,
  gst_rate_bp: num,
  gst_cents: num,
  total_cents: num,
  deposit_due_cents: num,
  balance_after_deposit_cents: num,
  paid_cents: num,
  balance_due_on: z.string(),
  price_is_final: z.boolean(),
  cancelled_at: nstr,
  cancellation_outcome: nstr,
  cancellation_amount_payable_cents: num,
  selections: z.array(
    z.object({
      course_name: z.string(),
      option_name: z.string(),
      surcharge_per_pax_cents: num,
    }),
  ),
  adjustments: z.array(
    z.object({ label: z.string(), amount_cents: num, gst_applicable: z.boolean() }),
  ),
});

export function toCustomerCateringOrder(data: unknown): CustomerCateringOrder {
  const o = customerViewSchema.parse(data);
  return {
    reference: o.order_reference,
    status: isCateringStatus(o.status) ? o.status : "PENDING_REVIEW",
    paymentStatus: isCateringPaymentStatus(o.payment_status) ? o.payment_status : "NOT_DUE",
    paymentTerms: o.payment_terms === "CREDIT_TERMS" ? "CREDIT_TERMS" : "DEPOSIT_50",
    contactName: o.contact_name,
    companyName: o.company_name,
    corporateNeeds: o.corporate_needs,
    poNumber: o.po_number,
    paymentDueOn: o.payment_due_on,
    eventDate: o.event_date,
    serveTime: o.serve_time,
    collectionTime: o.collection_time,
    collectionNextDay: o.collection_next_day,
    eventType: o.event_type,
    venueName: o.venue_name,
    venueAddress: o.venue_address,
    postalCode: o.postal_code,
    unitNumber: o.unit_number,
    setupType: o.setup_type,
    extraTables: o.extra_tables_requested,
    extraChairs: o.extra_chairs_requested,
    setupOther: o.setup_other_request,
    packageCode: o.package_code,
    packageName: o.package_name,
    pax: o.pax,
    customerNotes: o.customer_notes,
    createdAt: o.created_at,
    basePricePerPaxCents: o.base_price_per_pax_cents,
    optionsPerPaxCents: o.options_per_pax_cents,
    pricePerPaxCents: o.price_per_pax_cents,
    foodSubtotalCents: o.food_subtotal_cents,
    setupFeeCents: o.setup_fee_cents,
    adjustmentsCents: o.adjustments_cents,
    gstRateBp: o.gst_rate_bp,
    gstCents: o.gst_cents,
    totalCents: o.total_cents,
    depositDueCents: o.deposit_due_cents,
    balanceAfterDepositCents: o.balance_after_deposit_cents,
    paidCents: o.paid_cents,
    balanceDueOn: o.balance_due_on,
    priceIsFinal: o.price_is_final,
    cancelledAt: o.cancelled_at,
    cancellationOutcome: o.cancellation_outcome,
    cancellationAmountPayableCents: o.cancellation_amount_payable_cents,
    selections: o.selections.map((s) => ({
      courseName: s.course_name,
      optionName: s.option_name,
      surchargePerPaxCents: s.surcharge_per_pax_cents,
    })),
    adjustments: o.adjustments.map((a) => ({
      label: a.label,
      amountCents: a.amount_cents,
      gstApplicable: a.gst_applicable,
    })),
  };
}

// ===== Customer wording for what the database answers =====

const FIELD_LABELS: Record<string, string> = {
  event_type: "event type",
  venue_name: "venue name",
  venue_address: "venue address",
  postal_code: "postal code",
  unit_number: "unit number",
  setup_other_request: "other setup request",
  access_notes: "access notes",
  onsite_contact_name: "on-site contact name",
  onsite_contact_mobile: "on-site contact mobile",
  company_name: "company name",
  company_uen: "UEN",
  billing_address: "billing address",
  po_number: "PO number",
  corporate_notes: "company notes",
  setup: "setup details",
};

export type CateringRefusal = {
  reason: string | null;
  message: string;
  /** The form section the problem is in, so the page can point at it. */
  section:
    "package" | "pax" | "menu" | "event" | "venue" | "setup" | "contact" | "corporate" | null;
};

/** Customer wording for a reason code from the quote / create functions. */
export function cateringRefusal(
  reason: string | null,
  extra: Record<string, unknown> = {},
): CateringRefusal {
  const n = (k: string) => (typeof extra[k] === "number" ? (extra[k] as number) : null);
  const s = (k: string) => (typeof extra[k] === "string" ? (extra[k] as string) : null);
  switch (reason) {
    case "below_min_pax":
      return {
        reason,
        section: "pax",
        message: `Catering packages start from ${n("min_pax") ?? 50} guests.`,
      };
    case "above_max_pax":
      return {
        reason,
        section: "pax",
        message: `This package serves up to ${n("max_pax") ?? "a set number of"} guests online. Please contact PU3 for larger events.`,
      };
    case "invalid_pax_step":
      return {
        reason,
        section: "pax",
        message: `Please book in steps of ${n("pax_step") ?? 1} guests.`,
      };
    case "invalid_pax":
      return { reason, section: "pax", message: "Please enter the number of guests." };
    case "invalid_package":
      return {
        reason,
        section: "package",
        message: "That package isn't available. Please choose another.",
      };
    case "course_selection_count": {
      const need = n("required") ?? 1;
      return {
        reason,
        section: "menu",
        message: `Please choose ${need} ${s("course_name") ?? "dish"} ${need === 1 ? "option" : "options"}.`,
      };
    }
    case "duplicate_option":
    case "option_not_in_course":
    case "invalid_selections":
    case "invalid_course":
      return {
        reason,
        section: "menu",
        message: "Please check your menu choices and try again.",
      };
    case "invalid_event":
      return {
        reason,
        section: "event",
        message: "Please choose the event date, serving time and collection time.",
      };
    case "event_in_past":
      return { reason, section: "event", message: "The event date can't be in the past." };
    case "invalid_collection_time":
      return {
        reason,
        section: "event",
        message:
          "Collection must be after the serving time. If we collect the next day, choose “Collect the next day”.",
      };
    case "invalid_field": {
      const f = s("field");
      return {
        reason,
        section: f === "setup" ? "setup" : f?.startsWith("onsite") ? "contact" : "venue",
        message: `Please check the ${(f && FIELD_LABELS[f]) ?? "details"} you entered.`,
      };
    }
    case "invalid_address":
      return {
        reason,
        section: "venue",
        message: "That saved address isn't available. Please type the venue address instead.",
      };
    case "invalid_venue":
      return {
        reason,
        section: "venue",
        message: "Please enter the venue name, address and a 6-digit postal code.",
      };
    case "invalid_corporate_needs":
      return {
        reason,
        section: "corporate",
        message: "Please check the company requirements you selected.",
      };
    case "invalid_contact":
      return {
        reason,
        section: "contact",
        message: "Please check your name, email and Singapore mobile number.",
      };
    case "duplicate_request":
      return {
        reason,
        section: null,
        message: "This request was already sent with different details. Please start again.",
      };
    default:
      return {
        reason,
        section: null,
        message: "We couldn't prepare your request just now. Please try again.",
      };
  }
}

/** What the customer is told about review, from the database's priority and routing. */
export function reviewNotice(q: Pick<CateringQuote, "priority" | "corporate">): string[] {
  const out: string[] = [];
  if (q.priority === "URGENT") {
    out.push("This is a short-notice request. PU3 will review availability as soon as possible.");
  } else if (q.priority === "CAPACITY_CHECK") {
    out.push(
      "Your event is within our preferred 2-week notice period. PU3 will confirm availability after reviewing your request.",
    );
  }
  if (q.corporate) {
    out.push(
      "PU3 will review the company requirements and prepare the appropriate quotation/payment arrangement.",
    );
  }
  return out;
}

export const LOGISTICS_NOTICE =
  "PU3 will review the venue access details when checking your request.";
export const CORPORATE_NOTICE =
  "PU3 will review your procurement requirements and contact you with the next steps.";

/** What a customer reads about where a request stands. */
export function statusMessage(o: Pick<CustomerCateringOrder, "status" | "paymentStatus">): string {
  switch (o.status) {
    case "PENDING_REVIEW":
      return "PU3 is reviewing your request. It isn't confirmed yet, and the price below is an estimate until we approve it.";
    case "CORPORATE_REVIEW":
      return "PU3 is reviewing your company requirements and will contact you with the next steps. Your request isn't confirmed yet.";
    case "AWAITING_CUSTOMER":
      return "PU3 needs something from you. We'll be in touch using the contact details you gave, or you can contact PU3 directly.";
    case "AWAITING_DEPOSIT":
      return "PU3 has approved your catering request. Please follow the payment instructions provided by our team.";
    case "CONFIRMED":
      return o.paymentStatus === "ON_TERMS"
        ? "Your catering is confirmed on the agreed payment terms."
        : "Your catering is confirmed. Thank you!";
    case "COMPLETED":
      return "This event is complete. Thank you for choosing PU3.";
    case "DECLINED":
      return "Sorry, PU3 couldn't accept this request. Please contact us to talk about other dates or options.";
    case "CANCELLED":
      return "This request was cancelled.";
  }
}

/** Is any money still outstanding on a confirmed order, from what the customer view shows? */
export const balanceOutstandingCents = (
  o: Pick<CustomerCateringOrder, "totalCents" | "paidCents">,
) => Math.max(0, o.totalCents - o.paidCents);

/** Pages sort open requests soonest first, then closed ones latest first. */
const CLOSED: readonly CateringStatus[] = ["COMPLETED", "DECLINED", "CANCELLED"];
export function sortMyCateringOrders(list: readonly CustomerCateringOrder[]) {
  const open = (o: CustomerCateringOrder) => !CLOSED.includes(o.status);
  return [
    ...list.filter(open).sort((a, b) => a.eventDate.localeCompare(b.eventDate)),
    ...list.filter((o) => !open(o)).sort((a, b) => b.eventDate.localeCompare(a.eventDate)),
  ];
}
