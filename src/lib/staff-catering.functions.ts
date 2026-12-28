import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  cateringAdjustmentSchema,
  cateringCompleteSchema,
  cateringCorporateConfirmSchema,
  cateringIdSchema,
  cateringInvoiceSchema,
  cateringNoteSchema,
  cateringReasonSchema,
  cateringReconcileSchema,
  cateringRequiredNoteSchema,
  cateringUpdateSchema,
  cateringViewSchema,
  cateringVoidAdjustmentSchema,
} from "./staff-catering";
import {
  addCateringAdjustment,
  approveCateringOrder,
  cancelCateringOrderAsStaff,
  completeCateringOrder,
  confirmCorporateCatering,
  countCateringTodos,
  declineCateringOrder,
  listCateringOrders,
  loadCateringDetail,
  reconcileCateringPaidTotal,
  recordCateringInvoice,
  requestCateringDetails,
  returnCateringToReview,
  updateCateringOrder,
  voidCateringAdjustment,
} from "./staff-catering.server";

// Admin Catering server functions. All run as the signed-in staff member; the database
// enforces catering.read / catering.manage (admins pass both) and each order's allowed steps.

export const getCateringList = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => cateringViewSchema.parse(d))
  .handler(async ({ data, context }) =>
    listCateringOrders(context.supabase, context.userId, data.view, data.q),
  );

export const getCateringTodos = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => countCateringTodos(context.supabase, context.userId));

export const getCateringDetail = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => cateringIdSchema.parse(d))
  .handler(async ({ data, context }) =>
    loadCateringDetail(context.supabase, context.userId, data.id),
  );

export const updateStaffCatering = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => cateringUpdateSchema.parse(d))
  .handler(async ({ data, context }) =>
    updateCateringOrder(context.supabase, context.userId, data.id, data.changes, data.reason),
  );

export const addStaffCateringAdjustment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => cateringAdjustmentSchema.parse(d))
  .handler(async ({ data, context }) =>
    addCateringAdjustment(context.supabase, context.userId, data),
  );

export const voidStaffCateringAdjustment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => cateringVoidAdjustmentSchema.parse(d))
  .handler(async ({ data, context }) =>
    voidCateringAdjustment(context.supabase, context.userId, data.adjustmentId, data.reason),
  );

export const requestStaffCateringDetails = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => cateringRequiredNoteSchema.parse(d))
  .handler(async ({ data, context }) =>
    requestCateringDetails(context.supabase, context.userId, data.id, data.note),
  );

export const returnStaffCateringToReview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => cateringNoteSchema.parse(d))
  .handler(async ({ data, context }) =>
    returnCateringToReview(context.supabase, context.userId, data.id, data.note),
  );

export const approveStaffCatering = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => cateringNoteSchema.parse(d))
  .handler(async ({ data, context }) =>
    approveCateringOrder(context.supabase, context.userId, data.id, data.note),
  );

export const recordStaffCateringInvoice = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => cateringInvoiceSchema.parse(d))
  .handler(async ({ data, context }) =>
    recordCateringInvoice(
      context.supabase,
      context.userId,
      data.id,
      data.invoiceNumber,
      data.invoiceTotalCents,
    ),
  );

export const confirmStaffCorporateCatering = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => cateringCorporateConfirmSchema.parse(d))
  .handler(async ({ data, context }) =>
    confirmCorporateCatering(context.supabase, context.userId, data),
  );

export const reconcileStaffCateringPaid = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => cateringReconcileSchema.parse(d))
  .handler(async ({ data, context }) =>
    reconcileCateringPaidTotal(context.supabase, context.userId, data),
  );

export const completeStaffCatering = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => cateringCompleteSchema.parse(d))
  .handler(async ({ data, context }) =>
    completeCateringOrder(context.supabase, context.userId, data),
  );

export const declineStaffCatering = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => cateringReasonSchema.parse(d))
  .handler(async ({ data, context }) =>
    declineCateringOrder(context.supabase, context.userId, data.id, data.reason),
  );

export const cancelStaffCatering = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => cateringReasonSchema.parse(d))
  .handler(async ({ data, context }) =>
    cancelCateringOrderAsStaff(context.supabase, context.userId, data.id, data.reason),
  );
