import { z } from "zod";

import { mobileSchema } from "./account";
import { DEPOSIT_PROOF_CONTENT_TYPES, DEPOSIT_PROOF_MAX_BYTES } from "./reservation-proof";
import { formatSGD } from "./tingkat";

// Shared, browser-safe pieces of the reservation flow. Every booking rule (hours, notice,
// capacity, deposit, review, preorder) is decided by the database (`reservation_rules`);
// this file only names its answers and words them for people. Where a rule is restated
// here it is for display, never for deciding.

export const SG_TIME_ZONE = "Asia/Singapore";

// ===== Dates and times (Singapore) =====

const pad = (n: number) => String(n).padStart(2, "0");

/** Today's date in Singapore as YYYY-MM-DD. */
export function sgDateString(at: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: SG_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(at);
}

/** Adds months the way Postgres does (31 Jan + 1 month = 28/29 Feb). */
export function addMonthsClamped(date: string, months: number): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const total = m - 1 + months;
  const year = y + Math.floor(total / 12);
  const month = ((total % 12) + 12) % 12;
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return `${year}-${pad(month + 1)}-${pad(Math.min(d, last))}`;
}

/** Online bookings open up to three months ahead (display; the database checks). */
export function bookingWindow(at: Date = new Date()) {
  const first = sgDateString(at);
  return { first, last: addMonthsClamped(first, 3) };
}

/** The moment a booking starts, as a timestamp. */
export function sgInstant(date: string, time: string): number {
  return Date.parse(`${date}T${time.slice(0, 5)}:00+08:00`);
}

export function isoDate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** "YYYY-MM-DD" as a local Date at midnight (for the calendar). */
export function localDate(date: string): Date {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(y, m - 1, d);
}

export function formatDateLong(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-SG", {
    timeZone: "UTC",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

/**
 * PU3's customer-facing deposit payment details. These are public payment instructions
 * (shown to every customer who pays a deposit), not secrets. The amount itself always comes
 * from the booking the database returned.
 */
export const DEPOSIT_PAYMENT = {
  paynowUen: "201226420H",
  paynowName: "PU3 Restaurant Pte. Ltd.",
  ocbcAccount: "647-098508-001",
} as const;

const SHORT_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** The payment reference PU3 asks for: customer name + reservation date, e.g. "Sarah Tan 18 Dec". */
export function depositPaymentReference(name: string, date: string): string {
  const [, m, d] = date.split("-").map(Number) as [number, number, number];
  return `${name.trim().replace(/\s+/g, " ")} ${d} ${SHORT_MONTHS[m - 1] ?? ""}`.trim();
}

export function formatDateShort(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-SG", {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}

/** "18:15" or "18:15:00" → "6:15 PM". */
export function formatTime12(time: string): string {
  const [h, m] = time.split(":").map(Number) as [number, number];
  const suffix = h >= 12 ? "PM" : "AM";
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}:${pad(m)} ${suffix}`;
}

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString("en-SG", {
    timeZone: SG_TIME_ZONE,
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

/** Online booking times: every 15 minutes from 10:30 AM to the 7:30 PM last booking. */
export const FIRST_BOOKING_TIME = "10:30";
export const LAST_BOOKING_TIME = "19:30";
export const BOOKING_TIMES: string[] = (() => {
  const out: string[] = [];
  for (let mins = 10 * 60 + 30; mins <= 19 * 60 + 30; mins += 15) {
    out.push(`${pad(Math.floor(mins / 60))}:${pad(mins % 60)}`);
  }
  return out;
})();
export const RECOMMENDED_TIMES = ["10:30", "12:00", "14:00", "16:00", "18:00", "19:30"] as const;

// ===== Availability (answer of `check_reservation_availability`) =====

const optionalBool = z
  .boolean()
  .nullish()
  .transform((v) => v ?? false);

export const availabilitySchema = z.object({
  available: z.boolean(),
  reason: z
    .string()
    .nullish()
    .transform((v) => v ?? null),
  remaining_capacity: z
    .number()
    .nullish()
    .transform((v) => v ?? null),
  requires_manual_review: optionalBool,
  requires_deposit: optionalBool,
  deposit_amount_cents: z
    .number()
    .nullish()
    .transform((v) => v ?? 0),
  requires_preorder: optionalBool,
  large_party_inquiry: optionalBool,
  note: z
    .string()
    .nullish()
    .transform((v) => v ?? null),
});
export type Availability = z.output<typeof availabilitySchema>;

export type AvailabilityLevel = "available" | "limited" | "unavailable" | "inquiry";

/** How full the time looks, from the database's own remaining-seat answer. */
export function availabilityLevel(a: Availability, pax: number): AvailabilityLevel {
  if (!a.available) return "unavailable";
  if (a.large_party_inquiry) return "inquiry";
  if (a.remaining_capacity !== null && a.remaining_capacity - pax < 10) return "limited";
  return "available";
}

/** What kind of booking this will be, from the database's answer. */
export type BookingKind = "instant" | "deposit" | "review" | "inquiry";
export function bookingKind(a: Availability): BookingKind {
  if (a.large_party_inquiry) return "inquiry";
  if (a.requires_manual_review) return "review";
  if (a.requires_deposit) return "deposit";
  return "instant";
}

/** Plain wording for every refusal reason the booking functions return. */
export function reasonMessage(reason: string | null | undefined, pax?: number): string {
  switch (reason) {
    case "invalid_time_increment":
      return "Choose a time on the quarter hour, for example 6:15 PM.";
    case "outside_booking_hours":
      return "Online bookings are for 10:30 AM to 7:30 PM.";
    case "date_in_past":
      return "That date has passed. Please choose another date.";
    case "too_far_ahead":
      return "You can book up to 3 months ahead.";
    case "online_booking_closed":
      return "Online booking is closed on this date.";
    case "needs_one_day_notice":
      return "Groups of 10 or more need to book at least one day ahead.";
    case "needs_two_hours_notice":
      return "Same-day bookings need at least 2 hours' notice. Please choose a later time or another day.";
    case "no_capacity":
      return pax
        ? `We're fully booked at this time for ${pax} ${pax === 1 ? "guest" : "guests"}. Please try another time or date.`
        : "We're fully booked at this time. Please try another time or date.";
    case "duplicate_request":
      return "You already have a booking request waiting on this date. Please finish or cancel that one first.";
    case "invalid_request":
      return "Please check the date, time and number of guests.";
    default:
      return "We couldn't check this booking just now. Please try again.";
  }
}

/** Food preorder wording: the database decides `requires_preorder`; 6:00 PM is optional. */
export function preorderMessage(startTime: string, requiresPreorder: boolean): string | null {
  if (requiresPreorder) {
    return "Food preorder will be required for this booking. Online preordering isn't open yet — PU3 will ask you to choose your food before the booking is complete.";
  }
  if (startTime.slice(0, 5) === "18:00") {
    return "Food preorder is optional for 6:00 PM bookings.";
  }
  return null;
}

// ===== A customer's booking (`reservation_customer_view`) =====

export const RESERVATION_STATUSES = [
  "PENDING_REVIEW",
  "AWAITING_DEPOSIT",
  "DEPOSIT_SUBMITTED",
  "CONFIRMED",
  "REJECTED",
  "CANCELLED",
  "EXPIRED",
  "LARGE_PARTY_INQUIRY",
] as const;
export type ReservationStatus = (typeof RESERVATION_STATUSES)[number];

export const CANCELLATION_OUTCOMES = [
  "NOT_APPLICABLE",
  "STAFF_REVIEW_REQUIRED",
  "CREDIT_NOTE_ELIGIBLE",
  "DEPOSIT_FORFEITED",
] as const;
export type CancellationOutcome = (typeof CANCELLATION_OUTCOMES)[number];

export const customerReservationSchema = z.object({
  reservation_reference: z.string(),
  guest_name: z.string(),
  reservation_date: z.string(),
  start_time: z.string(),
  end_time: z.string(),
  pax: z.number(),
  status: z.enum(RESERVATION_STATUSES),
  requires_deposit: z.boolean(),
  deposit_amount_cents: z.number(),
  deposit_status: z.string(),
  hold_expires_at: z
    .string()
    .nullish()
    .transform((v) => v ?? null),
  requires_preorder: z.boolean(),
  preorder_status: z.string(),
  customer_notes: z
    .string()
    .nullish()
    .transform((v) => v ?? null),
  created_at: z.string(),
  has_deposit_proof: optionalBool,
  cancelled_at: z
    .string()
    .nullish()
    .transform((v) => v ?? null),
  cancellation_financial_outcome: z
    .enum(CANCELLATION_OUTCOMES)
    .nullish()
    .transform((v) => v ?? null),
});

export type CustomerReservation = {
  reference: string;
  name: string;
  date: string;
  startTime: string;
  endTime: string;
  pax: number;
  status: ReservationStatus;
  requiresDeposit: boolean;
  depositAmountCents: number;
  depositStatus: string;
  holdExpiresAt: string | null;
  requiresPreorder: boolean;
  customerNotes: string | null;
  createdAt: string;
  hasDepositProof: boolean;
  cancelledAt: string | null;
  cancellationOutcome: CancellationOutcome | null;
};

export function toCustomerReservation(raw: unknown): CustomerReservation {
  const r = customerReservationSchema.parse(raw);
  return {
    reference: r.reservation_reference,
    name: r.guest_name,
    date: r.reservation_date,
    startTime: r.start_time.slice(0, 5),
    endTime: r.end_time.slice(0, 5),
    pax: r.pax,
    status: r.status,
    requiresDeposit: r.requires_deposit,
    depositAmountCents: r.deposit_amount_cents,
    depositStatus: r.deposit_status,
    holdExpiresAt: r.hold_expires_at,
    requiresPreorder: r.requires_preorder,
    customerNotes: r.customer_notes,
    createdAt: r.created_at,
    hasDepositProof: r.has_deposit_proof,
    cancelledAt: r.cancelled_at,
    cancellationOutcome: r.cancellation_financial_outcome,
  };
}

export function holdRemainingMs(holdExpiresAt: string | null, now: number): number {
  if (!holdExpiresAt) return 0;
  return Math.max(0, Date.parse(holdExpiresAt) - now);
}

export function formatCountdown(ms: number): string {
  const total = Math.ceil(ms / 1000);
  return `${Math.floor(total / 60)}:${pad(total % 60)}`;
}

/** A deposit hold that has run out reads as expired even before the database stamps it. */
export function effectiveStatus(
  r: Pick<CustomerReservation, "status" | "holdExpiresAt">,
  now: number,
): ReservationStatus {
  if (r.status === "AWAITING_DEPOSIT" && holdRemainingMs(r.holdExpiresAt, now) === 0) {
    return "EXPIRED";
  }
  return r.status;
}

/** A review request holds seats for 60 minutes; after that it waits for staff without a hold. */
export function reviewHoldActive(r: Pick<CustomerReservation, "holdExpiresAt">, now: number) {
  return holdRemainingMs(r.holdExpiresAt, now) > 0;
}

export type StatusTone = "good" | "action" | "waiting" | "closed" | "info";

export const STATUS_LABELS: Record<ReservationStatus, string> = {
  CONFIRMED: "Confirmed",
  AWAITING_DEPOSIT: "Awaiting deposit",
  DEPOSIT_SUBMITTED: "Deposit submitted",
  PENDING_REVIEW: "Pending review",
  CANCELLED: "Cancelled",
  EXPIRED: "Expired",
  REJECTED: "Not accepted",
  LARGE_PARTY_INQUIRY: "Large-party inquiry",
};

export const STATUS_TONES: Record<ReservationStatus, StatusTone> = {
  CONFIRMED: "good",
  AWAITING_DEPOSIT: "action",
  DEPOSIT_SUBMITTED: "waiting",
  PENDING_REVIEW: "waiting",
  CANCELLED: "closed",
  EXPIRED: "closed",
  REJECTED: "closed",
  LARGE_PARTY_INQUIRY: "info",
};

/** Statuses a customer may still cancel online (the database also checks the start time). */
const CANCELLABLE: ReservationStatus[] = [
  "PENDING_REVIEW",
  "AWAITING_DEPOSIT",
  "DEPOSIT_SUBMITTED",
  "CONFIRMED",
  "LARGE_PARTY_INQUIRY",
];

export function canCustomerCancel(r: CustomerReservation, now: number): boolean {
  return CANCELLABLE.includes(effectiveStatus(r, now)) && sgInstant(r.date, r.startTime) > now;
}

/** "$50 deposit" from the booking's own deposit amount; just "deposit" when it isn't set yet. */
export function depositPhrase(cents: number | null | undefined): string {
  return cents && cents > 0 ? `${formatSGD(cents)} deposit` : "deposit";
}

/**
 * What cancelling is expected to mean for the deposit, shown before the customer confirms.
 * The official outcome is the one `customer_cancel_reservation` records.
 */
export function cancellationPreview(r: CustomerReservation, now: number): string {
  if (r.status === "DEPOSIT_SUBMITTED") {
    return "Your payment proof hasn't been checked yet. PU3 staff will review it and let you know what happens to your deposit.";
  }
  if (r.status === "CONFIRMED" && r.depositStatus === "VERIFIED") {
    const hoursAhead = (sgInstant(r.date, r.startTime) - now) / 3_600_000;
    return hoursAhead >= 24
      ? `As you're cancelling at least 24 hours ahead, your ${depositPhrase(r.depositAmountCents)} should be eligible for a PU3 credit note, subject to processing.`
      : `As this is less than 24 hours before your booking, your ${depositPhrase(r.depositAmountCents)} is forfeited under our current policy, unless PU3 management makes an exception.`;
  }
  return "Your table will be released straight away. No deposit is involved.";
}

export const OUTCOME_LABELS: Record<CancellationOutcome, string> = {
  NOT_APPLICABLE: "No deposit involved",
  STAFF_REVIEW_REQUIRED: "Deposit needs staff review",
  CREDIT_NOTE_ELIGIBLE: "Eligible for a credit note",
  DEPOSIT_FORFEITED: "Deposit forfeited",
};

export function outcomeMessage(
  outcome: CancellationOutcome | null,
  depositAmountCents?: number,
): string | null {
  const deposit = depositPhrase(depositAmountCents);
  switch (outcome) {
    case "STAFF_REVIEW_REQUIRED":
      return "PU3 will review your payment proof and let you know what happens to your deposit.";
    case "CREDIT_NOTE_ELIGIBLE":
      return `Your ${deposit} is eligible for a PU3 credit note, subject to processing. No refund is made automatically.`;
    case "DEPOSIT_FORFEITED":
      return `As the booking was cancelled less than 24 hours ahead, the ${deposit} is forfeited under our current policy, unless PU3 management makes an exception.`;
    case "NOT_APPLICABLE":
      return "No deposit was involved.";
    default:
      return null;
  }
}

// ===== Inputs =====

const dateString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date.");
const timeString = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Choose a time.");
export const referenceSchema = z
  .string()
  .trim()
  .min(1, "Enter your booking reference.")
  .max(20, "Enter your booking reference.")
  .transform((v) => v.toUpperCase());
const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, "Enter your email address.")
  .max(255, "Enter a valid email address.")
  .email("Enter a valid email address.");

export const guestDetailsSchema = z.object({
  name: z.string().trim().min(1, "Enter your name.").max(100, "Name is too long."),
  mobile: mobileSchema,
  email: emailSchema,
});
export type GuestDetails = z.output<typeof guestDetailsSchema>;

export const availabilityQuerySchema = z.object({
  date: dateString,
  time: timeString,
  pax: z.number().int().min(1).max(500),
});

export const bookingSchema = availabilityQuerySchema.extend({
  notes: z
    .string()
    .trim()
    .max(1000, "Notes can be up to 1,000 characters.")
    .transform((v) => v || null)
    .nullable(),
  requestId: z.string().uuid(),
});
export const guestBookingSchema = bookingSchema.extend({ guest: guestDetailsSchema });

export const calendarMonthSchema = z.object({ month: z.string().regex(/^\d{4}-\d{2}$/) });

/** A guest proves a booking is theirs with the reference, mobile AND email used to book. */
export const guestLookupSchema = z.object({
  reference: referenceSchema,
  mobile: mobileSchema,
  email: emailSchema,
});
export type GuestLookup = z.output<typeof guestLookupSchema>;

const reasonSchema = z
  .string()
  .trim()
  .max(500)
  .transform((v) => v || null)
  .nullable();
export const guestCancelSchema = guestLookupSchema.extend({ reason: reasonSchema });
export const myCancelSchema = z.object({ reference: referenceSchema, reason: reasonSchema });
export const myReferenceSchema = z.object({ reference: referenceSchema });

/** The proof path shape `request_reservation_deposit_upload` hands out. */
export const PROOF_PATH_PATTERN =
  /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\/proof-[1-9]\.(jpg|png|webp|heic|heif|pdf)$/;

const proofSubmission = z.object({
  reference: referenceSchema,
  path: z.string().regex(PROOF_PATH_PATTERN),
  transactionReference: z
    .string()
    .trim()
    .max(200)
    .transform((v) => v || null)
    .nullable(),
});
export const guestProofSubmissionSchema = proofSubmission.extend({ contact: mobileSchema });
export const myProofSubmissionSchema = proofSubmission;

// ===== Deposit proof file checks (display; storage and the database check again) =====

/** Some browsers leave HEIC files untyped; the extension tells us what it is. */
export function proofContentType(file: { name: string; type: string }): string | null {
  const type = file.type.toLowerCase();
  if ((DEPOSIT_PROOF_CONTENT_TYPES as readonly string[]).includes(type)) return type;
  const ext = file.name.toLowerCase().split(".").at(-1);
  const byExt: Record<string, string> = {
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
    heic: "image/heic",
    heif: "image/heif",
    pdf: "application/pdf",
  };
  return type === "" || type === "application/octet-stream" ? (byExt[ext ?? ""] ?? null) : null;
}

export function proofFileProblem(file: { name: string; type: string; size: number } | null) {
  if (!file) return "Please choose your payment screenshot or PDF.";
  if (!proofContentType(file)) return "Please upload a JPEG, PNG, WebP, HEIC or PDF file.";
  if (file.size > DEPOSIT_PROOF_MAX_BYTES)
    return "That file is over 5 MB. Please upload a smaller one.";
  if (file.size === 0) return "That file is empty. Please choose another.";
  return null;
}

export const PROOF_ACCEPT =
  ".jpg,.jpeg,.png,.webp,.heic,.heif,.pdf,image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf";
