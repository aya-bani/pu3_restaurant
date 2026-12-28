import { z } from "zod";

// Staff permission catalogue for V1. The database accepts any well-formed name, so the app
// only ever offers these. Admins pass every check in the database (`has_permission`), so they
// never need rows here. `inUse` marks the ones a Stage 1 screen already relies on.

export const PERMISSION_CATALOGUE = [
  {
    name: "reservations.read",
    area: "Reservations",
    label: "View reservations",
    inUse: true,
  },
  {
    name: "reservations.manage",
    area: "Reservations",
    label: "Manage reservations",
    inUse: true,
  },
  { name: "orders.read", area: "Orders", label: "View orders", inUse: true },
  { name: "orders.manage", area: "Orders", label: "Manage orders", inUse: true },
  { name: "catering.read", area: "Catering", label: "View catering enquiries", inUse: true },
  { name: "catering.manage", area: "Catering", label: "Manage catering", inUse: true },
  { name: "invoicing.manage", area: "Finance", label: "Manage invoices", inUse: false },
  { name: "financials.read", area: "Finance", label: "View financial figures", inUse: false },
  { name: "drivers.manage", area: "Delivery", label: "Manage drivers", inUse: false },
  { name: "customers.read", area: "Customers", label: "View customer records", inUse: true },
  { name: "settings.manage", area: "Settings", label: "Manage settings", inUse: true },
  { name: "users.manage", area: "Staff", label: "View staff permissions", inUse: true },
  { name: "audit.read", area: "Staff", label: "View the audit log", inUse: true },
] as const;

export type PermissionName = (typeof PERMISSION_CATALOGUE)[number]["name"];

export const PERMISSION_NAMES = PERMISSION_CATALOGUE.map((p) => p.name) as [
  PermissionName,
  ...PermissionName[],
];

export function isPermissionName(value: unknown): value is PermissionName {
  return typeof value === "string" && (PERMISSION_NAMES as readonly string[]).includes(value);
}

export function permissionLabel(name: string): string {
  return PERMISSION_CATALOGUE.find((p) => p.name === name)?.label ?? name;
}

/** Input for granting or revoking: only catalogue names are ever sent to the database. */
export const permissionChangeSchema = z.object({
  userId: z.string().uuid(),
  permission: z.enum(PERMISSION_NAMES),
});

export type StaffAccess = { isAdmin: boolean; permissions: PermissionName[] };

/** Mirrors `has_permission`: admins hold everything, others hold what was granted. */
export function effectivePermissions(
  isAdmin: boolean,
  granted: readonly string[],
): PermissionName[] {
  if (isAdmin) return [...PERMISSION_NAMES];
  return PERMISSION_NAMES.filter((name) => granted.includes(name));
}

/** A list means any one of them is enough. */
export function canAccess(
  access: StaffAccess,
  requirement: AdminRequirement | readonly AdminRequirement[],
): boolean {
  if (Array.isArray(requirement)) return requirement.some((r) => canAccess(access, r));
  if (requirement === "admin") return access.isAdmin;
  if (requirement === "staff") return hasAnyStaffAccess(access);
  return access.isAdmin || access.permissions.includes(requirement as PermissionName);
}

export function hasAnyStaffAccess(access: StaffAccess): boolean {
  return access.isAdmin || access.permissions.length > 0;
}

/**
 * "admin" means the admin role itself: the Tingkat tables only open to admins. "staff" means
 * any staff access at all (the admin shell already turns everyone else away).
 */
export type AdminRequirement = "admin" | "staff" | PermissionName;

export type AdminSection = {
  to:
    | "/admin"
    | "/admin/reservations"
    | "/admin/orders"
    | "/admin/mini-buffet"
    | "/admin/catering"
    | "/admin/menu"
    | "/admin/tingkat"
    | "/admin/customers"
    | "/admin/staff"
    | "/admin/audit";
  label: string;
  requires: AdminRequirement | readonly AdminRequirement[];
};

export const ADMIN_SECTIONS: AdminSection[] = [
  { to: "/admin", label: "Home", requires: "staff" },
  {
    to: "/admin/reservations",
    label: "Reservations",
    requires: ["reservations.read", "reservations.manage"],
  },
  { to: "/admin/orders", label: "Delivery & Takeaway", requires: ["orders.read", "orders.manage"] },
  // Mini Buffet uses the same orders.read / orders.manage permissions as Delivery & Takeaway.
  { to: "/admin/mini-buffet", label: "Mini Buffet", requires: ["orders.read", "orders.manage"] },
  { to: "/admin/catering", label: "Catering", requires: ["catering.read", "catering.manage"] },
  // Menu changes need settings.manage only: managing orders doesn't open the catalogue.
  { to: "/admin/menu", label: "Menu & Catalogue", requires: "settings.manage" },
  { to: "/admin/tingkat", label: "Tingkat", requires: "admin" },
  { to: "/admin/customers", label: "Customers", requires: "customers.read" },
  { to: "/admin/staff", label: "Staff & Permissions", requires: "users.manage" },
  { to: "/admin/audit", label: "Audit Log", requires: "audit.read" },
];

/** Navigation convenience only: every page's server function checks again. */
export function visibleSections(access: StaffAccess): AdminSection[] {
  return ADMIN_SECTIONS.filter((s) => canAccess(access, s.requires));
}
