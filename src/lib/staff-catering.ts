import { z } from "zod";

import {
  CORPORATE_NEED_IDS,
  type CateringPaymentStatus,
  type CateringPriority,
  type CateringStatus,
} from "./catering";

// Admin Catering: shapes, views, derived warnings and counts shared by the pages and their
// server functions. What staff may do is decided by the database's `staff_*` functions; the
// helpers here only choose which views, warnings and buttons to show. Overlap, balance and
// invoice warnings are advisory: nothing here ever blocks an action.

export const CATERING_VIEWS = [
  { id: "new", label: "New" },
  { id: "urgent", label: "Urgent / capacity" },
  { id: "corporate", label: "Corporate" },
  { id: "awaiting", label: "Awaiting customer" },
  { id: "deposit", label: "Awaiting deposit" },
  { id: "upcoming", label: "Upcoming" },
  { id: "balances", label: "Balances" },
  { id: "invoices", label: "Invoice issues" },
  { id: "closed", label: "Closed" },
  { id: "all", label: "All" },
] as const;
export type CateringView = (typeof CATERING_VIEWS)[number]["id"];
export const CATERING_VIEW_IDS = CATERING_VIEWS.map((v) => v.id) as [
  CateringView,
  ...CateringView[],
];

export const cateringViewSchema = z.object({
  view: z.enum(CATERING_VIEW_IDS),
  q: z.string().trim().max(80).optional(),
});

/** A balance counts as "due soon" this many days before its due date. */
export const BALANCE_SOON_DAYS = 7;
/** Operations Home looks this far ahead for confirmed events needing attention. */
export const UPCOMING_DAYS = 14;

export const OPEN_STATUSES: readonly CateringStatus[] = [
  "PENDING_REVIEW",
  "CORPORATE_REVIEW",
  "AWAITING_CUSTOMER",
  "AWAITING_DEPOSIT",
  "CONFIRMED",
];
export const CLOSED_STATUSES: readonly CateringStatus[] = ["COMPLETED", "DECLINED", "CANCELLED"];

export type StaffCateringOrder = {
  id: string;
  reference: string;
  status: CateringStatus;
  priority: CateringPriority;
  paymentStatus: CateringPaymentStatus;
  paymentTerms: "DEPOSIT_50" | "CREDIT_TERMS";
  logisticsAttention: boolean;
  paymentAttention: boolean;
  contactName: string;
  contactEmail: string;
  contactMobile: string;
  companyName: string | null;
  corporate: boolean;
  eventDate: string;
  serveTime: string;
  collectionTime: string;
  collectionNextDay: boolean;
  packageName: string;
  pax: number;
  totalCents: number;
  depositDueCents: number;
  paidCents: number;
  balanceDueOn: string;
  paymentDueOn: string | null;
  xeroInvoiceNumber: string | null;
  xeroInvoiceTotalCents: number | null;
  invoiceRecorded: boolean;
  invoiceNeedsUpdate: boolean;
  isLinkedCustomer: boolean;
  createdAt: string;
  updatedAt: string;
};

// ===== Derived warnings =====

const addDays = (date: string, n: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

export type BalanceState = "NONE" | "SOON" | "OVERDUE";

export type PaymentPosition =
  | { kind: "OUTSTANDING"; cents: number }
  | { kind: "PAID_IN_FULL" }
  | { kind: "OVERPAID"; cents: number };

/**
 * Recorded payments against the current total, in whole cents. An overpayment (paid more than
 * a repriced total) is shown for a person to reconcile: nothing is refunded or credited here.
 */
export function paymentPosition(o: { totalCents: number; paidCents: number }): PaymentPosition {
  const diff = o.totalCents - o.paidCents;
  if (diff > 0) return { kind: "OUTSTANDING", cents: diff };
  if (diff === 0) return { kind: "PAID_IN_FULL" };
  return { kind: "OVERPAID", cents: -diff };
}

export const REPRICE_WARNING =
  "This order has already been confirmed or invoiced. Changing it may alter the customer's final price and require the Xero invoice to be updated.";

/**
 * Whether a price-affecting change deserves a warning first. Never a block: staff may still
 * change a confirmed order, and the database re-prices and flags the invoice itself.
 */
export function needsRepriceWarning(o: {
  status: CateringStatus;
  priceLockedAt: string | null;
  invoiceRecorded: boolean;
}): boolean {
  return o.status === "CONFIRMED" || o.priceLockedAt !== null || o.invoiceRecorded;
}

export const isOverpaid = (o: { totalCents: number; paidCents: number }) =>
  o.paidCents > o.totalCents;

type BalanceFields = Pick<
  StaffCateringOrder,
  "status" | "paymentTerms" | "totalCents" | "paidCents" | "balanceDueOn" | "paymentDueOn"
>;

/**
 * Where a confirmed event's remaining balance stands today. Advisory only: an overdue balance
 * is something for a person to chase; nothing cancels automatically.
 */
export function balanceState(o: BalanceFields, today: string): BalanceState {
  if (o.status !== "CONFIRMED" && o.status !== "COMPLETED") return "NONE";
  if (o.totalCents - o.paidCents <= 0) return "NONE";
  const due = o.paymentTerms === "CREDIT_TERMS" ? o.paymentDueOn : o.balanceDueOn;
  if (!due) return "NONE";
  if (today > due) return "OVERDUE";
  return today >= addDays(due, -BALANCE_SOON_DAYS) ? "SOON" : "NONE";
}

type InvoiceFields = Pick<
  StaffCateringOrder,
  | "status"
  | "totalCents"
  | "invoiceRecorded"
  | "invoiceNeedsUpdate"
  | "xeroInvoiceTotalCents"
  | "paymentTerms"
>;

/** What is wrong with the manual Xero invoice record, if anything. */
export function invoiceIssue(o: InvoiceFields): string | null {
  if (!["AWAITING_DEPOSIT", "CONFIRMED", "COMPLETED"].includes(o.status)) return null;
  if (!o.invoiceRecorded) return "No invoice recorded yet";
  if (o.invoiceNeedsUpdate) return "Price changed since the invoice was recorded";
  if (o.xeroInvoiceTotalCents != null && o.xeroInvoiceTotalCents !== o.totalCents) {
    return "Invoice total differs from the order total";
  }
  return null;
}

type WindowFields = Pick<
  StaffCateringOrder,
  "id" | "reference" | "status" | "eventDate" | "serveTime" | "collectionTime" | "collectionNextDay"
>;

const sgInstant = (date: string, time: string) =>
  Date.parse(`${date}T${time.slice(0, 5)}:00+08:00`);

/** Serving time to collection time, collection falling on the next day when asked. */
export function eventWindow(o: WindowFields): { start: number; end: number } {
  const start = sgInstant(o.eventDate, o.serveTime);
  const end = sgInstant(
    o.collectionNextDay ? addDays(o.eventDate, 1) : o.eventDate,
    o.collectionTime,
  );
  return { start, end };
}

/**
 * Open orders whose serve-to-collection windows overlap, by order id → the other references.
 * Advisory only: overlapping events are a logistics/planning flag, never a refusal.
 */
export function findOverlaps(orders: readonly WindowFields[]): Map<string, string[]> {
  const open = orders.filter((o) => OPEN_STATUSES.includes(o.status));
  const windows = open.map((o) => ({ o, w: eventWindow(o) }));
  const out = new Map<string, string[]>();
  for (const a of windows) {
    for (const b of windows) {
      if (a.o.id === b.o.id) continue;
      if (a.w.start < b.w.end && b.w.start < a.w.end) {
        out.set(a.o.id, [...(out.get(a.o.id) ?? []), b.o.reference]);
      }
    }
  }
  return out;
}

// ===== Counts for Operations Home =====

export type CateringCounts = {
  allowed: true;
  urgent: number;
  fresh: number;
  corporate: number;
  paymentAttention: number;
  overdue: number;
  invoiceIssues: number;
  upcomingLogistics: number;
  upcomingOverlaps: number;
  weekEvents: number;
  weekPax: number;
  awaitingDeposit: number;
  overpaid: number;
};

type CountRow = StaffCateringOrder;

export function computeCateringCounts(rows: readonly CountRow[], today: string): CateringCounts {
  const overlaps = findOverlaps(rows);
  const horizon = addDays(today, UPCOMING_DAYS);
  const dow = new Date(`${today}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  const weekStart = addDays(today, -((dow + 6) % 7));
  const weekEnd = addDays(weekStart, 6);
  const upcoming = rows.filter(
    (o) => o.status === "CONFIRMED" && o.eventDate >= today && o.eventDate <= horizon,
  );
  const week = rows.filter(
    (o) =>
      (o.status === "CONFIRMED" || o.status === "COMPLETED") &&
      o.eventDate >= weekStart &&
      o.eventDate <= weekEnd,
  );
  return {
    allowed: true,
    urgent: rows.filter(
      (o) =>
        o.status === "PENDING_REVIEW" &&
        (o.priority === "URGENT" || o.priority === "CAPACITY_CHECK"),
    ).length,
    fresh: rows.filter((o) => o.status === "PENDING_REVIEW" && o.priority === "STANDARD").length,
    corporate: rows.filter((o) => o.status === "CORPORATE_REVIEW").length,
    paymentAttention: rows.filter((o) => o.paymentAttention && o.status === "CONFIRMED").length,
    overdue: rows.filter((o) => balanceState(o, today) === "OVERDUE").length,
    invoiceIssues: rows.filter((o) => invoiceIssue(o) !== null).length,
    upcomingLogistics: upcoming.filter((o) => o.logisticsAttention).length,
    upcomingOverlaps: upcoming.filter((o) => overlaps.has(o.id)).length,
    weekEvents: week.length,
    weekPax: week.reduce((sum, o) => sum + o.pax, 0),
    awaitingDeposit: rows.filter((o) => o.status === "AWAITING_DEPOSIT").length,
    overpaid: rows.filter(isOverpaid).length,
  };
}

/** Does this order belong in the given view? (Used by the server and by tests.) */
export function inView(o: StaffCateringOrder, view: CateringView, today: string): boolean {
  switch (view) {
    case "new":
      return o.status === "PENDING_REVIEW" && o.priority === "STANDARD";
    case "urgent":
      return o.status === "PENDING_REVIEW" && o.priority !== "STANDARD";
    case "corporate":
      return o.status === "CORPORATE_REVIEW";
    case "awaiting":
      return o.status === "AWAITING_CUSTOMER";
    case "deposit":
      return o.status === "AWAITING_DEPOSIT";
    case "upcoming":
      return o.status === "CONFIRMED" && o.eventDate >= today;
    case "balances":
      return (
        isOverpaid(o) ||
        ((o.status === "CONFIRMED" || o.status === "COMPLETED") &&
          (o.paymentAttention || balanceState(o, today) !== "NONE"))
      );
    case "invoices":
      return invoiceIssue(o) !== null;
    case "closed":
      return CLOSED_STATUSES.includes(o.status);
    case "all":
      return true;
  }
}

// ===== Detail =====

export type StaffCateringSelection = {
  position: number;
  courseId: string | null;
  optionId: string | null;
  courseName: string;
  optionName: string;
  surchargePerPaxCents: number;
};

export type StaffCateringAdjustment = {
  id: string;
  kind: AdjustmentKind;
  label: string;
  amountCents: number;
  gstApplicable: boolean;
  internalReason: string;
  createdAt: string;
  createdBy: string | null;
  voidedAt: string | null;
  voidedBy: string | null;
  voidReason: string | null;
};

export type StaffCateringTimelineEntry = {
  id: string;
  at: string;
  actor: string;
  text: string;
  detail: string | null;
};

export type StaffCateringDetail = StaffCateringOrder & {
  reviewReasons: string[];
  onsiteContactName: string | null;
  onsiteContactMobile: string | null;
  customerNotes: string | null;
  internalNotes: string | null;
  corporateNeeds: string[];
  companyUen: string | null;
  billingAddress: string | null;
  poNumber: string | null;
  corporateNotes: string | null;
  quoteReference: string | null;
  signedApprovalReceivedAt: string | null;
  deliveryOrderSignedAt: string | null;
  eventType: string | null;
  venueName: string;
  venueAddress: string;
  postalCode: string;
  unitNumber: string | null;
  setupType: string;
  extraTables: number;
  extraChairs: number;
  setupOther: string | null;
  hasDirectLift: boolean | null;
  unloadingDistance: string;
  difficultAccess: boolean;
  securityCheck: boolean;
  passExchange: boolean;
  escortRequired: boolean;
  accessNotes: string | null;
  packageCode: string;
  basePricePerPaxCents: number;
  minPax: number;
  optionsPerPaxCents: number;
  pricePerPaxCents: number;
  foodSubtotalCents: number;
  setupFeeCents: number;
  adjustmentsCents: number;
  gstRateBp: number;
  gstCents: number;
  priceLockedAt: string | null;
  invoiceRecordedAt: string | null;
  paymentLastReconciledAt: string | null;
  paymentLastReference: string | null;
  paymentLastMethod: string | null;
  paymentLastNote: string | null;
  declineReason: string | null;
  cancelledAt: string | null;
  cancelledByCustomer: boolean;
  cancellationReason: string | null;
  cancellationOutcome: string | null;
  cancellationAmountPayableCents: number;
  selections: StaffCateringSelection[];
  adjustments: StaffCateringAdjustment[];
  overlapsWith: string[];
  timeline: { available: boolean; entries: StaffCateringTimelineEntry[] };
};

// ===== Actions =====

export type StaffActionResult =
  | { ok: true; message?: string; outcome?: string | null; amountPayableCents?: number }
  | { ok: false; message: string };

export const ADJUSTMENT_KINDS = [
  { id: "DISCOUNT", label: "Discount", sign: -1 },
  { id: "EXTRA_TABLES", label: "Extra tables", sign: 1 },
  { id: "EXTRA_CHAIRS", label: "Extra chairs", sign: 1 },
  { id: "ACCESS_SURCHARGE", label: "Access surcharge", sign: 1 },
  { id: "OTHER", label: "Other charge", sign: 1 },
] as const;
export type AdjustmentKind = (typeof ADJUSTMENT_KINDS)[number]["id"];
const KIND_IDS = ADJUSTMENT_KINDS.map((k) => k.id) as [AdjustmentKind, ...AdjustmentKind[]];

/**
 * The database wants discounts as negative cents and charges as positive cents. Staff type a
 * positive amount; the sign follows the kind.
 */
export function signedAdjustmentCents(kind: AdjustmentKind, positiveCents: number): number {
  const sign = ADJUSTMENT_KINDS.find((k) => k.id === kind)?.sign ?? 1;
  return sign * Math.abs(positiveCents);
}

const id = z.string().uuid();
const reason = z.string().trim().min(1, "A reason is required.").max(1000);
const note = z.string().trim().max(1000).nullable();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

export const cateringIdSchema = z.object({ id });
export const cateringNoteSchema = z.object({ id, note });
export const cateringReasonSchema = z.object({ id, reason });
export const cateringRequiredNoteSchema = z.object({
  id,
  note: z.string().trim().min(1).max(1000),
});

export const cateringChangesSchema = z
  .object({
    pax: z.number().int().min(1).max(100000),
    event_date: isoDate,
    serve_time: time,
    collection_time: time,
    collection_next_day: z.boolean(),
    event_type: z.string().max(100).nullable(),
    venue_name: z.string().min(1).max(150),
    venue_address: z.string().min(5).max(300),
    postal_code: z.string().regex(/^\d{6}$/),
    unit_number: z.string().max(30).nullable(),
    setup_type: z.enum(["STANDARD", "NO_TABLE"]),
    extra_tables_requested: z.number().int().min(0).max(999),
    extra_chairs_requested: z.number().int().min(0).max(9999),
    setup_other_request: z.string().max(1000).nullable(),
    has_direct_lift: z.boolean().nullable(),
    unloading_distance: z.enum(["UNDER_20M", "20_TO_50M", "OVER_50M", "UNSURE"]),
    difficult_access: z.boolean(),
    security_check: z.boolean(),
    pass_exchange: z.boolean(),
    escort_required: z.boolean(),
    access_notes: z.string().max(1000).nullable(),
    contact_name: z.string().min(1).max(100),
    contact_email: z.string().max(255),
    contact_mobile: z.string().max(30),
    onsite_contact_name: z.string().max(100).nullable(),
    onsite_contact_mobile: z.string().max(30).nullable(),
    internal_notes: z.string().max(4000).nullable(),
    company_name: z.string().max(200).nullable(),
    corporate_needs: z.array(z.enum(CORPORATE_NEED_IDS)).max(5),
    company_uen: z.string().max(20).nullable(),
    billing_address: z.string().max(300).nullable(),
    po_number: z.string().max(60).nullable(),
    corporate_notes: z.string().max(2000).nullable(),
    quote_reference: z.string().max(100).nullable(),
    payment_due_on: isoDate.nullable(),
    // Dish choices: the database re-checks them against the package and re-prices the order.
    selections: z.array(z.object({ course_id: id, option_ids: z.array(id).max(10) })).max(40),
  })
  .partial();
export type CateringChanges = z.infer<typeof cateringChangesSchema>;

export const cateringUpdateSchema = z.object({
  id,
  changes: cateringChangesSchema,
  reason,
});

export const cateringAdjustmentSchema = z.object({
  id,
  kind: z.enum(KIND_IDS),
  label: z.string().trim().min(1, "Enter the label the customer will see.").max(200),
  amountCents: z.number().int().min(1, "Enter an amount above $0.").max(100_000_00),
  gstApplicable: z.boolean(),
  reason,
});
export const cateringVoidAdjustmentSchema = z.object({ adjustmentId: id, reason });

export const cateringInvoiceSchema = z.object({
  id,
  invoiceNumber: z.string().trim().min(1, "Enter the Xero invoice number.").max(60),
  invoiceTotalCents: z.number().int().min(0).max(1_000_000_00),
});

export const cateringCorporateConfirmSchema = z.object({
  id,
  paymentDueOn: isoDate,
  quoteReference: z.string().trim().max(100).nullable(),
  poNumber: z.string().trim().max(60).nullable(),
  signedApprovalOn: isoDate.nullable(),
  note,
});

export const cateringReconcileSchema = z.object({
  id,
  paidCents: z.number().int().min(0).max(1_000_000_00),
  method: z.string().trim().max(60).nullable(),
  reference: z.string().trim().max(120).nullable(),
  note,
});

export const cateringCompleteSchema = z.object({
  id,
  deliveryOrderSignedOn: isoDate.nullable(),
  note,
});

/** The buttons a person may see for an order in this state (the database still decides). */
export function cateringActions(status: CateringStatus, corporate: boolean) {
  const open = OPEN_STATUSES.includes(status);
  return {
    edit: open,
    adjust: open,
    requestDetails: status === "PENDING_REVIEW" || status === "CORPORATE_REVIEW",
    returnToReview: status === "AWAITING_CUSTOMER" || status === "AWAITING_DEPOSIT",
    approve:
      status === "PENDING_REVIEW" ||
      status === "CORPORATE_REVIEW" ||
      status === "AWAITING_CUSTOMER",
    confirmCorporate:
      corporate &&
      (status === "CORPORATE_REVIEW" ||
        status === "AWAITING_CUSTOMER" ||
        status === "AWAITING_DEPOSIT"),
    invoice: status !== "DECLINED" && status !== "PENDING_REVIEW" && status !== "CORPORATE_REVIEW",
    reconcile: ["AWAITING_DEPOSIT", "CONFIRMED", "COMPLETED", "CANCELLED"].includes(status),
    complete: status === "CONFIRMED",
    decline: open && status !== "CONFIRMED",
    cancel: open,
  };
}

// ===== Menu selections (staff edit) =====

type MenuCourse = { id: string; name: string; chooseCount: number; options: { id: string }[] };

/** The order's current dishes as picks per course: course id → option ids. */
export function initialMenuPicks(
  courses: readonly MenuCourse[],
  current: readonly Pick<StaffCateringSelection, "courseId" | "optionId">[],
): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const c of courses) {
    out[c.id] = current
      .filter(
        (s) => s.courseId === c.id && s.optionId && c.options.some((o) => o.id === s.optionId),
      )
      .map((s) => s.optionId as string);
  }
  return out;
}

/** Courses whose picks don't match the number to choose (the database checks again). */
export function menuPickProblems(
  courses: readonly MenuCourse[],
  picks: Record<string, string[]>,
): string[] {
  return courses
    .filter((c) => new Set(picks[c.id] ?? []).size !== c.chooseCount)
    .map((c) => `${c.name}: choose ${c.chooseCount}.`);
}

/** Exactly what `staff_update_catering_order` takes under `selections`. */
export function menuSelectionsPayload(
  courses: readonly MenuCourse[],
  picks: Record<string, string[]>,
) {
  return courses.map((c) => ({ course_id: c.id, option_ids: picks[c.id] ?? [] }));
}
