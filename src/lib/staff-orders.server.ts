import type { Database, Json } from "@/integrations/supabase/types";
import { sgDateString } from "./reservations";
import { holdsPermission } from "./staff-data.server";
import {
  ACTIVE_FOOD_STATUSES,
  type ExtraChargeReason,
  type OrderCounts,
  type OrderView,
  type StaffActionResult,
  type StaffFoodOrder,
  type StaffFoodOrderDetail,
} from "./staff-orders";
import type { OrderModifier } from "./food-orders";
import type { AppSupabaseClient } from "./supabase-client-type";

// Admin Orders (Delivery + Takeaway). Reads run as the signed-in staff member, so the tables'
// row rules (orders.read / orders.manage) decide what comes back. Every change is one of the
// database's `staff_*` functions, which check orders.manage and the order's state themselves;
// the checks here only stop a request early with a clear answer.

type OrderRow = Database["public"]["Tables"]["food_orders"]["Row"];
type DetailsRow = Database["public"]["Tables"]["food_order_delivery_details"]["Row"];
type Denied = { allowed: false };
const DENIED: Denied = { allowed: false };

const LIST_COLUMNS =
  "id, order_reference, order_type, status, payment_status, review_reason, fulfilment_date, fulfilment_time, guest_name, guest_email, guest_mobile, customer_id, total_cents, created_at, updated_at";
const DETAILS_LIST_COLUMNS =
  "order_id, window_start, window_end, is_specific_time, requested_time, specific_time_status, restricted_status, postal_code";

type ListRow = Pick<
  OrderRow,
  | "id"
  | "order_reference"
  | "order_type"
  | "status"
  | "payment_status"
  | "review_reason"
  | "fulfilment_date"
  | "fulfilment_time"
  | "guest_name"
  | "guest_email"
  | "guest_mobile"
  | "customer_id"
  | "total_cents"
  | "created_at"
  | "updated_at"
>;
type ListDetails = Pick<
  DetailsRow,
  | "order_id"
  | "window_start"
  | "window_end"
  | "is_specific_time"
  | "requested_time"
  | "specific_time_status"
  | "restricted_status"
  | "postal_code"
>;

const hhmm = (t: string | null) => (t ? t.slice(0, 5) : null);

export async function canReadOrders(supabase: AppSupabaseClient, userId: string) {
  const [read, manage] = await Promise.all([
    holdsPermission(supabase, userId, "orders.read"),
    holdsPermission(supabase, userId, "orders.manage"),
  ]);
  return { read: read || manage, manage };
}

function toStaffFoodOrder(r: ListRow, d: ListDetails | undefined): StaffFoodOrder {
  return {
    id: r.id,
    reference: r.order_reference,
    type: r.order_type,
    status: r.status,
    paymentStatus: r.payment_status,
    reviewReason: r.review_reason,
    date: r.fulfilment_date,
    time: r.fulfilment_time.slice(0, 5),
    name: r.guest_name,
    email: r.guest_email,
    mobile: r.guest_mobile,
    isLinkedCustomer: r.customer_id != null,
    totalCents: r.total_cents,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    windowStart: hhmm(d?.window_start ?? null),
    windowEnd: hhmm(d?.window_end ?? null),
    isSpecificTime: d?.is_specific_time ?? false,
    requestedTime: hhmm(d?.requested_time ?? null),
    specificTimeStatus: d ? d.specific_time_status : null,
    restrictedStatus: d ? d.restricted_status : null,
    postalCode: d?.postal_code ?? null,
  };
}

async function withDetails(
  supabase: AppSupabaseClient,
  rows: ListRow[],
): Promise<StaffFoodOrder[]> {
  const ids = rows.filter((r) => r.order_type === "DELIVERY").map((r) => r.id);
  const byOrder = new Map<string, ListDetails>();
  if (ids.length) {
    const { data, error } = await supabase
      .from("food_order_delivery_details")
      .select(DETAILS_LIST_COLUMNS)
      .in("order_id", ids);
    if (error) {
      console.error("food order details failed", error.message);
      throw new Error("Couldn't load orders.");
    }
    for (const d of data) byOrder.set(d.order_id, d);
  }
  return rows.map((r) => toStaffFoodOrder(r, byOrder.get(r.id)));
}

export async function listFoodOrders(
  supabase: AppSupabaseClient,
  userId: string,
  view: OrderView,
  now: Date = new Date(),
): Promise<Denied | { allowed: true; canManage: boolean; orders: StaffFoodOrder[] }> {
  const access = await canReadOrders(supabase, userId);
  if (!access.read) return DENIED;
  const today = sgDateString(now);

  let q = supabase.from("food_orders").select(LIST_COLUMNS);
  const soonest = () =>
    q.order("fulfilment_date", { ascending: true }).order("fulfilment_time", { ascending: true });
  switch (view) {
    case "review":
      q = q.eq("status", "PENDING_REVIEW").order("created_at", { ascending: true });
      break;
    case "payment":
      q = q.eq("status", "AWAITING_PAYMENT");
      q = soonest();
      break;
    case "paid":
      q = q.in("status", ["PAID", "CONFIRMED"]);
      q = soonest();
      break;
    case "preparing":
      q = q.eq("status", "PREPARING");
      q = soonest();
      break;
    case "ready":
      q = q.eq("status", "READY");
      q = soonest();
      break;
    case "out":
      q = q.eq("status", "OUT_FOR_DELIVERY");
      q = soonest();
      break;
    case "today":
      q = q.eq("fulfilment_date", today).in("status", ACTIVE_FOOD_STATUSES);
      q = soonest();
      break;
    case "upcoming":
      q = q.gt("fulfilment_date", today).in("status", ACTIVE_FOOD_STATUSES);
      q = soonest();
      break;
    case "completed":
      q = q.eq("status", "COMPLETED").order("updated_at", { ascending: false });
      break;
    case "closed":
      q = q.in("status", ["CANCELLED", "PAYMENT_FAILED"]).order("updated_at", { ascending: false });
      break;
  }
  const { data, error } = await q.limit(200);
  if (error) {
    console.error("food order list failed", error.message);
    throw new Error("Couldn't load orders.");
  }
  return { allowed: true, canManage: access.manage, orders: await withDetails(supabase, data) };
}

/**
 * Counts for Operations Home and the Orders tabs. A review only counts while its order is
 * still PENDING_REVIEW (a cancelled order keeps its review fields as they were).
 */
export async function countFoodOrderTodos(
  supabase: AppSupabaseClient,
  userId: string,
  now: Date = new Date(),
): Promise<Denied | ({ allowed: true } & OrderCounts)> {
  const access = await canReadOrders(supabase, userId);
  if (!access.read) return DENIED;
  const today = sgDateString(now);
  const [queues, todays] = await Promise.all([
    supabase
      .from("food_orders")
      .select("id, status")
      .in("status", ["PENDING_REVIEW", "AWAITING_PAYMENT", "PAYMENT_FAILED", "PAID"]),
    supabase
      .from("food_orders")
      .select("id")
      .eq("fulfilment_date", today)
      .in("status", ACTIVE_FOOD_STATUSES),
  ]);
  if (queues.error || todays.error) {
    console.error("food order counts failed");
    throw new Error("Couldn't load order counts.");
  }
  const count = (s: string) => queues.data.filter((r) => r.status === s).length;
  const reviewIds = queues.data.filter((r) => r.status === "PENDING_REVIEW").map((r) => r.id);
  let specificReviews = 0;
  let restrictedQuotes = 0;
  if (reviewIds.length) {
    const { data, error } = await supabase
      .from("food_order_delivery_details")
      .select("order_id, specific_time_status, restricted_status")
      .in("order_id", reviewIds);
    if (error) {
      console.error("food order review counts failed", error.message);
      throw new Error("Couldn't load order counts.");
    }
    specificReviews = data.filter((d) => d.specific_time_status === "PENDING").length;
    restrictedQuotes = data.filter((d) => d.restricted_status === "PENDING").length;
  }
  return {
    allowed: true,
    specificReviews,
    restrictedQuotes,
    awaitingPayment: count("AWAITING_PAYMENT"),
    paymentFailed: count("PAYMENT_FAILED"),
    paidToConfirm: count("PAID"),
    todayOrders: todays.data.length,
  };
}

function asModifiers(value: Json): OrderModifier[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((m) =>
    m && typeof m === "object" && !Array.isArray(m) && typeof m["name"] === "string"
      ? [
          {
            name: m["name"],
            group: typeof m["group"] === "string" ? m["group"] : null,
            price_delta_cents:
              typeof m["price_delta_cents"] === "number" ? m["price_delta_cents"] : 0,
          },
        ]
      : [],
  );
}

function feeBreakdown(value: Json) {
  const o = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  return {
    basis: typeof o["basis"] === "string" ? o["basis"] : null,
    holidaySurchargeCents:
      typeof o["holiday_surcharge_cents"] === "number" ? o["holiday_surcharge_cents"] : 0,
  };
}

export async function loadFoodOrderDetail(
  supabase: AppSupabaseClient,
  userId: string,
  id: string,
): Promise<Denied | { allowed: true; canManage: boolean; order: StaffFoodOrderDetail | null }> {
  const access = await canReadOrders(supabase, userId);
  if (!access.read) return DENIED;
  const { data: r, error } = await supabase
    .from("food_orders")
    .select(
      `${LIST_COLUMNS}, subtotal_cents, delivery_fee_cents, extra_delivery_fee_cents, gst_rate_bp, gst_cents, customer_notes, internal_notes, paid_at, paid_amount_cents, payment_provider, payment_requested_at, cancelled_at, cancelled_by, cancelled_by_customer, cancellation_reason, cancellation_financial_outcome, created_by`,
    )
    .eq("id", id)
    .maybeSingle();
  if (error) {
    console.error("food order detail failed", error.message);
    throw new Error("Couldn't load this order.");
  }
  if (!r) return { allowed: true, canManage: access.manage, order: null };

  const [details, items, charges, history] = await Promise.all([
    supabase.from("food_order_delivery_details").select("*").eq("order_id", id).maybeSingle(),
    supabase
      .from("food_order_items")
      .select(
        "item_name, category_name, quantity, unit_price_cents, modifiers, modifiers_total_cents, line_total_cents, notes, position",
      )
      .eq("order_id", id)
      .order("position", { ascending: true }),
    supabase
      .from("food_order_delivery_charges")
      .select("id, reason, amount_cents, included_in_total, note, recorded_by, created_at")
      .eq("order_id", id)
      .order("created_at", { ascending: true }),
    supabase
      .from("food_order_status_history")
      .select("id, action, from_status, to_status, note, actor_user_id, created_at")
      .eq("order_id", id)
      .order("created_at", { ascending: true }),
  ]);
  if (details.error || items.error || charges.error || history.error) {
    console.error("food order detail parts failed");
    throw new Error("Couldn't load this order.");
  }
  const d = details.data;

  // Staff names come from profiles, which only admins may read; others see "PU3 staff".
  const staffIds = [
    r.cancelled_by,
    d?.specific_time_reviewed_by,
    d?.restricted_confirmed_by,
    ...charges.data.map((c) => c.recorded_by),
    ...history.data.map((h) => h.actor_user_id),
  ].filter((v): v is string => typeof v === "string");
  const names: Record<string, string> = {};
  if (staffIds.length) {
    const { data: people } = await supabase
      .from("profiles")
      .select("id, full_name, email")
      .in("id", [...new Set(staffIds)]);
    for (const p of people ?? []) names[p.id] = p.full_name ?? p.email ?? "PU3 staff";
  }
  const who = (uid: string | null | undefined) => (uid ? (names[uid] ?? "PU3 staff") : null);
  const actor = (uid: string | null) => {
    if (!uid) return "System";
    if (r.customer_id && r.created_by === uid && !names[uid]) return "Customer";
    return names[uid] ?? "PU3 staff";
  };
  const fb = d ? feeBreakdown(d.fee_breakdown) : null;

  return {
    allowed: true,
    canManage: access.manage,
    order: {
      ...toStaffFoodOrder(r, d ?? undefined),
      subtotalCents: r.subtotal_cents,
      deliveryFeeCents: r.delivery_fee_cents,
      extraDeliveryFeeCents: r.extra_delivery_fee_cents,
      gstRateBp: r.gst_rate_bp,
      gstCents: r.gst_cents,
      customerNotes: r.customer_notes,
      internalNotes: r.internal_notes,
      paidAt: r.paid_at,
      paidAmountCents: r.paid_amount_cents,
      paymentProvider: r.payment_provider,
      paymentRequestedAt: r.payment_requested_at,
      cancelledAt: r.cancelled_at,
      cancelledBy: r.cancelled_at
        ? r.cancelled_by_customer
          ? "Customer"
          : (who(r.cancelled_by) ?? "PU3 staff")
        : null,
      cancellationReason: r.cancellation_reason,
      cancellationOutcome: r.cancellation_financial_outcome,
      createdBy: r.customer_id ? "Signed-in customer" : r.created_by ? "PU3 staff" : "Guest",
      delivery: d
        ? {
            address: d.delivery_address,
            postalCode: d.postal_code,
            unitNumber: d.unit_number,
            instructions: d.delivery_instructions,
            usedSavedAddress: d.saved_address_id != null,
            baseFeeCents: d.base_delivery_fee_cents,
            feeBasis: fb?.basis ?? null,
            holidaySurchargeCents: fb?.holidaySurchargeCents ?? 0,
            dateFlag: d.date_flag,
            specificTimeNote: d.specific_time_note,
            specificTimeReviewedAt: d.specific_time_reviewed_at,
            specificTimeReviewedBy: who(d.specific_time_reviewed_by),
            restrictedReason: d.restricted_reason,
            restrictedFeeCents: d.restricted_fee_cents,
            restrictedNote: d.restricted_note,
            restrictedConfirmedAt: d.restricted_confirmed_at,
            restrictedConfirmedBy: who(d.restricted_confirmed_by),
          }
        : null,
      items: items.data.map((i) => ({
        name: i.item_name,
        categoryName: i.category_name,
        quantity: i.quantity,
        unitPriceCents: i.unit_price_cents,
        modifiers: asModifiers(i.modifiers),
        modifiersTotalCents: i.modifiers_total_cents,
        lineTotalCents: i.line_total_cents,
        notes: i.notes,
      })),
      charges: charges.data.map((c) => ({
        id: c.id,
        reason: c.reason,
        amountCents: c.amount_cents,
        includedInTotal: c.included_in_total,
        note: c.note,
        recordedBy: who(c.recorded_by),
        createdAt: c.created_at,
      })),
      history: history.data.map((h) => ({
        id: h.id,
        action: h.action,
        fromStatus: h.from_status,
        toStatus: h.to_status,
        note: h.note,
        actor: actor(h.actor_user_id),
        createdAt: h.created_at,
      })),
    },
  };
}

// ===== Actions =====

const NO_PERMISSION = "You don't have permission to manage orders.";

async function act(
  supabase: AppSupabaseClient,
  userId: string,
  call: () => PromiseLike<{ error: { code?: string; message: string } | null }>,
): Promise<StaffActionResult> {
  if (!(await holdsPermission(supabase, userId, "orders.manage"))) {
    return { ok: false, message: NO_PERMISSION };
  }
  const { error } = await call();
  if (!error) return { ok: true };
  console.error("food order staff action failed", error.code, error.message);
  if (error.code === "42501") return { ok: false, message: NO_PERMISSION };
  // The database's own refusals are written for staff (e.g. "Order is not waiting for review").
  if (error.code === "P0001") return { ok: false, message: error.message };
  return { ok: false, message: "That didn't work. Please refresh and try again." };
}

const withNote = (note: string | null) => (note ? { _note: note } : {});

export const approveSpecificTime = (
  s: AppSupabaseClient,
  uid: string,
  id: string,
  note: string | null,
) => act(s, uid, () => s.rpc("staff_approve_specific_time", { _order_id: id, ...withNote(note) }));

export const rejectSpecificTime = (s: AppSupabaseClient, uid: string, id: string, reason: string) =>
  act(s, uid, () => s.rpc("staff_reject_specific_time", { _order_id: id, _reason: reason }));

export const approveRestrictedQuote = (
  s: AppSupabaseClient,
  uid: string,
  id: string,
  extraFeeCents: number,
  note: string | null,
) =>
  act(s, uid, () =>
    s.rpc("staff_approve_restricted_quote", {
      _order_id: id,
      _extra_fee_cents: extraFeeCents,
      ...withNote(note),
    }),
  );

export const rejectRestrictedQuote = (
  s: AppSupabaseClient,
  uid: string,
  id: string,
  reason: string,
) => act(s, uid, () => s.rpc("staff_reject_restricted_quote", { _order_id: id, _reason: reason }));

export const confirmFoodOrder = (
  s: AppSupabaseClient,
  uid: string,
  id: string,
  note: string | null,
) => act(s, uid, () => s.rpc("staff_confirm_food_order", { _order_id: id, ...withNote(note) }));

export const cancelFoodOrderAsStaff = (
  s: AppSupabaseClient,
  uid: string,
  id: string,
  reason: string,
) => act(s, uid, () => s.rpc("staff_cancel_food_order", { _order_id: id, _reason: reason }));

export const moveFoodOrderStatus = (
  s: AppSupabaseClient,
  uid: string,
  id: string,
  toStatus: "PREPARING" | "READY" | "OUT_FOR_DELIVERY" | "COMPLETED",
) =>
  act(s, uid, () =>
    s.rpc("staff_update_food_order_status", { _order_id: id, _to_status: toStatus }),
  );

export const addDeliveryCharge = (
  s: AppSupabaseClient,
  uid: string,
  id: string,
  reason: ExtraChargeReason,
  amountCents: number,
  note: string | null,
) =>
  act(s, uid, () =>
    s.rpc("staff_add_delivery_charge", {
      _order_id: id,
      _reason: reason,
      _amount_cents: amountCents,
      ...withNote(note),
    }),
  );
