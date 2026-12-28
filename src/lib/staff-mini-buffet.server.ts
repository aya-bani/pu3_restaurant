import type { Database, Json } from "@/integrations/supabase/types";
import { miniBuffetSearchFilter } from "./admin-search";
import { sgDateString } from "./reservations";
import { holdsPermission } from "./staff-data.server";
import {
  ACTIVE_MINI_STATUSES,
  miniTimelineText,
  type MiniCounts,
  type MiniView,
  type StaffActionResult,
  type StaffMiniOrder,
  type StaffMiniOrderDetail,
} from "./staff-mini-buffet";
import type { AppSupabaseClient } from "./supabase-client-type";

// Admin Mini Buffet. Reads run as the signed-in staff member, so the tables' row rules
// (orders.read / orders.manage) decide what comes back. Every change is one of the database's
// `staff_*_mini_buffet_*` functions, which check orders.manage and the order's state themselves.

type Row = Database["public"]["Tables"]["mini_buffet_orders"]["Row"];
type PackageRow = Database["public"]["Tables"]["mini_buffet_order_packages"]["Row"];
type Denied = { allowed: false };
const DENIED: Denied = { allowed: false };

const LIST_COLUMNS =
  "id, order_reference, status, payment_status, customer_name, customer_email, customer_mobile, customer_id, delivery_date, window_start, window_end, requested_specific_time, delivery_address, unit_number, postal_code, total_pax, total_cents, paid_cents, created_at";

type ListRow = Pick<
  Row,
  | "id"
  | "order_reference"
  | "status"
  | "payment_status"
  | "customer_name"
  | "customer_email"
  | "customer_mobile"
  | "customer_id"
  | "delivery_date"
  | "window_start"
  | "window_end"
  | "requested_specific_time"
  | "delivery_address"
  | "unit_number"
  | "postal_code"
  | "total_pax"
  | "total_cents"
  | "paid_cents"
  | "created_at"
>;

const hhmm = (t: string | null) => (t ? t.slice(0, 5) : null);

export async function canReadMini(supabase: AppSupabaseClient, userId: string) {
  const [read, manage] = await Promise.all([
    holdsPermission(supabase, userId, "orders.read"),
    holdsPermission(supabase, userId, "orders.manage"),
  ]);
  return { read: read || manage, manage };
}

function toStaffOrder(r: ListRow, packages: PackageRow[]): StaffMiniOrder {
  return {
    id: r.id,
    reference: r.order_reference,
    status: r.status,
    paymentStatus: r.payment_status,
    name: r.customer_name,
    email: r.customer_email,
    mobile: r.customer_mobile,
    isLinkedCustomer: r.customer_id != null,
    date: r.delivery_date,
    windowStart: hhmm(r.window_start),
    windowEnd: hhmm(r.window_end),
    requestedTime: hhmm(r.requested_specific_time),
    address: r.delivery_address,
    unitNumber: r.unit_number,
    postalCode: r.postal_code,
    totalPax: r.total_pax,
    packageSummary: packages.map((p) => `${p.package_name} ${p.pax}`).join(" · "),
    totalCents: r.total_cents,
    paidCents: r.paid_cents,
    createdAt: r.created_at,
  };
}

async function packagesFor(supabase: AppSupabaseClient, ids: string[]) {
  const byOrder = new Map<string, PackageRow[]>();
  if (ids.length === 0) return byOrder;
  const { data, error } = await supabase
    .from("mini_buffet_order_packages")
    .select("*")
    .in("order_id", ids)
    .order("position", { ascending: true });
  if (error) {
    console.error("mini buffet packages failed", error.message);
    throw new Error("Couldn't load orders.");
  }
  for (const p of data) byOrder.set(p.order_id, [...(byOrder.get(p.order_id) ?? []), p]);
  return byOrder;
}

export async function listMiniOrders(
  supabase: AppSupabaseClient,
  userId: string,
  view: MiniView,
  search: string | undefined,
  now: Date = new Date(),
): Promise<Denied | { allowed: true; canManage: boolean; orders: StaffMiniOrder[] }> {
  const access = await canReadMini(supabase, userId);
  if (!access.read) return DENIED;
  const today = sgDateString(now);
  let q = supabase.from("mini_buffet_orders").select(LIST_COLUMNS);
  const soonest = () =>
    q.order("delivery_date", { ascending: true }).order("window_start", { ascending: true });
  switch (view) {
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
    case "out":
      q = q.eq("status", "OUT_FOR_DELIVERY");
      q = soonest();
      break;
    case "completed":
      q = q.eq("status", "COMPLETED").order("updated_at", { ascending: false });
      break;
    case "closed":
      q = q.in("status", ["CANCELLED", "PAYMENT_FAILED"]).order("updated_at", { ascending: false });
      break;
    case "upcoming":
      q = q.gte("delivery_date", today).in("status", ACTIVE_MINI_STATUSES);
      q = soonest();
      break;
    case "all":
      q = q.order("created_at", { ascending: false });
      break;
  }
  const filter = search ? miniBuffetSearchFilter(search) : null;
  if (filter) q = q.or(filter);
  const { data, error } = await q.limit(200);
  if (error) {
    console.error("mini buffet list failed", error.message);
    throw new Error("Couldn't load orders.");
  }
  const pk = await packagesFor(
    supabase,
    data.map((r) => r.id),
  );
  return {
    allowed: true,
    canManage: access.manage,
    orders: data.map((r) => toStaffOrder(r, pk.get(r.id) ?? [])),
  };
}

export async function countMiniTodos(
  supabase: AppSupabaseClient,
  userId: string,
  now: Date = new Date(),
): Promise<Denied | ({ allowed: true } & MiniCounts)> {
  const access = await canReadMini(supabase, userId);
  if (!access.read) return DENIED;
  const today = sgDateString(now);
  const { data, error } = await supabase
    .from("mini_buffet_orders")
    .select("id, status, delivery_date")
    .in("status", [
      "AWAITING_PAYMENT",
      "PAYMENT_FAILED",
      "PAID",
      "CONFIRMED",
      "PREPARING",
      "OUT_FOR_DELIVERY",
    ]);
  if (error) {
    console.error("mini buffet counts failed");
    throw new Error("Couldn't load order counts.");
  }
  const n = (s: string) => data.filter((r) => r.status === s).length;
  return {
    allowed: true,
    awaitingPayment: n("AWAITING_PAYMENT"),
    paymentFailed: n("PAYMENT_FAILED"),
    upcomingConfirmed: data.filter(
      (r) => (r.status === "PAID" || r.status === "CONFIRMED") && r.delivery_date >= today,
    ).length,
    preparing: n("PREPARING"),
    outForDelivery: n("OUT_FOR_DELIVERY"),
  };
}

export async function loadMiniDetail(
  supabase: AppSupabaseClient,
  userId: string,
  id: string,
): Promise<Denied | { allowed: true; canManage: boolean; order: StaffMiniOrderDetail | null }> {
  const access = await canReadMini(supabase, userId);
  if (!access.read) return DENIED;
  const { data: r, error } = await supabase
    .from("mini_buffet_orders")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error) {
    console.error("mini buffet detail failed", error.message);
    throw new Error("Couldn't load this order.");
  }
  if (!r) return { allowed: true, canManage: access.manage, order: null };

  const canAudit = await holdsPermission(supabase, userId, "audit.read");
  const [pk, audit] = await Promise.all([
    packagesFor(supabase, [id]),
    canAudit
      ? supabase
          .from("audit_log")
          .select("id, created_at, actor_user_id, action, after_data")
          .eq("entity_type", "mini_buffet_orders")
          .eq("entity_id", id)
          .order("created_at", { ascending: true })
          .limit(200)
      : Promise.resolve({ data: null, error: null }),
  ]);
  if (audit.error) {
    console.error("mini buffet audit failed");
    throw new Error("Couldn't load this order.");
  }
  const packages = pk.get(id) ?? [];

  const staffIds = [r.cancelled_by, ...(audit.data ?? []).map((a) => a.actor_user_id)].filter(
    (v): v is string => typeof v === "string",
  );
  const names: Record<string, string> = {};
  if (staffIds.length) {
    const { data: people } = await supabase
      .from("profiles")
      .select("id, full_name, email")
      .in("id", [...new Set(staffIds)]);
    for (const p of people ?? []) names[p.id] = p.full_name ?? p.email ?? "PU3 staff";
  }
  const who = (uid: string | null) => (uid ? (names[uid] ?? "PU3 staff") : null);

  return {
    allowed: true,
    canManage: access.manage,
    order: {
      ...toStaffOrder(r, packages),
      deliveryWindowId: r.delivery_window_id,
      packages: packages.map((p) => ({
        package_code: p.package_code,
        package_name: p.package_name,
        pax: p.pax,
        base_15_pax_cents: p.base_15_pax_cents,
        add_5_pax_cents: p.add_5_pax_cents,
        line_subtotal_cents: p.line_subtotal_cents,
        included_items: p.included_items,
      })),
      complimentaryTehTarik: r.complimentary_teh_tarik_3l,
      foodSubtotalCents: r.food_subtotal_cents,
      deliveryFeeCents: r.delivery_fee_cents,
      gstRateBp: r.gst_rate_bp,
      gstCents: r.gst_cents,
      paidAt: r.paid_at,
      paymentProvider: r.payment_provider,
      paymentReference: r.payment_reference,
      paymentNote: r.payment_note,
      deliveryContactName: r.delivery_contact_name,
      deliveryContactMobile: r.delivery_contact_mobile,
      deliveryNotes: r.delivery_notes,
      customerNotes: r.customer_notes,
      internalNotes: r.internal_notes,
      cancelledAt: r.cancelled_at,
      cancelledBy: r.cancelled_at
        ? r.cancelled_by_customer
          ? "Customer"
          : (who(r.cancelled_by) ?? "PU3 staff")
        : null,
      cancellationReason: r.cancellation_reason,
      cancellationOutcome: r.cancellation_outcome,
      updatedAt: r.updated_at,
      timeline: audit.data
        ? audit.data.map((a) => {
            const t = miniTimelineText(a.action, a.after_data);
            return {
              id: a.id,
              at: a.created_at,
              actor: a.actor_user_id ? (names[a.actor_user_id] ?? "PU3 staff") : "Customer",
              text: t.text,
              detail: t.detail,
            };
          })
        : null,
    },
  };
}

// ===== Actions =====

const NO_PERMISSION = "You don't have permission to manage orders.";

async function act(
  supabase: AppSupabaseClient,
  userId: string,
  call: () => PromiseLike<{ data: Json | null; error: { code?: string; message: string } | null }>,
  describe?: (data: Json | null) => string | undefined,
): Promise<StaffActionResult> {
  if (!(await holdsPermission(supabase, userId, "orders.manage"))) {
    return { ok: false, message: NO_PERMISSION };
  }
  const { data, error } = await call();
  if (!error) {
    const message = describe?.(data);
    return message ? { ok: true, message } : { ok: true };
  }
  console.error("mini buffet staff action failed", error.code, error.message);
  if (error.code === "42501") return { ok: false, message: NO_PERMISSION };
  // The database's own refusals are written for staff (e.g. "This Mini Buffet order is not fully paid").
  if (error.code === "P0001") return { ok: false, message: error.message };
  return { ok: false, message: "That didn't work. Please refresh and try again." };
}

const withNote = (note: string | null | undefined) => (note ? { _note: note } : {});

export const updateMiniOrder = (
  s: AppSupabaseClient,
  uid: string,
  id: string,
  changes: Record<string, string>,
  reason: string | null,
) =>
  act(s, uid, () =>
    s.rpc("staff_update_mini_buffet_order", {
      _order_id: id,
      _changes: changes as Json,
      ...(reason ? { _reason: reason } : {}),
    }),
  );

export const moveMiniStatus = (
  s: AppSupabaseClient,
  uid: string,
  id: string,
  to: Database["public"]["Enums"]["mini_buffet_order_status"],
  note: string | null,
) =>
  act(s, uid, () =>
    s.rpc("staff_update_mini_buffet_status", { _order_id: id, _status: to, ...withNote(note) }),
  );

export const reconcileMiniPaid = (
  s: AppSupabaseClient,
  uid: string,
  id: string,
  input: {
    paidTotalCents: number;
    method?: string | null | undefined;
    reference?: string | null | undefined;
    note: string | null;
  },
) =>
  act(s, uid, () =>
    s.rpc("staff_reconcile_mini_buffet_paid_total", {
      _order_id: id,
      _paid_total_cents: input.paidTotalCents,
      ...(input.method ? { _method: input.method } : {}),
      ...(input.reference ? { _reference: input.reference } : {}),
      ...withNote(input.note),
    }),
  );

export const cancelMiniAsStaff = (s: AppSupabaseClient, uid: string, id: string, reason: string) =>
  act(
    s,
    uid,
    () => s.rpc("staff_cancel_mini_buffet_order", { _order_id: id, _reason: reason }),
    (data) => {
      const o = data && typeof data === "object" && !Array.isArray(data) ? data : null;
      return typeof o?.["cancellation_outcome"] === "string"
        ? o["cancellation_outcome"]
        : undefined;
    },
  );
