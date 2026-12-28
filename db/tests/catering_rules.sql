-- Rule check for Catering V1 (backend). Run it as one statement with the data-change tool.
-- It always ends with an exception so every row it creates is rolled back:
--   "CATERING TESTS PASSED - all test rows rolled back"  = success
--   "FAIL n: ..."                                        = that rule is broken
-- Needs the owner account and two other signed-in accounts linked to a customer.
-- It never calls place_tingkat_order.
do $$
declare
  o uuid; t1 uuid; t2 uuid; c1 uuid; c2 uuid;
  today date := (now() at time zone 'Asia/Singapore')::date;
  d30 date := (now() at time zone 'Asia/Singapore')::date + 30;
  d10 date := (now() at time zone 'Asia/Singapore')::date + 10;
  d1 date := (now() at time zone 'Asia/Singapore')::date + 1;
  pkg uuid; c_rice uuid; c_veg uuid; c_chicken uuid; c_beef uuid;
  o_rice0 uuid; o_rice1 uuid; o_chicken0 uuid; o_beef3 uuid; o_veg0 uuid; o_veg1 uuid; o_veg2 uuid;
  sel jsonb; base jsonb; q jsonb; r jsonb; r2 jsonb; v jsonb; x jsonb;
  ref_a text; ref_b text; id_a uuid; id_b uuid; id_c uuid; id_d uuid; id_e uuid; adj uuid;
  n integer; ok boolean; req uuid := gen_random_uuid();
  n_res integer; n_tk integer; n_food integer; n_cust integer; n_links integer; n_addr integer; n_pay integer;
  anon_claims text := '{"role":"anon"}'; o_claims text; t1_claims text; t2_claims text;
  row_o public.catering_orders;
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
  select count(*) into n_cust from public.customers;
  select count(*) into n_links from public.customer_accounts;
  select count(*) into n_addr from public.customer_addresses;
  select count(*) into n_pay from public.payments;

  -- ===== 1: the three packages are seeded as given =====
  if (select count(*) from public.package_menus where service = 'CATERING' and is_active and min_pax = 50 and pax_step = 1) <> 3
     or (select base_price_per_pax_cents from public.package_menus where code = 'NUSANTARA_HERITAGE') <> 2000
     or (select base_price_per_pax_cents from public.package_menus where code = 'SPICES_OF_ASIA') <> 1900
     or (select base_price_per_pax_cents from public.package_menus where code = 'SG_DELIGHTS') <> 2000
     or (select count(*) from public.package_menu_courses) <> 24
     or (select count(*) from public.package_menu_options) <> 115
     or (select count(*) from public.package_menu_courses where choose_count = 2) <> 2
     or (select count(*) from public.package_menu_options where surcharge_per_pax_cents > 0) <> 12
     or (select sum(surcharge_per_pax_cents) from public.package_menu_options) <> 1600 then
    raise exception 'FAIL 1: catalogue seed is not as expected'; end if;
  if (select string_agg(n_::text, ',' order by p.display_order) from public.package_menus p
        cross join lateral (select count(*) n_ from public.package_menu_options o_
          join public.package_menu_courses c_ on c_.id = o_.course_id where c_.package_id = p.id) z) <> '40,36,39' then
    raise exception 'FAIL 1: option counts per package'; end if;

  select id into pkg from public.package_menus where code = 'NUSANTARA_HERITAGE';
  select id into c_rice from public.package_menu_courses where package_id = pkg and name = 'Rice';
  select id into c_veg from public.package_menu_courses where package_id = pkg and name = 'Vegetables';
  select id into c_chicken from public.package_menu_courses where package_id = pkg and name = 'Chicken';
  select id into c_beef from public.package_menu_courses where package_id = pkg and name = 'Beef/Seafood';
  select id into o_rice0 from public.package_menu_options where course_id = c_rice and name = 'Nasi Putih';
  select id into o_rice1 from public.package_menu_options where course_id = c_rice and name = 'Nasi Kuning';
  select id into o_chicken0 from public.package_menu_options where course_id = c_chicken and name = 'Ayam Masak Merah';
  select id into o_beef3 from public.package_menu_options where course_id = c_beef and name = 'Assam Pedas Ikan Pari';
  select id into o_veg0 from public.package_menu_options where course_id = c_veg and display_order = 1;
  select id into o_veg1 from public.package_menu_options where course_id = c_veg and display_order = 2;
  select id into o_veg2 from public.package_menu_options where course_id = c_veg and display_order = 3;
  -- a valid selection: the first dish(es) of every course, none with a surcharge
  select jsonb_agg(jsonb_build_object('course_id', c.id, 'option_ids',
           (select jsonb_agg(z.id) from (select o_.id from public.package_menu_options o_
              where o_.course_id = c.id order by o_.display_order limit c.choose_count) z)))
    into sel from public.package_menu_courses c where c.package_id = pkg;

  base := jsonb_build_object('package_code', 'NUSANTARA_HERITAGE', 'pax', 50, 'selections', sel,
    'event_date', d30, 'serve_time', '12:00', 'collection_time', '15:00',
    'venue_name', 'ZZ Test Hall', 'venue_address', '1 Test Road', 'postal_code', '123456',
    'has_direct_lift', true, 'unloading_distance', 'UNDER_20M',
    'contact_name', 'Guest Cat', 'contact_email', 'Guest.Cat@Example.com', 'contact_mobile', '+65 9124 0088');

  -- ===== mask and public holidays are configuration =====
  if public.catering_working_days_until(date '2027-01-04', date '2027-01-01') <> 1
     or public.catering_working_days_until(date '2027-01-07', date '2027-01-04') <> 3
     or public.catering_working_days_until(date '2027-01-04', date '2027-01-04') <> 0 then
    raise exception 'FAIL mask: Mon-Fri counting is wrong'; end if;
  update public.catering_settings set value_int = 127 where key = 'working_weekdays_mask';
  if public.catering_working_days_until(date '2027-01-04', date '2027-01-01') <> 3 then raise exception 'FAIL mask: 127 should count the weekend'; end if;
  update public.catering_settings set value_int = 31 where key = 'working_weekdays_mask';
  insert into public.delivery_date_flags (flag_date, flag_type) values (date '2027-01-04', 'PUBLIC_HOLIDAY');
  if public.catering_working_days_until(date '2027-01-04', date '2027-01-01') <> 0 then raise exception 'FAIL mask: public holiday still counted'; end if;
  delete from public.delivery_date_flags where flag_date = date '2027-01-04';

  -- ===== 15: deposit + balance always equals the total (odd total) =====
  x := public.catering_totals(100001, 0, 0, 0, 900, 5000);
  if (x ->> 'total_cents')::int <> 109001 or (x ->> 'deposit_due_cents')::int <> 54501
     or (x ->> 'balance_after_deposit_cents')::int <> 54500 then raise exception 'FAIL 15: %', x; end if;
  -- non-taxable adjustments stay out of GST
  x := public.catering_totals(100000, 15000, -5000, 2000, 900, 5000);
  if (x ->> 'gst_cents')::int <> 9900 or (x ->> 'total_cents')::int <> 121900 then raise exception 'FAIL 12: %', x; end if;

  perform set_config('request.jwt.claims', anon_claims, true);
  set local role anon;

  -- ===== 36: signed-out visitors cannot read the tables, only the package function =====
  foreach ref_a in array array['catering_orders', 'catering_order_selections', 'catering_order_adjustments',
                               'package_menus', 'package_menu_options', 'catering_settings'] loop
    ok := false;
    begin execute format('select count(*) from public.%I', ref_a) into n;
    exception when insufficient_privilege then ok := true; end;
    if not ok then raise exception 'FAIL 36: anon read %', ref_a; end if;
  end loop;
  q := public.get_catering_packages();
  if jsonb_array_length(q -> 'packages') <> 3 or (q -> 'pricing' ->> 'gst_rate_bp')::int <> 900
     or jsonb_array_length(q -> 'packages' -> 0 -> 'courses') <> 8 then raise exception 'FAIL 1: package list %', q -> 'pricing'; end if;

  -- ===== base quote: 50 pax x $20 + $150 setup, 9% GST, 50% deposit, balance 3 days before =====
  q := public.quote_catering_order(base);
  if not (q ->> 'ok')::boolean or (q ->> 'food_subtotal_cents')::int <> 100000 or (q ->> 'setup_fee_cents')::int <> 15000
     or (q ->> 'gst_cents')::int <> 10350 or (q ->> 'total_cents')::int <> 125350
     or (q ->> 'deposit_due_cents')::int + (q ->> 'balance_after_deposit_cents')::int <> 125350
     or (q ->> 'deposit_due_cents')::int <> 62675 then raise exception 'FAIL 9/15: %', q; end if;
  if (q ->> 'balance_due_on')::date <> d30 - 3 then raise exception 'FAIL 16: %', q ->> 'balance_due_on'; end if;
  if q ->> 'status' <> 'PENDING_REVIEW' or q ->> 'review_priority' <> 'STANDARD' or (q ->> 'logistics_attention')::boolean then
    raise exception 'FAIL routing standard: %', q; end if;

  -- ===== 2: choose-1 =====
  q := public.quote_catering_order(base || jsonb_build_object('selections',
        (select jsonb_agg(case when s ->> 'course_id' = c_rice::text then s || '{"option_ids":[]}' else s end) from jsonb_array_elements(sel) s)));
  if (q ->> 'ok')::boolean or q ->> 'reason' <> 'course_selection_count' then raise exception 'FAIL 2a: %', q; end if;
  q := public.quote_catering_order(base || jsonb_build_object('selections',
        (select jsonb_agg(case when s ->> 'course_id' = c_rice::text then s || jsonb_build_object('option_ids', jsonb_build_array(o_rice0, o_rice1)) else s end) from jsonb_array_elements(sel) s)));
  if (q ->> 'ok')::boolean or q ->> 'reason' <> 'course_selection_count' then raise exception 'FAIL 2b: %', q; end if;
  q := public.quote_catering_order(base || jsonb_build_object('selections',
        (select jsonb_agg(s) from jsonb_array_elements(sel) s where s ->> 'course_id' <> c_rice::text)));
  if (q ->> 'ok')::boolean or q ->> 'reason' <> 'course_selection_count' then raise exception 'FAIL 2c: %', q; end if;
  -- ===== 3: choose-2 =====
  q := public.quote_catering_order(base || jsonb_build_object('selections',
        (select jsonb_agg(case when s ->> 'course_id' = c_veg::text then s || jsonb_build_object('option_ids', jsonb_build_array(o_veg0)) else s end) from jsonb_array_elements(sel) s)));
  if (q ->> 'ok')::boolean or q ->> 'reason' <> 'course_selection_count' or (q ->> 'required')::int <> 2 then raise exception 'FAIL 3a: %', q; end if;
  q := public.quote_catering_order(base || jsonb_build_object('selections',
        (select jsonb_agg(case when s ->> 'course_id' = c_veg::text then s || jsonb_build_object('option_ids', jsonb_build_array(o_veg0, o_veg1, o_veg2)) else s end) from jsonb_array_elements(sel) s)));
  if (q ->> 'ok')::boolean or q ->> 'reason' <> 'course_selection_count' then raise exception 'FAIL 3b: %', q; end if;
  -- ===== 4: duplicate dish =====
  q := public.quote_catering_order(base || jsonb_build_object('selections',
        (select jsonb_agg(case when s ->> 'course_id' = c_veg::text then s || jsonb_build_object('option_ids', jsonb_build_array(o_veg0, o_veg0)) else s end) from jsonb_array_elements(sel) s)));
  if (q ->> 'ok')::boolean or q ->> 'reason' <> 'duplicate_option' then raise exception 'FAIL 4: %', q; end if;
  -- ===== 5: dish from another course =====
  q := public.quote_catering_order(base || jsonb_build_object('selections',
        (select jsonb_agg(case when s ->> 'course_id' = c_rice::text then s || jsonb_build_object('option_ids', jsonb_build_array(o_chicken0)) else s end) from jsonb_array_elements(sel) s)));
  if (q ->> 'ok')::boolean or q ->> 'reason' <> 'option_not_in_course' then raise exception 'FAIL 5: %', q; end if;
  -- ===== 6, 31: prices sent by the browser are ignored =====
  q := public.quote_catering_order(base || '{"total_cents":1,"price_per_pax_cents":1,"base_price_per_pax_cents":1,"gst_cents":0,"gst_rate_bp":0,"setup_fee_cents":0,"deposit_due_cents":0,"food_subtotal_cents":1,"status":"CONFIRMED","paid_cents":999999,"review_priority":"STANDARD"}');
  if (q ->> 'total_cents')::int <> 125350 or (q ->> 'gst_rate_bp')::int <> 900 or q ->> 'status' <> 'PENDING_REVIEW' or q ? 'paid_cents' then
    raise exception 'FAIL 6: %', q; end if;
  -- ===== 7: below 50 pax =====
  q := public.quote_catering_order(base || '{"pax":49}');
  if (q ->> 'ok')::boolean or q ->> 'reason' <> 'below_min_pax' then raise exception 'FAIL 7: %', q; end if;
  -- ===== 8: surcharge x pax (Nasi Kuning +$1, Assam Pedas +$1.50) =====
  q := public.quote_catering_order(base || jsonb_build_object('pax', 60, 'selections',
        (select jsonb_agg(case when s ->> 'course_id' = c_rice::text then s || jsonb_build_object('option_ids', jsonb_build_array(o_rice1))
                               when s ->> 'course_id' = c_beef::text then s || jsonb_build_object('option_ids', jsonb_build_array(o_beef3))
                               else s end) from jsonb_array_elements(sel) s)));
  if (q ->> 'options_per_pax_cents')::int <> 250 or (q ->> 'price_per_pax_cents')::int <> 2250
     or (q ->> 'food_subtotal_cents')::int <> 135000 then raise exception 'FAIL 8: %', q; end if;
  -- ===== 9-13: setup fee =====
  q := public.quote_catering_order(base || '{"collection_time":"20:59"}');
  if (q ->> 'setup_fee_cents')::int <> 15000 then raise exception 'FAIL 9: %', q; end if;
  q := public.quote_catering_order(base || '{"collection_time":"21:00"}');
  if (q ->> 'setup_fee_cents')::int <> 20000 then raise exception 'FAIL 10: %', q; end if;
  q := public.quote_catering_order(base || '{"collection_time":"22:30"}');
  if (q ->> 'setup_fee_cents')::int <> 20000 then raise exception 'FAIL 11: %', q; end if;
  q := public.quote_catering_order(base || '{"collection_time":"09:00","collection_next_day":true}');
  if (q ->> 'setup_fee_cents')::int <> 20000 then raise exception 'FAIL 12: %', q; end if;
  q := public.quote_catering_order(base || '{"setup_type":"NO_TABLE"}');
  if (q ->> 'setup_fee_cents')::int <> 15000 or q ->> 'setup_type' <> 'NO_TABLE' then raise exception 'FAIL 13: %', q; end if;
  -- ===== 17-19: lead time routing =====
  q := public.quote_catering_order(base || jsonb_build_object('event_date', d10));
  if q ->> 'review_priority' <> 'CAPACITY_CHECK' or q ->> 'status' <> 'PENDING_REVIEW' then raise exception 'FAIL 17: %', q; end if;
  q := public.quote_catering_order(base || jsonb_build_object('event_date', d1));
  if q ->> 'review_priority' <> 'URGENT' then raise exception 'FAIL 18: %', q; end if;
  q := public.quote_catering_order(base || jsonb_build_object('event_date', today, 'serve_time', '23:00', 'collection_next_day', true, 'collection_time', '09:00'));
  if not (q ->> 'ok')::boolean or q ->> 'review_priority' <> 'URGENT' or q ->> 'status' <> 'PENDING_REVIEW' then raise exception 'FAIL 19: %', q; end if;
  q := public.quote_catering_order(base || jsonb_build_object('event_date', today - 1));
  if (q ->> 'ok')::boolean then raise exception 'FAIL 19: past date accepted'; end if;
  -- ===== 20, 21: corporate =====
  q := public.quote_catering_order(base || '{"corporate_needs":["PURCHASE_ORDER"],"company_name":"ZZ Pte Ltd"}');
  if q ->> 'status' <> 'CORPORATE_REVIEW' or q ->> 'review_priority' <> 'STANDARD' then raise exception 'FAIL 20: %', q; end if;
  q := public.quote_catering_order(base || jsonb_build_object('event_date', d1, 'corporate_needs', '["CREDIT_TERMS_30","E_INVOICING"]'::jsonb));
  if q ->> 'status' <> 'CORPORATE_REVIEW' or q ->> 'review_priority' <> 'URGENT' then raise exception 'FAIL 21: %', q; end if;
  q := public.quote_catering_order(base || '{"corporate_needs":["FREE_FOOD"]}');
  if (q ->> 'ok')::boolean then raise exception 'FAIL 20: unknown corporate need accepted'; end if;
  -- ===== 22: access difficulties flag, never refuse =====
  q := public.quote_catering_order(base || '{"security_check":true}');
  if not (q ->> 'ok')::boolean or not (q ->> 'logistics_attention')::boolean then raise exception 'FAIL 22a: %', q; end if;
  q := public.quote_catering_order(base || '{"has_direct_lift":false}');
  if not (q ->> 'logistics_attention')::boolean then raise exception 'FAIL 22b: %', q; end if;
  q := public.quote_catering_order(base || '{"unloading_distance":"OVER_50M"}');
  if not (q ->> 'logistics_attention')::boolean then raise exception 'FAIL 22c: %', q; end if;
  -- a saved address that is not the caller's is refused
  q := public.quote_catering_order(base || jsonb_build_object('saved_address_id', gen_random_uuid()));
  if (q ->> 'ok')::boolean or q ->> 'reason' <> 'invalid_address' then raise exception 'FAIL address: %', q; end if;

  -- ===== guest order A (60 pax), tampered prices, sent twice =====
  r := public.create_catering_order(base || '{"pax":60,"total_cents":1,"paid_cents":999999,"status":"CONFIRMED","internal_notes":"x","customer_notes":"Halal cert please"}', req);
  if not (r ->> 'created')::boolean then raise exception 'FAIL create A: %', r; end if;
  ref_a := r -> 'order' ->> 'order_reference';
  if ref_a !~ '^PU3C-[A-HJ-NP-Z2-9]{8}$' or (r -> 'order' ->> 'total_cents')::int <> 147150
     or r -> 'order' ->> 'status' <> 'PENDING_REVIEW' or (r -> 'order' ->> 'paid_cents')::int <> 0
     or r -> 'order' ? 'internal_notes' or r -> 'order' ? 'review_reasons' or r -> 'order' ? 'xero_invoice_number'
     or jsonb_array_length(r -> 'order' -> 'selections') <> 9 then raise exception 'FAIL 31: %', r; end if;
  r2 := public.create_catering_order(base || '{"pax":60}', req);
  if (r2 ->> 'created')::boolean or not (r2 ->> 'duplicate')::boolean or r2 -> 'order' ->> 'order_reference' <> ref_a then
    raise exception 'FAIL duplicate: %', r2; end if;
  -- ===== 23: a second event at the same time is not refused =====
  r2 := public.create_catering_order(base || '{"contact_mobile":"91240099"}', null);
  if not (r2 ->> 'created')::boolean then raise exception 'FAIL 23: %', r2; end if;
  -- urgent order C (tomorrow) and corporate order D
  r2 := public.create_catering_order(base || jsonb_build_object('event_date', d1), null);
  if not (r2 ->> 'created')::boolean then raise exception 'FAIL create C: %', r2; end if;
  r2 := public.create_catering_order(base || '{"corporate_needs":["CREDIT_TERMS_30"],"company_name":"ZZ Pte Ltd","contact_mobile":"91240077"}', null);
  if not (r2 ->> 'created')::boolean or r2 -> 'order' ->> 'status' <> 'CORPORATE_REVIEW' then raise exception 'FAIL create D: %', r2; end if;

  -- ===== 32: guest lookup needs reference + mobile + email =====
  v := public.lookup_catering_order(lower(ref_a), '9124 0088', 'GUEST.CAT@example.com');
  if v is null or v ->> 'order_reference' <> ref_a then raise exception 'FAIL 32: full match not found'; end if;
  if public.lookup_catering_order(ref_a, '91240000', 'guest.cat@example.com') is not null
     or public.lookup_catering_order(ref_a, '91240088', 'other@example.com') is not null
     or public.lookup_catering_order(ref_a, '91240088', '') is not null
     or public.lookup_catering_order(ref_a, null, 'guest.cat@example.com') is not null
     or public.lookup_catering_order('PU3C-ZZZZZZZZ', '91240088', 'guest.cat@example.com') is not null then
    raise exception 'FAIL 32: partial match returned an order'; end if;
  reset role;

  select id into id_a from public.catering_orders where order_reference = ref_a;
  select id into id_e from public.catering_orders where contact_mobile = '91240099';
  select id into id_c from public.catering_orders where event_date = d1 and contact_mobile = '91240088';
  select id into id_d from public.catering_orders where contact_mobile = '91240077';
  select * into row_o from public.catering_orders where id = id_a;
  if row_o.customer_id is not null or row_o.contact_email <> 'guest.cat@example.com' or row_o.contact_mobile <> '91240088'
     or row_o.internal_notes is not null or row_o.package_code <> 'NUSANTARA_HERITAGE' or row_o.price_locked_at is not null then
    raise exception 'FAIL create A row: %', to_jsonb(row_o); end if;
  if (select count(*) from public.catering_order_selections where order_id = id_a) <> 9 then raise exception 'FAIL selections snapshot'; end if;
  if not (select 'URGENT_LEAD_TIME' = any (review_reasons) and review_priority = 'URGENT' from public.catering_orders where id = id_c) then
    raise exception 'FAIL 18: stored urgent routing'; end if;

  -- ===== 14: GST comes from the Food Orders setting =====
  update public.food_order_settings set value_int = 800 where key = 'gst_rate_bp';
  q := public.catering_evaluate(base, null);
  if (q ->> 'gst_rate_bp')::int <> 800 or (q ->> 'gst_cents')::int <> 9200 then raise exception 'FAIL 14: %', q; end if;
  update public.food_order_settings set value_int = 900 where key = 'gst_rate_bp';
  if exists (select 1 from public.catering_settings where key like '%gst%') then raise exception 'FAIL 14: second GST source'; end if;

  -- ===== signed-in customer t1 places order B =====
  perform set_config('request.jwt.claims', t1_claims, true);
  set local role authenticated;
  r := public.create_catering_order(base || '{"contact_mobile":"91240066","contact_email":"t1.cat@example.com"}', null);
  if not (r ->> 'created')::boolean then raise exception 'FAIL create B: %', r; end if;
  ref_b := r -> 'order' ->> 'order_reference';
  if not exists (select 1 from jsonb_array_elements(public.get_my_catering_orders()) e where e ->> 'order_reference' = ref_b)
     or exists (select 1 from jsonb_array_elements(public.get_my_catering_orders()) e where e ->> 'order_reference' = ref_a) then
    raise exception 'FAIL 33: own list wrong'; end if;
  select count(*) into n from public.catering_orders;
  if n <> 0 then raise exception 'FAIL 33: a customer read the table directly'; end if;
  -- ===== 33: another signed-in customer sees and cancels nothing =====
  perform set_config('request.jwt.claims', t2_claims, true);
  if exists (select 1 from jsonb_array_elements(public.get_my_catering_orders()) e where e ->> 'order_reference' in (ref_a, ref_b)) then
    raise exception 'FAIL 33: other customer sees the order'; end if;
  ok := false;
  begin perform public.customer_cancel_catering_order(ref_b);
  exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 33: other customer cancelled the order'; end if;
  reset role;
  select id into id_b from public.catering_orders where order_reference = ref_b;
  if (select customer_id from public.catering_orders where id = id_b) is distinct from c1 then raise exception 'FAIL link: order B not linked to its customer'; end if;

  -- ===== 34: catering.read may read but not manage =====
  insert into public.staff_permissions (user_id, permission, granted_by) values (t2, 'catering.read', o);
  perform set_config('request.jwt.claims', t2_claims, true);
  set local role authenticated;
  select count(*) into n from public.catering_orders where id in (id_a, id_b);
  if n <> 2 then raise exception 'FAIL 34: catering.read cannot read'; end if;
  ok := false;
  begin perform public.staff_approve_catering_order(id_a);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL 34: catering.read approved an order'; end if;
  ok := false;
  begin perform public.staff_add_catering_adjustment(id_a, 'DISCOUNT', 'x', -100, true, 'x');
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL 34: catering.read added an adjustment'; end if;
  ok := false;
  begin update public.catering_orders set paid_cents = 1 where id = id_a;
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL 34: direct table write allowed'; end if;

  -- ===== 35: a manager (the owner) runs the standard flow =====
  perform set_config('request.jwt.claims', o_claims, true);
  r := public.staff_request_catering_details(id_a, 'Please confirm the hall level');
  if r ->> 'status' <> 'AWAITING_CUSTOMER' then raise exception 'FAIL 35a: %', r ->> 'status'; end if;
  r := public.staff_return_catering_to_review(id_a);
  if r ->> 'status' <> 'PENDING_REVIEW' then raise exception 'FAIL 35b: %', r ->> 'status'; end if;
  ok := false;
  begin perform public.staff_reconcile_catering_paid_total(id_a, 1000);
  exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 35: payment recorded before approval'; end if;
  ok := false;
  begin perform public.staff_confirm_corporate_catering(id_a, d30 + 30);
  exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 35: non-corporate order confirmed on credit terms'; end if;
  r := public.staff_approve_catering_order(id_a, 'ok');
  if r ->> 'status' <> 'AWAITING_DEPOSIT' or r ->> 'payment_status' <> 'DEPOSIT_DUE' or r ->> 'price_locked_at' is null
     or (r ->> 'deposit_due_cents')::int <> 73575 then raise exception 'FAIL 35c: %', r; end if;
  r := public.staff_reconcile_catering_paid_total(id_a, 10000, 'PayNow', 'REF1', 'part');
  if r ->> 'status' <> 'AWAITING_DEPOSIT' or r ->> 'payment_status' <> 'DEPOSIT_DUE' then raise exception 'FAIL 25a: %', r; end if;
  -- ===== 25: reaching the deposit confirms =====
  r := public.staff_reconcile_catering_paid_total(id_a, 73575, 'PayNow', 'REF2', null);
  if r ->> 'status' <> 'CONFIRMED' or r ->> 'payment_status' <> 'DEPOSIT_PAID' or (r ->> 'payment_attention')::boolean
     or r ->> 'payment_last_reference' <> 'REF2' then raise exception 'FAIL 25b: %', r; end if;
  -- a downward correction never un-confirms; it raises the attention flag
  r := public.staff_reconcile_catering_paid_total(id_a, 100, 'correction', null, 'bank reversal');
  if r ->> 'status' <> 'CONFIRMED' or not (r ->> 'payment_attention')::boolean or r ->> 'payment_status' <> 'DEPOSIT_DUE' then
    raise exception 'FAIL 25c: %', r; end if;
  r := public.staff_reconcile_catering_paid_total(id_a, 73575, 'PayNow', 'REF2', null);
  -- ===== 24, 27, 28: changes after confirmation =====
  r := public.staff_record_catering_invoice(id_a, 'INV-0001', 147150);
  if (r ->> 'invoice_needs_update')::boolean or r ->> 'xero_invoice_number' <> 'INV-0001' then raise exception 'FAIL 24a: %', r; end if;
  ok := false;
  begin perform public.staff_update_catering_order(id_a, '{"pax":55}', 'customer asked');
  exception when others then ok := sqlerrm like '%reduced%'; end;
  if not ok then raise exception 'FAIL 27: pax decreased after confirmation'; end if;
  ok := false;
  begin perform public.staff_update_catering_order(id_a, '{"total_cents":1}', 'x');
  exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 31: staff edit changed a total directly'; end if;
  r := public.staff_update_catering_order(id_a, '{"pax":70}', 'more guests');
  if (r ->> 'pax')::int <> 70 or (r ->> 'total_cents')::int <> 168950 or not (r ->> 'invoice_needs_update')::boolean
     or r ->> 'status' <> 'CONFIRMED' then raise exception 'FAIL 24/28: %', r; end if;
  r := public.staff_record_catering_invoice(id_a, 'INV-0001', 168950);
  if (r ->> 'invoice_needs_update')::boolean then raise exception 'FAIL 24b'; end if;
  -- adjustments: add, reprice, void (never delete)
  ok := false;
  begin perform public.staff_add_catering_adjustment(id_a, 'DISCOUNT', 'Goodwill', 5000, true, 'x');
  exception when others then ok := true; end;
  if not ok then raise exception 'FAIL adj: positive discount accepted'; end if;
  r := public.staff_add_catering_adjustment(id_a, 'DISCOUNT', 'Goodwill', -5000, true, 'Repeat customer');
  if (r ->> 'total_cents')::int <> 163500 or (r ->> 'adjustments_cents')::int <> -5000 or not (r ->> 'invoice_needs_update')::boolean then
    raise exception 'FAIL adj add: %', r; end if;
  select id into adj from public.catering_order_adjustments where order_id = id_a;
  r := public.staff_void_catering_adjustment(adj, 'entered in error');
  if (r ->> 'total_cents')::int <> 168950 or (select count(*) from public.catering_order_adjustments where id = adj and voided_at is not null) <> 1 then
    raise exception 'FAIL adj void: %', r; end if;
  r := public.staff_update_catering_order(id_a, '{"collection_time":"21:30","security_check":true}', 'late collection');
  if (r ->> 'setup_fee_cents')::int <> 20000 or not (r ->> 'logistics_attention')::boolean then raise exception 'FAIL update setup: %', r; end if;

  -- ===== 26, 28, 30: urgent order C (tomorrow) =====
  r := public.staff_approve_catering_order(id_c);
  if r ->> 'payment_terms' <> 'DEPOSIT_50' or (r ->> 'deposit_due_cents')::int <> 62675 or r ->> 'review_priority' <> 'URGENT'
     or not (r -> 'review_reasons') ? 'BALANCE_DUE_DATE_PASSED' then raise exception 'FAIL 18 rule: approval after balance date: %', r; end if;
  r := public.staff_reconcile_catering_paid_total(id_c, 62675);
  if r ->> 'status' <> 'CONFIRMED' or (r ->> 'balance_due_on')::date >= today then raise exception 'FAIL 26a: %', r; end if;
  r := public.staff_record_catering_invoice(id_c, 'INV-0002', 125350);
  if r ->> 'status' <> 'CONFIRMED' then raise exception 'FAIL 26: overdue balance changed the status'; end if;
  ok := false;
  begin perform public.staff_update_catering_order(id_c, '{"pax":60}', 'more guests');
  exception when others then ok := sqlerrm like '%increased%'; end;
  if not ok then raise exception 'FAIL 28: pax increased inside 3 working days'; end if;
  ok := false;
  begin perform public.staff_complete_catering_order(id_c);
  exception when others then ok := true; end;
  if not ok then raise exception 'FAIL complete: completed before the event date'; end if;
  r := public.staff_cancel_catering_order(id_c, 'venue closed');
  if r ->> 'status' <> 'CANCELLED' or r ->> 'cancellation_outcome' <> 'FULL_PAYABLE'
     or (r ->> 'cancellation_amount_payable_cents')::int <> 125350 then raise exception 'FAIL 30: %', r; end if;

  -- ===== corporate order D: credit terms confirm without a deposit =====
  r := public.staff_request_catering_details(id_d, 'Quotation sent for signature');
  r := public.staff_confirm_corporate_catering(id_d, d30 + 30, null, 'signed quote received');
  if r ->> 'status' <> 'CONFIRMED' or r ->> 'payment_terms' <> 'CREDIT_TERMS' or r ->> 'payment_status' <> 'ON_TERMS'
     or (r ->> 'paid_cents')::int <> 0 or (r ->> 'payment_due_on')::date <> d30 + 30 or r ->> 'signed_approval_received_at' is null
     or (r ->> 'payment_attention')::boolean then raise exception 'FAIL corporate: %', r; end if;
  r := public.staff_reconcile_catering_paid_total(id_d, 125350, 'GIRO', 'X', null);
  if r ->> 'payment_status' <> 'PAID_IN_FULL' then raise exception 'FAIL paid in full: %', r; end if;
  -- decline, and no path out of a closed order
  r := public.staff_decline_catering_order(id_e, 'Fully booked');
  if r ->> 'status' <> 'DECLINED' or r ->> 'decline_reason' <> 'Fully booked' then raise exception 'FAIL decline: %', r; end if;
  ok := false;
  begin perform public.staff_approve_catering_order(id_e);
  exception when others then ok := true; end;
  if not ok then raise exception 'FAIL transition: declined order approved'; end if;
  reset role;

  -- ===== cancellation by customers: only before confirmation =====
  perform set_config('request.jwt.claims', anon_claims, true);
  set local role anon;
  ok := false;
  begin perform public.customer_cancel_catering_order(ref_a, '91240088', 'guest.cat@example.com');
  exception when others then ok := true; end;
  if not ok then raise exception 'FAIL cancel: customer cancelled a confirmed order'; end if;
  reset role;
  perform set_config('request.jwt.claims', t1_claims, true);
  set local role authenticated;
  v := public.customer_cancel_catering_order(ref_b, null, null, 'changed plans');
  if v ->> 'status' <> 'CANCELLED' or v ->> 'cancellation_outcome' <> 'NOTHING_PAYABLE'
     or (v ->> 'cancellation_amount_payable_cents')::int <> 0 then raise exception 'FAIL cancel before confirm: %', v; end if;
  -- ===== 29: confirmed, 48 hours or more ahead = 50% =====
  perform set_config('request.jwt.claims', o_claims, true);
  r := public.staff_cancel_catering_order(id_a, 'customer request');
  if r ->> 'cancellation_outcome' <> 'HALF_PAYABLE'
     or (r ->> 'cancellation_amount_payable_cents')::int <> ((r ->> 'total_cents')::bigint * 5000 + 5000) / 10000
     or (r ->> 'total_cents')::int <> 174400 then raise exception 'FAIL 29: %', r; end if;
  reset role;

  -- catalogue edits never rewrite an order's dishes or price
  update public.package_menu_options set name = 'ZZ Renamed', surcharge_per_pax_cents = 900 where id = o_rice0;
  update public.package_menus set base_price_per_pax_cents = 9900 where id = pkg;
  row_o := public.catering_recalculate(id_d);
  if row_o.total_cents <> 125350 or not exists (select 1 from public.catering_order_selections
        where order_id = id_d and option_name = 'Nasi Putih' and surcharge_per_pax_cents = 0) then
    raise exception 'FAIL snapshot: catalogue change altered an order'; end if;

  -- ===== audit =====
  foreach ref_b in array array['created', 'review_routed', 'details_requested', 'returned_to_review', 'approved',
      'payment_reconciled', 'confirmed_by_deposit', 'invoice_recorded', 'invoice_updated', 'staff_updated',
      'staff_update_reason', 'adjustment_added', 'adjustment_voided', 'cancelled_by_staff'] loop
    if not exists (select 1 from public.audit_log where entity_type = 'catering_orders' and entity_id = id_a::text
                   and action = 'catering_orders.' || ref_b) then raise exception 'FAIL audit: no % entry', ref_b; end if;
  end loop;
  if not exists (select 1 from public.audit_log where entity_id = id_d::text and action = 'catering_orders.corporate_confirmed')
     or not exists (select 1 from public.audit_log where entity_id = id_e::text and action = 'catering_orders.declined')
     or not exists (select 1 from public.audit_log where entity_id = id_b::text and action = 'catering_orders.cancelled_by_customer')
     or not exists (select 1 from public.audit_log where entity_type = 'catering_order_adjustments') then
    raise exception 'FAIL audit: corporate/decline/cancel/adjustment entry missing'; end if;

  -- ===== 37-40: everything else untouched =====
  if (select count(*) from public.reservations) <> n_res or (select count(*) from public.tingkat_orders) <> n_tk
     or (select count(*) from public.food_orders) <> n_food or (select count(*) from public.customers) <> n_cust
     or (select count(*) from public.customer_accounts) <> n_links or (select count(*) from public.customer_addresses) <> n_addr
     or (select count(*) from public.payments) <> n_pay then raise exception 'FAIL 37-40: another area changed'; end if;

  raise exception 'CATERING TESTS PASSED - all test rows rolled back';
end $$;
