import type { Json } from "@/integrations/supabase/types";
import {
  miniPackagesSchema,
  miniQuoteSchema,
  miniReasonMessage,
  miniWindowsSchema,
  parseMiniOrder,
  type MiniGuestContact,
  type MiniLookup,
  type MiniOkQuote,
  type MiniOrder,
  type MiniOrderInput,
  type MiniPackagesData,
} from "./mini-buffet";
import type { AppSupabaseClient } from "./supabase-client-type";

// Customer-side Mini Buffet calls. Each is a database function that decides everything:
// `get_mini_buffet_packages`, `get_delivery_windows`, `quote_mini_buffet_order`,
// `create_mini_buffet_order`, `get_my_mini_buffet_orders`, `lookup_mini_buffet_order`,
// `customer_cancel_mini_buffet_order`. Guests use a signed-out client; signed-in customers
// use their own session.

const GENERIC = "Something went wrong. Please try again.";

export type MiniFail = { ok: false; reason: string | null; message: string };

function record(value: Json | null): Record<string, Json | undefined> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value : null;
}

const num = (v: Json | undefined) => (typeof v === "number" ? v : undefined);

function refusal(answer: Record<string, Json | undefined> | null): MiniFail {
  const reason = typeof answer?.["reason"] === "string" ? answer["reason"] : null;
  return {
    ok: false,
    reason,
    message: miniReasonMessage(reason, {
      minLeadDays: num(answer?.["min_lead_days"]),
      minPax: num(answer?.["min_pax"]),
      paxStep: num(answer?.["pax_step"]),
    }),
  };
}

export async function loadMiniPackages(supabase: AppSupabaseClient): Promise<MiniPackagesData> {
  const { data, error } = await supabase.rpc("get_mini_buffet_packages");
  if (error) {
    console.error("get_mini_buffet_packages failed", error.message);
    throw new Error("We couldn't load the Mini Buffet packages. Please try again.");
  }
  return miniPackagesSchema.parse(data);
}

export async function loadMiniWindows(supabase: AppSupabaseClient, date: string) {
  const { data, error } = await supabase.rpc("get_delivery_windows", { _date: date });
  if (error) {
    console.error("get_delivery_windows failed", error.message);
    throw new Error("We couldn't load delivery times. Please try again.");
  }
  return miniWindowsSchema.parse(data);
}

export type MiniQuoteResult = { ok: true; quote: MiniOkQuote } | MiniFail;

export async function quoteMiniOrder(
  supabase: AppSupabaseClient,
  order: MiniOrderInput,
): Promise<MiniQuoteResult> {
  const { data, error } = await supabase.rpc("quote_mini_buffet_order", {
    _request: order as Json,
  });
  if (error) {
    console.error("quote_mini_buffet_order failed", error.code, error.message);
    return { ok: false, reason: null, message: miniReasonMessage(null) };
  }
  const quote = miniQuoteSchema.parse(data);
  if (!quote.ok) return refusal(record(data));
  return { ok: true, quote };
}

export type MiniCreateResult = { ok: true; duplicate: boolean; order: MiniOrder } | MiniFail;

export async function createMiniOrder(
  supabase: AppSupabaseClient,
  input: { order: MiniOrderInput; requestId: string; contact: MiniGuestContact | null },
): Promise<MiniCreateResult> {
  // A signed-in customer sends no contact details: the database uses their linked record.
  const payload = { ...input.order, ...(input.contact ?? {}) };
  const { data, error } = await supabase.rpc("create_mini_buffet_order", {
    _request: payload as Json,
    _client_request_id: input.requestId,
  });
  if (error) {
    console.error("create_mini_buffet_order failed", error.code, error.message);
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
      order: parseMiniOrder(answer["order"]),
    };
  }
  return refusal(answer);
}

export async function loadMyMiniOrders(supabase: AppSupabaseClient): Promise<MiniOrder[]> {
  const { data, error } = await supabase.rpc("get_my_mini_buffet_orders");
  if (error) {
    console.error("get_my_mini_buffet_orders failed", error.message);
    throw new Error("We couldn't load your Mini Buffet orders.");
  }
  return Array.isArray(data) ? data.map(parseMiniOrder) : [];
}

/** A guest's order, only when reference, mobile AND email all match (the database checks all three). */
export async function lookupMiniOrder(
  supabase: AppSupabaseClient,
  q: MiniLookup,
): Promise<MiniOrder | null> {
  const { data, error } = await supabase.rpc("lookup_mini_buffet_order", {
    _reference: q.reference,
    _mobile: q.mobile,
    _email: q.email,
  });
  if (error) {
    console.error("lookup_mini_buffet_order failed");
    throw new Error(GENERIC);
  }
  return record(data) ? parseMiniOrder(data) : null;
}

export type MiniCancelResult = { ok: true; order: MiniOrder } | MiniFail;

export async function cancelMiniOrder(
  supabase: AppSupabaseClient,
  input: { reference: string; reason: string | null; mobile?: string; email?: string },
): Promise<MiniCancelResult> {
  const { data, error } = await supabase.rpc("customer_cancel_mini_buffet_order", {
    _reference: input.reference,
    ...(input.mobile ? { _mobile: input.mobile } : {}),
    ...(input.email ? { _email: input.email } : {}),
    ...(input.reason ? { _reason: input.reason } : {}),
  });
  if (error || !record(data)) {
    if (error) console.error("customer_cancel_mini_buffet_order failed", error.message);
    return {
      ok: false,
      reason: null,
      message: "This order can't be cancelled online. Please contact PU3 and we'll help you.",
    };
  }
  return { ok: true, order: parseMiniOrder(data) };
}
