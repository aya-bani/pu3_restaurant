import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  approveSchema,
  rejectDepositSchema,
  rejectSchema,
  reservationIdSchema,
  reservationViewSchema,
} from "./staff-reservations";
import {
  approveReview,
  countReservationTodos,
  listReservations,
  loadReservationDetail,
  readDepositProof,
  rejectDeposit,
  rejectReview,
  verifyDeposit,
} from "./staff-reservations.server";

// Admin Reservations server functions. All run as the signed-in staff member; the database
// enforces reservations.read / reservations.manage (admins pass both).

export const getReservationList = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => reservationViewSchema.parse(d))
  .handler(async ({ data, context }) =>
    listReservations(context.supabase, context.userId, data.view),
  );

export const getReservationTodos = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => countReservationTodos(context.supabase, context.userId));

export const getReservationDetail = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => reservationIdSchema.parse(d))
  .handler(async ({ data, context }) =>
    loadReservationDetail(context.supabase, context.userId, data.id),
  );

export const openDepositProof = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => reservationIdSchema.parse(d))
  .handler(async ({ data, context }) =>
    readDepositProof(context.supabase, context.userId, data.id),
  );

export const approveReservationReview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => approveSchema.parse(d))
  .handler(async ({ data, context }) =>
    approveReview(context.supabase, context.userId, data.id, data.note),
  );

export const rejectReservationReview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => rejectSchema.parse(d))
  .handler(async ({ data, context }) =>
    rejectReview(context.supabase, context.userId, data.id, data.reason),
  );

export const verifyReservationDeposit = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => reservationIdSchema.parse(d))
  .handler(async ({ data, context }) => verifyDeposit(context.supabase, context.userId, data.id));

export const rejectReservationDeposit = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => rejectDepositSchema.parse(d))
  .handler(async ({ data, context }) =>
    rejectDeposit(context.supabase, context.userId, data.id, data.reason, data.allowResubmission),
  );
