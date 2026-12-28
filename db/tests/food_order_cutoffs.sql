-- Rule check for the same-day cutoff groups (Delivery + Takeaway). Run it as one statement with
-- the data-change tool. It always ends with an exception so every row it creates is rolled back:
--   "CUTOFF TESTS PASSED - all test rows rolled back"  = success
--   "FAIL n: ..."                                      = that rule is broken
-- Lunch group (windows 11-12, 12-1, 1-2; pickup at or before 2:00 PM): order before 9:00 AM.
-- Evening group (windows 4-5, 5-6, 6-7; pickup after 2:00 PM): order before 2:00 PM.
-- The time of ordering is passed in as a chosen "now"; it never calls place_tingkat_order.
do $$
declare
  sg_today date := (now() at time zone 'Asia/Singapore')::date;
  day date; t_0850 timestamptz; t_0859 timestamptz; t_0900 timestamptz; t_1359 timestamptz; t_1400 timestamptz;
  cat uuid; item uuid; items jsonb; base jsonb; take jsonb; q jsonb; r jsonb;
  w uuid; s time; i integer;
  n_orders integer; n_res integer; n_tk integer; n_cust integer; n_links integer; n_addr integer; n_pay integer; n_perm integer;
begin
  select count(*) into n_orders from public.food_orders;
  select count(*) into n_res from public.reservations;
  select count(*) into n_tk from public.tingkat_orders;
  select count(*) into n_cust from public.customers;
  select count(*) into n_links from public.customer_accounts;
  select count(*) into n_addr from public.customer_addresses;
  select count(*) into n_pay from public.payments;
  select count(*) into n_perm from public.staff_permissions;

  -- a Thursday at least a week ahead, used as "today" (not a Friday, so every window is offered)
  day := sg_today + ((4 - extract(isodow from sg_today)::integer + 7) % 7) + 7;
  t_0850 := (day + time '08:50') at time zone 'Asia/Singapore';
  t_0859 := (day + time '08:59') at time zone 'Asia/Singapore';
  t_0900 := (day + time '09:00') at time zone 'Asia/Singapore';
  t_1359 := (day + time '13:59') at time zone 'Asia/Singapore';
  t_1400 := (day + time '14:00') at time zone 'Asia/Singapore';

  insert into public.menu_categories (name) values ('ZZ Cutoff Test') returning id into cat;
  insert into public.menu_items (category_id, name, base_price_cents, gst_applicable) values (cat, 'ZZ Cutoff Item', 1000, true) returning id into item;
  items := jsonb_build_array(jsonb_build_object('menu_item_id', item, 'quantity', 1));
  base := jsonb_build_object('order_type', 'DELIVERY', 'fulfilment_date', day,
    'delivery_address', '10 Test Street', 'postal_code', '560123',
    'guest_name', 'Cutoff Guest', 'guest_email', 'cutoff.guest@example.com', 'guest_mobile', '+65 9124 0009',
    'items', items);
  take := jsonb_build_object('order_type', 'TAKEAWAY', 'fulfilment_date', day,
    'guest_name', 'Cutoff Guest', 'guest_email', 'cutoff.guest@example.com', 'guest_mobile', '+65 9124 0009',
    'items', items);

  -- ===== 1-4: lunch windows 11-12, 12-1, 1-2: accepted before 9:00 AM, refused from 9:00 AM =====
  i := 0;
  foreach s in array array['11:00', '12:00', '13:00']::time[] loop
    i := i + 1;
    select id into w from public.delivery_windows where start_time = s and is_active;
    if w is null then raise exception 'FAIL 0: window % missing', s; end if;
    q := public.food_order_evaluate(base || jsonb_build_object('delivery_window_id', w), null, true, t_0859);
    if not (q ->> 'ok')::boolean or (q ->> 'delivery_fee_cents')::int <> 1200 or q ->> 'status' <> 'AWAITING_PAYMENT' then
      raise exception 'FAIL 4: window % at 8:59 AM: %', s, q; end if;
    q := public.food_order_evaluate(base || jsonb_build_object('delivery_window_id', w), null, true, t_0900);
    if coalesce(q ->> 'reason', '') <> 'same_day_cutoff_passed' then raise exception 'FAIL %: window % at 9:00 AM: %', i, s, q; end if;
    q := public.food_order_evaluate(base || jsonb_build_object('delivery_window_id', w), null, true, t_1359);
    if coalesce(q ->> 'reason', '') <> 'same_day_cutoff_passed' then raise exception 'FAIL %: window % at 1:59 PM: %', i, s, q; end if;
    -- a later day is not affected
    q := public.food_order_evaluate(base || jsonb_build_object('delivery_window_id', w, 'fulfilment_date', day + 4), null, true, t_1400);
    if not (q ->> 'ok')::boolean then raise exception 'FAIL 4: window % on a later day: %', s, q; end if;
  end loop;

  -- ===== 5-7: evening windows 4-5, 5-6, 6-7: accepted before 2:00 PM, refused from 2:00 PM =====
  i := 4;
  foreach s in array array['16:00', '17:00', '18:00']::time[] loop
    i := i + 1;
    select id into w from public.delivery_windows where start_time = s and is_active;
    if w is null then raise exception 'FAIL 0: window % missing', s; end if;
    q := public.food_order_evaluate(base || jsonb_build_object('delivery_window_id', w), null, true, t_0900);
    if not (q ->> 'ok')::boolean then raise exception 'FAIL %: window % at 9:00 AM: %', i, s, q; end if;
    q := public.food_order_evaluate(base || jsonb_build_object('delivery_window_id', w), null, true, t_1359);
    if not (q ->> 'ok')::boolean or (q ->> 'delivery_fee_cents')::int <> 1200 then raise exception 'FAIL %: window % at 1:59 PM: %', i, s, q; end if;
    q := public.food_order_evaluate(base || jsonb_build_object('delivery_window_id', w), null, true, t_1400);
    if coalesce(q ->> 'reason', '') <> 'same_day_cutoff_passed' then raise exception 'FAIL %: window % at 2:00 PM: %', i, s, q; end if;
  end loop;

  -- ===== 8: takeaway at or before 2:00 PM follows the 9:00 AM cutoff =====
  foreach s in array array['11:45', '12:00', '13:30', '14:00']::time[] loop
    q := public.food_order_evaluate(take || jsonb_build_object('pickup_time', to_char(s, 'HH24:MI')), null, true, t_0859);
    if not (q ->> 'ok')::boolean or (q ->> 'delivery_fee_cents')::int <> 0 then raise exception 'FAIL 8: pickup % at 8:59 AM: %', s, q; end if;
    q := public.food_order_evaluate(take || jsonb_build_object('pickup_time', to_char(s, 'HH24:MI')), null, true, t_0900);
    if coalesce(q ->> 'reason', '') <> 'same_day_cutoff_passed' then raise exception 'FAIL 8: pickup % at 9:00 AM: %', s, q; end if;
  end loop;

  -- ===== 9: takeaway after 2:00 PM follows the 2:00 PM cutoff =====
  foreach s in array array['14:15', '16:00', '19:30']::time[] loop
    q := public.food_order_evaluate(take || jsonb_build_object('pickup_time', to_char(s, 'HH24:MI')), null, true, t_0900);
    if not (q ->> 'ok')::boolean then raise exception 'FAIL 9: pickup % at 9:00 AM: %', s, q; end if;
    q := public.food_order_evaluate(take || jsonb_build_object('pickup_time', to_char(s, 'HH24:MI')), null, true, t_1359);
    if not (q ->> 'ok')::boolean then raise exception 'FAIL 9: pickup % at 1:59 PM: %', s, q; end if;
    q := public.food_order_evaluate(take || jsonb_build_object('pickup_time', to_char(s, 'HH24:MI')), null, true, t_1400);
    if coalesce(q ->> 'reason', '') <> 'same_day_cutoff_passed' then raise exception 'FAIL 9: pickup % at 2:00 PM: %', s, q; end if;
  end loop;

  -- the pickup must still be in the future, even before the cutoff
  q := public.food_order_evaluate(take || jsonb_build_object('pickup_time', '08:45'), null, true, t_0850);
  if coalesce(q ->> 'reason', '') <> 'time_in_past' then raise exception 'FAIL 8: a pickup in the past was accepted: %', q; end if;

  -- the same rule decides real order placement, and staff may still bypass it
  select id into w from public.delivery_windows where start_time = '13:00' and is_active;
  r := public.food_order_place(base || jsonb_build_object('delivery_window_id', w), gen_random_uuid(), true, null, t_0900);
  if (r ->> 'created')::boolean or coalesce(r ->> 'reason', '') <> 'same_day_cutoff_passed' then raise exception 'FAIL 3: 1-2 order placed at 9:00 AM: %', r; end if;
  r := public.food_order_place(base || jsonb_build_object('delivery_window_id', w), gen_random_uuid(), true, null, t_0859);
  if not (r ->> 'created')::boolean then raise exception 'FAIL 4: 1-2 order refused at 8:59 AM: %', r; end if;
  q := public.food_order_evaluate(base || jsonb_build_object('delivery_window_id', w), null, false, t_1359);
  if not (q ->> 'ok')::boolean then raise exception 'FAIL 4: staff bypass: %', q; end if;

  -- ===== 11: nothing else changed =====
  if (select count(*) from public.reservations) <> n_res or (select count(*) from public.tingkat_orders) <> n_tk
     or (select count(*) from public.customers) <> n_cust or (select count(*) from public.customer_accounts) <> n_links
     or (select count(*) from public.customer_addresses) <> n_addr or (select count(*) from public.payments) <> n_pay
     or (select count(*) from public.staff_permissions) <> n_perm or (select count(*) from public.food_orders) <> n_orders + 1 then
    raise exception 'FAIL 11: another area changed'; end if;

  raise exception 'CUTOFF TESTS PASSED - all test rows rolled back';
end $$;
