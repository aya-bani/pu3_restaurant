import { describe, expect, it } from "vitest";

import {
  changeRequestSchema,
  formatSGD,
  normalisePhone,
  orderSchema,
  priceCentsForPax,
  summariseOrders,
} from "@/lib/tingkat";

describe("Ramadan Tingkat 2027 prices", () => {
  it.each([
    [2, "$678"],
    [3, "$898"],
    [4, "$1,118"],
    [5, "$1,338"],
    [6, "$1,558"],
  ] as const)("%i pax costs %s nett", (pax, price) => {
    expect(formatSGD(priceCentsForPax(pax))).toBe(price);
  });
});

describe("order details", () => {
  const valid = {
    pax: 4,
    fullName: "Aisha Rahman",
    email: "aisha@example.com",
    phone: "+65 9123 4567",
    address: "Blk 123 Tampines St 11",
    postalCode: "521123",
    unitNumber: "#08-45",
    instructions: "",
  };

  it("accepts a Singapore number written with +65 and stores the 8 digits", () => {
    expect(orderSchema.parse(valid).phone).toBe("91234567");
    expect(normalisePhone("6591234567")).toBe("91234567");
  });

  it("rejects packages outside 2 to 6 pax and bad postal codes", () => {
    expect(orderSchema.safeParse({ ...valid, pax: 7 }).success).toBe(false);
    expect(orderSchema.safeParse({ ...valid, pax: 1 }).success).toBe(false);
    expect(orderSchema.safeParse({ ...valid, postalCode: "12345" }).success).toBe(false);
  });
});

describe("dashboard figures", () => {
  it("counts revenue only from paid orders and leaves cancelled orders out of pending", () => {
    const stats = summariseOrders([
      { pax: 2, priceCents: 67800, status: "CONFIRMED", paymentStatus: "PAID" },
      { pax: 4, priceCents: 111800, status: "AWAITING PAYMENT", paymentStatus: "UNPAID" },
      { pax: 4, priceCents: 111800, status: "CANCELLED", paymentStatus: "UNPAID" },
    ]);
    expect(stats.totalOrders).toBe(3);
    expect(stats.confirmedRevenueCents).toBe(67800);
    expect(stats.pendingPaymentCents).toBe(111800);
    expect(stats.pendingPaymentCount).toBe(1);
    expect(stats.packageQuantities).toEqual({ 2: 1, 3: 0, 4: 1, 5: 0, 6: 0 });
  });
});

describe("change-request lookup", () => {
  const lookup = (orderNumber: string, phone: string) =>
    changeRequestSchema.parse({ orderNumber, phone, message: "New address please" });

  it.each(["92720034", "9272 0034", "+65 9272 0034", "65-92720034", "(65) 9272.0034"])(
    "treats %s as the same mobile number",
    (phone) => {
      expect(lookup("RT27-0002", phone).phone).toBe("92720034");
    },
  );

  it.each(["RT27-0002", "rt27-0002", " RT27-0002 "])("treats %j as the same order", (n) => {
    expect(lookup(n, "92720034").orderNumber).toBe("RT27-0002");
  });

  it("still refuses numbers that are not a Singapore number or an RT27 order", () => {
    const base = { orderNumber: "RT27-0002", phone: "92720034", message: "x" };
    expect(changeRequestSchema.safeParse({ ...base, phone: "9272 003" }).success).toBe(false);
    expect(changeRequestSchema.safeParse({ ...base, phone: "9272a0034" }).success).toBe(false);
    expect(changeRequestSchema.safeParse({ ...base, orderNumber: "RT26-0002" }).success).toBe(false);
  });
});
