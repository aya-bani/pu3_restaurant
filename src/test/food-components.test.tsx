import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  addToCart,
  toCustomerFoodOrder,
  type CartLine,
  type MenuCategory,
  type OkQuote,
} from "@/lib/food-orders";
import { rawOrder } from "./food-fixtures";

// Delivery + Takeaway screens with server functions and the router stood in for: these check
// what the customer sees, never a price the browser worked out.
const fns = vi.hoisted(() => ({
  cancelGuest: vi.fn(),
  cancelMine: vi.fn(),
  mine: vi.fn(),
  lookup: vi.fn(),
}));
vi.mock("@tanstack/react-start", () => {
  // Server functions other screens import are never called here: a chain that ends in a stub.
  const chain = (): unknown => new Proxy(() => undefined, { get: () => chain });
  return { useServerFn: (f: unknown) => f, createServerFn: chain, createMiddleware: chain };
});
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
}));
vi.mock("@/lib/food-orders.functions", () => ({
  cancelGuestFoodOrder: fns.cancelGuest,
  cancelMyFoodOrder: fns.cancelMine,
  getMyFoodOrder: fns.mine,
  lookupGuestFoodOrder: fns.lookup,
  getMyFoodOrders: vi.fn(),
  getDeliveryWindows: vi.fn(),
  quoteMyFoodOrder: vi.fn(),
  quoteGuestFoodOrder: vi.fn(),
  createMyFoodOrder: vi.fn(),
  createGuestFoodOrder: vi.fn(),
}));

const { PriceBreakdown } = await import("@/components/food/price-breakdown");
const { PaymentPanel } = await import("@/components/food/payment-panel");
const { MenuBrowser } = await import("@/components/food/menu-browser");
const { FoodCheckout, QuoteSummary, RefusalNote } = await import("@/components/food/checkout");
const { FoodOrderDetails } = await import("@/components/food/food-order-details");

const wrap = (ui: ReactNode) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      {ui}
    </QueryClientProvider>,
  );

beforeEach(() => {
  for (const f of Object.values(fns)) f.mockReset();
});

const quote = (over: Partial<OkQuote> = {}): OkQuote => ({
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
  items: [
    {
      menu_item_id: "m",
      item_name: "Mee Goreng",
      category_name: "Mains",
      unit_price_cents: 1000,
      modifiers: [],
      modifiers_total_cents: 0,
      quantity: 1,
      gst_applicable: true,
      line_total_cents: 1000,
      notes: null,
    },
  ],
  delivery: {
    delivery_address: "Blk 1 Tampines",
    postal_code: "521100",
    unit_number: null,
    delivery_instructions: null,
    saved_address_id: null,
    delivery_window_id: "w",
    window_start: "11:00",
    window_end: "12:00",
    is_specific_time: false,
    requested_time: null,
    date_flag: null,
    fee_breakdown: {
      base_cents: 1200,
      basis: "STANDARD",
      holiday_surcharge_cents: 0,
      date_flag: null,
    },
    restricted: false,
  },
  ...over,
});

describe("price breakdown", () => {
  it("shows the database's figures and says when the total isn't final", () => {
    render(
      <PriceBreakdown
        subtotalCents={1000}
        deliveryFeeCents={1200}
        extraDeliveryFeeCents={0}
        gstRateBp={900}
        gstCents={198}
        totalCents={2398}
        totalIsFinal={false}
        isDelivery
      />,
    );
    expect(screen.getByText("To be confirmed by PU3")).toBeInTheDocument();
    expect(screen.getByText(/Total so far/)).toBeInTheDocument();
    expect(screen.getByTestId("order-total")).toHaveTextContent("$23.98");
  });

  it("takeaway has no delivery fee", () => {
    render(
      <PriceBreakdown
        subtotalCents={1000}
        deliveryFeeCents={0}
        extraDeliveryFeeCents={0}
        gstRateBp={900}
        gstCents={90}
        totalCents={1090}
        totalIsFinal
        isDelivery={false}
      />,
    );
    expect(screen.getByText("No delivery fee (takeaway)")).toBeInTheDocument();
  });

  it("shows the delivery fee, items and extra charge GST-inclusive, adding up to the database total", () => {
    // $10 food, $12 fee, $15 approved extra charge: GST 9% of $37 = $3.33, total $40.33.
    render(
      <PriceBreakdown
        subtotalCents={1000}
        deliveryFeeCents={1200}
        extraDeliveryFeeCents={1500}
        gstRateBp={900}
        gstCents={333}
        totalCents={4033}
        totalIsFinal
        isDelivery
        feeLabel="standard"
      />,
    );
    const fee = screen.getByTestId("delivery-fee-row");
    expect(fee).toHaveTextContent("$13.08 incl. GST");
    expect(fee).toHaveTextContent("$12 before GST");
    expect(screen.getByTestId("extra-fee-row")).toHaveTextContent("$16.35 incl. GST");
    expect(screen.getByTestId("extra-fee-row")).toHaveTextContent("$15 before GST");
    expect(screen.getByTestId("items-row")).toHaveTextContent("$10.90 incl. GST");
    expect(screen.getByTestId("items-row")).toHaveTextContent("$10 before GST");
    expect(screen.getByTestId("gst-amount")).toHaveTextContent("$3.33");
    expect(screen.getByTestId("order-total")).toHaveTextContent("$40.33");
    expect(document.body.textContent).not.toMatch(/\+ ?GST/);
  });
});

describe("checkout quote summary", () => {
  it.each([
    ["STANDARD", 1200, null, "$13.08"],
    ["STANDARD", 1400, "EVE_OF_PUBLIC_HOLIDAY", "$15.26"],
    ["SPECIFIC_TIME", 1900, null, "$20.71"],
    ["SPECIFIC_TIME", 2100, "PUBLIC_HOLIDAY", "$22.89"],
  ] as const)("%s fee of %i cents (%s) shows %s incl. GST", (basis, fee, flag, incl) => {
    const d = quote().delivery!;
    // Totals as the database would return them; the screen only adds GST to the fee for display.
    const gst = Math.round(((1000 + fee) * 900) / 10000);
    render(
      <QuoteSummary
        quote={quote({
          delivery_fee_cents: fee,
          gst_cents: gst,
          total_cents: 1000 + fee + gst,
          delivery: { ...d, date_flag: flag, fee_breakdown: { ...d.fee_breakdown, basis } },
        })}
      />,
    );
    expect(screen.getByTestId("delivery-fee-row")).toHaveTextContent(`${incl} incl. GST`);
    expect(screen.getByTestId("order-total")).toHaveTextContent(
      `$${((1000 + fee + gst) / 100).toFixed(2)}`,
    );
    // Item lines carry the database's GST flag, so they're shown GST-inclusive too.
    expect(screen.getByTestId("priced-line")).toHaveTextContent("$10.90incl. GST");
  });

  it("restricted address: 'Delivery quote required', no invented surcharge", () => {
    const d = quote().delivery!;
    render(
      <QuoteSummary
        quote={quote({
          status: "PENDING_REVIEW",
          review_reason: "DELIVERY_QUOTE_REQUIRED",
          total_is_final: false,
          payment_required_now: false,
          delivery: { ...d, restricted: true },
        })}
      />,
    );
    expect(screen.getByText("Delivery quote required")).toBeInTheDocument();
    expect(screen.getByText("To be confirmed by PU3")).toBeInTheDocument();
    expect(screen.queryByText(/Additional delivery charge\s*\$/)).toBeNull();
  });

  it("both reviews are shown together", () => {
    const d = quote().delivery!;
    render(
      <QuoteSummary
        quote={quote({
          status: "PENDING_REVIEW",
          total_is_final: false,
          delivery: { ...d, restricted: true, is_specific_time: true, requested_time: "15:10" },
        })}
      />,
    );
    expect(
      screen.getByText("This order needs two approvals from PU3 before payment opens."),
    ).toBeInTheDocument();
    expect(screen.getByText("Specific-time request")).toBeInTheDocument();
    expect(
      screen.getByText(/You will only be asked to pay after PU3 approves the request/),
    ).toBeInTheDocument();
  });
});

describe("menu", () => {
  const menu: MenuCategory[] = [
    {
      id: "c1",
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
          minimum_quantity: 1,
          option_groups: [
            {
              id: "g",
              name: "Protein",
              min_select: 1,
              max_select: 1,
              options: [
                {
                  id: "22222222-2222-4222-8222-222222222222",
                  name: "Chicken",
                  price_delta_cents: 0,
                },
                {
                  id: "33333333-3333-4333-8333-333333333333",
                  name: "Beef",
                  price_delta_cents: 200,
                },
              ],
            },
          ],
        },
      ],
    },
    {
      id: "c2",
      name: "Drinks",
      description: null,
      items: [
        {
          id: "44444444-4444-4444-8444-444444444444",
          name: "Bandung",
          description: null,
          base_price_cents: 300,
          gst_applicable: true,
          is_available: false,
          minimum_quantity: 1,
          option_groups: [],
        },
      ],
    },
  ];

  it("empty catalogue shows the 'being prepared' state", () => {
    render(<MenuBrowser menu={[]} gstRateBp={900} onAdd={vi.fn()} />);
    expect(screen.getByRole("status")).toHaveTextContent("Our online menu is being prepared");
  });

  it("adds an item with its chosen modifier; sold-out items can't be chosen", () => {
    const onAdd = vi.fn();
    render(<MenuBrowser menu={menu} gstRateBp={900} onAdd={onAdd} />);
    expect(screen.getByRole("button", { name: /Bandung.*sold out/ })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /^Nasi Lemak,/ }));
    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("radio", { name: /Beef/ }));
    fireEvent.click(within(dialog).getByRole("button", { name: /One more/ }));
    // $14 x 2 before GST = $30.52 incl. GST at the database's 9%.
    fireEvent.click(within(dialog).getByRole("button", { name: "Add to cart · $30.52 incl. GST" }));
    expect(onAdd).toHaveBeenCalledWith(
      expect.objectContaining({
        optionIds: ["33333333-3333-4333-8333-333333333333"],
        quantity: 2,
        displayUnitCents: 1400,
        gstApplicable: true,
      }),
    );
  });

  it("shows menu and modifier prices GST-inclusive first, with the before-GST amount", () => {
    render(<MenuBrowser menu={menu} gstRateBp={900} onAdd={vi.fn()} />);
    expect(
      screen.getByRole("button", { name: /^Nasi Lemak, \$13\.08 incl\. GST/ }),
    ).toBeInTheDocument();
    expect(screen.getByText("$12 before GST")).toBeInTheDocument();
    expect(screen.getByTestId("menu-price-note")).toHaveTextContent("Prices include GST (9%)");
    fireEvent.click(screen.getByRole("button", { name: /^Nasi Lemak,/ }));
    expect(
      within(screen.getByRole("dialog")).getByRole("radio", { name: /Beef\s*\+\$2\.18/ }),
    ).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/\+ ?GST/);
  });

  it("a GST-free item says so; without the rate prices are labelled before GST", () => {
    const free = [
      {
        ...menu[1]!,
        items: [{ ...menu[1]!.items[0]!, is_available: true, gst_applicable: false }],
      },
    ];
    const { unmount } = render(<MenuBrowser menu={free} gstRateBp={900} onAdd={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Bandung, $3 no GST" })).toBeInTheDocument();
    unmount();
    render(<MenuBrowser menu={menu} gstRateBp={null} onAdd={vi.fn()} />);
    expect(
      screen.getByRole("button", { name: /^Nasi Lemak, \$12 before GST/ }),
    ).toBeInTheDocument();
    expect(screen.getByTestId("menu-price-note")).toHaveTextContent("Prices shown are before GST");
  });
});

describe("minimum quantity", () => {
  const VEG = "55555555-5555-4555-8555-555555555555";
  const WHITE = "66666666-6666-4666-8666-666666666666";
  const BROWN = "77777777-7777-4777-8777-777777777777";
  const BOX = "88888888-8888-4888-8888-888888888888";
  const NASI = "11111111-1111-4111-8111-111111111111";
  const menu: MenuCategory[] = [
    {
      id: "c",
      name: "Sets",
      description: null,
      items: [
        {
          id: NASI,
          name: "Nasi Lemak",
          description: null,
          base_price_cents: 1200,
          gst_applicable: true,
          is_available: true,
          minimum_quantity: 1,
          option_groups: [],
        },
        {
          id: VEG,
          name: "Vegetarian Set Meal",
          description: null,
          base_price_cents: 800,
          gst_applicable: true,
          is_available: true,
          minimum_quantity: 10,
          option_groups: [
            {
              id: "rice",
              name: "Rice",
              min_select: 1,
              max_select: 1,
              options: [
                { id: WHITE, name: "White rice", price_delta_cents: 0 },
                { id: BROWN, name: "Brown rice", price_delta_cents: 50 },
              ],
            },
          ],
        },
        {
          id: BOX,
          name: "Kueh Box",
          description: null,
          base_price_cents: 200,
          gst_applicable: true,
          is_available: true,
          minimum_quantity: 10,
          option_groups: [],
        },
      ],
    },
  ];
  const line = (menuItemId: string, name: string, quantity: number, optionIds: string[] = []) =>
    ({
      menuItemId,
      name,
      categoryName: "Sets",
      optionIds,
      optionNames: [],
      quantity,
      notes: null,
      displayUnitCents: 800,
      gstApplicable: true,
    }) satisfies Omit<CartLine, "key">;
  const cartOf = (...lines: Omit<CartLine, "key">[]) =>
    lines.reduce<CartLine[]>((c, l) => addToCart(c, l), []);
  const minimums = { [VEG]: 10, [BOX]: 10 };
  const guest = {
    kind: "guest" as const,
    contact: { guest_name: "Lin", guest_mobile: "98765432", guest_email: "l@x.co" },
  };
  const checkout = (cart: CartLine[]) =>
    wrap(
      <FoodCheckout
        type="TAKEAWAY"
        identity={guest}
        cart={cart}
        minimums={minimums}
        onCartChange={vi.fn()}
        onChangeIdentity={vi.fn()}
        onBackToMenu={vi.fn()}
        onCreated={vi.fn()}
      />,
    );

  it("shows 'Minimum 10 per order' on the menu; a minimum-1 item shows nothing extra", () => {
    render(<MenuBrowser menu={menu} gstRateBp={900} onAdd={vi.fn()} />);
    expect(
      screen.getByRole("button", { name: /^Vegetarian Set Meal,.*minimum 10 per order/ }),
    ).toBeInTheDocument();
    expect(screen.getAllByTestId("item-minimum").map((e) => e.textContent)).toEqual([
      "Minimum 10 per order",
      "Minimum 10 per order",
    ]);
    expect(screen.getByRole("button", { name: /^Nasi Lemak,/ }).textContent).not.toMatch(/Minimum/);
  });

  it("a minimum-1 item adds 1 as before, with no progress note", () => {
    const onAdd = vi.fn();
    render(<MenuBrowser menu={menu} gstRateBp={900} onAdd={onAdd} />);
    fireEvent.click(screen.getByRole("button", { name: /^Nasi Lemak,/ }));
    expect(screen.queryByTestId("minimum-progress")).toBeNull();
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: /Add to cart/ }),
    );
    expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ quantity: 1 }));
  });

  it("an item with options starts at 1 and counts what's already in the cart", () => {
    const onAdd = vi.fn();
    render(
      <MenuBrowser
        menu={menu}
        gstRateBp={900}
        onAdd={onAdd}
        cart={cartOf(line(VEG, "Vegetarian Set Meal", 5, [WHITE]))}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^Vegetarian Set Meal,/ }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByTestId("minimum-progress")).toHaveTextContent(
      "Minimum 10 per order · 6 of 10 selected",
    );
    expect(within(dialog).getByTestId("minimum-progress")).toHaveTextContent(
      "5 already in your cart",
    );
    // Adding below the minimum is allowed, so it can be split across choices.
    fireEvent.click(within(dialog).getByRole("radio", { name: /Brown rice/ }));
    fireEvent.click(within(dialog).getByRole("button", { name: /Add to cart/ }));
    expect(onAdd).toHaveBeenCalledWith(
      expect.objectContaining({ quantity: 1, optionIds: [BROWN] }),
    );
  });

  it("an item without options starts at its minimum", () => {
    render(<MenuBrowser menu={menu} gstRateBp={900} onAdd={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /^Kueh Box,/ }));
    expect(screen.getByTestId("minimum-progress")).toHaveTextContent("10 of 10 selected");
    expect(screen.getByTestId("minimum-progress")).toHaveTextContent("Minimum reached");
  });

  it("9 in the cart shows the warning and holds back the order; 10 clears it", () => {
    const { unmount } = checkout(cartOf(line(VEG, "Vegetarian Set Meal", 9, [WHITE])));
    expect(screen.getByTestId("minimum-shortfalls")).toHaveTextContent(
      "Vegetarian Set Meal: 9 of 10 selected — add 1 more.",
    );
    expect(screen.getByRole("button", { name: "Place order" })).toBeDisabled();
    expect(screen.getByTestId("place-blocked-minimum")).toHaveTextContent(
      "Reach the minimum quantity for Vegetarian Set Meal",
    );
    unmount();
    checkout(cartOf(line(VEG, "Vegetarian Set Meal", 10, [WHITE])));
    expect(screen.queryByTestId("minimum-shortfalls")).toBeNull();
    expect(screen.queryByTestId("place-blocked-minimum")).toBeNull();
  });

  it("5 + 5 across two rice choices meets the minimum; 4 + 5 does not", () => {
    const { unmount } = checkout(
      cartOf(
        line(VEG, "Vegetarian Set Meal", 5, [WHITE]),
        line(VEG, "Vegetarian Set Meal", 5, [BROWN]),
      ),
    );
    expect(screen.getAllByRole("group", { name: /Quantity of Vegetarian Set Meal/ })).toHaveLength(
      2,
    );
    expect(screen.queryByTestId("minimum-shortfalls")).toBeNull();
    unmount();
    checkout(
      cartOf(
        line(VEG, "Vegetarian Set Meal", 4, [WHITE]),
        line(VEG, "Vegetarian Set Meal", 5, [BROWN]),
      ),
    );
    expect(screen.getByTestId("minimum-shortfalls")).toHaveTextContent("9 of 10 selected");
  });

  it("the database's structured refusal names every item below its minimum", () => {
    render(
      <RefusalNote
        message="ignored when items are listed"
        belowMinimum={[
          { menu_item_id: BOX, item_name: "Kueh Box", minimum_quantity: 10, quantity: 4 },
          {
            menu_item_id: VEG,
            item_name: "Vegetarian Set Meal",
            minimum_quantity: 10,
            quantity: 6,
          },
        ]}
      />,
    );
    const items = within(screen.getByTestId("quote-refusal")).getAllByRole("listitem");
    expect(items.map((i) => i.textContent)).toEqual([
      "Kueh Box requires a minimum of 10 per order. You currently have 4.",
      "Vegetarian Set Meal requires a minimum of 10 per order. You currently have 6.",
    ]);
  });

  it("other refusals keep their plain message", () => {
    render(<RefusalNote message="That time has already passed today." />);
    expect(screen.getByTestId("quote-refusal")).toHaveTextContent(
      "That time has already passed today.",
    );
  });

  it("a past order shows what it was placed with, with no minimum check", () => {
    // The stored order has 1 of an item; today's menu isn't consulted at all.
    wrap(
      <FoodOrderDetails
        initial={toCustomerFoodOrder(rawOrder())}
        access={{ kind: "guest", mobile: "98765432", email: "l@x.co" }}
      />,
    );
    expect(document.body.textContent).not.toMatch(/minimum/i);
  });
});

describe("order details", () => {
  it("payment-ready state has no way to pay or mark paid", () => {
    render(<PaymentPanel order={toCustomerFoodOrder(rawOrder())} />);
    expect(
      screen.getByText("Your order is ready for payment. Online card payment is being connected."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("no payment panel while PU3 is reviewing", () => {
    const { container } = render(
      <PaymentPanel
        order={toCustomerFoodOrder(rawOrder({ status: "PENDING_REVIEW", payment_due: false }))}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("a rejected specific time links back to a new standard-window order", () => {
    wrap(
      <FoodOrderDetails
        initial={toCustomerFoodOrder(
          rawOrder({
            status: "CANCELLED",
            payment_due: false,
            cancelled_at: "2026-12-06T03:00:00Z",
            cancellation_financial_outcome: "NOT_APPLICABLE",
            delivery: {
              ...rawOrder().delivery,
              is_specific_time: true,
              requested_time: "15:10",
              specific_time_status: "REJECTED",
            },
          }),
        )}
        access={{ kind: "mine" }}
      />,
    );
    expect(
      screen.getByRole("link", { name: "Start a new order with a standard delivery window" }),
    ).toHaveAttribute("href", "/order-food");
  });

  it("cancelling shows the outcome the database recorded", async () => {
    vi.useFakeTimers({ now: Date.parse("2026-12-06T02:00:00Z"), shouldAdvanceTime: true });
    fns.cancelGuest.mockResolvedValue({
      ok: true,
      order: toCustomerFoodOrder(
        rawOrder({
          status: "CANCELLED",
          payment_status: "PAID",
          payment_due: false,
          cancelled_at: "2026-12-06T02:00:00Z",
          cancellation_financial_outcome: "REFUND_ELIGIBLE",
        }),
      ),
    });
    wrap(
      <FoodOrderDetails
        initial={toCustomerFoodOrder(
          rawOrder({ status: "PAID", payment_status: "PAID", payment_due: false }),
        )}
        access={{ kind: "guest", mobile: "98765432", email: "l@x.co" }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Cancel order" }));
    fireEvent.click(await screen.findByRole("button", { name: "Yes, cancel" }));
    await waitFor(() =>
      expect(screen.getByTestId("cancellation-outcome").parentElement).toHaveTextContent(
        "Eligible for a monetary refund once payment processing is connected/processed.",
      ),
    );
    expect(fns.cancelGuest).toHaveBeenCalledWith({
      data: { reference: "PU3D-ABCD2345", reason: null, mobile: "98765432", email: "l@x.co" },
    });
    vi.useRealTimers();
  });
});
