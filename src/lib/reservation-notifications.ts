import { z } from "zod";

import { formatDateLong, formatTime12 } from "./reservations";
import { DEPOSIT_STATUS_LABELS, STAFF_OUTCOME_LABELS } from "./staff-reservations";

// Staff emails about reservations. The database decides which events are due (the
// `reservations_notify_staff` trigger writes `reservation_notifications`); this file only
// turns one recorded event into the words of an email. It never sees the proof file.

export const NOTIFICATION_EVENTS = [
  "DEPOSIT_PROOF_SUBMITTED",
  "DEPOSIT_PROOF_RESUBMITTED",
  "PENDING_REVIEW",
  "LARGE_PARTY_INQUIRY",
  "DEPOSIT_CANCELLATION",
] as const;

export type NotificationEvent = (typeof NOTIFICATION_EVENTS)[number];

export const notificationSchema = z.object({
  id: z.string().uuid(),
  reservation_id: z.string().uuid(),
  reservation_reference: z.string().min(1),
  event_type: z.enum(NOTIFICATION_EVENTS),
  details: z.object({
    guest_name: z.string().catch(""),
    reservation_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    start_time: z.string().regex(/^\d{2}:\d{2}/),
    pax: z.number().int(),
    status: z.string(),
    deposit_status: z.string(),
    cancelled_at: z.string().nullable().catch(null),
    cancellation_outcome: z.string().nullable().catch(null),
  }),
});

export type ReservationNotification = z.infer<typeof notificationSchema>;

export type StaffEmail = {
  subject: string;
  heading: string;
  intro: string;
  rows: { label: string; value: string }[];
  /** Where staff open the booking. The page asks them to sign in first. */
  adminUrl: string;
};

export type StaffEmailResult = { sent: true } | { sent: false; reason: string };

/** Delivers one staff email. `key` is the same for every retry of one notification. */
export type StaffEmailSender = (
  to: string,
  email: StaffEmail,
  key: string,
) => Promise<StaffEmailResult>;

const STATUS_WORDS: Record<string, string> = {
  PENDING_REVIEW: "Waiting for staff review",
  AWAITING_DEPOSIT: "Awaiting deposit",
  DEPOSIT_SUBMITTED: "Deposit proof submitted",
  CONFIRMED: "Confirmed",
  REJECTED: "Rejected",
  CANCELLED: "Cancelled",
  EXPIRED: "Expired",
  LARGE_PARTY_INQUIRY: "Large-party inquiry",
};

const OUTCOME_ACTION: Record<string, string> = {
  STAFF_REVIEW_REQUIRED: "Yes — the deposit was not yet verified, so staff must review it.",
  CREDIT_NOTE_ELIGIBLE: "Yes — a credit note needs to be handled.",
  DEPOSIT_FORFEITED: "No credit note — the deposit is forfeited under the 24-hour rule.",
  NOT_APPLICABLE: "No follow-up is recorded for this booking.",
};

function sgDateTime(iso: string): string {
  return new Date(iso).toLocaleString("en-SG", {
    timeZone: "Asia/Singapore",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function adminReservationUrl(baseUrl: string, reservationId: string): string {
  return `${baseUrl.replace(/\/+$/, "")}/admin/reservations/${reservationId}`;
}

export function buildStaffEmail(n: ReservationNotification, baseUrl: string): StaffEmail {
  const d = n.details;
  const ref = n.reservation_reference;
  const base = [
    { label: "Reference", value: ref },
    { label: "Customer", value: d.guest_name || "Not given" },
    { label: "Date", value: formatDateLong(d.reservation_date) },
    { label: "Time", value: formatTime12(d.start_time) },
    { label: "Pax", value: String(d.pax) },
  ];
  const adminUrl = adminReservationUrl(baseUrl, n.reservation_id);
  const status = { label: "Reservation status", value: STATUS_WORDS[d.status] ?? d.status };

  switch (n.event_type) {
    case "DEPOSIT_PROOF_SUBMITTED":
    case "DEPOSIT_PROOF_RESUBMITTED": {
      const again = n.event_type === "DEPOSIT_PROOF_RESUBMITTED";
      return {
        subject: `Deposit proof ${again ? "re-submitted" : "submitted"} — ${ref}`,
        heading: again ? "Deposit proof re-submitted" : "Deposit proof submitted",
        intro: again
          ? "The customer has sent a replacement deposit proof. Sign in to PU3 Admin to check it."
          : "The customer has sent deposit proof. Sign in to PU3 Admin to check it.",
        rows: [
          ...base,
          status,
          {
            label: "Deposit status",
            value: DEPOSIT_STATUS_LABELS[d.deposit_status] ?? d.deposit_status,
          },
          {
            label: "Submission",
            value: again ? "Re-submission (replacement proof)" : "First submission",
          },
        ],
        adminUrl,
      };
    }
    case "PENDING_REVIEW":
      return {
        subject: `Reservation needs review — ${ref}`,
        heading: "Reservation needs review",
        intro: "A new booking is waiting for staff approval. Seats are held for 60 minutes.",
        rows: [
          ...base,
          status,
          { label: "Why review", value: "Party of 26–50 guests needs staff approval" },
        ],
        adminUrl,
      };
    case "LARGE_PARTY_INQUIRY":
      return {
        subject: `Large-party inquiry (${d.pax} pax) — ${ref}`,
        heading: "Large-party inquiry",
        intro:
          "A party of 51 or more has asked about a booking. Nothing is confirmed and no seats are held.",
        rows: [
          ...base,
          status,
          { label: "Why review", value: "51 or more guests — handled manually" },
        ],
        adminUrl,
      };
    case "DEPOSIT_CANCELLATION": {
      const outcome = d.cancellation_outcome ?? "NOT_APPLICABLE";
      return {
        subject: `Reservation cancelled after deposit — ${ref}`,
        heading: "Customer cancelled a booking with a deposit",
        intro: "The customer cancelled this booking. Its seats have been released.",
        rows: [
          ...base,
          {
            label: "Cancelled at",
            value: d.cancelled_at ? sgDateTime(d.cancelled_at) : "Not recorded",
          },
          {
            label: "Cancellation outcome",
            value: (STAFF_OUTCOME_LABELS as Record<string, string>)[outcome] ?? outcome,
          },
          { label: "Staff follow-up", value: OUTCOME_ACTION[outcome] ?? "Please review." },
        ],
        adminUrl,
      };
    }
  }
}
