import { z } from "zod";

import {
  DEFAULT_PREFERENCES,
  linkErrorMessage,
  type AddressFields,
  type MarketingPreferences,
  type SavedAddress,
} from "./account";
import type { AppSupabaseClient } from "./supabase-client-type";

// Customer account actions. Every call runs as the signed-in customer, so row-level security
// decides what they can read or change. The customer id always comes from the database
// (`get_my_customer`), never from the browser.

const myCustomerSchema = z.object({
  customer_id: z.string(),
  full_name: z.string(),
  email: z.string(),
  phone: z.string(),
});

const linkedSchema = myCustomerSchema.extend({
  result: z.enum(["already_linked", "linked_existing", "created"]),
});

export type MyCustomer = { customerId: string; fullName: string; email: string; phone: string };

export type MyAccount =
  | { linked: false; email: string | null }
  | {
      linked: true;
      customer: MyCustomer;
      addresses: SavedAddress[];
      preferences: MarketingPreferences;
    };

export type ActionResult = { ok: true } | { ok: false; message: string };

const ADDRESS_COLUMNS =
  "id, label, recipient_name, recipient_phone, address, postal_code, unit_number, delivery_instructions, is_default, created_at";

type AddressRow = {
  id: string;
  label: string;
  recipient_name: string | null;
  recipient_phone: string | null;
  address: string;
  postal_code: string;
  unit_number: string | null;
  delivery_instructions: string | null;
  is_default: boolean;
  created_at: string;
};

export function toSavedAddress(r: AddressRow): SavedAddress {
  return {
    id: r.id,
    label: r.label,
    recipientName: r.recipient_name,
    recipientPhone: r.recipient_phone,
    address: r.address,
    postalCode: r.postal_code,
    unitNumber: r.unit_number,
    instructions: r.delivery_instructions,
    isDefault: r.is_default,
    createdAt: r.created_at,
  };
}

function toAddressColumns(f: AddressFields) {
  return {
    label: f.label,
    recipient_name: f.recipientName,
    recipient_phone: f.recipientPhone,
    address: f.address,
    postal_code: f.postalCode,
    unit_number: f.unitNumber,
    delivery_instructions: f.instructions,
  };
}

export async function loadMyCustomer(supabase: AppSupabaseClient): Promise<MyCustomer | null> {
  const { data, error } = await supabase.rpc("get_my_customer");
  if (error) {
    console.error("get_my_customer failed", error.code, error.message);
    throw new Error("We couldn't load your account.");
  }
  if (data == null) return null;
  const c = myCustomerSchema.parse(data);
  return { customerId: c.customer_id, fullName: c.full_name, email: c.email, phone: c.phone };
}

export async function loadMyAccount(
  supabase: AppSupabaseClient,
  claimedEmail: string | null,
): Promise<MyAccount> {
  const customer = await loadMyCustomer(supabase);
  if (!customer) return { linked: false, email: claimedEmail };

  const [addressesRes, prefsRes] = await Promise.all([
    supabase
      .from("customer_addresses")
      .select(ADDRESS_COLUMNS)
      .eq("customer_id", customer.customerId)
      .order("created_at", { ascending: true }),
    supabase
      .from("customer_preferences")
      .select("email_marketing_opt_in, whatsapp_marketing_opt_in, marketing_consent_updated_at")
      .eq("customer_id", customer.customerId)
      .maybeSingle(),
  ]);
  if (addressesRes.error || prefsRes.error) {
    console.error("account load failed", addressesRes.error?.message, prefsRes.error?.message);
    throw new Error("We couldn't load your account.");
  }

  const p = prefsRes.data;
  return {
    linked: true,
    customer,
    addresses: addressesRes.data.map(toSavedAddress),
    preferences: p
      ? {
          emailMarketing: p.email_marketing_opt_in,
          whatsappMarketing: p.whatsapp_marketing_opt_in,
          updatedAt: p.marketing_consent_updated_at,
        }
      : DEFAULT_PREFERENCES,
  };
}

export async function linkMyAccount(
  supabase: AppSupabaseClient,
  mobile: string,
): Promise<
  | { ok: true; result: "already_linked" | "linked_existing" | "created" }
  | {
      ok: false;
      message: string;
    }
> {
  const { data, error } = await supabase.rpc("ensure_my_customer", { _mobile_number: mobile });
  if (error) {
    // Logged for staff; the customer sees a plain message only.
    console.error("ensure_my_customer failed", error.code, error.message);
    return { ok: false, message: linkErrorMessage(error.message) };
  }
  const parsed = linkedSchema.safeParse(data);
  if (!parsed.success) {
    console.error("ensure_my_customer returned an unexpected shape");
    return { ok: false, message: linkErrorMessage(null) };
  }
  return { ok: true, result: parsed.data.result };
}

const SAVE_FAILED = "We couldn't save this address. Please check the details and try again.";
const NOT_LINKED = "Please finish setting up your account first.";

export async function addMyAddress(
  supabase: AppSupabaseClient,
  input: AddressFields & { makeDefault: boolean },
): Promise<ActionResult> {
  const customer = await loadMyCustomer(supabase);
  if (!customer) return { ok: false, message: NOT_LINKED };
  const { error } = await supabase
    .from("customer_addresses")
    .insert({
      customer_id: customer.customerId,
      ...toAddressColumns(input),
      is_default: input.makeDefault,
    })
    .select("id")
    .single();
  if (error) {
    console.error("add address failed", error.code, error.message);
    return { ok: false, message: SAVE_FAILED };
  }
  return { ok: true };
}

/** Row-level security limits these to the caller's own addresses; 0 rows means not theirs. */
export async function updateMyAddress(
  supabase: AppSupabaseClient,
  input: AddressFields & { id: string; makeDefault: boolean },
): Promise<ActionResult> {
  // Clearing the default is ignored by the database; a default only moves to another address.
  const columns = input.makeDefault
    ? { ...toAddressColumns(input), is_default: true }
    : toAddressColumns(input);
  const { data, error } = await supabase
    .from("customer_addresses")
    .update(columns)
    .eq("id", input.id)
    .select("id");
  if (error || data.length === 0) {
    if (error) console.error("update address failed", error.code, error.message);
    return { ok: false, message: SAVE_FAILED };
  }
  return { ok: true };
}

export async function setMyDefaultAddress(
  supabase: AppSupabaseClient,
  id: string,
): Promise<ActionResult> {
  const { data, error } = await supabase
    .from("customer_addresses")
    .update({ is_default: true })
    .eq("id", id)
    .select("id");
  if (error || data.length === 0) {
    if (error) console.error("set default address failed", error.code, error.message);
    return { ok: false, message: "We couldn't change your default address. Please try again." };
  }
  return { ok: true };
}

export async function deleteMyAddress(
  supabase: AppSupabaseClient,
  id: string,
): Promise<ActionResult> {
  const { data, error } = await supabase
    .from("customer_addresses")
    .delete()
    .eq("id", id)
    .select("id");
  if (error || data.length === 0) {
    if (error) console.error("delete address failed", error.code, error.message);
    return { ok: false, message: "We couldn't delete this address. Please try again." };
  }
  return { ok: true };
}

export async function saveMyPreferences(
  supabase: AppSupabaseClient,
  input: { emailMarketing: boolean; whatsappMarketing: boolean },
): Promise<ActionResult> {
  const customer = await loadMyCustomer(supabase);
  if (!customer) return { ok: false, message: NOT_LINKED };
  const { error } = await supabase
    .from("customer_preferences")
    .upsert(
      {
        customer_id: customer.customerId,
        email_marketing_opt_in: input.emailMarketing,
        whatsapp_marketing_opt_in: input.whatsappMarketing,
      },
      { onConflict: "customer_id" },
    )
    .select("customer_id")
    .single();
  if (error) {
    console.error("save preferences failed", error.code, error.message);
    return { ok: false, message: "We couldn't save your preferences. Please try again." };
  }
  return { ok: true };
}
