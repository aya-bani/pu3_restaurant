import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  addToCart,
  isOptionalSingleOption,
  type CartLine,
  type MenuCategory,
  type MenuItem,
} from "@/lib/food-orders";

// An optional group with one option (min 0, max 1) is a checkbox the customer can tick and
// untick; every other kind of group keeps its existing controls.
const fns = vi.hoisted(() => ({ quoteGuest: vi.fn() }));
vi.mock("@tanstack/react-start", () => {
  const chain = (): unknown => new Proxy(() => undefined, { get: () => chain });
  return { useServerFn: (f: unknown) => f, createServerFn: chain, createMiddleware: chain };
});
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
}));
vi.mock("@/lib/food-orders.functions", () => ({
  getDeliveryWindows: vi.fn(),
  quoteMyFoodOrder: vi.fn(),
  quoteGuestFoodOrder: fns.quoteGuest,
  createMyFoodOrder: vi.fn(),
  createGuestFoodOrder: vi.fn(),
}));

const { MenuBrowser } = await import("@/components/food/menu-browser");
const { FoodCheckout } = await import("@/components/food/checkout");

const id = (n: number) => `${String(n).repeat(8)}-0000-4000-8000-000000000000`;
const item = (over: Partial<MenuItem> & Pick<MenuItem, "id" | "name">): MenuItem => ({
  description: null,
  base_price_cents: 5000,
  gst_applicable: true,
  is_available: true,
  minimum_quantity: 1,
  option_groups: [],
  ...over,
});
const SOTONG = id(1);
const AMBENG = item({
  id: id(2),
  name: "Ambeng Royal - 2 Pax",
  option_groups: [
    {
      id: "nobeef",
      name: "No Beef Option",
      min_select: 0,
      max_select: 1,
      options: [
        { id: SOTONG, name: "Change to Sambal Sotong and Sambal Telur", price_delta_cents: 0 },
      ],
    },
  ],
});
const FISH = item({
  id: id(3),
  name: "Fish Ambeng",
  option_groups: [
    {
      id: "fish",
      name: "Fish",
      min_select: 1,
      max_select: 1,
      options: [
        { id: id(4), name: "Fried Fish", price_delta_cents: 0 },
        { id: id(5), name: "Fish Belado", price_delta_cents: 0 },
      ],
    },
  ],
});
const BENTO = item({
  id: id(6),
  name: "Executive Bento",
  base_price_cents: 1500,
  option_groups: [
    {
      id: "main",
      name: "Main Choice",
      min_select: 1,
      max_select: 1,
      options: [
        { id: id(7), name: "Ayam Masak Merah", price_delta_cents: 0 },
        { id: id(8), name: "Beef Rendang", price_delta_cents: 0 },
      ],
    },
    {
      id: "side",
      name: "Side Choice",
      min_select: 1,
      max_select: 1,
      options: [
        { id: id(9), name: "Sayur Lodeh", price_delta_cents: 0 },
        { id: "aaaaaaaa-0000-4000-8000-000000000000", name: "Begedil", price_delta_cents: 0 },
      ],
    },
  ],
});
const NASI = item({
  id: "bbbbbbbb-0000-4000-8000-000000000000",
  name: "Nasi Lemak",
  base_price_cents: 1200,
  option_groups: [
    {
      id: "addons",
      name: "Add-ons",
      min_select: 0,
      max_select: 2,
      options: [
        { id: "cccccccc-0000-4000-8000-000000000000", name: "Extra egg", price_delta_cents: 100 },
        { id: "dddddddd-0000-4000-8000-000000000000", name: "Extra sambal", price_delta_cents: 50 },
      ],
    },
    {
      id: "drink",
      name: "Drink",
      min_select: 0,
      max_select: 1,
      options: [
        { id: "eeeeeeee-0000-4000-8000-000000000000", name: "Teh", price_delta_cents: 150 },
        { id: "ffffffff-0000-4000-8000-000000000000", name: "Kopi", price_delta_cents: 150 },
      ],
    },
  ],
});
const PAID_EXTRA = item({
  id: id(7).replace("7", "1"),
  name: "Mee Rebus",
  base_price_cents: 800,
  option_groups: [
    {
      id: "egg",
      name: "Egg",
      min_select: 0,
      max_select: 1,
      options: [{ id: id(8).replace("8", "2"), name: "Add egg", price_delta_cents: 100 }],
    },
  ],
});
const menu: MenuCategory[] = [
  { id: "c", name: "Sets", description: null, items: [AMBENG, FISH, BENTO, NASI, PAID_EXTRA] },
];

const open = (name: string) => {
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${name},`) }));
  return screen.getByRole("dialog");
};
const addButton = (d: HTMLElement) => within(d).getByRole("button", { name: /^Add to cart/ });

describe("which groups are a single tick box", () => {
  it("only one option, min 0, max 1", () => {
    expect(isOptionalSingleOption(AMBENG.option_groups[0]!)).toBe(true);
    expect(isOptionalSingleOption(FISH.option_groups[0]!)).toBe(false); // required, two options
    expect(isOptionalSingleOption(NASI.option_groups[0]!)).toBe(false); // up to 2
    expect(isOptionalSingleOption(NASI.option_groups[1]!)).toBe(false); // optional, two options
    expect(isOptionalSingleOption({ ...AMBENG.option_groups[0]!, min_select: 1 })).toBe(false);
  });
});

describe("optional single-option modifier", () => {
  it("1–5. a checkbox, unchecked by default, that can be ticked, unticked and ticked again", () => {
    const onAdd = vi.fn();
    render(<MenuBrowser menu={menu} gstRateBp={900} onAdd={onAdd} />);
    const d = open("Ambeng Royal - 2 Pax");
    expect(within(d).getByText("No Beef Option")).toBeVisible();
    expect(within(d).getByText("(optional, tick to choose)")).toBeVisible();
    const box = within(d).getByRole("checkbox", {
      name: "Change to Sambal Sotong and Sambal Telur",
    });
    expect(within(d).queryByRole("radio")).toBeNull();
    expect(box).not.toBeChecked();
    fireEvent.click(box);
    expect(box).toBeChecked();
    fireEvent.click(box);
    expect(box).not.toBeChecked();
    fireEvent.click(box);
    expect(box).toBeChecked();
    fireEvent.click(addButton(d));
    expect(onAdd).toHaveBeenCalledWith(
      expect.objectContaining({
        optionIds: [SOTONG],
        optionNames: ["Change to Sambal Sotong and Sambal Telur"],
      }),
    );
  });

  it("4. unticked, nothing is sent for the group", () => {
    const onAdd = vi.fn();
    render(<MenuBrowser menu={menu} gstRateBp={900} onAdd={onAdd} />);
    const d = open("Ambeng Royal - 2 Pax");
    const box = within(d).getByRole("checkbox");
    fireEvent.click(box);
    fireEvent.click(box);
    fireEvent.click(addButton(d));
    expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ optionIds: [], optionNames: [] }));
  });

  it("6. a $0 option leaves the price alone; a priced one still adds its price", () => {
    render(<MenuBrowser menu={menu} gstRateBp={900} onAdd={vi.fn()} />);
    let d = open("Ambeng Royal - 2 Pax");
    const before = addButton(d).textContent;
    expect(before).toBe("Add to cart · $54.50 incl. GST");
    fireEvent.click(within(d).getByRole("checkbox"));
    expect(addButton(d).textContent).toBe(before);
    fireEvent.keyDown(d, { key: "Escape" });
    d = open("Mee Rebus");
    expect(addButton(d).textContent).toBe("Add to cart · $8.72 incl. GST");
    fireEvent.click(within(d).getByRole("checkbox", { name: /Add egg/ }));
    expect(addButton(d).textContent).toBe("Add to cart · $9.81 incl. GST");
  });

  it("9. a required one-of-N choice stays a compulsory single choice", () => {
    const onAdd = vi.fn();
    render(<MenuBrowser menu={menu} gstRateBp={900} onAdd={onAdd} />);
    const d = open("Fish Ambeng");
    const radios = within(d).getAllByRole("radio");
    expect(radios).toHaveLength(2);
    expect(within(d).queryByRole("checkbox")).toBeNull();
    expect(within(d).getByText("(choose 1)")).toBeVisible();
    expect(radios[0]).toBeChecked(); // preselected, as before
    fireEvent.click(radios[1]!);
    expect(radios[0]).not.toBeChecked();
    fireEvent.click(radios[1]!); // clicking again keeps exactly one chosen
    expect(radios[1]).toBeChecked();
    fireEvent.click(addButton(d));
    expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ optionIds: [id(5)] }));
  });

  it("10. Executive Bento's main and side choices are still each exactly one", () => {
    const onAdd = vi.fn();
    render(<MenuBrowser menu={menu} gstRateBp={900} onAdd={onAdd} />);
    const d = open("Executive Bento");
    const main = within(within(d).getByRole("group", { name: /Main Choice/ })).getAllByRole(
      "radio",
    );
    const side = within(within(d).getByRole("group", { name: /Side Choice/ })).getAllByRole(
      "radio",
    );
    expect(main).toHaveLength(2);
    expect(side).toHaveLength(2);
    fireEvent.click(main[1]!);
    fireEvent.click(side[1]!);
    fireEvent.click(addButton(d));
    expect(onAdd).toHaveBeenCalledWith(
      expect.objectContaining({
        optionIds: [id(8), "aaaaaaaa-0000-4000-8000-000000000000"],
      }),
    );
  });

  it("11. optional groups with several options keep their existing controls", () => {
    const onAdd = vi.fn();
    render(<MenuBrowser menu={menu} gstRateBp={900} onAdd={onAdd} />);
    const d = open("Nasi Lemak");
    const addons = within(d).getByRole("group", { name: /Add-ons/ });
    expect(within(addons).getAllByRole("checkbox")).toHaveLength(2);
    expect(within(d).getByText("(optional, up to 2)")).toBeVisible();
    const drink = within(d).getByRole("group", { name: /Drink/ });
    expect(within(drink).getAllByRole("radio")).toHaveLength(2);
    expect(within(drink).getByText("(optional)")).toBeVisible();
    fireEvent.click(within(addons).getByRole("checkbox", { name: /Extra egg/ }));
    fireEvent.click(within(drink).getByRole("radio", { name: /Kopi/ }));
    fireEvent.click(addButton(d));
    expect(onAdd).toHaveBeenCalledWith(
      expect.objectContaining({
        optionIds: ["cccccccc-0000-4000-8000-000000000000", "ffffffff-0000-4000-8000-000000000000"],
      }),
    );
  });
});

describe("the ticked substitution in the cart and the order sent", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: Date.parse("2026-12-06T02:00:00Z"), shouldAdvanceTime: true });
    fns.quoteGuest.mockReset();
    fns.quoteGuest.mockResolvedValue({ ok: false, reason: "time_in_past", message: "x" });
  });
  afterEach(() => vi.useRealTimers());

  it("7–8. shows on the cart line and is sent with the item's option ids", async () => {
    const cart: CartLine[] = addToCart([], {
      menuItemId: AMBENG.id,
      name: AMBENG.name,
      categoryName: "Sets",
      optionIds: [SOTONG],
      optionNames: ["Change to Sambal Sotong and Sambal Telur"],
      quantity: 1,
      notes: null,
      displayUnitCents: 5000,
      gstApplicable: true,
    });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <FoodCheckout
          type="TAKEAWAY"
          identity={{
            kind: "guest",
            contact: { guest_name: "Lin", guest_mobile: "98765432", guest_email: "l@x.co" },
          }}
          cart={cart}
          onCartChange={vi.fn()}
          onChangeIdentity={vi.fn()}
          onBackToMenu={vi.fn()}
          onCreated={vi.fn()}
        />
      </QueryClientProvider>,
    );
    const cartList = screen.getByRole("list", { name: "Cart" });
    expect(cartList).toHaveTextContent("Change to Sambal Sotong and Sambal Telur");
    fireEvent.click(screen.getByRole("button", { name: /December 10th, 2026/ }));
    fireEvent.change(screen.getByRole("combobox", { name: "Pickup time" }), {
      target: { value: "12:00" },
    });
    await waitFor(() => expect(fns.quoteGuest).toHaveBeenCalled());
    const sent = (fns.quoteGuest.mock.calls.at(-1)![0] as { data: { order: { items: unknown } } })
      .data.order.items;
    expect(sent).toEqual([{ menu_item_id: AMBENG.id, quantity: 1, option_ids: [SOTONG] }]);
  });
});
