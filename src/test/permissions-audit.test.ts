import { describe, expect, it } from "vitest";

import { cleanSearchTerm, customerSearchFilter, profileSearchFilter } from "@/lib/admin-search";
import {
  actorName,
  describeAuditEvent,
  referencedIds,
  summariseChanges,
  type AuditRow,
} from "@/lib/audit";
import {
  PERMISSION_NAMES,
  effectivePermissions,
  permissionChangeSchema,
  visibleSections,
} from "@/lib/permissions";

const USER = "22222222-2222-4222-8222-222222222222";

describe("permission catalogue", () => {
  it("holds exactly the V1 permission names", () => {
    expect([...PERMISSION_NAMES].sort()).toEqual(
      [
        "reservations.read",
        "reservations.manage",
        "orders.read",
        "orders.manage",
        "catering.read",
        "catering.manage",
        "invoicing.manage",
        "drivers.manage",
        "customers.read",
        "financials.read",
        "settings.manage",
        "users.manage",
        "audit.read",
      ].sort(),
    );
  });

  it("matches the database's naming rule", () => {
    for (const name of PERMISSION_NAMES) {
      expect(name).toMatch(/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/);
    }
  });

  it("only lets catalogue names through to grant or revoke, never 'admin'", () => {
    expect(
      permissionChangeSchema.safeParse({ userId: USER, permission: "audit.read" }).success,
    ).toBe(true);
    for (const permission of ["admin", "audit.write", "Audit.Read", ""]) {
      expect(permissionChangeSchema.safeParse({ userId: USER, permission }).success).toBe(false);
    }
    expect(
      permissionChangeSchema.safeParse({ userId: "nope", permission: "audit.read" }).success,
    ).toBe(false);
  });

  it("shows menu items by access: Home for all staff, Tingkat for admins only", () => {
    const admin = { isAdmin: true, permissions: effectivePermissions(true, []) };
    expect(visibleSections(admin).map((s) => [s.to, s.label])).toEqual([
      ["/admin", "Home"],
      ["/admin/reservations", "Reservations"],
      ["/admin/orders", "Delivery & Takeaway"],
      ["/admin/mini-buffet", "Mini Buffet"],
      ["/admin/catering", "Catering"],
      ["/admin/menu", "Menu & Catalogue"],
      ["/admin/tingkat", "Tingkat"],
      ["/admin/customers", "Customers"],
      ["/admin/staff", "Staff & Permissions"],
      ["/admin/audit", "Audit Log"],
    ]);
    for (const p of ["reservations.read", "reservations.manage"]) {
      const staff = { isAdmin: false, permissions: effectivePermissions(false, [p]) };
      expect(visibleSections(staff).map((s) => s.to)).toEqual(["/admin", "/admin/reservations"]);
    }
    const auditor = { isAdmin: false, permissions: effectivePermissions(false, ["audit.read"]) };
    expect(visibleSections(auditor).map((s) => s.to)).toEqual(["/admin", "/admin/audit"]);
    for (const p of ["orders.read", "orders.manage"]) {
      const staff = { isAdmin: false, permissions: effectivePermissions(false, [p]) };
      expect(visibleSections(staff).map((s) => s.to)).toEqual([
        "/admin",
        "/admin/orders",
        "/admin/mini-buffet",
      ]);
    }
    // Menu & Catalogue needs settings.manage; managing orders doesn't open it.
    const settings = {
      isAdmin: false,
      permissions: effectivePermissions(false, ["settings.manage"]),
    };
    expect(visibleSections(settings).map((s) => s.to)).toEqual(["/admin", "/admin/menu"]);
    const orderManager = {
      isAdmin: false,
      permissions: effectivePermissions(false, ["orders.read", "orders.manage"]),
    };
    expect(visibleSections(orderManager).map((s) => s.to)).not.toContain("/admin/menu");
    for (const p of ["catering.read", "catering.manage"]) {
      const staff = { isAdmin: false, permissions: effectivePermissions(false, [p]) };
      expect(visibleSections(staff).map((s) => s.to)).toEqual(["/admin", "/admin/catering"]);
    }
    // Staff holding a permission no section uses yet still get Home, never Tingkat.
    const noSection = {
      isAdmin: false,
      permissions: effectivePermissions(false, ["drivers.manage"]),
    };
    expect(visibleSections(noSection).map((s) => s.to)).toEqual(["/admin"]);
    // Someone with no staff access sees nothing (the shell also turns them away).
    expect(visibleSections({ isAdmin: false, permissions: [] })).toEqual([]);
  });
});

describe("staff search filters", () => {
  it("strips characters that could change the filter", () => {
    expect(cleanSearchTerm(' a"b\\c%d*e ')).toBe("abcde");
    expect(customerSearchFilter('x",id.neq.0')).toBe(
      'full_name.ilike."%x,id.neq.0%",email.ilike."%x,id.neq.0%"',
    );
  });

  it("matches a phone typed with +65 against the saved 8 digits", () => {
    expect(customerSearchFilter("+65 9123 4567")).toContain('phone.ilike."%91234567%"');
  });

  it("needs at least two characters", () => {
    expect(customerSearchFilter(" a ")).toBeNull();
    expect(profileSearchFilter("si")).toBe('full_name.ilike."%si%",email.ilike."%si%"');
  });
});

describe("audit log wording", () => {
  const names = {
    people: { [USER]: "Siti", admin: "Owner" },
    customers: { c1: "Aisha" },
  };
  const row = (r: Partial<AuditRow>): AuditRow => ({
    id: "r",
    createdAt: "2026-12-05T10:00:00Z",
    actorUserId: "admin",
    action: "x",
    entityType: "x",
    entityId: null,
    before: null,
    after: null,
    ...r,
  });

  it("describes permission grants and revokes with names", () => {
    const grant = row({
      action: "staff_permissions.created",
      entityType: "staff_permissions",
      after: { user_id: USER, permission: "audit.read" },
    });
    expect(describeAuditEvent(grant, names)).toBe('Granted "View the audit log" to Siti');
    expect(actorName(grant, names)).toBe("Owner");
    const revoke = row({
      action: "staff_permissions.deleted",
      entityType: "staff_permissions",
      before: { user_id: USER, permission: "audit.read" },
    });
    expect(describeAuditEvent(revoke, names)).toBe('Revoked "View the audit log" from Siti');
  });

  it("describes address and preference changes for the customer", () => {
    expect(
      describeAuditEvent(
        row({
          action: "customer_addresses.created",
          entityType: "customer_addresses",
          after: { customer_id: "c1", label: "Office" },
        }),
        names,
      ),
    ).toBe('Added saved address "Office" for Aisha');
    expect(
      describeAuditEvent(
        row({
          action: "customer_preferences.updated",
          entityType: "customer_preferences",
          after: { customer_id: "unknown" },
        }),
        names,
      ),
    ).toBe("Changed marketing preferences");
  });

  it("describes food order actions by name and hides payment and request ids", () => {
    const o = {
      id: "o1",
      order_reference: "PU3D-ABCD2345",
      order_type: "DELIVERY",
      guest_name: "Lina",
      fulfilment_date: "2026-12-10",
      payment_reference: "pi_secret",
      client_request_id: "req",
    };
    const event = (action: string) =>
      describeAuditEvent(row({ action, entityType: "food_orders", after: o }), names);
    expect(event("food_orders.created")).toBe(
      "New food order PU3D-ABCD2345 (Lina, delivery, 2026-12-10)",
    );
    expect(event("food_orders.restricted_quote_approved")).toMatch(
      /^Delivery quote approved for PU3D-ABCD2345/,
    );
    expect(event("food_orders.cancelled_by_customer")).toMatch(/^Customer cancelled PU3D-ABCD2345/);
    const fields = summariseChanges(
      row({
        before: { ...o, status: "AWAITING_PAYMENT" },
        after: { ...o, status: "PAID", payment_reference: "pi_other" },
      }),
    ).map((c) => c.field);
    expect(fields).toEqual(["Status"]);
  });

  it("describes menu changes by name, without parent ids", () => {
    const item = { id: "i", category_id: "c", name: "Nasi Lemak", base_price_cents: 1200 };
    expect(
      describeAuditEvent(
        row({ action: "menu_items.created", entityType: "menu_items", after: item }),
        names,
      ),
    ).toBe('Added item "Nasi Lemak" to the menu');
    expect(
      describeAuditEvent(
        row({
          action: "menu_modifier_options.deleted",
          entityType: "menu_modifier_options",
          before: { name: "Egg" },
        }),
        names,
      ),
    ).toBe('Removed modifier option "Egg" from the menu');
    expect(
      summariseChanges({
        before: item,
        after: { ...item, category_id: "d", base_price_cents: 1300 },
      }),
    ).toEqual([{ field: "Price before GST (cents)", from: "1200", to: "1300" }]);
  });

  it("describes reservation actions by name, without internal ids", () => {
    const booking = {
      id: "r1",
      reservation_reference: "PU3R-ABCD2345",
      guest_name: "Aisha",
      pax: 12,
      reservation_date: "2026-12-10",
      start_time: "19:00:00",
    };
    const event = (action: string) =>
      describeAuditEvent(row({ action, entityType: "reservations", after: booking }), names);
    expect(event("reservation.created")).toBe(
      "New reservation PU3R-ABCD2345 (Aisha, 12 guests, 2026-12-10 19:00)",
    );
    expect(event("reservation.deposit_verified")).toMatch(/^Deposit verified for PU3R-ABCD2345/);
    expect(event("reservation.customer_cancelled")).toMatch(/^Customer cancelled PU3R-ABCD2345/);
    expect(event("reservation.expired")).toMatch(/^Deposit hold expired for PU3R-ABCD2345/);
    expect(
      summariseChanges({
        before: { ...booking, status: "AWAITING_DEPOSIT", deposit_proof_path: "x/y.png" },
        after: { ...booking, status: "DEPOSIT_SUBMITTED", deposit_proof_path: "x/z.png" },
      }),
    ).toEqual([{ field: "Status", from: "AWAITING_DEPOSIT", to: "DEPOSIT_SUBMITTED" }]);
  });

  it("uses neutral wording when the viewer can't see a name", () => {
    const r = row({ actorUserId: "someone" });
    expect(actorName(r, names)).toBe("Staff or customer account");
    expect(actorName(row({ actorUserId: null }), names)).toBe("System");
  });

  it("lists only fields that changed, readably, without ids or timestamps", () => {
    const changes = summariseChanges({
      before: {
        id: "a",
        customer_id: "c1",
        label: "Home",
        is_default: false,
        updated_at: "2026-12-01T00:00:00Z",
        unit_number: null,
      },
      after: {
        id: "a",
        customer_id: "c1",
        label: "Home",
        is_default: true,
        updated_at: "2026-12-02T00:00:00Z",
        unit_number: "#08-45",
      },
    });
    expect(changes).toEqual([
      { field: "Default address", from: "No", to: "Yes" },
      { field: "Unit", from: "—", to: "#08-45" },
    ]);
  });

  it("lists what was set on create and what was removed on delete", () => {
    expect(
      summariseChanges({
        before: null,
        after: { id: "x", permission: "audit.read", granted_by: "y" },
      }),
    ).toEqual([{ field: "Permission", from: null, to: "View the audit log" }]);
    expect(
      summariseChanges({ before: { label: "Gym", recipient_name: null }, after: null }),
    ).toEqual([{ field: "Name", from: "Gym", to: null }]);
  });

  it("collects the people and customers a page mentions", () => {
    expect(
      referencedIds([
        row({ actorUserId: "admin", after: { user_id: USER } }),
        row({ actorUserId: null, before: { customer_id: "c1" } }),
      ]),
    ).toEqual({ people: ["admin", USER], customers: ["c1"] });
  });
});
