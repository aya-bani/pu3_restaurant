import { z } from "zod";

import { normaliseLookupPhone } from "./tingkat";

// Client-safe rules for customer accounts and saved addresses. The database repeats every
// check (constraints, RLS and triggers), so these exist for clear messages, not for safety.

const SG_MOBILE = /^[3689]\d{7}$/;

export const mobileSchema = z
  .string()
  .trim()
  .min(1, "Enter your mobile number")
  .max(20, "Enter a valid Singapore mobile number")
  .transform(normaliseLookupPhone)
  .pipe(z.string().regex(SG_MOBILE, "Enter a valid 8-digit Singapore mobile number"));

export const linkAccountSchema = z.object({ mobile: mobileSchema });
export type LinkAccountInput = z.input<typeof linkAccountSchema>;

/** "92720034" → "9272 0034". Anything else is returned as it is. */
export function formatSgPhone(phone: string | null | undefined): string {
  if (!phone) return "";
  return SG_MOBILE.test(phone) ? `${phone.slice(0, 4)} ${phone.slice(4)}` : phone;
}

/**
 * Turns whatever `ensure_my_customer` raised into a message a customer can act on, without
 * repeating database wording.
 */
export function linkErrorMessage(dbMessage: string | null | undefined): string {
  const m = (dbMessage ?? "").toLowerCase();
  if (m.includes("google sign-in is required")) {
    return "Please sign in with your Google account to set up your PU3 account.";
  }
  if (m.includes("not verified")) {
    return "Your Google email address isn't verified yet. Verify it with Google, then try again.";
  }
  if (m.includes("invalid phone")) return "Enter a valid 8-digit Singapore mobile number.";
  if (m.includes("not signed in")) return "Your session has ended. Please sign in again.";
  return "We couldn't set up your account just now. Please try again.";
}

export const ADDRESS_LABELS = ["Home", "Office", "Other"] as const;
export type AddressLabelChoice = (typeof ADDRESS_LABELS)[number];

const optionalText = (max: number, message: string) =>
  z
    .string()
    .trim()
    .max(max, message)
    .transform((v) => (v === "" ? null : v));

const optionalMobile = z
  .string()
  .trim()
  .max(20, "Enter a valid Singapore mobile number")
  .transform((v) => (v === "" ? "" : normaliseLookupPhone(v)))
  .pipe(
    z
      .string()
      .refine((v) => v === "" || SG_MOBILE.test(v), "Enter a valid 8-digit Singapore number"),
  )
  .transform((v) => (v === "" ? null : v));

/** Address fields as the customer types them; the output uses the saved shape. */
export const addressFieldsSchema = z.object({
  label: z
    .string()
    .trim()
    .min(1, "Give this address a name")
    .max(40, "Keep the name under 40 characters"),
  recipientName: optionalText(100, "Name is too long"),
  recipientPhone: optionalMobile,
  address: z
    .string()
    .trim()
    .min(1, "Enter the street address or block")
    .max(300, "Address is too long"),
  postalCode: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Enter a 6-digit postal code"),
  unitNumber: optionalText(20, "Unit number is too long"),
  instructions: optionalText(500, "Keep instructions under 500 characters"),
});
export type AddressFieldsInput = z.input<typeof addressFieldsSchema>;
export type AddressFields = z.output<typeof addressFieldsSchema>;

export const newAddressSchema = addressFieldsSchema.extend({ makeDefault: z.boolean() });
export const updateAddressSchema = addressFieldsSchema.extend({
  id: z.string().uuid(),
  makeDefault: z.boolean(),
});
export const addressIdSchema = z.object({ id: z.string().uuid() });

export const preferencesSchema = z.object({
  emailMarketing: z.boolean(),
  whatsappMarketing: z.boolean(),
});

export type SavedAddress = {
  id: string;
  label: string;
  recipientName: string | null;
  recipientPhone: string | null;
  address: string;
  postalCode: string;
  unitNumber: string | null;
  instructions: string | null;
  isDefault: boolean;
  createdAt: string;
};

export type MarketingPreferences = {
  emailMarketing: boolean;
  whatsappMarketing: boolean;
  updatedAt: string | null;
};

/** Both channels stay off until the customer turns one on. */
export const DEFAULT_PREFERENCES: MarketingPreferences = {
  emailMarketing: false,
  whatsappMarketing: false,
  updatedAt: null,
};

/** Default first, then oldest first, so the list does not jump around. */
export function sortAddresses(addresses: readonly SavedAddress[]): SavedAddress[] {
  return [...addresses].sort((a, b) => {
    if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
    return a.createdAt.localeCompare(b.createdAt);
  });
}

export function addressLines(a: Pick<SavedAddress, "address" | "unitNumber" | "postalCode">) {
  return {
    line1: a.unitNumber ? `${a.address}, ${a.unitNumber}` : a.address,
    line2: `Singapore ${a.postalCode}`,
  };
}

/** Splits a saved label into the chip to select and the custom name, for the edit form. */
export function labelChoiceFor(label: string): { choice: AddressLabelChoice; custom: string } {
  if (label === "Home" || label === "Office") return { choice: label, custom: "" };
  return { choice: "Other", custom: label === "Other" ? "" : label };
}

export function labelFromChoice(choice: AddressLabelChoice, custom: string): string {
  if (choice !== "Other") return choice;
  return custom.trim() || "Other";
}

/**
 * For a future delivery checkout: "Deliver to saved address" (preselecting the default)
 * or "Use another address".
 */
export type DeliveryAddressChoice = { kind: "saved"; addressId: string } | { kind: "other" };

export function defaultDeliveryChoice(addresses: readonly SavedAddress[]): DeliveryAddressChoice {
  const preferred = addresses.find((a) => a.isDefault) ?? addresses[0];
  return preferred ? { kind: "saved", addressId: preferred.id } : { kind: "other" };
}
