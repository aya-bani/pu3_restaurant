import { describe, expect, it } from "vitest";

import {
  applyMenuImport,
  createItem,
  deleteMenuRow,
  loadCatalogue,
  reorder,
  setActive,
  updateItem,
} from "@/lib/menu-admin.server";
import { fail, fakeSupabase, ok, type Call } from "./fake-supabase";
import { CAT, ITEM } from "./menu-fixtures";

const ME = "99999999-9999-4999-8999-999999999999";
const permissions = (held: string[]) => (args: unknown) =>
  ok(held.includes((args as { _permission: string })._permission));
const counted = (n: number) => ({ data: null, error: null, count: n }) as ReturnType<typeof ok>;
const writes = (calls: Call[]) =>
  calls.filter(
    (c) =>
      c.kind === "from" && c.ops.some((o) => ["insert", "update", "delete"].includes(o.method)),
  );
const op = (c: Call | undefined, method: string) =>
  c?.ops.find((o) => o.method === method)?.args[0];

const catRow = { id: CAT, name: "Mains", description: null, display_order: 10, is_active: true };
const itemRow = (over: Record<string, unknown> = {}) => ({
  id: ITEM,
  category_id: CAT,
  name: "Mee Goreng",
  description: null,
  base_price_cents: 900,
  gst_applicable: false,
  is_active: true,
  is_available: true,
  minimum_quantity: 1,
  display_order: 10,
  ...over,
});

const itemInput = {
  categoryId: CAT,
  name: "Mee Goreng",
  description: null,
  basePriceCents: 1050,
  gstApplicable: false,
  isActive: true,
  isAvailable: true,
  minimumQuantity: 1,
};

describe("who can manage the menu", () => {
  it("orders.manage alone can't open or change the catalogue, and nothing is read or written", async () => {
    const { client, calls } = fakeSupabase({
      rpc: { has_permission: permissions(["orders.manage", "orders.read"]) },
    });
    expect(await loadCatalogue(client, ME)).toEqual({ allowed: false });
    expect(await createItem(client, ME, itemInput)).toEqual({
      ok: false,
      message: "You need “Manage settings” to change the menu.",
    });
    expect(await setActive(client, ME, "menu_items", ITEM, false)).toMatchObject({ ok: false });
    expect(await deleteMenuRow(client, ME, "menu_categories", CAT)).toMatchObject({ ok: false });
    expect(calls.some((c) => c.kind === "from")).toBe(false);
  });

  it("a database refusal (row rules) is reported as a permission problem", async () => {
    const { client } = fakeSupabase({
      rpc: { has_permission: permissions(["settings.manage"]) },
      tables: {
        menu_items: [
          ok([]),
          fail('new row violates row-level security policy for table "menu_items"', "42501"),
        ],
      },
    });
    expect(await createItem(client, ME, itemInput)).toEqual({
      ok: false,
      message: "You need “Manage settings” to change the menu.",
    });
  });
});

describe("loading the catalogue", () => {
  it("nests and orders categories, items, groups and options, with the database's GST rate", async () => {
    const { client, calls } = fakeSupabase({
      rpc: { has_permission: permissions(["settings.manage"]) },
      tables: {
        menu_categories: ok([{ ...catRow, id: "c2", name: "Drinks", display_order: 20 }, catRow]),
        menu_items: ok([
          itemRow({ id: "i2", name: "B", display_order: 5 }),
          itemRow({ name: "A", display_order: 5, is_active: false }),
        ]),
        menu_modifier_groups: ok([
          {
            id: "g",
            menu_item_id: "i2",
            name: "Protein",
            min_select: 1,
            max_select: 1,
            display_order: 0,
            is_active: true,
          },
        ]),
        menu_modifier_options: ok([
          {
            id: "o2",
            group_id: "g",
            name: "Beef",
            price_delta_cents: 200,
            display_order: 20,
            is_active: true,
          },
          {
            id: "o1",
            group_id: "g",
            name: "Chicken",
            price_delta_cents: 0,
            display_order: 10,
            is_active: true,
          },
        ]),
        food_order_settings: ok({ value_int: 900 }),
      },
    });
    const r = await loadCatalogue(client, ME);
    if (!r.allowed) throw new Error("expected access");
    expect(r.gstRateBp).toBe(900);
    expect(r.canSeeOrderHistory).toBe(false);
    expect(r.categories.map((c) => c.name)).toEqual(["Mains", "Drinks"]);
    expect(
      r.categories[0]!.items.map((i) => [i.name, i.isActive, i.gstApplicable, i.orderedCount]),
    ).toEqual([
      ["A", false, false, null],
      ["B", true, false, null],
    ]);
    expect(r.categories[0]!.items[1]!.groups[0]!.options.map((o) => o.name)).toEqual([
      "Chicken",
      "Beef",
    ]);
    // Without orders access, past order lines are never read.
    expect(calls.some((c) => c.name === "food_order_items")).toBe(false);
  });
});

describe("changing items", () => {
  it("creates an item last in its category with cents before GST and the GST flag as given", async () => {
    const { client, calls } = fakeSupabase({
      rpc: { has_permission: permissions(["settings.manage"]) },
      tables: {
        menu_items: [ok([{ display_order: 10 }, { display_order: 30 }]), ok({ id: "new" })],
      },
    });
    expect(await createItem(client, ME, itemInput)).toEqual({ ok: true, id: "new" });
    expect(op(writes(calls)[0], "insert")).toEqual({
      category_id: CAT,
      name: "Mee Goreng",
      description: null,
      base_price_cents: 1050,
      gst_applicable: false,
      is_active: true,
      is_available: true,
      minimum_quantity: 1,
      display_order: 40,
    });
  });

  it("creates an item with a minimum quantity of 10 and can change it to another valid value", async () => {
    const created = fakeSupabase({
      rpc: { has_permission: permissions(["settings.manage"]) },
      tables: { menu_items: [ok([]), ok({ id: "veg" })] },
    });
    expect(
      await createItem(created.client, ME, {
        ...itemInput,
        name: "Vegetarian Set Meal",
        minimumQuantity: 10,
      }),
    ).toEqual({ ok: true, id: "veg" });
    expect(op(writes(created.calls)[0], "insert")).toMatchObject({
      name: "Vegetarian Set Meal",
      minimum_quantity: 10,
    });

    const edited = fakeSupabase({
      rpc: { has_permission: permissions(["settings.manage"]) },
      tables: { menu_items: [ok({ category_id: CAT }), ok([{ id: ITEM }])] },
    });
    expect(
      await updateItem(edited.client, ME, { id: ITEM, ...itemInput, minimumQuantity: 6 }),
    ).toEqual({ ok: true });
    expect(op(writes(edited.calls)[0], "update")).toMatchObject({ minimum_quantity: 6 });
  });

  it("the catalogue carries each item's minimum quantity", async () => {
    const { client } = fakeSupabase({
      rpc: { has_permission: permissions(["settings.manage"]) },
      tables: {
        menu_categories: ok([catRow]),
        menu_items: ok([itemRow({ minimum_quantity: 10 })]),
        menu_modifier_groups: ok([]),
        menu_modifier_options: ok([]),
        food_order_settings: ok({ value_int: 900 }),
      },
    });
    const c = await loadCatalogue(client, ME);
    expect(c.allowed && c.categories[0]!.items[0]!.minimumQuantity).toBe(10);
  });

  it("an edit keeps GST off and the order unless the category changes", async () => {
    const same = fakeSupabase({
      rpc: { has_permission: permissions(["settings.manage"]) },
      tables: { menu_items: [ok({ category_id: CAT }), ok([{ id: ITEM }])] },
    });
    expect(
      await updateItem(same.client, ME, { id: ITEM, ...itemInput, basePriceCents: 1100 }),
    ).toEqual({ ok: true });
    const sent = op(writes(same.calls)[0], "update") as Record<string, unknown>;
    expect(sent).toMatchObject({ base_price_cents: 1100, gst_applicable: false });
    expect(sent).not.toHaveProperty("display_order");

    const OTHER = "33333333-3333-4333-8333-333333333333";
    const moved = fakeSupabase({
      rpc: { has_permission: permissions(["settings.manage"]) },
      tables: {
        menu_items: [ok({ category_id: CAT }), ok([{ display_order: 70 }]), ok([{ id: ITEM }])],
      },
    });
    await updateItem(moved.client, ME, { id: ITEM, ...itemInput, categoryId: OTHER });
    expect(op(writes(moved.calls)[0], "update")).toMatchObject({
      category_id: OTHER,
      display_order: 80,
    });
  });

  it("an update that matches no row says so instead of claiming success", async () => {
    const { client } = fakeSupabase({
      rpc: { has_permission: permissions(["settings.manage"]) },
      tables: { menu_items: ok([]) },
    });
    expect(await setActive(client, ME, "menu_items", ITEM, false)).toMatchObject({
      ok: false,
      message: expect.stringMatching(/wasn't found/),
    });
  });

  it("reordering writes each changed display order", async () => {
    const { client, calls } = fakeSupabase({
      rpc: { has_permission: permissions(["settings.manage"]) },
    });
    await reorder(client, ME, "menu_modifier_options", [
      { id: "a", displayOrder: 20 },
      { id: "b", displayOrder: 10 },
    ]);
    expect(writes(calls).map((c) => [c.name, op(c, "update"), op(c, "eq")])).toEqual([
      ["menu_modifier_options", { display_order: 20 }, "id"],
      ["menu_modifier_options", { display_order: 10 }, "id"],
    ]);
  });
});

describe("removing safely", () => {
  const manager = permissions(["settings.manage"]);

  it("a category with items (inactive ones too) is not removed", async () => {
    const { client, calls } = fakeSupabase({
      rpc: { has_permission: manager },
      tables: { menu_items: counted(2) },
    });
    expect(await deleteMenuRow(client, ME, "menu_categories", CAT)).toMatchObject({
      ok: false,
      message: expect.stringMatching(/still has 2 items/),
    });
    expect(writes(calls)).toEqual([]);
  });

  it("an item is removed only when staff can see orders and it was never ordered", async () => {
    const blind = fakeSupabase({ rpc: { has_permission: manager } });
    expect(await deleteMenuRow(blind.client, ME, "menu_items", ITEM)).toMatchObject({
      ok: false,
      message: expect.stringMatching(/Deactivate it instead/),
    });
    expect(writes(blind.calls)).toEqual([]);

    const both = permissions(["settings.manage", "orders.read"]);
    const ordered = fakeSupabase({
      rpc: { has_permission: both },
      tables: { food_order_items: counted(3) },
    });
    expect(await deleteMenuRow(ordered.client, ME, "menu_items", ITEM)).toMatchObject({
      ok: false,
      message: expect.stringMatching(/on 3 past order lines/),
    });
    expect(writes(ordered.calls)).toEqual([]);

    const unused = fakeSupabase({
      rpc: { has_permission: both },
      tables: { food_order_items: counted(0), menu_items: ok([{ id: ITEM }]) },
    });
    expect(await deleteMenuRow(unused.client, ME, "menu_items", ITEM)).toEqual({ ok: true });
    expect(writes(unused.calls).map((c) => c.name)).toEqual(["menu_items"]);
  });

  it("the database's foreign-key refusal is explained, not shown raw", async () => {
    const { client } = fakeSupabase({
      rpc: { has_permission: manager },
      tables: {
        menu_items: counted(0),
        menu_categories: fail("violates foreign key constraint", "23503"),
      },
    });
    expect(await deleteMenuRow(client, ME, "menu_categories", CAT)).toMatchObject({
      ok: false,
      message: expect.stringMatching(/Deactivate it instead/),
    });
  });
});

describe("bulk import writes", () => {
  const csv =
    "category,item,price,gst_applicable\nMains,Mee Goreng,10.50,no\nMains,Nasi Lemak,12.00,yes";
  const catalogue = {
    menu_categories: ok([catRow]),
    menu_modifier_groups: ok([]),
    menu_modifier_options: ok([]),
    food_order_settings: ok({ value_int: 900 }),
  };

  it("skips an existing item unless it was chosen for update, and creates the new one", async () => {
    const { client, calls } = fakeSupabase({
      rpc: { has_permission: permissions(["settings.manage"]) },
      tables: {
        ...catalogue,
        menu_items: [ok([itemRow()]), ok([{ display_order: 10 }]), ok({ id: "new" })],
      },
    });
    const r = await applyMenuImport(client, ME, csv, []);
    expect(r).toMatchObject({
      ok: true,
      summary: { itemsCreated: 1, itemsSkipped: 1, itemsUpdated: 0, categoriesCreated: 0 },
    });
    const w = writes(calls);
    expect(
      w.map((c) => c.ops.find((o) => ["insert", "update"].includes(o.method))?.method),
    ).toEqual(["insert"]);
    expect(op(w[0], "insert")).toMatchObject({
      name: "Nasi Lemak",
      base_price_cents: 1200,
      gst_applicable: true,
      minimum_quantity: 1,
    });
  });

  it("imports a minimum quantity of 10, and a blank minimum updates an existing item to 1", async () => {
    const { client, calls } = fakeSupabase({
      rpc: { has_permission: permissions(["settings.manage"]) },
      tables: {
        ...catalogue,
        menu_items: [
          ok([itemRow({ minimum_quantity: 10 })]),
          ok({ category_id: CAT }),
          ok([{ id: ITEM }]),
          ok([]),
          ok({ id: "veg" }),
        ],
      },
    });
    const r = await applyMenuImport(
      client,
      ME,
      "category,item,price,minimum_quantity\nMains,Mee Goreng,10.50,\nMains,Vegetarian Set Meal,8,10",
      ["mains␟mee goreng"],
    );
    expect(r).toMatchObject({ ok: true, summary: { itemsUpdated: 1, itemsCreated: 1 } });
    const w = writes(calls);
    expect(op(w[0], "update")).toMatchObject({ name: "Mee Goreng", minimum_quantity: 1 });
    expect(op(w[1], "insert")).toMatchObject({
      name: "Vegetarian Set Meal",
      minimum_quantity: 10,
    });
  });

  it("updates a chosen duplicate in place, keeping its name, category and active state", async () => {
    const { client, calls } = fakeSupabase({
      rpc: { has_permission: permissions(["settings.manage"]) },
      tables: {
        ...catalogue,
        menu_items: [
          ok([itemRow({ is_active: false })]),
          ok({ category_id: CAT }),
          ok([{ id: ITEM }]),
          ok([]),
          ok({ id: "new" }),
        ],
      },
    });
    const r = await applyMenuImport(client, ME, csv, ["mains␟mee goreng"]);
    expect(r).toMatchObject({
      ok: true,
      summary: { itemsUpdated: 1, itemsCreated: 1, itemsSkipped: 0 },
    });
    expect(op(writes(calls)[0], "update")).toMatchObject({
      name: "Mee Goreng",
      category_id: CAT,
      base_price_cents: 1050,
      gst_applicable: false,
      is_active: false,
    });
  });

  it("a file with any row error writes nothing", async () => {
    const { client, calls } = fakeSupabase({
      rpc: { has_permission: permissions(["settings.manage"]) },
      tables: { ...catalogue, menu_items: ok([]) },
    });
    const r = await applyMenuImport(
      client,
      ME,
      "category,item,price\nMains,Good,1\nMains,Bad,abc",
      [],
    );
    expect(r).toMatchObject({ ok: false, message: expect.stringMatching(/nothing was imported/) });
    expect(writes(calls)).toEqual([]);
  });
});
