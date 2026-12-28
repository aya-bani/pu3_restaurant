import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  cateringLookupSchema,
  cateringRefusal,
  cateringRequestSchema,
  guestCateringCancelSchema,
  guestCateringCreateSchema,
  guestCateringQuoteSchema,
  myCateringCancelSchema,
  myCateringReferenceSchema,
} from "./catering";
import {
  cancelCateringOrder,
  createCateringOrder,
  loadCateringCatalogue,
  loadMyCateringOrders,
  lookupCateringOrder,
  quoteCatering,
} from "./catering.server";
import { guestClient } from "./reservation-proof.server";
import { isLinkedCustomer } from "./reservations.server";

// Public Catering endpoints. Guests are never signed in: their calls run as a signed-out
// visitor and the database decides everything. Signed-in customers' calls run as themselves,
// so saved addresses and ownership are only ever their own.

const NOT_LINKED = {
  ok: false as const,
  reason: "not_linked",
  section: null,
  message: "Please finish setting up your PU3 account, or continue as a guest.",
};

const myCreateSchema = z.object({ order: cateringRequestSchema, requestId: z.string().uuid() });

export const getCateringCatalogue = createServerFn({ method: "GET" }).handler(async () =>
  loadCateringCatalogue(guestClient()),
);

export const quoteGuestCatering = createServerFn({ method: "POST" })
  .inputValidator((d) => guestCateringQuoteSchema.parse(d))
  .handler(async ({ data }) => {
    // A guest can't use a saved address; the database would refuse it anyway.
    if (data.order.saved_address_id) {
      return { ok: false as const, ...cateringRefusal("invalid_address") };
    }
    return quoteCatering(guestClient(), data.order);
  });

export const quoteMyCatering = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => guestCateringQuoteSchema.parse(d))
  .handler(async ({ data, context }) => quoteCatering(context.supabase, data.order));

export const createGuestCatering = createServerFn({ method: "POST" })
  .inputValidator((d) => guestCateringCreateSchema.parse(d))
  .handler(async ({ data }) => {
    if (data.order.saved_address_id) {
      return { ok: false as const, ...cateringRefusal("invalid_address") };
    }
    return createCateringOrder(guestClient(), data.order, data.requestId);
  });

export const createMyCatering = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => myCreateSchema.parse(d))
  .handler(async ({ data, context }) => {
    if (!(await isLinkedCustomer(context.supabase))) return NOT_LINKED;
    return createCateringOrder(context.supabase, data.order, data.requestId);
  });

export const lookupGuestCatering = createServerFn({ method: "POST" })
  .inputValidator((d) => cateringLookupSchema.parse(d))
  .handler(async ({ data }) => ({ order: await lookupCateringOrder(guestClient(), data) }));

export const getMyCateringOrders = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => loadMyCateringOrders(context.supabase));

export const getMyCateringOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => myCateringReferenceSchema.parse(d))
  .handler(async ({ data, context }) => ({
    order:
      (await loadMyCateringOrders(context.supabase)).find((o) => o.reference === data.reference) ??
      null,
  }));

export const cancelGuestCatering = createServerFn({ method: "POST" })
  .inputValidator((d) => guestCateringCancelSchema.parse(d))
  .handler(async ({ data }) => cancelCateringOrder(guestClient(), data));

export const cancelMyCatering = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => myCateringCancelSchema.parse(d))
  .handler(async ({ data, context }) =>
    cancelCateringOrder(context.supabase, { reference: data.reference, reason: data.reason }),
  );
