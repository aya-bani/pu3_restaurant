import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  deliveryWindowsQuerySchema,
  foodCancelSchema,
  foodLookupSchema,
  guestOrderSchema,
  myFoodCancelSchema,
  myFoodReferenceSchema,
  myOrderSchema,
  quoteRequestSchema,
} from "./food-orders";
import {
  cancelFoodOrder,
  createOrder,
  loadDeliveryWindows,
  loadGstRate,
  loadMenu,
  loadMyFoodOrders,
  lookupFoodOrder,
  quoteOrder,
} from "./food-orders.server";
import { guestClient } from "./reservation-proof.server";
import { isLinkedCustomer } from "./reservations.server";

// Public Delivery + Takeaway endpoints. Guests are never signed in: their calls run as a
// signed-out visitor and the database decides everything. Signed-in customers' calls run as
// themselves, so saved addresses and orders are only ever their own.

const NOT_LINKED = {
  ok: false as const,
  reason: "not_linked",
  message: "Please finish setting up your PU3 account, or continue as a guest.",
};

export const getFoodMenu = createServerFn({ method: "GET" }).handler(async () =>
  loadMenu(guestClient()),
);

/** The database's GST rate (basis points) for GST-inclusive menu prices; null if unknown. */
export const getFoodGstRate = createServerFn({ method: "GET" }).handler(async () => ({
  gstRateBp: await loadGstRate(guestClient()),
}));

export const getDeliveryWindows = createServerFn({ method: "GET" })
  .inputValidator((d) => deliveryWindowsQuerySchema.parse(d))
  .handler(async ({ data }) => loadDeliveryWindows(guestClient(), data.date));

export const quoteGuestFoodOrder = createServerFn({ method: "POST" })
  .inputValidator((d) => quoteRequestSchema.parse(d))
  .handler(async ({ data }) => {
    // A guest can't use a saved address; the database would refuse it anyway.
    if (data.order.order_type === "DELIVERY" && data.order.saved_address_id) {
      return {
        ok: false as const,
        reason: "invalid_address",
        message: "Please enter a delivery address.",
      };
    }
    return quoteOrder(guestClient(), data.order, data.timeHint);
  });

export const quoteMyFoodOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => quoteRequestSchema.parse(d))
  .handler(async ({ data, context }) => quoteOrder(context.supabase, data.order, data.timeHint));

export const createGuestFoodOrder = createServerFn({ method: "POST" })
  .inputValidator((d) => guestOrderSchema.parse(d))
  .handler(async ({ data }) => {
    if (data.order.order_type === "DELIVERY" && data.order.saved_address_id) {
      return {
        ok: false as const,
        reason: "invalid_address",
        message: "Please enter a delivery address.",
      };
    }
    return createOrder(guestClient(), data);
  });

export const createMyFoodOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => myOrderSchema.parse(d))
  .handler(async ({ data, context }) => {
    if (!(await isLinkedCustomer(context.supabase))) return NOT_LINKED;
    return createOrder(context.supabase, { ...data, contact: null });
  });

export const lookupGuestFoodOrder = createServerFn({ method: "POST" })
  .inputValidator((d) => foodLookupSchema.parse(d))
  .handler(async ({ data }) => ({ order: await lookupFoodOrder(guestClient(), data) }));

export const cancelGuestFoodOrder = createServerFn({ method: "POST" })
  .inputValidator((d) => foodCancelSchema.parse(d))
  .handler(async ({ data }) => cancelFoodOrder(guestClient(), data));

export const getMyFoodOrders = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => loadMyFoodOrders(context.supabase));

export const getMyFoodOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => myFoodReferenceSchema.parse(d))
  .handler(async ({ data, context }) => ({
    order:
      (await loadMyFoodOrders(context.supabase)).find((o) => o.reference === data.reference) ??
      null,
  }));

export const cancelMyFoodOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => myFoodCancelSchema.parse(d))
  .handler(async ({ data, context }) =>
    cancelFoodOrder(context.supabase, { reference: data.reference, reason: data.reason }),
  );
