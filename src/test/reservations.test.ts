import { describe, expect, it } from "vitest";

import {
  addMonthsClamped,
  availabilityLevel,
  availabilitySchema,
  BOOKING_TIMES,
  bookingKind,
  bookingWindow,
  canCustomerCancel,
  DEPOSIT_PAYMENT,
  depositPaymentReference,
  cancellationPreview,
  effectiveStatus,
  formatCountdown,
  formatTime12,
  guestDetailsSchema,
  guestLookupSchema,
  guestProofSubmissionSchema,
  outcomeMessage,
  preorderMessage,
  proofContentType,
  proofFileProblem,
  reasonMessage,
  RECOMMENDED_TIMES,
  reviewHoldActive,
  sgDateString,
  toCustomerReservation,
  type CustomerReservation,
} from "@/lib/reservations";
import {
  approvalMessage,
  customerReservationUrl,
  staffDepositLabel,
  staffHoldState,
} from "@/lib/staff-reservations";

const NOW = Date.parse("2026-12-05T02:00:00Z"); // 10:00 AM in Singapore

const booking = (over: Partial<CustomerReservation> = {}): CustomerReservation => ({
  reference: "PU3R-ABCD2345",
  name: "Aisha",
  date: "2026-12-10",
  startTime: "19:00",
  endTime: "20:30",
  pax: 4,
  status: "CONFIRMED",
  requiresDeposit: false,
  depositAmountCents: 0,
  depositStatus: "NOT_REQUIRED",
  holdExpiresAt: null,
  requiresPreorder: true,
  customerNotes: null,
  createdAt: "2026-12-05T01:00:00Z",
  hasDepositProof: false,
  cancelledAt: null,
  cancellationOutcome: null,
  ...over,
});

describe("dates and times (display only)", () => {
  it("uses Singapore's date, not the device's", () => {
    expect(sgDateString(new Date("2026-12-05T17:30:00Z"))).toBe("2026-12-06");
  });

  it("opens three months ahead, clamped like Postgres", () => {
    expect(addMonthsClamped("2026-11-30", 3)).toBe("2027-02-28");
    expect(bookingWindow(new Date(NOW))).toEqual({ first: "2026-12-05", last: "2027-03-05" });
  });

  it("offers every 15 minutes from 10:30 AM to the 7:30 PM last booking", () => {
    expect(BOOKING_TIMES[0]).toBe("10:30");
    expect(BOOKING_TIMES.at(-1)).toBe("19:30");
    expect(BOOKING_TIMES).toHaveLength(37);
    expect(BOOKING_TIMES).toContain("18:15");
    for (const t of RECOMMENDED_TIMES) expect(BOOKING_TIMES).toContain(t);
    expect(RECOMMENDED_TIMES.map(formatTime12)).toEqual([
      "10:30 AM",
      "12:00 PM",
      "2:00 PM",
      "4:00 PM",
      "6:00 PM",
      "7:30 PM",
    ]);
  });
});

describe("availability answers", () => {
  const answer = (over: object) =>
    availabilitySchema.parse({
      available: true,
      reason: null,
      remaining_capacity: 50,
      requires_manual_review: false,
      requires_deposit: false,
      deposit_amount_cents: 0,
      requires_preorder: false,
      large_party_inquiry: false,
      note: null,
      ...over,
    });

  it("names the booking kind from the database's answer", () => {
    expect(bookingKind(answer({}))).toBe("instant");
    expect(bookingKind(answer({ requires_deposit: true }))).toBe("deposit");
    expect(bookingKind(answer({ requires_deposit: true, requires_manual_review: true }))).toBe(
      "review",
    );
    expect(bookingKind(answer({ requires_manual_review: true, large_party_inquiry: true }))).toBe(
      "inquiry",
    );
  });

  it("shows limited availability from the returned remaining seats", () => {
    expect(availabilityLevel(answer({ remaining_capacity: 40 }), 4)).toBe("available");
    expect(availabilityLevel(answer({ remaining_capacity: 12 }), 4)).toBe("limited");
    expect(availabilityLevel(answer({ available: false, reason: "no_capacity" }), 4)).toBe(
      "unavailable",
    );
  });

  it("words every refusal plainly, without other customers' details", () => {
    expect(reasonMessage("no_capacity", 4)).toBe(
      "We're fully booked at this time for 4 guests. Please try another time or date.",
    );
    expect(reasonMessage("needs_two_hours_notice")).toMatch(/2 hours' notice/);
    expect(reasonMessage("needs_one_day_notice")).toMatch(/one day ahead/);
    expect(reasonMessage("duplicate_request")).toMatch(/already have a booking request/);
    expect(reasonMessage("something_new")).toMatch(/couldn't check/);
  });
});

describe("evening preorder wording", () => {
  it("6:00 PM is optional, 6:15 PM or later required (as the database decides)", () => {
    expect(preorderMessage("18:00", false)).toBe("Food preorder is optional for 6:00 PM bookings.");
    expect(preorderMessage("18:15", true)).toMatch(/Food preorder will be required/);
    expect(preorderMessage("17:45", false)).toBeNull();
  });
});

describe("holds", () => {
  it("counts down from the backend expiry and reads as expired after it", () => {
    const hold = new Date(NOW + 61_000).toISOString();
    expect(formatCountdown(61_000)).toBe("1:01");
    const r = booking({ status: "AWAITING_DEPOSIT", holdExpiresAt: hold });
    expect(effectiveStatus(r, NOW)).toBe("AWAITING_DEPOSIT");
    expect(effectiveStatus(r, NOW + 61_000)).toBe("EXPIRED");
  });

  it("a review request stays pending after its 60-minute hold ends", () => {
    const r = booking({ status: "PENDING_REVIEW", holdExpiresAt: new Date(NOW - 1).toISOString() });
    expect(effectiveStatus(r, NOW)).toBe("PENDING_REVIEW");
    expect(reviewHoldActive(r, NOW)).toBe(false);
    expect(staffHoldState({ status: r.status, holdExpiresAt: r.holdExpiresAt }, NOW)).toEqual({
      held: false,
      label: "Hold lapsed — capacity re-checked on approval",
    });
    expect(
      staffDepositLabel({
        status: "PENDING_REVIEW",
        requiresDeposit: true,
        depositStatus: "PENDING",
      }),
    ).toBe("Due after approval");
  });
});

describe("cancellation", () => {
  it("is offered only for open bookings that haven't started", () => {
    expect(canCustomerCancel(booking(), NOW)).toBe(true);
    expect(canCustomerCancel(booking({ status: "CANCELLED" }), NOW)).toBe(false);
    expect(canCustomerCancel(booking({ date: "2026-12-04" }), NOW)).toBe(false);
  });

  it("previews each money outcome; the backend records the official one", () => {
    expect(cancellationPreview(booking(), NOW)).toMatch(/No deposit is involved/);
    expect(cancellationPreview(booking({ status: "DEPOSIT_SUBMITTED" }), NOW)).toMatch(
      /staff will review/,
    );
    const verified = booking({ depositStatus: "VERIFIED", requiresDeposit: true });
    expect(cancellationPreview(verified, NOW)).toMatch(/credit note/);
    expect(
      cancellationPreview({ ...verified, date: "2026-12-05", startTime: "19:00" }, NOW),
    ).toMatch(/forfeited/);
    expect(outcomeMessage("CREDIT_NOTE_ELIGIBLE")).toMatch(/No refund is made automatically/);
  });
});

describe("inputs", () => {
  it("a guest needs name, Singapore mobile and email", () => {
    expect(guestDetailsSchema.safeParse({ name: "", mobile: "", email: "" }).success).toBe(false);
    expect(
      guestDetailsSchema.parse({
        name: " Farah ",
        mobile: "+65 9000 1111",
        email: "F@Example.com",
      }),
    ).toEqual({ name: "Farah", mobile: "90001111", email: "f@example.com" });
  });

  it("lookup needs reference, mobile AND email", () => {
    expect(
      guestLookupSchema.safeParse({ reference: "pu3r-abcd2345", mobile: "90001111" }).success,
    ).toBe(false);
    expect(
      guestLookupSchema.parse({ reference: " pu3r-abcd2345 ", mobile: "90001111", email: "a@b.co" })
        .reference,
    ).toBe("PU3R-ABCD2345");
  });

  it("a deposit can't be submitted with a typed reference alone: a proof path is required", () => {
    const base = {
      reference: "PU3R-ABCD2345",
      contact: "90001111",
      transactionReference: "PAYNOW-1",
    };
    expect(guestProofSubmissionSchema.safeParse(base).success).toBe(false);
    expect(
      guestProofSubmissionSchema.safeParse({ ...base, path: "../../etc/passwd" }).success,
    ).toBe(false);
    expect(
      guestProofSubmissionSchema.safeParse({
        ...base,
        path: "3f2b1c9e-7a4d-4e1b-9c55-0a1b2c3d4e5f/proof-1.png",
      }).success,
    ).toBe(true);
  });

  it("checks proof files the same way storage does (types, 5 MB)", () => {
    expect(proofFileProblem(null)).toMatch(/choose/);
    expect(proofFileProblem({ name: "a.gif", type: "image/gif", size: 10 })).toMatch(/JPEG, PNG/);
    expect(proofFileProblem({ name: "a.png", type: "image/png", size: 6 * 1024 * 1024 })).toMatch(
      /5 MB/,
    );
    expect(proofFileProblem({ name: "a.pdf", type: "application/pdf", size: 1000 })).toBeNull();
    expect(proofContentType({ name: "IMG_1.HEIC", type: "" })).toBe("image/heic");
  });

  it("reads the customer view the database returns", () => {
    const r = toCustomerReservation({
      reservation_reference: "PU3R-ABCD2345",
      guest_name: "Aisha",
      reservation_date: "2026-12-10",
      start_time: "18:15",
      end_time: "19:45",
      pax: 12,
      status: "AWAITING_DEPOSIT",
      requires_deposit: true,
      deposit_amount_cents: 5000,
      deposit_status: "PENDING",
      hold_expires_at: "2026-12-05T02:15:00Z",
      requires_preorder: true,
      preorder_status: "NOT_SUBMITTED",
      customer_notes: null,
      created_at: "2026-12-05T02:00:00Z",
    });
    expect(r).toMatchObject({
      reference: "PU3R-ABCD2345",
      hasDepositProof: false,
      cancellationOutcome: null,
    });
  });
});

describe("deposit payment instructions", () => {
  it("uses PU3's published PayNow and OCBC details", () => {
    expect(DEPOSIT_PAYMENT).toEqual({
      paynowUen: "201226420H",
      paynowName: "PU3 Restaurant Pte. Ltd.",
      ocbcAccount: "647-098508-001",
    });
  });

  it("builds the payment reference from name and reservation date", () => {
    expect(depositPaymentReference("Sarah Tan", "2026-12-18")).toBe("Sarah Tan 18 Dec");
    expect(depositPaymentReference("  Nur   Aisyah ", "2027-01-05")).toBe("Nur Aisyah 5 Jan");
  });
});

describe("approval message for staff to send", () => {
  const request = {
    name: "Farah Lim",
    reference: "PU3R-REVW2345",
    date: "2026-12-18",
    startTime: "19:00",
    pax: 30,
    isLinkedCustomer: false,
    mobile: "91234567",
    email: "farah@example.com",
  };

  it("uses the booking's real details", () => {
    const m = approvalMessage(request, "https://pu3.example");
    expect(m).toContain(
      "Hi Farah Lim, your PU3 Restaurant reservation request PU3R-REVW2345 for Friday, 18 December 2026 at 7:00 PM for 30 guests has been approved.",
    );
    expect(m).toContain("A $50 deposit is required to confirm your reservation.");
    expect(m).toContain("your table will be held for 15 minutes");
    expect(m).toContain("https://pu3.example/reservation?ref=PU3R-REVW2345");
  });

  it("never puts contact details or sign-in data in the link", () => {
    for (const linked of [false, true]) {
      const url = customerReservationUrl(
        { ...request, isLinkedCustomer: linked },
        "https://pu3.example/",
      );
      expect(url).not.toMatch(/91234567|farah|example\.com\/.*@|token|access|mobile|email/i);
      expect(url).toBe(
        linked
          ? "https://pu3.example/account"
          : "https://pu3.example/reservation?ref=PU3R-REVW2345",
      );
    }
    const m = approvalMessage(request, "https://pu3.example");
    expect(m).not.toContain("91234567");
    expect(m).not.toContain("farah@example.com");
  });
});
