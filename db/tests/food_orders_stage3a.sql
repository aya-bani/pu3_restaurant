-- Rule check for Stage 3A (Delivery + Takeaway backend). Run it as one statement with the
-- data-change tool. It always ends with an exception so every row it creates is rolled back:
--   "STAGE 3A TESTS PASSED - all test rows rolled back"  = success
--   "FAIL n: ..."                                        = that rule is broken
-- Needs the owner account and two other signed-in accounts linked to a customer, and food
-- order tables without real data (it adds a temporary menu, date flags and restricted rules).
-- It never calls place_tingkat_order. Time-dependent rules (cutoffs, 24-hour cancellation)
-- are checked by passing a chosen "now" to the internal functions.
do $$
declare
  o uuid; t1 uuid; t2 uuid; c1 uuid; c2 uuid;
  sg_today date := (now() at time zone 'Asia/Singapore')::date;
  d1 date; d_fri date; d_ph date; d_eve date; fake_today date;
  t_0859 timestamptz; t_0900 timestamptz; t_1359 timestamptz; t_1400 timestamptz;
  w11 uuid; w12 uuid; w13 uuid; w16 uuid; w17 uuid; w18 uuid;
  cat uuid; item_a uuid; item_b uuid; grp uuid; opt uuid; rule_id uuid; addr_id uuid;
  base jsonb; items_2a jsonb; q jsonb; r jsonb; r2 jsonb; v jsonb;
  ref_a text; ref_s text; ref_r text; ref_t text; ref_c text;
  id_a uuid; id_s uuid; id_r uuid; id_t uuid; id_x uuid; id_y uuid; id_z uuid;
  n integer; n_res integer; n_tk integer; n_cust integer; n_links integer; n_addr integer; n_pay integer;
  ok boolean; msg1 text; msg2 text; req uuid := gen_random_uuid();
  anon_claims text := '{"role":"anon"}';
  t1_claims text; t2_claims text;
  row_o public.food_orders;
begin
  select r_.user_id into o from public.user_roles r_ where r_.role = 'admin' order by r_.user_id limit 1;
  select a_.user_id, a_.customer_id into t1, c1 from public.customer_accounts a_
    where not exists (select 1 from public.user_roles x where x.user_id = a_.user_id)
      and not exists (select 1 from public.staff_permissions s where s.user_id = a_.user_id)
    order by a_.created_at limit 1;
  select a_.user_id, a_.customer_id into t2, c2 from public.customer_accounts a_
    where a_.user_id <> t1
      and not exists (select 1 from public.user_roles x where x.user_id = a_.user_id)
      and not exists (select 1 from public.staff_permissions s where s.user_id = a_.user_id)
    order by a_.created_at limit 1;
  if o is null or t1 is null or t2 is null then raise exception 'SETUP: need the owner and two linked non-staff accounts'; end if;
  if exists (select 1 from public.food_orders) or exists (select 1 from public.menu_items)
     or exists (select 1 from public.delivery_date_flags) or exists (select 1 from public.delivery_restricted_locations) then
    raise exception 'SETUP: run this only while the food order tables hold no real data, or adapt the dates';
  end if;
  t1_claims := json_build_object('sub', t1, 'role', 'authenticated')::text;
  t2_claims := json_build_object('sub', t2, 'role', 'authenticated')::text;
  select count(*) into n_res from public.reservations;
  select count(*) into n_tk from public.tingkat_orders;
  select count(*) into n_cust from public.customers;
  select count(*) into n_links from public.customer_accounts;
  select count(*) into n_addr from public.customer_addresses;
  select count(*) into n_pay from public.payments;

  d_fri := sg_today + ((5 - extract(isodow from sg_today)::integer + 7) % 7) + 7;
  d1 := d_fri + 3;      -- a Monday
  d_ph := d_fri + 4;    -- flagged public holiday
  d_eve := d_fri + 5;   -- flagged eve
  fake_today := d_fri + 6;  -- a Thursday used as "today" for the cutoff checks
  t_0859 := (fake_today + time '08:59') at time zone 'Asia/Singapore';
  t_0900 := (fake_today + time '09:00') at time zone 'Asia/Singapore';
  t_1359 := (fake_today + time '13:59') at time zone 'Asia/Singapore';
  t_1400 := (fake_today + time '14:00') at time zone 'Asia/Singapore';
  select id into w11 from public.delivery_windows where start_time = '11:00';
  select id into w12 from public.delivery_windows where start_time = '12:00';
  select id into w13 from public.delivery_windows where start_time = '13:00';
  select id into w16 from public.delivery_windows where start_time = '16:00';
  select id into w17 from public.delivery_windows where start_time = '17:00';
  select id into w18 from public.delivery_windows where start_time = '18:00';
  if w11 is null or w12 is null or w13 is null or w16 is null or w17 is null or w18 is null then
    raise exception 'FAIL 0: the six standard delivery windows are not all present';
  end if;

  -- temporary catalogue, flags, rules, staff permission (all rolled back)
  insert into public.menu_categories (name) values ('ZZ Test Category') returning id into cat;
  insert into public.menu_items (category_id, name, base_price_cents, gst_applicable) values (cat, 'ZZ Test A', 1000, true) returning id into item_a;
  insert into public.menu_items (category_id, name, base_price_cents, gst_applicable) values (cat, 'ZZ Test B', 550, false) returning id into item_b;
  insert into public.menu_modifier_groups (menu_item_id, name, min_select, max_select) values (item_a, 'Extras', 0, 1) returning id into grp;
  insert into public.menu_modifier_options (group_id, name, price_delta_cents) values (grp, 'Extra sauce', 150) returning id into opt;
  insert into public.delivery_date_flags (flag_date, flag_type) values (d_ph, 'PUBLIC_HOLIDAY'), (d_eve, 'EVE_OF_PUBLIC_HOLIDAY');
  insert into public.delivery_restricted_locations (match_type, match_value, category, reason)
    values ('POSTCODE_PREFIX', '0989', 'Test island', 'Test restricted area') returning id into rule_id;
  insert into public.delivery_restricted_locations (match_type, match_value, category, reason)
    values ('KEYWORD', 'zz naval base', 'Military', 'Security pass needed');
  insert into public.staff_permissions (user_id, permission, granted_by) values (t2, 'orders.manage', o);

  items_2a := jsonb_build_array(jsonb_build_object('menu_item_id', item_a, 'quantity', 2));
  base := jsonb_build_object('order_type', 'DELIVERY', 'fulfilment_date', d1, 'delivery_window_id', w11,
    'delivery_address', '10 Test Street', 'postal_code', '560123', 'unit_number', '#05-01',
    'guest_name', 'Guest A', 'guest_email', 'Guest.A@example.com', 'guest_mobile', '+65 9124 0001',
    'items', items_2a);

  -- ===== 1: guest delivery order; 5: standard fee $12; totals =====
  perform set_config('request.jwt.claims', anon_claims, true);
  set local role anon;
  r := public.create_food_order(base, req);
  if not (r ->> 'created')::boolean then raise exception 'FAIL 1: %', r; end if;
  v := r -> 'order';
  ref_a := v ->> 'order_reference';
  if ref_a !~ '^PU3D-[A-Z2-9]{8}$' or v ->> 'status' <> 'AWAITING_PAYMENT'
     or (v ->> 'subtotal_cents')::int <> 2000 or (v ->> 'delivery_fee_cents')::int <> 1200
     or (v ->> 'gst_cents')::int <> 288 or (v ->> 'total_cents')::int <> 3488
     or not (v ->> 'payment_due')::boolean then
    raise exception 'FAIL 1/5: %', v;
  end if;
  -- ===== 29: the same submission twice gives the same order =====
  r2 := public.create_food_order(base, req);
  if (r2 ->> 'created')::boolean or r2 -> 'order' ->> 'order_reference' <> ref_a then raise exception 'FAIL 29: %', r2; end if;
  r2 := public.create_food_order(base || jsonb_build_object('guest_email', 'other@example.com'), req);
  if (r2 ->> 'created')::boolean or r2 ? 'order' then raise exception 'FAIL 29: request id leaked an order: %', r2; end if;

  -- ===== 3 (signed-out visitor): no table access =====
  ok := false;
  begin perform 1 from public.food_orders limit 1; exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL 3: a signed-out visitor can read food_orders'; end if;
  ok := false;
  begin perform 1 from public.menu_items limit 1; exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL 3: a signed-out visitor can read menu tables directly'; end if;
  if jsonb_array_length(public.get_food_menu()) <> 1 then raise exception 'FAIL 3: menu function'; end if;

  -- ===== 4: takeaway has no delivery fee; 15-minute steps =====
  q := public.quote_food_order(jsonb_build_object('order_type', 'TAKEAWAY', 'fulfilment_date', d1, 'pickup_time', '12:15',
        'items', jsonb_build_array(jsonb_build_object('menu_item_id', item_a, 'quantity', 1),
                                   jsonb_build_object('menu_item_id', item_b, 'quantity', 1))));
  if not (q ->> 'ok')::boolean or (q ->> 'delivery_fee_cents')::int <> 0 or (q ->> 'subtotal_cents')::int <> 1550
     or (q ->> 'gst_cents')::int <> 90 or (q ->> 'total_cents')::int <> 1640 then raise exception 'FAIL 4: %', q; end if;
  q := public.quote_food_order(jsonb_build_object('order_type', 'TAKEAWAY', 'fulfilment_date', d1, 'pickup_time', '12:10', 'items', items_2a));
  if q ->> 'reason' <> 'invalid_pickup_time' then raise exception 'FAIL 4: 12:10 accepted: %', q; end if;
  q := public.quote_food_order(jsonb_build_object('order_type', 'TAKEAWAY', 'fulfilment_date', d1, 'items', items_2a));
  if q ->> 'reason' <> 'pickup_time_required' then raise exception 'FAIL 4: no time accepted: %', q; end if;

  -- ===== 6, 7, 8: holiday, specific-time and combined fees =====
  q := public.quote_food_order(base || jsonb_build_object('fulfilment_date', d_ph));
  if (q ->> 'delivery_fee_cents')::int <> 1400 then raise exception 'FAIL 6 (PH): %', q; end if;
  q := public.quote_food_order(base || jsonb_build_object('fulfilment_date', d_eve));
  if (q ->> 'delivery_fee_cents')::int <> 1400 then raise exception 'FAIL 6 (eve): %', q; end if;
  q := public.quote_food_order((base - 'delivery_window_id') || jsonb_build_object('specific_time', '15:20'));
  if (q ->> 'delivery_fee_cents')::int <> 1900 or q ->> 'status' <> 'PENDING_REVIEW'
     or (q ->> 'payment_required_now')::boolean then raise exception 'FAIL 7: %', q; end if;
  q := public.quote_food_order((base - 'delivery_window_id') || jsonb_build_object('specific_time', '15:20', 'fulfilment_date', d_eve));
  if (q ->> 'delivery_fee_cents')::int <> 2100 then raise exception 'FAIL 8: %', q; end if;
  -- options are priced by the backend
  q := public.quote_food_order(base || jsonb_build_object('items', jsonb_build_array(
        jsonb_build_object('menu_item_id', item_a, 'quantity', 1, 'option_ids', jsonb_build_array(opt)))));
  if (q ->> 'subtotal_cents')::int <> 1150 then raise exception 'FAIL 8b: option price: %', q; end if;
  q := public.quote_food_order(base || jsonb_build_object('items', jsonb_build_array(
        jsonb_build_object('menu_item_id', item_b, 'quantity', 1, 'option_ids', jsonb_build_array(opt)))));
  if q ->> 'reason' <> 'invalid_item_options' then raise exception 'FAIL 8b: foreign option accepted: %', q; end if;

  -- ===== 9, 24: browser-supplied prices, fees and totals are ignored =====
  q := public.quote_food_order(base || jsonb_build_object('delivery_fee_cents', 1, 'total_cents', 1, 'gst_cents', 0,
        'subtotal_cents', 1, 'extra_delivery_fee_cents', 0, 'restricted_fee_cents', 1, 'status', 'PAID',
        'items', jsonb_build_array(jsonb_build_object('menu_item_id', item_a, 'quantity', 2, 'unit_price_cents', 1, 'line_total_cents', 1))));
  if (q ->> 'total_cents')::int <> 3488 or q ->> 'status' <> 'AWAITING_PAYMENT' then raise exception 'FAIL 9/24: %', q; end if;

  -- ===== 12, 13: 60 days ahead works, 61 is refused; past dates refused =====
  q := public.quote_food_order(jsonb_build_object('order_type', 'TAKEAWAY', 'fulfilment_date', sg_today + 60, 'pickup_time', '12:00', 'items', items_2a));
  if not (q ->> 'ok')::boolean then raise exception 'FAIL 12: %', q; end if;
  q := public.quote_food_order(jsonb_build_object('order_type', 'TAKEAWAY', 'fulfilment_date', sg_today + 61, 'pickup_time', '12:00', 'items', items_2a));
  if q ->> 'reason' <> 'too_far_ahead' then raise exception 'FAIL 13: %', q; end if;
  q := public.quote_food_order(jsonb_build_object('order_type', 'TAKEAWAY', 'fulfilment_date', sg_today - 1, 'pickup_time', '12:00', 'items', items_2a));
  if q ->> 'reason' <> 'date_in_past' then raise exception 'FAIL 13: %', q; end if;

  -- ===== 14, 15, 16: Friday windows =====
  q := public.quote_food_order(base || jsonb_build_object('fulfilment_date', d_fri, 'delivery_window_id', w12));
  if q ->> 'reason' <> 'delivery_window_unavailable' then raise exception 'FAIL 14: %', q; end if;
  q := public.quote_food_order(base || jsonb_build_object('fulfilment_date', d_fri, 'delivery_window_id', w13));
  if q ->> 'reason' <> 'delivery_window_unavailable' then raise exception 'FAIL 15: %', q; end if;
  for id_x in select unnest(array[w11, w16, w17, w18]) loop
    q := public.quote_food_order(base || jsonb_build_object('fulfilment_date', d_fri, 'delivery_window_id', id_x));
    if not (q ->> 'ok')::boolean then raise exception 'FAIL 16: Friday window refused: %', q; end if;
  end loop;
  for id_x in select unnest(array[w11, w12, w13, w16, w17, w18]) loop
    q := public.quote_food_order(base || jsonb_build_object('delivery_window_id', id_x));
    if not (q ->> 'ok')::boolean then raise exception 'FAIL 16: Monday window refused: %', q; end if;
  end loop;
  v := public.get_delivery_windows(d_fri);
  if (select count(*) from jsonb_array_elements(v -> 'windows') e where not (e ->> 'available')::boolean) <> 2 then
    raise exception 'FAIL 16: window list: %', v; end if;

  -- ===== 17, 18: specific-time request waits for review, no payment requested =====
  r := public.create_food_order((base - 'delivery_window_id') || jsonb_build_object('specific_time', '15:20'));
  v := r -> 'order';
  if not (r ->> 'created')::boolean or v ->> 'status' <> 'PENDING_REVIEW' or v ->> 'review_reason' <> 'SPECIFIC_TIME_REQUEST'
     or v ->> 'payment_status' <> 'NOT_REQUESTED' or (v ->> 'payment_due')::boolean
     or v -> 'delivery' ->> 'requested_time' <> '15:20' or (v ->> 'delivery_fee_cents')::int <> 1900 then
    raise exception 'FAIL 17/18: %', r; end if;
  ref_s := v ->> 'order_reference';

  -- ===== 19, 20: restricted address waits for a quote; no fee is guessed or accepted =====
  r := public.create_food_order(base || jsonb_build_object('postal_code', '098 912', 'restricted_fee_cents', 100,
        'extra_delivery_fee_cents', 100, 'restricted', false));
  v := r -> 'order';
  if not (r ->> 'created')::boolean or v ->> 'status' <> 'PENDING_REVIEW' or v ->> 'review_reason' <> 'DELIVERY_QUOTE_REQUIRED'
     or (v ->> 'extra_delivery_fee_cents')::int <> 0 or (v ->> 'delivery_fee_cents')::int <> 1200
     or (v ->> 'payment_due')::boolean or (v ->> 'total_is_final')::boolean then
    raise exception 'FAIL 19/20: %', r; end if;
  ref_r := v ->> 'order_reference';
  q := public.quote_food_order(base || jsonb_build_object('delivery_address', 'Blk 3 ZZ  Naval   Base Road'));
  if q ->> 'review_reason' <> 'DELIVERY_QUOTE_REQUIRED' then raise exception 'FAIL 19: keyword rule: %', q; end if;

  -- ===== 27, 28: guest lookup needs reference + mobile + email; failures look the same =====
  if public.lookup_food_order(ref_a, '91240001', 'guest.a@example.com') ->> 'order_reference' <> ref_a then raise exception 'FAIL 27'; end if;
  if public.lookup_food_order(ref_a, '91240001', 'wrong@example.com') is not null
     or public.lookup_food_order(ref_a, '91240002', 'guest.a@example.com') is not null
     or public.lookup_food_order(ref_a, '91240001', '') is not null
     or public.lookup_food_order(ref_a, null, 'guest.a@example.com') is not null
     or public.lookup_food_order('PU3D-ZZZZZZZZ', '91240001', 'guest.a@example.com') is not null then
    raise exception 'FAIL 27/28: a partial match returned an order'; end if;
  begin perform public.customer_cancel_food_order(ref_a, '91240001', 'wrong@example.com'); msg1 := 'no error';
  exception when others then msg1 := sqlerrm; end;
  begin perform public.customer_cancel_food_order('PU3D-ZZZZZZZZ', '91240001', 'guest.a@example.com'); msg2 := 'no error';
  exception when others then msg2 := sqlerrm; end;
  if msg1 <> msg2 or msg1 = 'no error' then raise exception 'FAIL 28: % / %', msg1, msg2; end if;

  -- a signed-out visitor cannot call staff, payment or internal functions
  ok := false;
  begin perform public.record_food_order_payment(gen_random_uuid(), 'SUCCEEDED', 'stripe', 'x', 1); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL 22: visitor could reach the payment function'; end if;
  ok := false;
  begin perform public.staff_approve_restricted_quote(gen_random_uuid(), 0); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL 22: visitor could reach a staff function'; end if;
  ok := false;
  begin perform public.food_order_transition(gen_random_uuid(), 'PAID', 'x'); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL 22: visitor could reach the status helper'; end if;

  -- ===== 10, 11: same-day cutoffs (checked at chosen times) =====
  reset role;
  q := public.food_order_evaluate(base || jsonb_build_object('fulfilment_date', fake_today), null, true, t_0859);
  if not (q ->> 'ok')::boolean then raise exception 'FAIL 10: 8:59 refused: %', q; end if;
  q := public.food_order_evaluate(base || jsonb_build_object('fulfilment_date', fake_today), null, true, t_0900);
  if q ->> 'reason' <> 'same_day_cutoff_passed' then raise exception 'FAIL 10: 9:00 accepted: %', q; end if;
  q := public.food_order_evaluate(jsonb_build_object('order_type', 'TAKEAWAY', 'fulfilment_date', fake_today, 'pickup_time', '11:45', 'items', items_2a), null, true, t_0900);
  if q ->> 'reason' <> 'same_day_cutoff_passed' then raise exception 'FAIL 10: takeaway: %', q; end if;
  -- lunch group: the 12-1 and 1-2 windows and pickups up to 2:00 PM also need an order before 9:00 AM
  q := public.food_order_evaluate(base || jsonb_build_object('fulfilment_date', fake_today, 'delivery_window_id', w12), null, true, t_0900);
  if q ->> 'reason' <> 'same_day_cutoff_passed' then raise exception 'FAIL 10: 12-1 at 9:00 accepted: %', q; end if;
  q := public.food_order_evaluate(base || jsonb_build_object('fulfilment_date', fake_today, 'delivery_window_id', w13), null, true, t_0900);
  if q ->> 'reason' <> 'same_day_cutoff_passed' then raise exception 'FAIL 10: 1-2 at 9:00 accepted: %', q; end if;
  q := public.food_order_evaluate(jsonb_build_object('order_type', 'TAKEAWAY', 'fulfilment_date', fake_today, 'pickup_time', '14:00', 'items', items_2a), null, true, t_0900);
  if q ->> 'reason' <> 'same_day_cutoff_passed' then raise exception 'FAIL 10: 2:00 PM pickup at 9:00 accepted: %', q; end if;
  q := public.food_order_evaluate(jsonb_build_object('order_type', 'TAKEAWAY', 'fulfilment_date', fake_today, 'pickup_time', '14:15', 'items', items_2a), null, true, t_0900);
  if not (q ->> 'ok')::boolean then raise exception 'FAIL 11: 2:15 PM pickup at 9:00 refused: %', q; end if;
  q := public.food_order_evaluate(base || jsonb_build_object('fulfilment_date', fake_today, 'delivery_window_id', w16), null, true, t_1359);
  if not (q ->> 'ok')::boolean then raise exception 'FAIL 11: 1:59 refused: %', q; end if;
  q := public.food_order_evaluate(base || jsonb_build_object('fulfilment_date', fake_today, 'delivery_window_id', w16), null, true, t_1400);
  if q ->> 'reason' <> 'same_day_cutoff_passed' then raise exception 'FAIL 11: 2:00 accepted: %', q; end if;
  q := public.food_order_evaluate(jsonb_build_object('order_type', 'TAKEAWAY', 'fulfilment_date', fake_today, 'pickup_time', '18:00', 'items', items_2a), null, true, t_1400);
  if q ->> 'reason' <> 'same_day_cutoff_passed' then raise exception 'FAIL 11: takeaway: %', q; end if;
  -- a later day is unaffected by the cutoff; staff rules skip it
  q := public.food_order_evaluate(base || jsonb_build_object('fulfilment_date', fake_today + 1), null, true, t_1400);
  if not (q ->> 'ok')::boolean then raise exception 'FAIL 11: next day refused: %', q; end if;
  q := public.food_order_evaluate(base || jsonb_build_object('fulfilment_date', fake_today, 'delivery_window_id', w16), null, false, t_1400);
  if not (q ->> 'ok')::boolean then raise exception 'FAIL 11: staff bypass: %', q; end if;

  select id into id_a from public.food_orders where order_reference = ref_a;
  select id into id_s from public.food_orders where order_reference = ref_s;
  select id into id_r from public.food_orders where order_reference = ref_r;
  if (select count(*) from public.food_orders where client_request_id = req) <> 1 then raise exception 'FAIL 29: duplicate row'; end if;
  if (select customer_id from public.food_orders where id = id_a) is not null then raise exception 'FAIL 1: guest order got a customer'; end if;
  if (select restricted_rule_id from public.food_order_delivery_details where order_id = id_r) <> rule_id then raise exception 'FAIL 19: rule not stored'; end if;
  -- reference collision is impossible
  ok := false;
  begin
    insert into public.food_orders (order_reference, order_type, status, guest_name, guest_email, guest_mobile, fulfilment_date,
      fulfilment_time, subtotal_cents, gst_rate_bp, gst_cents, total_cents)
      values (ref_a, 'DELIVERY', 'DRAFT', 'x', 'x@x.xx', '91240001', d1, '12:00', 0, 900, 0, 0);
  exception when unique_violation then ok := true; end;
  if not ok then raise exception 'FAIL 29: a duplicate reference was stored'; end if;
  if exists (select 1 from public.tingkat_orders where order_number = ref_a) or ref_a like 'RT27%' then raise exception 'FAIL 29: reference clashes with Tingkat'; end if;

  -- ===== 2: signed-in customer order links to their customer record =====
  perform set_config('request.jwt.claims', t1_claims, true);
  set local role authenticated;
  r := public.create_food_order(jsonb_build_object('order_type', 'TAKEAWAY', 'fulfilment_date', d1, 'pickup_time', '12:30', 'items', items_2a));
  if not (r ->> 'created')::boolean or r -> 'order' ->> 'order_reference' !~ '^PU3T-' then raise exception 'FAIL 2: %', r; end if;
  ref_t := r -> 'order' ->> 'order_reference';
  if jsonb_array_length(public.get_my_food_orders()) <> 1 then raise exception 'FAIL 2: own orders list'; end if;
  -- ===== 3, 22: no direct table read, no staff action without orders.manage =====
  select count(*) into n from public.food_orders;
  if n <> 0 then raise exception 'FAIL 3: a customer can read the orders table (% rows)', n; end if;
  ok := false;
  begin perform public.staff_approve_restricted_quote(id_r, 500); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL 22: staff without orders.manage approved a quote'; end if;
  ok := false;
  begin perform public.staff_update_food_order_status(id_a, 'COMPLETED'); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL 22: status changed without orders.manage'; end if;
  ok := false;
  begin perform public.staff_create_food_order(base, true); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL 22: manual order without orders.manage'; end if;
  ok := false;
  begin update public.food_orders set status = 'PAID' where id = id_a; exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL 22: direct status update allowed'; end if;

  reset role;
  select id into id_t from public.food_orders where order_reference = ref_t;
  if (select customer_id from public.food_orders where id = id_t) is distinct from c1 then raise exception 'FAIL 2: not linked to the customer'; end if;
  -- saved address: still checked against restricted rules; another customer's address is refused
  insert into public.customer_addresses (customer_id, label, address, postal_code)
    values (c1, 'ZZ test', '1 ZZ Naval Base Avenue', '760001') returning id into addr_id;

  perform set_config('request.jwt.claims', t1_claims, true);
  set local role authenticated;
  q := public.quote_food_order(jsonb_build_object('order_type', 'DELIVERY', 'fulfilment_date', d1, 'delivery_window_id', w16,
        'saved_address_id', addr_id, 'items', items_2a));
  if not (q ->> 'ok')::boolean or q ->> 'review_reason' <> 'DELIVERY_QUOTE_REQUIRED' then raise exception 'FAIL 19: saved address not checked: %', q; end if;

  -- ===== 3: another customer sees nothing of it =====
  perform set_config('request.jwt.claims', t2_claims, true);
  if jsonb_array_length(public.get_my_food_orders()) <> 0 then raise exception 'FAIL 3: another customer sees the order'; end if;
  q := public.quote_food_order(jsonb_build_object('order_type', 'DELIVERY', 'fulfilment_date', d1, 'delivery_window_id', w16,
        'saved_address_id', addr_id, 'items', items_2a));
  if q ->> 'reason' <> 'invalid_address' then raise exception 'FAIL 3: used another customer''s address: %', q; end if;
  begin perform public.customer_cancel_food_order(ref_t); msg2 := 'no error'; exception when others then msg2 := sqlerrm; end;
  if msg2 <> msg1 then raise exception 'FAIL 3: another customer''s cancel: %', msg2; end if;

  -- ===== 21: staff with orders.manage (t2) approves the quote with the actual charge =====
  select count(*) into n from public.food_orders;
  if n < 4 then raise exception 'FAIL 21: order staff cannot read orders (% rows)', n; end if;
  v := public.staff_approve_restricted_quote(id_r, 2500, 'Island surcharge confirmed');
  if v ->> 'status' <> 'AWAITING_PAYMENT' or (v ->> 'extra_delivery_fee_cents')::int <> 2500
     or (v ->> 'gst_cents')::int <> 513 or (v ->> 'total_cents')::int <> 6213 or v ->> 'payment_status' <> 'AWAITING_PAYMENT' then
    raise exception 'FAIL 21: %', v; end if;
  -- specific-time approval moves to payment
  v := public.staff_approve_specific_time(id_s, 'Driver available');
  if v ->> 'status' <> 'AWAITING_PAYMENT' or v ->> 'payment_requested_at' is null then raise exception 'FAIL 18: %', v; end if;
  -- an order needing both reviews asks for payment only after both
  r := public.staff_create_food_order((base - 'delivery_window_id') || jsonb_build_object('specific_time', '15:20', 'postal_code', '098911'));
  select id into id_x from public.food_orders where order_reference = r -> 'order' ->> 'order_reference';
  if (select created_by from public.food_orders where id = id_x) <> t2 then raise exception 'FAIL 21: manual order not attributed'; end if;
  v := public.staff_approve_specific_time(id_x);
  if v ->> 'status' <> 'PENDING_REVIEW' or v ->> 'review_reason' <> 'DELIVERY_QUOTE_REQUIRED' then raise exception 'FAIL 21: both reviews: %', v; end if;
  v := public.staff_reject_restricted_quote(id_x, 'Cannot deliver there');
  if v ->> 'status' <> 'CANCELLED' or v ->> 'cancellation_financial_outcome' <> 'NOT_APPLICABLE' then raise exception 'FAIL 21: reject: %', v; end if;
  -- rejecting a specific-time request closes it
  r := public.staff_create_food_order((base - 'delivery_window_id') || jsonb_build_object('specific_time', '09:40'));
  select id into id_y from public.food_orders where order_reference = r -> 'order' ->> 'order_reference';
  v := public.staff_reject_specific_time(id_y, 'No driver at that time');
  if v ->> 'status' <> 'CANCELLED' then raise exception 'FAIL 18: reject: %', v; end if;
  -- staff may bypass the public cutoff: a same-day manual order at any hour
  r := public.staff_create_food_order(jsonb_build_object('order_type', 'TAKEAWAY', 'fulfilment_date', sg_today, 'pickup_time', '00:15',
        'guest_name', 'Walk In', 'guest_email', 'walkin@example.com', 'guest_mobile', '81230000', 'items', items_2a), true);
  if not (r ->> 'created')::boolean then raise exception 'FAIL 11: manual bypass refused: %', r; end if;
  r := public.staff_create_food_order(jsonb_build_object('order_type', 'TAKEAWAY', 'fulfilment_date', sg_today, 'pickup_time', '00:15',
        'guest_name', 'Walk In', 'guest_email', 'walkin@example.com', 'guest_mobile', '81230000', 'items', items_2a), false);
  if (r ->> 'created')::boolean then raise exception 'FAIL 11: manual order without bypass skipped the cutoff'; end if;
  -- an extra charge before payment joins the total (actual amount, not a fixed fee)
  v := public.staff_add_delivery_charge(id_s, 'NO_LIFT_DIFFICULT_ACCESS', 730, 'Walk-up');
  if (v ->> 'extra_delivery_fee_cents')::int <> 730 or (v ->> 'total_cents')::int <> 2000 + 1900 + 730 + round((2000 + 1900 + 730) * 0.09)::int then
    raise exception 'FAIL 23b: charge before payment: %', v; end if;
  -- no skipping steps
  ok := false;
  begin perform public.staff_update_food_order_status(id_a, 'PREPARING'); exception when others then ok := sqlerrm like 'Order cannot move%'; end;
  if not ok then raise exception 'FAIL 22: unpaid order moved to PREPARING'; end if;
  ok := false;
  begin perform public.staff_confirm_food_order(id_a); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 22: unpaid order confirmed'; end if;
  ok := false;
  begin perform public.record_food_order_payment(id_a, 'SUCCEEDED', 'stripe', 'pi_staff', 3488); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL 22: staff could mark an order paid'; end if;

  -- ===== 23: catalogue price changes never touch an existing order =====
  reset role;
  update public.menu_items set base_price_cents = 9900, name = 'ZZ Renamed' where id = item_a;
  select * into row_o from public.food_orders where id = id_a;
  if row_o.total_cents <> 3488 or (select unit_price_cents from public.food_order_items where order_id = id_a) <> 1000
     or (select item_name from public.food_order_items where order_id = id_a) <> 'ZZ Test A' then
    raise exception 'FAIL 23: order changed with the catalogue'; end if;
  perform public.food_order_recalculate(id_a);
  if (select total_cents from public.food_orders where id = id_a) <> 3488 then raise exception 'FAIL 23: recalculation used the new price'; end if;
  update public.menu_items set base_price_cents = 1000 where id = item_a;

  -- ===== payment: only the server path, and the amount must match =====
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  ok := false;
  begin perform public.record_food_order_payment(id_a, 'SUCCEEDED', 'stripe', 'pi_test_a', 1); exception when others then ok := sqlerrm like 'Paid amount%'; end;
  if not ok then raise exception 'FAIL 24: a wrong paid amount was accepted'; end if;
  v := public.record_food_order_payment(id_a, 'FAILED', 'stripe', 'pi_test_a0');
  if v ->> 'status' <> 'PAYMENT_FAILED' then raise exception 'FAIL 24: %', v; end if;
  v := public.record_food_order_payment(id_a, 'SUCCEEDED', 'stripe', 'pi_test_a', 3488);
  if v ->> 'status' <> 'PAID' or v ->> 'payment_status' <> 'PAID' then raise exception 'FAIL 24: %', v; end if;
  v := public.record_food_order_payment(id_a, 'SUCCEEDED', 'stripe', 'pi_test_a', 3488);
  if v ->> 'status' <> 'PAID' then raise exception 'FAIL 24: repeat notice: %', v; end if;
  ok := false;
  begin perform public.record_food_order_payment(id_x, 'SUCCEEDED', 'stripe', 'pi_test_x', 1); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 24: a cancelled order was paid'; end if;
  perform public.record_food_order_payment(id_t, 'SUCCEEDED', 'stripe', 'pi_test_t', (select total_cents from public.food_orders where id = id_t));
  perform public.record_food_order_payment(id_r, 'SUCCEEDED', 'stripe', 'pi_test_r', 6213);
  perform public.record_food_order_payment(id_s, 'SUCCEEDED', 'stripe', 'pi_test_s', (select total_cents from public.food_orders where id = id_s));

  -- ===== staff workflow in order (t2) =====
  perform set_config('request.jwt.claims', t2_claims, true);
  set local role authenticated;
  v := public.staff_confirm_food_order(id_a);
  if v ->> 'status' <> 'CONFIRMED' then raise exception 'FAIL 22: confirm: %', v; end if;
  ok := false;
  begin perform public.staff_update_food_order_status(id_a, 'COMPLETED'); exception when others then ok := sqlerrm like 'Order cannot move%'; end;
  if not ok then raise exception 'FAIL 22: jumped CONFIRMED to COMPLETED'; end if;
  perform public.staff_update_food_order_status(id_a, 'PREPARING');
  perform public.staff_update_food_order_status(id_a, 'READY');
  ok := false;
  begin perform public.staff_update_food_order_status(id_a, 'COMPLETED'); exception when others then ok := sqlerrm like 'Order cannot move%'; end;
  if not ok then raise exception 'FAIL 22: delivery completed without going out'; end if;
  perform public.staff_update_food_order_status(id_a, 'OUT_FOR_DELIVERY');
  -- a charge after payment is recorded but not added to what was paid
  v := public.staff_add_delivery_charge(id_a, 'WRONG_ADDRESS', 1850, 'Second trip, actual cost');
  if (v ->> 'total_cents')::int <> 3488 then raise exception 'FAIL 23b: paid total changed: %', v; end if;
  v := public.staff_update_food_order_status(id_a, 'COMPLETED');
  if v ->> 'status' <> 'COMPLETED' then raise exception 'FAIL 22: %', v; end if;
  perform public.staff_confirm_food_order(id_t);
  perform public.staff_update_food_order_status(id_t, 'PREPARING');
  perform public.staff_update_food_order_status(id_t, 'READY');
  ok := false;
  begin perform public.staff_update_food_order_status(id_t, 'OUT_FOR_DELIVERY'); exception when others then ok := sqlerrm like 'Order cannot move%'; end;
  if not ok then raise exception 'FAIL 22: takeaway went out for delivery'; end if;
  v := public.staff_cancel_food_order(id_s, 'Customer phoned');
  if v ->> 'status' <> 'CANCELLED' or v ->> 'cancellation_financial_outcome' <> 'REFUND_ELIGIBLE' then raise exception 'FAIL 25: staff cancel: %', v; end if;

  -- ===== 25, 26: cancellation outcome is calculated by the backend =====
  perform set_config('request.jwt.claims', anon_claims, true);
  set local role anon;
  v := public.customer_cancel_food_order(ref_r, '9124 0001', 'GUEST.A@example.com', 'Change of plans');
  if v ->> 'status' <> 'CANCELLED' or v ->> 'cancellation_financial_outcome' <> 'REFUND_ELIGIBLE' then raise exception 'FAIL 25: %', v; end if;
  begin perform public.customer_cancel_food_order(ref_a, '91240001', 'guest.a@example.com'); msg2 := 'no error'; exception when others then msg2 := sqlerrm; end;
  if msg2 <> msg1 then raise exception 'FAIL 25: a completed order was cancelled: %', msg2; end if;
  r := public.create_food_order(base || jsonb_build_object('delivery_window_id', w17));
  ref_c := r -> 'order' ->> 'order_reference';
  v := public.customer_cancel_food_order(ref_c, '91240001', 'guest.a@example.com');
  if v ->> 'cancellation_financial_outcome' <> 'NOT_APPLICABLE' then raise exception 'FAIL 25: unpaid cancel: %', v; end if;

  reset role;
  perform set_config('request.jwt.claims', anon_claims, true);
  -- two paid orders for Monday 18:00, cancelled 24h01m and 23h59m before
  r := public.food_order_place(base || jsonb_build_object('delivery_window_id', w18), null, true, null);
  select id into id_y from public.food_orders where order_reference = r -> 'order' ->> 'order_reference';
  r := public.food_order_place(base || jsonb_build_object('delivery_window_id', w18), null, true, null);
  select id into id_z from public.food_orders where order_reference = r -> 'order' ->> 'order_reference';
  perform public.record_food_order_payment(id_y, 'SUCCEEDED', 'stripe', 'pi_test_y', 3488);
  perform public.record_food_order_payment(id_z, 'SUCCEEDED', 'stripe', 'pi_test_z', 3488);
  row_o := public.food_order_cancel(id_y, true, null, 'cancelled_by_customer',
             ((d1 + time '18:00') at time zone 'Asia/Singapore') - interval '24 hours 1 minute');
  if row_o.cancellation_financial_outcome <> 'REFUND_ELIGIBLE' then raise exception 'FAIL 25: % ', row_o.cancellation_financial_outcome; end if;
  row_o := public.food_order_cancel(id_z, true, null, 'cancelled_by_customer',
             ((d1 + time '18:00') at time zone 'Asia/Singapore') - interval '23 hours 59 minutes');
  if row_o.cancellation_financial_outcome <> 'CREDIT_NOTE_PREFERRED' or not row_o.cancelled_by_customer then
    raise exception 'FAIL 26: %', row_o.cancellation_financial_outcome; end if;

  -- ===== stored quote details =====
  if not exists (select 1 from public.food_order_delivery_details where order_id = id_r and restricted_status = 'APPROVED'
                 and restricted_fee_cents = 2500 and restricted_confirmed_by = t2 and base_delivery_fee_cents = 1200
                 and restricted_reason = 'Test restricted area') then
    raise exception 'FAIL 21: quote details not stored'; end if;
  if not exists (select 1 from public.food_order_delivery_charges where order_id = id_a and reason = 'WRONG_ADDRESS'
                 and amount_cents = 1850 and not included_in_total and recorded_by = t2) then
    raise exception 'FAIL 23b: later charge not recorded'; end if;
  if (select count(*) from public.food_order_status_history where order_id = id_a) <> 8 then
    raise exception 'FAIL 30: status history has % steps', (select count(*) from public.food_order_status_history where order_id = id_a); end if;

  -- ===== 30: audit =====
  for msg2 in select unnest(array['created', 'fulfilment_requested', 'fee_calculated', 'restricted_location_detected',
      'restricted_quote_approved', 'restricted_quote_rejected', 'specific_time_approved', 'specific_time_rejected',
      'delivery_charge_added', 'payment_succeeded', 'payment_failed', 'confirmed', 'status_preparing', 'status_ready',
      'status_out_for_delivery', 'status_completed', 'cancelled_by_customer', 'cancelled_by_staff']) loop
    if not exists (select 1 from public.audit_log where entity_type = 'food_orders' and action = 'food_orders.' || msg2) then
      raise exception 'FAIL 30: no audit entry for %', msg2; end if;
  end loop;
  if not exists (select 1 from public.audit_log where action = 'food_orders.restricted_quote_approved' and actor_user_id = t2) then
    raise exception 'FAIL 30: approval has no actor'; end if;
  if not exists (select 1 from public.audit_log where entity_type = 'food_order_delivery_charges') then raise exception 'FAIL 30: charge rows not audited'; end if;

  -- ===== 31, 32, 33: everything else untouched =====
  delete from public.customer_addresses where id = addr_id;
  if (select count(*) from public.reservations) <> n_res or (select count(*) from public.tingkat_orders) <> n_tk
     or (select count(*) from public.customers) <> n_cust or (select count(*) from public.customer_accounts) <> n_links
     or (select count(*) from public.customer_addresses) <> n_addr or (select count(*) from public.payments) <> n_pay then
    raise exception 'FAIL 31-33: another area changed'; end if;

  raise exception 'STAGE 3A TESTS PASSED - all test rows rolled back';
end $$;
