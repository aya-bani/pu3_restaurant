import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { confirmedEmailLoader } from "./account-identity.server";
import { notifyStaffOfReservationEvents } from "./reservation-notifications.server";
import { guestClient } from "./reservation-proof.server";
import {
  availabilityQuerySchema,
  bookingSchema,
  calendarMonthSchema,
  guestBookingSchema,
  guestCancelSchema,
  guestLookupSchema,
  guestProofSubmissionSchema,
  myCancelSchema,
  myProofSubmissionSchema,
  myReferenceSchema,
} from "./reservations";
import {
  cancelMyListedReservation,
  cancelReservation,
  checkAvailability,
  closedDatesInMonth,
  createReservation,
  isLinkedCustomer,
  loadMyReservations,
  lookupGuestReservation,
  submitDepositProof,
  submitMyListedDepositProof,
} from "./reservations.server";

// Public reservation endpoints. Guests are never signed in: their calls run as a signed-out
// visitor and the database decides everything. Signed-in customers' calls run as themselves,
// so a booking attaches to (and is only ever visible to) their own customer record.

/**
 * After a booking, proof or cancellation has been saved, send any staff emails now due.
 * The saved result is returned whatever happens to the email.
 */
async function thenNotifyStaff<T extends { ok: boolean }>(result: T): Promise<T> {
  if (result.ok) await notifyStaffOfReservationEvents();
  return result;
}

export const checkReservationAvailability = createServerFn({ method: "POST" })
  .inputValidator((d) => availabilityQuerySchema.parse(d))
  .handler(async ({ data }) => checkAvailability(guestClient(), data));

export const getClosedReservationDates = createServerFn({ method: "GET" })
  .inputValidator((d) => calendarMonthSchema.parse(d))
  .handler(async ({ data }) => closedDatesInMonth(guestClient(), data.month));

export const createGuestReservation = createServerFn({ method: "POST" })
  .inputValidator((d) => guestBookingSchema.parse(d))
  .handler(async ({ data }) => thenNotifyStaff(await createReservation(guestClient(), data)));

export const createMyReservation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => bookingSchema.parse(d))
  .handler(async ({ data, context }) => {
    if (!(await isLinkedCustomer(context.supabase))) {
      return {
        ok: false as const,
        reason: "not_linked",
        message: "Please finish setting up your PU3 account, or continue as a guest.",
      };
    }
    return thenNotifyStaff(await createReservation(context.supabase, { ...data, guest: null }));
  });

export const lookupReservation = createServerFn({ method: "POST" })
  .inputValidator((d) => guestLookupSchema.parse(d))
  .handler(async ({ data }) => ({
    reservation: await lookupGuestReservation(guestClient(), data),
  }));

export const getMyReservations = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => loadMyReservations(context.supabase));

export const getMyReservation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => myReferenceSchema.parse(d))
  .handler(async ({ data, context }) => ({
    reservation:
      (await loadMyReservations(context.supabase)).find((r) => r.reference === data.reference) ??
      null,
  }));

export const cancelGuestReservation = createServerFn({ method: "POST" })
  .inputValidator((d) => guestCancelSchema.parse(d))
  .handler(async ({ data }) => thenNotifyStaff(await cancelReservation(guestClient(), data)));

export const cancelMyReservation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => myCancelSchema.parse(d))
  .handler(async ({ data, context }) =>
    thenNotifyStaff(
      await cancelMyListedReservation(context.supabase, confirmedEmailLoader(context.supabase), {
        reference: data.reference,
        reason: data.reason,
      }),
    ),
  );

export const submitGuestDepositProof = createServerFn({ method: "POST" })
  .inputValidator((d) => guestProofSubmissionSchema.parse(d))
  .handler(async ({ data }) => thenNotifyStaff(await submitDepositProof(guestClient(), data)));

export const submitMyDepositProof = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => myProofSubmissionSchema.parse(d))
  .handler(async ({ data, context }) =>
    thenNotifyStaff(
      await submitMyListedDepositProof(
        context.supabase,
        confirmedEmailLoader(context.supabase),
        data,
      ),
    ),
  );
