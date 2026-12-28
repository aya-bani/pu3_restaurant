import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  activeToggleSchema,
  categoryCreateSchema,
  categoryUpdateSchema,
  groupCreateSchema,
  groupUpdateSchema,
  itemCreateSchema,
  itemUpdateSchema,
  menuDeleteSchema,
  optionCreateSchema,
  optionUpdateSchema,
  reorderSchema,
} from "./menu-admin";
import {
  applyMenuImport,
  createCategory,
  createGroup,
  createItem,
  createOption,
  deleteMenuRow,
  loadCatalogue,
  previewMenuImport,
  reorder,
  setActive,
  updateCategory,
  updateGroup,
  updateItem,
  updateOption,
} from "./menu-admin.server";
import { importApplySchema, importPreviewSchema } from "./menu-import";

// Admin Menu & Catalogue server functions. All run as the signed-in staff member; the menu
// tables' row rules allow writes only with settings.manage (admins pass), so the database is
// the boundary whatever the browser sends.

export const getMenuCatalogue = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => loadCatalogue(context.supabase, context.userId));

export const createMenuCategory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => categoryCreateSchema.parse(d))
  .handler(async ({ data, context }) => createCategory(context.supabase, context.userId, data));

export const updateMenuCategory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => categoryUpdateSchema.parse(d))
  .handler(async ({ data, context }) => updateCategory(context.supabase, context.userId, data));

export const createMenuItem = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => itemCreateSchema.parse(d))
  .handler(async ({ data, context }) => createItem(context.supabase, context.userId, data));

export const updateMenuItem = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => itemUpdateSchema.parse(d))
  .handler(async ({ data, context }) => updateItem(context.supabase, context.userId, data));

export const createMenuGroup = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => groupCreateSchema.parse(d))
  .handler(async ({ data, context }) => createGroup(context.supabase, context.userId, data));

export const updateMenuGroup = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => groupUpdateSchema.parse(d))
  .handler(async ({ data, context }) => updateGroup(context.supabase, context.userId, data));

export const createMenuOption = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => optionCreateSchema.parse(d))
  .handler(async ({ data, context }) => createOption(context.supabase, context.userId, data));

export const updateMenuOption = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => optionUpdateSchema.parse(d))
  .handler(async ({ data, context }) => updateOption(context.supabase, context.userId, data));

export const setMenuRowActive = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => activeToggleSchema.parse(d))
  .handler(async ({ data, context }) =>
    setActive(context.supabase, context.userId, data.table, data.id, data.isActive),
  );

export const reorderMenuRows = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => reorderSchema.parse(d))
  .handler(async ({ data, context }) =>
    reorder(context.supabase, context.userId, data.table, data.changes),
  );

export const deleteMenuEntry = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => menuDeleteSchema.parse(d))
  .handler(async ({ data, context }) =>
    deleteMenuRow(context.supabase, context.userId, data.table, data.id),
  );

export const previewMenuCsv = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => importPreviewSchema.parse(d))
  .handler(async ({ data, context }) =>
    previewMenuImport(context.supabase, context.userId, data.csv),
  );

export const importMenuCsv = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => importApplySchema.parse(d))
  .handler(async ({ data, context }) =>
    applyMenuImport(context.supabase, context.userId, data.csv, data.updateKeys),
  );
