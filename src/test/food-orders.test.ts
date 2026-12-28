import { describe, expect, it } from "vitest";

import {
  addToCart,
  canCustomerCancelFood,
  cartCount,
  cartEstimateCents,
  cartEstimateInclGstCents,
  gstRateProbeOrders,
  inclGstRows,
  menuSchema,
  minimumQuantities,
  minimumShortfalls,
  parseBelowMinimumItems,
  quantitiesByItem,
  type CartLine,
  withGst,
  foodCancelSchema,
  foodLookupSchema,
  foodOutcomeMessage,
  orderDateRange,
  orderInputSchema,
  orderReasonMessage,
  pendingReviews,
  pickupTimes,
  rejectedReview,
  setCartQuantity,
  optionProblems,
  toCustomerFoodOrder,
  type MenuItem,
} from "@/lib/food-orders";
import { dollarsToCents, orderActions } from "@/lib/staff-orders";
import { rawOrder } from "./food-fixtures";

const ITEM = "11111111-1111-4111-8111-111111111111";
const OPT_A = "22222222-2222-4222-8222-222222222222";
const OPT_B = "33333333-3333-4333-8333-333333333333";
const WIN = "44444444-4444-4444-8444-444444444444";

const nasi: MenuItem = {
  id: ITEM,
  name: "Nasi Lemak",
  description: null,
  base_price_cents: 1200,
  gst_applicable: true,
  is_available: true,
  minimum_quantity: 1,
  option_groups: [
    {
      id: "g1",
      name: "Protein",
      min_select: 1,
      max_select: 1,
      options: [
        { id: OPT_A, name: "Chicken", price_delta_cents: 0 },
        { id: OPT_B, name: "Beef", price_delta_cents: 200 },
      ],
    },
  ],
};

describe("dates and times shown to customers", () => {
  it("offers today up to 60 days ahead in Singapore time", () => {
    const r = orderDateRange(new Date("2026-12-06T17:00:00Z")); // 1 AM on the 7th in Singapore
    expect(r).toEqual({ first: "2026-12-07", last: "2027-02-05" });
  });

  it("pickup times step every 15 minutes", () => {
    const t = pickupTimes("11:00", "12:00");
    expect(t).toEqual(["11:00", "11:15", "11:30", "11:45", "12:00"]);
  });
});

describe("cart (browser only, never trusted for prices)", () => {
  const line = {
    menuItemId: ITEM,
    name: "Nasi Lemak",
    categoryName: "Mains",
    optionIds: [OPT_B],
    optionNames: ["Beef"],
    quantity: 1,
    notes: null,
    displayUnitCents: 1400,
    gstApplicable: true,
  };

  it("merges identical lines, caps at 99 and removes at zero", () => {
    let cart = addToCart([], line);
    cart = addToCart(cart, { ...line, quantity: 2 });
    cart = addToCart(cart, { ...line, notes: "less spicy" });
    expect(cart).toHaveLength(2);
    expect(cartCount(cart)).toBe(4);
    expect(cartEstimateCents(cart)).toBe(5600);
    cart = setCartQuantity(cart, cart[0]!.key, 500);
    expect(cart[0]!.quantity).toBe(99);
    expect(setCartQuantity(cart, cart[0]!.key, 0)).toHaveLength(1);
  });

  it("shows the browsing estimate GST-inclusive only on GST-applicable items", () => {
    const cart = addToCart(addToCart([], { ...line, quantity: 2 }), {
      ...line,
      menuItemId: OPT_A,
      displayUnitCents: 300,
      gstApplicable: false,
    });
    expect(cartEstimateCents(cart)).toBe(3100);
    expect(cartEstimateInclGstCents(cart, 900)).toBe(3052 + 300);
  });

  it("checks modifier choices against each group's min and max", () => {
    expect(optionProblems(nasi, [])).toEqual(["Choose a protein"]);
    expect(optionProblems(nasi, [OPT_A, OPT_B])).toEqual(["Choose up to 1 for Protein"]);
    expect(optionProblems(nasi, [OPT_A])).toEqual([]);
  });
});

describe("what the browser sends", () => {
  const items = [{ menu_item_id: ITEM, quantity: 1, option_ids: [] }];

  it("carries choices only: no prices or fees survive validation", () => {
    const parsed = orderInputSchema.parse({
      order_type: "TAKEAWAY",
      fulfilment_date: "2026-12-10",
      pickup_time: "12:15",
      items,
      total_cents: 1,
      delivery_fee_cents: 0,
    });
    expect(parsed).not.toHaveProperty("total_cents");
    expect(parsed).not.toHaveProperty("delivery_fee_cents");
  });

  it("delivery needs exactly one of a window or a specific time, and an address", () => {
    const base = {
      order_type: "DELIVERY",
      fulfilment_date: "2026-12-10",
      delivery_address: "Blk 1 Tampines",
      postal_code: "521100",
      items,
    };
    expect(orderInputSchema.safeParse({ ...base, delivery_window_id: WIN }).success).toBe(true);
    expect(orderInputSchema.safeParse({ ...base, specific_time: "15:10" }).success).toBe(true);
    expect(orderInputSchema.safeParse(base).success).toBe(false);
    expect(
      orderInputSchema.safeParse({ ...base, delivery_window_id: WIN, specific_time: "15:10" })
        .success,
    ).toBe(false);
    expect(
      orderInputSchema.safeParse({ ...base, delivery_address: undefined, delivery_window_id: WIN })
        .success,
    ).toBe(false);
  });

  it("has no field for choosing a restricted location", () => {
    const parsed = orderInputSchema.parse({
      order_type: "DELIVERY",
      fulfilment_date: "2026-12-10",
      delivery_window_id: WIN,
      delivery_address: "Blk 1 Tampines",
      postal_code: "521100",
      items,
      restricted: true,
    });
    expect(parsed).not.toHaveProperty("restricted");
  });

  it("lookup needs a reference, mobile and email; cancel reason may be empty", () => {
    expect(
      foodLookupSchema.safeParse({
        reference: "pu3d-abcd2345",
        mobile: "9123 4567",
        email: "A@B.co",
      }).success,
    ).toBe(true);
    expect(
      foodLookupSchema.safeParse({ reference: "PU3D-ABCD2345", mobile: "9123 4567", email: "" })
        .success,
    ).toBe(false);
    expect(
      foodLookupSchema.safeParse({
        reference: "PU3R-ABCD2345",
        mobile: "9123 4567",
        email: "a@b.co",
      }).success,
    ).toBe(false);
    const c = foodCancelSchema.parse({
      reference: "PU3T-ABCD2345",
      mobile: "91234567",
      email: "a@b.co",
      reason: null,
    });
    expect(c.reason).toBeNull();
  });
});

describe("wording", () => {
  it("names the lunch or evening cutoff from the chosen time", () => {
    expect(orderReasonMessage("same_day_cutoff_passed", "13:00")).toMatch(
      /lunch .* before 9:00 AM/,
    );
    expect(orderReasonMessage("same_day_cutoff_passed", "14:00")).toMatch(/lunch/);
    expect(orderReasonMessage("same_day_cutoff_passed", "16:00")).toMatch(
      /evening .* before 2:00 PM/,
    );
    expect(orderReasonMessage("too_far_ahead")).toMatch(/60 days/);
  });

  it("uses PU3's exact cancellation outcome wording", () => {
    expect(foodOutcomeMessage("REFUND_ELIGIBLE")).toBe(
      "Eligible for a monetary refund once payment processing is connected/processed.",
    );
    expect(foodOutcomeMessage("CREDIT_NOTE_PREFERRED")).toBe(
      "PU3 will normally issue a credit note instead of a cash refund. Management may review exceptions.",
    );
  });
});

describe("customer order view", () => {
  it("maps the database's view and reports open and rejected reviews", () => {
    const both = toCustomerFoodOrder(
      rawOrder({
        status: "PENDING_REVIEW",
        payment_due: false,
        total_is_final: false,
        delivery: {
          ...rawOrder().delivery,
          is_specific_time: true,
          requested_time: "15:10",
          specific_time_status: "PENDING",
          restricted_status: "PENDING",
        },
      }),
    );
    expect(both.totalIsFinal).toBe(false);
    expect(pendingReviews(both)).toEqual({ specificTime: true, restricted: true });
    const rejected = toCustomerFoodOrder(
      rawOrder({
        status: "CANCELLED",
        delivery: { ...rawOrder().delivery, specific_time_status: "REJECTED" },
      }),
    );
    expect(rejectedReview(rejected)).toBe("specificTime");
  });

  it("offers cancel only while the order is open and its time is ahead", () => {
    const o = toCustomerFoodOrder(rawOrder());
    expect(canCustomerCancelFood(o, Date.parse("2026-12-10T02:00:00Z"))).toBe(true);
    expect(canCustomerCancelFood(o, Date.parse("2026-12-10T03:00:00Z"))).toBe(false);
    expect(canCustomerCancelFood({ ...o, status: "PREPARING" }, 0)).toBe(false);
  });
});

describe("staff actions shown per state", () => {
  const base = {
    type: "DELIVERY" as const,
    specificTimeStatus: "NOT_REQUIRED" as const,
    restrictedStatus: "NOT_REQUIRED" as const,
  };

  it("offers each review's approve/reject independently while pending", () => {
    const a = orderActions(
      {
        ...base,
        status: "PENDING_REVIEW",
        specificTimeStatus: "PENDING",
        restrictedStatus: "PENDING",
      },
      true,
    );
    expect(a).toEqual(
      expect.arrayContaining([
        "approve_specific",
        "reject_specific",
        "approve_restricted",
        "reject_restricted",
        "cancel",
      ]),
    );
    expect(a).not.toContain("confirm");
  });

  it("confirms only when paid and moves only to the next step", () => {
    expect(orderActions({ ...base, status: "AWAITING_PAYMENT" }, true)).not.toContain("confirm");
    expect(orderActions({ ...base, status: "PAID" }, true)).toContain("confirm");
    expect(orderActions({ ...base, status: "CONFIRMED" }, true)).toContain("to_preparing");
    expect(orderActions({ ...base, status: "READY" }, true)).toContain("to_out_for_delivery");
    expect(orderActions({ ...base, type: "TAKEAWAY", status: "READY" }, true)).toContain(
      "to_completed",
    );
    expect(orderActions({ ...base, type: "TAKEAWAY", status: "READY" }, true)).not.toContain(
      "add_charge",
    );
    expect(orderActions({ ...base, status: "COMPLETED" }, true)).toEqual([]);
  });

  it("gives read-only staff no actions", () => {
    expect(orderActions({ ...base, status: "PAID" }, false)).toEqual([]);
  });

  it("reads staff-entered dollar amounts exactly", () => {
    expect(dollarsToCents("15")).toBe(1500);
    expect(dollarsToCents("$15.5")).toBe(1550);
    expect(dollarsToCents("0")).toBe(0);
    expect(dollarsToCents("1.234")).toBeNull();
    expect(dollarsToCents("-3")).toBeNull();
  });
});

describe("GST-inclusive display (the database's rate; the database's totals win)", () => {
  it("adds GST to delivery fees at the database's rate", () => {
    // Standard, eve/public holiday, specific time, specific time + eve/public holiday.
    expect([1200, 1400, 1900, 2100].map((c) => withGst(c, 900))).toEqual([1308, 1526, 2071, 2289]);
    expect(withGst(1200, 800)).toBe(1296);
    expect(withGst(5, 900)).toBe(5); // 0.45 cents of GST rounds to nothing
    expect(withGst(-200, 900)).toBe(-218);
  });

  it("splits the database's total into GST-inclusive rows that add up to it exactly", () => {
    const rows = inclGstRows({
      totalCents: 2398,
      deliveryFeeCents: 1200,
      extraDeliveryFeeCents: 0,
      gstRateBp: 900,
    });
    expect(rows).toEqual({ items: 1090, deliveryFee: 1308, extraDeliveryFee: 0 });
    // A $3 GST-free drink with $10 of food: the items row follows the database's own GST.
    const mixed = inclGstRows({
      totalCents: 1300 + 1200 + 1500 + 333,
      deliveryFeeCents: 1200,
      extraDeliveryFeeCents: 1500,
      gstRateBp: 900,
    });
    expect(mixed.deliveryFee + mixed.extraDeliveryFee + mixed.items).toBe(4333);
    expect(mixed).toEqual({ items: 1390, deliveryFee: 1308, extraDeliveryFee: 1635 });
  });

  it("probes the rate with a read-only takeaway quote of an available item", () => {
    const menu = [
      {
        id: "c",
        name: "Mains",
        description: null,
        items: [{ ...nasi, id: "x", is_available: false }, nasi],
      },
    ];
    expect(gstRateProbeOrders(menu, "2026-12-30")).toEqual([
      {
        order_type: "TAKEAWAY",
        fulfilment_date: "2027-01-06",
        pickup_time: "12:00",
        items: [{ menu_item_id: ITEM, quantity: 1, option_ids: [OPT_A] }],
      },
    ]);
    expect(gstRateProbeOrders([], "2026-12-30")).toEqual([]);
  });

  it("probes an item sold in tens at its minimum, so the rate can still be read", () => {
    const menu = [
      { id: "c", name: "Sets", description: null, items: [{ ...nasi, minimum_quantity: 10 }] },
    ];
    expect(gstRateProbeOrders(menu, "2026-12-30")[0]!.items[0]!.quantity).toBe(10);
  });
});

describe("minimum quantities (guidance only)", () => {
  const VEG = "55555555-5555-4555-8555-555555555555";
  const line = (menuItemId: string, name: string, quantity: number, optionIds: string[]) =>
    ({
      key: `${menuItemId}|${optionIds.join("+")}|`,
      menuItemId,
      name,
      categoryName: "Sets",
      optionIds,
      optionNames: [],
      quantity,
      notes: null,
      displayUnitCents: 800,
      gstApplicable: true,
    }) satisfies CartLine;
  const minimums = { [VEG]: 10 };

  it("the menu's minimum defaults to 1 when missing and is kept when given", () => {
    const raw = [
      {
        id: "c",
        name: "Sets",
        description: null,
        items: [
          { ...nasi, minimum_quantity: undefined },
          { ...nasi, id: VEG, minimum_quantity: 10 },
        ],
      },
    ];
    const menu = menuSchema.parse(raw);
    expect(menu[0]!.items.map((i) => i.minimum_quantity)).toEqual([1, 10]);
    expect(minimumQuantities(menu)).toEqual({ [VEG]: 10 });
  });

  it("a minimum-1 item never falls short", () => {
    expect(minimumShortfalls([line(ITEM, "Nasi Lemak", 1, [OPT_A])], minimums)).toEqual([]);
  });

  it("9 is short of 10; 10 is not", () => {
    expect(minimumShortfalls([line(VEG, "Veg", 9, [OPT_A])], minimums)).toEqual([
      { menuItemId: VEG, name: "Veg", minimum: 10, quantity: 9 },
    ]);
    expect(minimumShortfalls([line(VEG, "Veg", 10, [OPT_A])], minimums)).toEqual([]);
  });

  it("lines of the same item with different options count together: 5 + 5 meets 10, 4 + 5 doesn't", () => {
    const split = [line(VEG, "Veg", 5, [OPT_A]), line(VEG, "Veg", 5, [OPT_B])];
    expect(quantitiesByItem(split).get(VEG)).toBe(10);
    expect(minimumShortfalls(split, minimums)).toEqual([]);
    expect(
      minimumShortfalls([line(VEG, "Veg", 4, [OPT_A]), line(VEG, "Veg", 5, [OPT_B])], minimums),
    ).toEqual([{ menuItemId: VEG, name: "Veg", minimum: 10, quantity: 9 }]);
  });

  it("different items don't add up towards each other's minimum", () => {
    const cart = [line(VEG, "Veg", 5, [OPT_A]), line(ITEM, "Nasi Lemak", 5, [OPT_A])];
    expect(quantitiesByItem(cart)).toEqual(
      new Map([
        [VEG, 5],
        [ITEM, 5],
      ]),
    );
    expect(minimumShortfalls(cart, minimums)).toHaveLength(1);
  });

  it("reads the database's below_minimum_items and drops anything malformed", () => {
    const good = { menu_item_id: VEG, item_name: "Veg", minimum_quantity: 10, quantity: 6 };
    expect(parseBelowMinimumItems([good, { item_name: "x" }, null])).toEqual([good]);
    expect(parseBelowMinimumItems("nope")).toEqual([]);
  });

  it("names the minimum-quantity refusal in plain words", () => {
    expect(orderReasonMessage("below_minimum_quantity")).toMatch(/minimum order quantity/);
  });
});
