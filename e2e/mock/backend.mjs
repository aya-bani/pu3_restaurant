// Local stand-in for Lovable Cloud (Supabase auth + PostgREST) used only to drive the real
// app end to end in this sandbox. Emulates the row rules and triggers from the migrations.
import http from "node:http";
import { randomUUID } from "node:crypto";
import { installFood } from "./food.mjs";
import { installCatering } from "./catering.mjs";
import { installMiniBuffet } from "./minibuffet.mjs";

const PORT = 54321;
const now = () => new Date().toISOString();
const later = (ms) => new Date(Date.now() + ms).toISOString();

// ---------- seed ----------
const U = {
  admin: { id: "aaaaaaaa-0000-4000-8000-000000000001", email: "pu3restaurant@gmail.com", name: "PU3 Owner" },
  aisha: { id: "aaaaaaaa-0000-4000-8000-000000000002", email: "aisha@example.com", name: "Aisha Rahman" },
  siti: { id: "aaaaaaaa-0000-4000-8000-000000000003", email: "siti@example.com", name: "Siti Staff" },
  newbie: { id: "aaaaaaaa-0000-4000-8000-000000000004", email: "newbie@example.com", name: "Nadia New" },
  rahim: { id: "aaaaaaaa-0000-4000-8000-000000000005", email: "rahim@example.com", name: "Rahim Reader" },
  maya: { id: "aaaaaaaa-0000-4000-8000-000000000006", email: "maya@example.com", name: "Maya Manager" },
  olive: { id: "aaaaaaaa-0000-4000-8000-000000000007", email: "olive@example.com", name: "Olive Orders-Reader" },
  omar: { id: "aaaaaaaa-0000-4000-8000-000000000008", email: "omar@example.com", name: "Omar Orders-Manager" },
  farah: { id: "aaaaaaaa-0000-4000-8000-000000000009", email: "farah@example.com", name: "Farah Customer" },
  sam: { id: "aaaaaaaa-0000-4000-8000-000000000010", email: "sam@example.com", name: "Sam Settings" },
  mia: { id: "aaaaaaaa-0000-4000-8000-000000000011", email: "mia@example.com", name: "Mia Menu-and-Orders" },
};
const users = Object.values(U);
const db = {
  profiles: users.map((u) => ({ id: u.id, full_name: u.name, email: u.email, avatar_url: null, created_at: now(), updated_at: now() })),
  user_roles: [{ id: randomUUID(), user_id: U.admin.id, role: "admin" }],
  customers: [
    { id: "cccccccc-0000-4000-8000-000000000001", full_name: "Aisha R (guest order)", email: "aisha@example.com", phone: "91234567", created_at: later(-86400e3 * 3) },
    { id: "cccccccc-0000-4000-8000-000000000002", full_name: "Ben Tan", email: "ben@example.com", phone: "82345678", created_at: later(-86400e3 * 2) },
  ],
  customer_accounts: [],
  customer_addresses: [],
  customer_preferences: [],
  staff_permissions: [],
  audit_log: [],
  tingkat_orders: [],
  payments: [],
  change_requests: [],
  reservations: [],
  reservation_date_overrides: [],
  storage_objects: [],
};
// Reservation staff for the reservation tests (granted the way grant_staff_permission would).
db.staff_permissions.push(
  { id: randomUUID(), user_id: U.rahim.id, permission: "reservations.read", created_at: now(), granted_by: U.admin.id },
  { id: randomUUID(), user_id: U.maya.id, permission: "reservations.manage", created_at: now(), granted_by: U.admin.id },
  { id: randomUUID(), user_id: U.olive.id, permission: "orders.read", created_at: now(), granted_by: U.admin.id },
  { id: randomUUID(), user_id: U.omar.id, permission: "orders.manage", created_at: now(), granted_by: U.admin.id },
  { id: randomUUID(), user_id: U.sam.id, permission: "settings.manage", created_at: now(), granted_by: U.admin.id },
  { id: randomUUID(), user_id: U.mia.id, permission: "settings.manage", created_at: now(), granted_by: U.admin.id },
  { id: randomUUID(), user_id: U.mia.id, permission: "orders.read", created_at: now(), granted_by: U.admin.id },
);
// Farah: a linked Stage 1 customer with two saved addresses (default home + office). Ben Tan
// (no login) has his own address, which nobody else may use.
db.customers.push({ id: "cccccccc-0000-4000-8000-000000000003", full_name: "Farah Customer", email: "farah@example.com", phone: "93334444", created_at: later(-86400e3) });
db.customer_accounts.push({ id: randomUUID(), user_id: U.farah.id, customer_id: "cccccccc-0000-4000-8000-000000000003", created_at: now(), updated_at: now() });
db.customer_addresses.push(
  { id: "dddddddd-0000-4000-8000-000000000001", customer_id: "cccccccc-0000-4000-8000-000000000003", label: "Home", recipient_name: null, recipient_phone: null, address: "Blk 456 Bedok North Ave 3", postal_code: "460456", unit_number: "#10-22", delivery_instructions: "Call on arrival", is_default: true, created_at: later(-86400e3), updated_at: now() },
  { id: "dddddddd-0000-4000-8000-000000000002", customer_id: "cccccccc-0000-4000-8000-000000000003", label: "Office", recipient_name: null, recipient_phone: null, address: "10 Bayfront Avenue, Marina Bay Sands Tower 2", postal_code: "018956", unit_number: "#20-01", delivery_instructions: null, is_default: false, created_at: now(), updated_at: now() },
  { id: "dddddddd-0000-4000-8000-000000000003", customer_id: "cccccccc-0000-4000-8000-000000000002", label: "Home", recipient_name: null, recipient_phone: null, address: "8 Ben Tan Road", postal_code: "123456", unit_number: null, delivery_instructions: null, is_default: true, created_at: now(), updated_at: now() },
);
const SERVICE_KEY = "mock-service-role";
let orderSeq = 0;
function addOrder(customerId, pax, price) {
  orderSeq += 1;
  const o = { id: randomUUID(), order_number: `RT27-${String(orderSeq).padStart(4, "0")}`, customer_id: customerId, pax, price_cents: price, delivery_address: "Blk 123 Tampines St 11", postal_code: "521123", unit_number: "#08-45", delivery_instructions: null, status: "ORDER SUBMITTED", confirmation_token: randomUUID(), created_at: now(), updated_at: now() };
  db.tingkat_orders.push(o);
  db.payments.push({ id: randomUUID(), order_id: o.id, amount_cents: price, status: "UNPAID", method: null, reference: null, paid_at: null, created_at: now() });
  return o;
}
addOrder(db.customers[0].id, 4, 111800);
addOrder(db.customers[1].id, 2, 67800);
db.change_requests.push({ id: randomUUID(), order_id: db.tingkat_orders[0].id, message: "Please deliver to my office on Fridays.", status: "OPEN", created_at: now(), resolved_at: null });

// ---------- helpers ----------
const isAdmin = (uid) => db.user_roles.some((r) => r.user_id === uid && r.role === "admin");
const hasPerm = (uid, p) => isAdmin(uid) || db.staff_permissions.some((s) => s.user_id === uid && s.permission === p);
const myCustomerIds = (uid) => db.customer_accounts.filter((a) => a.user_id === uid).map((a) => a.customer_id);
const normPhone = (s) => { const d = String(s ?? "").replace(/[\s\-()+]/g, ""); return /^65\d{8}$/.test(d) ? d.slice(2) : d; };
function audit(uid, table, op, before, after) {
  if (op === "updated") {
    const strip = (r) => JSON.stringify({ ...r, updated_at: undefined });
    if (strip(before) === strip(after)) return;
  }
  const row = after ?? before;
  db.audit_log.push({ id: randomUUID(), actor_user_id: uid ?? null, action: `${table}.${op}`, entity_type: table, entity_id: row.id ?? row.customer_id ?? null, before_data: before ?? null, after_data: after ?? null, created_at: now() });
}
const MENU = ["menu_categories", "menu_items", "menu_modifier_groups", "menu_modifier_options"];
const AUDITED = new Set(["customer_accounts", "customer_addresses", "customer_preferences", "staff_permissions", ...MENU]);
const MENU_DEFAULTS = {
  menu_categories: { description: null, display_order: 0, is_active: true },
  menu_items: { description: null, gst_applicable: true, is_active: true, is_available: true, minimum_quantity: 1, display_order: 0 },
  menu_modifier_groups: { min_select: 0, max_select: 1, display_order: 0, is_active: true },
  menu_modifier_options: { price_delta_cents: 0, display_order: 0, is_active: true },
};
const NAME_MAX = { menu_categories: 120, menu_items: 160, menu_modifier_groups: 120, menu_modifier_options: 120 };
function menuCheck(table, r) { // 0008 check constraints and foreign keys
  const bad = (m) => { throw pgErr(`new row for relation "${table}" violates check constraint (${m})`, "23514"); };
  const n = String(r.name ?? "").trim().length; if (n < 1 || n > NAME_MAX[table]) bad("name");
  if (table === "menu_categories" && r.description != null && r.description.length > 1000) bad("description");
  if (table === "menu_items") {
    if (r.description != null && r.description.length > 2000) bad("description");
    if (!Number.isInteger(r.base_price_cents) || r.base_price_cents < 0) bad("base_price_cents");
    if (!Number.isInteger(r.minimum_quantity) || r.minimum_quantity < 1) bad("menu_items_minimum_quantity_check");
    if (!db.menu_categories.some((c) => c.id === r.category_id)) throw pgErr("insert or update violates foreign key constraint menu_items_category_id_fkey", "23503");
  }
  if (table === "menu_modifier_groups") {
    if (r.min_select < 0 || r.max_select < 1 || r.max_select < r.min_select) bad("select range");
    if (!db.menu_items.some((i) => i.id === r.menu_item_id)) throw pgErr("violates foreign key constraint", "23503");
  }
  if (table === "menu_modifier_options") {
    if (!Number.isInteger(r.price_delta_cents)) bad("price_delta_cents");
    if (!db.menu_modifier_groups.some((g) => g.id === r.group_id)) throw pgErr("violates foreign key constraint", "23503");
  }
}
function menuBeforeDelete(table, r) { // FK behaviour: restrict, cascade, set null
  if (table === "menu_categories" && db.menu_items.some((i) => i.category_id === r.id)) {
    throw pgErr('update or delete on table "menu_categories" violates foreign key constraint "menu_items_category_id_fkey"', "23503");
  }
  if (table === "menu_items") {
    for (const l of db.food_order_items.filter((x) => x.menu_item_id === r.id)) l.menu_item_id = null;
    for (const g of db.menu_modifier_groups.filter((x) => x.menu_item_id === r.id)) menuBeforeDelete("menu_modifier_groups", g);
    db.menu_modifier_groups = db.menu_modifier_groups.filter((x) => x.menu_item_id !== r.id);
  }
  if (table === "menu_modifier_groups") db.menu_modifier_options = db.menu_modifier_options.filter((x) => x.group_id !== r.id);
}

// Row rules (USING for read; write checks for customers' own rows).
const canRead = {
  profiles: (uid, r) => r.id === uid || isAdmin(uid),
  user_roles: (uid, r) => r.user_id === uid,
  customers: (uid) => isAdmin(uid) || hasPerm(uid, "customers.read"), // 0005: additive customers.read policy
  customer_accounts: (uid, r) => r.user_id === uid || hasPerm(uid, "customers.read"),
  customer_addresses: (uid, r) => myCustomerIds(uid).includes(r.customer_id) || hasPerm(uid, "customers.read"),
  customer_preferences: (uid, r) => myCustomerIds(uid).includes(r.customer_id) || hasPerm(uid, "customers.read"),
  staff_permissions: (uid, r) => r.user_id === uid || hasPerm(uid, "users.manage"),
  audit_log: (uid) => hasPerm(uid, "audit.read"),
  tingkat_orders: (uid) => isAdmin(uid),
  payments: (uid) => isAdmin(uid),
  change_requests: (uid) => isAdmin(uid),
  reservations: (uid) => hasPerm(uid, "reservations.read") || hasPerm(uid, "reservations.manage"),
  reservation_date_overrides: (uid) => hasPerm(uid, "reservations.read") || hasPerm(uid, "reservations.manage"),
};
const canWrite = {
  customer_addresses: (uid, r) => myCustomerIds(uid).includes(r.customer_id),
  customer_preferences: (uid, r) => myCustomerIds(uid).includes(r.customer_id),
  tingkat_orders: (uid) => isAdmin(uid),
  payments: (uid) => isAdmin(uid),
  change_requests: (uid) => isAdmin(uid),
};
for (const t of MENU) canWrite[t] = (uid) => hasPerm(uid, "settings.manage");
const grants = { // what `authenticated` may do per table (from migration 0003)
  ...Object.fromEntries(MENU.map((t) => [t, ["insert", "update", "delete"]])),
  customer_addresses: ["insert", "update", "delete"],
  customer_preferences: ["insert", "update"],
  tingkat_orders: ["update"], payments: ["update"], change_requests: ["update"],
};

// ---------- filters ----------
function splitTop(s) {
  const out = []; let depth = 0, q = false, cur = "";
  for (const ch of s) {
    if (ch === '"') q = !q;
    if (!q && ch === "(") depth++;
    if (!q && ch === ")") depth--;
    if (!q && depth === 0 && ch === ",") { out.push(cur); cur = ""; continue; }
    cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}
const unq = (v) => (v.startsWith('"') && v.endsWith('"') ? v.slice(1, -1) : v);
function cond(col, op, val) {
  if (op === "not") { const i = val.indexOf("."); const inner = cond(col, val.slice(0, i), val.slice(i + 1)); return (r) => !inner(r); }
  return (r) => {
    const x = r[col];
    switch (op) {
      case "eq": return String(x) === unq(val);
      case "neq": return String(x) !== unq(val);
      case "lt": return String(x) < unq(val);
      case "gt": return String(x) > unq(val);
      case "gte": return String(x) >= unq(val);
      case "lte": return String(x) <= unq(val);
      case "in": return unq(val).replace(/^\(|\)$/g, "").split(",").map(unq).includes(String(x));
      case "ilike": { const p = unq(val).replace(/%/g, "").toLowerCase(); return String(x ?? "").toLowerCase().includes(p); }
      case "is": return val === "null" ? x == null : String(x) === val;
      default: throw new Error(`op ${op}`);
    }
  };
}
function parseLogic(expr) { // "a.op.v,and(b.op.v,c.op.v)" -> predicate OR
  return (r) => splitTop(expr).some((term) => parseTerm(term)(r));
}
function parseTerm(term) {
  if (term.startsWith("and(")) { const inner = splitTop(term.slice(4, -1)); return (r) => inner.every((t) => parseTerm(t)(r)); }
  if (term.startsWith("or(")) return parseLogic(term.slice(3, -1));
  const i = term.indexOf("."), j = term.indexOf(".", i + 1);
  return cond(term.slice(0, i), term.slice(i + 1, j), term.slice(j + 1));
}
function filtersFrom(params) {
  const preds = [];
  for (const [k, v] of params) {
    if (["select", "order", "limit", "offset", "on_conflict", "columns"].includes(k)) continue;
    if (k === "or") { preds.push(parseLogic(v.slice(1, -1))); continue; }
    const i = v.indexOf("."); preds.push(cond(k, v.slice(0, i), v.slice(i + 1)));
  }
  return (r) => preds.every((p) => p(r));
}
function embed(table, row, select) {
  if (table === "tingkat_orders" && select.includes("customers(")) {
    return { ...row, customers: db.customers.find((c) => c.id === row.customer_id) ?? null, payments: db.payments.filter((p) => p.order_id === row.id) };
  }
  if (table === "change_requests" && select.includes("tingkat_orders(")) {
    const o = db.tingkat_orders.find((x) => x.id === row.order_id);
    return { ...row, tingkat_orders: o ? { order_number: o.order_number, customers: db.customers.find((c) => c.id === o.customer_id) ?? null } : null };
  }
  return row;
}

// ---------- triggers ----------
function addressBeforeWrite(op, row, old) {
  if (row.recipient_phone != null) row.recipient_phone = normPhone(row.recipient_phone) || null;
  if (op === "update") {
    if (row.customer_id !== old.customer_id) throw pgErr("An address cannot be moved to another customer");
    if (old.is_default && !row.is_default) row.is_default = true;
    row.updated_at = now();
  }
  if (op === "insert" && !db.customer_addresses.some((a) => a.customer_id === row.customer_id)) row.is_default = true;
  if (!/^[0-9]{6}$/.test(row.postal_code)) throw pgErr('new row violates check constraint "customer_addresses_postal_code_check"', "23514");
}
function addressAfterWrite(uid, row) {
  if (!row.is_default) return;
  for (const a of db.customer_addresses) {
    if (a.customer_id === row.customer_id && a.id !== row.id && a.is_default) {
      const before = { ...a }; a.is_default = false; a.updated_at = now(); audit(uid, "customer_addresses", "updated", before, { ...a });
    }
  }
}
function pgErr(message, code = "P0001") { const e = new Error(message); e.pg = { code, message, details: null, hint: null }; return e; }

// ---------- rpc ----------
function rpc(name, args, uid, claims) {
  switch (name) {
    case "has_role": return isAdmin(args._user_id) && args._role === "admin";
    case "has_permission": if (!uid) throw pgErr("permission denied", "42501"); return hasPerm(args._user_id, args._permission);
    case "get_my_customer": {
      const a = db.customer_accounts.find((x) => x.user_id === uid); if (!a) return null;
      const c = db.customers.find((x) => x.id === a.customer_id);
      return { customer_id: c.id, full_name: c.full_name, email: c.email, phone: c.phone };
    }
    case "ensure_my_customer": {
      if (!uid) throw pgErr("Not signed in", "42501");
      const amr = Array.isArray(claims.amr) ? claims.amr : [];
      if (!amr.some((e) => (e.method ?? e) === "oauth")) throw pgErr("Google sign-in is required", "42501");
      const u = users.find((x) => x.id === uid);
      let link = db.customer_accounts.find((x) => x.user_id === uid);
      let result = "already_linked";
      if (!link) {
        const phone = normPhone(args._mobile_number);
        if (!/^[3689][0-9]{7}$/.test(phone)) throw pgErr("Invalid phone");
        const matches = db.customers.filter((c) => c.email.toLowerCase() === u.email && c.phone === phone && !db.customer_accounts.some((a) => a.customer_id === c.id));
        let customerId;
        if (matches.length === 1) { customerId = matches[0].id; result = "linked_existing"; }
        else { const c = { id: randomUUID(), full_name: u.name, email: u.email, phone, created_at: now() }; db.customers.push(c); customerId = c.id; result = "created"; }
        link = { id: randomUUID(), user_id: uid, customer_id: customerId, created_at: now(), updated_at: now() };
        db.customer_accounts.push(link); audit(uid, "customer_accounts", "created", null, { ...link });
      }
      const c = db.customers.find((x) => x.id === link.customer_id);
      return { customer_id: c.id, full_name: c.full_name, email: c.email, phone: c.phone, result };
    }
    case "grant_staff_permission":
    case "revoke_staff_permission": {
      if (!uid || !isAdmin(uid)) throw pgErr("Only admins can change staff permissions", "42501");
      if (name === "grant_staff_permission") {
        if (db.staff_permissions.some((s) => s.user_id === args._user_id && s.permission === args._permission)) return false;
        const row = { id: randomUUID(), user_id: args._user_id, permission: args._permission, created_at: now(), granted_by: uid };
        db.staff_permissions.push(row); audit(uid, "staff_permissions", "created", null, { ...row }); return true;
      }
      const i = db.staff_permissions.findIndex((s) => s.user_id === args._user_id && s.permission === args._permission);
      if (i < 0) return false;
      const [row] = db.staff_permissions.splice(i, 1); audit(uid, "staff_permissions", "deleted", { ...row }, null); return true;
    }
    case "place_tingkat_order": {
      const prices = { 2: 67800, 3: 89800, 4: 111800, 5: 133800, 6: 155800 };
      let c = db.customers.find((x) => x.email === args._email.toLowerCase() && x.phone === args._phone);
      if (!c) { c = { id: randomUUID(), full_name: args._full_name, email: args._email.toLowerCase(), phone: args._phone, created_at: now() }; db.customers.push(c); }
      const o = addOrder(c.id, args._pax, prices[args._pax]);
      Object.assign(o, { delivery_address: args._delivery_address, postal_code: args._postal_code, unit_number: args._unit_number || null, delivery_instructions: args._delivery_instructions || null });
      return { order_number: o.order_number, confirmation_token: o.confirmation_token };
    }
    case "get_order_confirmation": {
      const o = db.tingkat_orders.find((x) => x.confirmation_token === args._token); if (!o) return null;
      const c = db.customers.find((x) => x.id === o.customer_id);
      return { order_number: o.order_number, pax: o.pax, price_cents: o.price_cents, status: o.status, full_name: c.full_name, email: c.email, phone: c.phone, delivery_address: o.delivery_address, postal_code: o.postal_code, unit_number: o.unit_number, delivery_instructions: o.delivery_instructions, created_at: o.created_at };
    }
    case "submit_change_request": {
      const o = db.tingkat_orders.find((x) => x.order_number === String(args._order_number).trim().toUpperCase() && db.customers.find((c) => c.id === x.customer_id)?.phone === args._phone);
      if (!o) return false;
      db.change_requests.push({ id: randomUUID(), order_id: o.id, message: args._message.trim(), status: "OPEN", created_at: now(), resolved_at: null }); return true;
    }
    default: {
      let out = reservationRpc(name, args, uid);
      if (out === undefined) out = food.foodRpc(name, args, uid);
      if (out === undefined) out = catering.rpc(name, args, uid);
      if (out === undefined) out = mini.rpc(name, args, uid);
      if (out !== undefined) return out;
      throw pgErr(`unknown function ${name}`, "PGRST202");
    }
  }
}

// ---------- reservations (mirrors migrations 0006 + 0007) ----------
const sgToday = (ms = Date.now()) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Singapore", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
const at = (date, time) => Date.parse(`${date}T${time.slice(0, 5)}:00+08:00`);
const hm = (t) => t.slice(0, 5);
const addMin = (t, m) => { const [h, mm] = t.split(":").map(Number); const x = h * 60 + mm + m; return `${String(Math.floor(x / 60)).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}:00`; };
function addMonths(date, months) { const [y, m, d] = date.split("-").map(Number); const t = m - 1 + months; const ny = y + Math.floor(t / 12); const nm = t % 12; const last = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate(); return `${ny}-${String(nm + 1).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`; }
const addDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
let resAction = null, resSystem = false;
function resAudit(uid, op, before, after) {
  const strip = (r) => JSON.stringify({ ...r, updated_at: undefined });
  if (before && after && strip(before) === strip(after)) return;
  db.audit_log.push({ id: randomUUID(), actor_user_id: resSystem ? null : uid ?? null, action: `reservations.${resAction ?? op}`, entity_type: "reservations", entity_id: (after ?? before).id, before_data: before, after_data: after, created_at: now() });
}
function resUpdate(uid, row, set) { const before = { ...row }; Object.assign(row, set, { updated_at: now() }); resAudit(uid, "updated", before, { ...row }); return row; }

let clockOffset = 0; // test helper: shifts "now" for the public booking rules only
function rules(date, start, pax, exclude, pub, nowMs = Date.now() + clockOffset) {
  if (!date || !start || !pax || pax < 1 || pax > 500 || hm(start) > "22:29") return { ok: false, reason: "invalid_request" };
  const s = `${hm(start)}:00`, end = addMin(s, 90);
  const tier = pax <= 9 ? "SMALL" : pax <= 25 ? "DEPOSIT" : pax <= 50 ? "REVIEW" : "LARGE_PARTY";
  const ovr = db.reservation_date_overrides.find((o) => o.reservation_date === date);
  const cap = ovr?.capacity_override ?? 50;
  const today = sgToday(nowMs);
  let reason = null;
  if (pub) {
    const mins = Number(s.slice(3, 5));
    if (mins % 15 !== 0) reason = "invalid_time_increment";
    else if (hm(s) < "10:30" || hm(s) > "19:30") reason = "outside_booking_hours";
    else if (date < today) reason = "date_in_past";
    else if (date > addMonths(today, 3)) reason = "too_far_ahead";
    else if (ovr?.online_booking_disabled) reason = "online_booking_closed";
    else if (pax >= 10 && date < addDays(today, 1)) reason = "needs_one_day_notice";
    else if (pax < 10 && at(date, s) < nowMs + 2 * 36e5) reason = "needs_two_hours_notice";
  }
  const active = db.reservations.filter((r) => r.reservation_date === date && r.id !== exclude && r.start_time < end && r.end_time > s &&
    (["CONFIRMED", "DEPOSIT_SUBMITTED"].includes(r.status) ||
     (r.status === "PENDING_REVIEW" && (!r.hold_expires_at || Date.parse(r.hold_expires_at) > nowMs)) ||
     (r.status === "AWAITING_DEPOSIT" && Date.parse(r.hold_expires_at) > nowMs)));
  const points = [s, ...active.map((a) => a.start_time).filter((t) => t > s)];
  const peak = Math.max(0, ...points.map((t) => active.filter((a) => a.start_time <= t && a.end_time > t).reduce((n, a) => n + a.pax, 0)));
  const remaining = Math.max(cap - peak, 0);
  if (!reason && pax > remaining && !(pub && tier === "LARGE_PARTY")) reason = "no_capacity";
  return { ok: reason === null, reason, tier, remaining_capacity: remaining, requires_review: ["REVIEW", "LARGE_PARTY"].includes(tier), requires_deposit: ["DEPOSIT", "REVIEW"].includes(tier), deposit_amount_cents: ["DEPOSIT", "REVIEW"].includes(tier) ? 5000 : 0, requires_preorder: hm(s) >= "18:15", large_party: tier === "LARGE_PARTY", public_note: reason === "online_booking_closed" ? ovr.public_note : null };
}
function customerView(r) {
  return { reservation_reference: r.reservation_reference, guest_name: r.guest_name, reservation_date: r.reservation_date, start_time: hm(r.start_time), end_time: hm(r.end_time), pax: r.pax,
    status: r.status === "AWAITING_DEPOSIT" && Date.parse(r.hold_expires_at) <= Date.now() ? "EXPIRED" : r.status,
    requires_deposit: r.requires_deposit, deposit_amount_cents: r.deposit_amount_cents, deposit_status: r.deposit_status, hold_expires_at: r.hold_expires_at, requires_preorder: r.requires_preorder, preorder_status: r.preorder_status, customer_notes: r.customer_notes, created_at: r.created_at,
    has_deposit_proof: r.deposit_proof_path != null, cancelled_at: r.cancelled_at, cancellation_financial_outcome: r.cancellation_financial_outcome };
}
function expireHolds() {
  resSystem = true;
  for (const r of db.reservations) {
    if (r.status === "AWAITING_DEPOSIT" && Date.parse(r.hold_expires_at) <= Date.now()) { resAction = "expired"; resUpdate(null, r, { status: "EXPIRED" }); }
    if (r.status === "PENDING_REVIEW" && r.hold_expires_at && Date.parse(r.hold_expires_at) <= Date.now() && !r.review_hold_released_at) { resAction = "review_hold_expired"; resUpdate(null, r, { review_hold_released_at: now() }); }
  }
  resSystem = false; resAction = null;
}
const ALPHA = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const newRef = () => { let r; do { r = "PU3R-" + Array.from({ length: 8 }, () => ALPHA[Math.floor(Math.random() * 32)]).join(""); } while (db.reservations.some((x) => x.reservation_reference === r)); return r; };
const contactMatch = (r, c) => c && String(c).trim() && (r.guest_mobile === normPhone(c) || (r.guest_email ?? "").toLowerCase() === String(c).trim().toLowerCase());
const ownsByAccount = (uid, r) => uid && r.customer_id && myCustomerIds(uid).includes(r.customer_id);
const refEq = (r, ref) => r.reservation_reference === String(ref ?? "").trim().toUpperCase();
const requireManage = (uid) => { if (!uid || !hasPerm(uid, "reservations.manage")) throw pgErr("Not allowed to manage reservations", "42501"); return uid; };
const findById = (id) => { const r = db.reservations.find((x) => x.id === id); if (!r) throw pgErr("Reservation not found"); return r; };
const reasonOk = (s) => { if (!s || String(s).trim().length < 1 || String(s).trim().length > 500) throw pgErr("A reason is required"); return String(s).trim(); };
const fullRow = (r) => ({ ...r });

function addReservation(fields) {
  const row = { id: randomUUID(), reservation_reference: newRef(), customer_id: null, guest_name: "", guest_email: null, guest_mobile: null, reservation_date: null, start_time: null, end_time: null, pax: 1, status: "CONFIRMED", requires_deposit: false, deposit_amount_cents: 0, deposit_status: "NOT_REQUIRED", hold_expires_at: null, deposit_submitted_at: null, deposit_proof_reference: null, deposit_verified_at: null, deposit_verified_by: null, requires_preorder: false, preorder_status: "NOT_SUBMITTED", review_reason: null, reviewed_at: null, reviewed_by: null, cancelled_at: null, cancelled_by: null, cancellation_reason: null, customer_notes: null, internal_notes: null, created_by: null, client_request_id: null, created_at: now(), updated_at: now(), review_hold_released_at: null, deposit_proof_path: null, deposit_proof_content_type: null, cancelled_by_customer: false, cancellation_financial_outcome: null, ...fields };
  row.end_time = addMin(row.start_time, 90); row.requires_preorder = hm(row.start_time) >= "18:15";
  db.reservations.push(row); return row;
}

function reservationRpc(name, args, uid) {
  switch (name) {
    case "check_reservation_availability": {
      const r = rules(args._reservation_date, args._start_time, args._pax, null, true);
      return { available: r.ok, reason: r.reason, remaining_capacity: r.remaining_capacity, requires_manual_review: r.requires_review, requires_deposit: r.requires_deposit, deposit_amount_cents: r.deposit_amount_cents, requires_preorder: r.requires_preorder, large_party_inquiry: r.large_party, note: r.public_note };
    }
    case "create_reservation": {
      const cid = uid ? myCustomerIds(uid)[0] : undefined; const c = cid ? db.customers.find((x) => x.id === cid) : null;
      const name = String((args._guest_name ?? "").trim() || c?.full_name || "").trim();
      const email = String((args._guest_email ?? "").trim() || c?.email || "").trim().toLowerCase();
      const mobile = normPhone((args._guest_mobile ?? "").trim() || c?.phone || "");
      const notes = String(args._customer_notes ?? "").trim() || null;
      if (!args._reservation_date || !args._start_time || !args._pax || args._pax < 1 || args._pax > 500) throw pgErr("Invalid reservation request");
      if (name.length < 1 || name.length > 100) throw pgErr("Invalid name");
      if (email.length > 255 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw pgErr("Invalid email");
      if (!/^[3689][0-9]{7}$/.test(mobile)) throw pgErr("Invalid phone");
      expireHolds();
      if (args._request_id) { const dup = db.reservations.find((x) => x.client_request_id === args._request_id); if (dup) { if (dup.guest_mobile !== mobile) throw pgErr("Invalid reservation request"); return { created: true, duplicate: true, ...customerView(dup) }; } }
      const r = rules(args._reservation_date, args._start_time, args._pax, null, true);
      if (["DEPOSIT", "REVIEW"].includes(r.tier) && (r.reason ?? "no_capacity") === "no_capacity" && db.reservations.some((x) => x.reservation_date === args._reservation_date && x.guest_mobile === mobile && (x.guest_email ?? "").toLowerCase() === email &&
        (x.status === "DEPOSIT_SUBMITTED" || (x.status === "AWAITING_DEPOSIT" && Date.parse(x.hold_expires_at) > Date.now()) || (x.status === "PENDING_REVIEW" && (!x.hold_expires_at || Date.parse(x.hold_expires_at) > Date.now())))))
        return { created: false, reason: "duplicate_request" };
      if (!r.ok) return { created: false, reason: r.reason, remaining_capacity: r.remaining_capacity, note: r.public_note };
      const row = addReservation({ customer_id: c?.id ?? null, guest_name: name, guest_email: email, guest_mobile: mobile, reservation_date: args._reservation_date, start_time: `${hm(args._start_time)}:00`, pax: args._pax,
        status: { SMALL: "CONFIRMED", DEPOSIT: "AWAITING_DEPOSIT", REVIEW: "PENDING_REVIEW", LARGE_PARTY: "LARGE_PARTY_INQUIRY" }[r.tier],
        requires_deposit: r.requires_deposit, deposit_amount_cents: r.deposit_amount_cents, deposit_status: r.requires_deposit ? "PENDING" : "NOT_REQUIRED",
        hold_expires_at: r.tier === "DEPOSIT" ? later(15 * 6e4) : r.tier === "REVIEW" ? later(60 * 6e4) : null, customer_notes: notes, created_by: uid, client_request_id: args._request_id ?? null });
      resAction = "created"; resAudit(uid, "created", null, { ...row }); resAction = null;
      return { created: true, duplicate: false, ...customerView(row) };
    }
    case "lookup_reservation": {
      const r = db.reservations.find((x) => refEq(x, args._reference) && contactMatch(x, args._contact));
      return r ? customerView(r) : null;
    }
    case "get_my_reservations": {
      if (!uid) throw pgErr("Not signed in", "42501");
      const mine = myCustomerIds(uid);
      // 0012: also unlinked guest bookings whose email matches the confirmed account email AND
      // whose mobile matches the linked customer's phone (read-only).
      const me = users.find((x) => x.id === uid);
      const phones = db.customers.filter((c) => mine.includes(c.id)).map((c) => normPhone(c.phone));
      const recovered = (r) => !r.customer_id && me && (r.guest_email ?? "").toLowerCase() === me.email.toLowerCase() && phones.includes(normPhone(r.guest_mobile));
      return db.reservations.filter((r) => (r.customer_id && mine.includes(r.customer_id)) || recovered(r)).sort((a, b) => (a.reservation_date + a.start_time < b.reservation_date + b.start_time ? 1 : -1)).map(customerView);
    }
    case "my_reservation_proof_paths": return db.reservations.filter((r) => ownsByAccount(uid, r) && r.deposit_proof_path).map((r) => r.deposit_proof_path);
    case "request_reservation_deposit_upload": {
      const ext = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "image/heif": "heif", "application/pdf": "pdf" }[String(args._content_type ?? "").trim().toLowerCase()];
      if (!ext) return { allowed: false, reason: "unsupported_file_type" };
      const r = db.reservations.find((x) => refEq(x, args._reference) && x.status === "AWAITING_DEPOSIT" && Date.parse(x.hold_expires_at) > Date.now() && (contactMatch(x, args._contact) || ownsByAccount(uid, x)));
      if (!r) return { allowed: false, reason: "not_available" };
      const count = db.storage_objects.filter((o) => o.bucket === "reservation-deposit-proofs" && o.name.startsWith(`${r.id}/`)).length;
      if (count >= 5) return { allowed: false, reason: "too_many_files" };
      return { allowed: true, path: `${r.id}/proof-${count + 1}.${ext}` };
    }
    case "submit_reservation_deposit_proof": {
      if (String(args._proof_reference ?? "").trim().length > 200) throw pgErr("Invalid payment reference");
      expireHolds();
      const r = db.reservations.find((x) => refEq(x, args._reference) && x.status === "AWAITING_DEPOSIT" && (contactMatch(x, args._contact) || ownsByAccount(uid, x)));
      if (!r) return { submitted: false };
      const o = db.storage_objects.find((x) => x.bucket === "reservation-deposit-proofs" && x.name === args._proof_path && x.name.split("/")[0] === r.id);
      if (!o) return { submitted: false };
      resAction = "deposit_proof_submitted";
      resUpdate(uid, r, { status: "DEPOSIT_SUBMITTED", deposit_status: "SUBMITTED", deposit_submitted_at: now(), deposit_proof_path: args._proof_path, deposit_proof_content_type: o.mimetype, deposit_proof_reference: String(args._proof_reference ?? "").trim() || null, hold_expires_at: null });
      resAction = null;
      return { submitted: true, ...customerView(r) };
    }
    case "submit_reservation_deposit": throw pgErr("permission denied for function submit_reservation_deposit", "42501");
    case "customer_cancel_reservation": {
      const mobile = normPhone(args._guest_mobile ?? "") || null; const email = String(args._guest_email ?? "").trim().toLowerCase() || null;
      expireHolds();
      const r = db.reservations.find((x) => refEq(x, args._reference) && ["PENDING_REVIEW", "AWAITING_DEPOSIT", "DEPOSIT_SUBMITTED", "CONFIRMED", "LARGE_PARTY_INQUIRY"].includes(x.status) && at(x.reservation_date, x.start_time) > Date.now() &&
        (ownsByAccount(uid, x) || (!x.customer_id && mobile && email && x.guest_mobile === mobile && (x.guest_email ?? "").toLowerCase() === email)));
      if (!r) return { cancelled: false };
      const outcome = r.status === "DEPOSIT_SUBMITTED" ? "STAFF_REVIEW_REQUIRED" : r.status === "CONFIRMED" && r.deposit_status === "VERIFIED" ? (at(r.reservation_date, r.start_time) - Date.now() >= 24 * 36e5 ? "CREDIT_NOTE_ELIGIBLE" : "DEPOSIT_FORFEITED") : "NOT_APPLICABLE";
      resAction = "customer_cancelled";
      resUpdate(uid, r, { status: "CANCELLED", hold_expires_at: null, cancelled_at: now(), cancelled_by: uid, cancelled_by_customer: true, cancellation_reason: String(args._reason ?? "").trim() || null, cancellation_financial_outcome: outcome });
      resAction = null;
      return { cancelled: true, ...customerView(r) };
    }
    case "staff_approve_reservation_review": {
      const actor = requireManage(uid); expireHolds(); const r = findById(args._reservation_id);
      if (r.status !== "PENDING_REVIEW") throw pgErr("Reservation is not waiting for review");
      if (r.hold_expires_at && Date.parse(r.hold_expires_at) <= Date.now() && rules(r.reservation_date, r.start_time, r.pax, r.id, false).reason)
        throw pgErr("Not enough capacity to approve this request: its 60-minute hold has lapsed and the seats were taken");
      resAction = "review_approved";
      resUpdate(actor, r, { status: "AWAITING_DEPOSIT", requires_deposit: true, deposit_amount_cents: r.deposit_amount_cents || 5000, deposit_status: "PENDING", hold_expires_at: later(15 * 6e4), reviewed_at: now(), reviewed_by: actor, review_reason: String(args._note ?? "").trim() || r.review_reason });
      resAction = null; return fullRow(r);
    }
    case "staff_reject_reservation_review": {
      const actor = requireManage(uid); const reason = reasonOk(args._reason); expireHolds(); const r = findById(args._reservation_id);
      if (!["PENDING_REVIEW", "LARGE_PARTY_INQUIRY"].includes(r.status)) throw pgErr("Reservation is not waiting for review");
      resAction = "review_rejected"; resUpdate(actor, r, { status: "REJECTED", hold_expires_at: null, reviewed_at: now(), reviewed_by: actor, review_reason: reason }); resAction = null; return fullRow(r);
    }
    case "staff_verify_reservation_deposit": {
      const actor = requireManage(uid); expireHolds(); const r = findById(args._reservation_id);
      if (!["DEPOSIT_SUBMITTED", "AWAITING_DEPOSIT"].includes(r.status)) throw pgErr("Reservation has no deposit to verify");
      resAction = "deposit_verified"; resUpdate(actor, r, { status: "CONFIRMED", deposit_status: "VERIFIED", hold_expires_at: null, deposit_verified_at: now(), deposit_verified_by: actor }); resAction = null; return fullRow(r);
    }
    case "staff_reject_reservation_deposit": {
      const actor = requireManage(uid); const reason = reasonOk(args._reason); expireHolds(); const r = findById(args._reservation_id);
      if (r.status !== "DEPOSIT_SUBMITTED") throw pgErr("Reservation has no submitted deposit");
      resAction = "deposit_rejected";
      if (args._allow_resubmission !== false) resUpdate(actor, r, { status: "AWAITING_DEPOSIT", deposit_status: "PENDING", deposit_submitted_at: null, hold_expires_at: later(15 * 6e4), reviewed_at: now(), reviewed_by: actor, review_reason: reason });
      else resUpdate(actor, r, { status: "REJECTED", deposit_status: "REJECTED", hold_expires_at: null, reviewed_at: now(), reviewed_by: actor, review_reason: reason });
      resAction = null; return fullRow(r);
    }
    default: return undefined;
  }
}

// Seed: a closed date and another customer's booking (Ben Tan) that Aisha must never see.
{
  const today = sgToday();
  db.reservation_date_overrides.push({ id: randomUUID(), reservation_date: addDays(today, 10), online_booking_disabled: true, capacity_override: null, public_note: "Private event", internal_note: "Wedding buyout", created_at: now(), updated_at: now() });
  addReservation({ customer_id: "cccccccc-0000-4000-8000-000000000002", guest_name: "Ben Tan", guest_email: "ben@example.com", guest_mobile: "82345678", reservation_date: addDays(today, 5), start_time: "12:00:00", pax: 4, created_by: null });
}

// ---------- Delivery + Takeaway (mirrors migrations 0008 + 0009) ----------
const food = installFood({ db, hasPerm, isAdmin, myCustomerIds, normPhone, pgErr, sgToday, addDays, now });
Object.assign(canRead, food.canRead);
const catering = installCatering({ db, hasPerm, myCustomerIds, normPhone, pgErr, sgToday, addDays, now });
Object.assign(canRead, catering.canRead);
const mini = installMiniBuffet({ db, hasPerm, myCustomerIds, normPhone, pgErr, sgToday, addDays, now });
Object.assign(canRead, mini.canRead);
{
  // Ben Tan's own delivery order: never visible to Farah or any guest without his details.
  const nasi = db.menu_items.find((i) => i.name === "Mee Goreng");
  const w = db.delivery_windows[3];
  const r = food.place({ order_type: "DELIVERY", fulfilment_date: addDays(sgToday(), 3), delivery_window_id: w.id, delivery_address: "8 Ben Tan Road", postal_code: "123456", items: [{ menu_item_id: nasi.id, quantity: 2, option_ids: [] }], guest_name: "Ben Tan", guest_email: "ben@example.com", guest_mobile: "82345678" }, null, false, U.admin.id, null);
  const o = db.food_orders.find((x) => x.order_reference === r.order.order_reference);
  o.customer_id = "cccccccc-0000-4000-8000-000000000002";
}

// ---------- storage (private proof bucket: no write policy; reads by reservation staff or own customer) ----------
const uploadTokens = new Map();
function url0(req) { return new URL(req.url, "http://x").pathname; }
function filePart(buf, contentType) {
  const m = /boundary=(?:"([^"]+)"|([^;]+))/.exec(contentType ?? "");
  if (!m) return { type: contentType, data: buf };
  const boundary = Buffer.from(`--${m[1] ?? m[2]}`);
  let start = 0; const parts = [];
  while (true) { const i = buf.indexOf(boundary, start); if (i < 0) break; if (start) parts.push(buf.subarray(start, i - 2)); start = i + boundary.length + 2; }
  for (const p of parts) {
    const sep = p.indexOf("\r\n\r\n"); const head = p.subarray(0, sep).toString();
    if (/filename=|name=""/.test(head)) { const t = /Content-Type: ([^\r\n]+)/i.exec(head); return { type: t ? t[1].trim() : "application/octet-stream", data: p.subarray(sep + 4) }; }
  }
  return { type: "application/octet-stream", data: Buffer.alloc(0) };
}
function storage(req, res, url, rawBuf, uid, isService) {
  const sign = url.pathname.match(/^\/storage\/v1\/object\/upload\/sign\/([^/]+)\/(.+)$/);
  if (sign && req.method === "POST") {
    if (!isService) return send(res, 403, { statusCode: "403", error: "Unauthorized", message: "new row violates row-level security policy" });
    const token = randomUUID(); uploadTokens.set(token, { bucket: sign[1], name: decodeURIComponent(sign[2]) });
    return send(res, 200, { url: `/object/upload/sign/${sign[1]}/${sign[2]}?token=${token}` });
  }
  if (sign && req.method === "PUT") {
    const t = uploadTokens.get(url.searchParams.get("token") ?? "");
    if (!t || t.bucket !== sign[1] || t.name !== decodeURIComponent(sign[2])) return send(res, 400, { statusCode: "400", error: "InvalidJWT", message: "invalid token" });
    if (db.storage_objects.some((o) => o.bucket === t.bucket && o.name === t.name)) return send(res, 400, { statusCode: "409", error: "Duplicate", message: "The resource already exists" });
    const f = filePart(rawBuf, req.headers["content-type"]);
    if (f.data.length > 5 * 1024 * 1024) return send(res, 413, { statusCode: "413", error: "Payload too large", message: "The object exceeded the maximum allowed size" });
    db.storage_objects.push({ bucket: t.bucket, name: t.name, mimetype: f.type, data: f.data, created_at: now() });
    uploadTokens.delete(url.searchParams.get("token"));
    return send(res, 200, { Key: `${t.bucket}/${t.name}` });
  }
  const get = url.pathname.match(/^\/storage\/v1\/object\/(?:authenticated\/)?([^/]+)\/(.+)$/);
  if (get && req.method === "GET") {
    const name = decodeURIComponent(get[2]);
    const o = db.storage_objects.find((x) => x.bucket === get[1] && x.name === name);
    const allowed = isService || (uid && (hasPerm(uid, "reservations.read") || hasPerm(uid, "reservations.manage") || db.reservations.some((r) => ownsByAccount(uid, r) && r.deposit_proof_path === name)));
    if (!o || !allowed) return send(res, 400, { statusCode: "404", error: "not_found", message: "Object not found" });
    res.writeHead(200, { "content-type": o.mimetype, "access-control-allow-origin": "*" }); return res.end(o.data);
  }
  return send(res, 400, { statusCode: "400", error: "unsupported", message: "unsupported in mock" });
}

// ---------- http ----------
const log = [];
function send(res, status, body, extra = {}) {
  res.writeHead(status, { "content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "*", ...extra });
  res.end(body === undefined ? "" : JSON.stringify(body));
}
function claimsOf(req) {
  const h = req.headers.authorization ?? "";
  const tok = h.startsWith("Bearer ") ? h.slice(7) : "";
  if (tok.split(".").length !== 3) return null;
  try { const c = JSON.parse(Buffer.from(tok.split(".")[1], "base64url").toString()); return users.some((u) => u.id === c.sub) ? c : null; } catch { return null; }
}
http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") return send(res, 204);
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const chunks = []; for await (const chunk of req) chunks.push(chunk);
  const rawBuf = Buffer.concat(chunks);
  const isJson = (req.headers["content-type"] ?? "").includes("json") || (rawBuf.length && rawBuf[0] === 0x7b) || (rawBuf.length && rawBuf[0] === 0x5b);
  const body = rawBuf.length && isJson && !url0(req).startsWith("/storage/") ? JSON.parse(rawBuf.toString()) : null;
  const claims = claimsOf(req); const uid = claims?.sub ?? null;
  const isService = (req.headers.authorization ?? "") === `Bearer ${SERVICE_KEY}` || req.headers.apikey === SERVICE_KEY;
  log.push(`${req.method} ${url.pathname}${url.search} as ${uid ? users.find((u) => u.id === uid).email : "anon"}`);
  try {
    if (url.pathname === "/__log") return send(res, 200, log.splice(0));
    if (url.pathname === "/__db") return send(res, 200, { ...db, storage_objects: db.storage_objects.map((o) => ({ ...o, data: undefined, size: o.data.length })) });
    if (url.pathname === "/__patch") { // test helper: move a booking's clock (e.g. expire a hold)
      const r = db.reservations.find((x) => x.reservation_reference === body.reference); if (!r) return send(res, 404, {});
      Object.assign(r, body.set); return send(res, 200, r);
    }
    if (url.pathname === "/__clock") { clockOffset = body.offsetMs ?? 0; return send(res, 200, { clockOffset }); }
    if (url.pathname === "/__add_reservation") return send(res, 200, addReservation(body));
    if (url.pathname === "/__cat_seed") { // seed a catering order through the real create path, optionally as a user, then patch fields
      const r = catering.seed(body.order, body.as ? U[body.as].id : null, body.set); return send(res, 200, r);
    }
    if (url.pathname === "/__mini_seed") { // seed a Mini Buffet order through the real create path, optionally as a user, then patch fields
      return send(res, 200, mini.seed(body.order, body.as ? U[body.as].id : null, body.set));
    }
    if (url.pathname === "/__mini_info") return send(res, 200, { packages: mini.packages, windows: db.delivery_windows });
    if (url.pathname === "/__cat_info") return send(res, 200, { packages: catering.packages });
    if (url.pathname === "/__food_time") { food.setTime(body.time ?? null); return send(res, 200, { time: body.time ?? null }); }
    if (url.pathname === "/__food_menu") { food.setMenu(Boolean(body.empty)); return send(res, 200, { empty: Boolean(body.empty) }); }
    if (url.pathname === "/__food_info") return send(res, 200, { eveDate: food.eveDate, windows: db.delivery_windows, items: db.menu_items, options: db.menu_modifier_options });
    if (url.pathname === "/__food_pay") { // the future Stripe webhook (service role), never a browser
      const o = db.food_orders.find((x) => x.order_reference === body.reference); if (!o) return send(res, 404, {});
      return send(res, 200, food.recordPayment(o.id, body.outcome ?? "SUCCEEDED"));
    }
    if (url.pathname === "/__food_place") { // seed an order directly (cutoffs off), optionally as a user
      const r = food.place(body.order, null, false, body.staff ? U.admin.id : null, body.as ? U[body.as].id : null);
      const o = r.order && db.food_orders.find((x) => x.order_reference === r.order.order_reference);
      if (o && body.set) Object.assign(o, body.set);
      return send(res, 200, { ...r, id: o?.id });
    }
    if (url.pathname.startsWith("/storage/v1/")) return storage(req, res, url, rawBuf, uid, isService);
    if (url.pathname === "/auth/v1/user") {
      if (!uid) return send(res, 401, { code: 401, msg: "invalid JWT" });
      const u = users.find((x) => x.id === uid);
      return send(res, 200, { id: u.id, aud: "authenticated", role: "authenticated", email: u.email, email_confirmed_at: now(), app_metadata: { provider: "google", providers: ["google"] }, user_metadata: { full_name: u.name }, identities: [], created_at: now() });
    }
    if (url.pathname === "/auth/v1/logout") return send(res, 204);
    if (url.pathname.startsWith("/auth/v1/")) return send(res, 400, { error: "unsupported in mock" });
    const m = url.pathname.match(/^\/rest\/v1\/(rpc\/)?([a-z_]+)$/);
    if (!m) return send(res, 404, { message: "not found" });
    if (m[1]) return send(res, 200, rpc(m[2], body ?? Object.fromEntries(url.searchParams), uid, claims ?? {}));

    const table = m[2]; const rows = db[table]; if (!rows) throw pgErr(`relation ${table} does not exist`, "42P01");
    const single = (req.headers.accept ?? "").includes("vnd.pgrst.object");
    const select = url.searchParams.get("select") ?? "*";
    const visible = () => rows.filter((r) => uid && canRead[table]?.(uid, r));
    const reply = (out) => {
      if (single) return out.length === 1 ? send(res, 200, out[0]) : send(res, 406, { code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned", details: null, hint: null });
      return send(res, 200, out);
    };
    const allowed = (op) => uid && (grants[table] ?? []).includes(op);
    const where = filtersFrom(url.searchParams);

    if (req.method === "GET" || req.method === "HEAD") {
      let out = visible().filter(where);
      if ((req.headers.prefer ?? "").includes("count=exact")) {
        const range = { "content-range": `${out.length ? `0-${out.length - 1}` : "*"}/${out.length}` };
        if (req.method === "HEAD") { res.writeHead(200, { "access-control-allow-origin": "*", "access-control-expose-headers": "*", ...range }); return res.end(); }
        return send(res, 200, out.map((r) => embed(table, r, select)), range);
      }
      for (const part of (url.searchParams.get("order") ?? "").split(",").filter(Boolean).reverse()) {
        const [col, dir] = part.split("."); out = [...out].sort((a, b) => (String(a[col]) < String(b[col]) ? -1 : String(a[col]) > String(b[col]) ? 1 : 0) * (dir === "desc" ? -1 : 1));
      }
      const limit = Number(url.searchParams.get("limit") ?? Infinity);
      return reply(out.slice(0, limit).map((r) => embed(table, r, select)));
    }
    if (req.method === "POST") {
      if (!allowed("insert")) throw pgErr(`permission denied for table ${table}`, "42501");
      const upsert = (req.headers.prefer ?? "").includes("merge-duplicates");
      const conflict = url.searchParams.get("on_conflict");
      const out = [];
      for (const input of [].concat(body)) {
        const existing = upsert && conflict ? rows.find((r) => r[conflict] === input[conflict]) : null;
        if (existing) {
          if (!allowed("update") || !canWrite[table](uid, existing) || !canWrite[table](uid, { ...existing, ...input })) throw pgErr("new row violates row-level security policy", "42501");
          const before = { ...existing }; Object.assign(existing, input, { updated_at: now() });
          if (table === "customer_preferences") existing.marketing_consent_updated_at = (before.email_marketing_opt_in !== existing.email_marketing_opt_in || before.whatsapp_marketing_opt_in !== existing.whatsapp_marketing_opt_in) ? now() : before.marketing_consent_updated_at;
          if (AUDITED.has(table)) audit(uid, table, "updated", before, { ...existing }); out.push(existing); continue;
        }
        const row = { id: randomUUID(), created_at: now(), updated_at: now(), ...input };
        if (table === "customer_preferences") { delete row.id; row.email_marketing_opt_in ??= false; row.whatsapp_marketing_opt_in ??= false; row.marketing_consent_updated_at = row.email_marketing_opt_in || row.whatsapp_marketing_opt_in ? now() : null; }
        if (table === "customer_addresses") { row.is_default ??= false; addressBeforeWrite("insert", row); }
        if (MENU_DEFAULTS[table]) { for (const [k, v] of Object.entries(MENU_DEFAULTS[table])) row[k] ??= v; }
        if (!canWrite[table]?.(uid, row)) throw pgErr(`new row violates row-level security policy for table "${table}"`, "42501");
        if (MENU_DEFAULTS[table]) menuCheck(table, row);
        rows.push(row); if (table === "customer_addresses") addressAfterWrite(uid, row);
        if (AUDITED.has(table)) audit(uid, table, "created", null, { ...row }); out.push(row);
      }
      return reply(out);
    }
    if (req.method === "PATCH") {
      if (!allowed("update")) throw pgErr(`permission denied for table ${table}`, "42501");
      const out = [];
      for (const r of visible().filter(where).filter((r) => canWrite[table](uid, r))) {
        const before = { ...r }; const next = { ...r, ...body };
        if (table === "customer_addresses") addressBeforeWrite("update", next, before);
        if (!canWrite[table](uid, next)) throw pgErr("new row violates row-level security policy", "42501");
        if (MENU_DEFAULTS[table]) { menuCheck(table, next); next.updated_at = now(); }
        Object.assign(r, next); if (table === "customer_addresses") addressAfterWrite(uid, r);
        if (AUDITED.has(table)) audit(uid, table, "updated", before, { ...r }); out.push(r);
      }
      return reply(out);
    }
    if (req.method === "DELETE") {
      if (!allowed("delete")) throw pgErr(`permission denied for table ${table}`, "42501");
      const out = [];
      for (const r of visible().filter(where).filter((r) => canWrite[table](uid, r))) {
        if (MENU_DEFAULTS[table]) menuBeforeDelete(table, r);
        const live = db[table]; live.splice(live.indexOf(r), 1); out.push(r);
        if (AUDITED.has(table)) audit(uid, table, "deleted", { ...r }, null);
        if (table === "customer_addresses" && r.is_default) {
          const next = rows.filter((a) => a.customer_id === r.customer_id).sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1))[0];
          if (next) { const before = { ...next }; next.is_default = true; audit(uid, table, "updated", before, { ...next }); }
        }
      }
      return reply(out);
    }
    send(res, 405, { message: "method" });
  } catch (e) {
    if (e.pg) return send(res, e.pg.code === "42501" ? 403 : 400, e.pg);
    console.error(e); send(res, 500, { message: String(e) });
  }
}).listen(PORT, () => console.log(`mock backend on ${PORT}`));

export const MOCK_USERS = U;
