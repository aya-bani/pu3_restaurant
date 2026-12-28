// Mini Buffet V1 stand-in for the mock backend. Mirrors migration 0014 (mini_buffet_evaluate,
// mini_buffet_transition, mini_buffet_apply_payment, mini_buffet_cancel, the customer functions
// and the staff_* functions) closely enough to drive the real app end to end. Mock data only.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

export function installMiniBuffet(ctx) {
  const { db, hasPerm, myCustomerIds, normPhone, pgErr, sgToday, addDays, now } = ctx;

  const S = { gst_rate_bp: 900, std: 1700, specific: 2400, holiday: 300, bulk_over: 45, bulk_min: 2700, lead: 1 };
  const isoDow = (date) => { const d = new Date(`${date}T00:00:00Z`).getUTCDay(); return d === 0 ? 7 : d; };

  Object.assign(db, { mini_buffet_orders: [], mini_buffet_order_packages: [] });
  let seq = 0;

  // The package catalogue is read from the migration itself so names, dishes and prices match.
  const sql = readFileSync(new URL("../../drizzle/migrations/0014_mini_buffet_v1.sql", import.meta.url), "utf8");
  const rows = [...sql.matchAll(/\('MINI_BUFFET', '([A-Z_]+)', '([^']+)', \d+, 15, 5, (\d), (\d+), (\d+),\s*array\[([\s\S]*?)\]\)/g)];
  const packages = rows.map((m) => ({
    id: randomUUID(), code: m[1], name: m[2], min_pax: 15, pax_step: 5, max_pax: null, display_order: Number(m[3]),
    base_15_pax_cents: Number(m[4]), add_5_pax_cents: Number(m[5]), is_active: true,
    included_items: [...m[6].matchAll(/'([^']+)'/g)].map((x) => x[1]),
  }));
  const TEH = [{ code: "HOT_TEH_TARIK_3L", name: "Hot Teh Tarik 3L", quantity: 1, price_cents: 0 }];

  const fail = (reason, extra = {}) => ({ ok: false, reason, ...extra });
  const text = (v) => { const s = String(v ?? "").trim(); return s === "" ? null : s; };
  const hhmm = (t) => (t ? String(t).slice(0, 5) : null);

  function address(order, uid) {
    let a, p, u, n; const saved = text(order.saved_address_id);
    if (saved) {
      const row = db.customer_addresses.find((x) => x.id === saved && uid && myCustomerIds(uid).includes(x.customer_id));
      if (!row) return fail("invalid_address");
      a = row.address; p = row.postal_code; u = row.unit_number; n = text(order.delivery_notes) ?? row.delivery_instructions;
    } else { a = order.delivery_address; p = order.postal_code; u = order.unit_number; n = order.delivery_notes; }
    a = String(a ?? "").trim(); p = String(p ?? "").replace(/[^0-9]/g, ""); u = text(u); n = text(n);
    if (a.length < 5 || a.length > 300 || !/^\d{6}$/.test(p) || (u ?? "").length > 30 || (n ?? "").length > 500) return fail("invalid_address");
    const cn = text(order.delivery_contact_name); let cm = text(order.delivery_contact_mobile); if (cm) cm = normPhone(cm);
    if ((cn ?? "").length > 100 || (cm && !/^[3689][0-9]{7}$/.test(cm))) return fail("invalid_delivery_contact");
    return { ok: true, delivery_address: a, postal_code: p, unit_number: u, delivery_notes: n, saved_address_id: saved, delivery_contact_name: cn, delivery_contact_mobile: cm };
  }

  function schedule(order, pax, enforce) {
    const date = text(order.delivery_date); if (!date) return fail("delivery_date_required");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return fail("invalid_request");
    if (text(order.specific_time)) return fail("invalid_request"); // the customer UI never sends one
    if (!text(order.delivery_window_id)) return fail("delivery_time_required");
    const win = db.delivery_windows.find((w) => w.id === order.delivery_window_id && w.is_active);
    if (!win) return fail("invalid_delivery_window");
    if (win.excluded_isodow.includes(isoDow(date))) return fail("delivery_window_unavailable");
    const today = sgToday();
    if (date < today) return fail("date_in_past");
    if (enforce && date < addDays(today, S.lead)) return fail("lead_time_too_short", { min_lead_days: S.lead });
    const flag = db.delivery_date_flags.find((f) => f.flag_date === date && f.is_active)?.flag_type ?? null;
    const sur = flag ? S.holiday : 0; const bulk = pax > S.bulk_over;
    const fee = bulk ? Math.max(S.std + sur, S.bulk_min) : S.std + sur;
    return { ok: true, delivery_date: date, delivery_window_id: win.id, window_start: hhmm(win.start_time), window_end: hhmm(win.end_time), is_specific_time: false, requested_specific_time: null, date_flag: flag, delivery_fee_cents: fee, delivery_fee_breakdown: { basis: "STANDARD", base_cents: S.std, holiday_surcharge_cents: sur, date_flag: flag, total_pax: pax, bulk_order: bulk } };
  }

  function evaluate(order, uid) {
    if (!order || typeof order !== "object") return fail("invalid_request");
    const type = String(order.order_type ?? order.fulfilment_type ?? "DELIVERY").trim().toUpperCase();
    if (type !== "DELIVERY") return fail("delivery_only");
    const list = order.packages;
    if (!Array.isArray(list) || list.length === 0) return fail("package_required");
    if (list.length > 20) return fail("invalid_packages");
    const seen = []; const lines = []; let food = 0; let pax = 0;
    for (const [i, item] of list.entries()) {
      if (!item || typeof item !== "object") return fail("invalid_package");
      const p = packages.find((x) => x.is_active && (x.id === item.package_id || x.code === String(item.package_code ?? "").trim().toUpperCase()));
      if (!p) return fail("invalid_package");
      if (seen.includes(p.id)) return fail("duplicate_package", { package_code: p.code });
      seen.push(p.id);
      if (!/^[0-9]{1,5}$/.test(String(item.pax ?? ""))) return fail("invalid_pax", { package_code: p.code });
      const n = Number(item.pax);
      if (n < p.min_pax) return fail("below_min_pax", { package_code: p.code, min_pax: p.min_pax });
      if ((n - p.min_pax) % p.pax_step !== 0) return fail("invalid_pax_step", { package_code: p.code, min_pax: p.min_pax, pax_step: p.pax_step });
      const line = p.base_15_pax_cents + ((n - p.min_pax) / p.pax_step) * p.add_5_pax_cents;
      food += line; pax += n;
      lines.push({ position: i + 1, package_id: p.id, package_code: p.code, package_name: p.name, pax: n, base_15_pax_cents: p.base_15_pax_cents, add_5_pax_cents: p.add_5_pax_cents, line_subtotal_cents: line, included_items: p.included_items });
    }
    const a = address(order, uid); if (!a.ok) return a;
    const s = schedule(order, pax, true); if (!s.ok) return s;
    const gst = Math.round(((food + s.delivery_fee_cents) * S.gst_rate_bp) / 10000);
    return { ...a, ...s, ok: true, status: "AWAITING_PAYMENT", payment_status: "AWAITING_PAYMENT", packages: lines, total_pax: pax, food_subtotal_cents: food, gst_rate_bp: S.gst_rate_bp, gst_cents: gst, total_cents: food + s.delivery_fee_cents + gst, complimentary_teh_tarik_3l: true, complimentary_items: TEH };
  }

  const view = (o) => ({
    order_reference: o.order_reference, status: o.status, payment_status: o.payment_status, customer_name: o.customer_name,
    delivery_contact_name: o.delivery_contact_name, delivery_contact_mobile: o.delivery_contact_mobile, delivery_date: o.delivery_date,
    window_start: hhmm(o.window_start), window_end: hhmm(o.window_end), is_specific_time: o.requested_specific_time != null,
    requested_specific_time: hhmm(o.requested_specific_time), delivery_address: o.delivery_address, postal_code: o.postal_code,
    unit_number: o.unit_number, delivery_notes: o.delivery_notes, customer_notes: o.customer_notes, created_at: o.created_at,
    packages: db.mini_buffet_order_packages.filter((l) => l.order_id === o.id).sort((a, b) => a.position - b.position).map((l) => ({ package_code: l.package_code, package_name: l.package_name, pax: l.pax, base_15_pax_cents: l.base_15_pax_cents, add_5_pax_cents: l.add_5_pax_cents, line_subtotal_cents: l.line_subtotal_cents, included_items: l.included_items })),
    total_pax: o.total_pax, complimentary_teh_tarik_3l: o.complimentary_teh_tarik_3l, complimentary_items: o.complimentary_teh_tarik_3l ? TEH : [],
    food_subtotal_cents: o.food_subtotal_cents, delivery_fee_cents: o.delivery_fee_cents, gst_rate_bp: o.gst_rate_bp, gst_cents: o.gst_cents, total_cents: o.total_cents,
    paid_cents: o.paid_cents, can_cancel: ["AWAITING_PAYMENT", "PAYMENT_FAILED"].includes(o.status) && o.paid_cents === 0, cancelled_at: o.cancelled_at, cancellation_outcome: o.cancellation_outcome,
  });

  let action = null;
  const audit = (uid, op, before, after, data) => {
    const strip = (r) => JSON.stringify({ ...r, updated_at: undefined });
    if (before && after && !data && strip(before) === strip(after)) return;
    db.audit_log.push({ id: randomUUID(), actor_user_id: uid ?? null, action: `mini_buffet_orders.${data ? op : action ?? op}`, entity_type: "mini_buffet_orders", entity_id: (after ?? before)?.id ?? data.order_id, before_data: before ?? null, after_data: data ?? after, created_at: now() });
  };
  const log = (uid, o, op, data) => db.audit_log.push({ id: randomUUID(), actor_user_id: uid ?? null, action: `mini_buffet_orders.${op}`, entity_type: "mini_buffet_orders", entity_id: o.id, before_data: null, after_data: data, created_at: now() });
  const update = (uid, o, set) => { const before = { ...o }; Object.assign(o, set, { updated_at: now() }); audit(uid, "updated", before, { ...o }); return o; };

  const FLOW = { AWAITING_PAYMENT: ["PAID", "PAYMENT_FAILED", "CANCELLED"], PAYMENT_FAILED: ["AWAITING_PAYMENT", "PAID", "CANCELLED"], PAID: ["CONFIRMED", "CANCELLED"], CONFIRMED: ["PREPARING", "CANCELLED"], PREPARING: ["OUT_FOR_DELIVERY", "CANCELLED"], OUT_FOR_DELIVERY: ["COMPLETED"] };
  function transition(uid, o, to, act, note) {
    if (!(FLOW[o.status] ?? []).includes(to)) throw pgErr(`This Mini Buffet order cannot move from ${o.status} to ${to}`);
    if (to === "PAID" && o.paid_cents < o.total_cents) throw pgErr("This Mini Buffet order is not fully paid");
    action = act;
    const set = { status: to };
    if (to === "PAYMENT_FAILED") set.payment_status = "FAILED";
    if (to === "AWAITING_PAYMENT") set.payment_status = "AWAITING_PAYMENT";
    update(uid, o, set);
    if (text(note)) log(uid, o, `${act}_note`, { from_status: o.status, to_status: to, note: String(note).trim() });
    action = null; return o;
  }
  function applyPayment(uid, o, total, method, reference, note) {
    if (!Number.isInteger(total) || total < 0) throw pgErr("The amount paid is not valid");
    if (o.status === "CANCELLED") throw pgErr("A cancelled Mini Buffet order cannot take a payment");
    action = "payment_reconciled";
    const full = total >= o.total_cents;
    update(uid, o, { paid_cents: total, payment_status: full ? "PAID" : o.status === "PAYMENT_FAILED" ? "FAILED" : "AWAITING_PAYMENT", paid_at: full ? o.paid_at ?? now() : null, payment_provider: text(method) ?? o.payment_provider, payment_reference: text(reference) ?? o.payment_reference, payment_note: text(note) ?? o.payment_note });
    action = null;
    if (o.payment_status === "PAID" && ["AWAITING_PAYMENT", "PAYMENT_FAILED"].includes(o.status)) { transition(uid, o, "PAID", "payment_received"); transition(uid, o, "CONFIRMED", "confirmed_by_payment"); }
    return o;
  }
  function cancel(uid, o, byCustomer, reason, act) {
    let outcome = "NOT_APPLICABLE";
    if (o.paid_cents > 0) {
      const at = Date.parse(`${o.delivery_date}T${(o.window_start ?? o.requested_specific_time).slice(0, 5)}:00+08:00`);
      outcome = at - Date.now() > 24 * 3600e3 ? "REFUND_ELIGIBLE" : "CREDIT_NOTE_PREFERRED";
    }
    transition(uid, o, "CANCELLED", act, reason);
    action = `${act}_recorded`;
    update(uid, o, { cancelled_at: now(), cancelled_by: uid ?? null, cancelled_by_customer: byCustomer, cancellation_reason: text(reason), cancellation_outcome: outcome });
    action = null; return o;
  }
  const staffView = (o) => ({ ...o, packages: view(o).packages, complimentary_items: o.complimentary_teh_tarik_3l ? TEH : [] });
  const requireManage = (uid) => { if (!uid || !hasPerm(uid, "orders.manage")) throw pgErr("permission denied", "42501"); };

  function create(request, clientId, uid) {
    if (!request || typeof request !== "object") return { created: false, reason: "invalid_request" };
    const cid = uid ? myCustomerIds(uid)[0] : null; const cust = cid ? db.customers.find((c) => c.id === cid) : null;
    const name = String(text(request.customer_name) ?? cust?.full_name ?? "").trim();
    const email = String(text(request.customer_email) ?? cust?.email ?? "").trim().toLowerCase();
    const mobile = normPhone(text(request.customer_mobile) ?? cust?.phone ?? "");
    const notes = text(request.customer_notes);
    if (name.length < 1 || name.length > 100 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !/^[3689][0-9]{7}$/.test(mobile) || (notes ?? "").length > 1000) return { created: false, reason: "invalid_contact" };
    if (clientId) {
      const prior = db.mini_buffet_orders.find((o) => o.client_request_id === clientId);
      if (prior) return prior.customer_email === email && prior.customer_mobile === mobile ? { created: false, duplicate: true, order: view(prior) } : { created: false, reason: "duplicate_request" };
    }
    const ev = evaluate(request, uid);
    if (!ev.ok) { const { ok, ...rest } = ev; return { created: false, ...rest }; }
    seq += 1;
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const ref = `PU3M-${[...String(seq).padStart(8, "0")].map((d) => alphabet[(Number(d) + 7) % 32]).join("")}`;
    const o = { id: randomUUID(), order_reference: ref, client_request_id: clientId ?? null, customer_id: cid ?? null, created_by: uid ?? null, status: "AWAITING_PAYMENT", payment_status: "AWAITING_PAYMENT", customer_name: name, customer_email: email, customer_mobile: mobile, delivery_contact_name: ev.delivery_contact_name, delivery_contact_mobile: ev.delivery_contact_mobile, delivery_date: ev.delivery_date, delivery_window_id: ev.delivery_window_id, window_start: ev.window_start, window_end: ev.window_end, requested_specific_time: null, date_flag: ev.date_flag, delivery_address: ev.delivery_address, postal_code: ev.postal_code, unit_number: ev.unit_number, saved_address_id: ev.saved_address_id, delivery_notes: ev.delivery_notes, total_pax: ev.total_pax, food_subtotal_cents: ev.food_subtotal_cents, delivery_fee_cents: ev.delivery_fee_cents, delivery_fee_breakdown: ev.delivery_fee_breakdown, gst_rate_bp: ev.gst_rate_bp, gst_cents: ev.gst_cents, total_cents: ev.total_cents, paid_cents: 0, paid_at: null, payment_provider: null, payment_reference: null, payment_note: null, complimentary_teh_tarik_3l: true, customer_notes: notes, internal_notes: null, cancelled_at: null, cancelled_by: null, cancelled_by_customer: false, cancellation_reason: null, cancellation_outcome: null, created_at: now(), updated_at: now() };
    db.mini_buffet_orders.push(o);
    for (const l of ev.packages) db.mini_buffet_order_packages.push({ id: randomUUID(), order_id: o.id, ...l });
    action = "created"; audit(uid, "created", null, { ...o }); action = null;
    log(uid, o, "fee_calculated", { total_pax: o.total_pax, total_cents: o.total_cents });
    return { created: true, order: view(o) };
  }

  const orderMatch = (o, mobile, email) => text(mobile) && text(email) && o.customer_mobile === normPhone(mobile) && o.customer_email === String(email).trim().toLowerCase();
  const mine = (uid, o) => uid && o.customer_id && myCustomerIds(uid).includes(o.customer_id);

  function rpc(name, args, uid) {
    switch (name) {
      case "get_mini_buffet_packages":
        return { pricing: { gst_rate_bp: S.gst_rate_bp, delivery_fee_standard_cents: S.std, delivery_fee_specific_time_cents: S.specific, delivery_fee_holiday_surcharge_cents: S.holiday, bulk_over_pax: S.bulk_over, bulk_delivery_fee_min_cents: S.bulk_min, min_lead_days: S.lead }, complimentary_items: TEH, packages: packages.filter((p) => p.is_active).sort((a, b) => a.display_order - b.display_order).map(({ display_order, is_active, ...p }) => ({ ...p, gst_rate_bp: S.gst_rate_bp })) };
      case "quote_mini_buffet_order": return evaluate(args._request, uid);
      case "create_mini_buffet_order": return create(args._request, args._client_request_id ?? null, uid);
      case "get_my_mini_buffet_orders":
        if (!uid) throw pgErr("Not signed in", "42501");
        return db.mini_buffet_orders.filter((o) => mine(uid, o)).sort((a, b) => (a.created_at < b.created_at ? 1 : -1)).map(view);
      case "lookup_mini_buffet_order": {
        const o = db.mini_buffet_orders.find((x) => x.order_reference === String(args._reference ?? "").trim().toUpperCase() && orderMatch(x, args._mobile, args._email));
        return o ? view(o) : null;
      }
      case "customer_cancel_mini_buffet_order": {
        const o = db.mini_buffet_orders.find((x) => x.order_reference === String(args._reference ?? "").trim().toUpperCase() && (mine(uid, x) || orderMatch(x, args._mobile, args._email)));
        if (!o || !["AWAITING_PAYMENT", "PAYMENT_FAILED"].includes(o.status) || o.paid_cents > 0) throw pgErr("Order not found or cannot be cancelled");
        return view(cancel(uid, o, true, args._reason, "cancelled_by_customer"));
      }
      case "staff_update_mini_buffet_order": {
        requireManage(uid);
        const ch = args._changes;
        const ALLOWED = ["delivery_date", "delivery_window_id", "specific_time", "delivery_address", "postal_code", "unit_number", "delivery_notes", "delivery_contact_name", "delivery_contact_mobile", "customer_notes", "internal_notes"];
        if (!ch || typeof ch !== "object" || Object.keys(ch).length === 0) throw pgErr("Nothing to change");
        if (Object.keys(ch).some((k) => !ALLOWED.includes(k))) throw pgErr("That field cannot be changed here");
        const o = db.mini_buffet_orders.find((x) => x.id === args._order_id); if (!o) throw pgErr("Mini Buffet order not found");
        if (["COMPLETED", "CANCELLED"].includes(o.status)) throw pgErr("A closed Mini Buffet order cannot be changed");
        const req = { delivery_date: o.delivery_date, delivery_window_id: o.delivery_window_id, delivery_address: o.delivery_address, postal_code: o.postal_code, unit_number: o.unit_number, delivery_notes: o.delivery_notes, delivery_contact_name: o.delivery_contact_name, delivery_contact_mobile: o.delivery_contact_mobile };
        const { customer_notes, internal_notes, ...rest } = ch; Object.assign(req, rest);
        const a = address(req, null); if (!a.ok) throw pgErr(`Delivery details are not valid (${a.reason})`);
        let fee = o.delivery_fee_cents, gst = o.gst_cents, total = o.total_cents; let s = null;
        if (["delivery_date", "delivery_window_id", "specific_time"].some((k) => k in ch)) {
          s = schedule(req, o.total_pax, false); if (!s.ok) throw pgErr(`Delivery time is not valid (${s.reason})`);
          fee = s.delivery_fee_cents; gst = Math.round(((o.food_subtotal_cents + fee) * o.gst_rate_bp) / 10000); total = o.food_subtotal_cents + fee + gst;
          if (total !== o.total_cents && (!["AWAITING_PAYMENT", "PAYMENT_FAILED"].includes(o.status) || o.paid_cents > 0)) throw pgErr("This change would alter the price of an order that has been paid");
        }
        const cn = "customer_notes" in ch ? text(ch.customer_notes) : o.customer_notes; const inn = "internal_notes" in ch ? text(ch.internal_notes) : o.internal_notes;
        if ((cn ?? "").length > 1000 || (inn ?? "").length > 4000) throw pgErr("Notes are too long");
        action = "staff_updated";
        update(uid, o, { delivery_address: a.delivery_address, postal_code: a.postal_code, unit_number: a.unit_number, delivery_notes: a.delivery_notes, delivery_contact_name: a.delivery_contact_name, delivery_contact_mobile: a.delivery_contact_mobile, customer_notes: cn, internal_notes: inn, ...(s ? { delivery_date: s.delivery_date, delivery_window_id: s.delivery_window_id, window_start: s.window_start, window_end: s.window_end, date_flag: s.date_flag, delivery_fee_cents: fee, delivery_fee_breakdown: s.delivery_fee_breakdown, gst_cents: gst, total_cents: total } : {}) });
        action = null;
        if (text(args._reason)) log(uid, o, "staff_update_reason", { reason: String(args._reason).trim(), fields: Object.keys(ch) });
        return staffView(o);
      }
      case "staff_cancel_mini_buffet_order": {
        requireManage(uid);
        if (!text(args._reason)) throw pgErr("A reason is required");
        const o = db.mini_buffet_orders.find((x) => x.id === args._order_id); if (!o) throw pgErr("Mini Buffet order not found");
        return staffView(cancel(uid, o, false, args._reason, "cancelled_by_staff"));
      }
      case "staff_update_mini_buffet_status": {
        requireManage(uid);
        if (!["PAYMENT_FAILED", "AWAITING_PAYMENT", "PREPARING", "OUT_FOR_DELIVERY", "COMPLETED"].includes(args._status)) throw pgErr("That status cannot be set here");
        const o = db.mini_buffet_orders.find((x) => x.id === args._order_id); if (!o) throw pgErr("Mini Buffet order not found");
        return staffView(transition(uid, o, args._status, "status_changed", args._note));
      }
      case "staff_reconcile_mini_buffet_paid_total": {
        requireManage(uid);
        const o = db.mini_buffet_orders.find((x) => x.id === args._order_id); if (!o) throw pgErr("Mini Buffet order not found");
        return staffView(applyPayment(uid, o, args._paid_total_cents, args._method, args._reference, args._note));
      }
      default: return undefined;
    }
  }

  const canStaff = (uid) => hasPerm(uid, "orders.read") || hasPerm(uid, "orders.manage");
  return {
    rpc, packages,
    canRead: { mini_buffet_orders: canStaff, mini_buffet_order_packages: canStaff },
    // test helper: place an order through the real create path, optionally as a user, then patch fields
    seed: (request, as, set) => {
      const r = create(request, null, as);
      const o = r.created && db.mini_buffet_orders.find((x) => x.order_reference === r.order.order_reference);
      if (o && set) Object.assign(o, set);
      return { ...r, id: o?.id };
    },
  };
}
