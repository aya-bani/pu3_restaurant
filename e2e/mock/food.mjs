// Stage 3A Delivery + Takeaway stand-in for the mock backend. Mirrors migrations 0008 + 0009
// (food_order_evaluate, food_order_place, food_order_customer_view, food_order_cancel,
// food_order_after_review, the customer functions and the staff_* functions) closely enough
// to drive the real app end to end. Mock data only; nothing here talks to Lovable.
import { randomUUID } from "node:crypto";

export function installFood(ctx) {
  const { db, hasPerm, myCustomerIds, normPhone, pgErr, sgToday, addDays, now } = ctx;

  const SETTINGS = {
    gst_rate_bp: 900, delivery_fee_standard_cents: 1200, delivery_fee_specific_time_cents: 1900,
    delivery_fee_holiday_surcharge_cents: 200, max_advance_days: 60, same_day_cutoff_morning_minutes: 540,
    same_day_cutoff_afternoon_minutes: 840, same_day_early_group_until_minutes: 840, morning_ends_minutes: 720,
    takeaway_time_step_minutes: 15, cancellation_refund_notice_hours: 24,
  };
  const S = (k) => SETTINGS[k];

  Object.assign(db, {
    menu_categories: [], menu_items: [], menu_modifier_groups: [], menu_modifier_options: [],
    delivery_windows: [], delivery_date_flags: [], delivery_restricted_locations: [], food_order_settings: [],
    food_orders: [], food_order_items: [], food_order_delivery_details: [], food_order_delivery_charges: [],
    food_order_status_history: [],
  });
  for (const [key, value_int] of Object.entries(SETTINGS)) db.food_order_settings.push({ key, value_int });

  // Clock for the food rules only: a fixed Singapore time of day on the real "today", so the
  // cutoff tests don't depend on when they run.
  let fixedSgTime = null; // "HH:MM" or null for real time
  const nowMs = () => {
    if (!fixedSgTime) return Date.now();
    return Date.parse(`${sgToday()}T${fixedSgTime}:00+08:00`);
  };
  const sgParts = (ms) => {
    const f = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Singapore", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(ms));
    const [h, m] = f.split(":").map(Number);
    return { date: sgToday(ms), minutes: h * 60 + m };
  };
  const toMin = (t) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
  const isoDow = (date) => { const d = new Date(`${date}T00:00:00Z`).getUTCDay(); return d === 0 ? 7 : d; };
  const at = (date, time) => Date.parse(`${date}T${time.slice(0, 5)}:00+08:00`);

  // ---------- seed ----------
  const W = (start, end, excl, order) => ({ id: randomUUID(), start_time: start, end_time: end, excluded_isodow: excl, display_order: order, is_active: true });
  db.delivery_windows.push(W("11:00", "12:00", [], 1), W("12:00", "13:00", [5], 2), W("13:00", "14:00", [5], 3), W("16:00", "17:00", [], 4), W("17:00", "18:00", [], 5), W("18:00", "19:00", [], 6));

  function seedMenu() {
    const cat = (name, order, description = null) => { const c = { id: randomUUID(), name, description, display_order: order, is_active: true }; db.menu_categories.push(c); return c; };
    const item = (c, name, price, extra = {}) => { const i = { id: randomUUID(), category_id: c.id, name, description: null, base_price_cents: price, gst_applicable: true, is_available: true, is_active: true, minimum_quantity: 1, display_order: db.menu_items.length, ...extra }; db.menu_items.push(i); return i; };
    const group = (i, name, min, max, opts) => {
      const g = { id: randomUUID(), menu_item_id: i.id, name, min_select: min, max_select: max, display_order: db.menu_modifier_groups.length, is_active: true };
      db.menu_modifier_groups.push(g);
      opts.forEach(([n, d], k) => db.menu_modifier_options.push({ id: randomUUID(), group_id: g.id, name: n, price_delta_cents: d, display_order: k, is_active: true }));
    };
    const mains = cat("Mains", 1, "Rice and noodle plates");
    const nasi = item(mains, "Nasi Lemak", 1200, { description: "Coconut rice, sambal, anchovies, peanuts and egg" });
    group(nasi, "Protein", 1, 1, [["Fried chicken", 0], ["Beef rendang", 200]]);
    group(nasi, "Add-ons", 0, 2, [["Extra egg", 100], ["Extra sambal", 50]]);
    item(mains, "Mee Goreng", 1000, { description: "Wok-fried yellow noodles" });
    const drinks = cat("Drinks", 2);
    item(drinks, "Teh Tarik", 350);
    item(drinks, "Bandung", 300, { is_available: false });
    const sets = cat("Sets", 3, "For groups");
    const veg = item(sets, "Vegetarian Set Meal", 800, { description: "Rice with three vegetable dishes", minimum_quantity: 10 });
    group(veg, "Rice", 1, 1, [["White rice", 0], ["Brown rice", 50]]);
    const ambeng = item(sets, "Ambeng Royal - 2 Pax", 5000);
    group(ambeng, "No Beef Option", 0, 1, [["Change to Sambal Sotong and Sambal Telur", 0]]);
    const fish = item(sets, "Fish Ambeng", 4500);
    group(fish, "Fish", 1, 1, [["Fried Fish", 0], ["Fish Belado", 0]]);
    const bento = item(sets, "Executive Bento", 1500);
    group(bento, "Main Choice", 1, 1, [["Ayam Masak Merah", 0], ["Beef Rendang", 0]]);
    group(bento, "Side Choice", 1, 1, [["Sayur Lodeh", 0], ["Begedil", 0]]);
  }
  function clearMenu() {
    for (const t of ["menu_categories", "menu_items", "menu_modifier_groups", "menu_modifier_options"]) db[t].length = 0;
  }
  seedMenu();
  db.delivery_restricted_locations.push({ id: randomUUID(), match_type: "POSTCODE", match_value: "018956", range_end: null, reason: "Marina Bay Sands: loading-bay pass and security escort", is_active: true, created_at: now() });
  db.delivery_restricted_locations.push({ id: randomUUID(), match_type: "KEYWORD", match_value: "Jewel Changi", range_end: null, reason: "Jewel Changi Airport: restricted access", is_active: true, created_at: now() });
  const firstOfDow = (dow, from) => { let d = addDays(sgToday(), from); while (isoDow(d) !== dow) d = addDays(d, 1); return d; };
  const eveDate = firstOfDow(3, 7); // a Wednesday at least a week out
  db.delivery_date_flags.push({ id: randomUUID(), flag_date: eveDate, flag_type: "EVE_OF_PUBLIC_HOLIDAY", is_active: true });
  db.delivery_date_flags.push({ id: randomUUID(), flag_date: addDays(eveDate, 1), flag_type: "PUBLIC_HOLIDAY", is_active: true });

  // ---------- evaluate (0008 + 0009) ----------
  const fail = (reason) => ({ ok: false, reason });
  const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  function evaluate(order, uid, isPublic) {
    if (!order || typeof order !== "object" || Array.isArray(order)) return fail("invalid_request");
    const type = order.order_type; const date = order.fulfilment_date;
    if (!["DELIVERY", "TAKEAWAY"].includes(type) || !/^\d{4}-\d{2}-\d{2}$/.test(date ?? "")) return fail("invalid_request");
    const sg = sgParts(nowMs()); const today = sg.date;
    let time; let specific = false; let win = null;
    if (type === "TAKEAWAY") {
      if (!order.pickup_time) return fail("pickup_time_required");
      if (!/^\d{2}:\d{2}(:00)?$/.test(order.pickup_time)) return fail("invalid_request");
      time = order.pickup_time.slice(0, 5);
      if (toMin(time) % S("takeaway_time_step_minutes") !== 0) return fail("invalid_pickup_time");
    } else if (order.specific_time) {
      if (order.delivery_window_id) return fail("invalid_request");
      if (!/^\d{2}:\d{2}/.test(order.specific_time)) return fail("invalid_request");
      specific = true; time = order.specific_time.slice(0, 5);
    } else {
      if (!order.delivery_window_id) return fail("delivery_time_required");
      if (!uuidRe.test(order.delivery_window_id)) return fail("invalid_request");
      win = db.delivery_windows.find((w) => w.id === order.delivery_window_id && w.is_active);
      if (!win) return fail("invalid_delivery_window");
      if (win.excluded_isodow.includes(isoDow(date))) return fail("delivery_window_unavailable");
      time = win.start_time;
    }
    if (date < today) return fail("date_in_past");
    if (date > addDays(today, S("max_advance_days"))) return fail("too_far_ahead");
    if (isPublic && date === today) {
      const cutoff = toMin(time) <= S("same_day_early_group_until_minutes") ? S("same_day_cutoff_morning_minutes") : S("same_day_cutoff_afternoon_minutes");
      if (sg.minutes >= cutoff) return fail("same_day_cutoff_passed");
      if (toMin(time) <= sg.minutes) return fail("time_in_past");
    }
    let delivery = null; let fee = 0; let rule = null;
    if (type === "DELIVERY") {
      let address, postal, unit, instr, saved = order.saved_address_id || null;
      if (saved) {
        const a = db.customer_addresses.find((x) => x.id === saved && uid && myCustomerIds(uid).includes(x.customer_id));
        if (!a) return fail("invalid_address");
        address = a.address; postal = a.postal_code; unit = a.unit_number;
        instr = (order.delivery_instructions ?? "").trim() || a.delivery_instructions;
      } else { address = order.delivery_address; postal = order.postal_code; unit = order.unit_number; instr = order.delivery_instructions; }
      address = String(address ?? "").trim(); postal = String(postal ?? "").replace(/[^0-9]/g, "");
      unit = String(unit ?? "").trim() || null; instr = String(instr ?? "").trim() || null;
      if (address.length < 5 || address.length > 300 || !/^\d{6}$/.test(postal) || (unit ?? "").length > 30 || (instr ?? "").length > 500) return fail("invalid_address");
      const flag = db.delivery_date_flags.find((f) => f.flag_date === date && f.is_active)?.flag_type ?? null;
      const base = specific ? S("delivery_fee_specific_time_cents") : S("delivery_fee_standard_cents");
      const surcharge = flag ? S("delivery_fee_holiday_surcharge_cents") : 0;
      fee = base + surcharge;
      const hay = `${address} ${unit ?? ""} ${instr ?? ""}`.replace(/\s+/g, " ").toLowerCase();
      rule = db.delivery_restricted_locations.filter((l) => l.is_active && (
        (l.match_type === "POSTCODE" && postal === l.match_value) ||
        (l.match_type === "POSTCODE_PREFIX" && postal.startsWith(l.match_value)) ||
        (l.match_type === "POSTCODE_RANGE" && postal >= l.match_value && postal <= l.range_end) ||
        (["BUILDING_NAME", "KEYWORD"].includes(l.match_type) && hay.includes(l.match_value.replace(/\s+/g, " ").toLowerCase()))
      )).sort((a, b) => (a.created_at < b.created_at ? -1 : 1))[0] ?? null;
      delivery = { delivery_address: address, postal_code: postal, unit_number: unit, delivery_instructions: instr, saved_address_id: saved, delivery_window_id: win?.id ?? null, window_start: win?.start_time ?? null, window_end: win?.end_time ?? null, is_specific_time: specific, requested_time: specific ? time : null, date_flag: flag, fee_breakdown: { base_cents: base, basis: specific ? "SPECIFIC_TIME" : "STANDARD", holiday_surcharge_cents: surcharge, date_flag: flag }, restricted: rule != null, restricted_rule_id: rule?.id ?? null, restricted_reason: rule?.reason ?? null };
    }
    const items = order.items;
    if (!Array.isArray(items) || items.length < 1 || items.length > 50) return fail("invalid_items");
    const lines = []; let subtotal = 0; let taxable = 0;
    for (const it of items) {
      const qty = it.quantity;
      if (!Number.isInteger(qty) || qty < 1 || qty > 99 || String(it.notes ?? "").length > 300) return fail("invalid_items");
      const mi = db.menu_items.find((m) => m.id === it.menu_item_id && m.is_active && m.is_available);
      const cat = mi && db.menu_categories.find((c) => c.id === mi.category_id && c.is_active);
      if (!mi || !cat) return fail("item_unavailable");
      const ids = [...new Set(it.option_ids ?? [])];
      const groups = db.menu_modifier_groups.filter((g) => g.menu_item_id === mi.id && g.is_active);
      const opts = db.menu_modifier_options.filter((o) => ids.includes(o.id) && o.is_active && groups.some((g) => g.id === o.group_id));
      const optTotal = opts.reduce((s, o) => s + o.price_delta_cents, 0);
      if (opts.length !== ids.length || mi.base_price_cents + optTotal < 0 || groups.some((g) => { const n = opts.filter((o) => o.group_id === g.id).length; return n < g.min_select || n > g.max_select; })) return fail("invalid_item_options");
      const line = (mi.base_price_cents + optTotal) * qty;
      subtotal += line; if (mi.gst_applicable) taxable += line;
      lines.push({ menu_item_id: mi.id, item_name: mi.name, category_name: cat.name, unit_price_cents: mi.base_price_cents, modifiers: opts.map((o) => ({ option_id: o.id, group: groups.find((g) => g.id === o.group_id).name, name: o.name, price_delta_cents: o.price_delta_cents })), modifiers_total_cents: optTotal, quantity: qty, gst_applicable: mi.gst_applicable, line_total_cents: line, notes: String(it.notes ?? "").trim() || null });
    }
    // 0010: an item's minimum counts all its lines together, whatever their options.
    const totals = new Map();
    for (const l of lines) totals.set(l.menu_item_id, (totals.get(l.menu_item_id) ?? 0) + l.quantity);
    const below = [...totals].map(([id, qty]) => { const mi = db.menu_items.find((m) => m.id === id); return { menu_item_id: id, item_name: mi.name, minimum_quantity: mi.minimum_quantity ?? 1, quantity: qty }; })
      .filter((b) => b.quantity < b.minimum_quantity).sort((a, b) => a.item_name.localeCompare(b.item_name) || a.menu_item_id.localeCompare(b.menu_item_id));
    if (below.length) return { ok: false, reason: "below_minimum_quantity", below_minimum_items: below };
    const gst = Math.round(((taxable + fee) * S("gst_rate_bp")) / 10000);
    const status = rule ? "PENDING_REVIEW" : specific ? "PENDING_REVIEW" : "AWAITING_PAYMENT";
    const reason = rule ? "DELIVERY_QUOTE_REQUIRED" : specific ? "SPECIFIC_TIME_REQUEST" : null;
    return { ok: true, order_type: type, fulfilment_date: date, fulfilment_time: time, status, review_reason: reason, payment_required_now: status === "AWAITING_PAYMENT", total_is_final: rule == null, subtotal_cents: subtotal, delivery_fee_cents: fee, extra_delivery_fee_cents: 0, gst_rate_bp: S("gst_rate_bp"), gst_cents: gst, total_cents: subtotal + fee + gst, items: lines, delivery };
  }

  // ---------- audit / log ----------
  let action = null;
  function foodAudit(uid, op, before, after) {
    const row = after ?? before;
    db.audit_log.push({ id: randomUUID(), actor_user_id: uid ?? null, action: `food_orders.${action ?? op}`, entity_type: "food_orders", entity_id: row.id, before_data: before, after_data: after, created_at: now() });
  }
  const foodLog = (uid, orderId, act, data) => db.audit_log.push({ id: randomUUID(), actor_user_id: uid ?? null, action: `food_orders.${act}`, entity_type: "food_orders", entity_id: orderId, before_data: null, after_data: data, created_at: now() });
  function update(uid, o, set) { const before = { ...o }; Object.assign(o, set, { updated_at: now() }); foodAudit(uid, "updated", before, { ...o }); return o; }

  const details = (id) => db.food_order_delivery_details.find((d) => d.order_id === id) ?? null;
  function view(o) {
    const d = details(o.id);
    return {
      order_reference: o.order_reference, order_type: o.order_type, status: o.status,
      review_reason: o.status === "PENDING_REVIEW" ? o.review_reason : null,
      fulfilment_date: o.fulfilment_date, fulfilment_time: o.fulfilment_time.slice(0, 5), guest_name: o.guest_name,
      subtotal_cents: o.subtotal_cents, delivery_fee_cents: o.delivery_fee_cents, extra_delivery_fee_cents: o.extra_delivery_fee_cents,
      gst_rate_bp: o.gst_rate_bp, gst_cents: o.gst_cents, total_cents: o.total_cents,
      total_is_final: !(o.status === "PENDING_REVIEW" && d?.restricted_status === "PENDING"),
      payment_status: o.payment_status, payment_due: ["AWAITING_PAYMENT", "PAYMENT_FAILED"].includes(o.status),
      customer_notes: o.customer_notes, created_at: o.created_at, cancelled_at: o.cancelled_at,
      cancellation_financial_outcome: o.cancellation_financial_outcome,
      delivery: d ? { delivery_address: d.delivery_address, postal_code: d.postal_code, unit_number: d.unit_number, delivery_instructions: d.delivery_instructions, window_start: d.window_start, window_end: d.window_end, is_specific_time: d.is_specific_time, requested_time: d.requested_time, specific_time_status: d.specific_time_status, restricted_status: d.restricted_status } : null,
      items: db.food_order_items.filter((i) => i.order_id === o.id).sort((a, b) => a.position - b.position).map((i) => ({ item_name: i.item_name, category_name: i.category_name, quantity: i.quantity, unit_price_cents: i.unit_price_cents, modifiers: i.modifiers, line_total_cents: i.line_total_cents, notes: i.notes })),
    };
  }
  function transition(uid, id, to, act, note = null) {
    const o = db.food_orders.find((x) => x.id === id); if (!o) throw pgErr("Order not found");
    const from = o.status; action = act;
    update(uid, o, { status: to, payment_status: to === "AWAITING_PAYMENT" && ["NOT_REQUESTED", "FAILED"].includes(o.payment_status) ? "AWAITING_PAYMENT" : o.payment_status, payment_requested_at: to === "AWAITING_PAYMENT" ? (o.payment_requested_at ?? now()) : o.payment_requested_at });
    action = null;
    db.food_order_status_history.push({ id: randomUUID(), order_id: id, from_status: from, to_status: to, action: act, actor_user_id: uid ?? null, note: String(note ?? "").trim() || null, created_at: now() });
    return o;
  }
  function recalc(uid, id) {
    const o = db.food_orders.find((x) => x.id === id);
    const items = db.food_order_items.filter((i) => i.order_id === id);
    const sub = items.reduce((s, i) => s + i.line_total_cents, 0); const taxable = items.filter((i) => i.gst_applicable).reduce((s, i) => s + i.line_total_cents, 0);
    const extra = db.food_order_delivery_charges.filter((c) => c.order_id === id && c.included_in_total).reduce((s, c) => s + c.amount_cents, 0);
    const gst = Math.round(((taxable + o.delivery_fee_cents + extra) * o.gst_rate_bp) / 10000);
    update(uid, o, { subtotal_cents: sub, extra_delivery_fee_cents: extra, gst_cents: gst, total_cents: sub + o.delivery_fee_cents + extra + gst });
  }
  function cancel(uid, id, byCustomer, reason, act) {
    const o = db.food_orders.find((x) => x.id === id);
    let outcome = "NOT_APPLICABLE";
    if (o.payment_status === "PAID") outcome = at(o.fulfilment_date, o.fulfilment_time) - nowMs() > S("cancellation_refund_notice_hours") * 3600e3 ? "REFUND_ELIGIBLE" : "CREDIT_NOTE_PREFERRED";
    action = `${act}_recorded`;
    update(uid, o, { cancelled_at: now(), cancelled_by: uid ?? null, cancelled_by_customer: byCustomer, cancellation_reason: String(reason ?? "").trim() || null, cancellation_financial_outcome: outcome });
    action = null;
    return transition(uid, id, "CANCELLED", act, reason);
  }
  function afterReview(uid, id, act, note) {
    const d = details(id); const o = db.food_orders.find((x) => x.id === id);
    if (d.restricted_status === "PENDING" || d.specific_time_status === "PENDING") {
      action = act; update(uid, o, { review_reason: d.restricted_status === "PENDING" ? "DELIVERY_QUOTE_REQUIRED" : "SPECIFIC_TIME_REQUEST" }); action = null; return o;
    }
    return transition(uid, id, "AWAITING_PAYMENT", act, note);
  }
  const ALPHA = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const newRef = (type) => { let r; do { r = (type === "DELIVERY" ? "PU3D-" : "PU3T-") + Array.from({ length: 8 }, () => ALPHA[Math.floor(Math.random() * 32)]).join(""); } while (db.food_orders.some((x) => x.order_reference === r)); return r; };

  function place(order, requestId, isPublic, staffActor, uid) {
    if (!order || typeof order !== "object") return { created: false, reason: "invalid_request" };
    let customer = null;
    if (!staffActor && uid) { const a = db.customer_accounts.find((x) => x.user_id === uid); customer = a ? db.customers.find((c) => c.id === a.customer_id) : null; }
    const name = String((order.guest_name ?? "").trim() || customer?.full_name || "").trim();
    const email = String((order.guest_email ?? "").trim() || customer?.email || "").trim().toLowerCase();
    const mobile = normPhone((order.guest_mobile ?? "").trim() || customer?.phone);
    const notes = String(order.customer_notes ?? "").trim() || null;
    if (name.length < 1 || name.length > 100 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !/^[3689]\d{7}$/.test(mobile) || (notes ?? "").length > 1000) return { created: false, reason: "invalid_contact" };
    if (requestId) {
      const prev = db.food_orders.find((x) => x.client_request_id === requestId);
      if (prev) return prev.guest_email === email && prev.guest_mobile === mobile ? { created: false, duplicate: true, order: view(prev) } : { created: false, reason: "duplicate_request" };
    }
    const ev = evaluate(order, staffActor ? null : uid, isPublic);
    if (!ev.ok) return { created: false, reason: ev.reason, ...(ev.below_minimum_items ? { below_minimum_items: ev.below_minimum_items } : {}) };
    action = "created";
    const o = { id: randomUUID(), order_reference: newRef(ev.order_type), order_type: ev.order_type, status: ev.status, review_reason: ev.review_reason, customer_id: customer?.id ?? null, guest_name: name, guest_email: email, guest_mobile: mobile, fulfilment_date: ev.fulfilment_date, fulfilment_time: `${ev.fulfilment_time}:00`, subtotal_cents: ev.subtotal_cents, delivery_fee_cents: ev.delivery_fee_cents, extra_delivery_fee_cents: 0, gst_rate_bp: ev.gst_rate_bp, gst_cents: ev.gst_cents, total_cents: ev.total_cents, payment_status: ev.status === "AWAITING_PAYMENT" ? "AWAITING_PAYMENT" : "NOT_REQUESTED", payment_requested_at: ev.status === "AWAITING_PAYMENT" ? now() : null, paid_at: null, paid_amount_cents: null, payment_provider: null, payment_reference: null, customer_notes: notes, internal_notes: null, created_by: staffActor ?? null, client_request_id: requestId ?? null, cancelled_at: null, cancelled_by: null, cancelled_by_customer: false, cancellation_reason: null, cancellation_financial_outcome: null, created_at: now(), updated_at: now() };
    db.food_orders.push(o); foodAudit(uid, "created", null, { ...o }); action = null;
    ev.items.forEach((l, k) => db.food_order_items.push({ id: randomUUID(), order_id: o.id, position: k + 1, ...l, created_at: now() }));
    const d = ev.delivery;
    if (d) db.food_order_delivery_details.push({ id: randomUUID(), order_id: o.id, delivery_address: d.delivery_address, postal_code: d.postal_code, unit_number: d.unit_number, delivery_instructions: d.delivery_instructions, saved_address_id: d.saved_address_id, delivery_window_id: d.delivery_window_id, window_start: d.window_start, window_end: d.window_end, is_specific_time: d.is_specific_time, requested_time: d.requested_time, date_flag: d.date_flag, base_delivery_fee_cents: ev.delivery_fee_cents, fee_breakdown: d.fee_breakdown, specific_time_status: d.is_specific_time ? "PENDING" : "NOT_REQUIRED", restricted_status: d.restricted ? "PENDING" : "NOT_REQUIRED", restricted_rule_id: d.restricted_rule_id, restricted_reason: d.restricted_reason, specific_time_note: null, specific_time_reviewed_at: null, specific_time_reviewed_by: null, restricted_confirmed_at: null, restricted_confirmed_by: null, restricted_fee_cents: null, restricted_note: null, created_at: now(), updated_at: now() });
    db.food_order_status_history.push({ id: randomUUID(), order_id: o.id, from_status: null, to_status: o.status, action: "created", actor_user_id: staffActor ?? uid ?? null, note: null, created_at: now() });
    foodLog(uid, o.id, "fulfilment_requested", { order_type: o.order_type, fulfilment_date: o.fulfilment_date, fulfilment_time: o.fulfilment_time, specific_time_requested: d?.is_specific_time ?? false, cutoffs_applied: isPublic });
    foodLog(uid, o.id, "fee_calculated", { subtotal_cents: o.subtotal_cents, delivery_fee_cents: o.delivery_fee_cents, fee_breakdown: d?.fee_breakdown ?? null, gst_rate_bp: o.gst_rate_bp, gst_cents: o.gst_cents, total_cents: o.total_cents });
    if (d?.restricted) foodLog(uid, o.id, "restricted_location_detected", { rule_id: d.restricted_rule_id, reason: d.restricted_reason, postal_code: d.postal_code });
    return { created: true, order: view(o) };
  }

  const requireManage = (uid) => { if (!uid || !hasPerm(uid, "orders.manage")) throw pgErr("Not allowed to manage orders", "42501"); return uid; };
  const byId = (id) => { const o = db.food_orders.find((x) => x.id === id); if (!o) throw pgErr("Order not found"); return o; };
  const reasonOk = (s) => { if (!String(s ?? "").trim()) throw pgErr("A reason is required"); return String(s).trim(); };
  const orderMatch = (o, mobile, email) => String(mobile ?? "").trim() && String(email ?? "").trim() && o.guest_mobile === normPhone(mobile) && o.guest_email === String(email).trim().toLowerCase();
  const refEq = (o, ref) => o.order_reference === String(ref ?? "").trim().toUpperCase();
  const mine = (uid, o) => uid && o.customer_id && myCustomerIds(uid).includes(o.customer_id);

  const byOrder = (a, b) => a.display_order - b.display_order || a.name.localeCompare(b.name);
  function foodRpc(name, args, uid) {
    switch (name) {
      case "get_food_menu":
        return db.menu_categories.filter((c) => c.is_active).sort((a, b) => a.display_order - b.display_order).map((c) => ({
          id: c.id, name: c.name, description: c.description,
          items: db.menu_items.filter((i) => i.category_id === c.id && i.is_active).sort((a, b) => a.display_order - b.display_order).map((i) => ({
            id: i.id, name: i.name, description: i.description, base_price_cents: i.base_price_cents, gst_applicable: i.gst_applicable, is_available: i.is_available, minimum_quantity: i.minimum_quantity ?? 1,
            option_groups: db.menu_modifier_groups.filter((g) => g.menu_item_id === i.id && g.is_active).sort(byOrder).map((g) => ({ id: g.id, name: g.name, min_select: g.min_select, max_select: g.max_select, options: db.menu_modifier_options.filter((o) => o.group_id === g.id && o.is_active).sort(byOrder).map((o) => ({ id: o.id, name: o.name, price_delta_cents: o.price_delta_cents })) })),
          })),
        }));
      case "get_delivery_windows": {
        const date = args._date;
        return { date, date_flag: db.delivery_date_flags.find((f) => f.flag_date === date && f.is_active)?.flag_type ?? null, windows: db.delivery_windows.filter((w) => w.is_active).sort((a, b) => a.display_order - b.display_order).map((w) => ({ id: w.id, start_time: w.start_time, end_time: w.end_time, available: !w.excluded_isodow.includes(isoDow(date)) })) };
      }
      case "quote_food_order": {
        const q = evaluate(args._order, uid, true);
        if (q.ok && q.delivery) { const { restricted_rule_id, ...rest } = q.delivery; return { ...q, delivery: rest }; }
        return q;
      }
      case "create_food_order": return place(args._order, args._request_id ?? null, true, null, uid);
      case "get_my_food_orders": {
        if (!uid) throw pgErr("Not signed in", "42501");
        return db.food_orders.filter((o) => mine(uid, o)).sort((a, b) => (a.created_at < b.created_at ? 1 : -1)).map(view);
      }
      case "lookup_food_order": {
        const o = db.food_orders.find((x) => refEq(x, args._reference) && orderMatch(x, args._mobile, args._email));
        return o ? view(o) : null;
      }
      case "customer_cancel_food_order": {
        const o = db.food_orders.find((x) => refEq(x, args._reference) && (mine(uid, x) || orderMatch(x, args._mobile, args._email)));
        if (!o || !["PENDING_REVIEW", "AWAITING_PAYMENT", "PAYMENT_FAILED", "PAID", "CONFIRMED"].includes(o.status) || at(o.fulfilment_date, o.fulfilment_time) <= nowMs()) throw pgErr("Order not found or cannot be cancelled");
        return view(cancel(uid, o.id, true, args._reason, "cancelled_by_customer"));
      }
      case "staff_approve_specific_time": {
        requireManage(uid); const o = byId(args._order_id);
        if (o.status !== "PENDING_REVIEW") throw pgErr("Order is not waiting for review");
        const d = details(o.id); if (!d || d.specific_time_status !== "PENDING") throw pgErr("Order has no specific-time request waiting");
        Object.assign(d, { specific_time_status: "APPROVED", specific_time_reviewed_by: uid, specific_time_reviewed_at: now(), specific_time_note: String(args._note ?? "").trim() || null });
        return { ...afterReview(uid, o.id, "specific_time_approved", args._note) };
      }
      case "staff_reject_specific_time": {
        requireManage(uid); const reason = reasonOk(args._reason); const o = byId(args._order_id);
        if (o.status !== "PENDING_REVIEW") throw pgErr("Order is not waiting for review");
        const d = details(o.id); if (!d || d.specific_time_status !== "PENDING") throw pgErr("Order has no specific-time request waiting");
        Object.assign(d, { specific_time_status: "REJECTED", specific_time_reviewed_by: uid, specific_time_reviewed_at: now(), specific_time_note: reason });
        return { ...cancel(uid, o.id, false, reason, "specific_time_rejected") };
      }
      case "staff_approve_restricted_quote": {
        requireManage(uid); const fee = args._extra_fee_cents;
        if (!Number.isInteger(fee) || fee < 0 || fee > 10000000) throw pgErr("Enter the confirmed extra delivery charge");
        const o = byId(args._order_id); if (o.status !== "PENDING_REVIEW") throw pgErr("Order is not waiting for review");
        const d = details(o.id); if (!d || d.restricted_status !== "PENDING") throw pgErr("Order has no delivery quote waiting");
        const note = String(args._note ?? "").trim() || null;
        Object.assign(d, { restricted_status: "APPROVED", restricted_fee_cents: fee, restricted_confirmed_by: uid, restricted_confirmed_at: now(), restricted_note: note });
        if (fee > 0) db.food_order_delivery_charges.push({ id: randomUUID(), order_id: o.id, reason: "RESTRICTED_LOCATION", amount_cents: fee, note, included_in_total: true, recorded_by: uid, created_at: now(), updated_at: now() });
        action = "restricted_quote_approved"; recalc(uid, o.id); action = null;
        return { ...afterReview(uid, o.id, "restricted_quote_approved", args._note) };
      }
      case "staff_reject_restricted_quote": {
        requireManage(uid); const reason = reasonOk(args._reason); const o = byId(args._order_id);
        if (o.status !== "PENDING_REVIEW") throw pgErr("Order is not waiting for review");
        const d = details(o.id); if (!d || d.restricted_status !== "PENDING") throw pgErr("Order has no delivery quote waiting");
        Object.assign(d, { restricted_status: "REJECTED", restricted_confirmed_by: uid, restricted_confirmed_at: now(), restricted_note: reason });
        return { ...cancel(uid, o.id, false, reason, "restricted_quote_rejected") };
      }
      case "staff_add_delivery_charge": {
        requireManage(uid);
        if (!args._reason || args._reason === "RESTRICTED_LOCATION") throw pgErr("Use the restricted-location quote for that charge");
        if (!Number.isInteger(args._amount_cents) || args._amount_cents <= 0 || args._amount_cents > 10000000) throw pgErr("Enter the actual extra delivery charge");
        const o = byId(args._order_id);
        if (o.order_type !== "DELIVERY" || ["DRAFT", "CANCELLED"].includes(o.status)) throw pgErr("This order cannot take a delivery charge");
        const included = ["PENDING_REVIEW", "AWAITING_PAYMENT", "PAYMENT_FAILED"].includes(o.status);
        db.food_order_delivery_charges.push({ id: randomUUID(), order_id: o.id, reason: args._reason, amount_cents: args._amount_cents, note: String(args._note ?? "").trim() || null, included_in_total: included, recorded_by: uid, created_at: now(), updated_at: now() });
        if (included) { action = "delivery_charge_added"; recalc(uid, o.id); action = null; }
        foodLog(uid, o.id, "delivery_charge_added", { reason: args._reason, amount_cents: args._amount_cents, included_in_total: included });
        return { ...o };
      }
      case "staff_confirm_food_order": {
        requireManage(uid); const o = byId(args._order_id);
        if (o.status !== "PAID") throw pgErr("Only a paid order can be confirmed");
        return { ...transition(uid, o.id, "CONFIRMED", "confirmed", args._note) };
      }
      case "staff_cancel_food_order": {
        requireManage(uid); const reason = reasonOk(args._reason); const o = byId(args._order_id);
        if (["COMPLETED", "CANCELLED"].includes(o.status)) throw pgErr("Order is already closed");
        return { ...cancel(uid, o.id, false, reason, "cancelled_by_staff") };
      }
      case "staff_update_food_order_status": {
        requireManage(uid); const o = byId(args._order_id); const to = args._to_status;
        const ok = (o.status === "CONFIRMED" && to === "PREPARING") || (o.status === "PREPARING" && to === "READY") || (o.status === "READY" && to === "OUT_FOR_DELIVERY" && o.order_type === "DELIVERY") || (o.status === "READY" && to === "COMPLETED" && o.order_type === "TAKEAWAY") || (o.status === "OUT_FOR_DELIVERY" && to === "COMPLETED");
        if (!ok) throw pgErr(`Order cannot move from ${o.status} to ${to}`);
        return { ...transition(uid, o.id, to, `status_${to.toLowerCase()}`, args._note) };
      }
      case "record_food_order_payment": throw pgErr("permission denied for function record_food_order_payment", "42501");
      default: return undefined;
    }
  }

  // Server-only payment result, as the future Stripe webhook would send it (service role only).
  function recordPayment(id, outcome) {
    const o = byId(id);
    if (outcome === "SUCCEEDED") {
      if (!["AWAITING_PAYMENT", "PAYMENT_FAILED"].includes(o.status)) throw pgErr("Order is not waiting for payment");
      action = "payment_succeeded"; update(null, o, { payment_status: "PAID", payment_provider: "mock-stripe", payment_reference: `pi_mock_${o.id.slice(0, 8)}`, paid_amount_cents: o.total_cents, paid_at: now() }); action = null;
      return transition(null, o.id, "PAID", "payment_succeeded");
    }
    if (o.status !== "AWAITING_PAYMENT") throw pgErr("Order is not waiting for payment");
    action = "payment_failed"; update(null, o, { payment_status: "FAILED", payment_provider: "mock-stripe" }); action = null;
    return transition(null, o.id, "PAYMENT_FAILED", "payment_failed");
  }

  const canStaff = (uid) => hasPerm(uid, "orders.read") || hasPerm(uid, "orders.manage");
  const canRead = {
    food_orders: canStaff, food_order_items: canStaff, food_order_delivery_details: canStaff,
    food_order_delivery_charges: canStaff, food_order_status_history: canStaff,
    menu_categories: (uid) => canStaff(uid) || hasPerm(uid, "settings.manage"),
    menu_items: (uid) => canStaff(uid) || hasPerm(uid, "settings.manage"),
    delivery_windows: (uid) => canStaff(uid) || hasPerm(uid, "settings.manage"),
    menu_modifier_groups: (uid) => canStaff(uid) || hasPerm(uid, "settings.manage"),
    menu_modifier_options: (uid) => canStaff(uid) || hasPerm(uid, "settings.manage"),
    food_order_settings: (uid) => canStaff(uid) || hasPerm(uid, "settings.manage"),
  };

  return {
    foodRpc, canRead, recordPayment, place, evaluate,
    setTime: (t) => { fixedSgTime = t; },
    setMenu: (empty) => { clearMenu(); if (!empty) seedMenu(); },
    eveDate,
  };
}
