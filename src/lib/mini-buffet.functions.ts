import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  miniCancelGuestSchema,
  miniCancelMineSchema,
  miniGuestCreateSchema,
  miniLookupSchema,
  miniMyCreateSchema,
  miniQuoteRequestSchema,
  miniReferenceSchema,
  miniWindowsQuerySchema,
} from "./mini-buffet";
import {
  cancelMiniOrder,
  createMiniOrder,
  loadMiniPackages,
  loadMiniWindows,
  loadMyMiniOrders,
  lookupMiniOrder,
  quoteMiniOrder,
} from "./mini-buffet.server";
import { guestClient } from "./reservation-proof.server";
import { isLinkedCustomer } from "./reservations.server";

// Public Mini Buffet endpoints. Guests run as a signed-out visitor; signed-in customers run as
// themselves, so saved addresses and orders are only ever their own. The database decides.

const NOT_LINKED = {
  ok: false as const,
  reason: "not_linked",
  message: "Please finish setting up your PU3 account, or continue as a guest.",
};
const NO_SAVED_FOR_GUEST = {
  ok: false as const,
  reason: "invalid_address",
  message: "Please enter a delivery address.",
};

export const getMiniBuffetPackages = createServerFn({ method: "GET" }).handler(async () =>
  loadMiniPackages(guestClient()),
);

export const getMiniBuffetWindows = createServerFn({ method: "GET" })
  .inputValidator((d) => miniWindowsQuerySchema.parse(d))
  .handler(async ({ data }) => loadMiniWindows(guestClient(), data.date));

export const quoteGuestMiniBuffet = createServerFn({ method: "POST" })
  .inputValidator((d) => miniQuoteRequestSchema.parse(d))
  .handler(async ({ data }) => {
    if (data.order.saved_address_id) return NO_SAVED_FOR_GUEST;
    return quoteMiniOrder(guestClient(), data.order);
  });

export const quoteMyMiniBuffet = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => miniQuoteRequestSchema.parse(d))
  .handler(async ({ data, context }) => quoteMiniOrder(context.supabase, data.order));

export const createGuestMiniBuffet = createServerFn({ method: "POST" })
  .inputValidator((d) => miniGuestCreateSchema.parse(d))
  .handler(async ({ data }) => {
    if (data.order.saved_address_id) return NO_SAVED_FOR_GUEST;
    return createMiniOrder(guestClient(), data);
  });

export const createMyMiniBuffet = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => miniMyCreateSchema.parse(d))
  .handler(async ({ data, context }) => {
    if (!(await isLinkedCustomer(context.supabase))) return NOT_LINKED;
    return createMiniOrder(context.supabase, { ...data, contact: null });
  });

export const lookupGuestMiniBuffet = createServerFn({ method: "POST" })
  .inputValidator((d) => miniLookupSchema.parse(d))
  .handler(async ({ data }) => ({ order: await lookupMiniOrder(guestClient(), data) }));

export const cancelGuestMiniBuffet = createServerFn({ method: "POST" })
  .inputValidator((d) => miniCancelGuestSchema.parse(d))
  .handler(async ({ data }) => cancelMiniOrder(guestClient(), data));

export const getMyMiniBuffetOrders = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => loadMyMiniOrders(context.supabase));

export const getMyMiniBuffetOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => miniReferenceSchema.parse(d))
  .handler(async ({ data, context }) => ({
    order:
      (await loadMyMiniOrders(context.supabase)).find(
        (o) => o.order_reference === data.reference,
      ) ?? null,
  }));

export const cancelMyMiniBuffet = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => miniCancelMineSchema.parse(d))
  .handler(async ({ data, context }) =>
    cancelMiniOrder(context.supabase, { reference: data.reference, reason: data.reason }),
  );
