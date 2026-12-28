import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  miniCancelSchema,
  miniOrderIdSchema,
  miniReconcileSchema,
  miniStatusSchema,
  miniUpdateSchema,
  miniViewSchema,
} from "./staff-mini-buffet";
import {
  cancelMiniAsStaff,
  countMiniTodos,
  listMiniOrders,
  loadMiniDetail,
  moveMiniStatus,
  reconcileMiniPaid,
  updateMiniOrder,
} from "./staff-mini-buffet.server";

// Admin Mini Buffet server functions. All run as the signed-in staff member; the database
// enforces orders.read / orders.manage (admins pass both) and each order's allowed next steps.

export const getMiniOrderList = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => miniViewSchema.parse(d))
  .handler(async ({ data, context }) =>
    listMiniOrders(context.supabase, context.userId, data.view, data.q),
  );

export const getMiniOrderTodos = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => countMiniTodos(context.supabase, context.userId));

export const getMiniOrderDetail = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => miniOrderIdSchema.parse(d))
  .handler(async ({ data, context }) => loadMiniDetail(context.supabase, context.userId, data.id));

export const updateStaffMiniOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => miniUpdateSchema.parse(d))
  .handler(async ({ data, context }) =>
    updateMiniOrder(context.supabase, context.userId, data.id, data.changes, data.reason),
  );

export const moveStaffMiniStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => miniStatusSchema.parse(d))
  .handler(async ({ data, context }) =>
    moveMiniStatus(context.supabase, context.userId, data.id, data.toStatus, data.note),
  );

export const reconcileStaffMiniPaid = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => miniReconcileSchema.parse(d))
  .handler(async ({ data, context }) =>
    reconcileMiniPaid(context.supabase, context.userId, data.id, data),
  );

export const cancelStaffMiniOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => miniCancelSchema.parse(d))
  .handler(async ({ data, context }) =>
    cancelMiniAsStaff(context.supabase, context.userId, data.id, data.reason),
  );
