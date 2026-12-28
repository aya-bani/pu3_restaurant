import { describe, expect, it } from "vitest";

import {
  changeStaffPermission,
  findAccounts,
  loadAuditPage,
  loadCustomerDetail,
  loadStaffAccess,
  loadStaffList,
  searchCustomers,
} from "@/lib/staff-data.server";
import { fail, fakeSupabase, ok } from "./fake-supabase";

const ME = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";

describe("admin pages check permissions on the server before reading anything", () => {
  it("refuses customer search without customers.read and reads no tables", async () => {
    const { client, calls } = fakeSupabase({ rpc: { has_permission: ok(false) } });
    expect(await searchCustomers(client, ME, "aisha")).toEqual({ allowed: false });
    expect(calls.filter((c) => c.kind === "from")).toEqual([]);
    expect(calls[0]).toMatchObject({
      name: "has_permission",
      args: { _user_id: ME, _permission: "customers.read" },
    });
  });

  it("refuses a customer record without customers.read", async () => {
    const { client, calls } = fakeSupabase({ rpc: { has_permission: ok(false) } });
    expect(await loadCustomerDetail(client, ME, OTHER)).toEqual({ allowed: false });
    expect(calls.some((c) => c.kind === "from")).toBe(false);
  });

  it("treats a failed permission check as no access", async () => {
    const { client, calls } = fakeSupabase({ rpc: { has_permission: fail("boom") } });
    expect(await searchCustomers(client, ME, "")).toEqual({ allowed: false });
    expect(calls.some((c) => c.kind === "from")).toBe(false);
  });

  it("refuses the staff list without users.manage", async () => {
    const { client, calls } = fakeSupabase({ rpc: { has_permission: ok(false) } });
    expect(await loadStaffList(client, ME)).toEqual({ allowed: false });
    expect(calls[0]).toMatchObject({ args: { _permission: "users.manage" } });
    expect(calls.some((c) => c.kind === "from")).toBe(false);
  });

  it("refuses the audit log without audit.read", async () => {
    const { client, calls } = fakeSupabase({ rpc: { has_permission: ok(false) } });
    expect(await loadAuditPage(client, ME, { cursor: null, entityType: null })).toEqual({
      allowed: false,
    });
    expect(calls[0]).toMatchObject({ args: { _permission: "audit.read" } });
    expect(calls.some((c) => c.kind === "from")).toBe(false);
  });

  it("lets only admins search accounts to add as staff", async () => {
    const { client, calls } = fakeSupabase({ rpc: { has_role: ok(false) } });
    expect(await findAccounts(client, ME, "siti")).toEqual({ allowed: false });
    expect(calls.some((c) => c.kind === "from")).toBe(false);
  });

  it("returns customer name, email and mobile to non-admin staff with customers.read", async () => {
    const row = {
      id: OTHER,
      full_name: "Aisha R",
      email: "aisha@example.com",
      phone: "91234567",
      created_at: "2026-12-01T00:00:00Z",
    };
    const { client, calls } = fakeSupabase({
      rpc: { has_permission: ok(true), has_role: ok(false) },
      tables: { customers: ok([row]) },
    });
    const result = await searchCustomers(client, ME, "aisha");
    expect(result).toMatchObject({
      allowed: true,
      customers: [
        { id: OTHER, fullName: "Aisha R", email: "aisha@example.com", phone: "91234567" },
      ],
    });
    // Visibility comes from the row rules, not an admin check in app code.
    expect(calls.some((c) => c.name === "has_role")).toBe(false);
  });

  it("shows a non-admin the customer record but leaves Tingkat orders admin-only", async () => {
    const { client, calls } = fakeSupabase({
      rpc: { has_permission: ok(true), has_role: ok(false) },
      tables: {
        customers: ok({
          id: OTHER,
          full_name: "Aisha R",
          email: "aisha@example.com",
          phone: "91234567",
          created_at: "2026-12-01T00:00:00Z",
        }),
        customer_accounts: ok(null),
        customer_preferences: ok(null),
      },
    });
    const result = await loadCustomerDetail(client, ME, OTHER);
    expect(result).toMatchObject({
      allowed: true,
      customer: { fullName: "Aisha R", phone: "91234567", tingkatOrders: null },
    });
    expect(calls.some((c) => c.name === "tingkat_orders")).toBe(false);
  });
});

describe("granting and revoking permissions", () => {
  it("does not call the database function for a non-admin", async () => {
    const { client, calls } = fakeSupabase({ rpc: { has_role: ok(false) } });
    const result = await changeStaffPermission(
      client,
      ME,
      { userId: OTHER, permission: "audit.read" },
      "grant",
    );
    expect(result).toEqual({ ok: false, message: "Only admins can change staff permissions." });
    expect(calls.map((c) => c.name)).toEqual(["has_role"]);
  });

  it("grants through grant_staff_permission as the signed-in admin", async () => {
    const { client, calls } = fakeSupabase({
      rpc: { has_role: ok(true), grant_staff_permission: ok(true) },
    });
    const result = await changeStaffPermission(
      client,
      ME,
      { userId: OTHER, permission: "customers.read" },
      "grant",
    );
    expect(result).toEqual({ ok: true, changed: true });
    expect(calls.at(-1)).toMatchObject({
      name: "grant_staff_permission",
      args: { _user_id: OTHER, _permission: "customers.read" },
    });
  });

  it("revokes through revoke_staff_permission", async () => {
    const { client, calls } = fakeSupabase({
      rpc: { has_role: ok(true), revoke_staff_permission: ok(false) },
    });
    const result = await changeStaffPermission(
      client,
      ME,
      { userId: OTHER, permission: "audit.read" },
      "revoke",
    );
    expect(result).toEqual({ ok: true, changed: false });
    expect(calls.at(-1)?.name).toBe("revoke_staff_permission");
  });

  it("shows a plain message when the database refuses", async () => {
    const { client } = fakeSupabase({
      rpc: {
        has_role: ok(true),
        grant_staff_permission: fail("Only admins can change staff permissions", "42501"),
      },
    });
    const result = await changeStaffPermission(
      client,
      ME,
      { userId: OTHER, permission: "audit.read" },
      "grant",
    );
    expect(result).toEqual({ ok: false, message: "Only admins can change staff permissions." });
  });
});

describe("staff access for menus", () => {
  it("gives admins the whole catalogue", async () => {
    const { client } = fakeSupabase({
      rpc: { has_role: ok(true) },
      tables: { staff_permissions: ok([]) },
    });
    const access = await loadStaffAccess(client, ME);
    expect(access.isAdmin).toBe(true);
    expect(access.permissions).toContain("audit.read");
  });

  it("ignores stored permissions outside the catalogue", async () => {
    const { client } = fakeSupabase({
      rpc: { has_role: ok(false) },
      tables: {
        staff_permissions: ok([{ permission: "audit.read" }, { permission: "made.up" }]),
      },
    });
    expect(await loadStaffAccess(client, ME)).toEqual({
      isAdmin: false,
      permissions: ["audit.read"],
    });
  });
});

describe("audit log paging", () => {
  it("pages with a quoted timestamp and id cursor", async () => {
    const { client, calls } = fakeSupabase({
      rpc: { has_permission: ok(true) },
      tables: { audit_log: ok([]) },
    });
    await loadAuditPage(client, ME, {
      cursor: { createdAt: "2026-12-05T16:07:53.123456+00:00", id: OTHER },
      entityType: "staff_permissions",
    });
    const audit = calls.find((c) => c.name === "audit_log");
    expect(audit?.ops).toContainEqual({ method: "eq", args: ["entity_type", "staff_permissions"] });
    expect(audit?.ops).toContainEqual({
      method: "or",
      args: [
        `created_at.lt."2026-12-05T16:07:53.123456+00:00",and(created_at.eq."2026-12-05T16:07:53.123456+00:00",id.lt.${OTHER})`,
      ],
    });
  });

  it("rejects a cursor that could change the filter", async () => {
    const { client } = fakeSupabase({
      rpc: { has_permission: ok(true) },
      tables: { audit_log: ok([]) },
    });
    await expect(
      loadAuditPage(client, ME, {
        cursor: { createdAt: '2026-01-01",id.gt.0', id: OTHER },
        entityType: null,
      }),
    ).rejects.toThrow();
  });
});
