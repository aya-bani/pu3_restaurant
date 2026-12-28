import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { SavedAddress } from "@/lib/account";
import type { CartLine, OkQuote } from "@/lib/food-orders";

// Signed-in Delivery checkout: the saved address fills the address fields, follows the chosen
// saved address, survives re-renders once edited, and each address gets its own backend quote.
const fns = vi.hoisted(() => ({
  windows: vi.fn(),
  quoteMine: vi.fn(),
  quoteGuest: vi.fn(),
}));
vi.mock("@tanstack/react-start", () => {
  const chain = (): unknown => new Proxy(() => undefined, { get: () => chain });
  return { useServerFn: (f: unknown) => f, createServerFn: chain, createMiddleware: chain };
});
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
}));
vi.mock("@/lib/food-orders.functions", () => ({
  getDeliveryWindows: fns.windows,
  quoteMyFoodOrder: fns.quoteMine,
  quoteGuestFoodOrder: fns.quoteGuest,
  createMyFoodOrder: vi.fn(),
  createGuestFoodOrder: vi.fn(),
}));

const { FoodCheckout } = await import("@/components/food/checkout");
const { useCheckoutAddress } = await import("@/components/food/use-checkout-address");

const addr = (over: Partial<SavedAddress>): SavedAddress => ({
  id: "a",
  label: "Home",
  recipientName: null,
  recipientPhone: null,
  address: "Blk 100 Tampines St 11",
  postalCode: "521100",
  unitNumber: "#03-04",
  instructions: null,
  isDefault: false,
  createdAt: "2026-12-01T00:00:00Z",
  ...over,
});
const HOME = addr({
  id: "11111111-1111-4111-8111-111111111111",
  label: "Home",
  isDefault: true,
  instructions: "Call on arrival",
});
const OFFICE = addr({
  id: "22222222-2222-4222-8222-222222222222",
  label: "Office",
  address: "10 Bayfront Avenue",
  postalCode: "018956",
  unitNumber: null,
  createdAt: "2026-12-02T00:00:00Z",
});

describe("useCheckoutAddress", () => {
  it("1. a default saved address is selected and fills every field it has", () => {
    const { result } = renderHook(() => useCheckoutAddress([OFFICE, HOME], false));
    expect(result.current.choice).toBe(HOME.id);
    expect(result.current.fields).toEqual({
      address: "Blk 100 Tampines St 11",
      postalCode: "521100",
      unitNumber: "#03-04",
    });
    expect(result.current.instructions).toBe("Call on arrival");
    expect(result.current.useSavedId).toBe(true);
  });

  it("2. saved addresses that arrive after the first render fill the form", () => {
    const { result, rerender } = renderHook(({ list }) => useCheckoutAddress(list, false), {
      initialProps: { list: [] as SavedAddress[] },
    });
    expect(result.current.choice).toBeNull();
    expect(result.current.fields.address).toBe("");
    rerender({ list: [OFFICE, HOME] });
    expect(result.current.choice).toBe(HOME.id);
    expect(result.current.fields.postalCode).toBe("521100");
  });

  it("3–4. choosing address B replaces A in every field, leaving nothing of A behind", () => {
    const { result } = renderHook(() => useCheckoutAddress([HOME, OFFICE], false));
    act(() => result.current.selectSaved(OFFICE.id));
    expect(result.current.choice).toBe(OFFICE.id);
    expect(result.current.fields).toEqual({
      address: "10 Bayfront Avenue",
      postalCode: "018956",
      unitNumber: "",
    });
    // Home's instructions came from Home, so they don't follow to Office.
    expect(result.current.instructions).toBe("");
    act(() => result.current.selectSaved(HOME.id));
    expect(result.current.fields.unitNumber).toBe("#03-04");
    expect(result.current.instructions).toBe("Call on arrival");
  });

  it("instructions the customer typed themselves are kept when the address changes", () => {
    const { result } = renderHook(() => useCheckoutAddress([HOME, OFFICE], false));
    act(() => result.current.setInstructions("Leave with security"));
    act(() => result.current.selectSaved(OFFICE.id));
    expect(result.current.instructions).toBe("Leave with security");
  });

  it("7. a manual edit survives re-renders and refetched (equal) address data", () => {
    const { result, rerender } = renderHook(({ list }) => useCheckoutAddress(list, false), {
      initialProps: { list: [HOME, OFFICE] },
    });
    act(() => result.current.setField("unitNumber", "#09-12"));
    expect(result.current.edited).toBe(true);
    expect(result.current.useSavedId).toBe(false);
    rerender({ list: [HOME, OFFICE] });
    rerender({ list: [{ ...HOME }, { ...OFFICE }] }); // a refetch: new objects, same data
    rerender({ list: [{ ...HOME, label: "My home" }, { ...OFFICE }] }); // even changed data
    expect(result.current.fields.unitNumber).toBe("#09-12");
    expect(result.current.choice).toBe(HOME.id);
  });

  it("an unedited selection follows its saved address when that address's data changes", () => {
    const { result, rerender } = renderHook(({ list }) => useCheckoutAddress(list, false), {
      initialProps: { list: [HOME] },
    });
    rerender({ list: [{ ...HOME, postalCode: "521101" }] });
    expect(result.current.fields.postalCode).toBe("521101");
  });

  it("8. choosing another saved address replaces a manual edit", () => {
    const { result } = renderHook(() => useCheckoutAddress([HOME, OFFICE], false));
    act(() => result.current.setField("address", "Somewhere else 1"));
    act(() => result.current.selectSaved(OFFICE.id));
    expect(result.current.fields.address).toBe("10 Bayfront Avenue");
    expect(result.current.edited).toBe(false);
    // And re-choosing the edited one restores its saved values.
    act(() => result.current.setField("address", "Somewhere else 1"));
    act(() => result.current.selectSaved(OFFICE.id));
    expect(result.current.fields.address).toBe("10 Bayfront Avenue");
  });

  it("'Use another address' starts blank instead of keeping the saved address", () => {
    const { result } = renderHook(() => useCheckoutAddress([HOME], false));
    act(() => result.current.selectOther());
    expect(result.current.fields).toEqual({ address: "", postalCode: "", unitNumber: "" });
    expect(result.current.instructions).toBe("");
    expect(result.current.useSavedId).toBe(false);
  });

  it("a selected address that disappears falls back to the default", () => {
    const { result, rerender } = renderHook(({ list }) => useCheckoutAddress(list, false), {
      initialProps: { list: [HOME, OFFICE] },
    });
    act(() => result.current.selectSaved(OFFICE.id));
    rerender({ list: [HOME] });
    expect(result.current.choice).toBe(HOME.id);
  });

  it("9. guests always type their address", () => {
    const { result } = renderHook(() => useCheckoutAddress([], true));
    expect(result.current.choice).toBe("other");
    expect(result.current.fields.address).toBe("");
  });
});

// ===== The checkout itself =====

const WIN = "44444444-4444-4444-8444-444444444444";
const ITEM = "55555555-5555-4555-8555-555555555555";
const cart: CartLine[] = [
  {
    key: "k",
    menuItemId: ITEM,
    name: "Mee Goreng",
    categoryName: "Mains",
    optionIds: [],
    optionNames: [],
    quantity: 1,
    notes: null,
    displayUnitCents: 1000,
    gstApplicable: true,
  },
];
const okQuote = (address: string, postal: string, restricted: boolean): OkQuote => ({
  ok: true,
  order_type: "DELIVERY",
  fulfilment_date: "2026-12-10",
  fulfilment_time: "11:00",
  status: restricted ? "PENDING_REVIEW" : "AWAITING_PAYMENT",
  review_reason: restricted ? "DELIVERY_QUOTE_REQUIRED" : null,
  payment_required_now: !restricted,
  total_is_final: !restricted,
  subtotal_cents: 1000,
  delivery_fee_cents: 1200,
  extra_delivery_fee_cents: 0,
  gst_rate_bp: 900,
  gst_cents: 198,
  total_cents: 2398,
  items: [
    {
      menu_item_id: ITEM,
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
    delivery_address: address,
    postal_code: postal,
    unit_number: null,
    delivery_instructions: null,
    saved_address_id: null,
    delivery_window_id: WIN,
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
    restricted,
  },
});

const wrap = (ui: ReactNode) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      {ui}
    </QueryClientProvider>,
  );

const account = (addresses: SavedAddress[]) => ({
  kind: "account" as const,
  name: "Aisyah",
  email: "a@x.co",
  mobile: "98765432",
  addresses,
});

async function chooseDateAndWindow() {
  fireEvent.click(screen.getByRole("button", { name: /December 10th, 2026/ }));
  fireEvent.click(await screen.findByLabelText("11:00 AM – 12:00 PM"));
}

const lastQuoteOrder = (f: typeof fns.quoteMine) =>
  (f.mock.calls.at(-1)?.[0] as { data: { order: Record<string, unknown> } }).data.order;

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse("2026-12-06T02:00:00Z"), shouldAdvanceTime: true });
  for (const f of Object.values(fns)) f.mockReset();
  fns.windows.mockResolvedValue({
    date: "2026-12-10",
    date_flag: null,
    windows: [{ id: WIN, start_time: "11:00", end_time: "12:00", available: true }],
  });
});
afterEach(() => vi.useRealTimers());

describe("signed-in Delivery checkout address", () => {
  const props = {
    type: "DELIVERY" as const,
    cart,
    onCartChange: vi.fn(),
    onChangeIdentity: vi.fn(),
    onBackToMenu: vi.fn(),
    onCreated: vi.fn(),
  };

  it("1. shows the default address filled in, and quotes it by its saved id", async () => {
    fns.quoteMine.mockResolvedValue({ ok: true, quote: okQuote(HOME.address, "521100", false) });
    wrap(<FoodCheckout {...props} identity={account([OFFICE, HOME])} />);
    expect(screen.getByRole("radio", { name: /^Home/ })).toBeChecked();
    expect(screen.getByLabelText("Street address or block")).toHaveValue(HOME.address);
    expect(screen.getByLabelText("Postal code")).toHaveValue("521100");
    expect(screen.getByLabelText(/Unit number/)).toHaveValue("#03-04");
    expect(screen.getByLabelText(/Delivery instructions/)).toHaveValue("Call on arrival");
    expect(screen.getByTestId("address-source")).toHaveTextContent("Filled in from your saved");
    await chooseDateAndWindow();
    await waitFor(() => expect(fns.quoteMine).toHaveBeenCalled());
    expect(lastQuoteOrder(fns.quoteMine)).toMatchObject({ saved_address_id: HOME.id });
    expect(lastQuoteOrder(fns.quoteMine)).not.toHaveProperty("delivery_address");
  });

  it("2. addresses that arrive after the first render fill the form", () => {
    const { rerender } = wrap(<FoodCheckout {...props} identity={account([])} />);
    expect(screen.getByLabelText("Street address or block")).toHaveValue("");
    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <FoodCheckout {...props} identity={account([HOME, OFFICE])} />
      </QueryClientProvider>,
    );
    expect(screen.getByLabelText("Street address or block")).toHaveValue(HOME.address);
  });

  it("3–6. choosing another address re-quotes it and never shows the old restricted result", async () => {
    // Office (Marina Bay Sands) is a restricted location; Home isn't. The new quote is held so
    // the screen in between can be checked.
    let releaseHome: (v: unknown) => void = () => {};
    fns.quoteMine.mockImplementation(({ data }: { data: { order: Record<string, unknown> } }) =>
      data.order["saved_address_id"] === OFFICE.id
        ? Promise.resolve({ ok: true, quote: okQuote(OFFICE.address, "018956", true) })
        : new Promise((r) => {
            releaseHome = r;
          }),
    );
    wrap(<FoodCheckout {...props} identity={account([OFFICE, { ...HOME, isDefault: false }])} />);
    // Office is listed first and nothing is default, so Office starts selected.
    expect(screen.getByLabelText("Street address or block")).toHaveValue(OFFICE.address);
    await chooseDateAndWindow();
    expect(await screen.findByText("Delivery quote required", {}, { timeout: 3000 })).toBeVisible();

    fireEvent.click(screen.getByRole("radio", { name: /^Home/ }));
    expect(screen.getByLabelText("Street address or block")).toHaveValue(HOME.address);
    expect(screen.getByLabelText("Postal code")).toHaveValue("521100");
    expect(screen.getByLabelText(/Unit number/)).toHaveValue("#03-04");
    // Straight away, before Home's quote arrives: no restricted note, no old total, no ordering.
    expect(screen.queryByText("Delivery quote required")).toBeNull();
    expect(screen.queryByTestId("order-quote")).toBeNull();
    expect(screen.getByText("Getting PU3's price…")).toBeVisible();
    expect(screen.getByRole("button", { name: /Place order|Send order/ })).toBeDisabled();
    await waitFor(() =>
      expect(lastQuoteOrder(fns.quoteMine)).toMatchObject({ saved_address_id: HOME.id }),
    );
    expect(screen.queryByText("Delivery quote required")).toBeNull();
    act(() => releaseHome({ ok: true, quote: okQuote(HOME.address, "521100", false) }));
    await screen.findByTestId("order-quote");
    expect(screen.queryByText("Delivery quote required")).toBeNull();
    expect(screen.getByRole("button", { name: "Place order" })).toBeEnabled();
  });

  it("7–8. an edited address is quoted as typed and kept until another address is chosen", async () => {
    fns.quoteMine.mockResolvedValue({ ok: true, quote: okQuote("x", "521100", false) });
    const { rerender } = wrap(<FoodCheckout {...props} identity={account([HOME, OFFICE])} />);
    await chooseDateAndWindow();
    fireEvent.change(screen.getByLabelText(/Unit number/), { target: { value: "#09-12" } });
    expect(screen.getByTestId("address-source")).toHaveTextContent("Edited for this order only");
    await waitFor(() =>
      expect(lastQuoteOrder(fns.quoteMine)).toMatchObject({
        delivery_address: HOME.address,
        postal_code: "521100",
        unit_number: "#09-12",
      }),
    );
    expect(lastQuoteOrder(fns.quoteMine)).not.toHaveProperty("saved_address_id");
    // An unrelated re-render (e.g. account data refetched) leaves the edit alone.
    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <FoodCheckout {...props} identity={account([{ ...HOME }, { ...OFFICE }])} />
      </QueryClientProvider>,
    );
    fireEvent.change(screen.getByRole("textbox", { name: "Order notes" }), {
      target: { value: "Thanks" },
    });
    expect(screen.getByLabelText(/Unit number/)).toHaveValue("#09-12");
    // Choosing Office replaces the edit.
    fireEvent.click(screen.getByRole("radio", { name: /^Office/ }));
    expect(screen.getByLabelText(/Unit number/)).toHaveValue("");
    expect(screen.getByLabelText("Street address or block")).toHaveValue(OFFICE.address);
    // "Use the saved address again" isn't offered once nothing is edited.
    expect(screen.queryByRole("button", { name: "Use the saved address again" })).toBeNull();
  });

  it("9. guest checkout: a typed address, no saved choices, sent as typed", async () => {
    fns.quoteGuest.mockResolvedValue({ ok: true, quote: okQuote("Blk 1", "521100", false) });
    wrap(
      <FoodCheckout
        {...props}
        identity={{
          kind: "guest",
          contact: { guest_name: "Lin", guest_mobile: "98765432", guest_email: "l@x.co" },
        }}
      />,
    );
    expect(screen.queryByRole("radio", { name: /Use another address/ })).toBeNull();
    expect(screen.queryByTestId("address-source")).toBeNull();
    expect(screen.getByLabelText("Street address or block")).toHaveValue("");
    await chooseDateAndWindow();
    fireEvent.change(screen.getByLabelText("Street address or block"), {
      target: { value: "Blk 1 Tampines" },
    });
    fireEvent.change(screen.getByLabelText("Postal code"), { target: { value: "521100" } });
    await waitFor(() => expect(fns.quoteGuest).toHaveBeenCalled());
    expect(lastQuoteOrder(fns.quoteGuest)).toMatchObject({
      delivery_address: "Blk 1 Tampines",
      postal_code: "521100",
    });
    expect(fns.quoteMine).not.toHaveBeenCalled();
  });
});
