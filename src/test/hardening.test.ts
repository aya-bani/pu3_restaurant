import { afterEach, describe, expect, it } from "vitest";

import { rememberFoodOrderAfterSignIn, takeAfterSignIn } from "@/lib/after-sign-in";
import { foodReferenceFromUrl } from "@/lib/food-orders";
import { cateringQueueItems } from "@/lib/operations";
import {
  cancellationPreview,
  depositPhrase,
  outcomeMessage,
  type CustomerReservation,
} from "@/lib/reservations";
import {
  computeCateringCounts,
  inView,
  isOverpaid,
  needsRepriceWarning,
  paymentPosition,
  type StaffCateringOrder,
} from "@/lib/staff-catering";
import { rememberStaffReturn, safeAdminPath, takeStaffReturn } from "@/lib/staff-return";
import { submissionIdFor } from "@/lib/submission-id";

const order = (over: Partial<StaffCateringOrder> = {}): StaffCateringOrder => ({
  id: "a",
  reference: "PU3C-AAAAAAAA",
  status: "PENDING_REVIEW",
  priority: "STANDARD",
  paymentStatus: "NOT_DUE",
  paymentTerms: "DEPOSIT_50",
  logisticsAttention: false,
  paymentAttention: false,
  contactName: "Aini",
  contactEmail: "a@example.com",
  contactMobile: "91234567",
  companyName: null,
  corporate: false,
  eventDate: "2027-03-10",
  serveTime: "12:00",
  collectionTime: "16:00",
  collectionNextDay: false,
  packageName: "Buffet",
  pax: 60,
  totalCents: 130_000,
  depositDueCents: 65_000,
  paidCents: 0,
  balanceDueOn: "2027-03-03",
  paymentDueOn: null,
  xeroInvoiceNumber: null,
  xeroInvoiceTotalCents: null,
  invoiceRecorded: false,
  invoiceNeedsUpdate: false,
  isLinkedCustomer: false,
  createdAt: "2027-02-01T00:00:00Z",
  updatedAt: "2027-02-01T00:00:00Z",
  ...over,
});

afterEach(() => window.sessionStorage.clear());

describe("admin return after staff sign-in", () => {
  const ID = "11111111-1111-4111-8111-111111111111";
  it.each([`/admin/catering/${ID}`, `/admin/orders/${ID}`, "/admin/catering?view=balances"])(
    "returns to %s",
    (path) => {
      rememberStaffReturn(path);
      expect(takeStaffReturn()).toBe(path);
      // Read once.
      expect(takeStaffReturn()).toBe("/admin");
    },
  );
  it("returns to /admin when nothing (or /admin itself) was saved", () => {
    expect(takeStaffReturn()).toBe("/admin");
    rememberStaffReturn("/admin");
    expect(takeStaffReturn()).toBe("/admin");
    expect(safeAdminPath("/admin")).toBe("/admin");
  });
  it("refuses external, protocol-relative and non-admin destinations", () => {
    for (const bad of [
      "https://evil.example/admin",
      "//evil.example/admin",
      "/admin//evil.example",
      "/adminx",
      "/account",
      "/admin/../sign-in",
      "/admin/catering?next=https://evil.example",
      "/admin\\evil",
      "javascript:alert(1)",
      "",
    ]) {
      expect(safeAdminPath(bad)).toBeNull();
      rememberStaffReturn(bad);
      expect(window.sessionStorage.getItem("pu3:after-staff-sign-in")).toBeNull();
      window.sessionStorage.setItem("pu3:after-staff-sign-in", bad);
      expect(takeStaffReturn()).toBe("/admin");
    }
  });
});

describe("food order page and its sign-in return", () => {
  it("accepts only food references from the address bar", () => {
    expect(foodReferenceFromUrl("pu3d-abcd2345")).toBe("PU3D-ABCD2345");
    expect(foodReferenceFromUrl("PU3T-ABCD2345")).toBe("PU3T-ABCD2345");
    expect(foodReferenceFromUrl("PU3C-ABCD2345")).toBeUndefined();
    expect(foodReferenceFromUrl("PU3D-ABCD2345&x=1")).toBeUndefined();
  });
  it("returns to the same order after sign-in, keeping only the reference", () => {
    rememberFoodOrderAfterSignIn("pu3d-abcd2345");
    expect(window.sessionStorage.getItem("pu3:after-sign-in")).toBe(
      "/food-order?ref=PU3D-ABCD2345",
    );
    expect(takeAfterSignIn()).toEqual({ to: "/food-order", search: { ref: "PU3D-ABCD2345" } });
    rememberFoodOrderAfterSignIn("not a ref");
    expect(window.sessionStorage.getItem("pu3:after-sign-in")).toBeNull();
    window.sessionStorage.setItem("pu3:after-sign-in", "/food-order?ref=PU3D-ABCD2345&mobile=9");
    expect(takeAfterSignIn()).toEqual({ to: "/account" });
  });
});

describe("catering submission ids", () => {
  let n = 0;
  const make = () => `id-${++n}`;
  const base = {
    guest: true,
    request: {
      package_code: "A",
      pax: 60,
      selections: [{ course_id: "c1", option_ids: ["o1"] }],
      contact_email: "a@example.com",
      contact_mobile: "91234567",
      customer_notes: null,
    },
  };
  const withReq = (over: Record<string, unknown>) => ({
    ...base,
    request: { ...base.request, ...over },
  });

  it("keeps the id for the same payload, so a retry is de-duplicated", () => {
    const first = submissionIdFor(null, base, make);
    expect(submissionIdFor(first, structuredClone(base), make)).toBe(first);
  });
  it("keeps the id for an unchanged retry after a network error, whatever the key order", () => {
    const first = submissionIdFor(null, base, make);
    const reordered = { request: { ...base.request }, guest: true };
    expect(submissionIdFor(first, reordered, make).id).toBe(first.id);
  });
  it.each([
    ["pax", { pax: 70 }],
    ["menu selection", { selections: [{ course_id: "c1", option_ids: ["o2"] }] }],
    ["email", { contact_email: "b@example.com" }],
    ["mobile", { contact_mobile: "98765432" }],
    ["notes", { customer_notes: "Halal certificate please" }],
  ])("a changed %s gets a new id", (_label, over) => {
    const first = submissionIdFor(null, base, make);
    const next = submissionIdFor(first, withReq(over), make);
    expect(next.id).not.toBe(first.id);
    // And that new id is then kept for its own retries.
    expect(submissionIdFor(next, withReq(over), make)).toBe(next);
  });
});

describe("catering overpayment", () => {
  it("compares recorded payments with the total in whole cents", () => {
    expect(paymentPosition({ totalCents: 130_000, paidCents: 65_000 })).toEqual({
      kind: "OUTSTANDING",
      cents: 65_000,
    });
    expect(paymentPosition({ totalCents: 130_000, paidCents: 130_000 })).toEqual({
      kind: "PAID_IN_FULL",
    });
    expect(paymentPosition({ totalCents: 120_001, paidCents: 130_000 })).toEqual({
      kind: "OVERPAID",
      cents: 9_999,
    });
  });
  it("lists overpaid orders in the balances view and counts them for Operations Home", () => {
    const over = order({ id: "o", status: "CONFIRMED", totalCents: 100_000, paidCents: 130_000 });
    const cancelled = order({ id: "c", status: "CANCELLED", totalCents: 0, paidCents: 65_000 });
    const fine = order({ id: "f", status: "CONFIRMED", totalCents: 100_000, paidCents: 100_000 });
    expect(isOverpaid(over)).toBe(true);
    expect(inView(over, "balances", "2027-03-01")).toBe(true);
    expect(inView(cancelled, "balances", "2027-03-01")).toBe(true);
    expect(inView(fine, "balances", "2027-03-01")).toBe(false);
    const c = computeCateringCounts([over, cancelled, fine], "2027-03-01");
    expect(c.overpaid).toBe(2);
    const item = cateringQueueItems(c).find((i) => i.id === "catering.overpaid");
    expect(item).toMatchObject({ count: 2, link: { search: { view: "balances" } } });
    expect(item?.hint).toMatch(/Credit\/refund reconciliation required/);
  });
});

describe("reprice warning", () => {
  it("applies to confirmed, price-locked or invoiced orders only", () => {
    const o = { status: "PENDING_REVIEW" as const, priceLockedAt: null, invoiceRecorded: false };
    expect(needsRepriceWarning(o)).toBe(false);
    expect(needsRepriceWarning({ ...o, status: "CONFIRMED" })).toBe(true);
    expect(
      needsRepriceWarning({
        ...o,
        status: "AWAITING_DEPOSIT",
        priceLockedAt: "2027-01-01T00:00:00Z",
      }),
    ).toBe(true);
    expect(needsRepriceWarning({ ...o, status: "AWAITING_DEPOSIT", invoiceRecorded: true })).toBe(
      true,
    );
  });
});

describe("reservation deposit wording", () => {
  it("uses the booking's own deposit amount", () => {
    expect(depositPhrase(8000)).toBe("$80 deposit");
    expect(depositPhrase(0)).toBe("deposit");
    expect(outcomeMessage("CREDIT_NOTE_ELIGIBLE", 8000)).toMatch(/Your \$80 deposit/);
    expect(outcomeMessage("DEPOSIT_FORFEITED", 7550)).toMatch(/the \$75\.50 deposit/);
    expect(outcomeMessage("DEPOSIT_FORFEITED", 7550)).not.toMatch(/\$50 /);
    const verified = {
      status: "CONFIRMED",
      depositStatus: "VERIFIED",
      depositAmountCents: 8000,
      date: "2030-01-10",
      startTime: "19:00",
    } as unknown as CustomerReservation;
    expect(cancellationPreview(verified, Date.parse("2030-01-01T00:00:00Z"))).toMatch(
      /\$80 deposit/,
    );
  });
});
