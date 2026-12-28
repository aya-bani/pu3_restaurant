import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  addressIdSchema,
  linkAccountSchema,
  newAddressSchema,
  preferencesSchema,
  updateAddressSchema,
} from "./account";
import {
  addMyAddress,
  deleteMyAddress,
  linkMyAccount,
  loadMyAccount,
  saveMyPreferences,
  setMyDefaultAddress,
  updateMyAddress,
} from "./account-data.server";

// Signed-in customers only. Each function runs as the caller, so the database's row rules
// keep every customer to their own record, addresses and preferences.

export const getMyAccount = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const email = typeof context.claims.email === "string" ? context.claims.email : null;
    return loadMyAccount(context.supabase, email);
  });

export const linkMyCustomerAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => linkAccountSchema.parse(d))
  .handler(async ({ data, context }) => linkMyAccount(context.supabase, data.mobile));

export const addAddress = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => newAddressSchema.parse(d))
  .handler(async ({ data, context }) => addMyAddress(context.supabase, data));

export const updateAddress = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => updateAddressSchema.parse(d))
  .handler(async ({ data, context }) => updateMyAddress(context.supabase, data));

export const setDefaultAddress = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => addressIdSchema.parse(d))
  .handler(async ({ data, context }) => setMyDefaultAddress(context.supabase, data.id));

export const deleteAddress = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => addressIdSchema.parse(d))
  .handler(async ({ data, context }) => deleteMyAddress(context.supabase, data.id));

export const savePreferences = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => preferencesSchema.parse(d))
  .handler(async ({ data, context }) => saveMyPreferences(context.supabase, data));
