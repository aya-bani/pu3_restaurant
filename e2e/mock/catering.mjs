// Catering V1 stand-in for the mock backend. Mirrors migration 0013 (catering_evaluate,
// catering_recalculate, catering_transition, catering_cancel, the customer functions and the
// staff_* functions) closely enough to drive the real app end to end. Mock data only.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

export function installCatering(ctx) {
  const { db, hasPerm, myCustomerIds, normPhone, pgErr, sgToday, addDays, now } = ctx;

  const SET = { preferred_lead_days: 14, urgent_working_days: 3, setup_fee_standard_cents: 15000, setup_fee_late_cents: 20000, setup_late_from_minutes: 1260, deposit_bp: 5000, balance_due_days_before: 3, pax_increase_min_working_days: 3, cancel_full_charge_hours: 48, cancel_after_confirm_bp: 5000, working_weekdays_mask: 31 };
  const GST_BP = 900;

  Object.assign(db, { package_menus: [], catering_orders: [], catering_order_selections: [], catering_order_adjustments: [] });

  // Seed the packages from the migration's own catalogue so names, courses and surcharges match.
  const sql = readFileSync(new URL("../../drizzle/migrations/0013_catering_v1_foundation.sql", import.meta.url), "utf8");
  const catalogue = JSON.parse(/\$j\$(\[[\s\S]*?\])\$j\$/.exec(sql)[1]);
  catalogue.forEach((p, pi) => {
    const pkg = { id: randomUUID(), code: p.code, name: p.name, course_label: p.label, base_price_per_pax_cents: p.price, min_pax: 50, pax_step: 1, max_pax: null, courses: [] };
    p.courses.forEach((c, ci) => {
      pkg.courses.push({ id: randomUUID(), name: c.n, choose_count: c.c ?? 1, options: c.o.map((x) => { const [name, s] = x.split("|"); return { id: randomUUID(), name, surcharge_per_pax_cents: s ? Number(s) : 0 }; }) });
    });
    db.package_menus.push(pkg);
  });

  const fail = (reason, extra = {}) => ({ ok: false, reason, ...extra });
  const isoDow = (date) => { const d = new Date(`${date}T00:00:00Z`).getUTCDay(); return d === 0 ? 7 : d; };
  const workingDaysUntil = (event, from) => {
    let n = 0;
    for (let d = addDays(from, 1); d <= event; d = addDays(d, 1)) {
      if (!(SET.working_weekdays_mask & (1 << (isoDow(d) - 1)))) continue;
      if (db.delivery_date_flags?.some((f) => f.flag_date === d && f.flag_type === "PUBLIC_HOLIDAY" && f.is_active)) continue;
      n++;
    }
    return n;
  };
  const setupFee = (coll, next) => (next || Number(coll.slice(0, 2)) * 60 + Number(coll.slice(3, 5)) >= SET.setup_late_from_minutes ? SET.setup_fee_late_cents : SET.setup_fee_standard_cents);
  const totals = (food, setup, adjTax, adjOther, gstBp) => {
    const gst = Math.floor(((food + setup + adjTax) * gstBp + 5000) / 10000);
    const total = food + setup + adjTax + adjOther + gst;
    const dep = Math.floor((total * SET.deposit_bp + 5000) / 10000);
    return { adjustments_cents: adjTax + adjOther, gst_cents: gst, total_cents: total, deposit_due_cents: dep, balance_after_deposit_cents: total - dep };
  };
  const hhmm = (t) => String(t).slice(0, 5);
  const text = (v) => { const s = String(v ?? "").trim(); return s === "" ? null : s; };

  function pick(pkg, selections) {
    if (!Array.isArray(selections)) return fail("invalid_selections");
    const ids = selections.map((s) => s?.course_id);
    if (selections.some((s) => !s || typeof s !== "object" || !Array.isArray(s.option_ids) || !pkg.courses.some((c) => c.id === s.course_id))) return fail("invalid_course");
    if (new Set(ids).size !== ids.length) return fail("invalid_selections");
    const out = []; let pp = 0; const all = [];
    for (const c of pkg.courses) {
      const chosen = selections.find((s) => s.course_id === c.id)?.option_ids ?? [];
      if (new Set(chosen).size !== chosen.length || chosen.some((x) => all.includes(x))) return fail("duplicate_option", { course_name: c.name });
      if (chosen.some((x) => !c.options.some((o) => o.id === x))) return fail("option_not_in_course", { course_name: c.name });
      if (chosen.length !== c.choose_count) return fail("course_selection_count", { course_name: c.name, required: c.choose_count, selected: chosen.length });
      all.push(...chosen);
      for (const o of c.options.filter((o) => chosen.includes(o.id))) { out.push({ course_id: c.id, option_id: o.id, course_name: c.name, option_name: o.name, surcharge_per_pax_cents: o.surcharge_per_pax_cents }); pp += o.surcharge_per_pax_cents; }
    }
    return { ok: true, selections: out, options_per_pax_cents: pp };
  }

  function evaluate(o, uid) {
    if (!o || typeof o !== "object" || Array.isArray(o)) return fail("invalid_request");
    const today = sgToday();
    const pkg = db.package_menus.find((p) => p.code === String(o.package_code ?? "").trim().toUpperCase() || p.id === o.package_id);
    if (!pkg) return fail("invalid_package");
    if (!/^[0-9]{1,5}$/.test(String(o.pax ?? ""))) return fail("invalid_pax");
    const pax = Number(o.pax);
    if (pax < pkg.min_pax) return fail("below_min_pax", { min_pax: pkg.min_pax });
    if (pkg.max_pax && pax > pkg.max_pax) return fail("above_max_pax", { max_pax: pkg.max_pax });
    if ((pax - pkg.min_pax) % pkg.pax_step !== 0) return fail("invalid_pax_step", { pax_step: pkg.pax_step });
    const p = pick(pkg, o.selections);
    if (!p.ok) return p;
    const date = o.event_date, serve = o.serve_time, coll = o.collection_time, next = Boolean(o.collection_next_day);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? "") || !/^\d{2}:\d{2}/.test(serve ?? "") || !/^\d{2}:\d{2}/.test(coll ?? "")) return fail("invalid_event");
    if (date < today) return fail("event_in_past");
    if (!next && hhmm(coll) <= hhmm(serve)) return fail("invalid_collection_time");
    const f = {};
    for (const [k, max] of [["event_type", 100], ["venue_name", 150], ["venue_address", 300], ["postal_code", 6], ["unit_number", 30], ["setup_other_request", 1000], ["access_notes", 1000], ["onsite_contact_name", 100], ["company_name", 200], ["company_uen", 20], ["billing_address", 300], ["po_number", 60], ["corporate_notes", 2000]]) {
      const v = text(o[k]); if ((v ?? "").length > max) return fail("invalid_field", { field: k }); f[k] = v;
    }
    const saved = o.saved_address_id || null;
    if (saved) {
      const a = db.customer_addresses.find((x) => x.id === saved && uid && myCustomerIds(uid).includes(x.customer_id));
      if (!a) return fail("invalid_address");
      f.venue_address = f.venue_address ?? a.address; f.postal_code = f.postal_code ?? a.postal_code; f.unit_number = f.unit_number ?? a.unit_number;
    }
    if (!f.venue_name || (f.venue_address ?? "").length < 5 || !/^[0-9]{6}$/.test(f.postal_code ?? "")) return fail("invalid_venue");
    let onsite = text(o.onsite_contact_mobile);
    if (onsite) { onsite = normPhone(onsite); if (!/^[3689][0-9]{7}$/.test(onsite ?? "")) return fail("invalid_field", { field: "onsite_contact_mobile" }); }
    if (!/^[0-9]{1,3}$/.test(String(o.extra_tables_requested ?? "0")) || !/^[0-9]{1,4}$/.test(String(o.extra_chairs_requested ?? "0"))) return fail("invalid_field", { field: "setup" });
    const lift = o.has_direct_lift ?? null; const dist = o.unloading_distance || "UNSURE";
    const difficult = Boolean(o.difficult_access), security = Boolean(o.security_check), pass = Boolean(o.pass_exchange), escort = Boolean(o.escort_required);
    const attention = lift === false || ["OVER_50M", "UNSURE"].includes(dist) || difficult || security || pass || escort;
    if (o.corporate_needs != null && !Array.isArray(o.corporate_needs)) return fail("invalid_corporate_needs");
    const needs = [...new Set(o.corporate_needs ?? [])].sort();
    if (!needs.every((n) => ["CREDIT_TERMS_30", "PURCHASE_ORDER", "E_INVOICING", "FORMAL_QUOTATION", "OTHER"].includes(n))) return fail("invalid_corporate_needs");
    const wd = workingDaysUntil(date, today); const lead = Math.round((Date.parse(date) - Date.parse(today)) / 864e5);
    const reasons = []; let priority = "STANDARD";
    if (needs.length) reasons.push("CORPORATE");
    if (wd < SET.urgent_working_days) { priority = "URGENT"; reasons.push("URGENT_LEAD_TIME"); }
    else if (lead < SET.preferred_lead_days) { priority = "CAPACITY_CHECK"; reasons.push("SHORT_LEAD_TIME"); }
    if (attention) reasons.push("LOGISTICS_ACCESS");
    const food = (pkg.base_price_per_pax_cents + p.options_per_pax_cents) * pax; const setup = setupFee(hhmm(coll), next);
    const t = totals(food, setup, 0, 0, GST_BP);
    return { ...f, ...t, ok: true, package_id: pkg.id, package_code: pkg.code, package_name: pkg.name, base_price_per_pax_cents: pkg.base_price_per_pax_cents, min_pax: pkg.min_pax, pax, selections: p.selections, options_per_pax_cents: p.options_per_pax_cents, price_per_pax_cents: pkg.base_price_per_pax_cents + p.options_per_pax_cents, food_subtotal_cents: food, setup_fee_cents: setup, gst_rate_bp: GST_BP, balance_due_on: addDays(date, -SET.balance_due_days_before), event_date: date, serve_time: hhmm(serve), collection_time: hhmm(coll), collection_next_day: next, saved_address_id: saved, onsite_contact_mobile: onsite, setup_type: o.setup_type || "STANDARD", extra_tables_requested: Number(o.extra_tables_requested ?? 0), extra_chairs_requested: Number(o.extra_chairs_requested ?? 0), has_direct_lift: lift, unloading_distance: dist, difficult_access: difficult, security_check: security, pass_exchange: pass, escort_required: escort, corporate_needs: needs, status: needs.length ? "CORPORATE_REVIEW" : "PENDING_REVIEW", review_priority: priority, review_reasons: reasons, logistics_attention: attention, working_days_until_event: wd, lead_days: lead };
  }

  const log = (uid, id, action, data) => db.audit_log.push({ id: randomUUID(), actor_user_id: uid ?? null, action: `catering_orders.${action}`, entity_type: "catering_orders", entity_id: id, before_data: null, after_data: data, created_at: now() });

  function view(o) {
    return {
      order_reference: o.order_reference, status: o.status, payment_status: o.payment_status, payment_terms: o.payment_terms, contact_name: o.contact_name, company_name: o.company_name, corporate_needs: o.corporate_needs, po_number: o.po_number, payment_due_on: o.payment_due_on,
      event_date: o.event_date, serve_time: hhmm(o.serve_time), collection_time: hhmm(o.collection_time), collection_next_day: o.collection_next_day, event_type: o.event_type, venue_name: o.venue_name, venue_address: o.venue_address, postal_code: o.postal_code, unit_number: o.unit_number,
      setup_type: o.setup_type, extra_tables_requested: o.extra_tables_requested, extra_chairs_requested: o.extra_chairs_requested, setup_other_request: o.setup_other_request, package_code: o.package_code, package_name: o.package_name, pax: o.pax, customer_notes: o.customer_notes, created_at: o.created_at,
      base_price_per_pax_cents: o.base_price_per_pax_cents, options_per_pax_cents: o.options_per_pax_cents, price_per_pax_cents: o.price_per_pax_cents, food_subtotal_cents: o.food_subtotal_cents, setup_fee_cents: o.setup_fee_cents, adjustments_cents: o.adjustments_cents, gst_rate_bp: o.gst_rate_bp, gst_cents: o.gst_cents, total_cents: o.total_cents, deposit_due_cents: o.deposit_due_cents,
      balance_after_deposit_cents: o.total_cents - o.deposit_due_cents, paid_cents: o.paid_cents, balance_due_on: o.balance_due_on, price_is_final: o.price_locked_at != null, cancelled_at: o.cancelled_at, cancellation_outcome: o.cancellation_outcome, cancellation_amount_payable_cents: o.cancellation_amount_payable_cents,
      selections: db.catering_order_selections.filter((s) => s.order_id === o.id).sort((a, b) => a.position - b.position).map((s) => ({ course_name: s.course_name, option_name: s.option_name, surcharge_per_pax_cents: s.surcharge_per_pax_cents })),
      adjustments: db.catering_order_adjustments.filter((a) => a.order_id === o.id && !a.voided_at).map((a) => ({ label: a.label, amount_cents: a.amount_cents, gst_applicable: a.gst_applicable })),
    };
  }

  const byId = (id) => { const o = db.catering_orders.find((x) => x.id === id); if (!o) throw pgErr("Catering order not found"); return o; };
  let action = null;
  const touch = (o, patch, act) => { Object.assign(o, patch, { updated_at: now() }); };

  function recalc(id) {
    const o = byId(id);
    const opt = db.catering_order_selections.filter((s) => s.order_id === id).reduce((n, s) => n + s.surcharge_per_pax_cents, 0);
    const adj = db.catering_order_adjustments.filter((a) => a.order_id === id && !a.voided_at);
    const tax = adj.filter((a) => a.gst_applicable).reduce((n, a) => n + a.amount_cents, 0);
    const non = adj.filter((a) => !a.gst_applicable).reduce((n, a) => n + a.amount_cents, 0);
    const food = (o.base_price_per_pax_cents + opt) * o.pax;
    if (food + o.setup_fee_cents + tax < 0) throw pgErr("Adjustments cannot take the order below zero");
    const t = totals(food, o.setup_fee_cents, tax, non, o.gst_rate_bp);
    if (t.total_cents < 0) throw pgErr("Adjustments cannot take the order below zero");
    const pay = t.total_cents > 0 && o.paid_cents >= t.total_cents ? "PAID_IN_FULL" : o.payment_terms === "CREDIT_TERMS" ? "ON_TERMS" : o.paid_cents > 0 && o.paid_cents >= t.deposit_due_cents ? "DEPOSIT_PAID" : ["AWAITING_DEPOSIT", "CONFIRMED", "COMPLETED"].includes(o.status) ? "DEPOSIT_DUE" : "NOT_DUE";
    touch(o, { options_per_pax_cents: opt, price_per_pax_cents: o.base_price_per_pax_cents + opt, food_subtotal_cents: food, ...t, balance_due_on: addDays(o.event_date, -SET.balance_due_days_before), payment_status: pay, payment_attention: o.status === "CONFIRMED" && o.payment_terms === "DEPOSIT_50" && o.paid_cents < t.deposit_due_cents, invoice_needs_update: o.invoice_needs_update || (o.invoice_recorded_at != null && o.total_cents !== t.total_cents) });
    return o;
  }

  const MOVES = { PENDING_REVIEW: ["AWAITING_CUSTOMER", "AWAITING_DEPOSIT", "DECLINED", "CANCELLED"], CORPORATE_REVIEW: ["AWAITING_CUSTOMER", "AWAITING_DEPOSIT", "CONFIRMED", "DECLINED", "CANCELLED"], AWAITING_CUSTOMER: ["PENDING_REVIEW", "CORPORATE_REVIEW", "AWAITING_DEPOSIT", "CONFIRMED", "DECLINED", "CANCELLED"], AWAITING_DEPOSIT: ["PENDING_REVIEW", "CORPORATE_REVIEW", "CONFIRMED", "DECLINED", "CANCELLED"], CONFIRMED: ["COMPLETED", "CANCELLED"] };
  function transition(uid, id, to, act, note) {
    const o = byId(id); const from = o.status;
    if (!(MOVES[from] ?? []).includes(to)) throw pgErr(`This catering order cannot move from ${from} to ${to}`);
    touch(o, { status: to }); log(uid, id, act, { from_status: from, to_status: to, note: text(note) });
    return o;
  }
  function cancel(uid, id, byCustomer, reason, act) {
    const o = byId(id); let outcome = "NOTHING_PAYABLE", amount = 0;
    if (o.status === "CONFIRMED") {
      const hours = (Date.parse(`${o.event_date}T${hhmm(o.serve_time)}:00+08:00`) - Date.now()) / 36e5;
      if (hours >= SET.cancel_full_charge_hours) { outcome = "HALF_PAYABLE"; amount = Math.floor((o.total_cents * SET.cancel_after_confirm_bp + 5000) / 10000); }
      else { outcome = "FULL_PAYABLE"; amount = o.total_cents; }
    }
    transition(uid, id, "CANCELLED", act, reason);
    touch(o, { cancelled_at: now(), cancelled_by_customer: byCustomer, cancellation_reason: text(reason), cancellation_outcome: outcome, cancellation_amount_payable_cents: amount });
    return recalc(id);
  }

  let n = 0;
  const newRef = () => { const a = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; let r; do { r = "PU3C-"; for (let i = 0; i < 8; i++) r += a[Math.floor(Math.random() * a.length)]; } while (db.catering_orders.some((x) => x.order_reference === r)); return r; };

  function create(order, requestId, uid) {
    if (!order || typeof order !== "object") return { created: false, reason: "invalid_request" };
    let cust = null;
    if (uid) { const a = db.customer_accounts.find((x) => x.user_id === uid); if (a) cust = db.customers.find((c) => c.id === a.customer_id); }
    const notes = text(order.customer_notes);
    const name = (text(order.contact_name) ?? cust?.full_name ?? "").trim();
    const email = (text(order.contact_email) ?? cust?.email ?? "").trim().toLowerCase();
    const mobile = normPhone(text(order.contact_mobile) ?? cust?.phone ?? "");
    if (name.length < 1 || name.length > 100 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !/^[3689][0-9]{7}$/.test(mobile ?? "") || (notes ?? "").length > 2000) return { created: false, reason: "invalid_contact" };
    if (requestId) {
      const ex = db.catering_orders.find((x) => x.client_request_id === requestId);
      if (ex) return ex.contact_email === email && ex.contact_mobile === mobile ? { created: false, duplicate: true, order: view(ex) } : { created: false, reason: "duplicate_request" };
    }
    const ev = evaluate(order, uid);
    if (!ev.ok) { const { ok, ...rest } = ev; return { created: false, ...rest }; }
    const { selections, ok, working_days_until_event, lead_days, ...cols } = ev;
    const row = { id: randomUUID(), order_reference: newRef(), client_request_id: requestId ?? null, customer_id: cust?.id ?? null, created_by: uid ?? null, contact_name: name, contact_email: email, contact_mobile: mobile, customer_notes: notes, payment_status: "NOT_DUE", payment_terms: "DEPOSIT_50", payment_attention: false, paid_cents: 0, invoice_needs_update: false, cancelled_by_customer: false, cancellation_amount_payable_cents: 0, cancelled_at: null, cancellation_outcome: null, cancellation_reason: null, internal_notes: null, quote_reference: null, signed_approval_received_at: null, delivery_order_signed_at: null, payment_due_on: null, price_locked_at: null, xero_invoice_number: null, xero_invoice_total_cents: null, invoice_recorded_at: null, payment_last_reconciled_at: null, payment_last_method: null, payment_last_reference: null, payment_last_note: null, decline_reason: null, setup_other_request: null, created_at: now(), updated_at: now(), ...cols };
    row.company_uen = cols.company_uen ?? null;
    db.catering_orders.push(row);
    selections.forEach((s, i) => db.catering_order_selections.push({ id: randomUUID(), order_id: row.id, position: i + 1, ...s }));
    log(uid, row.id, "created", { status: row.status });
    log(uid, row.id, "review_routed", { status: row.status, review_priority: row.review_priority, review_reasons: row.review_reasons, total_cents: row.total_cents });
    return { created: true, order: view(row) };
  }

  const manage = (uid) => { if (!uid || !hasPerm(uid, "catering.manage")) throw pgErr("Not allowed to manage catering", "42501"); return uid; };
  const reasonOk = (r, msg = "A reason is required") => { const t = text(r); if (!t) throw pgErr(msg); return t; };
  const closed = (o) => ["COMPLETED", "DECLINED", "CANCELLED"].includes(o.status);
  const ALLOWED = ["pax", "event_date", "serve_time", "collection_time", "collection_next_day", "event_type", "venue_name", "venue_address", "postal_code", "unit_number", "setup_type", "extra_tables_requested", "extra_chairs_requested", "setup_other_request", "has_direct_lift", "unloading_distance", "difficult_access", "security_check", "pass_exchange", "escort_required", "access_notes", "contact_name", "contact_email", "contact_mobile", "onsite_contact_name", "onsite_contact_mobile", "internal_notes", "company_name", "corporate_needs", "company_uen", "billing_address", "po_number", "corporate_notes", "quote_reference", "signed_approval_received_at", "delivery_order_signed_at", "payment_due_on"];

  function rpc(name, a, uid) {
    switch (name) {
      case "get_catering_packages":
        return { pricing: { gst_rate_bp: GST_BP, setup_fee_standard_cents: SET.setup_fee_standard_cents, setup_fee_late_cents: SET.setup_fee_late_cents, setup_late_from_minutes: SET.setup_late_from_minutes, deposit_bp: SET.deposit_bp, balance_due_days_before: SET.balance_due_days_before, preferred_lead_days: SET.preferred_lead_days, urgent_working_days: SET.urgent_working_days }, packages: db.package_menus.map((p) => ({ id: p.id, code: p.code, name: p.name, course_label: p.course_label, base_price_per_pax_cents: p.base_price_per_pax_cents, min_pax: p.min_pax, pax_step: p.pax_step, max_pax: p.max_pax, courses: p.courses })) };
      case "quote_catering_order": { const e = evaluate(a._order, uid); return e; }
      case "create_catering_order": return create(a._order, a._request_id ?? null, uid);
      case "get_my_catering_orders": {
        if (!uid) throw pgErr("Not signed in", "42501");
        const mine = myCustomerIds(uid);
        return db.catering_orders.filter((o) => mine.includes(o.customer_id)).sort((x, y) => (x.created_at < y.created_at ? 1 : -1)).map(view);
      }
      case "lookup_catering_order": {
        const o = db.catering_orders.find((x) => x.order_reference === String(a._reference ?? "").trim().toUpperCase() && String(a._mobile ?? "").trim() && String(a._email ?? "").trim() && x.contact_mobile === normPhone(a._mobile) && x.contact_email === String(a._email).trim().toLowerCase());
        return o ? view(o) : null;
      }
      case "customer_cancel_catering_order": {
        const mine = uid ? myCustomerIds(uid) : [];
        const o = db.catering_orders.find((x) => x.order_reference === String(a._reference ?? "").trim().toUpperCase() && ((uid && mine.includes(x.customer_id)) || (String(a._mobile ?? "").trim() && String(a._email ?? "").trim() && x.contact_mobile === normPhone(a._mobile) && x.contact_email === String(a._email).trim().toLowerCase())));
        if (!o || !["PENDING_REVIEW", "CORPORATE_REVIEW", "AWAITING_CUSTOMER", "AWAITING_DEPOSIT"].includes(o.status)) throw pgErr("Order not found or cannot be cancelled");
        return view(cancel(uid, o.id, true, a._reason, "cancelled_by_customer"));
      }
      case "staff_update_catering_order": {
        manage(uid); const o = byId(a._order_id); reasonOk(a._reason);
        const ch = a._changes;
        if (!ch || typeof ch !== "object" || !Object.keys(ch).length) throw pgErr("Nothing to change");
        if (Object.keys(ch).some((k) => k !== "selections" && !ALLOWED.includes(k))) throw pgErr("That field cannot be changed here");
        if (closed(o)) throw pgErr("A closed catering order cannot be changed");
        if (ch.selections !== undefined) {
          const pkg = db.package_menus.find((p) => p.id === o.package_id);
          const p = pick(pkg, ch.selections);
          if (!p.ok) throw pgErr("Those menu choices are not valid: " + (p.reason ?? p.error ?? p.code ?? "check each course"));
          db.catering_order_selections = db.catering_order_selections.filter((s) => s.order_id !== o.id);
          p.selections.forEach((s, i) => db.catering_order_selections.push({ id: randomUUID(), order_id: o.id, position: i + 1, ...s }));
        }
        delete ch.selections;
        const n2 = { ...o, ...ch };
        n2.contact_email = String(n2.contact_email).trim().toLowerCase(); n2.contact_mobile = normPhone(n2.contact_mobile);
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(n2.contact_email) || !/^[3689][0-9]{7}$/.test(n2.contact_mobile ?? "") || !String(n2.contact_name ?? "").trim()) throw pgErr("Contact details are not valid");
        if (n2.event_date !== o.event_date && n2.event_date < sgToday()) throw pgErr("The event date cannot be in the past");
        n2.serve_time = hhmm(n2.serve_time); n2.collection_time = hhmm(n2.collection_time);
        if (!n2.collection_next_day && n2.collection_time <= n2.serve_time) throw pgErr("Collection must be after the serving time");
        if (n2.pax !== o.pax) {
          const pkg = db.package_menus.find((p) => p.id === o.package_id);
          if (n2.pax < o.min_pax || (pkg?.max_pax && n2.pax > pkg.max_pax) || (n2.pax - o.min_pax) % (pkg?.pax_step ?? 1) !== 0) throw pgErr("That number of pax is not allowed for this package");
          if (o.status === "CONFIRMED") {
            if (n2.pax < o.pax) throw pgErr("Pax cannot be reduced after confirmation");
            if (workingDaysUntil(n2.event_date, sgToday()) < SET.pax_increase_min_working_days) throw pgErr("Pax can no longer be increased this close to the event");
          }
        }
        if (n2.collection_time !== o.collection_time || n2.collection_next_day !== o.collection_next_day) n2.setup_fee_cents = setupFee(n2.collection_time, n2.collection_next_day);
        n2.logistics_attention = n2.has_direct_lift === false || ["OVER_50M", "UNSURE"].includes(n2.unloading_distance) || n2.difficult_access || n2.security_check || n2.pass_exchange || n2.escort_required;
        touch(o, n2); log(uid, o.id, "staff_update_reason", { reason: a._reason.trim(), fields: Object.keys(ch) });
        return { ...recalc(o.id) };
      }
      case "staff_add_catering_adjustment": {
        const actor = manage(uid); const o = byId(a._order_id);
        if (closed(o)) throw pgErr("A closed catering order cannot be changed");
        if (!text(a._label) || !text(a._internal_reason)) throw pgErr("A label and an internal reason are required");
        const c = a._amount_cents;
        if (!c || (a._kind === "DISCOUNT" && c > 0) || (["EXTRA_TABLES", "EXTRA_CHAIRS", "ACCESS_SURCHARGE"].includes(a._kind) && c < 0)) throw pgErr("The amount is not valid for this kind of adjustment");
        db.catering_order_adjustments.push({ id: randomUUID(), order_id: o.id, kind: a._kind, label: a._label.trim(), amount_cents: c, gst_applicable: a._gst_applicable ?? true, internal_reason: a._internal_reason.trim(), created_by: actor, created_at: now(), voided_at: null, voided_by: null, void_reason: null });
        log(uid, o.id, "adjustment_added", { label: a._label });
        return { ...recalc(o.id) };
      }
      case "staff_void_catering_adjustment": {
        const actor = manage(uid); reasonOk(a._reason);
        const adj = db.catering_order_adjustments.find((x) => x.id === a._adjustment_id); if (!adj) throw pgErr("Adjustment not found");
        const o = byId(adj.order_id); if (closed(o)) throw pgErr("A closed catering order cannot be changed");
        if (adj.voided_at) throw pgErr("Adjustment is already voided");
        Object.assign(adj, { voided_at: now(), voided_by: actor, void_reason: a._reason.trim() });
        log(uid, o.id, "adjustment_voided", { reason: a._reason });
        return { ...recalc(o.id) };
      }
      case "staff_request_catering_details": { manage(uid); reasonOk(a._note, "A note is required"); transition(uid, a._order_id, "AWAITING_CUSTOMER", "details_requested", a._note); return { ...recalc(a._order_id) }; }
      case "staff_return_catering_to_review": {
        manage(uid); const o = byId(a._order_id);
        transition(uid, o.id, o.corporate_needs.length ? "CORPORATE_REVIEW" : "PENDING_REVIEW", "returned_to_review", a._note);
        touch(o, { price_locked_at: null }); return { ...recalc(o.id) };
      }
      case "staff_approve_catering_order": {
        manage(uid); const o = byId(a._order_id);
        transition(uid, o.id, "AWAITING_DEPOSIT", "approved", a._note);
        const late = sgToday() > o.balance_due_on;
        touch(o, { payment_terms: "DEPOSIT_50", price_locked_at: now(), ...(late ? { review_priority: "URGENT" } : {}) });
        recalc(o.id);
        if (o.paid_cents > 0 && o.paid_cents >= o.deposit_due_cents) { transition(uid, o.id, "CONFIRMED", "confirmed_by_deposit"); recalc(o.id); }
        return { ...o };
      }
      case "staff_record_catering_invoice": {
        manage(uid); const o = byId(a._order_id);
        if (!text(a._invoice_number) || a._invoice_total_cents == null || a._invoice_total_cents < 0) throw pgErr("An invoice number and total are required");
        if (o.status === "DECLINED") throw pgErr("A declined catering order cannot be invoiced");
        log(uid, o.id, o.invoice_recorded_at ? "invoice_updated" : "invoice_recorded", { invoice: a._invoice_number });
        touch(o, { xero_invoice_number: a._invoice_number.trim(), xero_invoice_total_cents: a._invoice_total_cents, invoice_recorded_at: now(), invoice_needs_update: false });
        return { ...recalc(o.id) };
      }
      case "staff_confirm_corporate_catering": {
        manage(uid); const o = byId(a._order_id);
        if (!o.corporate_needs.length) throw pgErr("Only a corporate request can be confirmed on credit terms");
        if (!a._payment_due_on) throw pgErr("A payment due date is required");
        transition(uid, o.id, "CONFIRMED", "corporate_confirmed", a._note);
        touch(o, { payment_terms: "CREDIT_TERMS", payment_due_on: a._payment_due_on, signed_approval_received_at: a._signed_approval_received_at ?? o.signed_approval_received_at ?? now(), price_locked_at: o.price_locked_at ?? now() });
        return { ...recalc(o.id) };
      }
      case "staff_reconcile_catering_paid_total": {
        manage(uid); const o = byId(a._order_id);
        if (a._paid_cents == null || a._paid_cents < 0) throw pgErr("The amount received is not valid");
        if (["PENDING_REVIEW", "CORPORATE_REVIEW", "AWAITING_CUSTOMER", "DECLINED"].includes(o.status)) throw pgErr("Payment can be recorded only after the order is approved");
        log(uid, o.id, "payment_reconciled", { paid_cents: a._paid_cents });
        touch(o, { paid_cents: a._paid_cents, payment_last_reconciled_at: now(), payment_last_method: text(a._method), payment_last_reference: text(a._reference), payment_last_note: text(a._note) });
        recalc(o.id);
        if (o.status === "AWAITING_DEPOSIT" && o.paid_cents > 0 && o.paid_cents >= o.deposit_due_cents) { transition(uid, o.id, "CONFIRMED", "confirmed_by_deposit"); recalc(o.id); }
        return { ...o };
      }
      case "staff_complete_catering_order": {
        manage(uid); const o = byId(a._order_id);
        if (o.event_date > sgToday()) throw pgErr("A catering order cannot be completed before its event date");
        transition(uid, o.id, "COMPLETED", "completed", a._note);
        if (a._delivery_order_signed_at) touch(o, { delivery_order_signed_at: a._delivery_order_signed_at });
        return { ...recalc(o.id) };
      }
      case "staff_decline_catering_order": { manage(uid); const r = reasonOk(a._reason); transition(uid, a._order_id, "DECLINED", "declined", r); touch(byId(a._order_id), { decline_reason: r }); return { ...recalc(a._order_id) }; }
      case "staff_cancel_catering_order": { manage(uid); reasonOk(a._reason); return { ...cancel(uid, a._order_id, false, a._reason, "cancelled_by_staff") }; }
      default: return undefined;
    }
  }

  const canStaff = (uid) => hasPerm(uid, "catering.read") || hasPerm(uid, "catering.manage");
  const canRead = { catering_orders: canStaff, catering_order_selections: canStaff, catering_order_adjustments: canStaff };

  return {
    rpc, canRead, create, byId, recalc,
    seed: (order, uid, set) => {
      const r = create(order, randomUUID(), uid);
      if (!r.created) return r;
      const o = db.catering_orders.find((x) => x.order_reference === r.order.order_reference);
      if (set) { Object.assign(o, set); recalc(o.id); }
      return { created: true, id: o.id, reference: o.order_reference };
    },
    packages: db.package_menus,
  };
}
