import type { Database, Json } from "@/integrations/supabase/types";
import {
  isCateringPaymentStatus,
  isCateringStatus,
  type CateringPaymentStatus,
  type CateringPriority,
  type CateringStatus,
} from "./catering";
import { sgDateString } from "./reservations";
import { holdsPermission } from "./staff-data.server";
import {
  CLOSED_STATUSES,
  computeCateringCounts,
  findOverlaps,
  inView,
  OPEN_STATUSES,
  signedAdjustmentCents,
  type AdjustmentKind,
  type CateringChanges,
  type CateringCounts,
  type CateringView,
  type StaffActionResult,
  type StaffCateringAdjustment,
  type StaffCateringDetail,
  type StaffCateringOrder,
  type StaffCateringTimelineEntry,
} from "./staff-catering";
import type { AppSupabaseClient } from "./supabase-client-type";

// Admin Catering. Reads run as the signed-in staff member, so the tables' row rules
// (catering.read / catering.manage) decide what comes back. Every change is one of the
// database's `staff_*` functions, which check catering.manage and the order's state
// themselves; the checks here only stop a request early with a clear answer.

type OrderRow = Database["public"]["Tables"]["catering_orders"]["Row"];
type Denied = { allowed: false };
const DENIED: Denied = { allowed: false };

const LIST_COLUMNS =
  "id, order_reference, status, review_priority, payment_status, payment_terms, logistics_attention, payment_attention, contact_name, contact_email, contact_mobile, company_name, corporate_needs, event_date, serve_time, collection_time, collection_next_day, package_name, pax, total_cents, deposit_due_cents, paid_cents, balance_due_on, payment_due_on, xero_invoice_number, xero_invoice_total_cents, invoice_recorded_at, invoice_needs_update, customer_id, created_at, updated_at";

type ListRow = Pick<
  OrderRow,
  | "id"
  | "order_reference"
  | "status"
  | "review_priority"
  | "payment_status"
  | "payment_terms"
  | "logistics_attention"
  | "payment_attention"
  | "contact_name"
  | "contact_email"
  | "contact_mobile"
  | "company_name"
  | "corporate_needs"
  | "event_date"
  | "serve_time"
  | "collection_time"
  | "collection_next_day"
  | "package_name"
  | "pax"
  | "total_cents"
  | "deposit_due_cents"
  | "paid_cents"
  | "balance_due_on"
  | "payment_due_on"
  | "xero_invoice_number"
  | "xero_invoice_total_cents"
  | "invoice_recorded_at"
  | "invoice_needs_update"
  | "customer_id"
  | "created_at"
  | "updated_at"
>;

const hhmm = (t: string) => t.slice(0, 5);
const status = (v: string): CateringStatus => (isCateringStatus(v) ? v : "PENDING_REVIEW");
const payment = (v: string): CateringPaymentStatus => (isCateringPaymentStatus(v) ? v : "NOT_DUE");

export function toStaffCateringOrder(r: ListRow): StaffCateringOrder {
  return {
    id: r.id,
    reference: r.order_reference,
    status: status(r.status),
    priority: r.review_priority as CateringPriority,
    paymentStatus: payment(r.payment_status),
    paymentTerms: r.payment_terms === "CREDIT_TERMS" ? "CREDIT_TERMS" : "DEPOSIT_50",
    logisticsAttention: r.logistics_attention,
    paymentAttention: r.payment_attention,
    contactName: r.contact_name,
    contactEmail: r.contact_email,
    contactMobile: r.contact_mobile,
    companyName: r.company_name,
    corporate: r.corporate_needs.length > 0,
    eventDate: r.event_date,
    serveTime: hhmm(r.serve_time),
    collectionTime: hhmm(r.collection_time),
    collectionNextDay: r.collection_next_day,
    packageName: r.package_name,
    pax: r.pax,
    totalCents: r.total_cents,
    depositDueCents: r.deposit_due_cents,
    paidCents: r.paid_cents,
    balanceDueOn: r.balance_due_on,
    paymentDueOn: r.payment_due_on,
    xeroInvoiceNumber: r.xero_invoice_number,
    xeroInvoiceTotalCents: r.xero_invoice_total_cents,
    invoiceRecorded: r.invoice_recorded_at != null,
    invoiceNeedsUpdate: r.invoice_needs_update,
    isLinkedCustomer: r.customer_id != null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export async function canReadCatering(supabase: AppSupabaseClient, userId: string) {
  const [read, manage] = await Promise.all([
    holdsPermission(supabase, userId, "catering.read"),
    holdsPermission(supabase, userId, "catering.manage"),
  ]);
  return { read: read || manage, manage };
}

/** Coarse database filter per view; `inView` then applies the exact rule. */
const VIEW_STATUSES: Partial<Record<CateringView, readonly CateringStatus[]>> = {
  new: ["PENDING_REVIEW"],
  urgent: ["PENDING_REVIEW"],
  corporate: ["CORPORATE_REVIEW"],
  awaiting: ["AWAITING_CUSTOMER"],
  deposit: ["AWAITING_DEPOSIT"],
  upcoming: ["CONFIRMED"],
  balances: ["AWAITING_DEPOSIT", "CONFIRMED", "COMPLETED", "CANCELLED"],
  invoices: ["AWAITING_DEPOSIT", "CONFIRMED", "COMPLETED"],
  closed: CLOSED_STATUSES,
};

const PRIORITY_RANK: Record<CateringPriority, number> = {
  URGENT: 0,
  CAPACITY_CHECK: 1,
  STANDARD: 2,
};

function sortFor(view: CateringView, rows: StaffCateringOrder[]): StaffCateringOrder[] {
  const byEvent = (a: StaffCateringOrder, b: StaffCateringOrder) =>
    a.eventDate.localeCompare(b.eventDate) || a.serveTime.localeCompare(b.serveTime);
  switch (view) {
    case "urgent":
      return rows.sort(
        (a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || byEvent(a, b),
      );
    case "new":
      return rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    case "closed":
      return rows.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    case "all":
      return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    default:
      return rows.sort(byEvent);
  }
}

/** Keeps only characters safe inside a PostgREST `or` filter. */
function searchTerm(q: string | undefined): string {
  return (q ?? "")
    .replace(/[^\p{L}\p{N} @.+-]/gu, "")
    .trim()
    .slice(0, 60);
}

type OverlapRow = Pick<
  OrderRow,
  | "id"
  | "order_reference"
  | "status"
  | "event_date"
  | "serve_time"
  | "collection_time"
  | "collection_next_day"
>;

async function loadOverlaps(
  supabase: AppSupabaseClient,
  fromDate: string,
  extra: StaffCateringOrder[] = [],
): Promise<Map<string, string[]>> {
  const { data, error } = await supabase
    .from("catering_orders")
    .select(
      "id, order_reference, status, event_date, serve_time, collection_time, collection_next_day",
    )
    .in("status", [...OPEN_STATUSES])
    .gte("event_date", fromDate)
    .limit(1000);
  if (error) {
    console.error("catering overlap load failed", error.message);
    throw new Error("Couldn't load catering orders.");
  }
  const rows = (data as OverlapRow[]).map((r) => ({
    id: r.id,
    reference: r.order_reference,
    status: status(r.status),
    eventDate: r.event_date,
    serveTime: hhmm(r.serve_time),
    collectionTime: hhmm(r.collection_time),
    collectionNextDay: r.collection_next_day,
  }));
  for (const e of extra) if (!rows.some((r) => r.id === e.id)) rows.push(e);
  return findOverlaps(rows);
}

export async function listCateringOrders(
  supabase: AppSupabaseClient,
  userId: string,
  view: CateringView,
  q: string | undefined,
  now: Date = new Date(),
): Promise<
  | Denied
  | {
      allowed: true;
      canManage: boolean;
      today: string;
      orders: StaffCateringOrder[];
      overlaps: Record<string, string[]>;
    }
> {
  const access = await canReadCatering(supabase, userId);
  if (!access.read) return DENIED;
  const today = sgDateString(now);

  let query = supabase.from("catering_orders").select(LIST_COLUMNS);
  const statuses = VIEW_STATUSES[view];
  if (statuses) query = query.in("status", [...statuses]);
  if (view === "upcoming") query = query.gte("event_date", today);
  const term = searchTerm(q);
  if (term) {
    const digits = term.replace(/\D/g, "");
    const parts = [
      `order_reference.ilike.%${term}%`,
      `contact_name.ilike.%${term}%`,
      `company_name.ilike.%${term}%`,
    ];
    if (digits.length >= 3) parts.push(`contact_mobile.ilike.%${digits}%`);
    query = query.or(parts.join(","));
  }
  const { data, error } = await query.limit(500);
  if (error) {
    console.error("catering list failed", error.message);
    throw new Error("Couldn't load catering orders.");
  }
  const rows = sortFor(
    view,
    (data as ListRow[]).map(toStaffCateringOrder).filter((o) => inView(o, view, today)),
  ).slice(0, 200);
  const overlaps = await loadOverlaps(supabase, today);
  return {
    allowed: true,
    canManage: access.manage,
    today,
    orders: rows,
    overlaps: Object.fromEntries(
      rows.flatMap((o) => (overlaps.has(o.id) ? [[o.id, overlaps.get(o.id)!]] : [])),
    ),
  };
}

export async function countCateringTodos(
  supabase: AppSupabaseClient,
  userId: string,
  now: Date = new Date(),
): Promise<Denied | CateringCounts> {
  const access = await canReadCatering(supabase, userId);
  if (!access.read) return DENIED;
  const today = sgDateString(now);
  const since = sgDateString(new Date(now.getTime() - 365 * 864e5));
  const { data, error } = await supabase
    .from("catering_orders")
    .select(LIST_COLUMNS)
    .in("status", [...OPEN_STATUSES, "COMPLETED", "CANCELLED"])
    .gte("event_date", since)
    .limit(2000);
  if (error) {
    console.error("catering counts failed", error.message);
    throw new Error("Couldn't load catering counts.");
  }
  return computeCateringCounts((data as ListRow[]).map(toStaffCateringOrder), today);
}

// ===== Detail =====

const ACTION_TEXT: Record<string, string> = {
  created: "Request received",
  review_routed: "Routed for review",
  staff_updated: "Order details changed",
  staff_update_reason: "Change recorded",
  adjustment_added: "Price adjustment added",
  adjustment_voided: "Price adjustment voided",
  details_requested: "Details requested from the customer",
  returned_to_review: "Returned to review",
  approved: "Approved, price locked",
  invoice_recorded: "Xero invoice recorded",
  invoice_updated: "Xero invoice updated",
  corporate_confirmed: "Confirmed on corporate credit terms",
  payment_reconciled: "Payment total reconciled",
  confirmed_by_deposit: "Confirmed: deposit covered",
  completed: "Marked completed",
  declined: "Declined",
  cancelled_by_staff: "Cancelled by PU3",
  cancelled_by_customer: "Cancelled by the customer",
  updated: "Order updated",
};

const humanize = (a: string) => {
  const s = a.replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
};

function asRecord(v: Json | null): Record<string, Json | undefined> | null {
  return v && typeof v === "object" && !Array.isArray(v) ? v : null;
}

function timelineText(action: string, after: Json | null): { text: string; detail: string | null } {
  const key = action.replace(/^catering_orders\./, "");
  const base = key.endsWith("_note") ? key.slice(0, -5) : key;
  const data = asRecord(after);
  const detail =
    typeof data?.["note"] === "string"
      ? (data["note"] as string)
      : typeof data?.["reason"] === "string"
        ? (data["reason"] as string)
        : null;
  return { text: ACTION_TEXT[base] ?? humanize(base), detail };
}

export async function loadCateringDetail(
  supabase: AppSupabaseClient,
  userId: string,
  id: string,
  now: Date = new Date(),
): Promise<Denied | { allowed: true; canManage: boolean; order: StaffCateringDetail | null }> {
  const access = await canReadCatering(supabase, userId);
  if (!access.read) return DENIED;
  const { data: r, error } = await supabase
    .from("catering_orders")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error) {
    console.error("catering detail failed", error.message);
    throw new Error("Couldn't load this catering order.");
  }
  if (!r) return { allowed: true, canManage: access.manage, order: null };

  const canAudit = await holdsPermission(supabase, userId, "audit.read");
  const [selections, adjustments, audit] = await Promise.all([
    supabase
      .from("catering_order_selections")
      .select("position, course_id, option_id, course_name, option_name, surcharge_per_pax_cents")
      .eq("order_id", id)
      .order("position", { ascending: true }),
    supabase
      .from("catering_order_adjustments")
      .select(
        "id, kind, label, amount_cents, gst_applicable, internal_reason, created_by, created_at, voided_at, voided_by, void_reason",
      )
      .eq("order_id", id)
      .order("created_at", { ascending: true }),
    canAudit
      ? supabase
          .from("audit_log")
          .select("id, created_at, actor_user_id, action, after_data")
          .eq("entity_type", "catering_orders")
          .eq("entity_id", id)
          .order("created_at", { ascending: true })
          .limit(200)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (selections.error || adjustments.error || audit.error) {
    console.error("catering detail parts failed");
    throw new Error("Couldn't load this catering order.");
  }

  // Staff names come from profiles, which only admins may read; others see "PU3 staff".
  const staffIds = [
    ...adjustments.data.flatMap((a) => [a.created_by, a.voided_by]),
    ...audit.data.map((a) => a.actor_user_id),
  ].filter((v): v is string => typeof v === "string");
  const names: Record<string, string> = {};
  if (staffIds.length) {
    const { data: people } = await supabase
      .from("profiles")
      .select("id, full_name, email")
      .in("id", [...new Set(staffIds)]);
    for (const p of people ?? []) names[p.id] = p.full_name ?? p.email ?? "PU3 staff";
  }
  const who = (uid: string | null) => (uid ? (names[uid] ?? "PU3 staff") : null);

  const list = toStaffCateringOrder(r as ListRow);
  const overlaps = await loadOverlaps(supabase, sgDateString(new Date(now.getTime() - 864e5)), [
    list,
  ]);
  const timeline: StaffCateringTimelineEntry[] = audit.data.map((a) => {
    const t = timelineText(a.action, a.after_data);
    return {
      id: a.id,
      at: a.created_at,
      actor: a.actor_user_id ? (names[a.actor_user_id] ?? "PU3 staff") : "Customer",
      text: t.text,
      detail: t.detail,
    };
  });

  return {
    allowed: true,
    canManage: access.manage,
    order: {
      ...list,
      reviewReasons: r.review_reasons,
      onsiteContactName: r.onsite_contact_name,
      onsiteContactMobile: r.onsite_contact_mobile,
      customerNotes: r.customer_notes,
      internalNotes: r.internal_notes,
      corporateNeeds: r.corporate_needs,
      companyUen: r.company_uen,
      billingAddress: r.billing_address,
      poNumber: r.po_number,
      corporateNotes: r.corporate_notes,
      quoteReference: r.quote_reference,
      signedApprovalReceivedAt: r.signed_approval_received_at,
      deliveryOrderSignedAt: r.delivery_order_signed_at,
      eventType: r.event_type,
      venueName: r.venue_name,
      venueAddress: r.venue_address,
      postalCode: r.postal_code,
      unitNumber: r.unit_number,
      setupType: r.setup_type,
      extraTables: r.extra_tables_requested,
      extraChairs: r.extra_chairs_requested,
      setupOther: r.setup_other_request,
      hasDirectLift: r.has_direct_lift,
      unloadingDistance: r.unloading_distance,
      difficultAccess: r.difficult_access,
      securityCheck: r.security_check,
      passExchange: r.pass_exchange,
      escortRequired: r.escort_required,
      accessNotes: r.access_notes,
      packageCode: r.package_code,
      basePricePerPaxCents: r.base_price_per_pax_cents,
      minPax: r.min_pax,
      optionsPerPaxCents: r.options_per_pax_cents,
      pricePerPaxCents: r.price_per_pax_cents,
      foodSubtotalCents: r.food_subtotal_cents,
      setupFeeCents: r.setup_fee_cents,
      adjustmentsCents: r.adjustments_cents,
      gstRateBp: r.gst_rate_bp,
      gstCents: r.gst_cents,
      priceLockedAt: r.price_locked_at,
      invoiceRecordedAt: r.invoice_recorded_at,
      paymentLastReconciledAt: r.payment_last_reconciled_at,
      paymentLastReference: r.payment_last_reference,
      paymentLastMethod: r.payment_last_method,
      paymentLastNote: r.payment_last_note,
      declineReason: r.decline_reason,
      cancelledAt: r.cancelled_at,
      cancelledByCustomer: r.cancelled_by_customer,
      cancellationReason: r.cancellation_reason,
      cancellationOutcome: r.cancellation_outcome,
      cancellationAmountPayableCents: r.cancellation_amount_payable_cents,
      selections: selections.data.map((s) => ({
        position: s.position,
        courseId: s.course_id,
        optionId: s.option_id,
        courseName: s.course_name,
        optionName: s.option_name,
        surchargePerPaxCents: s.surcharge_per_pax_cents,
      })),
      adjustments: adjustments.data.map((a): StaffCateringAdjustment => ({
        id: a.id,
        kind: a.kind as AdjustmentKind,
        label: a.label,
        amountCents: a.amount_cents,
        gstApplicable: a.gst_applicable,
        internalReason: a.internal_reason,
        createdAt: a.created_at,
        createdBy: who(a.created_by),
        voidedAt: a.voided_at,
        voidedBy: who(a.voided_by),
        voidReason: a.void_reason,
      })),
      overlapsWith: overlaps.get(r.id) ?? [],
      timeline: { available: canAudit, entries: timeline },
    },
  };
}

// ===== Actions =====

const NO_PERMISSION = "You don't have permission to manage catering.";

async function act(
  supabase: AppSupabaseClient,
  userId: string,
  call: () => PromiseLike<{ data: Json | null; error: { code?: string; message: string } | null }>,
): Promise<StaffActionResult> {
  if (!(await holdsPermission(supabase, userId, "catering.manage"))) {
    return { ok: false, message: NO_PERMISSION };
  }
  const { data, error } = await call();
  if (!error) {
    const row = asRecord(data);
    const result: StaffActionResult = {
      ok: true,
      outcome:
        typeof row?.["cancellation_outcome"] === "string" ? row["cancellation_outcome"] : null,
    };
    const payable = row?.["cancellation_amount_payable_cents"];
    if (typeof payable === "number") result.amountPayableCents = payable;
    return result;
  }
  console.error("catering staff action failed", error.code, error.message);
  if (error.code === "42501") return { ok: false, message: NO_PERMISSION };
  // The database's own refusals are written for staff (e.g. "Pax cannot be reduced after confirmation").
  if (error.code === "P0001") return { ok: false, message: error.message };
  return { ok: false, message: "That didn't work. Please refresh and try again." };
}

const withNote = (note: string | null) => (note ? { _note: note } : {});

export const updateCateringOrder = (
  s: AppSupabaseClient,
  uid: string,
  id: string,
  changes: CateringChanges,
  reason: string,
) =>
  act(s, uid, () =>
    s.rpc("staff_update_catering_order", {
      _order_id: id,
      _changes: changes as unknown as Json,
      _reason: reason,
    }),
  );

export const addCateringAdjustment = (
  s: AppSupabaseClient,
  uid: string,
  input: {
    id: string;
    kind: AdjustmentKind;
    label: string;
    amountCents: number;
    gstApplicable: boolean;
    reason: string;
  },
) =>
  act(s, uid, () =>
    s.rpc("staff_add_catering_adjustment", {
      _order_id: input.id,
      _kind: input.kind,
      _label: input.label,
      _amount_cents: signedAdjustmentCents(input.kind, input.amountCents),
      _gst_applicable: input.gstApplicable,
      _internal_reason: input.reason,
    }),
  );

export const voidCateringAdjustment = (
  s: AppSupabaseClient,
  uid: string,
  adjustmentId: string,
  reason: string,
) =>
  act(s, uid, () =>
    s.rpc("staff_void_catering_adjustment", { _adjustment_id: adjustmentId, _reason: reason }),
  );

export const requestCateringDetails = (
  s: AppSupabaseClient,
  uid: string,
  id: string,
  note: string,
) => act(s, uid, () => s.rpc("staff_request_catering_details", { _order_id: id, _note: note }));

export const returnCateringToReview = (
  s: AppSupabaseClient,
  uid: string,
  id: string,
  note: string | null,
) =>
  act(s, uid, () => s.rpc("staff_return_catering_to_review", { _order_id: id, ...withNote(note) }));

export const approveCateringOrder = (
  s: AppSupabaseClient,
  uid: string,
  id: string,
  note: string | null,
) => act(s, uid, () => s.rpc("staff_approve_catering_order", { _order_id: id, ...withNote(note) }));

export const recordCateringInvoice = (
  s: AppSupabaseClient,
  uid: string,
  id: string,
  invoiceNumber: string,
  invoiceTotalCents: number,
) =>
  act(s, uid, () =>
    s.rpc("staff_record_catering_invoice", {
      _order_id: id,
      _invoice_number: invoiceNumber,
      _invoice_total_cents: invoiceTotalCents,
    }),
  );

/**
 * Confirms a corporate request on approved credit terms. The database function takes the due
 * date, approval time and note; the quote reference and PO number are saved on the order with
 * the ordinary staff update afterwards.
 */
export async function confirmCorporateCatering(
  s: AppSupabaseClient,
  uid: string,
  input: {
    id: string;
    paymentDueOn: string;
    quoteReference: string | null;
    poNumber: string | null;
    signedApprovalOn: string | null;
    note: string | null;
  },
): Promise<StaffActionResult> {
  const confirmed = await act(s, uid, () =>
    s.rpc("staff_confirm_corporate_catering", {
      _order_id: input.id,
      _payment_due_on: input.paymentDueOn,
      ...(input.signedApprovalOn
        ? { _signed_approval_received_at: `${input.signedApprovalOn}T00:00:00+08:00` }
        : {}),
      ...withNote(input.note),
    }),
  );
  if (!confirmed.ok) return confirmed;
  const changes: CateringChanges = {};
  if (input.quoteReference) changes.quote_reference = input.quoteReference;
  if (input.poNumber) changes.po_number = input.poNumber;
  if (Object.keys(changes).length === 0) return confirmed;
  const saved = await updateCateringOrder(
    s,
    uid,
    input.id,
    changes,
    "Corporate confirmation details",
  );
  return saved.ok
    ? confirmed
    : {
        ok: false,
        message: `The order is confirmed on credit terms, but the quote reference / PO number could not be saved: ${saved.message}`,
      };
}

export const reconcileCateringPaidTotal = (
  s: AppSupabaseClient,
  uid: string,
  input: {
    id: string;
    paidCents: number;
    method: string | null;
    reference: string | null;
    note: string | null;
  },
) =>
  act(s, uid, () =>
    s.rpc("staff_reconcile_catering_paid_total", {
      _order_id: input.id,
      _paid_cents: input.paidCents,
      ...(input.method ? { _method: input.method } : {}),
      ...(input.reference ? { _reference: input.reference } : {}),
      ...withNote(input.note),
    }),
  );

export const completeCateringOrder = (
  s: AppSupabaseClient,
  uid: string,
  input: { id: string; deliveryOrderSignedOn: string | null; note: string | null },
) =>
  act(s, uid, () =>
    s.rpc("staff_complete_catering_order", {
      _order_id: input.id,
      ...(input.deliveryOrderSignedOn
        ? { _delivery_order_signed_at: `${input.deliveryOrderSignedOn}T00:00:00+08:00` }
        : {}),
      ...withNote(input.note),
    }),
  );

export const declineCateringOrder = (
  s: AppSupabaseClient,
  uid: string,
  id: string,
  reason: string,
) => act(s, uid, () => s.rpc("staff_decline_catering_order", { _order_id: id, _reason: reason }));

export const cancelCateringOrderAsStaff = (
  s: AppSupabaseClient,
  uid: string,
  id: string,
  reason: string,
) => act(s, uid, () => s.rpc("staff_cancel_catering_order", { _order_id: id, _reason: reason }));
