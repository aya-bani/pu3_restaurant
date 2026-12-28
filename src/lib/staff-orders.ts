import { z } from "zod";

import {
  type FoodCancellationOutcome,
  type FoodOrderStatus,
  type FoodPaymentStatus,
  type OrderModifier,
  type OrderType,
  type ReviewStatus,
} from "./food-orders";

// Shapes, views and wording shared by the Admin Orders pages and their server functions.
// What staff may do is decided by the database's `staff_*` functions; `orderActions` only
// chooses which buttons to show for the order's current state.

export const ORDER_VIEWS = [
  { id: "review", label: "Needs review" },
  { id: "payment", label: "Awaiting payment" },
  { id: "paid", label: "Paid / confirmed" },
  { id: "preparing", label: "Preparing" },
  { id: "ready", label: "Ready" },
  { id: "out", label: "Out for delivery" },
  { id: "today", label: "Today" },
  { id: "upcoming", label: "Upcoming" },
  { id: "completed", label: "Completed" },
  { id: "closed", label: "Cancelled & exceptions" },
] as const;
export type OrderView = (typeof ORDER_VIEWS)[number]["id"];
export const ORDER_VIEW_IDS = ORDER_VIEWS.map((v) => v.id) as [OrderView, ...OrderView[]];

/** Orders that are still going somewhere (not finished, cancelled or failed). */
export const ACTIVE_FOOD_STATUSES: FoodOrderStatus[] = [
  "PENDING_REVIEW",
  "AWAITING_PAYMENT",
  "PAID",
  "CONFIRMED",
  "PREPARING",
  "READY",
  "OUT_FOR_DELIVERY",
];

export const DELIVERY_CHARGE_REASONS = [
  { id: "WRONG_ADDRESS", label: "Wrong address" },
  { id: "REDIRECT", label: "Redirected delivery" },
  { id: "UNDISCLOSED_ACCESS_RESTRICTION", label: "Undisclosed access restriction" },
  { id: "PASS_SECURITY_REQUIREMENT", label: "Pass / security requirement" },
  { id: "NO_LIFT_DIFFICULT_ACCESS", label: "No lift / difficult access" },
  { id: "OTHER", label: "Other" },
] as const;
export type ExtraChargeReason = (typeof DELIVERY_CHARGE_REASONS)[number]["id"];

export const CHARGE_REASON_LABELS: Record<string, string> = {
  RESTRICTED_LOCATION: "Restricted location (quote)",
  ...Object.fromEntries(DELIVERY_CHARGE_REASONS.map((r) => [r.id, r.label])),
};

export type StaffFoodOrder = {
  id: string;
  reference: string;
  type: OrderType;
  status: FoodOrderStatus;
  paymentStatus: FoodPaymentStatus;
  reviewReason: string | null;
  date: string;
  time: string;
  name: string;
  email: string;
  mobile: string;
  isLinkedCustomer: boolean;
  totalCents: number;
  createdAt: string;
  updatedAt: string;
  /** Delivery orders only. */
  windowStart: string | null;
  windowEnd: string | null;
  isSpecificTime: boolean;
  requestedTime: string | null;
  specificTimeStatus: ReviewStatus | null;
  restrictedStatus: ReviewStatus | null;
  postalCode: string | null;
};

export type StaffFoodOrderItem = {
  name: string;
  categoryName: string;
  quantity: number;
  unitPriceCents: number;
  modifiers: OrderModifier[];
  modifiersTotalCents: number;
  lineTotalCents: number;
  notes: string | null;
};

export type StaffDeliveryCharge = {
  id: string;
  reason: string;
  amountCents: number;
  includedInTotal: boolean;
  note: string | null;
  recordedBy: string | null;
  createdAt: string;
};

export type StaffStatusChange = {
  id: string;
  action: string;
  fromStatus: FoodOrderStatus | null;
  toStatus: FoodOrderStatus;
  note: string | null;
  actor: string | null;
  createdAt: string;
};

export type StaffFoodOrderDetail = StaffFoodOrder & {
  subtotalCents: number;
  deliveryFeeCents: number;
  extraDeliveryFeeCents: number;
  gstRateBp: number;
  gstCents: number;
  customerNotes: string | null;
  internalNotes: string | null;
  paidAt: string | null;
  paidAmountCents: number | null;
  paymentProvider: string | null;
  paymentRequestedAt: string | null;
  cancelledAt: string | null;
  cancelledBy: string | null;
  cancellationReason: string | null;
  cancellationOutcome: FoodCancellationOutcome | null;
  createdBy: string;
  delivery: {
    address: string;
    postalCode: string;
    unitNumber: string | null;
    instructions: string | null;
    usedSavedAddress: boolean;
    baseFeeCents: number;
    feeBasis: string | null;
    holidaySurchargeCents: number;
    dateFlag: string | null;
    specificTimeNote: string | null;
    specificTimeReviewedAt: string | null;
    specificTimeReviewedBy: string | null;
    restrictedReason: string | null;
    restrictedFeeCents: number | null;
    restrictedNote: string | null;
    restrictedConfirmedAt: string | null;
    restrictedConfirmedBy: string | null;
  } | null;
  items: StaffFoodOrderItem[];
  charges: StaffDeliveryCharge[];
  history: StaffStatusChange[];
};

export type OrderCounts = {
  specificReviews: number;
  restrictedQuotes: number;
  awaitingPayment: number;
  paymentFailed: number;
  paidToConfirm: number;
  todayOrders: number;
};

export type StaffActionResult = { ok: true } | { ok: false; message: string };

// ===== Requests =====

const id = z.string().uuid();
const note = z
  .string()
  .trim()
  .max(1000)
  .transform((v) => v || null)
  .nullable()
  .optional()
  .transform((v) => v ?? null);
const reason = z.string().trim().min(1, "Please give a reason.").max(1000);

export const orderViewSchema = z.object({ view: z.enum(ORDER_VIEW_IDS) });
export const orderIdSchema = z.object({ id });
export const orderNoteSchema = z.object({ id, note });
export const orderReasonSchema = z.object({ id, reason });
export const restrictedApproveSchema = z.object({
  id,
  extraFeeCents: z.number().int().min(0).max(10_000_000),
  note,
});
export const orderStatusSchema = z.object({
  id,
  toStatus: z.enum(["PREPARING", "READY", "OUT_FOR_DELIVERY", "COMPLETED"]),
});
export const deliveryChargeSchema = z.object({
  id,
  reason: z.enum(
    DELIVERY_CHARGE_REASONS.map((r) => r.id) as [ExtraChargeReason, ...ExtraChargeReason[]],
  ),
  amountCents: z.number().int().min(1).max(10_000_000),
  note,
});

/** "12.50" → 1250; null when it isn't a plain dollar amount. */
export function dollarsToCents(input: string): number | null {
  const v = input.trim().replace(/^\$/, "");
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(v)) return null;
  const [whole, frac = ""] = v.split(".");
  return Number(whole) * 100 + Number(frac.padEnd(2, "0"));
}

// ===== Which buttons to show =====

export type OrderAction =
  | "approve_specific"
  | "reject_specific"
  | "approve_restricted"
  | "reject_restricted"
  | "confirm"
  | "to_preparing"
  | "to_ready"
  | "to_out_for_delivery"
  | "to_completed"
  | "add_charge"
  | "cancel";

export const STATUS_STEP: Partial<
  Record<
    OrderAction,
    { to: "PREPARING" | "READY" | "OUT_FOR_DELIVERY" | "COMPLETED"; label: string }
  >
> = {
  to_preparing: { to: "PREPARING", label: "Start preparing" },
  to_ready: { to: "READY", label: "Mark ready" },
  to_out_for_delivery: { to: "OUT_FOR_DELIVERY", label: "Out for delivery" },
  to_completed: { to: "COMPLETED", label: "Mark completed" },
};

/** The actions that make sense for this order now, for staff who can manage orders. */
export function orderActions(
  o: Pick<StaffFoodOrder, "status" | "type" | "specificTimeStatus" | "restrictedStatus">,
  canManage: boolean,
): OrderAction[] {
  if (!canManage) return [];
  const out: OrderAction[] = [];
  if (o.status === "PENDING_REVIEW") {
    if (o.specificTimeStatus === "PENDING") out.push("approve_specific", "reject_specific");
    if (o.restrictedStatus === "PENDING") out.push("approve_restricted", "reject_restricted");
  }
  if (o.status === "PAID") out.push("confirm");
  if (o.status === "CONFIRMED") out.push("to_preparing");
  if (o.status === "PREPARING") out.push("to_ready");
  if (o.status === "READY")
    out.push(o.type === "DELIVERY" ? "to_out_for_delivery" : "to_completed");
  if (o.status === "OUT_FOR_DELIVERY") out.push("to_completed");
  if (
    o.type === "DELIVERY" &&
    o.status !== "CANCELLED" &&
    o.status !== "DRAFT" &&
    o.status !== "COMPLETED"
  ) {
    out.push("add_charge");
  }
  if (o.status !== "COMPLETED" && o.status !== "CANCELLED") out.push("cancel");
  return out;
}

export const FOOD_HISTORY_LABELS: Record<string, string> = {
  created: "Order placed",
  created_by_staff: "Order created by staff",
  specific_time_approved: "Specific time approved",
  specific_time_rejected: "Specific time rejected",
  restricted_quote_approved: "Delivery quote approved",
  restricted_quote_rejected: "Delivery quote rejected",
  payment_succeeded: "Payment received",
  payment_failed: "Payment failed",
  confirmed: "Confirmed",
  status_preparing: "Preparing",
  status_ready: "Ready",
  status_out_for_delivery: "Out for delivery",
  status_completed: "Completed",
  cancelled_by_customer: "Cancelled by customer",
  cancelled_by_staff: "Cancelled by staff",
  delivery_charge_added: "Delivery charge added",
};

export function historyLabel(action: string): string {
  return FOOD_HISTORY_LABELS[action] ?? action.replace(/_/g, " ");
}

export const REVIEW_STATUS_LABELS: Record<ReviewStatus, string> = {
  NOT_REQUIRED: "Not needed",
  PENDING: "Waiting for review",
  APPROVED: "Approved",
  REJECTED: "Rejected",
};
