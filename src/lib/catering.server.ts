import type { Json } from "@/integrations/supabase/types";
import {
  cateringRefusal,
  toCatalogue,
  toCateringQuote,
  toCustomerCateringOrder,
  type CateringCatalogue,
  type CateringQuote,
  type CateringRefusal,
  type CateringRequest,
  type CustomerCateringOrder,
} from "./catering";
import type { AppSupabaseClient } from "./supabase-client-type";

// Customer-side Catering calls. Each is a database function that decides and records
// everything (`get_catering_packages`, `quote_catering_order`, `create_catering_order`,
// `get_my_catering_orders`, `lookup_catering_order`, `customer_cancel_catering_order`).
// Guests use a signed-out client; signed-in customers use their own session, so their saved
// address and order ownership are matched by the database.

const GENERIC = "Something went wrong. Please try again.";

export type CateringFail = { ok: false } & CateringRefusal;

function record(value: Json | null | undefined): Record<string, Json | undefined> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value : null;
}

const asJson = (order: CateringRequest) => order as unknown as Json;

function refusal(answer: Record<string, Json | undefined>): CateringFail {
  const reason = typeof answer["reason"] === "string" ? answer["reason"] : null;
  return { ok: false, ...cateringRefusal(reason, answer) };
}

export async function loadCateringCatalogue(
  supabase: AppSupabaseClient,
): Promise<CateringCatalogue> {
  const { data, error } = await supabase.rpc("get_catering_packages");
  if (error) {
    console.error("get_catering_packages failed", error.message);
    throw new Error("We couldn't load the catering packages. Please try again.");
  }
  return toCatalogue(data);
}

export type CateringQuoteResult = { ok: true; quote: CateringQuote } | CateringFail;

export async function quoteCatering(
  supabase: AppSupabaseClient,
  order: CateringRequest,
): Promise<CateringQuoteResult> {
  const { data, error } = await supabase.rpc("quote_catering_order", { _order: asJson(order) });
  if (error) {
    console.error("quote_catering_order failed", error.code, error.message);
    return { ok: false, ...cateringRefusal(null) };
  }
  const answer = record(data);
  if (!answer || answer["ok"] !== true) return refusal(answer ?? {});
  return { ok: true, quote: toCateringQuote(answer) };
}

export type CateringCreateResult =
  { ok: true; duplicate: boolean; order: CustomerCateringOrder } | CateringFail;

export async function createCateringOrder(
  supabase: AppSupabaseClient,
  order: CateringRequest,
  requestId: string,
): Promise<CateringCreateResult> {
  const { data, error } = await supabase.rpc("create_catering_order", {
    _order: asJson(order),
    _request_id: requestId,
  });
  if (error) {
    console.error("create_catering_order failed", error.code, error.message);
    return { ok: false, ...cateringRefusal(null) };
  }
  const answer = record(data);
  const view = record(answer?.["order"]);
  if (answer && view && (answer["created"] === true || answer["duplicate"] === true)) {
    return {
      ok: true,
      duplicate: answer["duplicate"] === true,
      order: toCustomerCateringOrder(view),
    };
  }
  return refusal(answer ?? {});
}

export async function loadMyCateringOrders(
  supabase: AppSupabaseClient,
): Promise<CustomerCateringOrder[]> {
  const { data, error } = await supabase.rpc("get_my_catering_orders");
  if (error) {
    console.error("get_my_catering_orders failed", error.message);
    throw new Error("We couldn't load your catering requests.");
  }
  return Array.isArray(data) ? data.map(toCustomerCateringOrder) : [];
}

/** A guest's order, only when the reference, mobile AND email all belong to it. */
export async function lookupCateringOrder(
  supabase: AppSupabaseClient,
  q: { reference: string; mobile: string; email: string },
): Promise<CustomerCateringOrder | null> {
  const { data, error } = await supabase.rpc("lookup_catering_order", {
    _reference: q.reference,
    _mobile: q.mobile,
    _email: q.email,
  });
  if (error) {
    console.error("lookup_catering_order failed", error.message);
    throw new Error(GENERIC);
  }
  return record(data) ? toCustomerCateringOrder(data) : null;
}

export type CateringCancelResult =
  { ok: true; order: CustomerCateringOrder } | { ok: false; message: string };

const CANNOT_CANCEL =
  "This request can't be cancelled online. It may already be confirmed or closed. Please contact PU3 if you need to discuss changes or cancellation.";

/** The database raises when the order isn't the caller's or has been confirmed. */
export async function cancelCateringOrder(
  supabase: AppSupabaseClient,
  input: { reference: string; reason: string | null; mobile?: string; email?: string },
): Promise<CateringCancelResult> {
  const { data, error } = await supabase.rpc("customer_cancel_catering_order", {
    _reference: input.reference,
    ...(input.mobile ? { _mobile: input.mobile } : {}),
    ...(input.email ? { _email: input.email } : {}),
    ...(input.reason ? { _reason: input.reason } : {}),
  });
  if (error) {
    console.error("customer_cancel_catering_order failed", error.code, error.message);
    return {
      ok: false,
      message: error.code === "P0001" ? CANNOT_CANCEL : GENERIC,
    };
  }
  if (!record(data)) return { ok: false, message: CANNOT_CANCEL };
  return { ok: true, order: toCustomerCateringOrder(data) };
}
