import type { Json } from "@/integrations/supabase/types";
import {
  availabilitySchema,
  bookingWindow,
  reasonMessage,
  toCustomerReservation,
  type Availability,
  type CustomerReservation,
  type GuestDetails,
  type GuestLookup,
} from "./reservations";
import type { AppSupabaseClient } from "./supabase-client-type";

// Customer-side reservation calls. Each one is a database function that decides and records
// everything (`create_reservation`, `lookup_reservation`, `customer_cancel_reservation`,
// `submit_reservation_deposit_proof`, `get_my_reservations`). Guests use a signed-out client;
// signed-in customers use their own session, so the database matches them by account.

const GENERIC = "Something went wrong. Please try again.";

type Fail = { ok: false; reason: string | null; message: string };

function record(value: Json | null): Record<string, Json | undefined> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value : null;
}

/** Messages raised by `create_reservation` for bad details, in customer wording. */
function createErrorMessage(dbMessage: string | undefined): string {
  const m = (dbMessage ?? "").toLowerCase();
  if (m.includes("invalid name")) return "Please enter your name.";
  if (m.includes("invalid email")) return "Please enter a valid email address.";
  if (m.includes("invalid phone")) return "Enter a valid 8-digit Singapore mobile number.";
  if (m.includes("invalid notes")) return "Notes can be up to 1,000 characters.";
  if (m.includes("invalid reservation request")) return reasonMessage("invalid_request");
  return "We couldn't make this booking just now. Please try again.";
}

export async function checkAvailability(
  supabase: AppSupabaseClient,
  q: { date: string; time: string; pax: number },
): Promise<Availability> {
  const { data, error } = await supabase.rpc("check_reservation_availability", {
    _reservation_date: q.date,
    _start_time: q.time,
    _pax: q.pax,
  });
  if (error) {
    console.error("check_reservation_availability failed", error.message);
    throw new Error("We couldn't check availability. Please try again.");
  }
  return availabilitySchema.parse(data);
}

/**
 * Dates in a month that are closed to online booking, with the note PU3 chose to show.
 * The overrides table is staff-only, so each date is asked through the public check; the
 * database answers "closed" before any notice or capacity rule.
 */
export async function closedDatesInMonth(
  supabase: AppSupabaseClient,
  month: string,
  now: Date = new Date(),
): Promise<{ date: string; note: string | null }[]> {
  const { first, last } = bookingWindow(now);
  const [y, m] = month.split("-").map(Number) as [number, number];
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const dates: string[] = [];
  for (let d = 1; d <= days; d++) {
    const date = `${month}-${String(d).padStart(2, "0")}`;
    if (date >= first && date <= last) dates.push(date);
  }
  const closed: { date: string; note: string | null }[] = [];
  // A few at a time, so one visitor never fires a whole month at once.
  for (let i = 0; i < dates.length; i += 8) {
    const batch = dates.slice(i, i + 8);
    const answers = await Promise.all(
      batch.map((date) => checkAvailability(supabase, { date, time: "19:30", pax: 1 })),
    );
    answers.forEach((a, j) => {
      if (a.reason === "online_booking_closed") closed.push({ date: batch[j]!, note: a.note });
    });
  }
  return closed;
}

export type CreateResult =
  { ok: true; duplicate: boolean; reservation: CustomerReservation } | Fail;

export async function createReservation(
  supabase: AppSupabaseClient,
  input: {
    date: string;
    time: string;
    pax: number;
    notes: string | null;
    requestId: string;
    guest: GuestDetails | null;
  },
): Promise<CreateResult> {
  const { data, error } = await supabase.rpc("create_reservation", {
    _reservation_date: input.date,
    _start_time: input.time,
    _pax: input.pax,
    _request_id: input.requestId,
    ...(input.notes ? { _customer_notes: input.notes } : {}),
    // A signed-in customer sends no details: the database uses their linked customer record.
    ...(input.guest
      ? {
          _guest_name: input.guest.name,
          _guest_email: input.guest.email,
          _guest_mobile: input.guest.mobile,
        }
      : {}),
  });
  if (error) {
    console.error("create_reservation failed", error.code, error.message);
    return { ok: false, reason: null, message: createErrorMessage(error.message) };
  }
  const answer = record(data);
  if (!answer || answer["created"] !== true) {
    const reason = typeof answer?.["reason"] === "string" ? answer["reason"] : null;
    const note = typeof answer?.["note"] === "string" ? answer["note"] : null;
    const message = reasonMessage(reason, input.pax);
    return { ok: false, reason, message: note ? `${message} ${note}` : message };
  }
  return {
    ok: true,
    duplicate: answer["duplicate"] === true,
    reservation: toCustomerReservation(answer),
  };
}

/** Is this signed-in user linked to a customer record? (Bookings attach to that record.) */
export async function isLinkedCustomer(supabase: AppSupabaseClient): Promise<boolean> {
  const { data, error } = await supabase.rpc("get_my_customer");
  if (error) {
    console.error("get_my_customer failed", error.message);
    throw new Error(GENERIC);
  }
  return data != null;
}

/**
 * A guest's booking, only when the reference, mobile AND email all belong to it. The
 * database matches a reference with either contact, so both are asked; any mismatch gives
 * the same empty answer.
 */
export async function lookupGuestReservation(
  supabase: AppSupabaseClient,
  q: GuestLookup,
): Promise<CustomerReservation | null> {
  const [byMobile, byEmail] = await Promise.all([
    supabase.rpc("lookup_reservation", { _reference: q.reference, _contact: q.mobile }),
    supabase.rpc("lookup_reservation", { _reference: q.reference, _contact: q.email }),
  ]);
  if (byMobile.error || byEmail.error) {
    console.error("lookup_reservation failed");
    throw new Error(GENERIC);
  }
  if (!record(byMobile.data) || !record(byEmail.data)) return null;
  const a = toCustomerReservation(byMobile.data);
  const b = toCustomerReservation(byEmail.data);
  return a.reference === b.reference ? a : null;
}

export async function loadMyReservations(
  supabase: AppSupabaseClient,
): Promise<CustomerReservation[]> {
  const { data, error } = await supabase.rpc("get_my_reservations");
  if (error) {
    console.error("get_my_reservations failed", error.message);
    throw new Error("We couldn't load your reservations.");
  }
  return Array.isArray(data) ? data.map(toCustomerReservation) : [];
}

export type CancelResult = { ok: true; reservation: CustomerReservation } | Fail;

export async function cancelReservation(
  supabase: AppSupabaseClient,
  input: { reference: string; reason: string | null; mobile?: string; email?: string },
): Promise<CancelResult> {
  const { data, error } = await supabase.rpc("customer_cancel_reservation", {
    _reference: input.reference,
    ...(input.mobile ? { _guest_mobile: input.mobile } : {}),
    ...(input.email ? { _guest_email: input.email } : {}),
    ...(input.reason ? { _reason: input.reason } : {}),
  });
  if (error) {
    console.error("customer_cancel_reservation failed", error.message);
    return { ok: false, reason: null, message: GENERIC };
  }
  const answer = record(data);
  if (!answer || answer["cancelled"] !== true) {
    return {
      ok: false,
      reason: null,
      message:
        "This booking can't be cancelled online. It may have started, already be closed, or have been made while signed in — please sign in, or contact PU3.",
    };
  }
  return { ok: true, reservation: toCustomerReservation(answer) };
}

export type ProofResult = { ok: true; reservation: CustomerReservation } | Fail;

export async function submitDepositProof(
  supabase: AppSupabaseClient,
  input: {
    reference: string;
    path: string;
    transactionReference: string | null;
    contact?: string;
  },
): Promise<ProofResult> {
  const { data, error } = await supabase.rpc("submit_reservation_deposit_proof", {
    _reference: input.reference,
    _proof_path: input.path,
    ...(input.contact ? { _contact: input.contact } : {}),
    ...(input.transactionReference ? { _proof_reference: input.transactionReference } : {}),
  });
  if (error) {
    console.error("submit_reservation_deposit_proof failed", error.message);
    return { ok: false, reason: null, message: GENERIC };
  }
  const answer = record(data);
  if (!answer || answer["submitted"] !== true) {
    return {
      ok: false,
      reason: "not_available",
      message:
        "We couldn't record your payment proof. Your hold may have expired — please check your booking.",
    };
  }
  return { ok: true, reservation: toCustomerReservation(answer) };
}

// ===== Earlier guest bookings shown in My Account =====
// `get_my_reservations` also lists a guest booking (made before signing in) whose email
// matches the account's confirmed email AND whose mobile matches the customer profile. Such a
// booking is not attached to the account, so the account-only path of each action refuses it;
// the action is then repeated through the same guest-safe database function, with the
// account's confirmed email and the profile's mobile as the guest details. Nothing comes from
// the browser, and the booking is never attached to the account here.

/** Loads the signed-in user's email from the auth server, or null when it isn't confirmed. */
export type ConfirmedEmailLoader = () => Promise<string | null>;

export type AccountContact = { email: string; mobile: string };

/**
 * The guest details to act with on a booking listed in the customer's reservations, or null
 * when the booking isn't listed for them or the account has no confirmed email or profile
 * mobile. The database decides what is listed (email AND mobile must both match).
 */
export async function listedBookingContact(
  supabase: AppSupabaseClient,
  reference: string,
  confirmedEmail: ConfirmedEmailLoader,
): Promise<AccountContact | null> {
  const ref = reference.trim().toUpperCase();
  const [mine, customer, email] = await Promise.all([
    loadMyReservations(supabase),
    supabase.rpc("get_my_customer"),
    confirmedEmail(),
  ]);
  if (!mine.some((r) => r.reference === ref)) return null;
  const profile = record(customer.error ? null : (customer.data as Json | null));
  const mobile = typeof profile?.["phone"] === "string" ? profile["phone"].trim() : "";
  if (!email || !mobile) return null;
  return { email, mobile };
}

/** Cancels a signed-in customer's booking: their own first, else one listed for them. */
export async function cancelMyListedReservation(
  supabase: AppSupabaseClient,
  confirmedEmail: ConfirmedEmailLoader,
  input: { reference: string; reason: string | null },
): Promise<CancelResult> {
  const first = await cancelReservation(supabase, input);
  if (first.ok) return first;
  const contact = await listedBookingContact(supabase, input.reference, confirmedEmail);
  if (!contact) return first;
  return cancelReservation(supabase, { ...input, mobile: contact.mobile, email: contact.email });
}

/** Records deposit proof for a signed-in customer's booking: their own first, else one listed for them. */
export async function submitMyListedDepositProof(
  supabase: AppSupabaseClient,
  confirmedEmail: ConfirmedEmailLoader,
  input: { reference: string; path: string; transactionReference: string | null },
): Promise<ProofResult> {
  const first = await submitDepositProof(supabase, input);
  if (first.ok || first.reason !== "not_available") return first;
  const contact = await listedBookingContact(supabase, input.reference, confirmedEmail);
  if (!contact) return first;
  return submitDepositProof(supabase, { ...input, contact: contact.email });
}
