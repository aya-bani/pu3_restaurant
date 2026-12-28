import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  deliveryChargeSchema,
  orderIdSchema,
  orderNoteSchema,
  orderReasonSchema,
  orderStatusSchema,
  orderViewSchema,
  restrictedApproveSchema,
} from "./staff-orders";
import {
  addDeliveryCharge,
  approveRestrictedQuote,
  approveSpecificTime,
  cancelFoodOrderAsStaff,
  confirmFoodOrder,
  countFoodOrderTodos,
  listFoodOrders,
  loadFoodOrderDetail,
  moveFoodOrderStatus,
  rejectRestrictedQuote,
  rejectSpecificTime,
} from "./staff-orders.server";

// Admin Orders server functions. All run as the signed-in staff member; the database enforces
// orders.read / orders.manage (admins pass both) and each order's allowed next steps.

export const getFoodOrderList = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => orderViewSchema.parse(d))
  .handler(async ({ data, context }) =>
    listFoodOrders(context.supabase, context.userId, data.view),
  );

export const getFoodOrderTodos = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => countFoodOrderTodos(context.supabase, context.userId));

export const getFoodOrderDetail = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => orderIdSchema.parse(d))
  .handler(async ({ data, context }) =>
    loadFoodOrderDetail(context.supabase, context.userId, data.id),
  );

export const approveFoodSpecificTime = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => orderNoteSchema.parse(d))
  .handler(async ({ data, context }) =>
    approveSpecificTime(context.supabase, context.userId, data.id, data.note),
  );

export const rejectFoodSpecificTime = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => orderReasonSchema.parse(d))
  .handler(async ({ data, context }) =>
    rejectSpecificTime(context.supabase, context.userId, data.id, data.reason),
  );

export const approveFoodRestrictedQuote = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => restrictedApproveSchema.parse(d))
  .handler(async ({ data, context }) =>
    approveRestrictedQuote(
      context.supabase,
      context.userId,
      data.id,
      data.extraFeeCents,
      data.note,
    ),
  );

export const rejectFoodRestrictedQuote = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => orderReasonSchema.parse(d))
  .handler(async ({ data, context }) =>
    rejectRestrictedQuote(context.supabase, context.userId, data.id, data.reason),
  );

export const confirmStaffFoodOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => orderNoteSchema.parse(d))
  .handler(async ({ data, context }) =>
    confirmFoodOrder(context.supabase, context.userId, data.id, data.note),
  );

export const cancelStaffFoodOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => orderReasonSchema.parse(d))
  .handler(async ({ data, context }) =>
    cancelFoodOrderAsStaff(context.supabase, context.userId, data.id, data.reason),
  );

export const moveStaffFoodOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => orderStatusSchema.parse(d))
  .handler(async ({ data, context }) =>
    moveFoodOrderStatus(context.supabase, context.userId, data.id, data.toStatus),
  );

export const addStaffDeliveryCharge = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => deliveryChargeSchema.parse(d))
  .handler(async ({ data, context }) =>
    addDeliveryCharge(
      context.supabase,
      context.userId,
      data.id,
      data.reason,
      data.amountCents,
      data.note,
    ),
  );
