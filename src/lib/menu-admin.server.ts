import type { Database } from "@/integrations/supabase/types";
import {
  byDisplayOrder,
  MENU_TABLE_NOUN,
  nextDisplayOrder,
  type AdminCategory,
  type AdminGroup,
  type AdminItem,
  type AdminOption,
  type Catalogue,
  type CategoryInput,
  type GroupInput,
  type ItemInput,
  type MenuActionResult,
  type MenuTable,
  type OptionInput,
} from "./menu-admin";
import {
  normName,
  parseMenuImport,
  planMenuImport,
  type ImportPreview,
  type ImportSummary,
} from "./menu-import";
import { holdsPermission } from "./staff-data.server";
import type { AppSupabaseClient } from "./supabase-client-type";

// Admin Menu & Catalogue. Everything runs as the signed-in staff member: the menu tables'
// row rules let only `settings.manage` (admins included) insert, change or remove rows, so
// RLS is the boundary. The permission check here only answers sooner and more clearly.
// Customers keep reading the same rows through `get_food_menu`; there is no second source.

type Tables = Database["public"]["Tables"];
type CategoryRow = Tables["menu_categories"]["Row"];
type ItemRow = Tables["menu_items"]["Row"];
type GroupRow = Tables["menu_modifier_groups"]["Row"];
type OptionRow = Tables["menu_modifier_options"]["Row"];

const NO_PERMISSION = "You need “Manage settings” to change the menu.";
const GENERIC = "That didn't save. Please try again.";

type PgError = { code?: string; message: string } | null;

/** The database's refusal, in words staff can act on. */
function failure(error: NonNullable<PgError>, noun: string): MenuActionResult {
  if (error.code === "42501") return { ok: false, message: NO_PERMISSION };
  if (error.code === "23503") {
    return {
      ok: false,
      message: `This ${noun} is still used elsewhere, so it can't be removed. Deactivate it instead.`,
    };
  }
  if (error.code === "23514") {
    return {
      ok: false,
      message: `The database refused this ${noun}: a value is outside what it allows.`,
    };
  }
  console.error(`menu ${noun} write failed`, error.code, error.message);
  return { ok: false, message: GENERIC };
}

async function canManage(supabase: AppSupabaseClient, userId: string) {
  return holdsPermission(supabase, userId, "settings.manage");
}

async function canSeeOrders(supabase: AppSupabaseClient, userId: string) {
  const [read, manage] = await Promise.all([
    holdsPermission(supabase, userId, "orders.read"),
    holdsPermission(supabase, userId, "orders.manage"),
  ]);
  return read || manage;
}

/** The GST rate the database charges, for showing GST-inclusive equivalents. */
async function loadGstRate(supabase: AppSupabaseClient): Promise<number | null> {
  const { data, error } = await supabase
    .from("food_order_settings")
    .select("value_int")
    .eq("key", "gst_rate_bp")
    .maybeSingle();
  if (error || !data || typeof data.value_int !== "number") return null;
  return data.value_int;
}

const toOption = (r: OptionRow): AdminOption => ({
  id: r.id,
  groupId: r.group_id,
  name: r.name,
  priceDeltaCents: r.price_delta_cents,
  displayOrder: r.display_order,
  isActive: r.is_active,
});

/** The whole catalogue, inactive rows included, ordered as customers would see it. */
export async function loadCatalogue(
  supabase: AppSupabaseClient,
  userId: string,
): Promise<Catalogue> {
  if (!(await canManage(supabase, userId))) return { allowed: false };
  const [cats, items, groups, options, gstRateBp, seesOrders] = await Promise.all([
    supabase.from("menu_categories").select("*"),
    supabase.from("menu_items").select("*"),
    supabase.from("menu_modifier_groups").select("*"),
    supabase.from("menu_modifier_options").select("*"),
    loadGstRate(supabase),
    canSeeOrders(supabase, userId),
  ]);
  const err = cats.error ?? items.error ?? groups.error ?? options.error;
  if (err) {
    console.error("menu catalogue load failed", err.message);
    throw new Error("The menu didn't load. Please try again.");
  }

  // How often each item appears on past orders: only for staff who can see orders.
  const ordered = new Map<string, number>();
  if (seesOrders && (items.data ?? []).length) {
    const { data, error } = await supabase
      .from("food_order_items")
      .select("menu_item_id")
      .not("menu_item_id", "is", null);
    if (error) console.error("food_order_items read failed", error.message);
    for (const r of data ?? []) {
      if (r.menu_item_id) ordered.set(r.menu_item_id, (ordered.get(r.menu_item_id) ?? 0) + 1);
    }
  }

  const optionsByGroup = new Map<string, AdminOption[]>();
  for (const o of (options.data ?? []) as OptionRow[]) {
    optionsByGroup.set(o.group_id, [...(optionsByGroup.get(o.group_id) ?? []), toOption(o)]);
  }
  const groupsByItem = new Map<string, AdminGroup[]>();
  for (const g of (groups.data ?? []) as GroupRow[]) {
    const group: AdminGroup = {
      id: g.id,
      itemId: g.menu_item_id,
      name: g.name,
      minSelect: g.min_select,
      maxSelect: g.max_select,
      displayOrder: g.display_order,
      isActive: g.is_active,
      options: byDisplayOrder(optionsByGroup.get(g.id) ?? []),
    };
    groupsByItem.set(g.menu_item_id, [...(groupsByItem.get(g.menu_item_id) ?? []), group]);
  }
  const itemsByCategory = new Map<string, AdminItem[]>();
  for (const i of (items.data ?? []) as ItemRow[]) {
    const item: AdminItem = {
      id: i.id,
      categoryId: i.category_id,
      name: i.name,
      description: i.description,
      basePriceCents: i.base_price_cents,
      gstApplicable: i.gst_applicable,
      isActive: i.is_active,
      isAvailable: i.is_available,
      minimumQuantity: i.minimum_quantity ?? 1,
      displayOrder: i.display_order,
      groups: byDisplayOrder(groupsByItem.get(i.id) ?? []),
      orderedCount: seesOrders ? (ordered.get(i.id) ?? 0) : null,
    };
    itemsByCategory.set(i.category_id, [...(itemsByCategory.get(i.category_id) ?? []), item]);
  }
  const categories: AdminCategory[] = byDisplayOrder(
    ((cats.data ?? []) as CategoryRow[]).map((c) => ({
      id: c.id,
      name: c.name,
      description: c.description,
      displayOrder: c.display_order,
      isActive: c.is_active,
      items: byDisplayOrder(itemsByCategory.get(c.id) ?? []),
    })),
  );
  return { allowed: true, categories, gstRateBp, canSeeOrderHistory: seesOrders };
}

/** The next display order among a parent's children (or all categories), to place a new row last. */
async function siblingsOrder(
  supabase: AppSupabaseClient,
  table: MenuTable,
  parentId: string | null,
): Promise<number> {
  const pick = (rows: { display_order: number }[] | null) =>
    nextDisplayOrder((rows ?? []).map((r) => ({ displayOrder: r.display_order })));
  if (table === "menu_categories" || !parentId) {
    const { data } = await supabase.from(table).select("display_order");
    return pick(data);
  }
  if (table === "menu_items") {
    const { data } = await supabase.from(table).select("display_order").eq("category_id", parentId);
    return pick(data);
  }
  if (table === "menu_modifier_groups") {
    const { data } = await supabase
      .from(table)
      .select("display_order")
      .eq("menu_item_id", parentId);
    return pick(data);
  }
  const { data } = await supabase.from(table).select("display_order").eq("group_id", parentId);
  return pick(data);
}

type Guarded = (fn: () => Promise<MenuActionResult>) => Promise<MenuActionResult>;
const guard =
  (supabase: AppSupabaseClient, userId: string): Guarded =>
  async (fn) => {
    if (!(await canManage(supabase, userId))) return { ok: false, message: NO_PERMISSION };
    return fn();
  };

/** An update that matched no row: gone, or hidden by the row rules. */
const notFound = (noun: string): MenuActionResult => ({
  ok: false,
  message: `That ${noun} wasn't found. It may have been removed; reload the page.`,
});

// ===== Categories =====

export async function createCategory(
  supabase: AppSupabaseClient,
  userId: string,
  input: CategoryInput,
) {
  return guard(
    supabase,
    userId,
  )(async () => {
    const display_order = await siblingsOrder(supabase, "menu_categories", null);
    const { data, error } = await supabase
      .from("menu_categories")
      .insert({
        name: input.name,
        description: input.description,
        is_active: input.isActive,
        display_order,
      })
      .select("id")
      .single();
    if (error) return failure(error, "category");
    return { ok: true, id: data.id };
  });
}

export async function updateCategory(
  supabase: AppSupabaseClient,
  userId: string,
  input: CategoryInput & { id: string },
) {
  return guard(
    supabase,
    userId,
  )(async () => {
    const { data, error } = await supabase
      .from("menu_categories")
      .update({ name: input.name, description: input.description, is_active: input.isActive })
      .eq("id", input.id)
      .select("id");
    if (error) return failure(error, "category");
    return data?.length ? { ok: true } : notFound("category");
  });
}

// ===== Items =====

export async function createItem(supabase: AppSupabaseClient, userId: string, input: ItemInput) {
  return guard(
    supabase,
    userId,
  )(async () => {
    const display_order = await siblingsOrder(supabase, "menu_items", input.categoryId);
    const { data, error } = await supabase
      .from("menu_items")
      .insert({
        category_id: input.categoryId,
        name: input.name,
        description: input.description,
        base_price_cents: input.basePriceCents,
        gst_applicable: input.gstApplicable,
        is_active: input.isActive,
        is_available: input.isAvailable,
        minimum_quantity: input.minimumQuantity,
        display_order,
      })
      .select("id")
      .single();
    if (error) return failure(error, "item");
    return { ok: true, id: data.id };
  });
}

export async function updateItem(
  supabase: AppSupabaseClient,
  userId: string,
  input: ItemInput & { id: string },
) {
  return guard(
    supabase,
    userId,
  )(async () => {
    const { data: current } = await supabase
      .from("menu_items")
      .select("category_id")
      .eq("id", input.id)
      .maybeSingle();
    if (!current) return notFound("item");
    const moved = current.category_id !== input.categoryId;
    // Moving to another category puts the item last there.
    const display_order = moved
      ? await siblingsOrder(supabase, "menu_items", input.categoryId)
      : undefined;
    const { data, error } = await supabase
      .from("menu_items")
      .update({
        category_id: input.categoryId,
        name: input.name,
        description: input.description,
        base_price_cents: input.basePriceCents,
        gst_applicable: input.gstApplicable,
        is_active: input.isActive,
        is_available: input.isAvailable,
        minimum_quantity: input.minimumQuantity,
        ...(display_order !== undefined ? { display_order } : {}),
      })
      .eq("id", input.id)
      .select("id");
    if (error) return failure(error, "item");
    return data?.length ? { ok: true } : notFound("item");
  });
}

// ===== Modifier groups and options =====

export async function createGroup(supabase: AppSupabaseClient, userId: string, input: GroupInput) {
  return guard(
    supabase,
    userId,
  )(async () => {
    const display_order = await siblingsOrder(supabase, "menu_modifier_groups", input.itemId);
    const { data, error } = await supabase
      .from("menu_modifier_groups")
      .insert({
        menu_item_id: input.itemId,
        name: input.name,
        min_select: input.minSelect,
        max_select: input.maxSelect,
        is_active: input.isActive,
        display_order,
      })
      .select("id")
      .single();
    if (error) return failure(error, "modifier group");
    return { ok: true, id: data.id };
  });
}

export async function updateGroup(
  supabase: AppSupabaseClient,
  userId: string,
  input: Omit<GroupInput, "itemId"> & { id: string },
) {
  return guard(
    supabase,
    userId,
  )(async () => {
    const { data, error } = await supabase
      .from("menu_modifier_groups")
      .update({
        name: input.name,
        min_select: input.minSelect,
        max_select: input.maxSelect,
        is_active: input.isActive,
      })
      .eq("id", input.id)
      .select("id");
    if (error) return failure(error, "modifier group");
    return data?.length ? { ok: true } : notFound("modifier group");
  });
}

export async function createOption(
  supabase: AppSupabaseClient,
  userId: string,
  input: OptionInput,
) {
  return guard(
    supabase,
    userId,
  )(async () => {
    const display_order = await siblingsOrder(supabase, "menu_modifier_options", input.groupId);
    const { data, error } = await supabase
      .from("menu_modifier_options")
      .insert({
        group_id: input.groupId,
        name: input.name,
        price_delta_cents: input.priceDeltaCents,
        is_active: input.isActive,
        display_order,
      })
      .select("id")
      .single();
    if (error) return failure(error, "option");
    return { ok: true, id: data.id };
  });
}

export async function updateOption(
  supabase: AppSupabaseClient,
  userId: string,
  input: Omit<OptionInput, "groupId"> & { id: string },
) {
  return guard(
    supabase,
    userId,
  )(async () => {
    const { data, error } = await supabase
      .from("menu_modifier_options")
      .update({
        name: input.name,
        price_delta_cents: input.priceDeltaCents,
        is_active: input.isActive,
      })
      .eq("id", input.id)
      .select("id");
    if (error) return failure(error, "option");
    return data?.length ? { ok: true } : notFound("option");
  });
}

// ===== Any table: activate, order, delete =====

export async function setActive(
  supabase: AppSupabaseClient,
  userId: string,
  table: MenuTable,
  id: string,
  isActive: boolean,
) {
  return guard(
    supabase,
    userId,
  )(async () => {
    const { data, error } = await supabase
      .from(table)
      .update({ is_active: isActive })
      .eq("id", id)
      .select("id");
    if (error) return failure(error, MENU_TABLE_NOUN[table]);
    return data?.length ? { ok: true } : notFound(MENU_TABLE_NOUN[table]);
  });
}

export async function reorder(
  supabase: AppSupabaseClient,
  userId: string,
  table: MenuTable,
  changes: { id: string; displayOrder: number }[],
) {
  return guard(
    supabase,
    userId,
  )(async () => {
    for (const c of changes) {
      const { error } = await supabase
        .from(table)
        .update({ display_order: c.displayOrder })
        .eq("id", c.id);
      if (error) return failure(error, MENU_TABLE_NOUN[table]);
    }
    return { ok: true };
  });
}

/**
 * Removes a row only when that can't touch order history or another row:
 * - a category only when it holds no items at all (the database refuses otherwise anyway);
 * - an item only when it has never been ordered, which needs permission to see orders;
 *   past orders keep their own copy of name and price, but the link back is lost, so an
 *   item that was ordered is deactivated instead;
 * - a modifier group (with its options) or an option: orders keep their own copy of the
 *   chosen options, so history is unaffected.
 */
export async function deleteMenuRow(
  supabase: AppSupabaseClient,
  userId: string,
  table: MenuTable,
  id: string,
) {
  return guard(
    supabase,
    userId,
  )(async () => {
    const noun = MENU_TABLE_NOUN[table];
    if (table === "menu_categories") {
      const { count, error } = await supabase
        .from("menu_items")
        .select("id", { count: "exact", head: true })
        .eq("category_id", id);
      if (error) return failure(error, noun);
      if ((count ?? 0) > 0) {
        return {
          ok: false,
          message: `This category still has ${count} item${count === 1 ? "" : "s"} (inactive ones included). Move or remove them first, or deactivate the category.`,
        };
      }
    }
    if (table === "menu_items") {
      if (!(await canSeeOrders(supabase, userId))) {
        return {
          ok: false,
          message:
            "You can't see past orders, so PU3 can't confirm this item was never ordered. Deactivate it instead; it disappears from the customer menu and order history stays linked.",
        };
      }
      const { count, error } = await supabase
        .from("food_order_items")
        .select("id", { count: "exact", head: true })
        .eq("menu_item_id", id);
      if (error) return failure(error, noun);
      if ((count ?? 0) > 0) {
        return {
          ok: false,
          message: `This item is on ${count} past order line${count === 1 ? "" : "s"}. Deactivate it instead so order history keeps its link to the menu.`,
        };
      }
    }
    const { data, error } = await supabase.from(table).delete().eq("id", id).select("id");
    if (error) return failure(error, noun);
    return data?.length ? { ok: true } : notFound(noun);
  });
}

// ===== Bulk import =====

export async function previewMenuImport(
  supabase: AppSupabaseClient,
  userId: string,
  csv: string,
): Promise<ImportPreview> {
  const catalogue = await loadCatalogue(supabase, userId);
  if (!catalogue.allowed) return { allowed: false };
  return { allowed: true, ...planMenuImport(parseMenuImport(csv), catalogue.categories) };
}

export type ImportResult = { ok: false; message: string } | { ok: true; summary: ImportSummary };

/**
 * Writes an import staff confirmed. The file is parsed and planned again here against the
 * catalogue as it is now; nothing the browser previewed is trusted. A file with any row error
 * writes nothing. New items are created; an existing item is changed only if its key is in
 * `updateKeys`, and then only its details, prices and modifiers named in the file are set or
 * added: nothing is deleted or deactivated. Each item is written on its own, so one failure
 * is reported and the rest carry on.
 */
export async function applyMenuImport(
  supabase: AppSupabaseClient,
  userId: string,
  csv: string,
  updateKeys: string[],
): Promise<ImportResult> {
  const catalogue = await loadCatalogue(supabase, userId);
  if (!catalogue.allowed) return { ok: false, message: NO_PERMISSION };
  const plan = planMenuImport(parseMenuImport(csv), catalogue.categories);
  if (plan.errors.length) {
    return {
      ok: false,
      message: "Fix the rows with errors and preview again; nothing was imported.",
    };
  }
  if (plan.items.length === 0) return { ok: false, message: "The file has no items to import." };

  const update = new Set(updateKeys);
  const summary: ImportSummary = {
    categoriesCreated: 0,
    itemsCreated: 0,
    itemsUpdated: 0,
    itemsSkipped: 0,
    groupsCreated: 0,
    optionsCreated: 0,
    optionsUpdated: 0,
    failures: [],
  };
  const categoryIds = new Map(catalogue.categories.map((c) => [normName(c.name), c.id]));
  const existingItems = new Map(catalogue.categories.flatMap((c) => c.items).map((i) => [i.id, i]));

  for (const item of plan.items) {
    const fail = (message: string) =>
      summary.failures.push({ item: `${item.category} › ${item.name}`, message });
    if (item.status === "duplicate" && !update.has(item.key)) {
      summary.itemsSkipped++;
      continue;
    }
    // Category: existing, or created once (inactive rows count as existing).
    let categoryId = categoryIds.get(normName(item.category));
    if (!categoryId) {
      const r = await createCategory(supabase, userId, {
        name: item.category,
        description: null,
        isActive: true,
      });
      if (!r.ok || !r.id) {
        fail(r.ok ? GENERIC : r.message);
        continue;
      }
      categoryId = r.id;
      categoryIds.set(normName(item.category), r.id);
      summary.categoriesCreated++;
    }

    let itemId: string;
    let existingGroups: AdminGroup[] = [];
    if (item.status === "duplicate" && item.existingId) {
      const current = existingItems.get(item.existingId)!;
      const r = await updateItem(supabase, userId, {
        id: current.id,
        categoryId: current.categoryId,
        name: current.name,
        description: item.description ?? current.description,
        basePriceCents: item.basePriceCents,
        gstApplicable: item.gstApplicable,
        isActive: current.isActive,
        isAvailable: item.isAvailable,
        minimumQuantity: item.minimumQuantity,
      });
      if (!r.ok) {
        fail(r.message);
        continue;
      }
      itemId = current.id;
      existingGroups = current.groups;
      summary.itemsUpdated++;
    } else {
      const r = await createItem(supabase, userId, {
        categoryId,
        name: item.name,
        description: item.description,
        basePriceCents: item.basePriceCents,
        gstApplicable: item.gstApplicable,
        isActive: true,
        isAvailable: item.isAvailable,
        minimumQuantity: item.minimumQuantity,
      });
      if (!r.ok || !r.id) {
        fail(r.ok ? GENERIC : r.message);
        continue;
      }
      itemId = r.id;
      summary.itemsCreated++;
    }

    for (const g of item.groups) {
      const existing = existingGroups.find((x) => normName(x.name) === normName(g.name));
      let groupId: string;
      if (existing) {
        if (existing.minSelect !== g.minSelect || existing.maxSelect !== g.maxSelect) {
          const r = await updateGroup(supabase, userId, {
            id: existing.id,
            name: existing.name,
            minSelect: g.minSelect,
            maxSelect: g.maxSelect,
            isActive: existing.isActive,
          });
          if (!r.ok) {
            fail(`${g.name}: ${r.message}`);
            continue;
          }
        }
        groupId = existing.id;
      } else {
        const r = await createGroup(supabase, userId, {
          itemId,
          name: g.name,
          minSelect: g.minSelect,
          maxSelect: g.maxSelect,
          isActive: true,
        });
        if (!r.ok || !r.id) {
          fail(`${g.name}: ${r.ok ? GENERIC : r.message}`);
          continue;
        }
        groupId = r.id;
        summary.groupsCreated++;
      }
      for (const o of g.options) {
        const current = existing?.options.find((x) => normName(x.name) === normName(o.name));
        if (current) {
          if (current.priceDeltaCents === o.priceDeltaCents) continue;
          const r = await updateOption(supabase, userId, {
            id: current.id,
            name: current.name,
            priceDeltaCents: o.priceDeltaCents,
            isActive: current.isActive,
          });
          if (r.ok) summary.optionsUpdated++;
          else fail(`${o.name}: ${r.message}`);
        } else {
          const r = await createOption(supabase, userId, {
            groupId,
            name: o.name,
            priceDeltaCents: o.priceDeltaCents,
            isActive: true,
          });
          if (r.ok) summary.optionsCreated++;
          else fail(`${o.name}: ${r.message}`);
        }
      }
    }
  }
  return { ok: true, summary };
}
