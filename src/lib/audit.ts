import type { Json } from "@/integrations/supabase/types";

import { permissionLabel } from "./permissions";

// Turns `audit_log` rows into plain sentences and field-by-field changes for the Audit Log
// page. Pure functions: names for people and customers are looked up by the server and
// passed in, so a viewer only ever sees names their own access allows.

export const AUDIT_ENTITY_TYPES = [
  "customer_accounts",
  "customer_addresses",
  "customer_preferences",
  "staff_permissions",
  "reservations",
  "reservation_date_overrides",
  "food_orders",
  "menu_categories",
  "menu_items",
  "menu_modifier_groups",
  "menu_modifier_options",
] as const;
export type AuditEntityType = (typeof AUDIT_ENTITY_TYPES)[number];

const ENTITY_LABELS: Record<string, string> = {
  customer_accounts: "Customer login",
  customer_addresses: "Saved address",
  customer_preferences: "Marketing preferences",
  staff_permissions: "Staff permission",
  reservations: "Reservation",
  reservation_date_overrides: "Reservation date setting",
  food_orders: "Delivery / Takeaway order",
  menu_categories: "Menu category",
  menu_items: "Menu item",
  menu_modifier_groups: "Menu modifier group",
  menu_modifier_options: "Menu modifier option",
};

export function entityLabel(entityType: string): string {
  return ENTITY_LABELS[entityType] ?? entityType.replace(/_/g, " ");
}

const FIELD_LABELS: Record<string, string> = {
  label: "Name",
  recipient_name: "Recipient",
  recipient_phone: "Recipient phone",
  address: "Address",
  postal_code: "Postal code",
  unit_number: "Unit",
  delivery_instructions: "Delivery instructions",
  is_default: "Default address",
  email_marketing_opt_in: "Email promotions",
  whatsapp_marketing_opt_in: "WhatsApp/SMS promotions",
  marketing_consent_updated_at: "Consent recorded",
  permission: "Permission",
  reservation_date: "Date",
  start_time: "Start time",
  end_time: "End time",
  pax: "Guests",
  status: "Status",
  deposit_status: "Deposit",
  deposit_amount_cents: "Deposit amount (cents)",
  requires_deposit: "Deposit required",
  requires_preorder: "Preorder required",
  hold_expires_at: "Hold until",
  review_hold_released_at: "Review hold released",
  deposit_submitted_at: "Proof submitted",
  deposit_proof_reference: "Transaction reference",
  deposit_proof_content_type: "Proof file type",
  deposit_verified_at: "Deposit verified",
  reviewed_at: "Reviewed",
  review_reason: "Staff note",
  cancelled_at: "Cancelled",
  cancelled_by_customer: "Cancelled by customer",
  cancellation_reason: "Cancellation reason",
  cancellation_financial_outcome: "Deposit outcome",
  guest_name: "Name",
  guest_email: "Email",
  guest_mobile: "Mobile",
  customer_notes: "Customer notes",
  internal_notes: "Internal notes",
  online_booking_disabled: "Online booking closed",
  capacity_override: "Capacity",
  public_note: "Public note",
  internal_note: "Internal note",
  order_type: "Order type",
  fulfilment_date: "Date",
  fulfilment_time: "Time",
  payment_status: "Payment",
  subtotal_cents: "Items subtotal (cents)",
  delivery_fee_cents: "Delivery fee (cents)",
  extra_delivery_fee_cents: "Additional delivery charge (cents)",
  gst_rate_bp: "GST rate (basis points)",
  gst_cents: "GST (cents)",
  total_cents: "Total (cents)",
  payment_requested_at: "Payment requested",
  paid_at: "Paid",
  paid_amount_cents: "Paid amount (cents)",
  payment_provider: "Payment provider",
  amount_cents: "Amount (cents)",
  included_in_total: "Included in total",
  restricted_reason: "Restricted location",
  name: "Name",
  description: "Description",
  base_price_cents: "Price before GST (cents)",
  gst_applicable: "GST applies",
  is_active: "Active",
  is_available: "Available",
  display_order: "Display order",
  min_select: "Fewest choices",
  max_select: "Most choices",
  price_delta_cents: "Price adjustment before GST (cents)",
};

// Identifiers and bookkeeping that say nothing to a reader; who/what is shown separately.
const HIDDEN_FIELDS = new Set([
  "id",
  "created_at",
  "updated_at",
  "customer_id",
  "user_id",
  "granted_by",
  // Menu rows point at their parent by id; the row's own name says what it is.
  "category_id",
  "menu_item_id",
  "group_id",
  // Reservation bookkeeping: staff ids, idempotency keys and the private proof file location.
  "reservation_reference",
  "client_request_id",
  "created_by",
  "reviewed_by",
  "deposit_verified_by",
  "cancelled_by",
  "deposit_proof_path",
  "reservation_customer_view",
  // Food-order bookkeeping: the order reference is in the sentence; payment ids stay private.
  "order_reference",
  "payment_reference",
  "food_order_customer_view",
]);

export type JsonRecord = { [key: string]: Json | undefined };

export type AuditRow = {
  id: string;
  createdAt: string;
  actorUserId: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  before: JsonRecord | null;
  after: JsonRecord | null;
};

export type AuditNames = {
  people: Record<string, string>;
  customers: Record<string, string>;
};

export type FieldChange = { field: string; from: string | null; to: string | null };

export function asRecord(value: Json | null | undefined): JsonRecord | null {
  return value != null && typeof value === "object" && !Array.isArray(value) ? value : null;
}

export function formatAuditValue(field: string, value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (field === "permission" && typeof value === "string") return permissionLabel(value);
  if (field.endsWith("_at") && typeof value === "string") {
    const d = new Date(value);
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleString("en-SG", { dateStyle: "medium", timeStyle: "short" });
    }
  }
  if (typeof value === "string" || typeof value === "number") return String(value);
  return JSON.stringify(value);
}

function fieldLabel(field: string): string {
  return FIELD_LABELS[field] ?? field.replace(/_/g, " ");
}

/** What changed, in reading order. New rows list what was set; deleted rows what was removed. */
export function summariseChanges(row: Pick<AuditRow, "before" | "after">): FieldChange[] {
  const before = row.before ?? {};
  const after = row.after ?? {};
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(
    (k) => !HIDDEN_FIELDS.has(k),
  );
  const changes: FieldChange[] = [];
  for (const key of keys) {
    const was = before[key];
    const now = after[key];
    if (row.before && row.after) {
      if (JSON.stringify(was) === JSON.stringify(now)) continue;
      changes.push({
        field: fieldLabel(key),
        from: formatAuditValue(key, was),
        to: formatAuditValue(key, now),
      });
    } else if (row.after) {
      if (now === null || now === undefined || now === "") continue;
      changes.push({ field: fieldLabel(key), from: null, to: formatAuditValue(key, now) });
    } else {
      if (was === null || was === undefined || was === "") continue;
      changes.push({ field: fieldLabel(key), from: formatAuditValue(key, was), to: null });
    }
  }
  return changes;
}

function verbFor(action: string): "created" | "updated" | "deleted" | null {
  const verb = action.split(".").at(-1);
  return verb === "created" || verb === "updated" || verb === "deleted" ? verb : null;
}

function str(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

export function actorName(row: Pick<AuditRow, "actorUserId">, names: AuditNames): string {
  if (!row.actorUserId) return "System";
  return names.people[row.actorUserId] ?? "Staff or customer account";
}

/** One readable sentence per event, e.g. 'Granted "View the audit log" to Siti'. */
export function describeAuditEvent(row: AuditRow, names: AuditNames): string {
  const verb = verbFor(row.action);
  const data = row.after ?? row.before ?? {};
  const customerId = str(data["customer_id"]);
  const customer = customerId ? names.customers[customerId] : undefined;
  const forCustomer = customer ? ` for ${customer}` : "";

  switch (row.entityType) {
    case "staff_permissions": {
      const permission = permissionLabel(str(data["permission"]) ?? "a permission");
      const userId = str(data["user_id"]);
      const who = userId ? (names.people[userId] ?? "a staff account") : "a staff account";
      if (verb === "created") return `Granted "${permission}" to ${who}`;
      if (verb === "deleted") return `Revoked "${permission}" from ${who}`;
      return `Changed "${permission}" for ${who}`;
    }
    case "customer_accounts": {
      if (verb === "created") return `Linked a Google login to a customer record${forCustomer}`;
      if (verb === "deleted") return `Removed a customer login link${forCustomer}`;
      return `Changed a customer login link${forCustomer}`;
    }
    case "customer_addresses": {
      const label = str(data["label"]) ?? "address";
      if (verb === "created") return `Added saved address "${label}"${forCustomer}`;
      if (verb === "deleted") return `Deleted saved address "${label}"${forCustomer}`;
      return `Updated saved address "${label}"${forCustomer}`;
    }
    case "customer_preferences": {
      if (verb === "created") return `Set marketing preferences${forCustomer}`;
      if (verb === "deleted") return `Removed marketing preferences${forCustomer}`;
      return `Changed marketing preferences${forCustomer}`;
    }
    case "reservations":
      return describeReservationEvent(row.action, data);
    case "food_orders":
      return describeFoodOrderEvent(row.action, data);
    case "menu_categories":
    case "menu_items":
    case "menu_modifier_groups":
    case "menu_modifier_options": {
      const what = entityLabel(row.entityType).replace(/^Menu /, "");
      const label = str(data["name"]) ?? what;
      if (verb === "created") return `Added ${what} "${label}" to the menu`;
      if (verb === "deleted") return `Removed ${what} "${label}" from the menu`;
      return `Changed ${what} "${label}" on the menu`;
    }
    case "reservation_date_overrides": {
      const date = str(data["reservation_date"]) ?? "a date";
      if (verb === "created") return `Added a booking setting for ${date}`;
      if (verb === "deleted") return `Removed the booking setting for ${date}`;
      return `Changed the booking setting for ${date}`;
    }
    default:
      return `${entityLabel(row.entityType)} ${verb ?? row.action}`;
  }
}

const RESERVATION_ACTIONS: Record<string, string> = {
  created: "New reservation",
  staff_created: "Staff added reservation",
  staff_updated: "Staff changed reservation",
  review_approved: "Approved for deposit:",
  review_rejected: "Declined request",
  review_hold_expired: "Provisional hold lapsed (still awaiting review) for",
  deposit_submitted: "Deposit reference submitted for",
  deposit_proof_submitted: "Deposit proof submitted for",
  deposit_verified: "Deposit verified for",
  deposit_rejected: "Deposit proof rejected for",
  customer_cancelled: "Customer cancelled",
  cancelled: "Staff cancelled",
  expired: "Deposit hold expired for",
};

function describeReservationEvent(action: string, data: JsonRecord): string {
  const kind = action.split(".").slice(1).join(".");
  const ref = str(data["reservation_reference"]) ?? "a reservation";
  const pax = typeof data["pax"] === "number" ? data["pax"] : null;
  const date = str(data["reservation_date"]);
  const time = str(data["start_time"])?.slice(0, 5);
  const name = str(data["guest_name"]);
  const what = [name, pax ? `${pax} guests` : null, date && time ? `${date} ${time}` : date]
    .filter(Boolean)
    .join(", ");
  const lead = RESERVATION_ACTIONS[kind] ?? "Reservation updated:";
  return what ? `${lead} ${ref} (${what})` : `${lead} ${ref}`;
}

const FOOD_ORDER_ACTIONS: Record<string, string> = {
  created: "New food order",
  updated: "Food order updated:",
  fulfilment_requested: "Fulfilment requested for",
  fee_calculated: "Delivery fee calculated for",
  restricted_location_detected: "Restricted delivery location flagged for",
  delivery_charge_added: "Delivery charge added to",
  specific_time_approved: "Specific delivery time approved for",
  specific_time_rejected: "Specific delivery time rejected for",
  restricted_quote_approved: "Delivery quote approved for",
  restricted_quote_rejected: "Delivery quote rejected for",
  payment_succeeded: "Payment received for",
  payment_failed: "Payment failed for",
  confirmed: "Confirmed food order",
  status_preparing: "Preparing",
  status_ready: "Ready:",
  status_out_for_delivery: "Out for delivery:",
  status_completed: "Completed",
  cancelled_by_customer: "Customer cancelled",
  cancelled_by_staff: "Staff cancelled",
};

function describeFoodOrderEvent(action: string, data: JsonRecord): string {
  const kind = action.split(".").slice(1).join(".");
  const ref = str(data["order_reference"]) ?? "an order";
  const type = str(data["order_type"]);
  const date = str(data["fulfilment_date"]);
  const name = str(data["guest_name"]);
  const what = [name, type ? (type === "DELIVERY" ? "delivery" : "takeaway") : null, date]
    .filter(Boolean)
    .join(", ");
  const lead = FOOD_ORDER_ACTIONS[kind] ?? "Food order updated:";
  return what ? `${lead} ${ref} (${what})` : `${lead} ${ref}`;
}

/** User and customer ids mentioned in a row, so the server can look up display names. */
export function referencedIds(rows: readonly AuditRow[]) {
  const people = new Set<string>();
  const customers = new Set<string>();
  for (const row of rows) {
    if (row.actorUserId) people.add(row.actorUserId);
    for (const data of [row.before, row.after]) {
      const userId = str(data?.["user_id"]);
      const customerId = str(data?.["customer_id"]);
      if (userId) people.add(userId);
      if (customerId) customers.add(customerId);
    }
  }
  return { people: [...people], customers: [...customers] };
}
