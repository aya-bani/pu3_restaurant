import type { CustomerReservation } from "@/lib/reservations";
import type { ReservationAccess } from "./access";

// Hands a booking to its own page (/reservation?ref=…) — one just made on /reserve, or one a
// guest just found with their details — so the page can show it straight away. Kept only in
// memory, like a guest's contact details: a reload starts again from the reference alone,
// which shows nothing private.

export type RememberedBooking = {
  reservation: CustomerReservation;
  access: ReservationAccess;
  justCreated: boolean;
};

const remembered = new Map<string, RememberedBooking>();

export function rememberBooking(b: RememberedBooking) {
  remembered.set(b.reservation.reference, b);
}

export function rememberedBooking(reference: string | undefined): RememberedBooking | undefined {
  return reference ? remembered.get(reference) : undefined;
}

/** A reference from the address bar, in the form bookings use, or undefined. */
export function referenceFromUrl(ref: string | undefined): string | undefined {
  const r = ref?.trim().toUpperCase();
  return r && /^PU3R-[A-Z0-9]{1,15}$/.test(r) ? r : undefined;
}
