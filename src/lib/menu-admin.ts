import { z } from "zod";

// Admin Menu & Catalogue (Stage 3C). The catalogue lives in the Stage 3A tables
// `menu_categories`, `menu_items`, `menu_modifier_groups` and `menu_modifier_options`; customers
// read it only through `get_food_menu`, which shows active rows. Prices are stored in cents,
// before GST, exactly as entered here. Writes need `settings.manage`; the tables' row rules
// enforce that, so the checks in this app only give a clearer answer sooner.

export const MENU_TABLES = [
  "menu_categories",
  "menu_items",
  "menu_modifier_groups",
  "menu_modifier_options",
] as const;
export type MenuTable = (typeof MENU_TABLES)[number];

/** The database's own limits (check constraints on the Stage 3A tables). */
export const MENU_LIMITS = {
  categoryName: 120,
  categoryDescription: 1000,
  itemName: 160,
  itemDescription: 2000,
  groupName: 120,
  optionName: 120,
} as const;

/** App-side ceilings so a typo can't store an absurd price (the database only needs >= 0). */
export const MAX_PRICE_CENTS = 1_000_000; // $10,000
export const MAX_SELECT = 50;
/**
 * App-side ceiling for an item's minimum order quantity (the database only needs >= 1). One
 * cart line holds at most 99, so a minimum up to 99 can always be met in a single line.
 */
export const MAX_MINIMUM_QUANTITY = 99;

export type AdminOption = {
  id: string;
  groupId: string;
  name: string;
  priceDeltaCents: number;
  displayOrder: number;
  isActive: boolean;
};

export type AdminGroup = {
  id: string;
  itemId: string;
  name: string;
  minSelect: number;
  maxSelect: number;
  displayOrder: number;
  isActive: boolean;
  options: AdminOption[];
};

export type AdminItem = {
  id: string;
  categoryId: string;
  name: string;
  description: string | null;
  basePriceCents: number;
  gstApplicable: boolean;
  isActive: boolean;
  isAvailable: boolean;
  /** Fewest of this item one order may hold, counting all its option combinations together. */
  minimumQuantity: number;
  displayOrder: number;
  groups: AdminGroup[];
  /** How many past order lines link to this item; null when the viewer can't see orders. */
  orderedCount: number | null;
};

export type AdminCategory = {
  id: string;
  name: string;
  description: string | null;
  displayOrder: number;
  isActive: boolean;
  items: AdminItem[];
};

export type Catalogue =
  | { allowed: false }
  | {
      allowed: true;
      categories: AdminCategory[];
      /** The database's GST rate (basis points), for showing GST-inclusive equivalents only. */
      gstRateBp: number | null;
      /** Whether this staff member can see past orders, which deleting an item needs. */
      canSeeOrderHistory: boolean;
    };

export type MenuActionResult = { ok: true; id?: string } | { ok: false; message: string };

// ===== Money =====

/**
 * Staff type dollars ("12", "12.5", "$12.50"); the database stores cents. Returns null for
 * anything that isn't a plain amount with at most two decimals. Negative only when allowed
 * (a modifier can reduce the price).
 */
export function parseDollars(input: string, opts: { allowNegative?: boolean } = {}): number | null {
  const t = input.trim().replace(/,/g, "");
  const m = /^(-)?\s*\$?\s*(\d{1,7})(?:\.(\d{1,2}))?$/.exec(t);
  if (!m) return null;
  if (m[1] && !opts.allowNegative) return null;
  const cents = Number(m[2]) * 100 + Number((m[3] ?? "").padEnd(2, "0"));
  if (cents > MAX_PRICE_CENTS) return null;
  return m[1] ? -cents : cents;
}

/** Cents as a dollar amount for an input box ("12.50", "-1.00"). */
export function centsToInput(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  return `${sign}${(Math.abs(cents) / 100).toFixed(2)}`;
}

// ===== Minimum quantity =====

/**
 * Staff type a whole number of at least 1 ("10"). Returns null for anything else (0, "-1",
 * "2.5", "1e1", "ten", blank). The database's check (>= 1) is still the authority.
 */
export function parseMinimumQuantity(input: string): number | null {
  const t = input.trim();
  if (!/^\d{1,6}$/.test(t)) return null;
  const n = Number(t);
  return n >= 1 && n <= MAX_MINIMUM_QUANTITY ? n : null;
}

export const MINIMUM_QUANTITY_HELP =
  "Minimum total quantity required in one order. Quantities across different options for the same item are combined.";

// ===== Ordering =====

/** Display orders in steps of 10 so a later insert between two rows never needs a renumber. */
export const ORDER_STEP = 10;

export function nextDisplayOrder(siblings: readonly { displayOrder: number }[]): number {
  return siblings.reduce((max, s) => Math.max(max, s.displayOrder), 0) + ORDER_STEP;
}

/**
 * Moves one row up or down among its siblings and returns the display orders that change,
 * numbering the whole list 10, 20, 30… so ties left by earlier edits are resolved too.
 */
export function moveInOrder(
  siblings: readonly { id: string; displayOrder: number }[],
  id: string,
  direction: "up" | "down",
): { id: string; displayOrder: number }[] {
  const list = [...siblings];
  const i = list.findIndex((s) => s.id === id);
  const j = direction === "up" ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= list.length) return [];
  [list[i], list[j]] = [list[j]!, list[i]!];
  return list
    .map((s, k) => ({ id: s.id, displayOrder: (k + 1) * ORDER_STEP, was: s.displayOrder }))
    .filter((s) => s.displayOrder !== s.was)
    .map(({ id, displayOrder }) => ({ id, displayOrder }));
}

/** Rows sorted the way `get_food_menu` sorts them: display order, then name. */
export function byDisplayOrder<T extends { displayOrder: number; name: string }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => a.displayOrder - b.displayOrder || a.name.localeCompare(b.name));
}

// ===== What the browser sends =====

const uuid = z.string().uuid();
const name = (max: number) => z.string().trim().min(1, "Enter a name").max(max);
const description = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);
const price = (min: number) => z.number().int().min(min).max(MAX_PRICE_CENTS);
const minimumQuantity = z
  .number()
  .int("The minimum quantity must be a whole number")
  .min(1, "The minimum quantity must be at least 1")
  .max(MAX_MINIMUM_QUANTITY, `The minimum quantity can be at most ${MAX_MINIMUM_QUANTITY}`);

export const categoryFieldsSchema = z.object({
  name: name(MENU_LIMITS.categoryName),
  description: description(MENU_LIMITS.categoryDescription),
  isActive: z.boolean(),
});
export const categoryCreateSchema = categoryFieldsSchema;
export const categoryUpdateSchema = categoryFieldsSchema.extend({ id: uuid });

export const itemFieldsSchema = z.object({
  categoryId: uuid,
  name: name(MENU_LIMITS.itemName),
  description: description(MENU_LIMITS.itemDescription),
  basePriceCents: price(0),
  gstApplicable: z.boolean(),
  isActive: z.boolean(),
  isAvailable: z.boolean(),
  minimumQuantity,
});
export const itemCreateSchema = itemFieldsSchema;
export const itemUpdateSchema = itemFieldsSchema.extend({ id: uuid });

const selectRange = <T extends { minSelect: number; maxSelect: number }>(v: T) =>
  v.maxSelect >= v.minSelect;
export const groupFieldsSchema = z.object({
  itemId: uuid,
  name: name(MENU_LIMITS.groupName),
  minSelect: z.number().int().min(0).max(MAX_SELECT),
  maxSelect: z.number().int().min(1).max(MAX_SELECT),
  isActive: z.boolean(),
});
export const groupCreateSchema = groupFieldsSchema.refine(selectRange, {
  message: "The most choices can't be fewer than the fewest",
  path: ["maxSelect"],
});
export const groupUpdateSchema = groupFieldsSchema
  .omit({ itemId: true })
  .extend({ id: uuid })
  .refine(selectRange, {
    message: "The most choices can't be fewer than the fewest",
    path: ["maxSelect"],
  });

export const optionFieldsSchema = z.object({
  groupId: uuid,
  name: name(MENU_LIMITS.optionName),
  priceDeltaCents: price(-MAX_PRICE_CENTS),
  isActive: z.boolean(),
});
export const optionCreateSchema = optionFieldsSchema;
export const optionUpdateSchema = optionFieldsSchema.omit({ groupId: true }).extend({ id: uuid });

export const menuTableSchema = z.enum(MENU_TABLES);

export const activeToggleSchema = z.object({
  table: menuTableSchema,
  id: uuid,
  isActive: z.boolean(),
});

export const reorderSchema = z.object({
  table: menuTableSchema,
  changes: z
    .array(z.object({ id: uuid, displayOrder: z.number().int().min(0).max(1_000_000) }))
    .min(1)
    .max(500),
});

export const menuDeleteSchema = z.object({ table: menuTableSchema, id: uuid });

export type CategoryInput = z.infer<typeof categoryCreateSchema>;
export type ItemInput = z.infer<typeof itemCreateSchema>;
export type GroupInput = z.infer<typeof groupCreateSchema>;
export type OptionInput = z.infer<typeof optionCreateSchema>;

// ===== Wording =====

/** How a modifier group's min/max reads to staff (and what customers will be asked). */
export function selectRule(minSelect: number, maxSelect: number): string {
  if (minSelect === 0)
    return maxSelect === 1 ? "Optional · up to 1" : `Optional · up to ${maxSelect}`;
  if (minSelect === maxSelect) return `Required · choose ${minSelect}`;
  return `Required · choose ${minSelect}–${maxSelect}`;
}

/**
 * Problems that would stop customers ordering an item as configured (the database's quote
 * refuses an order whose choices don't fit each active group's min/max).
 */
export function itemWarnings(item: AdminItem): string[] {
  const out: string[] = [];
  for (const g of item.groups.filter((x) => x.isActive)) {
    const active = g.options.filter((o) => o.isActive).length;
    if (active < g.minSelect) {
      out.push(
        `“${g.name}” needs ${g.minSelect} choice${g.minSelect === 1 ? "" : "s"} but has ${active} active option${active === 1 ? "" : "s"}: customers can't order this item.`,
      );
    }
    for (const o of g.options) {
      if (o.isActive && item.basePriceCents + o.priceDeltaCents < 0) {
        out.push(`“${o.name}” would make the price negative.`);
      }
    }
  }
  return out;
}

export const MENU_TABLE_NOUN: Record<MenuTable, string> = {
  menu_categories: "category",
  menu_items: "item",
  menu_modifier_groups: "modifier group",
  menu_modifier_options: "option",
};
