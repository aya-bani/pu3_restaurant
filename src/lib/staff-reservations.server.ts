import type { Database } from "@/integrations/supabase/types";
import { DEPOSIT_PROOF_BUCKET } from "./reservation-proof";
import { sgDateString } from "./reservations";
import { holdsPermission } from "./staff-data.server";
import {
  ACTIVE_STATUSES,
  FOLLOW_UP_DAYS,
  FOLLOW_UP_OUTCOMES,
  type ReservationCounts,
  type ReservationView,
  type StaffActionResult,
  type StaffReservation,
  type StaffReservationDetail,
} from "./staff-reservations";
import type { AppSupabaseClient } from "./supabase-client-type";

// Admin Reservations: reads run as the signed-in staff member, so the table's row rules
// (reservations.read / reservations.manage) decide what comes back; actions are the
// database's `staff_*` functions, which check reservations.manage themselves. The checks
// below only stop a request early with a clear answer.

type Row = Database["public"]["Tables"]["reservations"]["Row"];
type Denied = { allowed: false };
const DENIED: Denied = { allowed: false };

const LIST_COLUMNS =
  "id, reservation_reference, guest_name, guest_email, guest_mobile, customer_id, reservation_date, start_time, end_time, pax, status, requires_deposit, deposit_amount_cents, deposit_status, requires_preorder, hold_expires_at, review_hold_released_at, created_at, updated_at";

export async function canReadReservations(supabase: AppSupabaseClient, userId: string) {
  const [read, manage] = await Promise.all([
    holdsPermission(supabase, userId, "reservations.read"),
    holdsPermission(supabase, userId, "reservations.manage"),
  ]);
  return { read: read || manage, manage };
}

/**
 * Stores lapsed deposit holds as EXPIRED before staff read, using the database's own expiry
 * step, so a booking whose hold ran out is never listed as still awaiting its deposit.
 * A failure here must not stop the read: the hold label still shows the hold as expired.
 */
async function refreshHolds(supabase: AppSupabaseClient) {
  try {
    const { error } = await supabase.rpc("staff_refresh_reservation_holds");
    if (error) console.error("reservation hold refresh failed", error.message);
  } catch {
    console.error("reservation hold refresh failed");
  }
}

type ListRow = Pick<
  Row,
  | "id"
  | "reservation_reference"
  | "guest_name"
  | "guest_email"
  | "guest_mobile"
  | "customer_id"
  | "reservation_date"
  | "start_time"
  | "end_time"
  | "pax"
  | "status"
  | "requires_deposit"
  | "deposit_amount_cents"
  | "deposit_status"
  | "requires_preorder"
  | "hold_expires_at"
  | "review_hold_released_at"
  | "created_at"
  | "updated_at"
>;

function toStaffReservation(r: ListRow): StaffReservation {
  return {
    id: r.id,
    reference: r.reservation_reference,
    name: r.guest_name,
    email: r.guest_email,
    mobile: r.guest_mobile,
    isLinkedCustomer: r.customer_id != null,
    date: r.reservation_date,
    startTime: r.start_time.slice(0, 5),
    endTime: r.end_time.slice(0, 5),
    pax: r.pax,
    status: r.status,
    requiresDeposit: r.requires_deposit,
    depositAmountCents: r.deposit_amount_cents,
    depositStatus: r.deposit_status,
    requiresPreorder: r.requires_preorder,
    holdExpiresAt: r.hold_expires_at,
    reviewHoldReleasedAt: r.review_hold_released_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export async function listReservations(
  supabase: AppSupabaseClient,
  userId: string,
  view: ReservationView,
  now: Date = new Date(),
): Promise<Denied | { allowed: true; canManage: boolean; reservations: StaffReservation[] }> {
  const access = await canReadReservations(supabase, userId);
  if (!access.read) return DENIED;
  await refreshHolds(supabase);
  const today = sgDateString(now);

  let q = supabase.from("reservations").select(LIST_COLUMNS);
  switch (view) {
    case "review":
      q = q.eq("status", "PENDING_REVIEW").order("created_at", { ascending: true });
      break;
    case "deposits":
      q = q.eq("status", "DEPOSIT_SUBMITTED").order("deposit_submitted_at", { ascending: true });
      break;
    case "large":
      q = q.eq("status", "LARGE_PARTY_INQUIRY").order("created_at", { ascending: true });
      break;
    case "today":
      q = q
        .eq("reservation_date", today)
        .in("status", ACTIVE_STATUSES)
        .order("start_time", { ascending: true });
      break;
    case "upcoming":
      q = q
        .gte("reservation_date", today)
        .in("status", ACTIVE_STATUSES)
        .order("reservation_date", { ascending: true })
        .order("start_time", { ascending: true });
      break;
    case "confirmed":
      q = q
        .eq("status", "CONFIRMED")
        .gte("reservation_date", today)
        .order("reservation_date", { ascending: true })
        .order("start_time", { ascending: true });
      break;
    case "closed":
      q = q
        .in("status", ["CANCELLED", "REJECTED", "EXPIRED"])
        .order("updated_at", { ascending: false });
      break;
  }
  const { data, error } = await q.limit(200);
  if (error) {
    console.error("reservation list failed", error.message);
    throw new Error("Couldn't load reservations.");
  }
  return { allowed: true, canManage: access.manage, reservations: data.map(toStaffReservation) };
}

/**
 * Counts for Operations Home and the Reservations tabs: the queues that need a person
 * (reviews, deposit proofs, large parties, cancellations with a deposit to follow up) and
 * today's bookings. Read as the staff member, so the table's row rules still apply.
 */
export async function countReservationTodos(
  supabase: AppSupabaseClient,
  userId: string,
  now: Date = new Date(),
): Promise<Denied | ({ allowed: true } & ReservationCounts)> {
  const access = await canReadReservations(supabase, userId);
  if (!access.read) return DENIED;
  await refreshHolds(supabase);
  const today = sgDateString(now);
  const since = new Date(now.getTime() - FOLLOW_UP_DAYS * 86_400_000).toISOString();
  const [queues, followUps, todays] = await Promise.all([
    supabase
      .from("reservations")
      .select("status")
      .in("status", ["PENDING_REVIEW", "DEPOSIT_SUBMITTED", "LARGE_PARTY_INQUIRY"]),
    supabase
      .from("reservations")
      .select("id")
      .eq("status", "CANCELLED")
      .in("cancellation_financial_outcome", FOLLOW_UP_OUTCOMES)
      .gte("cancelled_at", since),
    supabase
      .from("reservations")
      .select("pax")
      .eq("reservation_date", today)
      .in("status", ACTIVE_STATUSES),
  ]);
  if (queues.error || followUps.error || todays.error) {
    console.error("reservation counts failed");
    throw new Error("Couldn't load reservation counts.");
  }
  const count = (s: string) => queues.data.filter((r) => r.status === s).length;
  return {
    allowed: true,
    review: count("PENDING_REVIEW"),
    deposits: count("DEPOSIT_SUBMITTED"),
    large: count("LARGE_PARTY_INQUIRY"),
    depositFollowUps: followUps.data.length,
    todayBookings: todays.data.length,
    todayGuests: todays.data.reduce((sum, r) => sum + r.pax, 0),
  };
}

function proofKind(contentType: string | null): StaffReservationDetail["depositProofKind"] {
  if (!contentType) return null;
  if (contentType === "application/pdf") return "pdf";
  if (["image/jpeg", "image/png", "image/webp"].includes(contentType)) return "image";
  return "file";
}

export async function loadReservationDetail(
  supabase: AppSupabaseClient,
  userId: string,
  id: string,
): Promise<
  Denied | { allowed: true; canManage: boolean; reservation: StaffReservationDetail | null }
> {
  const access = await canReadReservations(supabase, userId);
  if (!access.read) return DENIED;
  await refreshHolds(supabase);
  const { data: r, error } = await supabase
    .from("reservations")
    .select(
      `${LIST_COLUMNS}, customer_notes, internal_notes, deposit_proof_path, deposit_proof_content_type, deposit_proof_reference, deposit_submitted_at, deposit_verified_at, deposit_verified_by, reviewed_at, reviewed_by, review_reason, cancelled_at, cancelled_by, cancelled_by_customer, cancellation_reason, cancellation_financial_outcome, created_by`,
    )
    .eq("id", id)
    .maybeSingle();
  if (error) {
    console.error("reservation detail failed", error.message);
    throw new Error("Couldn't load this reservation.");
  }
  if (!r) return { allowed: true, canManage: access.manage, reservation: null };

  // Staff names come from profiles, which only admins may read; others see "PU3 staff".
  const staffIds = [r.deposit_verified_by, r.reviewed_by, r.cancelled_by].filter(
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
  const who = (id: string | null) => (id ? (names[id] ?? "PU3 staff") : null);

  return {
    allowed: true,
    canManage: access.manage,
    reservation: {
      ...toStaffReservation(r),
      customerNotes: r.customer_notes,
      internalNotes: r.internal_notes,
      // The file's storage location never leaves the server.
      hasDepositProof: r.deposit_proof_path != null,
      depositProofKind: proofKind(r.deposit_proof_content_type),
      transactionReference: r.deposit_proof_reference,
      depositSubmittedAt: r.deposit_submitted_at,
      depositVerifiedAt: r.deposit_verified_at,
      depositVerifiedBy: who(r.deposit_verified_by),
      reviewedAt: r.reviewed_at,
      reviewedBy: who(r.reviewed_by),
      reviewReason: r.review_reason,
      cancelledAt: r.cancelled_at,
      cancelledBy: r.cancelled_at
        ? r.cancelled_by_customer
          ? "Customer"
          : (who(r.cancelled_by) ?? "PU3 staff")
        : null,
      cancellationReason: r.cancellation_reason,
      cancellationOutcome: r.cancellation_financial_outcome,
      createdBy: r.created_by ? (r.customer_id ? "Signed-in customer" : "PU3 staff") : "Guest",
    },
  };
}

/**
 * The latest proof file, read as the staff member (the bucket's read rule allows only
 * reservation staff and the booking's own customer). Returned as bytes, so no storage path
 * or link ever reaches the browser.
 */
export async function readDepositProof(
  supabase: AppSupabaseClient,
  userId: string,
  id: string,
): Promise<
  | { ok: true; contentType: string; fileName: string; base64: string }
  | { ok: false; message: string }
> {
  const access = await canReadReservations(supabase, userId);
  if (!access.read) return { ok: false, message: "You don't have access to reservations." };
  const { data: r, error } = await supabase
    .from("reservations")
    .select("reservation_reference, deposit_proof_path, deposit_proof_content_type")
    .eq("id", id)
    .maybeSingle();
  if (error || !r?.deposit_proof_path) {
    return { ok: false, message: "There's no payment proof on this reservation." };
  }
  const file = await supabase.storage.from(DEPOSIT_PROOF_BUCKET).download(r.deposit_proof_path);
  if (file.error || !file.data) {
    console.error("deposit proof download failed", file.error?.message);
    return { ok: false, message: "The payment proof couldn't be opened. Please try again." };
  }
  const bytes = Buffer.from(await file.data.arrayBuffer());
  const ext = r.deposit_proof_path.split(".").at(-1) ?? "bin";
  return {
    ok: true,
    contentType: r.deposit_proof_content_type ?? file.data.type ?? "application/octet-stream",
    fileName: `${r.reservation_reference}-payment-proof.${ext}`,
    base64: bytes.toString("base64"),
  };
}

// ===== Actions =====

async function act(
  supabase: AppSupabaseClient,
  userId: string,
  call: () => PromiseLike<{ error: { code?: string; message: string } | null }>,
): Promise<StaffActionResult> {
  if (!(await holdsPermission(supabase, userId, "reservations.manage"))) {
    return { ok: false, message: "You don't have permission to manage reservations." };
  }
  const { error } = await call();
  if (!error) return { ok: true };
  console.error("reservation staff action failed", error.code, error.message);
  if (error.code === "42501") {
    return { ok: false, message: "You don't have permission to manage reservations." };
  }
  // The database's own refusals are written for staff (e.g. capacity taken after a lapsed hold).
  if (error.code === "P0001") return { ok: false, message: error.message };
  return { ok: false, message: "That didn't work. Please refresh and try again." };
}

export const approveReview = (s: AppSupabaseClient, uid: string, id: string, note: string | null) =>
  act(s, uid, () =>
    s.rpc("staff_approve_reservation_review", {
      _reservation_id: id,
      ...(note ? { _note: note } : {}),
    }),
  );

export const rejectReview = (s: AppSupabaseClient, uid: string, id: string, reason: string) =>
  act(s, uid, () =>
    s.rpc("staff_reject_reservation_review", { _reservation_id: id, _reason: reason }),
  );

export const verifyDeposit = (s: AppSupabaseClient, uid: string, id: string) =>
  act(s, uid, () => s.rpc("staff_verify_reservation_deposit", { _reservation_id: id }));

export const rejectDeposit = (
  s: AppSupabaseClient,
  uid: string,
  id: string,
  reason: string,
  allowResubmission: boolean,
) =>
  act(s, uid, () =>
    s.rpc("staff_reject_reservation_deposit", {
      _reservation_id: id,
      _reason: reason,
      _allow_resubmission: allowResubmission,
    }),
  );
