import { z } from "zod";

import type { MiniBuffetStatus, MiniLine, MiniPaymentStatus } from "./mini-buffet";

// Shapes and wording shared by the admin Mini Buffet pages and their server functions. What
// staff may do is decided by the database's `staff_*_mini_buffet_*` functions; the helpers
// here only choose which controls to show for an order's current state.

export const MINI_VIEWS = [
  { id: "payment", label: "Awaiting payment" },
  { id: "paid", label: "Paid / confirmed" },
  { id: "preparing", label: "Preparing" },
  { id: "out", label: "Out for delivery" },
  { id: "completed", label: "Completed" },
  { id: "closed", label: "Cancelled / failed" },
  { id: "upcoming", label: "Upcoming" },
  { id: "all", label: "All" },
] as const;
export type MiniView = (typeof MINI_VIEWS)[number]["id"];
export const MINI_VIEW_IDS = MINI_VIEWS.map((v) => v.id) as [MiniView, ...MiniView[]];

/** Open orders: still going somewhere. */
export const ACTIVE_MINI_STATUSES: MiniBuffetStatus[] = [
  "AWAITING_PAYMENT",
  "PAID",
  "CONFIRMED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
];

export const miniViewSchema = z.object({
  view: z.enum(MINI_VIEW_IDS),
  q: z.string().trim().max(60).optional(),
});
export const miniOrderIdSchema = z.object({ id: z.string().uuid() });

const note = z
  .string()
  .trim()
  .max(1000)
  .nullish()
  .transform((v) => v || null);

export const MOVABLE_STATUSES = [
  "AWAITING_PAYMENT",
  "PAYMENT_FAILED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "COMPLETED",
] as const;
export const miniStatusSchema = z.object({
  id: z.string().uuid(),
  toStatus: z.enum(MOVABLE_STATUSES),
  note,
});
export const miniCancelSchema = z.object({
  id: z.string().uuid(),
  reason: z.string().trim().min(1, "A reason is required.").max(1000),
});
export const miniReconcileSchema = z.object({
  id: z.string().uuid(),
  paidTotalCents: z.number().int().min(0).max(100_000_000),
  method: z.string().trim().max(60).nullish(),
  reference: z.string().trim().max(100).nullish(),
  note,
});

/** The fields the database lets staff change. Packages and pax are never among them. */
export const EDITABLE_FIELDS = [
  "delivery_date",
  "delivery_window_id",
  "delivery_address",
  "postal_code",
  "unit_number",
  "delivery_notes",
  "delivery_contact_name",
  "delivery_contact_mobile",
  "customer_notes",
  "internal_notes",
] as const;
export const miniUpdateSchema = z.object({
  id: z.string().uuid(),
  changes: z
    .partialRecord(z.enum(EDITABLE_FIELDS), z.string().max(4000))
    .refine((c) => Object.keys(c).length > 0, "Nothing to change"),
  reason: note,
});

export type StaffActionResult = { ok: true; message?: string } | { ok: false; message: string };

export type StaffMiniOrder = {
  id: string;
  reference: string;
  status: MiniBuffetStatus;
  paymentStatus: MiniPaymentStatus;
  name: string;
  email: string;
  mobile: string;
  isLinkedCustomer: boolean;
  date: string;
  windowStart: string | null;
  windowEnd: string | null;
  requestedTime: string | null;
  address: string;
  unitNumber: string | null;
  postalCode: string;
  totalPax: number;
  packageSummary: string;
  totalCents: number;
  paidCents: number;
  createdAt: string;
};

export type MiniTimelineEntry = {
  id: string;
  at: string;
  actor: string;
  text: string;
  detail: string | null;
};

export type StaffMiniOrderDetail = StaffMiniOrder & {
  deliveryWindowId: string | null;
  packages: MiniLine[];
  complimentaryTehTarik: boolean;
  foodSubtotalCents: number;
  deliveryFeeCents: number;
  gstRateBp: number;
  gstCents: number;
  paidAt: string | null;
  paymentProvider: string | null;
  paymentReference: string | null;
  paymentNote: string | null;
  deliveryContactName: string | null;
  deliveryContactMobile: string | null;
  deliveryNotes: string | null;
  customerNotes: string | null;
  internalNotes: string | null;
  cancelledAt: string | null;
  cancelledBy: string | null;
  cancellationReason: string | null;
  cancellationOutcome: string | null;
  updatedAt: string;
  timeline: MiniTimelineEntry[] | null;
};

export type MiniCounts = {
  awaitingPayment: number;
  paymentFailed: number;
  upcomingConfirmed: number;
  preparing: number;
  outForDelivery: number;
};

/** Where one status may go next by staff action (the database repeats the check). */
export const NEXT_STATUS: Partial<
  Record<MiniBuffetStatus, { to: (typeof MOVABLE_STATUSES)[number]; label: string }[]>
> = {
  AWAITING_PAYMENT: [{ to: "PAYMENT_FAILED", label: "Mark payment failed" }],
  PAYMENT_FAILED: [{ to: "AWAITING_PAYMENT", label: "Back to awaiting payment" }],
  CONFIRMED: [{ to: "PREPARING", label: "Start preparing" }],
  PREPARING: [{ to: "OUT_FOR_DELIVERY", label: "Out for delivery" }],
  OUT_FOR_DELIVERY: [{ to: "COMPLETED", label: "Mark completed" }],
};

export type MiniAction = "edit" | "reconcile" | "status" | "cancel";

/** The controls to show. View-only staff get the same list so they can see what exists. */
export function miniActions(o: Pick<StaffMiniOrder, "status">, canManage: boolean): MiniAction[] {
  if (!canManage) return [];
  const out: MiniAction[] = [];
  const closed = o.status === "COMPLETED" || o.status === "CANCELLED";
  if (!closed) out.push("edit");
  if (o.status !== "CANCELLED") out.push("reconcile");
  if (NEXT_STATUS[o.status]) out.push("status");
  if (!closed && o.status !== "OUT_FOR_DELIVERY") out.push("cancel");
  return out;
}

/** Dollars typed by staff to cents, or null when it isn't an amount. */
export function dollarsToCents(text: string): number | null {
  const t = text.trim().replace(/^S?\$/, "");
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
}

export function outstandingCents(o: Pick<StaffMiniOrder, "totalCents" | "paidCents">) {
  return o.totalCents - o.paidCents;
}

/** Audit actions the mini buffet code writes, in words. */
const ACTION_TEXT: Record<string, string> = {
  created: "Order placed",
  fee_calculated: "Price recorded",
  cancelled_by_customer: "Cancelled by customer",
  cancelled_by_customer_note: "Customer's cancellation reason",
  cancelled_by_customer_recorded: "Cancellation recorded",
  cancelled_by_staff: "Cancelled by staff",
  cancelled_by_staff_note: "Cancellation reason",
  cancelled_by_staff_recorded: "Cancellation recorded",
  status_changed: "Status changed",
  status_changed_note: "Status note",
  payment_reconciled: "Paid total reconciled",
  payment_received: "Payment received",
  confirmed_by_payment: "Confirmed after full payment",
  staff_updated: "Details updated by staff",
  staff_update_reason: "Reason for the update",
};

export function miniTimelineText(
  action: string,
  data: unknown,
): { text: string; detail: string | null } {
  const key = action.replace(/^mini_buffet_orders\./, "");
  const text = ACTION_TEXT[key] ?? key.replace(/_/g, " ");
  const d =
    data && typeof data === "object" && !Array.isArray(data)
      ? (data as Record<string, unknown>)
      : {};
  const parts: string[] = [];
  if (typeof d["status"] === "string")
    parts.push(String(d["status"]).replace(/_/g, " ").toLowerCase());
  if (typeof d["note"] === "string") parts.push(d["note"]);
  if (typeof d["reason"] === "string") parts.push(d["reason"]);
  return { text, detail: parts.length ? parts.join(" · ") : null };
}
