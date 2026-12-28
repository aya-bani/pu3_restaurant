import { describe, expect, it } from "vitest";

import {
  cateringReferenceFromUrl,
  cateringRefusal,
  customerCanCancel,
  formatCents,
  perPaxInclusive,
  reviewNotice,
  sortMyCateringOrders,
  statusMessage,
  withGst,
  type CustomerCateringOrder,
} from "@/lib/catering";
import { cateringQueueItems } from "@/lib/operations";
import {
  balanceState,
  cateringActions,
  computeCateringCounts,
  eventWindow,
  findOverlaps,
  inView,
  invoiceIssue,
  signedAdjustmentCents,
  type StaffCateringOrder,
} from "@/lib/staff-catering";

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

describe("customer money and wording", () => {
  it("shows GST-inclusive prices", () => {
    expect(withGst(2000, 900)).toBe(2180);
    expect(perPaxInclusive(2000, 900)).toBe("$21.80/pax");
    expect(formatCents(-500)).toBe("−$5.00");
  });
  it("accepts only well-formed references from the address bar", () => {
    expect(cateringReferenceFromUrl("pu3c-ab12cd34")).toBe("PU3C-AB12CD34");
    expect(cateringReferenceFromUrl("PU3R-AB12CD34")).toBeUndefined();
    expect(cateringReferenceFromUrl("PU3C-AB12<script>")).toBeUndefined();
  });
  it("words review notices without promising confirmation", () => {
    expect(reviewNotice({ priority: "URGENT", corporate: false })[0]).toMatch(/short-notice/);
    expect(reviewNotice({ priority: "CAPACITY_CHECK", corporate: true })).toHaveLength(2);
    expect(reviewNotice({ priority: "STANDARD", corporate: false })).toEqual([]);
    expect(statusMessage({ status: "PENDING_REVIEW", paymentStatus: "NOT_DUE" })).not.toMatch(
      /is confirmed/,
    );
  });
  it("offers customer cancel only before confirmation", () => {
    expect(customerCanCancel("PENDING_REVIEW")).toBe(true);
    expect(customerCanCancel("CONFIRMED")).toBe(false);
  });
  it("gives a minimum-pax message and a safe fallback", () => {
    expect(cateringRefusal("below_min_pax", { min_pax: 50 }).message).toMatch(/50/);
    expect(cateringRefusal("something_new").message.length).toBeGreaterThan(10);
  });
  it("sorts open requests soonest first, then closed latest first", () => {
    const c = (ref: string, eventDate: string, status: CustomerCateringOrder["status"]) =>
      ({ reference: ref, eventDate, status }) as CustomerCateringOrder;
    expect(
      sortMyCateringOrders([
        c("old", "2027-01-01", "COMPLETED"),
        c("late", "2027-05-01", "CONFIRMED"),
        c("soon", "2027-03-01", "PENDING_REVIEW"),
      ]).map((o) => o.reference),
    ).toEqual(["soon", "late", "old"]);
  });
});

describe("staff views, warnings and counts", () => {
  const today = "2027-03-01";
  it("routes orders to views", () => {
    expect(inView(order(), "new", today)).toBe(true);
    expect(inView(order({ priority: "URGENT" }), "new", today)).toBe(false);
    expect(inView(order({ priority: "URGENT" }), "urgent", today)).toBe(true);
    expect(inView(order({ status: "CORPORATE_REVIEW" }), "corporate", today)).toBe(true);
    expect(inView(order({ status: "CONFIRMED" }), "upcoming", today)).toBe(true);
    expect(inView(order({ status: "CONFIRMED", eventDate: "2027-02-01" }), "upcoming", today)).toBe(
      false,
    );
    expect(inView(order({ status: "CANCELLED" }), "closed", today)).toBe(true);
    expect(inView(order({ status: "CANCELLED" }), "all", today)).toBe(true);
  });
  it("flags balances due soon or overdue, and payment attention", () => {
    const confirmed = order({ status: "CONFIRMED", paidCents: 65_000 });
    expect(balanceState(confirmed, "2027-02-20")).toBe("NONE");
    expect(balanceState(confirmed, "2027-02-26")).toBe("SOON");
    expect(balanceState(confirmed, "2027-03-04")).toBe("OVERDUE");
    expect(balanceState({ ...confirmed, paidCents: 130_000 }, "2027-03-04")).toBe("NONE");
    expect(inView(order({ status: "CONFIRMED", paymentAttention: true }), "balances", today)).toBe(
      true,
    );
  });
  it("finds invoice problems", () => {
    expect(invoiceIssue(order({ status: "PENDING_REVIEW" }))).toBeNull();
    expect(invoiceIssue(order({ status: "CONFIRMED" }))).toMatch(/No invoice/);
    const ok = order({
      status: "CONFIRMED",
      invoiceRecorded: true,
      xeroInvoiceTotalCents: 130_000,
    });
    expect(invoiceIssue(ok)).toBeNull();
    expect(invoiceIssue({ ...ok, xeroInvoiceTotalCents: 120_000 })).toMatch(/differs/);
    expect(invoiceIssue({ ...ok, invoiceNeedsUpdate: true })).toMatch(/Price changed/);
  });
  it("computes overlap windows, including next-day collection, without blocking", () => {
    const a = order({ id: "a", reference: "PU3C-A", serveTime: "12:00", collectionTime: "16:00" });
    const b = order({ id: "b", reference: "PU3C-B", serveTime: "15:00", collectionTime: "18:00" });
    const c = order({ id: "c", reference: "PU3C-C", serveTime: "17:00", collectionTime: "19:00" });
    const o = findOverlaps([a, b, c]);
    expect(o.get("a")).toEqual(["PU3C-B"]);
    expect(o.get("c")).toEqual(["PU3C-B"]);
    const next = order({
      id: "d",
      reference: "PU3C-D",
      collectionNextDay: true,
      collectionTime: "09:00",
    });
    const later = order({
      id: "e",
      reference: "PU3C-E",
      eventDate: "2027-03-11",
      serveTime: "08:00",
      collectionTime: "10:00",
    });
    expect(findOverlaps([next, later]).get("d")).toEqual(["PU3C-E"]);
    expect(eventWindow(next).end).toBeGreaterThan(eventWindow(a).end);
    expect(findOverlaps([a, { ...b, status: "CANCELLED" }]).size).toBe(0);
  });
  it("counts the Operations Home queues and links each to a filter", () => {
    const rows = [
      order({ id: "1", priority: "URGENT" }),
      order({ id: "2" }),
      order({ id: "3", status: "CORPORATE_REVIEW", corporate: true }),
      order({ id: "4", status: "AWAITING_DEPOSIT" }),
      order({
        id: "5",
        status: "CONFIRMED",
        eventDate: "2027-03-05",
        logisticsAttention: true,
        paymentAttention: true,
      }),
    ];
    const c = computeCateringCounts(rows, "2027-03-01");
    expect(c).toMatchObject({
      urgent: 1,
      fresh: 1,
      corporate: 1,
      awaitingDeposit: 1,
      paymentAttention: 1,
      upcomingLogistics: 1,
    });
    const items = cateringQueueItems(c);
    expect(items.find((i) => i.id === "catering.urgent")?.link).toEqual({
      to: "/admin/catering",
      search: { view: "urgent" },
    });
    expect(JSON.stringify(items)).not.toMatch(/Aini|example\.com/);
  });
  it("signs adjustments and gates buttons by state", () => {
    expect(signedAdjustmentCents("DISCOUNT", 500)).toBe(-500);
    expect(signedAdjustmentCents("OTHER", 500)).toBe(500);
    expect(cateringActions("PENDING_REVIEW", false)).toMatchObject({
      approve: true,
      complete: false,
    });
    expect(cateringActions("CONFIRMED", false)).toMatchObject({
      complete: true,
      approve: false,
      decline: false,
    });
    expect(cateringActions("CORPORATE_REVIEW", true).confirmCorporate).toBe(true);
    expect(cateringActions("CANCELLED", false)).toMatchObject({ edit: false, cancel: false });
  });
});
