import { z } from "zod";

import {
  MAX_MINIMUM_QUANTITY,
  MAX_SELECT,
  MENU_LIMITS,
  parseDollars,
  parseMinimumQuantity,
  type AdminCategory,
} from "./menu-admin";

// Bulk menu import from CSV. Pure functions: the server parses and plans again on confirm, so
// nothing the browser previewed is trusted. One row per item, or per modifier option of an
// item (item details on the item's first row; later rows for the same item may leave them
// blank). Existing items are never overwritten unless staff tick them for update.

export const IMPORT_COLUMNS = [
  "category",
  "item",
  "description",
  "price",
  "gst_applicable",
  "available",
  "minimum_quantity",
  "modifier_group",
  "min_select",
  "max_select",
  "option",
  "option_price",
] as const;
type Column = (typeof IMPORT_COLUMNS)[number];

export const IMPORT_REQUIRED_COLUMNS: Column[] = ["category", "item", "price"];
export const MAX_IMPORT_ROWS = 2000;
export const MAX_IMPORT_BYTES = 500_000;

export const IMPORT_COLUMN_HELP: { column: Column; help: string }[] = [
  {
    column: "category",
    help: "Required. Matched to an existing category by name (any case); created if new.",
  },
  { column: "item", help: "Required. Item name. Same category + item on several rows = one item." },
  { column: "description", help: "Optional. On the item's first row." },
  { column: "price", help: "Required on the item's first row. Dollars BEFORE GST, e.g. 12.00." },
  { column: "gst_applicable", help: "yes / no. Blank = yes." },
  { column: "available", help: "yes / no (no = shown as sold out). Blank = yes." },
  {
    column: "minimum_quantity",
    help: `Fewest of this item in one order, counting all its options together, e.g. 10 for a set meal. A whole number from 1 to ${MAX_MINIMUM_QUANTITY}. On the item's first row. Blank = 1 (also when updating an existing item).`,
  },
  {
    column: "modifier_group",
    help: "Optional. Group name, e.g. Protein. Needs an option on the same row.",
  },
  {
    column: "min_select",
    help: "Fewest choices (0 = optional). On the group's first row. Blank = 0.",
  },
  { column: "max_select", help: "Most choices (at least 1). On the group's first row. Blank = 1." },
  { column: "option", help: "Option name within the group, e.g. Beef rendang." },
  {
    column: "option_price",
    help: "Dollars BEFORE GST added to the item (may be negative). Blank = 0.",
  },
];

export const MENU_IMPORT_EXAMPLE = [
  IMPORT_COLUMNS.join(","),
  'Mains,Nasi Lemak,"Coconut rice, sambal, anchovies, peanuts and egg",12.00,yes,yes,,Protein,1,1,Fried chicken,0',
  "Mains,Nasi Lemak,,,,,,Protein,,,Beef rendang,2.00",
  "Mains,Nasi Lemak,,,,,,Add-ons,0,2,Extra egg,1.00",
  "Mains,Nasi Lemak,,,,,,Add-ons,,,Extra sambal,0.50",
  "Mains,Mee Goreng,Wok-fried yellow noodles,10.00,yes,yes,1,,,,,",
  "Sets,Vegetarian Set Meal,Rice with three vegetable dishes,8.00,yes,yes,10,Rice,1,1,White rice,0",
  "Sets,Vegetarian Set Meal,,,,,,Rice,,,Brown rice,0.50",
  "Drinks,Teh Tarik,,3.50,yes,yes,,,,,,",
].join("\n");

// ===== CSV =====

/** RFC 4180 CSV: quoted fields, "" escapes, commas and line breaks inside quotes, CRLF. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const s = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text; // drop a byte-order mark
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
      continue;
    }
    if (c === '"' && field === "") quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

// ===== Rows → items =====

export type ImportOption = { name: string; priceDeltaCents: number; row: number };
export type ImportGroup = {
  name: string;
  minSelect: number;
  maxSelect: number;
  row: number;
  options: ImportOption[];
};
export type ImportItem = {
  /** Category + item name, normalised: how duplicates are recognised. */
  key: string;
  category: string;
  name: string;
  description: string | null;
  basePriceCents: number;
  gstApplicable: boolean;
  isAvailable: boolean;
  /** Fewest of this item one order may hold (blank in the file = 1). */
  minimumQuantity: number;
  groups: ImportGroup[];
  rows: number[];
};
export type ImportError = { row: number | null; message: string };
export type ParsedImport = { items: ImportItem[]; errors: ImportError[]; rowCount: number };

/** Names compare by letters only: case and repeated spaces don't make a different item. */
export const normName = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
export const itemKey = (category: string, item: string) =>
  `${normName(category)}␟${normName(item)}`;

function yesNo(v: string): boolean | null | undefined {
  const t = v.trim().toLowerCase();
  if (t === "") return undefined;
  if (["yes", "y", "true", "1"].includes(t)) return true;
  if (["no", "n", "false", "0"].includes(t)) return false;
  return null;
}

function count(v: string): number | null | undefined {
  const t = v.trim();
  if (t === "") return undefined;
  return /^\d{1,3}$/.test(t) ? Number(t) : null;
}

/** Text with control characters removed (a spreadsheet can carry stray ones). */
const clean = (v: string) =>
  [...v]
    .filter((ch) => {
      const c = ch.charCodeAt(0);
      return c === 9 || c === 10 || (c >= 32 && c !== 127);
    })
    .join("")
    .trim();

export function parseMenuImport(text: string): ParsedImport {
  const errors: ImportError[] = [];
  if (text.length > MAX_IMPORT_BYTES) {
    return {
      items: [],
      errors: [{ row: null, message: "The file is too large (500 KB at most)." }],
      rowCount: 0,
    };
  }
  const table = parseCsv(text).filter((r) => r.some((c) => c.trim() !== ""));
  if (table.length === 0)
    return { items: [], errors: [{ row: null, message: "The file is empty." }], rowCount: 0 };

  const header = table[0]!.map((h) => normName(h).replace(/\s+/g, "_"));
  const index = new Map<string, number>();
  header.forEach((h, i) => index.set(h, i));
  const unknown = header.filter((h) => h && !(IMPORT_COLUMNS as readonly string[]).includes(h));
  if (unknown.length)
    errors.push({
      row: 1,
      message: `Unknown column${unknown.length > 1 ? "s" : ""}: ${unknown.join(", ")}.`,
    });
  const missing = IMPORT_REQUIRED_COLUMNS.filter((c) => !index.has(c));
  if (missing.length) {
    errors.push({
      row: 1,
      message: `Missing column${missing.length > 1 ? "s" : ""}: ${missing.join(", ")}.`,
    });
    return { items: [], errors, rowCount: table.length - 1 };
  }
  const dataRows = table.slice(1);
  if (dataRows.length > MAX_IMPORT_ROWS) {
    errors.push({ row: null, message: `Too many rows (${MAX_IMPORT_ROWS} at most).` });
    return { items: [], errors, rowCount: dataRows.length };
  }

  const items = new Map<string, ImportItem>();
  dataRows.forEach((cells, k): void => {
    const row = k + 2; // spreadsheet row number (header is row 1)
    const get = (c: Column) => clean(cells[index.get(c) ?? -1] ?? "");
    const err = (message: string): void => {
      errors.push({ row, message });
    };
    const category = get("category");
    const name = get("item");
    if (!category) return err("Category is required.");
    if (!name) return err("Item is required.");
    if (category.length > MENU_LIMITS.categoryName)
      return err(`Category name is longer than ${MENU_LIMITS.categoryName} characters.`);
    if (name.length > MENU_LIMITS.itemName)
      return err(`Item name is longer than ${MENU_LIMITS.itemName} characters.`);

    const description = get("description");
    const priceText = get("price");
    const gstText = get("gst_applicable");
    const availText = get("available");
    if (description.length > MENU_LIMITS.itemDescription)
      return err(`Description is longer than ${MENU_LIMITS.itemDescription} characters.`);
    const price = priceText ? parseDollars(priceText) : undefined;
    if (price === null)
      return err(
        `Price “${priceText}” isn't a dollar amount like 12.00 (before GST, not negative).`,
      );
    const gst = yesNo(gstText);
    if (gst === null) return err(`gst_applicable must be yes or no, not “${gstText}”.`);
    const available = yesNo(availText);
    if (available === null) return err(`available must be yes or no, not “${availText}”.`);
    const minimumText = get("minimum_quantity");
    const minimum = minimumText ? parseMinimumQuantity(minimumText) : undefined;
    if (minimum === null)
      return err(
        `minimum_quantity “${minimumText}” must be a whole number from 1 to ${MAX_MINIMUM_QUANTITY} (blank = 1).`,
      );

    const key = itemKey(category, name);
    let item = items.get(key);
    if (!item) {
      if (price === undefined) return err(`Price is required on the first row for “${name}”.`);
      item = {
        key,
        category,
        name,
        description: description || null,
        basePriceCents: price,
        gstApplicable: gst ?? true,
        isAvailable: available ?? true,
        minimumQuantity: minimum ?? 1,
        groups: [],
        rows: [],
      };
      items.set(key, item);
    } else {
      const first = item.rows[0];
      const conflict = (what: string): void =>
        err(
          `${what} for “${name}” differs from row ${first}. Give item details once, or repeat them exactly.`,
        );
      if (description && description !== (item.description ?? "")) return conflict("Description");
      if (price !== undefined && price !== item.basePriceCents) return conflict("Price");
      if (gst !== undefined && gst !== item.gstApplicable) return conflict("gst_applicable");
      if (available !== undefined && available !== item.isAvailable) return conflict("available");
      if (minimum !== undefined && minimum !== item.minimumQuantity)
        return conflict("minimum_quantity");
    }

    const groupName = get("modifier_group");
    const optionName = get("option");
    const minText = get("min_select");
    const maxText = get("max_select");
    const optPriceText = get("option_price");
    if (!groupName) {
      if (optionName || minText || maxText || optPriceText)
        return err("An option needs a modifier_group on the same row.");
      item.rows.push(row);
      return;
    }
    if (groupName.length > MENU_LIMITS.groupName)
      return err(`Modifier group name is longer than ${MENU_LIMITS.groupName} characters.`);
    if (!optionName) return err(`Modifier group “${groupName}” needs an option on the same row.`);
    if (optionName.length > MENU_LIMITS.optionName)
      return err(`Option name is longer than ${MENU_LIMITS.optionName} characters.`);
    const min = count(minText);
    const max = count(maxText);
    if (min === null || (min !== undefined && min > MAX_SELECT))
      return err(`min_select must be a whole number from 0 to ${MAX_SELECT}.`);
    if (max === null || (max !== undefined && (max < 1 || max > MAX_SELECT)))
      return err(`max_select must be a whole number from 1 to ${MAX_SELECT}.`);
    const optPrice = optPriceText ? parseDollars(optPriceText, { allowNegative: true }) : 0;
    if (optPrice === null)
      return err(`option_price “${optPriceText}” isn't a dollar amount like 2.00 or -1.00.`);

    let group = item.groups.find((g) => normName(g.name) === normName(groupName));
    if (!group) {
      const minSelect = min ?? 0;
      const maxSelect = max ?? Math.max(1, minSelect);
      if (maxSelect < minSelect)
        return err(
          `max_select (${maxSelect}) is less than min_select (${minSelect}) for “${groupName}”.`,
        );
      group = { name: groupName, minSelect, maxSelect, row, options: [] };
      item.groups.push(group);
    } else {
      if (
        (min !== undefined && min !== group.minSelect) ||
        (max !== undefined && max !== group.maxSelect)
      ) {
        return err(
          `min_select/max_select for “${groupName}” differ from row ${group.row}. Give them once, on the group's first row.`,
        );
      }
    }
    if (group.options.some((o) => normName(o.name) === normName(optionName))) {
      return err(`Option “${optionName}” appears twice in “${groupName}” for “${name}”.`);
    }
    group.options.push({ name: optionName, priceDeltaCents: optPrice, row });
    item.rows.push(row);
  });

  const out: ImportItem[] = [];
  for (const item of items.values()) {
    if (item.rows.length === 0) continue; // every row of it was rejected
    for (const g of item.groups) {
      if (g.options.length < g.minSelect) {
        errors.push({
          row: g.row,
          message: `“${g.name}” for “${item.name}” needs ${g.minSelect} choices but lists only ${g.options.length} option${g.options.length === 1 ? "" : "s"}.`,
        });
      }
      for (const o of g.options) {
        if (item.basePriceCents + o.priceDeltaCents < 0) {
          errors.push({
            row: o.row,
            message: `Option “${o.name}” would make “${item.name}” cost less than $0.`,
          });
        }
      }
    }
    out.push(item);
  }
  errors.sort((a, b) => (a.row ?? 0) - (b.row ?? 0));
  return { items: out, errors, rowCount: dataRows.length };
}

// ===== Plan against the current catalogue =====

export type PlannedItem = ImportItem & {
  /** new: will be created. duplicate: same category + name already exists. */
  status: "new" | "duplicate";
  existingId: string | null;
  existingPriceCents: number | null;
  /** The existing item's minimum quantity, to show a change before it is applied. */
  existingMinimumQuantity: number | null;
  /** The category doesn't exist yet and will be created. */
  newCategory: boolean;
};

export type ImportPlan = {
  items: PlannedItem[];
  errors: ImportError[];
  rowCount: number;
  newCategories: string[];
};

export function planMenuImport(parsed: ParsedImport, catalogue: AdminCategory[]): ImportPlan {
  const categories = new Map(catalogue.map((c) => [normName(c.name), c]));
  const newCategories = new Map<string, string>();
  const items = parsed.items.map((i): PlannedItem => {
    const cat = categories.get(normName(i.category));
    if (!cat) newCategories.set(normName(i.category), i.category);
    const existing = cat?.items.find((x) => normName(x.name) === normName(i.name)) ?? null;
    return {
      ...i,
      status: existing ? "duplicate" : "new",
      existingId: existing?.id ?? null,
      existingPriceCents: existing?.basePriceCents ?? null,
      existingMinimumQuantity: existing?.minimumQuantity ?? null,
      newCategory: !cat,
    };
  });
  return {
    items,
    errors: parsed.errors,
    rowCount: parsed.rowCount,
    newCategories: [...newCategories.values()],
  };
}

export type ImportPreview = { allowed: false } | ({ allowed: true } & ImportPlan);

export type ImportSummary = {
  categoriesCreated: number;
  itemsCreated: number;
  itemsUpdated: number;
  itemsSkipped: number;
  groupsCreated: number;
  optionsCreated: number;
  optionsUpdated: number;
  failures: { item: string; message: string }[];
};

export const importPreviewSchema = z.object({ csv: z.string().max(MAX_IMPORT_BYTES + 10_000) });
export const importApplySchema = z.object({
  csv: z.string().max(MAX_IMPORT_BYTES + 10_000),
  /** Keys of duplicate items staff explicitly chose to update; every other duplicate is skipped. */
  updateKeys: z.array(z.string().max(400)).max(MAX_IMPORT_ROWS),
  confirm: z.literal(true),
});
