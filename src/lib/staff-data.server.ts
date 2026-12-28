import { z } from "zod";

import { toSavedAddress } from "./account-data.server";
import { customerSearchFilter, profileSearchFilter } from "./admin-search";
import { asRecord, referencedIds, type AuditNames, type AuditRow } from "./audit";
import { DEFAULT_PREFERENCES, type MarketingPreferences, type SavedAddress } from "./account";
import { effectivePermissions, type PermissionName, type StaffAccess } from "./permissions";
import type { AppSupabaseClient } from "./supabase-client-type";

// Staff-side reads and actions for the admin shell. Every function first asks the database
// whether the caller holds the permission (`has_permission` / `has_role`), then queries as
// the caller, so row-level security still decides which rows come back. Nothing here uses
// the service-role key.

export type Denied = { allowed: false };
const DENIED: Denied = { allowed: false };

export async function loadStaffAccess(
  supabase: AppSupabaseClient,
  userId: string,
): Promise<StaffAccess> {
  const [roleRes, permsRes] = await Promise.all([
    supabase.rpc("has_role", { _user_id: userId, _role: "admin" }),
    supabase.from("staff_permissions").select("permission").eq("user_id", userId),
  ]);
  if (roleRes.error || permsRes.error) {
    console.error("staff access load failed", roleRes.error?.message, permsRes.error?.message);
    throw new Error("Couldn't check your access.");
  }
  const isAdmin = roleRes.data === true;
  return {
    isAdmin,
    permissions: effectivePermissions(
      isAdmin,
      permsRes.data.map((r) => r.permission),
    ),
  };
}

export async function holdsPermission(
  supabase: AppSupabaseClient,
  userId: string,
  permission: PermissionName,
): Promise<boolean> {
  const { data, error } = await supabase.rpc("has_permission", {
    _user_id: userId,
    _permission: permission,
  });
  if (error) {
    console.error("has_permission failed", error.message);
    return false;
  }
  return data === true;
}

export async function isAdminRole(supabase: AppSupabaseClient, userId: string): Promise<boolean> {
  const { data, error } = await supabase.rpc("has_role", { _user_id: userId, _role: "admin" });
  if (error) {
    console.error("has_role failed", error.message);
    return false;
  }
  return data === true;
}

export async function loadStaffContext(supabase: AppSupabaseClient, userId: string) {
  const [access, profileRes] = await Promise.all([
    loadStaffAccess(supabase, userId),
    supabase.from("profiles").select("full_name, email, avatar_url").eq("id", userId).maybeSingle(),
  ]);
  const p = profileRes.data;
  return {
    userId,
    me: { name: p?.full_name ?? null, email: p?.email ?? null, avatarUrl: p?.avatar_url ?? null },
    access,
  };
}

// ===== Customers =====

export type CustomerSummary = {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  createdAt: string;
  hasLogin: boolean;
  addressCount: number;
};

export async function searchCustomers(
  supabase: AppSupabaseClient,
  userId: string,
  query: string,
): Promise<Denied | { allowed: true; customers: CustomerSummary[] }> {
  // The row rules on `customers` (admin, or customers.read) decide what this returns.
  if (!(await holdsPermission(supabase, userId, "customers.read"))) return DENIED;

  let request = supabase
    .from("customers")
    .select("id, full_name, email, phone, created_at")
    .order("created_at", { ascending: false })
    .limit(50);
  const filter = customerSearchFilter(query);
  if (filter) request = request.or(filter);
  const customersRes = await request;
  if (customersRes.error) {
    console.error("customer search failed", customersRes.error.message);
    throw new Error("Couldn't search customers.");
  }

  const ids = customersRes.data.map((c) => c.id);
  const [linksRes, addressesRes] = ids.length
    ? await Promise.all([
        supabase.from("customer_accounts").select("customer_id").in("customer_id", ids),
        supabase.from("customer_addresses").select("customer_id").in("customer_id", ids),
      ])
    : [
        { data: [], error: null },
        { data: [], error: null },
      ];
  if (linksRes.error || addressesRes.error) {
    console.error("customer search details failed");
    throw new Error("Couldn't search customers.");
  }
  const linked = new Set(linksRes.data.map((l) => l.customer_id));
  const addressCounts = new Map<string, number>();
  for (const a of addressesRes.data) {
    addressCounts.set(a.customer_id, (addressCounts.get(a.customer_id) ?? 0) + 1);
  }

  return {
    allowed: true,
    customers: customersRes.data.map((c) => ({
      id: c.id,
      fullName: c.full_name,
      email: c.email,
      phone: c.phone,
      createdAt: c.created_at,
      hasLogin: linked.has(c.id),
      addressCount: addressCounts.get(c.id) ?? 0,
    })),
  };
}

export type CustomerDetail = {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  createdAt: string;
  login: { linkedAt: string; email: string | null } | null;
  addresses: SavedAddress[];
  preferences: MarketingPreferences;
  hasPreferenceRecord: boolean;
  /** null when the viewer is not an admin: Tingkat orders stay admin-only (existing rule). */
  tingkatOrders: { orderNumber: string; status: string; pax: number; createdAt: string }[] | null;
};

export async function loadCustomerDetail(
  supabase: AppSupabaseClient,
  userId: string,
  customerId: string,
): Promise<Denied | { allowed: true; customer: CustomerDetail | null }> {
  if (!(await holdsPermission(supabase, userId, "customers.read"))) return DENIED;
  const ordersVisible = await isAdminRole(supabase, userId);

  const [customerRes, linkRes, addressesRes, prefsRes, ordersRes] = await Promise.all([
    supabase
      .from("customers")
      .select("id, full_name, email, phone, created_at")
      .eq("id", customerId)
      .maybeSingle(),
    supabase
      .from("customer_accounts")
      .select("user_id, created_at")
      .eq("customer_id", customerId)
      .maybeSingle(),
    supabase
      .from("customer_addresses")
      .select(
        "id, label, recipient_name, recipient_phone, address, postal_code, unit_number, delivery_instructions, is_default, created_at",
      )
      .eq("customer_id", customerId)
      .order("created_at", { ascending: true }),
    supabase
      .from("customer_preferences")
      .select("email_marketing_opt_in, whatsapp_marketing_opt_in, marketing_consent_updated_at")
      .eq("customer_id", customerId)
      .maybeSingle(),
    ordersVisible
      ? supabase
          .from("tingkat_orders")
          .select("order_number, status, pax, created_at")
          .eq("customer_id", customerId)
          .order("created_at", { ascending: false })
          .limit(20)
      : Promise.resolve({ data: null, error: null }),
  ]);
  const failed = [customerRes, linkRes, addressesRes, prefsRes, ordersRes].find((r) => r.error);
  if (failed) {
    console.error("customer detail failed", failed.error?.message);
    throw new Error("Couldn't load this customer.");
  }
  const c = customerRes.data;
  if (!c) return { allowed: true, customer: null };

  let loginEmail: string | null = null;
  if (linkRes.data) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("email")
      .eq("id", linkRes.data.user_id)
      .maybeSingle();
    loginEmail = profile?.email ?? null;
  }

  const p = prefsRes.data;
  return {
    allowed: true,
    customer: {
      id: c.id,
      fullName: c.full_name,
      email: c.email,
      phone: c.phone,
      createdAt: c.created_at,
      login: linkRes.data ? { linkedAt: linkRes.data.created_at, email: loginEmail } : null,
      addresses: (addressesRes.data ?? []).map(toSavedAddress),
      preferences: p
        ? {
            emailMarketing: p.email_marketing_opt_in,
            whatsappMarketing: p.whatsapp_marketing_opt_in,
            updatedAt: p.marketing_consent_updated_at,
          }
        : DEFAULT_PREFERENCES,
      hasPreferenceRecord: p != null,
      tingkatOrders: ordersVisible
        ? (ordersRes.data ?? []).map((o) => ({
            orderNumber: o.order_number,
            status: o.status,
            pax: o.pax,
            createdAt: o.created_at,
          }))
        : null,
    },
  };
}

// ===== Staff & permissions =====

export type StaffMember = {
  userId: string;
  name: string | null;
  email: string | null;
  isAdmin: boolean;
  isMe: boolean;
  permissions: { name: string; grantedAt: string }[];
};

export async function loadStaffList(
  supabase: AppSupabaseClient,
  userId: string,
): Promise<Denied | { allowed: true; canManage: boolean; members: StaffMember[] }> {
  if (!(await holdsPermission(supabase, userId, "users.manage"))) return DENIED;
  const canManage = await isAdminRole(supabase, userId);

  const permsRes = await supabase
    .from("staff_permissions")
    .select("user_id, permission, created_at")
    .order("created_at", { ascending: true });
  if (permsRes.error) {
    console.error("staff permissions load failed", permsRes.error.message);
    throw new Error("Couldn't load staff permissions.");
  }

  const ids = [...new Set([userId, ...permsRes.data.map((p) => p.user_id)])].slice(0, 200);
  const [profilesRes, adminFlags] = await Promise.all([
    supabase.from("profiles").select("id, full_name, email").in("id", ids),
    Promise.all(ids.map((id) => isAdminRole(supabase, id))),
  ]);
  const profiles = new Map((profilesRes.data ?? []).map((p) => [p.id, p]));

  const members = ids.map((id, i) => ({
    userId: id,
    name: profiles.get(id)?.full_name ?? null,
    email: profiles.get(id)?.email ?? null,
    isAdmin: adminFlags[i] === true,
    isMe: id === userId,
    permissions: permsRes.data
      .filter((p) => p.user_id === id)
      .map((p) => ({ name: p.permission, grantedAt: p.created_at })),
  }));
  members.sort((a, b) => {
    if (a.isAdmin !== b.isAdmin) return a.isAdmin ? -1 : 1;
    return (a.name ?? a.email ?? "").localeCompare(b.name ?? b.email ?? "");
  });
  return { allowed: true, canManage, members };
}

export type AccountMatch = {
  userId: string;
  name: string | null;
  email: string | null;
  isCustomerLogin: boolean;
};

/** Finding someone to grant a first permission to. Admin only: profiles are admin-readable. */
export async function findAccounts(
  supabase: AppSupabaseClient,
  userId: string,
  query: string,
): Promise<Denied | { allowed: true; accounts: AccountMatch[] }> {
  if (!(await isAdminRole(supabase, userId))) return DENIED;
  const filter = profileSearchFilter(query);
  if (!filter) return { allowed: true, accounts: [] };
  const profilesRes = await supabase
    .from("profiles")
    .select("id, full_name, email")
    .or(filter)
    .order("email", { ascending: true })
    .limit(10);
  if (profilesRes.error) {
    console.error("account search failed", profilesRes.error.message);
    throw new Error("Couldn't search accounts.");
  }
  const ids = profilesRes.data.map((p) => p.id);
  const linksRes = ids.length
    ? await supabase.from("customer_accounts").select("user_id").in("user_id", ids)
    : { data: [] as { user_id: string }[], error: null };
  const customerLogins = new Set((linksRes.data ?? []).map((l) => l.user_id));
  return {
    allowed: true,
    accounts: profilesRes.data.map((p) => ({
      userId: p.id,
      name: p.full_name,
      email: p.email,
      isCustomerLogin: customerLogins.has(p.id),
    })),
  };
}

export async function changeStaffPermission(
  supabase: AppSupabaseClient,
  userId: string,
  change: { userId: string; permission: PermissionName },
  mode: "grant" | "revoke",
): Promise<{ ok: true; changed: boolean } | { ok: false; message: string }> {
  // A friendly early answer; the database function refuses non-admins regardless.
  if (!(await isAdminRole(supabase, userId))) {
    return { ok: false, message: "Only admins can change staff permissions." };
  }
  const { data, error } = await supabase.rpc(
    mode === "grant" ? "grant_staff_permission" : "revoke_staff_permission",
    { _user_id: change.userId, _permission: change.permission },
  );
  if (error) {
    console.error(`${mode}_staff_permission failed`, error.code, error.message);
    return {
      ok: false,
      message:
        error.code === "42501"
          ? "Only admins can change staff permissions."
          : "Couldn't change this permission. Please try again.",
    };
  }
  return { ok: true, changed: data === true };
}

// ===== Audit log =====

export const AUDIT_PAGE_SIZE = 50;

export const auditCursorSchema = z.object({
  createdAt: z.string().regex(/^\d{4}-\d{2}-\d{2}[T ][\d:.]+(Z|[+-]\d{2}(:?\d{2})?)?$/),
  id: z.string().uuid(),
});
export type AuditCursor = z.infer<typeof auditCursorSchema>;

export async function loadAuditPage(
  supabase: AppSupabaseClient,
  userId: string,
  options: { cursor: AuditCursor | null; entityType: string | null },
): Promise<
  Denied | { allowed: true; rows: AuditRow[]; names: AuditNames; nextCursor: AuditCursor | null }
> {
  if (!(await holdsPermission(supabase, userId, "audit.read"))) return DENIED;

  let request = supabase
    .from("audit_log")
    .select(
      "id, created_at, actor_user_id, action, entity_type, entity_id, before_data, after_data",
    )
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(AUDIT_PAGE_SIZE + 1);
  if (options.entityType) request = request.eq("entity_type", options.entityType);
  if (options.cursor) {
    const { createdAt, id } = auditCursorSchema.parse(options.cursor);
    request = request.or(
      `created_at.lt."${createdAt}",and(created_at.eq."${createdAt}",id.lt.${id})`,
    );
  }
  const res = await request;
  if (res.error) {
    console.error("audit log load failed", res.error.message);
    throw new Error("Couldn't load the audit log.");
  }

  const page = res.data.slice(0, AUDIT_PAGE_SIZE);
  const rows: AuditRow[] = page.map((r) => ({
    id: r.id,
    createdAt: r.created_at,
    actorUserId: r.actor_user_id,
    action: r.action,
    entityType: r.entity_type,
    entityId: r.entity_id,
    before: asRecord(r.before_data),
    after: asRecord(r.after_data),
  }));

  // Names come back only where the viewer's own access allows (profiles and customers are
  // admin-readable); anyone else sees neutral wording instead.
  const ids = referencedIds(rows);
  const [peopleRes, customersRes] = await Promise.all([
    ids.people.length
      ? supabase.from("profiles").select("id, full_name, email").in("id", ids.people)
      : Promise.resolve({
          data: [] as { id: string; full_name: string | null; email: string | null }[],
        }),
    ids.customers.length
      ? supabase.from("customers").select("id, full_name").in("id", ids.customers)
      : Promise.resolve({ data: [] as { id: string; full_name: string }[] }),
  ]);
  const names: AuditNames = { people: {}, customers: {} };
  for (const p of peopleRes.data ?? []) {
    const label = p.full_name ?? p.email;
    if (label) names.people[p.id] = label;
  }
  for (const c of customersRes.data ?? []) names.customers[c.id] = c.full_name;

  const last = page.at(-1);
  const nextCursor =
    res.data.length > AUDIT_PAGE_SIZE && last ? { createdAt: last.created_at, id: last.id } : null;
  return { allowed: true, rows, names, nextCursor };
}
