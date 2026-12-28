-- Rule check for Mini Buffet V1 (backend). Run it as one statement with the data-change tool.
-- It always ends with an exception so every row it creates is rolled back:
--   "MINI BUFFET TESTS PASSED - all test rows rolled back"  = success
--   "FAIL n: ..."                                           = that rule is broken
-- Needs the owner account and two other signed-in accounts linked to a customer.
-- It never calls place_tingkat_order.
do $$
declare
  o uuid; t1 uuid; t2 uuid; c1 uuid; c2 uuid;
  today date := (now() at time zone 'Asia/Singapore')::date;
  d1 date := (now() at time zone 'Asia/Singapore')::date + 1;
  d_norm date; d_ph date;
  win uuid; addr uuid;
  tpl text := '[{"package_code":"MINI_BUFFET_NASI_%s","pax":%s}]';
  p45 jsonb := '[{"package_code":"MINI_BUFFET_NASI_AMBENG","pax":15},{"package_code":"MINI_BUFFET_NASI_RAWON","pax":15},{"package_code":"MINI_BUFFET_NASI_KAMPONG","pax":15}]';
  p35 jsonb := '[{"package_code":"MINI_BUFFET_NASI_AMBENG","pax":15},{"package_code":"MINI_BUFFET_NASI_KAMPONG","pax":20}]';
  sp jsonb := '{"specific_time":"14:30"}';
  base jsonb; b50 jsonb; q jsonb; r jsonb; r2 jsonb; v jsonb;
  ref_a text; ref_b text; ref_c text; id_a uuid; id_b uuid; id_c uuid;
  n integer; n2 integer; nm text; ok boolean; req uuid := gen_random_uuid();
  n_res integer; n_tk integer; n_food integer; n_cat integer; n_cust integer; n_links integer; n_addr integer; n_pay integer;
  cat_sig text;
  anon_claims text := '{"role":"anon"}'; o_claims text; t1_claims text; t2_claims text;
  row_o public.mini_buffet_orders;
begin
  select r_.user_id into o from public.user_roles r_ where r_.role = 'admin' order by r_.user_id limit 1;
  select a_.user_id, a_.customer_id into t1, c1 from public.customer_accounts a_
    where not exists (select 1 from public.user_roles u where u.user_id = a_.user_id)
      and not exists (select 1 from public.staff_permissions s where s.user_id = a_.user_id)
    order by a_.created_at limit 1;
  select a_.user_id, a_.customer_id into t2, c2 from public.customer_accounts a_
    where a_.user_id <> t1
      and not exists (select 1 from public.user_roles u where u.user_id = a_.user_id)
      and not exists (select 1 from public.staff_permissions s where s.user_id = a_.user_id)
    order by a_.created_at limit 1;
  if o is null or t1 is null or t2 is null then raise exception 'SETUP: need the owner and two linked non-staff accounts'; end if;
  o_claims := json_build_object('sub', o, 'role', 'authenticated')::text;
  t1_claims := json_build_object('sub', t1, 'role', 'authenticated')::text;
  t2_claims := json_build_object('sub', t2, 'role', 'authenticated')::text;
  select count(*) into n_res from public.reservations;
  select count(*) into n_tk from public.tingkat_orders;
  select count(*) into n_food from public.food_orders;
  select count(*) into n_cat from public.catering_orders;
  select count(*) into n_cust from public.customers;
  select count(*) into n_links from public.customer_accounts;
  select count(*) into n_addr from public.customer_addresses;
  select count(*) into n_pay from public.payments;
  select md5(string_agg(to_jsonb(p)::text, '|' order by p.code)) into cat_sig from public.package_menus p where p.service = 'CATERING';

  -- two dates with no holiday flag; the second becomes a public holiday for this run only
  select g::date into d_norm from generate_series(today + 2, today + 40, interval '1 day') g
    where not exists (select 1 from public.delivery_date_flags f where f.flag_date = g::date) order by g limit 1;
  select g::date into d_ph from generate_series(d_norm + 1, today + 45, interval '1 day') g
    where not exists (select 1 from public.delivery_date_flags f where f.flag_date = g::date) order by g limit 1;
  select id into win from public.delivery_windows where is_active and start_time = time '11:00' and excluded_isodow = '{}' limit 1;
  if d_norm is null or d_ph is null or win is null then raise exception 'SETUP: need two unflagged dates and the 11:00 window'; end if;
  insert into public.delivery_date_flags (flag_date, flag_type) values (d_ph, 'PUBLIC_HOLIDAY');
  insert into public.customer_addresses (customer_id, label, address, postal_code)
    values (c1, 'ZZ MB test', '9 Saved Lane', '654321') returning id into addr;

  -- ===== 1, 2: three Mini Buffet packages; Catering rows untouched =====
  if (select count(*) from public.package_menus where service = 'MINI_BUFFET') <> 3
     or (select count(*) from public.package_menus where service = 'MINI_BUFFET' and is_active and min_pax = 15
           and pax_step = 5 and max_pax is null and cardinality(included_items) = 10) <> 3
     or (select block_base_price_cents::text || '/' || block_step_price_cents from public.package_menus where code = 'MINI_BUFFET_NASI_KAMPONG') <> '36000/12000'
     or (select block_base_price_cents::text || '/' || block_step_price_cents from public.package_menus where code = 'MINI_BUFFET_NASI_AMBENG') <> '30000/10000'
     or (select block_base_price_cents::text || '/' || block_step_price_cents from public.package_menus where code = 'MINI_BUFFET_NASI_RAWON') <> '30000/10000'
     or (select included_items[2] || '|' || included_items[10] from public.package_menus where code = 'MINI_BUFFET_NASI_RAWON') <> 'Kuah Rawon + Tetel|Ice Jelly Cocktail'
     or exists (select 1 from public.package_menu_courses c join public.package_menus p on p.id = c.package_id where p.service = 'MINI_BUFFET') then
    raise exception 'FAIL 1: Mini Buffet seed is not as expected'; end if;
  if (select count(*) from public.package_menus where service = 'CATERING' and min_pax = 50 and included_items is null
        and block_base_price_cents is null and block_step_price_cents is null and updated_at = created_at) <> 3
     or (select string_agg(base_price_per_pax_cents::text, ',' order by display_order) from public.package_menus where service = 'CATERING') <> '2000,1900,2000'
     or (select count(*) from public.package_menu_courses) <> 24 or (select count(*) from public.package_menu_options) <> 115 then
    raise exception 'FAIL 2: Catering catalogue changed'; end if;

  base := jsonb_build_object('packages', format(tpl, 'KAMPONG', 15)::jsonb,
    'delivery_date', d_norm, 'delivery_window_id', win,
    'delivery_address', '1 Test Road', 'postal_code', '123456',
    'customer_name', 'Guest MB', 'customer_email', 'Guest.MB@Example.com', 'customer_mobile', '+65 9124 0188');
  b50 := base || jsonb_build_object('packages', format(tpl, 'KAMPONG', 50)::jsonb);

  perform set_config('request.jwt.claims', anon_claims, true);
  set local role anon;

  -- ===== 38: signed-out visitors cannot read the tables, only the package function =====
  foreach nm in array array['mini_buffet_orders', 'mini_buffet_order_packages', 'package_menus'] loop
    ok := false;
    begin execute format('select count(*) from public.%I', nm) into n;
    exception when insufficient_privilege then ok := true; end;
    if not ok then raise exception 'FAIL 38: anon read %', nm; end if;
  end loop;
  q := public.get_mini_buffet_packages();
  if jsonb_array_length(q -> 'packages') <> 3 or (q -> 'pricing' ->> 'gst_rate_bp')::int <> 900
     or (q -> 'packages' -> 0 ->> 'code') <> 'MINI_BUFFET_NASI_KAMPONG' or (q -> 'packages' -> 0 ->> 'base_15_pax_cents')::int <> 36000
     or (q -> 'packages' -> 0 ->> 'add_5_pax_cents')::int <> 12000 or jsonb_array_length(q -> 'packages' -> 0 -> 'included_items') <> 10
     or (q -> 'packages' -> 0 ->> 'min_pax')::int <> 15 or (q -> 'packages' -> 0 ->> 'pax_step')::int <> 5
     or jsonb_array_length(q -> 'complimentary_items') <> 1 then raise exception 'FAIL 1: package list %', q; end if;

  -- ===== 3, 15, 18, 26: 15 pax Nasi Kampong, standard window, normal date =====
  q := public.quote_mini_buffet_order(base);
  if not (q ->> 'ok')::boolean or (q ->> 'food_subtotal_cents')::int <> 36000 or (q ->> 'delivery_fee_cents')::int <> 1700
     or (q ->> 'gst_cents')::int <> 3393 or (q ->> 'total_cents')::int <> 41093 or (q ->> 'total_pax')::int <> 15
     or q ->> 'status' <> 'AWAITING_PAYMENT' then raise exception 'FAIL 3/18/26: %', q; end if;
  if jsonb_array_length(q -> 'complimentary_items') <> 1 or q -> 'complimentary_items' -> 0 ->> 'name' <> 'Hot Teh Tarik 3L'
     or (q -> 'complimentary_items' -> 0 ->> 'quantity')::int <> 1 or (q -> 'complimentary_items' -> 0 ->> 'price_cents')::int <> 0
     or not (q ->> 'complimentary_teh_tarik_3l')::boolean then raise exception 'FAIL 15: %', q -> 'complimentary_items'; end if;

  -- ===== 3-8, 11: block pricing =====
  for nm, n, n2 in select * from (values ('KAMPONG', 15, 36000), ('KAMPONG', 20, 48000), ('KAMPONG', 25, 60000),
      ('KAMPONG', 30, 72000), ('AMBENG', 15, 30000), ('AMBENG', 20, 40000), ('AMBENG', 25, 50000), ('AMBENG', 30, 60000),
      ('RAWON', 15, 30000), ('RAWON', 20, 40000), ('RAWON', 100, 200000)) t(a, b, c) loop
    q := public.quote_mini_buffet_order(base || jsonb_build_object('packages', format(tpl, nm, n)::jsonb));
    if not (q ->> 'ok')::boolean or (q ->> 'food_subtotal_cents')::int <> n2
       or (q -> 'packages' -> 0 ->> 'line_subtotal_cents')::int <> n2 then raise exception 'FAIL 3-8/11: % % -> %', nm, n, q; end if;
  end loop;
  -- ===== 9, 10: below 15, or not a step of 5 =====
  foreach n in array array[0, 5, 10, 14, 16, 17, 18, 19, 21, 24] loop
    q := public.quote_mini_buffet_order(base || jsonb_build_object('packages', format(tpl, 'AMBENG', n)::jsonb));
    nm := case when n < 15 then 'below_min_pax' else 'invalid_pax_step' end;
    if (q ->> 'ok')::boolean or q ->> 'reason' <> nm then
      raise exception 'FAIL 9/10: % pax -> %', n, q; end if;
  end loop;
  q := public.quote_mini_buffet_order(base || '{"packages":[]}');
  if (q ->> 'ok')::boolean or q ->> 'reason' <> 'package_required' then raise exception 'FAIL: no package accepted %', q; end if;
  q := public.quote_mini_buffet_order(base || '{"packages":[{"package_code":"NUSANTARA_HERITAGE","pax":50}]}');
  if (q ->> 'ok')::boolean or q ->> 'reason' <> 'invalid_package' then raise exception 'FAIL: catering package accepted %', q; end if;

  -- ===== 12, 14, 16: two packages combine; one Teh Tarik for the whole order =====
  q := public.quote_mini_buffet_order(base || jsonb_build_object('packages', p35));
  if not (q ->> 'ok')::boolean or (q ->> 'total_pax')::int <> 35 or (q ->> 'food_subtotal_cents')::int <> 78000
     or (q ->> 'delivery_fee_cents')::int <> 1700 or (q ->> 'gst_cents')::int <> 7173 or (q ->> 'total_cents')::int <> 86873
     or jsonb_array_length(q -> 'packages') <> 2 or jsonb_array_length(q -> 'complimentary_items') <> 1 then
    raise exception 'FAIL 12/14/16: %', q; end if;
  -- ===== 13: the same package twice =====
  q := public.quote_mini_buffet_order(base || '{"packages":[{"package_code":"MINI_BUFFET_NASI_AMBENG","pax":15},{"package_code":"mini_buffet_nasi_ambeng","pax":20}]}');
  if (q ->> 'ok')::boolean or q ->> 'reason' <> 'duplicate_package' then raise exception 'FAIL 13: %', q; end if;
  -- ===== 17, 27, 28, 39: nothing the browser sends changes price, fee, payment or the free drink =====
  q := public.quote_mini_buffet_order(base || '{"total_cents":1,"delivery_fee_cents":0,"gst_cents":0,"gst_rate_bp":0,"food_subtotal_cents":1,"status":"CONFIRMED","payment_status":"PAID","paid_cents":99999,"complimentary_teh_tarik_3l":false,"complimentary_items":[{"name":"Hot Teh Tarik 3L","quantity":5}],"packages":[{"package_code":"MINI_BUFFET_NASI_KAMPONG","pax":15,"line_subtotal_cents":1,"base_15_pax_cents":1,"add_5_pax_cents":0}]}');
  if (q ->> 'total_cents')::int <> 41093 or (q ->> 'delivery_fee_cents')::int <> 1700 or (q ->> 'gst_rate_bp')::int <> 900
     or q ->> 'status' <> 'AWAITING_PAYMENT' or q ->> 'payment_status' <> 'AWAITING_PAYMENT' or q ? 'paid_cents'
     or jsonb_array_length(q -> 'complimentary_items') <> 1 or (q -> 'complimentary_items' -> 0 ->> 'quantity')::int <> 1
     or not (q ->> 'complimentary_teh_tarik_3l')::boolean then raise exception 'FAIL 17/27/28: %', q; end if;

  -- ===== 19-24: delivery fees =====
  q := public.quote_mini_buffet_order(base || jsonb_build_object('delivery_date', d_ph));
  if (q ->> 'delivery_fee_cents')::int <> 2000 or q ->> 'date_flag' <> 'PUBLIC_HOLIDAY' then raise exception 'FAIL 19: %', q; end if;
  q := public.quote_mini_buffet_order((base - 'delivery_window_id') || sp);
  if (q ->> 'delivery_fee_cents')::int <> 2400 or not (q ->> 'is_specific_time')::boolean
     or q ->> 'requested_specific_time' <> '14:30' or q ->> 'status' <> 'AWAITING_PAYMENT' then raise exception 'FAIL 20: %', q; end if;
  q := public.quote_mini_buffet_order((base - 'delivery_window_id') || sp || jsonb_build_object('delivery_date', d_ph));
  if (q ->> 'delivery_fee_cents')::int <> 2700 then raise exception 'FAIL 21: %', q; end if;
  q := public.quote_mini_buffet_order(base || sp);
  if (q ->> 'ok')::boolean then raise exception 'FAIL: window and specific time together accepted'; end if;
  q := public.quote_mini_buffet_order(base || jsonb_build_object('packages', format(tpl, 'KAMPONG', 40)::jsonb));
  if (q ->> 'delivery_fee_cents')::int <> 1700 then raise exception 'FAIL 22: 40 pax standard %', q; end if;
  q := public.quote_mini_buffet_order((base - 'delivery_window_id') || sp || jsonb_build_object('packages', format(tpl, 'KAMPONG', 40)::jsonb));
  if (q ->> 'delivery_fee_cents')::int <> 2400 then raise exception 'FAIL 22: 40 pax specific %', q; end if;
  q := public.quote_mini_buffet_order(base || jsonb_build_object('packages', p45));
  if (q ->> 'total_pax')::int <> 45 or (q ->> 'delivery_fee_cents')::int <> 1700 or (q -> 'delivery_fee_breakdown' ->> 'bulk_order')::boolean
     or (q ->> 'food_subtotal_cents')::int <> 96000 then raise exception 'FAIL 23: %', q; end if;
  q := public.quote_mini_buffet_order(b50);
  if (q ->> 'delivery_fee_cents')::int <> 2700 or not (q -> 'delivery_fee_breakdown' ->> 'bulk_order')::boolean
     or (q ->> 'food_subtotal_cents')::int <> 120000 or (q ->> 'gst_cents')::int <> 11043 then raise exception 'FAIL 24: %', q; end if;
  q := public.quote_mini_buffet_order(b50 || jsonb_build_object('delivery_date', d_ph));
  if (q ->> 'delivery_fee_cents')::int <> 2700 then raise exception 'FAIL 24: 50 pax Eve/PH %', q; end if;
  q := public.quote_mini_buffet_order((b50 - 'delivery_window_id') || sp);
  if (q ->> 'delivery_fee_cents')::int <> 2700 then raise exception 'FAIL 24: 50 pax specific %', q; end if;
  q := public.quote_mini_buffet_order((b50 - 'delivery_window_id') || sp || jsonb_build_object('delivery_date', d_ph));
  if (q ->> 'delivery_fee_cents')::int <> 2700 then raise exception 'FAIL 24: 50 pax specific Eve/PH %', q; end if;

  -- ===== 29, 30: at least one calendar day ahead =====
  q := public.quote_mini_buffet_order(base || jsonb_build_object('delivery_date', today));
  if (q ->> 'ok')::boolean or q ->> 'reason' <> 'lead_time_too_short' then raise exception 'FAIL 29: %', q; end if;
  q := public.quote_mini_buffet_order((base - 'delivery_window_id') || jsonb_build_object('delivery_date', today, 'specific_time', '23:59'));
  if (q ->> 'ok')::boolean then raise exception 'FAIL 29: same-day specific time accepted'; end if;
  q := public.quote_mini_buffet_order(base || jsonb_build_object('delivery_date', today - 1));
  if (q ->> 'ok')::boolean then raise exception 'FAIL 29: past date accepted'; end if;
  q := public.quote_mini_buffet_order(base || jsonb_build_object('delivery_date', d1));
  if not (q ->> 'ok')::boolean then raise exception 'FAIL 30: %', q; end if;
  -- ===== 31: delivery only =====
  q := public.quote_mini_buffet_order(base || '{"order_type":"TAKEAWAY"}');
  if (q ->> 'ok')::boolean or q ->> 'reason' <> 'delivery_only' then raise exception 'FAIL 31a: %', q; end if;
  q := public.quote_mini_buffet_order(base - 'delivery_address');
  if (q ->> 'ok')::boolean or q ->> 'reason' <> 'invalid_address' then raise exception 'FAIL 31b: %', q; end if;
  q := public.quote_mini_buffet_order(base - 'delivery_window_id');
  if (q ->> 'ok')::boolean or q ->> 'reason' <> 'delivery_time_required' then raise exception 'FAIL 31c: %', q; end if;
  -- ===== 32: a saved address must belong to the signed-in customer =====
  q := public.quote_mini_buffet_order(base || jsonb_build_object('saved_address_id', addr));
  if (q ->> 'ok')::boolean or q ->> 'reason' <> 'invalid_address' then raise exception 'FAIL 32: guest used a saved address %', q; end if;

  -- ===== guest order A, tampered, sent twice (33) =====
  r := public.create_mini_buffet_order(base || '{"total_cents":1,"paid_cents":99999,"status":"CONFIRMED","payment_status":"PAID","internal_notes":"x","complimentary_teh_tarik_3l":false,"customer_notes":"Less spicy if possible"}', req);
  if not (r ->> 'created')::boolean then raise exception 'FAIL create A: %', r; end if;
  ref_a := r -> 'order' ->> 'order_reference';
  if ref_a !~ '^PU3M-[A-HJ-NP-Z2-9]{8}$' or (r -> 'order' ->> 'total_cents')::int <> 41093
     or r -> 'order' ->> 'status' <> 'AWAITING_PAYMENT' or r -> 'order' ->> 'payment_status' <> 'AWAITING_PAYMENT'
     or (r -> 'order' ->> 'paid_cents')::int <> 0 or r -> 'order' ? 'internal_notes' or r -> 'order' ? 'payment_reference'
     or jsonb_array_length(r -> 'order' -> 'packages') <> 1 or jsonb_array_length(r -> 'order' -> 'complimentary_items') <> 1
     or not (r -> 'order' ->> 'can_cancel')::boolean then raise exception 'FAIL 27/39: %', r; end if;
  r2 := public.create_mini_buffet_order(base, req);
  if (r2 ->> 'created')::boolean or not (r2 ->> 'duplicate')::boolean or r2 -> 'order' ->> 'order_reference' <> ref_a then
    raise exception 'FAIL 33: %', r2; end if;
  r2 := public.create_mini_buffet_order(base || '{"customer_mobile":"91240000"}', req);
  if (r2 ->> 'created')::boolean or r2 ->> 'reason' <> 'duplicate_request' or r2 ? 'order' then raise exception 'FAIL 33: other contact %', r2; end if;
  r2 := public.create_mini_buffet_order(base || '{"customer_mobile":"12"}', null);
  if (r2 ->> 'created')::boolean or r2 ->> 'reason' <> 'invalid_contact' then raise exception 'FAIL contact: %', r2; end if;
  r2 := public.create_mini_buffet_order(base || jsonb_build_object('delivery_date', today), null);
  if (r2 ->> 'created')::boolean or r2 ->> 'reason' <> 'lead_time_too_short' then raise exception 'FAIL 29: same-day order created %', r2; end if;
  -- guest order C: two packages
  r2 := public.create_mini_buffet_order(base || jsonb_build_object('packages', p35, 'customer_mobile', '91240199'), null);
  if not (r2 ->> 'created')::boolean or (r2 -> 'order' ->> 'total_cents')::int <> 86873
     or jsonb_array_length(r2 -> 'order' -> 'complimentary_items') <> 1 then raise exception 'FAIL create C: %', r2; end if;
  ref_c := r2 -> 'order' ->> 'order_reference';

  -- ===== 34: guest lookup needs reference + mobile + email =====
  v := public.lookup_mini_buffet_order(lower(ref_a), '9124 0188', 'GUEST.MB@example.com');
  if v is null or v ->> 'order_reference' <> ref_a then raise exception 'FAIL 34: full match not found'; end if;
  if public.lookup_mini_buffet_order(ref_a, '91240000', 'guest.mb@example.com') is not null
     or public.lookup_mini_buffet_order(ref_a, '91240188', 'other@example.com') is not null
     or public.lookup_mini_buffet_order(ref_a, '91240188', '') is not null
     or public.lookup_mini_buffet_order(ref_a, null, 'guest.mb@example.com') is not null
     or public.lookup_mini_buffet_order(ref_c, '91240188', 'guest.mb@example.com') is not null
     or public.lookup_mini_buffet_order('PU3M-ZZZZZZZZ', '91240188', 'guest.mb@example.com') is not null then
    raise exception 'FAIL 34: partial match returned an order'; end if;
  -- ===== 39: visitors cannot reach the payment or staff functions =====
  foreach nm in array array['select public.mini_buffet_apply_payment(gen_random_uuid(), 1)',
      'select public.staff_reconcile_mini_buffet_paid_total(gen_random_uuid(), 1)',
      'select public.mini_buffet_transition(gen_random_uuid(), ''PAID'', ''x'')',
      'select public.get_my_mini_buffet_orders()'] loop
    ok := false;
    begin execute nm;
    exception when insufficient_privilege then ok := true; end;
    if not ok then raise exception 'FAIL 39: anon ran %', nm; end if;
  end loop;
  reset role;

  select id into id_a from public.mini_buffet_orders where order_reference = ref_a;
  select id into id_c from public.mini_buffet_orders where order_reference = ref_c;
  select * into row_o from public.mini_buffet_orders where id = id_a;
  if row_o.customer_id is not null or row_o.customer_email <> 'guest.mb@example.com' or row_o.customer_mobile <> '91240188'
     or row_o.internal_notes is not null or not row_o.complimentary_teh_tarik_3l or row_o.paid_cents <> 0
     or row_o.window_start <> time '11:00' or row_o.requested_specific_time is not null
     or (select count(*) from public.mini_buffet_orders where client_request_id = req) <> 1 then
    raise exception 'FAIL create A row: %', to_jsonb(row_o); end if;
  if (select count(*) from public.mini_buffet_order_packages where order_id = id_c) <> 2
     or (select line_subtotal_cents from public.mini_buffet_order_packages where order_id = id_c and package_code = 'MINI_BUFFET_NASI_KAMPONG') <> 48000 then
    raise exception 'FAIL 12: stored package lines'; end if;

  -- ===== 25: GST comes from the one shared setting =====
  update public.food_order_settings set value_int = 800 where key = 'gst_rate_bp';
  q := public.mini_buffet_evaluate(base, null);
  if (q ->> 'gst_rate_bp')::int <> 800 or (q ->> 'gst_cents')::int <> 3016 then raise exception 'FAIL 25: %', q; end if;
  update public.food_order_settings set value_int = 900 where key = 'gst_rate_bp';
  if (select count(*) from public.food_order_settings where key like '%gst%') <> 1
     or exists (select 1 from public.catering_settings where key like '%gst%') then raise exception 'FAIL 25: second GST source'; end if;

  -- ===== signed-in customer t1 places order B with their saved address =====
  perform set_config('request.jwt.claims', t1_claims, true);
  set local role authenticated;
  r := public.create_mini_buffet_order((base - 'delivery_address' - 'postal_code') || jsonb_build_object(
        'saved_address_id', addr, 'packages', format(tpl, 'RAWON', 15)::jsonb,
        'customer_mobile', '91240166', 'customer_email', 't1.mb@example.com'), null);
  if not (r ->> 'created')::boolean or r -> 'order' ->> 'delivery_address' <> '9 Saved Lane'
     or (r -> 'order' ->> 'total_cents')::int <> 34553 then raise exception 'FAIL create B: %', r; end if;
  ref_b := r -> 'order' ->> 'order_reference';
  if not exists (select 1 from jsonb_array_elements(public.get_my_mini_buffet_orders()) e where e ->> 'order_reference' = ref_b)
     or exists (select 1 from jsonb_array_elements(public.get_my_mini_buffet_orders()) e where e ->> 'order_reference' in (ref_a, ref_c)) then
    raise exception 'FAIL 35: own list wrong'; end if;
  select count(*) into n from public.mini_buffet_orders;
  if n <> 0 then raise exception 'FAIL 35: a customer read the table directly'; end if;
  -- ===== 32, 35, 39: another signed-in customer =====
  perform set_config('request.jwt.claims', t2_claims, true);
  q := public.quote_mini_buffet_order(base || jsonb_build_object('saved_address_id', addr));
  if (q ->> 'ok')::boolean or q ->> 'reason' <> 'invalid_address' then raise exception 'FAIL 32: other customer used the address %', q; end if;
  if exists (select 1 from jsonb_array_elements(public.get_my_mini_buffet_orders()) e where e ->> 'order_reference' in (ref_a, ref_b, ref_c)) then
    raise exception 'FAIL 35: other customer sees the order'; end if;
  ok := false;
  begin perform public.customer_cancel_mini_buffet_order(ref_b);
  exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 35: other customer cancelled the order'; end if;
  ok := false;
  begin perform public.staff_reconcile_mini_buffet_paid_total(id_a, 41093);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL 39: a customer marked an order paid'; end if;
  ok := false;
  begin update public.mini_buffet_orders set paid_cents = 41093, payment_status = 'PAID' where id = id_a;
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL 39: direct table write allowed'; end if;
  reset role;
  select id into id_b from public.mini_buffet_orders where order_reference = ref_b;
  if (select customer_id from public.mini_buffet_orders where id = id_b) is distinct from c1
     or (select saved_address_id from public.mini_buffet_orders where id = id_b) is distinct from addr then
    raise exception 'FAIL link: order B not linked to its customer and address'; end if;

  -- ===== 36: orders.read may read but not manage =====
  insert into public.staff_permissions (user_id, permission, granted_by) values (t2, 'orders.read', o);
  perform set_config('request.jwt.claims', t2_claims, true);
  set local role authenticated;
  select count(*) into n from public.mini_buffet_orders where id in (id_a, id_b, id_c);
  select count(*) into n2 from public.mini_buffet_order_packages where order_id in (id_a, id_b, id_c);
  if n <> 3 or n2 <> 4 then raise exception 'FAIL 36: orders.read cannot read (% orders, % lines)', n, n2; end if;
  foreach nm in array array[
      format('select public.staff_reconcile_mini_buffet_paid_total(%L, 41093)', id_a),
      format('select public.staff_update_mini_buffet_status(%L, ''PAYMENT_FAILED'')', id_a),
      format('select public.staff_cancel_mini_buffet_order(%L, ''x'')', id_a),
      format('select public.staff_update_mini_buffet_order(%L, ''{"internal_notes":"x"}'')', id_a)] loop
    ok := false;
    begin execute nm;
    exception when insufficient_privilege then ok := true; end;
    if not ok then raise exception 'FAIL 36: orders.read ran %', nm; end if;
  end loop;

  -- ===== 37, 40: a manager (the owner) =====
  perform set_config('request.jwt.claims', o_claims, true);
  foreach nm in array array['PREPARING', 'OUT_FOR_DELIVERY', 'COMPLETED', 'PAID', 'CONFIRMED', 'CANCELLED'] loop
    ok := false;
    begin perform public.staff_update_mini_buffet_status(id_a, nm::public.mini_buffet_order_status);
    exception when others then ok := true; end;
    if not ok then raise exception 'FAIL 40: unpaid order moved to %', nm; end if;
  end loop;
  r := public.staff_update_mini_buffet_status(id_a, 'PAYMENT_FAILED', 'card declined');
  if r ->> 'status' <> 'PAYMENT_FAILED' or r ->> 'payment_status' <> 'FAILED' then raise exception 'FAIL 40a: %', r; end if;
  r := public.staff_update_mini_buffet_status(id_a, 'AWAITING_PAYMENT');
  if r ->> 'status' <> 'AWAITING_PAYMENT' or r ->> 'payment_status' <> 'AWAITING_PAYMENT' then raise exception 'FAIL 40b: %', r; end if;
  r := public.staff_reconcile_mini_buffet_paid_total(id_a, 1000, 'PayNow', 'R1', 'part');
  if r ->> 'status' <> 'AWAITING_PAYMENT' or r ->> 'payment_status' <> 'AWAITING_PAYMENT' or (r ->> 'paid_cents')::int <> 1000
     or r ->> 'paid_at' is not null then raise exception 'FAIL 40c: %', r; end if;
  r := public.staff_reconcile_mini_buffet_paid_total(id_a, 41093, 'PayNow', 'R2');
  if r ->> 'status' <> 'CONFIRMED' or r ->> 'payment_status' <> 'PAID' or (r ->> 'paid_cents')::int <> 41093
     or r ->> 'paid_at' is null or r ->> 'payment_reference' <> 'R2' or jsonb_array_length(r -> 'packages') <> 1 then
    raise exception 'FAIL 40d: %', r; end if;

  -- staff changes to an unpaid order reprice the delivery fee; price fields cannot be set
  r := public.staff_update_mini_buffet_order(id_c, '{"specific_time":"15:00"}', 'customer asked');
  if (r ->> 'delivery_fee_cents')::int <> 2400 or (r ->> 'total_cents')::int <> 87636 or r ->> 'window_start' is not null
     or r ->> 'requested_specific_time' <> '15:00:00' or (r ->> 'food_subtotal_cents')::int <> 78000 then raise exception 'FAIL update C specific: %', r; end if;
  r := public.staff_update_mini_buffet_order(id_c, jsonb_build_object('delivery_window_id', win));
  if (r ->> 'delivery_fee_cents')::int <> 1700 or (r ->> 'total_cents')::int <> 86873 or r ->> 'requested_specific_time' is not null then
    raise exception 'FAIL update C window: %', r; end if;
  foreach nm in array array['{"total_cents":1}', '{"paid_cents":5}', '{"status":"CONFIRMED"}', '{"packages":[]}', '{"complimentary_teh_tarik_3l":false}'] loop
    ok := false;
    begin perform public.staff_update_mini_buffet_order(id_c, nm::jsonb);
    exception when others then ok := true; end;
    if not ok then raise exception 'FAIL 28: staff update accepted %', nm; end if;
  end loop;
  -- a paid order keeps its price; its address may still be corrected
  ok := false;
  begin perform public.staff_update_mini_buffet_order(id_a, '{"specific_time":"15:00"}');
  exception when others then ok := sqlerrm like '%paid%'; end;
  if not ok then raise exception 'FAIL: delivery change repriced a paid order'; end if;
  r := public.staff_update_mini_buffet_order(id_a, '{"delivery_address":"2 New Road","postal_code":"654321","internal_notes":"gate B"}');
  if r ->> 'delivery_address' <> '2 New Road' or r ->> 'internal_notes' <> 'gate B' or (r ->> 'total_cents')::int <> 41093
     or r ->> 'status' <> 'CONFIRMED' then raise exception 'FAIL update A: %', r; end if;

  -- order B: paid, then along the kitchen and delivery path
  r := public.staff_reconcile_mini_buffet_paid_total(id_b, 34553);
  if r ->> 'status' <> 'CONFIRMED' then raise exception 'FAIL 40e: %', r; end if;
  ok := false;
  begin perform public.staff_update_mini_buffet_status(id_b, 'COMPLETED');
  exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 40: confirmed order jumped to completed'; end if;
  r := public.staff_update_mini_buffet_status(id_b, 'PREPARING');
  r := public.staff_update_mini_buffet_status(id_b, 'OUT_FOR_DELIVERY');
  r := public.staff_update_mini_buffet_status(id_b, 'COMPLETED', 'delivered');
  if r ->> 'status' <> 'COMPLETED' or r ->> 'payment_status' <> 'PAID' then raise exception 'FAIL 40f: %', r; end if;
  ok := false;
  begin perform public.staff_cancel_mini_buffet_order(id_b, 'x');
  exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 40: completed order cancelled'; end if;
  reset role;

  -- ===== customers cancel only while nothing is paid =====
  perform set_config('request.jwt.claims', anon_claims, true);
  set local role anon;
  ok := false;
  begin perform public.customer_cancel_mini_buffet_order(ref_a, '91240188', 'guest.mb@example.com');
  exception when others then ok := true; end;
  if not ok then raise exception 'FAIL cancel: customer cancelled a paid order'; end if;
  ok := false;
  begin perform public.customer_cancel_mini_buffet_order(ref_c, '91240199', 'wrong@example.com');
  exception when others then ok := true; end;
  if not ok then raise exception 'FAIL cancel: wrong contact cancelled an order'; end if;
  v := public.customer_cancel_mini_buffet_order(ref_c, '91240199', 'guest.mb@example.com', 'changed plans');
  if v ->> 'status' <> 'CANCELLED' or v ->> 'cancellation_outcome' <> 'NOT_APPLICABLE' or (v ->> 'can_cancel')::boolean then
    raise exception 'FAIL cancel before payment: %', v; end if;
  reset role;

  perform set_config('request.jwt.claims', o_claims, true);
  set local role authenticated;
  ok := false;
  begin perform public.staff_cancel_mini_buffet_order(id_a, ' ');
  exception when others then ok := true; end;
  if not ok then raise exception 'FAIL cancel: staff cancelled without a reason'; end if;
  r := public.staff_cancel_mini_buffet_order(id_a, 'customer request');
  if r ->> 'status' <> 'CANCELLED' or r ->> 'cancellation_outcome' <> 'REFUND_ELIGIBLE' or r ->> 'payment_status' <> 'PAID'
     or (r ->> 'paid_cents')::int <> 41093 or (r ->> 'cancelled_by_customer')::boolean then raise exception 'FAIL staff cancel: %', r; end if;
  ok := false;
  begin perform public.staff_reconcile_mini_buffet_paid_total(id_a, 0);
  exception when others then ok := true; end;
  if not ok then raise exception 'FAIL: payment recorded on a cancelled order'; end if;
  reset role;

  -- catalogue edits never rewrite an order's packages or price
  update public.package_menus set block_base_price_cents = 99900, block_step_price_cents = 9900, included_items = array['ZZ']
    where code = 'MINI_BUFFET_NASI_KAMPONG';
  if (select base_15_pax_cents::text || '/' || add_5_pax_cents || '/' || line_subtotal_cents || '/' || cardinality(included_items)
        from public.mini_buffet_order_packages where order_id = id_a) <> '36000/12000/36000/10'
     or (select total_cents from public.mini_buffet_orders where id = id_a) <> 41093 then
    raise exception 'FAIL snapshot: catalogue change altered an order'; end if;

  -- ===== audit =====
  foreach nm in array array['created', 'fee_calculated', 'status_changed', 'status_changed_note', 'payment_reconciled',
      'payment_received', 'confirmed_by_payment', 'staff_updated', 'cancelled_by_staff', 'cancelled_by_staff_recorded'] loop
    if not exists (select 1 from public.audit_log where entity_type = 'mini_buffet_orders' and entity_id = id_a::text
                   and action = 'mini_buffet_orders.' || nm) then raise exception 'FAIL audit: no % entry', nm; end if;
  end loop;
  if not exists (select 1 from public.audit_log where entity_id = id_c::text and action = 'mini_buffet_orders.cancelled_by_customer')
     or not exists (select 1 from public.audit_log where entity_id = id_c::text and action = 'mini_buffet_orders.staff_update_reason')
     or not exists (select 1 from public.audit_log where entity_type = 'mini_buffet_order_packages') then
    raise exception 'FAIL audit: cancel/update/package entry missing'; end if;

  -- ===== 41-44: everything else untouched =====
  delete from public.customer_addresses where id = addr;
  if (select count(*) from public.reservations) <> n_res or (select count(*) from public.tingkat_orders) <> n_tk
     or (select count(*) from public.food_orders) <> n_food or (select count(*) from public.catering_orders) <> n_cat
     or (select count(*) from public.customers) <> n_cust or (select count(*) from public.customer_accounts) <> n_links
     or (select count(*) from public.customer_addresses) <> n_addr or (select count(*) from public.payments) <> n_pay
     or (select md5(string_agg(to_jsonb(p)::text, '|' order by p.code)) from public.package_menus p where p.service = 'CATERING') <> cat_sig then
    raise exception 'FAIL 41-44: another area changed'; end if;

  raise exception 'MINI BUFFET TESTS PASSED - all test rows rolled back';
end $$;
