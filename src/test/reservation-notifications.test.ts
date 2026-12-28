import { describe, expect, it, vi } from "vitest";

import { sendStaffEmail } from "@/lib/reservation-notification-email.server";
import {
  buildStaffEmail,
  type ReservationNotification,
  type StaffEmail,
  type StaffEmailSender,
} from "@/lib/reservation-notifications";
import {
  dispatchReservationNotifications,
  staffRecipient,
} from "@/lib/reservation-notifications.server";
import { fakeSupabase, ok } from "./fake-supabase";

const ID = "77777777-7777-4777-8777-777777777777";
const RES = "33333333-3333-4333-8333-333333333333";
const BASE = "https://pu3.example";
const INBOX = "ops@pu3.example";

const row = (event: ReservationNotification["event_type"], details: object = {}) => ({
  id: ID,
  reservation_id: RES,
  reservation_reference: "PU3R-ABCD2345",
  event_type: event,
  // Extra keys a row might carry must never reach the email.
  deposit_proof_path: `${RES}/proof-1.png`,
  details: {
    guest_name: "Aisha",
    reservation_date: "2026-12-18",
    start_time: "18:30:00",
    pax: 14,
    status: "DEPOSIT_SUBMITTED",
    deposit_status: "SUBMITTED",
    cancelled_at: null,
    cancellation_outcome: null,
    deposit_proof_path: `${RES}/proof-1.png`,
    ...details,
  },
});

const email = (event: ReservationNotification["event_type"], details: object = {}) =>
  buildStaffEmail(row(event, details) as unknown as ReservationNotification, BASE);

const text = (e: StaffEmail) => JSON.stringify(e);

describe("staff reservation emails", () => {
  it("a first deposit proof is labelled as submitted, with the booking and an Admin link", () => {
    const e = email("DEPOSIT_PROOF_SUBMITTED");
    expect(e.subject).toBe("Deposit proof submitted — PU3R-ABCD2345");
    expect(e.rows).toContainEqual({ label: "Customer", value: "Aisha" });
    expect(e.rows).toContainEqual({ label: "Time", value: "6:30 PM" });
    expect(e.rows).toContainEqual({ label: "Pax", value: "14" });
    expect(e.rows).toContainEqual({ label: "Submission", value: "First submission" });
    expect(e.adminUrl).toBe(`${BASE}/admin/reservations/${RES}`);
  });

  it("a replacement proof is labelled as re-submitted", () => {
    const e = email("DEPOSIT_PROOF_RESUBMITTED");
    expect(e.subject).toBe("Deposit proof re-submitted — PU3R-ABCD2345");
    expect(e.rows).toContainEqual({
      label: "Submission",
      value: "Re-submission (replacement proof)",
    });
  });

  it("no email contains the proof file's location or a storage link", () => {
    for (const event of [
      "DEPOSIT_PROOF_SUBMITTED",
      "DEPOSIT_PROOF_RESUBMITTED",
      "PENDING_REVIEW",
      "LARGE_PARTY_INQUIRY",
      "DEPOSIT_CANCELLATION",
    ] as const) {
      const body = text(email(event));
      expect(body).not.toContain("proof-1");
      expect(body).not.toContain("/storage/");
      expect(body).not.toContain("reservation-deposit-proofs");
    }
  });

  it("a 51+ pax request is clearly a large-party inquiry", () => {
    const e = email("LARGE_PARTY_INQUIRY", { pax: 60, status: "LARGE_PARTY_INQUIRY" });
    expect(e.subject).toBe("Large-party inquiry (60 pax) — PU3R-ABCD2345");
    expect(e.heading).toBe("Large-party inquiry");
  });

  it("a review request says why it needs review", () => {
    const e = email("PENDING_REVIEW", { pax: 30, status: "PENDING_REVIEW" });
    expect(e.rows).toContainEqual({
      label: "Why review",
      value: "Party of 26–50 guests needs staff approval",
    });
  });

  it("a cancellation after a deposit gives the time, outcome and follow-up", () => {
    const e = email("DEPOSIT_CANCELLATION", {
      status: "CANCELLED",
      cancelled_at: "2026-12-10T04:05:00Z",
      cancellation_outcome: "CREDIT_NOTE_ELIGIBLE",
    });
    const cancelled = e.rows.find((r) => r.label === "Cancelled at")?.value ?? "";
    expect(cancelled).toContain("10 Dec 2026");
    expect(cancelled).toContain("12:05");
    expect(e.rows.find((r) => r.label === "Staff follow-up")?.value).toContain("credit note");
    const unverified = email("DEPOSIT_CANCELLATION", {
      cancellation_outcome: "STAFF_REVIEW_REQUIRED",
    });
    expect(unverified.rows.find((r) => r.label === "Staff follow-up")?.value).toContain(
      "staff must review",
    );
  });
});

describe("sending staff reservation emails", () => {
  const claimed = (rows: object[]) => ({
    claim_reservation_notifications: ok(rows),
    record_reservation_notification_result: ok(true),
  });
  const results = (calls: { name: string; args?: unknown }[]) =>
    calls.filter((c) => c.name === "record_reservation_notification_result").map((c) => c.args);

  it("sends one email per recorded event and marks it sent", async () => {
    const { client, calls } = fakeSupabase({ rpc: claimed([row("DEPOSIT_PROOF_SUBMITTED")]) });
    const send = vi.fn<StaffEmailSender>(async () => ({ sent: true }));
    const tally = await dispatchReservationNotifications({
      admin: client,
      recipient: INBOX,
      baseUrl: BASE,
      send,
    });
    expect(tally).toEqual({ sent: 1, failed: 0 });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]?.[0]).toBe(INBOX);
    expect(send.mock.calls[0]?.[2]).toBe(`reservation-notification-${ID}`);
    expect(results(calls)).toEqual([{ _id: ID, _sent: true, _recipient: INBOX }]);
  });

  it("sends nothing when no event is waiting (a refresh or retry)", async () => {
    const { client, calls } = fakeSupabase({ rpc: claimed([]) });
    const send = vi.fn<StaffEmailSender>(async () => ({ sent: true }));
    await dispatchReservationNotifications({
      admin: client,
      recipient: INBOX,
      baseUrl: BASE,
      send,
    });
    expect(send).not.toHaveBeenCalled();
    expect(results(calls)).toEqual([]);
  });

  it("an email provider that throws is recorded as failed and never throws to the caller", async () => {
    const { client, calls } = fakeSupabase({ rpc: claimed([row("DEPOSIT_PROOF_RESUBMITTED")]) });
    const send = vi.fn<StaffEmailSender>(async () => {
      throw new Error("provider offline");
    });
    const tally = await dispatchReservationNotifications({
      admin: client,
      recipient: INBOX,
      baseUrl: BASE,
      send,
    });
    expect(tally).toEqual({ sent: 0, failed: 1 });
    expect(results(calls)).toEqual([
      { _id: ID, _sent: false, _recipient: INBOX, _failure_reason: "provider offline" },
    ]);
  });

  it("a database that cannot be reached does not throw either", async () => {
    const admin = {
      rpc: async () => {
        throw new Error("database offline");
      },
    } as never;
    await expect(
      dispatchReservationNotifications({ admin, recipient: INBOX, baseUrl: BASE, send: vi.fn() }),
    ).resolves.toEqual({ sent: 0, failed: 0 });
  });

  it("with no inbox set, nothing is sent and the reason is recorded", async () => {
    const { client, calls } = fakeSupabase({ rpc: claimed([row("PENDING_REVIEW")]) });
    const send = vi.fn<StaffEmailSender>(async () => ({ sent: true }));
    await dispatchReservationNotifications({ admin: client, recipient: null, baseUrl: BASE, send });
    expect(send).not.toHaveBeenCalled();
    expect(results(calls)).toEqual([
      {
        _id: ID,
        _sent: false,
        _failure_reason: "No staff notification inbox is set (RESERVATION_NOTIFY_EMAIL)",
      },
    ]);
  });

  it("the inbox comes only from a valid server-side setting", () => {
    expect(staffRecipient(" ops@pu3.example ")).toBe("ops@pu3.example");
    expect(staffRecipient(undefined)).toBeNull();
    expect(staffRecipient("not-an-email")).toBeNull();
  });

  it("until a sender domain exists, an attempt is reported as not sent", async () => {
    const result = await sendStaffEmail(INBOX, email("PENDING_REVIEW"), "k");
    expect(result.sent).toBe(false);
  });
});
