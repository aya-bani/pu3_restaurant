import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { AUDIT_ENTITY_TYPES } from "./audit";
import { permissionChangeSchema } from "./permissions";
import {
  auditCursorSchema,
  changeStaffPermission,
  findAccounts,
  loadAuditPage,
  loadCustomerDetail,
  loadStaffContext,
  loadStaffList,
  searchCustomers,
} from "./staff-data.server";

// Admin shell server functions. Each one checks the caller's permission in the database
// before reading anything, and reads as the caller so row-level security still applies.
// Hiding a menu item in the browser is only a convenience.

const searchSchema = z.object({ query: z.string().max(200) });

export const getStaffContext = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => loadStaffContext(context.supabase, context.userId));

export const searchCustomerRecords = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => searchSchema.parse(d))
  .handler(async ({ data, context }) =>
    searchCustomers(context.supabase, context.userId, data.query),
  );

export const getCustomerRecord = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ customerId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) =>
    loadCustomerDetail(context.supabase, context.userId, data.customerId),
  );

export const getStaffList = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => loadStaffList(context.supabase, context.userId));

export const searchAccounts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => searchSchema.parse(d))
  .handler(async ({ data, context }) => findAccounts(context.supabase, context.userId, data.query));

export const grantPermission = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => permissionChangeSchema.parse(d))
  .handler(async ({ data, context }) =>
    changeStaffPermission(context.supabase, context.userId, data, "grant"),
  );

export const revokePermission = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => permissionChangeSchema.parse(d))
  .handler(async ({ data, context }) =>
    changeStaffPermission(context.supabase, context.userId, data, "revoke"),
  );

export const getAuditLog = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        cursor: auditCursorSchema.nullable(),
        entityType: z.enum(AUDIT_ENTITY_TYPES).nullable(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => loadAuditPage(context.supabase, context.userId, data));
