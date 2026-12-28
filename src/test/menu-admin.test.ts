import { describe, expect, it } from "vitest";

import {
  centsToInput,
  groupCreateSchema,
  itemUpdateSchema,
  itemWarnings,
  moveInOrder,
  nextDisplayOrder,
  itemCreateSchema,
  optionCreateSchema,
  parseDollars,
  parseMinimumQuantity,
  selectRule,
  type AdminCategory,
} from "@/lib/menu-admin";
import {
  importApplySchema,
  itemKey,
  MENU_IMPORT_EXAMPLE,
  parseCsv,
  parseMenuImport,
  planMenuImport,
} from "@/lib/menu-import";
import { adminItem, CAT, ITEM } from "./menu-fixtures";

describe("prices in the backend's format (cents, before GST)", () => {
  it("reads dollars typed by staff into whole cents", () => {
    expect(parseDollars("12")).toBe(1200);
    expect(parseDollars("12.5")).toBe(1250);
    expect(parseDollars("$12.05")).toBe(1205);
    expect(parseDollars(" 1,250.00 ")).toBe(125000);
    expect(parseDollars("0")).toBe(0);
  });

  it("refuses anything that isn't a plain amount", () => {
    for (const bad of ["", "abc", "12.345", "1e3", "-2", "12.", "$", "100000.01"]) {
      expect(parseDollars(bad)).toBeNull();
    }
    expect(parseDollars("-1.50", { allowNegative: true })).toBe(-150);
  });

  it("shows stored cents back as an editable amount", () => {
    expect(centsToInput(1200)).toBe("12.00");
    expect(centsToInput(-150)).toBe("-1.50");
  });

  it("an item update carries integer cents and keeps the GST flag as sent", () => {
    const parsed = itemUpdateSchema.parse({
      id: ITEM,
      categoryId: CAT,
      name: "  Teh  ",
      description: "",
      basePriceCents: 350,
      gstApplicable: false,
      isActive: true,
      isAvailable: false,
      minimumQuantity: 1,
    });
    expect(parsed).toMatchObject({
      name: "Teh",
      description: null,
      basePriceCents: 350,
      gstApplicable: false,
    });
    expect(itemUpdateSchema.safeParse({ ...parsed, basePriceCents: 3.5 }).success).toBe(false);
    expect(itemUpdateSchema.safeParse({ ...parsed, basePriceCents: -1 }).success).toBe(false);
    expect(itemUpdateSchema.safeParse({ ...parsed, gstApplicable: undefined }).success).toBe(false);
  });

  it("modifier options may reduce the price; groups need max >= min", () => {
    expect(
      optionCreateSchema.safeParse({
        groupId: ITEM,
        name: "No egg",
        priceDeltaCents: -100,
        isActive: true,
      }).success,
    ).toBe(true);
    expect(
      groupCreateSchema.safeParse({
        itemId: ITEM,
        name: "Protein",
        minSelect: 2,
        maxSelect: 1,
        isActive: true,
      }).success,
    ).toBe(false);
    expect(
      groupCreateSchema.safeParse({
        itemId: ITEM,
        name: "Protein",
        minSelect: 1,
        maxSelect: 1,
        isActive: true,
      }).success,
    ).toBe(true);
  });
});

describe("minimum quantity (admin)", () => {
  const fields = {
    categoryId: CAT,
    name: "Vegetarian Set Meal",
    description: "",
    basePriceCents: 800,
    gstApplicable: true,
    isActive: true,
    isAvailable: true,
  };

  it("normal items have a minimum of 1 and a set meal can have 10", () => {
    expect(itemCreateSchema.parse({ ...fields, minimumQuantity: 1 }).minimumQuantity).toBe(1);
    expect(itemCreateSchema.parse({ ...fields, minimumQuantity: 10 }).minimumQuantity).toBe(10);
    expect(
      itemUpdateSchema.parse({ ...fields, id: ITEM, minimumQuantity: 6 }).minimumQuantity,
    ).toBe(6);
  });

  it("refuses 0, negative values, non-integers and a missing minimum", () => {
    for (const bad of [0, -1, -10, 2.5, 0.5, Number.NaN, 100]) {
      expect(itemCreateSchema.safeParse({ ...fields, minimumQuantity: bad }).success).toBe(false);
    }
    expect(itemCreateSchema.safeParse(fields).success).toBe(false);
  });

  it("reads what staff type: whole numbers from 1 only", () => {
    expect(parseMinimumQuantity("10")).toBe(10);
    expect(parseMinimumQuantity(" 1 ")).toBe(1);
    expect(parseMinimumQuantity("99")).toBe(99);
    for (const bad of ["", "0", "-1", "-10", "2.5", "1.0", "1e1", "ten", "100", "+3"]) {
      expect(parseMinimumQuantity(bad)).toBeNull();
    }
  });
});

describe("display order", () => {
  const rows = [
    { id: "a", displayOrder: 10 },
    { id: "b", displayOrder: 20 },
    { id: "c", displayOrder: 30 },
  ];

  it("moving swaps neighbours and saves only what changed", () => {
    expect(moveInOrder(rows, "c", "up")).toEqual([
      { id: "c", displayOrder: 20 },
      { id: "b", displayOrder: 30 },
    ]);
    expect(moveInOrder(rows, "a", "up")).toEqual([]);
    expect(moveInOrder(rows, "c", "down")).toEqual([]);
  });

  it("renumbers ties left by earlier edits", () => {
    const tied = [
      { id: "a", displayOrder: 0 },
      { id: "b", displayOrder: 0 },
      { id: "c", displayOrder: 0 },
    ];
    expect(moveInOrder(tied, "a", "down")).toEqual([
      { id: "b", displayOrder: 10 },
      { id: "a", displayOrder: 20 },
      { id: "c", displayOrder: 30 },
    ]);
  });

  it("a new row goes last", () => {
    expect(nextDisplayOrder([])).toBe(10);
    expect(nextDisplayOrder(rows)).toBe(40);
  });
});

describe("modifier wording and warnings", () => {
  it("describes min/max as customers will be asked", () => {
    expect(selectRule(1, 1)).toBe("Required · choose 1");
    expect(selectRule(0, 3)).toBe("Optional · up to 3");
    expect(selectRule(1, 2)).toBe("Required · choose 1–2");
  });

  it("warns when a required group can't be satisfied or a price goes negative", () => {
    const item = adminItem({
      basePriceCents: 100,
      groups: [
        {
          id: "g",
          itemId: ITEM,
          name: "Protein",
          minSelect: 1,
          maxSelect: 1,
          displayOrder: 10,
          isActive: true,
          options: [
            {
              id: "o1",
              groupId: "g",
              name: "Chicken",
              priceDeltaCents: 0,
              displayOrder: 10,
              isActive: false,
            },
            {
              id: "o2",
              groupId: "g",
              name: "Discount",
              priceDeltaCents: -200,
              displayOrder: 20,
              isActive: false,
            },
          ],
        },
      ],
    });
    expect(itemWarnings(item)).toEqual([expect.stringMatching(/needs 1 choice but has 0 active/)]);
    item.groups[0]!.options[1]!.isActive = true;
    expect(itemWarnings(item)).toEqual([expect.stringMatching(/negative/)]);
  });
});

describe("CSV", () => {
  it("handles quotes, escaped quotes, commas, CRLF and a BOM", () => {
    expect(parseCsv('﻿a,"b, c","say ""hi"""\r\n1,,3\n')).toEqual([
      ["a", "b, c", 'say "hi"'],
      ["1", "", "3"],
    ]);
    expect(parseCsv('x,"line\nbreak"')).toEqual([["x", "line\nbreak"]]);
  });
});

describe("bulk import: parsing and validation", () => {
  it("reads the example file into items with modifiers", () => {
    const r = parseMenuImport(MENU_IMPORT_EXAMPLE);
    expect(r.errors).toEqual([]);
    expect(r.rowCount).toBe(8);
    expect(r.items.map((i) => [i.name, i.minimumQuantity])).toEqual([
      ["Nasi Lemak", 1],
      ["Mee Goreng", 1],
      ["Vegetarian Set Meal", 10],
      ["Teh Tarik", 1],
    ]);
    const nasi = r.items[0]!;
    expect(nasi).toMatchObject({
      basePriceCents: 1200,
      gstApplicable: true,
      isAvailable: true,
      rows: [2, 3, 4, 5],
    });
    expect(nasi.description).toBe("Coconut rice, sambal, anchovies, peanuts and egg");
    expect(nasi.groups).toEqual([
      expect.objectContaining({
        name: "Protein",
        minSelect: 1,
        maxSelect: 1,
        options: [
          expect.objectContaining({ name: "Fried chicken", priceDeltaCents: 0 }),
          expect.objectContaining({ name: "Beef rendang", priceDeltaCents: 200 }),
        ],
      }),
      expect.objectContaining({ name: "Add-ons", minSelect: 0, maxSelect: 2 }),
    ]);
  });

  it("rejects malformed rows with their row numbers and keeps the good ones", () => {
    const csv = [
      "category,item,price,gst_applicable,available,modifier_group,option,option_price",
      "Mains,Good,10.00,yes,,,,",
      ",No category,5,,,,,",
      "Mains,,5,,,,,",
      "Mains,Bad price,12.345,,,,,",
      "Mains,Negative,-3,,,,,",
      "Mains,Bad gst,5,maybe,,,,",
      "Mains,No price,,,,,,",
      "Mains,Orphan option,5,,,,Egg,1",
      "Mains,Group no option,5,,,Protein,,",
      "Mains,Bad option price,5,,,Protein,Egg,abc",
    ].join("\n");
    const r = parseMenuImport(csv);
    expect(r.items.map((i) => i.name)).toEqual(["Good"]);
    expect(r.errors.map((e) => e.row)).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(r.errors[2]!.message).toMatch(/12\.345/);
  });

  it("needs the required columns and refuses unknown ones", () => {
    expect(parseMenuImport("category,item\nMains,X").errors[0]!.message).toMatch(
      /Missing column: price/,
    );
    expect(parseMenuImport("category,item,price,colour\nMains,X,1").errors[0]!.message).toMatch(
      /Unknown column: colour/,
    );
    expect(parseMenuImport("").errors[0]!.message).toMatch(/empty/);
  });

  it("rejects conflicting repeats of the same item and duplicate options", () => {
    const csv = [
      "category,item,price,modifier_group,min_select,max_select,option",
      "Mains,Nasi,12,Protein,1,1,Chicken",
      "mains,NASI ,13,Protein,,,Beef",
      "Mains,Nasi,,Protein,,,chicken",
      "Mains,Nasi,,Protein,2,,Fish",
    ].join("\n");
    const r = parseMenuImport(csv);
    expect(r.errors.map((e) => [e.row, e.message.slice(0, 20)])).toEqual([
      [3, "Price for “NASI” dif"],
      [4, "Option “chicken” app"],
      [5, "min_select/max_selec"],
    ]);
  });

  it("minimum_quantity: blank becomes 1, 10 is kept, a malformed value is an error", () => {
    const csv = [
      "category,item,price,minimum_quantity,modifier_group,option",
      "Mains,Teh,3,,,",
      "Sets,Vegetarian Set Meal,8,10,Rice,White",
      "Sets,Vegetarian Set Meal,,,Rice,Brown",
      "Sets,Zero,8,0,,",
      "Sets,Negative,8,-2,,",
      "Sets,Fraction,8,2.5,,",
      "Sets,Words,8,ten,,",
    ].join("\n");
    const r = parseMenuImport(csv);
    expect(r.items.map((i) => [i.name, i.minimumQuantity])).toEqual([
      ["Teh", 1],
      ["Vegetarian Set Meal", 10],
    ]);
    expect(r.errors.map((e) => e.row)).toEqual([5, 6, 7, 8]);
    for (const e of r.errors) expect(e.message).toMatch(/minimum_quantity .* whole number from 1/);
  });

  it("a file without the minimum_quantity column still imports, at a minimum of 1", () => {
    const r = parseMenuImport("category,item,price\nMains,Teh,3");
    expect(r.errors).toEqual([]);
    expect(r.items[0]!.minimumQuantity).toBe(1);
  });

  it("a later row can't give a different minimum for the same item", () => {
    const r = parseMenuImport(
      "category,item,price,minimum_quantity,modifier_group,option\nSets,Veg,8,10,Rice,White\nSets,Veg,,5,Rice,Brown",
    );
    expect(r.errors).toEqual([
      { row: 3, message: expect.stringMatching(/^minimum_quantity for “Veg” differs from row 2/) },
    ]);
  });

  it("refuses a group that can't be satisfied", () => {
    const r = parseMenuImport(
      "category,item,price,modifier_group,min_select,max_select,option\nMains,Nasi,12,Sides,2,2,Egg",
    );
    expect(r.errors[0]!.message).toMatch(/needs 2 choices but lists only 1 option/);
  });
});

describe("bulk import: duplicates and confirmation", () => {
  const catalogue: AdminCategory[] = [
    {
      id: CAT,
      name: "Mains",
      description: null,
      displayOrder: 10,
      isActive: true,
      items: [adminItem({ name: "Mee Goreng", basePriceCents: 900 })],
    },
  ];

  it("marks items already on the menu (by category + name, any case) and new categories", () => {
    const plan = planMenuImport(parseMenuImport(MENU_IMPORT_EXAMPLE), catalogue);
    expect(plan.items.map((i) => [i.name, i.status, i.newCategory])).toEqual([
      ["Nasi Lemak", "new", false],
      ["Mee Goreng", "duplicate", false],
      ["Vegetarian Set Meal", "new", true],
      ["Teh Tarik", "new", true],
    ]);
    expect(plan.items[1]).toMatchObject({
      existingId: ITEM,
      existingPriceCents: 900,
      existingMinimumQuantity: 1,
      key: itemKey("mains", "mee goreng"),
    });
    expect(plan.newCategories).toEqual(["Sets", "Drinks"]);
  });

  it("the update preview carries the current and new minimum so a change can be shown", () => {
    const cat: AdminCategory[] = [
      {
        ...catalogue[0]!,
        items: [adminItem({ name: "Mee Goreng", minimumQuantity: 10 })],
      },
    ];
    const plan = planMenuImport(
      parseMenuImport("category,item,price,minimum_quantity\nMains,Mee Goreng,9,12"),
      cat,
    );
    expect(plan.items[0]).toMatchObject({
      status: "duplicate",
      existingMinimumQuantity: 10,
      minimumQuantity: 12,
    });
  });

  it("writing needs an explicit confirmation", () => {
    expect(importApplySchema.safeParse({ csv: "x", updateKeys: [] }).success).toBe(false);
    expect(importApplySchema.safeParse({ csv: "x", updateKeys: [], confirm: false }).success).toBe(
      false,
    );
    expect(importApplySchema.safeParse({ csv: "x", updateKeys: [], confirm: true }).success).toBe(
      true,
    );
  });
});
