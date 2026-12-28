import { describe, expect, it } from "vitest";

import {
  cancelReservation,
  closedDatesInMonth,
  createReservation,
  lookupGuestReservation,
  submitDepositProof,
} from "@/lib/reservations.server";
import {
  approveReview,
  countReservationTodos,
  listReservations,
  loadReservationDetail,
  readDepositProof,
  rejectDeposit,
  verifyDeposit,
} from "@/lib/staff-reservations.server";
import type { AppSupabaseClient } from "@/lib/supabase-client-type";
import { fail, fakeSupabase, ok } from "./fake-supabase";

const ME = "11111111-1111-4111-8111-111111111111";
const RES = "33333333-3333-4333-8333-333333333333";
const REQ = "44444444-4444-4444-8444-444444444444";
const PROOF_PATH = "55555555-5555-4555-8555-555555555555/proof-1.png";

const view = (over: object = {}) => ({
  reservation_reference: "PU3R-ABCD2345",
  guest_name: "Aisha",
  reservation_date: "2026-12-10",
  start_time: "19:00:00",
  end_time: "20:30:00",
  pax: 4,
  status: "CONFIRMED",
  requires_deposit: false,
  deposit_amount_cents: 0,
  deposit_status: "NOT_REQUIRED",
  hold_expires_at: null,
  requires_preorder: true,
  preorder_status: "NOT_SUBMITTED",
  customer_notes: null,
  created_at: "2026-12-05T01:00:00Z",
  ...over,
});

const permissions = (held: string[]) => (args: unknown) =>
  ok(held.includes((args as { _permission: string })._permission));

describe("customer reservation calls", () => {
  it("a guest booking sends the guest's details; the database decides the rest", async () => {
    const { client, calls } = fakeSupabase({
      rpc: { create_reservation: ok({ created: true, duplicate: false, ...view() }) },
    });
    const r = await createReservation(client, {
      date: "2026-12-10",
      time: "19:00",
      pax: 4,
      notes: null,
      requestId: REQ,
      guest: { name: "Aisha", mobile: "90001111", email: "a@b.co" },
    });
    expect(r).toMatchObject({ ok: true, duplicate: false, reservation: { status: "CONFIRMED" } });
    expect(calls[0]!.args).toEqual({
      _reservation_date: "2026-12-10",
      _start_time: "19:00",
      _pax: 4,
      _request_id: REQ,
      _guest_name: "Aisha",
      _guest_email: "a@b.co",
      _guest_mobile: "90001111",
    });
  });

  it("a signed-in booking sends no contact details (the linked record is used)", async () => {
    const { client, calls } = fakeSupabase({
      rpc: { create_reservation: ok({ created: true, duplicate: false, ...view() }) },
    });
    await createReservation(client, {
      date: "2026-12-10",
      time: "19:00",
      pax: 4,
      notes: "Window seat",
      requestId: REQ,
      guest: null,
    });
    expect(Object.keys(calls[0]!.args as object).sort()).toEqual(
      ["_customer_notes", "_pax", "_request_id", "_reservation_date", "_start_time"].sort(),
    );
  });

  it("passes the database's refusal through in customer wording", async () => {
    const { client } = fakeSupabase({
      rpc: { create_reservation: ok({ created: false, reason: "no_capacity" }) },
    });
    const r = await createReservation(client, {
      date: "2026-12-10",
      time: "19:00",
      pax: 20,
      notes: null,
      requestId: REQ,
      guest: null,
    });
    expect(r).toEqual({
      ok: false,
      reason: "no_capacity",
      message: "We're fully booked at this time for 20 guests. Please try another time or date.",
    });
  });

  it("guest lookup shows a booking only when mobile AND email both match it", async () => {
    const both = fakeSupabase({ rpc: { lookup_reservation: ok(view()) } });
    const q = { reference: "PU3R-ABCD2345", mobile: "90001111", email: "a@b.co" };
    expect(await lookupGuestReservation(both.client, q)).toMatchObject({
      reference: "PU3R-ABCD2345",
    });
    expect(both.calls.map((c) => (c.args as { _contact: string })._contact).sort()).toEqual([
      "90001111",
      "a@b.co",
    ]);

    const onlyMobile = fakeSupabase({
      rpc: {
        lookup_reservation: (args) =>
          ok((args as { _contact: string })._contact === "90001111" ? view() : null),
      },
    });
    expect(await lookupGuestReservation(onlyMobile.client, q)).toBeNull();
  });

  it("a guest cancellation sends both contacts; the outcome comes from the database", async () => {
    const { client, calls } = fakeSupabase({
      rpc: {
        customer_cancel_reservation: ok({
          cancelled: true,
          ...view({ status: "CANCELLED", cancellation_financial_outcome: "NOT_APPLICABLE" }),
        }),
      },
    });
    const r = await cancelReservation(client, {
      reference: "PU3R-ABCD2345",
      reason: null,
      mobile: "90001111",
      email: "a@b.co",
    });
    expect(r).toMatchObject({ ok: true, reservation: { cancellationOutcome: "NOT_APPLICABLE" } });
    expect(calls[0]!.args).toEqual({
      _reference: "PU3R-ABCD2345",
      _guest_mobile: "90001111",
      _guest_email: "a@b.co",
    });
  });

  it("records a proof file with the optional typed reference", async () => {
    const { client, calls } = fakeSupabase({
      rpc: {
        submit_reservation_deposit_proof: ok({
          submitted: true,
          ...view({
            status: "DEPOSIT_SUBMITTED",
            requires_deposit: true,
            deposit_status: "SUBMITTED",
          }),
        }),
      },
    });
    const r = await submitDepositProof(client, {
      reference: "PU3R-ABCD2345",
      path: PROOF_PATH,
      transactionReference: "PAYNOW-1",
      contact: "90001111",
    });
    expect(r).toMatchObject({ ok: true, reservation: { status: "DEPOSIT_SUBMITTED" } });
    expect(calls[0]!.args).toEqual({
      _reference: "PU3R-ABCD2345",
      _proof_path: PROOF_PATH,
      _contact: "90001111",
      _proof_reference: "PAYNOW-1",
    });
  });

  it("finds closed dates through the public check and shows PU3's note", async () => {
    const { client, calls } = fakeSupabase({
      rpc: {
        check_reservation_availability: (args) => {
          const closed = (args as { _reservation_date: string })._reservation_date === "2026-12-15";
          return ok({
            available: !closed,
            reason: closed ? "online_booking_closed" : null,
            remaining_capacity: 50,
            requires_manual_review: false,
            requires_deposit: false,
            deposit_amount_cents: 0,
            requires_preorder: true,
            large_party_inquiry: false,
            note: closed ? "Private event" : null,
          });
        },
      },
    });
    const closed = await closedDatesInMonth(client, "2026-12", new Date("2026-12-05T02:00:00Z"));
    expect(closed).toEqual([{ date: "2026-12-15", note: "Private event" }]);
    // Only dates inside the booking window (5–31 December) are asked.
    expect(calls).toHaveLength(27);
  });
});

describe("Admin Reservations checks access on the server", () => {
  it("refuses the list without reservations.read or .manage and reads no tables", async () => {
    const { client, calls } = fakeSupabase({ rpc: { has_permission: permissions([]) } });
    expect(await listReservations(client, ME, "review")).toEqual({ allowed: false });
    expect(await loadReservationDetail(client, ME, RES)).toEqual({ allowed: false });
    expect(calls.some((c) => c.kind === "from")).toBe(false);
  });

  it("counts Operations Home queues only for reservation staff", async () => {
    const denied = fakeSupabase({ rpc: { has_permission: permissions(["audit.read"]) } });
    expect(await countReservationTodos(denied.client, ME)).toEqual({ allowed: false });
    expect(denied.calls.some((c) => c.kind === "from")).toBe(false);

    const { client, calls } = fakeSupabase({
      rpc: { has_permission: permissions(["reservations.read"]) },
      tables: {
        reservations: [
          ok([
            { status: "PENDING_REVIEW" },
            { status: "PENDING_REVIEW" },
            { status: "DEPOSIT_SUBMITTED" },
            { status: "LARGE_PARTY_INQUIRY" },
          ]),
          ok([{ id: "a" }]),
          ok([{ pax: 4 }, { pax: 12 }]),
        ],
      },
    });
    const now = new Date("2026-12-05T02:00:00Z");
    expect(await countReservationTodos(client, ME, now)).toEqual({
      allowed: true,
      review: 2,
      deposits: 1,
      large: 1,
      depositFollowUps: 1,
      todayBookings: 2,
      todayGuests: 16,
    });
    const followUps = calls.filter((c) => c.kind === "from")[1]!.ops;
    expect(followUps).toContainEqual({ method: "eq", args: ["status", "CANCELLED"] });
    expect(followUps).toContainEqual({
      method: "in",
      args: ["cancellation_financial_outcome", ["STAFF_REVIEW_REQUIRED", "CREDIT_NOTE_ELIGIBLE"]],
    });
    expect(followUps).toContainEqual({
      method: "gte",
      args: ["cancelled_at", "2026-11-28T02:00:00.000Z"],
    });
    const today = calls.filter((c) => c.kind === "from")[2]!.ops;
    expect(today).toContainEqual({ method: "eq", args: ["reservation_date", "2026-12-05"] });
  });

  it("stores lapsed holds as expired before staff read, never for someone without access", async () => {
    const denied = fakeSupabase({ rpc: { has_permission: permissions([]) } });
    await listReservations(denied.client, ME, "upcoming");
    expect(denied.calls.some((c) => c.name === "staff_refresh_reservation_holds")).toBe(false);

    const { client, calls } = fakeSupabase({
      rpc: { has_permission: permissions(["reservations.read"]) },
      tables: { reservations: ok([]) },
    });
    await listReservations(client, ME, "upcoming");
    const refresh = calls.findIndex((c) => c.name === "staff_refresh_reservation_holds");
    const read = calls.findIndex((c) => c.kind === "from");
    expect(refresh).toBeGreaterThan(-1);
    expect(refresh).toBeLessThan(read);
  });

  it("still lists reservations when the hold refresh fails", async () => {
    const { client } = fakeSupabase({
      rpc: {
        has_permission: permissions(["reservations.read"]),
        staff_refresh_reservation_holds: () => {
          throw new Error("down");
        },
      },
      tables: { reservations: ok([]) },
    });
    expect(await listReservations(client, ME, "upcoming")).toMatchObject({ allowed: true });
  });

  it("reservations.read can view but not manage", async () => {
    const { client } = fakeSupabase({
      rpc: { has_permission: permissions(["reservations.read"]) },
      tables: { reservations: ok([]) },
    });
    expect(await listReservations(client, ME, "review")).toEqual({
      allowed: true,
      canManage: false,
      reservations: [],
    });
  });

  it("refuses actions without reservations.manage before calling the database", async () => {
    const { client, calls } = fakeSupabase({
      rpc: { has_permission: permissions(["reservations.read"]) },
    });
    expect(await verifyDeposit(client, ME, RES)).toEqual({
      ok: false,
      message: "You don't have permission to manage reservations.",
    });
    expect(calls.some((c) => c.name.startsWith("staff_"))).toBe(false);
  });

  it("shows the database's capacity refusal when approving a lapsed request", async () => {
    const message =
      "Not enough capacity to approve this request: its 60-minute hold has lapsed and the seats were taken";
    const { client } = fakeSupabase({
      rpc: {
        has_permission: permissions(["reservations.manage"]),
        staff_approve_reservation_review: fail(message),
      },
    });
    expect(await approveReview(client, ME, RES, null)).toEqual({ ok: false, message });
  });

  it("treats a database permission refusal as no permission", async () => {
    const { client, calls } = fakeSupabase({
      rpc: {
        has_permission: permissions(["reservations.manage"]),
        staff_reject_reservation_deposit: fail("Not allowed", "42501"),
      },
    });
    expect(await rejectDeposit(client, ME, RES, "Blurry", true)).toEqual({
      ok: false,
      message: "You don't have permission to manage reservations.",
    });
    expect(calls.at(-1)!.args).toEqual({
      _reservation_id: RES,
      _reason: "Blurry",
      _allow_resubmission: true,
    });
  });

  it("returns proof bytes, never the storage path or a link", async () => {
    const { client } = fakeSupabase({
      rpc: { has_permission: permissions(["reservations.read"]) },
      tables: {
        reservations: ok({
          reservation_reference: "PU3R-ABCD2345",
          deposit_proof_path: PROOF_PATH,
          deposit_proof_content_type: "image/png",
        }),
      },
    });
    const downloads: string[] = [];
    const withStorage = Object.assign(client, {
      storage: {
        from: () => ({
          download: async (path: string) => {
            downloads.push(path);
            const data = {
              type: "image/png",
              arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
            };
            return { data, error: null };
          },
        }),
      },
    }) as AppSupabaseClient;
    const r = await readDepositProof(withStorage, ME, RES);
    expect(r).toEqual({
      ok: true,
      contentType: "image/png",
      fileName: "PU3R-ABCD2345-payment-proof.png",
      base64: "AQID",
    });
    expect(downloads).toEqual([PROOF_PATH]);
    expect(JSON.stringify(r)).not.toContain("55555555");
  });

  it("detail says whether there is a proof without sending its path", async () => {
    const { client } = fakeSupabase({
      rpc: { has_permission: permissions(["reservations.read"]) },
      tables: {
        reservations: ok({
          id: RES,
          ...view({
            status: "DEPOSIT_SUBMITTED",
            requires_deposit: true,
            deposit_status: "SUBMITTED",
          }),
          guest_email: "a@b.co",
          guest_mobile: "90001111",
          customer_id: null,
          review_hold_released_at: null,
          updated_at: "2026-12-05T01:00:00Z",
          internal_notes: null,
          deposit_proof_path: PROOF_PATH,
          deposit_proof_content_type: "image/png",
          deposit_proof_reference: null,
          deposit_submitted_at: "2026-12-05T01:05:00Z",
          deposit_verified_at: null,
          deposit_verified_by: null,
          reviewed_at: null,
          reviewed_by: null,
          review_reason: null,
          cancelled_at: null,
          cancelled_by: null,
          cancelled_by_customer: false,
          cancellation_reason: null,
          cancellation_financial_outcome: null,
          created_by: null,
        }),
      },
    });
    const r = await loadReservationDetail(client, ME, RES);
    expect(r).toMatchObject({
      allowed: true,
      reservation: { hasDepositProof: true, depositProofKind: "image", createdBy: "Guest" },
    });
    expect(JSON.stringify(r)).not.toContain(PROOF_PATH);
  });
});
