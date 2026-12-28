import type { Json } from "@/integrations/supabase/types";
import {
  belowMinimumMessage,
  deliveryWindowsSchema,
  gstRateProbeOrders,
  menuSchema,
  orderDateRange,
  orderReasonMessage,
  parseBelowMinimumItems,
  quoteSchema,
  toCustomerFoodOrder,
  type BelowMinimumItem,
  type CustomerFoodOrder,
  type DeliveryWindows,
  type FoodLookup,
  type GuestContact,
  type MenuCategory,
  type OrderInput,
  type Quote,
} from "./food-orders";
import type { AppSupabaseClient } from "./supabase-client-type";

// Customer-side Delivery + Takeaway calls. Each is a database function that decides and
// records everything (`get_food_menu`, `get_delivery_windows`, `quote_food_order`,
// `create_food_order`, `get_my_food_orders`, `lookup_food_order`, `customer_cancel_food_order`).
// Guests use a signed-out client; signed-in customers use their own session, so a saved
// address and an order's owner are matched to their own customer record by the database.

const GENERIC = "Something went wrong. Please try again.";

/**
 * A refusal. `belowMinimum` lists the items the database found below their minimum quantity
 * (from its structured `below_minimum_items`), so the page can name each one.
 */
type Fail = {
  ok: false;
  reason: string | null;
  message: string;
  belowMinimum?: BelowMinimumItem[];
};

/** The refusal for a reason code, naming items below their minimum when the database did. */
function refusal(reason: string | null, belowMinimumItems: unknown, time: string | null): Fail {
  const belowMinimum =
    reason === "below_minimum_quantity" ? parseBelowMinimumItems(belowMinimumItems) : [];
  if (belowMinimum.length > 0) {
    return {
      ok: false,
      reason,
      message: belowMinimum.map(belowMinimumMessage).join(" "),
      belowMinimum,
    };
  }
  return { ok: false, reason, message: orderReasonMessage(reason, time) };
}

function record(value: Json | null): Record<string, Json | undefined> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value : null;
}

/**
 * The time the customer chose, only for wording a cutoff refusal. A delivery window's start
 * isn't in the order (just its id), so the page passes it along as a hint; it is never sent
 * to the database.
 */
function chosenTime(order: OrderInput, hint?: string | null | undefined): string | null {
  if (order.order_type === "TAKEAWAY") return order.pickup_time;
  return order.specific_time ?? hint ?? null;
}

export async function loadMenu(supabase: AppSupabaseClient): Promise<MenuCategory[]> {
  const { data, error } = await supabase.rpc("get_food_menu");
  if (error) {
    console.error("get_food_menu failed", error.message);
    throw new Error("We couldn't load the menu. Please try again.");
  }
  return menuSchema.parse(data ?? []);
}

/**
 * The database's current GST rate, for showing GST-inclusive menu prices. The menu doesn't
 * carry the rate, so this asks `quote_food_order` (read-only, creates nothing) for a sample
 * takeaway quote and reads the rate it used. Null if no quote could be made; the menu then
 * shows prices labelled as before GST.
 */
export async function loadGstRate(
  supabase: AppSupabaseClient,
  now: Date = new Date(),
): Promise<number | null> {
  const menu = await loadMenu(supabase);
  for (const order of gstRateProbeOrders(menu, orderDateRange(now).first)) {
    const { data, error } = await supabase.rpc("quote_food_order", { _order: order as Json });
    if (error) {
      console.error("quote_food_order (GST rate) failed", error.message);
      return null;
    }
    const q = quoteSchema.safeParse(data);
    if (q.success && q.data.ok) return q.data.gst_rate_bp;
  }
  return null;
}

export async function loadDeliveryWindows(
  supabase: AppSupabaseClient,
  date: string,
): Promise<DeliveryWindows> {
  const { data, error } = await supabase.rpc("get_delivery_windows", { _date: date });
  if (error) {
    console.error("get_delivery_windows failed", error.message);
    throw new Error("We couldn't load delivery times. Please try again.");
  }
  return deliveryWindowsSchema.parse(data);
}

export type QuoteResult = { ok: true; quote: Extract<Quote, { ok: true }> } | Fail;

/** The database's price for exactly this order, right now. Nothing here is computed. */
export async function quoteOrder(
  supabase: AppSupabaseClient,
  order: OrderInput,
  timeHint?: string | null | undefined,
): Promise<QuoteResult> {
  const { data, error } = await supabase.rpc("quote_food_order", { _order: order as Json });
  if (error) {
    console.error("quote_food_order failed", error.code, error.message);
    return { ok: false, reason: null, message: orderReasonMessage(null) };
  }
  const quote = quoteSchema.parse(data);
  if (!quote.ok) {
    return refusal(quote.reason, quote.below_minimum_items, chosenTime(order, timeHint));
  }
  return { ok: true, quote };
}

export type CreateFoodResult = { ok: true; duplicate: boolean; order: CustomerFoodOrder } | Fail;

export async function createOrder(
  supabase: AppSupabaseClient,
  input: {
    order: OrderInput;
    requestId: string;
    contact: GuestContact | null;
    timeHint?: string | null | undefined;
  },
): Promise<CreateFoodResult> {
  // A signed-in customer sends no contact details: the database uses their linked record.
  const payload = { ...input.order, ...(input.contact ?? {}) };
  const { data, error } = await supabase.rpc("create_food_order", {
    _order: payload as Json,
    _request_id: input.requestId,
  });
  if (error) {
    console.error("create_food_order failed", error.code, error.message);
    return {
      ok: false,
      reason: null,
      message: "We couldn't place this order just now. Please try again.",
    };
  }
  const answer = record(data);
  if (answer?.["created"] === true || answer?.["duplicate"] === true) {
    return {
      ok: true,
      duplicate: answer["duplicate"] === true,
      order: toCustomerFoodOrder(answer["order"]),
    };
  }
  const reason = typeof answer?.["reason"] === "string" ? answer["reason"] : null;
  return refusal(reason, answer?.["below_minimum_items"], chosenTime(input.order, input.timeHint));
}

export async function loadMyFoodOrders(supabase: AppSupabaseClient): Promise<CustomerFoodOrder[]> {
  const { data, error } = await supabase.rpc("get_my_food_orders");
  if (error) {
    console.error("get_my_food_orders failed", error.message);
    throw new Error("We couldn't load your orders.");
  }
  return Array.isArray(data) ? data.map(toCustomerFoodOrder) : [];
}

/** A guest's order, only when reference, mobile AND email all match (the database checks all three). */
export async function lookupFoodOrder(
  supabase: AppSupabaseClient,
  q: FoodLookup,
): Promise<CustomerFoodOrder | null> {
  const { data, error } = await supabase.rpc("lookup_food_order", {
    _reference: q.reference,
    _mobile: q.mobile,
    _email: q.email,
  });
  if (error) {
    console.error("lookup_food_order failed");
    throw new Error(GENERIC);
  }
  return record(data) ? toCustomerFoodOrder(data) : null;
}

export type CancelFoodResult = { ok: true; order: CustomerFoodOrder } | Fail;

export async function cancelFoodOrder(
  supabase: AppSupabaseClient,
  input: { reference: string; reason: string | null; mobile?: string; email?: string },
): Promise<CancelFoodResult> {
  const { data, error } = await supabase.rpc("customer_cancel_food_order", {
    _reference: input.reference,
    ...(input.mobile ? { _mobile: input.mobile } : {}),
    ...(input.email ? { _email: input.email } : {}),
    ...(input.reason ? { _reason: input.reason } : {}),
  });
  if (error || !record(data)) {
    if (error) console.error("customer_cancel_food_order failed", error.message);
    return {
      ok: false,
      reason: null,
      message:
        "This order can't be cancelled online. It may already be on its way, closed, or past its time — please contact PU3.",
    };
  }
  return { ok: true, order: toCustomerFoodOrder(data) };
}
