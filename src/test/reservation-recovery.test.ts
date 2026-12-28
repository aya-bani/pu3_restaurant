import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: {} }));

import {
  referenceFromUrl,
  rememberBooking,
  rememberedBooking,
} from "@/components/reservations/remembered-booking";
import {
  rememberAfterSignIn,
  rememberReservationAfterSignIn,
  takeAfterSignIn,
} from "@/lib/after-sign-in";
import { toCustomerReservation } from "@/lib/reservations";
import { issueMyDepositProofUpload } from "@/lib/reservation-proof.server";
import {
  cancelMyListedReservation,
  listedBookingContact,
  loadMyReservations,
  submitMyListedDepositProof,
} from "@/lib/reservations.server";
import { fail, fakeSupabase, ok, type Call } from "./fake-supabase";

// A guest booking made before signing in shows in My account when the database lists it for
// the account (its email matches the confirmed account email AND its mobile matches the
// profile, 0012). Acting on it repeats the same guest-safe database function with the
// account's confirmed email and profile mobile — never details from the browser.

const REF = "PU3R-ABCD2345";
const PATH = "55555555-5555-4555-8555-555555555555/proof-1.png";
const ACCOUNT_EMAIL = "farah@example.com";
const PROFILE = { customer_id: "c1", full_name: "Farah", email: ACCOUNT_EMAIL, phone: "93334444" };

const HOLD = new Date(Date.now() + 10 * 60_000).toISOString();

const view = (over: object = {}) => ({
  reservation_reference: REF,
  guest_name: "Farah",
  reservation_date: "2027-01-10",
  start_time: "12:00:00",
  end_time: "13:30:00",
  pax: 12,
  status: "AWAITING_DEPOSIT",
  requires_deposit: true,
  deposit_amount_cents: 5000,
  deposit_status: "PENDING",
  hold_expires_at: HOLD,
  requires_preorder: false,
  preorder_status: "NOT_SUBMITTED",
  customer_notes: null,
  created_at: "2026-12-05T01:00:00Z",
  ...over,
});

/**
 * Stands in for the database. `listed` is what `get_my_reservations` returns for the caller;
 * `guestRow` is the stored guest booking (unlinked), matched the way 0007 does.
 */
function database(opts: {
  listed: boolean;
  linked?: boolean;
  guestRow?: { mobile: string; email: string };
  profile?: object | null;
  uploadRefusal?: string;
}) {
  const row = opts.guestRow ?? { mobile: "93334444", email: ACCOUNT_EMAIL };
  const contactMatches = (c: unknown) =>
    typeof c === "string" && (c === row.mobile || c.toLowerCase() === row.email);
  return fakeSupabase({
    rpc: {
      get_my_reservations: ok(opts.listed ? [view()] : []),
      get_my_customer: ok(opts.profile === undefined ? PROFILE : opts.profile),
      customer_cancel_reservation: (a) => {
        const args = a as { _guest_mobile?: string; _guest_email?: string };
        const guestOk = args._guest_mobile === row.mobile && args._guest_email === row.email;
        return ok(
          opts.linked || guestOk
            ? { cancelled: true, ...view({ status: "CANCELLED" }) }
            : { cancelled: false },
        );
      },
      request_reservation_deposit_upload: (a) => {
        const args = a as { _contact?: string };
        if (opts.uploadRefusal) return ok({ allowed: false, reason: opts.uploadRefusal });
        return ok(
          opts.linked || contactMatches(args._contact)
            ? { allowed: true, path: PATH }
            : { allowed: false, reason: "not_available" },
        );
      },
      submit_reservation_deposit_proof: (a) => {
        const args = a as { _contact?: string };
        return ok(
          opts.linked || contactMatches(args._contact)
            ? { submitted: true, ...view({ status: "DEPOSIT_SUBMITTED" }) }
            : { submitted: false },
        );
      },
    },
  });
}

const confirmed = (email: string | null = ACCOUNT_EMAIL) => vi.fn(async () => email);
const callsTo = (calls: Call[], name: string) => calls.filter((c) => c.name === name);

describe("acting on a booking listed in My account", () => {
  it("lists the recovered booking like any other reservation", async () => {
    const { client } = database({ listed: true });
    const list = await loadMyReservations(client);
    expect(list.map((r) => r.reference)).toEqual([REF]);
    expect(list[0]).toEqual(toCustomerReservation(view()));
  });

  it("a linked booking cancels on the account alone, with no guest details sent", async () => {
    const { client, calls } = database({ listed: true, linked: true });
    const email = confirmed();
    const r = await cancelMyListedReservation(client, email, { reference: REF, reason: null });
    expect(r.ok).toBe(true);
    const cancels = callsTo(calls, "customer_cancel_reservation");
    expect(cancels).toHaveLength(1);
    expect(cancels[0]!.args).toEqual({ _reference: REF });
    expect(email).not.toHaveBeenCalled();
  });

  it("a recovered booking cancels with the confirmed account email and the profile mobile", async () => {
    const { client, calls } = database({ listed: true });
    const r = await cancelMyListedReservation(client, confirmed(), {
      reference: REF,
      reason: "Plans changed",
    });
    expect(r).toMatchObject({ ok: true, reservation: { status: "CANCELLED" } });
    const cancels = callsTo(calls, "customer_cancel_reservation");
    expect(cancels).toHaveLength(2);
    expect(cancels[1]!.args).toEqual({
      _reference: REF,
      _guest_mobile: "93334444",
      _guest_email: ACCOUNT_EMAIL,
      _reason: "Plans changed",
    });
    // Never attached to the account: no other write is made.
    expect(calls.map((c) => c.name)).not.toContain("ensure_my_customer");
    expect(calls.filter((c) => c.kind === "from")).toHaveLength(0);
  });

  it("a recovered booking's proof upload link and proof use the same account identity", async () => {
    const { client, calls } = database({ listed: true });
    const sign = vi.fn(async () => "token-1");
    const ticket = await issueMyDepositProofUpload(client, sign, confirmed(), {
      reference: REF,
      contentType: "image/png",
    });
    expect(ticket).toEqual({ allowed: true, path: PATH, token: "token-1" });
    expect(sign).toHaveBeenCalledExactlyOnceWith(PATH);
    const uploads = callsTo(calls, "request_reservation_deposit_upload");
    expect(uploads[0]!.args).toEqual({ _reference: REF, _content_type: "image/png" });
    expect(uploads[1]!.args).toEqual({
      _reference: REF,
      _content_type: "image/png",
      _contact: ACCOUNT_EMAIL,
    });

    const proof = await submitMyListedDepositProof(client, confirmed(), {
      reference: REF,
      path: PATH,
      transactionReference: "TXN-1",
    });
    expect(proof).toMatchObject({ ok: true, reservation: { status: "DEPOSIT_SUBMITTED" } });
    expect(callsTo(calls, "submit_reservation_deposit_proof")[1]!.args).toEqual({
      _reference: REF,
      _proof_path: PATH,
      _contact: ACCOUNT_EMAIL,
      _proof_reference: "TXN-1",
    });
  });

  it("a linked booking's upload asks once, on the account alone", async () => {
    const { client, calls } = database({ listed: true, linked: true });
    const email = confirmed();
    const sign = vi.fn(async () => "t");
    await issueMyDepositProofUpload(client, sign, email, {
      reference: REF,
      contentType: "image/png",
    });
    expect(callsTo(calls, "request_reservation_deposit_upload")).toHaveLength(1);
    expect(email).not.toHaveBeenCalled();
  });

  // The database lists a guest booking only when email AND mobile both match, so an unrelated
  // account, an email-only match and a mobile-only match all arrive here as "not listed".
  it.each([
    ["an unrelated account", { mobile: "90001111", email: "someone@else.co" }],
    ["an email-only match", { mobile: "90001111", email: ACCOUNT_EMAIL }],
    ["a mobile-only match", { mobile: "93334444", email: "someone@else.co" }],
  ])("%s cannot cancel, upload or submit proof", async (_label, guestRow) => {
    const { client, calls } = database({ listed: false, guestRow });
    const cancel = await cancelMyListedReservation(client, confirmed(), {
      reference: REF,
      reason: null,
    });
    expect(cancel.ok).toBe(false);
    const sign = vi.fn(async () => "t");
    const ticket = await issueMyDepositProofUpload(client, sign, confirmed(), {
      reference: REF,
      contentType: "image/png",
    });
    expect(ticket).toEqual({ allowed: false, reason: "not_available" });
    expect(sign).not.toHaveBeenCalled();
    const proof = await submitMyListedDepositProof(client, confirmed(), {
      reference: REF,
      path: PATH,
      transactionReference: null,
    });
    expect(proof.ok).toBe(false);
    // Only the account-only attempt ran; no guest details were ever sent.
    for (const name of [
      "customer_cancel_reservation",
      "request_reservation_deposit_upload",
      "submit_reservation_deposit_proof",
    ]) {
      expect(callsTo(calls, name)).toHaveLength(1);
      const args = callsTo(calls, name)[0]!.args as Record<string, unknown>;
      expect(args).not.toHaveProperty("_contact");
      expect(args).not.toHaveProperty("_guest_email");
      expect(args).not.toHaveProperty("_guest_mobile");
    }
  });

  it("refuses when the account email isn't confirmed or the profile has no mobile", async () => {
    const unconfirmed = database({ listed: true });
    expect(await listedBookingContact(unconfirmed.client, REF, confirmed(null))).toBeNull();
    const noProfile = database({ listed: true, profile: null });
    expect(await listedBookingContact(noProfile.client, REF, confirmed())).toBeNull();
    const r = await cancelMyListedReservation(unconfirmed.client, confirmed(null), {
      reference: REF,
      reason: null,
    });
    expect(r.ok).toBe(false);
    expect(callsTo(unconfirmed.calls, "customer_cancel_reservation")).toHaveLength(1);
  });

  it("matches the listed reference case-insensitively, and a failed list load acts on nothing", async () => {
    const listed = database({ listed: true });
    expect(await listedBookingContact(listed.client, " pu3r-abcd2345 ", confirmed())).toEqual({
      email: ACCOUNT_EMAIL,
      mobile: "93334444",
    });
    const broken = fakeSupabase({
      rpc: { get_my_reservations: fail("boom"), get_my_customer: ok(PROFILE) },
    });
    await expect(listedBookingContact(broken.client, REF, confirmed())).rejects.toThrow();
  });

  it("file refusals other than an unavailable booking are final (no second attempt)", async () => {
    const { client, calls } = database({ listed: true, uploadRefusal: "too_many_files" });
    const ticket = await issueMyDepositProofUpload(client, vi.fn(), confirmed(), {
      reference: REF,
      contentType: "image/png",
    });
    expect(ticket).toEqual({ allowed: false, reason: "too_many_files" });
    expect(callsTo(calls, "request_reservation_deposit_upload")).toHaveLength(1);
    expect(callsTo(calls, "get_my_reservations")).toHaveLength(0);
  });
});

describe("a booking's own page and the way back from sign-in", () => {
  afterEach(() => window.sessionStorage.clear());

  it("returns to the same booking's page after sign-in, keeping only the reference", () => {
    rememberReservationAfterSignIn("pu3r-abcd2345");
    expect(window.sessionStorage.getItem("pu3:after-sign-in")).toBe(
      "/reservation?ref=PU3R-ABCD2345",
    );
    expect(takeAfterSignIn()).toEqual({ to: "/reservation", search: { ref: REF } });
    // Read once: a later sign-in goes to My account.
    expect(takeAfterSignIn()).toEqual({ to: "/account" });
  });

  it("never follows a tampered destination", () => {
    for (const bad of [
      "/reservation?ref=PU3R-AB&next=//evil.example",
      "//evil.example",
      "/reservation?ref=<script>",
      "https://evil.example/reservation?ref=PU3R-ABCD2345",
    ]) {
      window.sessionStorage.setItem("pu3:after-sign-in", bad);
      expect(takeAfterSignIn()).toEqual({ to: "/account" });
    }
    rememberReservationAfterSignIn("not a reference");
    expect(window.sessionStorage.getItem("pu3:after-sign-in")).toBeNull();
  });

  it("still returns to /reserve and /order-food", () => {
    rememberAfterSignIn("/reserve");
    expect(takeAfterSignIn()).toEqual({ to: "/reserve" });
    rememberAfterSignIn("/order-food");
    expect(takeAfterSignIn()).toEqual({ to: "/order-food" });
  });

  it("accepts only booking references from the address bar", () => {
    expect(referenceFromUrl(" pu3r-abcd2345 ")).toBe(REF);
    expect(referenceFromUrl("PU3R-")).toBeUndefined();
    expect(referenceFromUrl("anything")).toBeUndefined();
    expect(referenceFromUrl(undefined)).toBeUndefined();
  });

  it("a booking is handed to its page in memory only, never in storage", () => {
    const reservation = toCustomerReservation(view());
    rememberBooking({
      reservation,
      access: { kind: "guest", mobile: "93334444", email: ACCOUNT_EMAIL },
      justCreated: true,
    });
    expect(rememberedBooking(REF)?.justCreated).toBe(true);
    expect(rememberedBooking("PU3R-OTHER123")).toBeUndefined();
    expect(JSON.stringify({ ...window.sessionStorage })).not.toContain("93334444");
    expect(JSON.stringify({ ...window.localStorage })).not.toContain("93334444");
  });
});
