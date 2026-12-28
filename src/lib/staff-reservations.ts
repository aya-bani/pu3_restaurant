import { z } from "zod";

import {
  formatDateLong,
  formatTime12,
  type CancellationOutcome,
  type ReservationStatus,
} from "./reservations";

// Shapes and wording shared by the Admin Reservations pages and their server functions.

export const RESERVATION_VIEWS = [
  { id: "review", label: "Needs review" },
  { id: "deposits", label: "Deposit proofs" },
  { id: "large", label: "Large parties" },
  { id: "today", label: "Today" },
  { id: "upcoming", label: "Upcoming" },
  { id: "confirmed", label: "Confirmed" },
  { id: "closed", label: "Cancelled & exceptions" },
] as const;
export type ReservationView = (typeof RESERVATION_VIEWS)[number]["id"];
export const RESERVATION_VIEW_IDS = RESERVATION_VIEWS.map((v) => v.id) as [
  ReservationView,
  ...ReservationView[],
];

/** Bookings that hold (or are trying to hold) seats. */
export const ACTIVE_STATUSES: ReservationStatus[] = [
  "CONFIRMED",
  "AWAITING_DEPOSIT",
  "DEPOSIT_SUBMITTED",
  "PENDING_REVIEW",
];

export type StaffReservation = {
  id: string;
  reference: string;
  name: string;
  email: string | null;
  mobile: string | null;
  isLinkedCustomer: boolean;
  date: string;
  startTime: string;
  endTime: string;
  pax: number;
  status: ReservationStatus;
  requiresDeposit: boolean;
  depositAmountCents: number;
  depositStatus: string;
  requiresPreorder: boolean;
  holdExpiresAt: string | null;
  reviewHoldReleasedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type StaffReservationDetail = StaffReservation & {
  customerNotes: string | null;
  internalNotes: string | null;
  hasDepositProof: boolean;
  depositProofKind: "image" | "pdf" | "file" | null;
  transactionReference: string | null;
  depositSubmittedAt: string | null;
  depositVerifiedAt: string | null;
  depositVerifiedBy: string | null;
  reviewedAt: string | null;
  reviewedBy: string | null;
  reviewReason: string | null;
  cancelledAt: string | null;
  cancelledBy: string | null;
  cancellationReason: string | null;
  cancellationOutcome: CancellationOutcome | null;
  createdBy: string;
};

export const reservationIdSchema = z.object({ id: z.string().uuid() });
export const reservationViewSchema = z.object({ view: z.enum(RESERVATION_VIEW_IDS) });
export const approveSchema = z.object({
  id: z.string().uuid(),
  note: z
    .string()
    .trim()
    .max(500)
    .transform((v) => v || null)
    .nullable(),
});
export const rejectSchema = z.object({
  id: z.string().uuid(),
  reason: z
    .string()
    .trim()
    .min(1, "Give a reason.")
    .max(500, "Keep the reason under 500 characters."),
});
export const rejectDepositSchema = rejectSchema.extend({ allowResubmission: z.boolean() });

export type StaffActionResult = { ok: true } | { ok: false; message: string };

export type ReservationCounts = {
  review: number;
  deposits: number;
  large: number;
  /** Customer cancellations in the last 7 days that left a deposit for staff to handle. */
  depositFollowUps: number;
  /** Active bookings today, and their guests. */
  todayBookings: number;
  todayGuests: number;
};

/** Cancellation outcomes that leave money for staff to deal with by hand. */
export const FOLLOW_UP_OUTCOMES: CancellationOutcome[] = [
  "STAFF_REVIEW_REQUIRED",
  "CREDIT_NOTE_ELIGIBLE",
];
export const FOLLOW_UP_DAYS = 7;

/** Staff wording for the money outcome a customer cancellation recorded. */
export const STAFF_OUTCOME_LABELS: Record<CancellationOutcome, string> = {
  NOT_APPLICABLE: "Not applicable — no deposit held",
  STAFF_REVIEW_REQUIRED: "Staff review required — proof was not yet verified",
  CREDIT_NOTE_ELIGIBLE: "Credit note eligible (cancelled 24+ hours ahead)",
  DEPOSIT_FORFEITED: "Deposit forfeited (cancelled under 24 hours ahead)",
};

export const DEPOSIT_STATUS_LABELS: Record<string, string> = {
  NOT_REQUIRED: "Not required",
  PENDING: "Waiting for proof",
  SUBMITTED: "Proof submitted",
  VERIFIED: "Verified",
  REJECTED: "Rejected",
};

/** Deposit wording for staff; a request under review pays only after approval. */
export function staffDepositLabel(
  r: Pick<StaffReservation, "status" | "requiresDeposit" | "depositStatus">,
) {
  if (!r.requiresDeposit) return "Not required";
  if (r.status === "PENDING_REVIEW") return "Due after approval";
  return DEPOSIT_STATUS_LABELS[r.depositStatus] ?? r.depositStatus;
}

/** Hold wording for staff: is this booking still holding seats, and until when? */
export function staffHoldState(
  r: Pick<StaffReservation, "status" | "holdExpiresAt">,
  now: number,
): { held: boolean; label: string } | null {
  if (r.status !== "PENDING_REVIEW" && r.status !== "AWAITING_DEPOSIT") return null;
  if (!r.holdExpiresAt) {
    return r.status === "PENDING_REVIEW"
      ? { held: true, label: "Holding seats until staff act" }
      : null;
  }
  const left = Date.parse(r.holdExpiresAt) - now;
  if (left > 0) {
    const mins = Math.ceil(left / 60_000);
    return { held: true, label: `Seats held · ${mins} min left` };
  }
  return r.status === "PENDING_REVIEW"
    ? { held: false, label: "Hold lapsed — capacity re-checked on approval" }
    : { held: false, label: "Deposit hold expired" };
}

/**
 * Where the customer finds their booking. Guests use the lookup page (it still asks for their
 * mobile and email); signed-in customers use My account. Only the booking reference goes in
 * the link: never contact details or anything that signs someone in.
 */
export function customerReservationUrl(
  r: Pick<StaffReservation, "reference" | "isLinkedCustomer">,
  origin: string,
): string {
  const base = origin.replace(/\/+$/, "");
  return r.isLinkedCustomer
    ? `${base}/account`
    : `${base}/reservation?ref=${encodeURIComponent(r.reference)}`;
}

/** The message staff send the customer before approving a reviewed request. */
export function approvalMessage(
  r: Pick<
    StaffReservation,
    "name" | "reference" | "date" | "startTime" | "pax" | "isLinkedCustomer"
  >,
  origin: string,
): string {
  return [
    `Hi ${r.name}, your PU3 Restaurant reservation request ${r.reference} for ${formatDateLong(r.date)} at ${formatTime12(r.startTime)} for ${r.pax} guests has been approved.`,
    "A $50 deposit is required to confirm your reservation. Once we start the deposit window, your table will be held for 15 minutes.",
    `Please return to your reservation page to submit your payment proof: ${customerReservationUrl(r, origin)}`,
  ].join("\n\n");
}
