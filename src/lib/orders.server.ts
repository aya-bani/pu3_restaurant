import { createClient } from "@supabase/supabase-js";
import { z } from "zod";

import type { Database } from "@/integrations/supabase/types";

// Customers are not signed in: every customer action goes through a narrow database
// function, never a table, so nothing stored can be browsed from outside.
function publicClient() {
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"]!;
  return createClient<Database>(process.env["SUPABASE_URL"]!, key, {
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input, init) => {
        const h = new Headers(init?.headers);
        if (key.startsWith("sb_") && h.get("Authorization") === `Bearer ${key}`) {
          h.delete("Authorization");
        }
        h.set("apikey", key);
        return fetch(input, { ...init, headers: h });
      },
    },
  });
}

const placedSchema = z.object({ order_number: z.string(), confirmation_token: z.string() });

export async function placeOrderInDb(input: {
  pax: number;
  fullName: string;
  email: string;
  phone: string;
  address: string;
  postalCode: string;
  unitNumber: string;
  instructions: string;
}) {
  const { data, error } = await publicClient().rpc("place_tingkat_order", {
    _full_name: input.fullName,
    _email: input.email,
    _phone: input.phone,
    _pax: input.pax,
    _delivery_address: input.address,
    _postal_code: input.postalCode,
    _unit_number: input.unitNumber,
    _delivery_instructions: input.instructions,
  });
  if (error) {
    console.error("place_tingkat_order failed", error.message);
    throw new Error("We couldn't save your order. Please try again.");
  }
  const placed = placedSchema.parse(data);
  return { orderNumber: placed.order_number, token: placed.confirmation_token };
}

const confirmationSchema = z.object({
  order_number: z.string(),
  pax: z.number(),
  price_cents: z.number(),
  status: z.string(),
  full_name: z.string(),
  email: z.string(),
  phone: z.string(),
  delivery_address: z.string(),
  postal_code: z.string(),
  unit_number: z.string().nullable(),
  delivery_instructions: z.string().nullable(),
});

export async function fetchConfirmation(token: string) {
  const { data, error } = await publicClient().rpc("get_order_confirmation", { _token: token });
  if (error) {
    console.error("get_order_confirmation failed", error.message);
    throw new Error("We couldn't load this order.");
  }
  if (data == null) return null;
  const o = confirmationSchema.parse(data);
  return {
    orderNumber: o.order_number,
    pax: o.pax,
    priceCents: o.price_cents,
    status: o.status,
    fullName: o.full_name,
    email: o.email,
    phone: o.phone,
    address: o.delivery_address,
    postalCode: o.postal_code,
    unitNumber: o.unit_number,
    instructions: o.delivery_instructions,
  };
}

export async function submitChangeRequestInDb(input: {
  orderNumber: string;
  phone: string;
  message: string;
}) {
  const { data, error } = await publicClient().rpc("submit_change_request", {
    _order_number: input.orderNumber,
    _phone: input.phone,
    _message: input.message,
  });
  if (error) {
    console.error("submit_change_request failed", error.message);
    throw new Error("We couldn't send your request. Please try again.");
  }
  return data === true;
}
