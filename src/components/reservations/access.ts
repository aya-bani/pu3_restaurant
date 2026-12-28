/**
 * How a customer proves a booking is theirs: their signed-in account, or (for a guest) the
 * mobile and email used to book. Kept only in memory, never in the URL or storage.
 */
export type ReservationAccess = { kind: "mine" } | { kind: "guest"; mobile: string; email: string };

export const reservationKey = (reference: string) => ["reservation", reference] as const;
export const MY_RESERVATIONS_KEY = ["my-reservations"] as const;
