import { describe, expect, it } from "vitest";

import {
  addMyAddress,
  deleteMyAddress,
  linkMyAccount,
  loadMyAccount,
  saveMyPreferences,
  updateMyAddress,
} from "@/lib/account-data.server";
import { fail, fakeSupabase, ok } from "./fake-supabase";

const MINE = {
  customer_id: "cust-mine",
  full_name: "Aisha",
  email: "a@example.com",
  phone: "91234567",
};
const ADDRESS = {
  label: "Home",
  recipientName: null,
  recipientPhone: null,
  address: "Blk 1 Test Road",
  postalCode: "521123",
  unitNumber: "#08-45",
  instructions: null,
};

describe("customer account actions", () => {
  it("saves a new address against the caller's own customer id from the database", async () => {
    const { client, calls } = fakeSupabase({
      rpc: { get_my_customer: ok(MINE) },
      tables: { customer_addresses: ok({ id: "a1" }) },
    });
    // Even if extra fields reach the server, only the database's customer id is used.
    const sneaky = { ...ADDRESS, makeDefault: true, customer_id: "cust-someone-else" };
    expect(await addMyAddress(client, sneaky)).toEqual({ ok: true });
    const insert = calls.find((c) => c.name === "customer_addresses")?.ops[0];
    expect(insert?.method).toBe("insert");
    expect(insert?.args[0]).toMatchObject({ customer_id: "cust-mine", is_default: true });
  });

  it("refuses to add an address before the account is linked", async () => {
    const { client, calls } = fakeSupabase({ rpc: { get_my_customer: ok(null) } });
    expect(await addMyAddress(client, { ...ADDRESS, makeDefault: false })).toEqual({
      ok: false,
      message: "Please finish setting up your account first.",
    });
    expect(calls.some((c) => c.kind === "from")).toBe(false);
  });

  it("reports failure when an edit or delete touches no row (someone else's address)", async () => {
    const { client } = fakeSupabase({ tables: { customer_addresses: ok([]) } });
    expect((await updateMyAddress(client, { ...ADDRESS, id: "x", makeDefault: false })).ok).toBe(
      false,
    );
    expect((await deleteMyAddress(client, "x")).ok).toBe(false);
  });

  it("only sends is_default when the customer asks for it, never false", async () => {
    const { client, calls } = fakeSupabase({ tables: { customer_addresses: ok([{ id: "x" }]) } });
    await updateMyAddress(client, { ...ADDRESS, id: "x", makeDefault: false });
    await updateMyAddress(client, { ...ADDRESS, id: "x", makeDefault: true });
    const [first, second] = calls.map((c) => c.ops[0]?.args[0] as Record<string, unknown>);
    expect(first).not.toHaveProperty("is_default");
    expect(second).toMatchObject({ is_default: true });
  });

  it("shows unlinked accounts as unlinked without reading other tables", async () => {
    const { client, calls } = fakeSupabase({ rpc: { get_my_customer: ok(null) } });
    expect(await loadMyAccount(client, "a@example.com")).toEqual({
      linked: false,
      email: "a@example.com",
    });
    expect(calls.some((c) => c.kind === "from")).toBe(false);
  });

  it("treats a customer with no saved preferences as opted out of both", async () => {
    const { client } = fakeSupabase({
      rpc: { get_my_customer: ok(MINE) },
      tables: { customer_addresses: ok([]), customer_preferences: ok(null) },
    });
    const account = await loadMyAccount(client, null);
    expect(account.linked && account.preferences).toEqual({
      emailMarketing: false,
      whatsappMarketing: false,
      updatedAt: null,
    });
  });

  it("saves preferences for the caller's own customer id", async () => {
    const { client, calls } = fakeSupabase({
      rpc: { get_my_customer: ok(MINE) },
      tables: { customer_preferences: ok({ customer_id: "cust-mine" }) },
    });
    await saveMyPreferences(client, { emailMarketing: true, whatsappMarketing: false });
    const upsert = calls.find((c) => c.name === "customer_preferences")?.ops[0];
    expect(upsert).toEqual({
      method: "upsert",
      args: [
        {
          customer_id: "cust-mine",
          email_marketing_opt_in: true,
          whatsapp_marketing_opt_in: false,
        },
        { onConflict: "customer_id" },
      ],
    });
  });
});

describe("linking a Google login to a customer record", () => {
  it("passes the mobile number to ensure_my_customer and reports the outcome", async () => {
    const { client, calls } = fakeSupabase({
      rpc: { ensure_my_customer: ok({ ...MINE, result: "linked_existing" }) },
    });
    expect(await linkMyAccount(client, "91234567")).toEqual({
      ok: true,
      result: "linked_existing",
    });
    expect(calls[0]).toMatchObject({ args: { _mobile_number: "91234567" } });
  });

  it.each([
    [
      "Google sign-in is required",
      "Please sign in with your Google account to set up your PU3 account.",
    ],
    ["Invalid phone", "Enter a valid 8-digit Singapore mobile number."],
    [
      'duplicate key value violates unique constraint "customer_accounts_customer_id_key"',
      "We couldn't set up your account just now. Please try again.",
    ],
  ])("turns %j into a customer-friendly message", async (dbMessage, shown) => {
    const { client } = fakeSupabase({ rpc: { ensure_my_customer: fail(dbMessage, "42501") } });
    expect(await linkMyAccount(client, "91234567")).toEqual({ ok: false, message: shown });
  });
});
