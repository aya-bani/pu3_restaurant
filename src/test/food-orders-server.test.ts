import { describe, expect, it } from "vitest";

import {
  cancelFoodOrder,
  createOrder,
  loadGstRate,
  lookupFoodOrder,
  quoteOrder,
} from "@/lib/food-orders.server";
import {
  approveRestrictedQuote,
  approveSpecificTime,
  countFoodOrderTodos,
  listFoodOrders,
  moveFoodOrderStatus,
} from "@/lib/staff-orders.server";
import type { OrderInput } from "@/lib/food-orders";
import { fail, fakeSupabase, ok } from "./fake-supabase";
import { rawOrder } from "./food-fixtures";

const ME = "11111111-1111-4111-8111-111111111111";
const ORDER = "55555555-5555-4555-8555-555555555555";
const REQ = "66666666-6666-4666-8666-666666666666";
const WIN = "44444444-4444-4444-8444-444444444444";

const delivery: OrderInput = {
  order_type: "DELIVERY",
  fulfilment_date: "2026-12-10",
  delivery_window_id: WIN,
  delivery_address: "Blk 1 Tampines",
  postal_code: "521100",
  items: [{ menu_item_id: "11111111-1111-4111-8111-111111111111", quantity: 1, option_ids: [] }],
};
const permissions = (held: string[]) => (args: unknown) =>
  ok(held.includes((args as { _permission: string })._permission));

describe("customer calls", () => {
  it("quotes by sending only the order; the database's price is returned as-is", async () => {
    const quote = {
      ok: true,
      order_type: "DELIVERY",
      fulfilment_date: "2026-12-10",
      fulfilment_time: "11:00",
      status: "AWAITING_PAYMENT",
      review_reason: null,
      payment_required_now: true,
      total_is_final: true,
      subtotal_cents: 1000,
      delivery_fee_cents: 1200,
      extra_delivery_fee_cents: 0,
      gst_rate_bp: 900,
      gst_cents: 198,
      total_cents: 2398,
      items: [],
      delivery: null,
    };
    const { client, calls } = fakeSupabase({ rpc: { quote_food_order: ok(quote) } });
    const r = await quoteOrder(client, delivery, "11:00");
    expect(r).toEqual({ ok: true, quote });
    expect(calls[0]!.args).toEqual({ _order: delivery });
  });

  it("reads the GST rate from a read-only quote and never creates an order", async () => {
    const menu = [
      {
        id: "c",
        name: "Mains",
        description: null,
        items: [
          {
            id: "11111111-1111-4111-8111-111111111111",
            name: "Nasi Lemak",
            description: null,
            base_price_cents: 1200,
            gst_applicable: true,
            is_available: true,
            option_groups: [],
          },
        ],
      },
    ];
    const quote = {
      ok: true,
      order_type: "TAKEAWAY",
      fulfilment_date: "2026-12-13",
      fulfilment_time: "12:00",
      status: "AWAITING_PAYMENT",
      review_reason: null,
      payment_required_now: true,
      total_is_final: true,
      subtotal_cents: 1200,
      delivery_fee_cents: 0,
      extra_delivery_fee_cents: 0,
      gst_rate_bp: 900,
      gst_cents: 108,
      total_cents: 1308,
      items: [],
      delivery: null,
    };
    const yes = fakeSupabase({ rpc: { get_food_menu: ok(menu), quote_food_order: ok(quote) } });
    expect(await loadGstRate(yes.client, new Date("2026-12-06T02:00:00Z"))).toBe(900);
    expect(yes.calls.map((c) => c.name)).toEqual(["get_food_menu", "quote_food_order"]);
    expect(yes.calls[1]!.args).toMatchObject({
      _order: { order_type: "TAKEAWAY", fulfilment_date: "2026-12-13" },
    });

    const refused = fakeSupabase({
      rpc: {
        get_food_menu: ok(menu),
        quote_food_order: ok({ ok: false, reason: "invalid_pickup_time" }),
      },
    });
    expect(await loadGstRate(refused.client)).toBeNull();
    const empty = fakeSupabase({ rpc: { get_food_menu: ok([]) } });
    expect(await loadGstRate(empty.client)).toBeNull();
    expect(empty.calls.some((c) => c.name === "quote_food_order")).toBe(false);
  });

  it("words a cutoff refusal from the time hint without sending the hint", async () => {
    const { client, calls } = fakeSupabase({
      rpc: { quote_food_order: ok({ ok: false, reason: "same_day_cutoff_passed" }) },
    });
    const r = await quoteOrder(client, delivery, "16:00");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(/evening/);
    expect(JSON.stringify(calls[0]!.args)).not.toContain("16:00");
  });

  it("a guest order merges contact details; a signed-in order sends none", async () => {
    const created = ok({ created: true, order: rawOrder() });
    const guest = fakeSupabase({ rpc: { create_food_order: created } });
    const r = await createOrder(guest.client, {
      order: delivery,
      requestId: REQ,
      contact: { guest_name: "Lina", guest_mobile: "98765432", guest_email: "l@x.co" },
    });
    expect(r.ok && r.order.reference).toBe("PU3D-ABCD2345");
    expect(guest.calls[0]!.args).toEqual({
      _order: { ...delivery, guest_name: "Lina", guest_mobile: "98765432", guest_email: "l@x.co" },
      _request_id: REQ,
    });

    const mine = fakeSupabase({ rpc: { create_food_order: created } });
    await createOrder(mine.client, { order: delivery, requestId: REQ, contact: null });
    expect(mine.calls[0]!.args).toEqual({ _order: delivery, _request_id: REQ });
  });

  it("passes the database's refusal reason through", async () => {
    const { client } = fakeSupabase({
      rpc: { create_food_order: ok({ created: false, reason: "invalid_address" }) },
    });
    const r = await createOrder(client, { order: delivery, requestId: REQ, contact: null });
    expect(r).toMatchObject({ ok: false, reason: "invalid_address" });
  });

  it("a below-minimum refusal names each item from the database's structured list", async () => {
    const below = [
      {
        menu_item_id: "11111111-1111-4111-8111-111111111111",
        item_name: "Vegetarian Set Meal",
        minimum_quantity: 10,
        quantity: 6,
      },
      {
        menu_item_id: "22222222-2222-4222-8222-222222222222",
        item_name: "Kueh Box",
        minimum_quantity: 20,
        quantity: 5,
      },
    ];
    const q = fakeSupabase({
      rpc: {
        quote_food_order: ok({
          ok: false,
          reason: "below_minimum_quantity",
          below_minimum_items: below,
        }),
      },
    });
    expect(await quoteOrder(q.client, delivery)).toEqual({
      ok: false,
      reason: "below_minimum_quantity",
      message:
        "Vegetarian Set Meal requires a minimum of 10 per order. You currently have 6. Kueh Box requires a minimum of 20 per order. You currently have 5.",
      belowMinimum: below,
    });

    const c = fakeSupabase({
      rpc: {
        create_food_order: ok({
          created: false,
          reason: "below_minimum_quantity",
          below_minimum_items: [below[0]],
        }),
      },
    });
    expect(
      await createOrder(c.client, { order: delivery, requestId: REQ, contact: null }),
    ).toMatchObject({
      ok: false,
      reason: "below_minimum_quantity",
      message: "Vegetarian Set Meal requires a minimum of 10 per order. You currently have 6.",
      belowMinimum: [below[0]],
    });
  });

  it("a below-minimum refusal without usable item details falls back to a general message", async () => {
    const { client } = fakeSupabase({
      rpc: {
        quote_food_order: ok({
          ok: false,
          reason: "below_minimum_quantity",
          below_minimum_items: [{ item_name: "?" }],
        }),
      },
    });
    const r = await quoteOrder(client, delivery);
    expect(r).toEqual({
      ok: false,
      reason: "below_minimum_quantity",
      message: expect.stringMatching(/below their minimum order quantity/),
    });
  });

  it("lookup sends all three details and returns nothing on a miss", async () => {
    const { client, calls } = fakeSupabase({ rpc: { lookup_food_order: ok(null) } });
    expect(
      await lookupFoodOrder(client, {
        reference: "PU3D-ABCD2345",
        mobile: "98765432",
        email: "l@x.co",
      }),
    ).toBeNull();
    expect(calls[0]!.args).toEqual({
      _reference: "PU3D-ABCD2345",
      _mobile: "98765432",
      _email: "l@x.co",
    });
  });

  it("cancellation shows the database's outcome and fails generically", async () => {
    const yes = fakeSupabase({
      rpc: {
        customer_cancel_food_order: ok(
          rawOrder({
            status: "CANCELLED",
            cancellation_financial_outcome: "CREDIT_NOTE_PREFERRED",
          }),
        ),
      },
    });
    const r = await cancelFoodOrder(yes.client, {
      reference: "PU3D-ABCD2345",
      reason: null,
      mobile: "98765432",
      email: "l@x.co",
    });
    expect(r.ok && r.order.cancellationOutcome).toBe("CREDIT_NOTE_PREFERRED");
    const no = fakeSupabase({
      rpc: { customer_cancel_food_order: fail("Order not found or cannot be cancelled") },
    });
    const n = await cancelFoodOrder(no.client, { reference: "PU3D-ABCD2345", reason: null });
    expect(n).toMatchObject({ ok: false });
    if (!n.ok) expect(n.message).not.toMatch(/not found/i);
  });
});

describe("staff calls", () => {
  it("refuses list and counts without orders.read or orders.manage", async () => {
    const denied = fakeSupabase({ rpc: { has_permission: permissions(["reservations.read"]) } });
    expect(await listFoodOrders(denied.client, ME, "review")).toEqual({ allowed: false });
    expect(await countFoodOrderTodos(denied.client, ME)).toEqual({ allowed: false });
    expect(denied.calls.some((c) => c.kind === "from")).toBe(false);
  });

  it("counts reviews only on orders still waiting for review", async () => {
    const { client, calls } = fakeSupabase({
      rpc: { has_permission: permissions(["orders.read"]) },
      tables: {
        food_orders: [
          ok([
            { id: "a", status: "PENDING_REVIEW" },
            { id: "b", status: "PENDING_REVIEW" },
            { id: "c", status: "AWAITING_PAYMENT" },
            { id: "d", status: "PAYMENT_FAILED" },
            { id: "e", status: "PAID" },
          ]),
          ok([{ id: "c" }]),
        ],
        food_order_delivery_details: ok([
          { order_id: "a", specific_time_status: "PENDING", restricted_status: "PENDING" },
          { order_id: "b", specific_time_status: "APPROVED", restricted_status: "PENDING" },
        ]),
      },
    });
    expect(await countFoodOrderTodos(client, ME)).toEqual({
      allowed: true,
      specificReviews: 1,
      restrictedQuotes: 2,
      awaitingPayment: 1,
      paymentFailed: 1,
      paidToConfirm: 1,
      todayOrders: 1,
    });
    const detailCall = calls.find((c) => c.name === "food_order_delivery_details")!;
    expect(detailCall.ops).toContainEqual({ method: "in", args: ["order_id", ["a", "b"]] });
  });

  it("actions need orders.manage and pass the database's refusals through", async () => {
    const reader = fakeSupabase({ rpc: { has_permission: permissions(["orders.read"]) } });
    expect(await approveSpecificTime(reader.client, ME, ORDER, null)).toEqual({
      ok: false,
      message: "You don't have permission to manage orders.",
    });
    expect(reader.calls.some((c) => c.name === "staff_approve_specific_time")).toBe(false);

    const mgr = fakeSupabase({
      rpc: {
        has_permission: permissions(["orders.manage"]),
        staff_approve_restricted_quote: ok({}),
        staff_update_food_order_status: fail("Order cannot move from PAID to READY"),
      },
    });
    expect(await approveRestrictedQuote(mgr.client, ME, ORDER, 1500, "Pass needed")).toEqual({
      ok: true,
    });
    expect(mgr.calls.find((c) => c.name === "staff_approve_restricted_quote")!.args).toEqual({
      _order_id: ORDER,
      _extra_fee_cents: 1500,
      _note: "Pass needed",
    });
    expect(await moveFoodOrderStatus(mgr.client, ME, ORDER, "READY")).toEqual({
      ok: false,
      message: "Order cannot move from PAID to READY",
    });

    const raced = fakeSupabase({
      rpc: {
        has_permission: permissions(["orders.manage"]),
        staff_approve_specific_time: fail("Not allowed to manage orders", "42501"),
      },
    });
    expect(await approveSpecificTime(raced.client, ME, ORDER, null)).toEqual({
      ok: false,
      message: "You don't have permission to manage orders.",
    });
  });
});
