-- Rule check for guest-booking recovery in My Reservations and for lapsed deposit holds.
-- Run it as one statement with the data-change tool. It always ends with an exception so
-- everything it creates is rolled back:
--   "GUEST RECOVERY TESTS PASSED - all test rows rolled back"  = success
--   "FAIL n: ..."                                              = check n is broken
-- Needs the owner account and two signed-in accounts that are linked to a customer and are
-- not staff. It never calls place_tingkat_order and never edits a sign-in account.
do $$
declare
  o uuid; t1 uuid; t2 uuid;
  t1_email text; t1_phone text; t1_cust uuid;
  sg_today date := (now() at time zone 'Asia/Singapore')::date;
  d1 date := sg_today + 61;
  r jsonb; mine jsonb;
  ref_a text; ref_b text; ref_c text; ref_l text; ref_n text; ref_v text;
  id_a uuid; id_n uuid; id_v uuid;
  p1 text; n integer; ok boolean;
  n_orders integer; n_customers integer; n_links integer; n_food integer; n_addr integer; n_prefs integer;
  anon_claims text := '{"role":"anon"}';
  o_claims text; t1_claims text; t2_claims text;
  bucket constant text := 'reservation-deposit-proofs';
begin
  select r_.user_id into o from public.user_roles r_ where r_.role = 'admin' order by r_.user_id limit 1;
  select a_.user_id, a_.customer_id into t1, t1_cust from public.customer_accounts a_
    where not exists (select 1 from public.user_roles x where x.user_id = a_.user_id)
      and not exists (select 1 from public.staff_permissions s where s.user_id = a_.user_id)
    order by a_.created_at limit 1;
  select a_.user_id into t2 from public.customer_accounts a_
    where a_.user_id <> t1
      and not exists (select 1 from public.user_roles x where x.user_id = a_.user_id)
      and not exists (select 1 from public.staff_permissions s where s.user_id = a_.user_id)
    order by a_.created_at limit 1;
  if o is null or t1 is null or t2 is null then
    raise exception 'SETUP: need the owner and two linked non-staff accounts'; end if;
  select u.email into t1_email from auth.users u where u.id = t1 and u.email_confirmed_at is not null;
  select c.phone into t1_phone from public.customers c where c.id = t1_cust;
  if t1_email is null or t1_phone is null then raise exception 'SETUP: test account has no verified email or mobile'; end if;
  if exists (select 1 from public.reservations where reservation_date = d1)
     or exists (select 1 from public.reservation_date_overrides where reservation_date = d1) then
    raise exception 'SETUP: the test date is already in use';
  end if;
  o_claims := json_build_object('sub', o, 'role', 'authenticated')::text;
  t1_claims := json_build_object('sub', t1, 'role', 'authenticated')::text;
  t2_claims := json_build_object('sub', t2, 'role', 'authenticated')::text;
  select count(*) into n_orders from public.tingkat_orders;
  select count(*) into n_customers from public.customers;
  select count(*) into n_links from public.customer_accounts;
  select count(*) into n_food from public.food_orders;
  select count(*) into n_addr from public.customer_addresses;
  select count(*) into n_prefs from public.customer_preferences;

  -- Guest bookings made signed out: A matches t1 on email AND mobile, B on email only, C on mobile only.
  perform set_config('request.jwt.claims', anon_claims, true);
  set local role anon;
  r := public.create_reservation(d1, '12:00', 12, 'Guest Both', upper(t1_email), '+65 ' || t1_phone);
  if r ->> 'status' <> 'AWAITING_DEPOSIT' then raise exception 'SETUP: booking A %', r; end if;
  ref_a := r ->> 'reservation_reference';
  r := public.create_reservation(d1, '14:00', 12, 'Guest Email Only', t1_email, '91260002');
  if r ->> 'status' <> 'AWAITING_DEPOSIT' then raise exception 'SETUP: booking B %', r; end if;
  ref_b := r ->> 'reservation_reference';
  r := public.create_reservation(d1, '16:00', 12, 'Guest Mobile Only', 'someone.else@example.com', t1_phone);
  if r ->> 'status' <> 'AWAITING_DEPOSIT' then raise exception 'SETUP: booking C %', r; end if;
  ref_c := r ->> 'reservation_reference';
  -- signed-out visitors cannot use the signed-in list at all
  ok := false; begin perform public.get_my_reservations(); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 4: a signed-out visitor could read My Reservations'; end if;
  reset role;
  select id into id_a from public.reservations where reservation_reference = ref_a;
  if exists (select 1 from public.reservations where reservation_reference in (ref_a, ref_b, ref_c) and customer_id is not null) then
    raise exception 'SETUP: a guest booking was linked'; end if;

  -- A booking t1 makes while signed in is linked the normal way.
  perform set_config('request.jwt.claims', t1_claims, true);
  set local role authenticated;
  r := public.create_reservation(d1, '18:00', 4, 'Linked Party', t1_email, t1_phone);
  if r ->> 'status' <> 'CONFIRMED' then raise exception 'SETUP: linked booking %', r; end if;
  ref_l := r ->> 'reservation_reference';
  mine := public.get_my_reservations();
  reset role;
  if not exists (select 1 from public.reservations where reservation_reference = ref_l and customer_id = t1_cust) then
    raise exception 'SETUP: the signed-in booking was not linked'; end if;

  -- ===== 1: guest booking matching verified email AND mobile appears =====
  if not exists (select 1 from jsonb_array_elements(mine) e where e ->> 'reservation_reference' = ref_a) then
    raise exception 'FAIL 1: the matching guest booking is missing from My Reservations'; end if;
  -- ===== 2: email-only match does not appear =====
  if exists (select 1 from jsonb_array_elements(mine) e where e ->> 'reservation_reference' = ref_b) then
    raise exception 'FAIL 2: an email-only match appeared'; end if;
  -- ===== 3: mobile-only match does not appear =====
  if exists (select 1 from jsonb_array_elements(mine) e where e ->> 'reservation_reference' = ref_c) then
    raise exception 'FAIL 3: a mobile-only match appeared'; end if;
  -- ===== 5: the already-linked booking still appears =====
  if not exists (select 1 from jsonb_array_elements(mine) e where e ->> 'reservation_reference' = ref_l) then
    raise exception 'FAIL 5: the linked booking is missing'; end if;
  -- ===== 6: no duplicates =====
  select count(*) - count(distinct e ->> 'reservation_reference') into n from jsonb_array_elements(mine) e;
  if n <> 0 then raise exception 'FAIL 6: % duplicate row(s) in My Reservations', n; end if;
  -- ===== 7: a live deposit hold is still reported as awaiting deposit =====
  if (select e ->> 'status' from jsonb_array_elements(mine) e where e ->> 'reservation_reference' = ref_a) <> 'AWAITING_DEPOSIT' then
    raise exception 'FAIL 7: a live hold is not shown as AWAITING_DEPOSIT'; end if;
  -- reading did not attach the guest booking to the account
  if exists (select 1 from public.reservations where id = id_a and (customer_id is not null or created_by is not null)) then
    raise exception 'FAIL 1: reading rewrote the guest booking'; end if;

  -- ===== 4: another signed-in customer cannot retrieve it =====
  perform set_config('request.jwt.claims', t2_claims, true);
  set local role authenticated;
  mine := public.get_my_reservations();
  ok := false; begin perform public.staff_refresh_reservation_holds(); exception when others then ok := true; end;
  reset role;
  if exists (select 1 from jsonb_array_elements(mine) e where e ->> 'reservation_reference' in (ref_a, ref_b, ref_c, ref_l)) then
    raise exception 'FAIL 4: another account sees these bookings'; end if;
  if not ok then raise exception 'FAIL 8: a customer could run the staff hold refresh'; end if;
  if has_function_privilege('anon', 'public.staff_refresh_reservation_holds()', 'execute') then
    raise exception 'FAIL 8: signed-out visitors may run the staff hold refresh'; end if;

  -- ===== 10: a live hold still blocks a duplicate booking =====
  perform set_config('request.jwt.claims', anon_claims, true);
  set local role anon;
  r := public.create_reservation(d1, '12:00', 12, 'Guest Both', t1_email, t1_phone);
  reset role;
  if (r ->> 'created')::boolean or r ->> 'reason' <> 'duplicate_request' then
    raise exception 'FAIL 10: a live hold did not block the duplicate: %', r; end if;

  -- ===== 8: once the hold has run out, customers see EXPIRED without the row being changed =====
  update public.reservations set hold_expires_at = now() - interval '1 minute' where id = id_a;
  perform set_config('request.jwt.claims', t1_claims, true);
  set local role authenticated;
  mine := public.get_my_reservations();
  reset role;
  if (select e ->> 'status' from jsonb_array_elements(mine) e where e ->> 'reservation_reference' = ref_a) <> 'EXPIRED' then
    raise exception 'FAIL 8: a lapsed hold is not shown as EXPIRED in My Reservations'; end if;
  perform set_config('request.jwt.claims', anon_claims, true);
  set local role anon;
  r := public.lookup_reservation(ref_a, t1_phone);
  reset role;
  if r ->> 'status' <> 'EXPIRED' then raise exception 'FAIL 8: guest lookup shows %', r ->> 'status'; end if;
  if (select status from public.reservations where id = id_a) <> 'AWAITING_DEPOSIT' then
    raise exception 'FAIL 8: a customer read changed the stored status'; end if;
  -- staff: the refresh stores it as EXPIRED, so staff lists read the real status
  perform set_config('request.jwt.claims', o_claims, true);
  set local role authenticated;
  n := public.staff_refresh_reservation_holds();
  select status::text into p1 from public.reservations where id = id_a;
  reset role;
  if n < 1 or p1 <> 'EXPIRED' then raise exception 'FAIL 8: staff refresh left status % (% expired)', p1, n; end if;
  if not exists (select 1 from public.audit_log where entity_id = id_a::text and action = 'reservations.expired' and actor_user_id is null) then
    raise exception 'FAIL 8: the expiry was not audited as a system action'; end if;

  -- ===== 9: the expired hold does not block a new booking =====
  perform set_config('request.jwt.claims', anon_claims, true);
  set local role anon;
  r := public.create_reservation(d1, '12:00', 12, 'Guest Both Again', t1_email, t1_phone);
  reset role;
  if (r ->> 'created')::boolean is not true or r ->> 'status' <> 'AWAITING_DEPOSIT' then
    raise exception 'FAIL 9: an expired hold blocked a new booking: %', r; end if;
  ref_n := r ->> 'reservation_reference';
  select id into id_n from public.reservations where reservation_reference = ref_n;

  -- ===== 11: DEPOSIT_SUBMITTED keeps its seats and status whatever the hold time says =====
  set local role anon;
  p1 := public.request_reservation_deposit_upload(ref_n, 'image/png', t1_phone) ->> 'path';
  reset role;
  if p1 is null then raise exception 'SETUP: no upload path'; end if;
  insert into storage.objects (bucket_id, name, metadata) values (bucket, p1, '{"mimetype":"image/png","size":5000}');
  set local role anon;
  r := public.submit_reservation_deposit_proof(ref_n, p1, t1_phone);
  reset role;
  if (r ->> 'submitted')::boolean is not true then raise exception 'SETUP: proof not accepted %', r; end if;
  update public.reservations set hold_expires_at = now() - interval '1 minute' where id = id_n;
  perform set_config('request.jwt.claims', o_claims, true);
  set local role authenticated;
  perform public.staff_refresh_reservation_holds();
  reset role;
  if (select status from public.reservations where id = id_n) <> 'DEPOSIT_SUBMITTED' then
    raise exception 'FAIL 11: a submitted deposit was expired'; end if;
  perform set_config('request.jwt.claims', t1_claims, true);
  set local role authenticated;
  mine := public.get_my_reservations();
  reset role;
  if (select e ->> 'status' from jsonb_array_elements(mine) e where e ->> 'reservation_reference' = ref_n) <> 'DEPOSIT_SUBMITTED' then
    raise exception 'FAIL 11: a submitted deposit is not shown as DEPOSIT_SUBMITTED'; end if;
  perform set_config('request.jwt.claims', anon_claims, true);
  set local role anon;
  r := public.create_reservation(d1, '12:00', 12, 'Guest Both Third', t1_email, t1_phone);
  reset role;
  if (r ->> 'created')::boolean or r ->> 'reason' <> 'duplicate_request' then
    raise exception 'FAIL 11: a submitted deposit no longer blocks a duplicate: %', r; end if;

  -- a review request whose 60-minute hold lapsed stays PENDING_REVIEW (existing rule)
  set local role anon;
  r := public.create_reservation(d1, '18:00', 30, 'Review Party', 'review.recovery@example.com', '91260009');
  reset role;
  if r ->> 'status' <> 'PENDING_REVIEW' then raise exception 'SETUP: review booking %', r; end if;
  ref_v := r ->> 'reservation_reference';
  select id into id_v from public.reservations where reservation_reference = ref_v;
  update public.reservations set hold_expires_at = now() - interval '1 minute' where id = id_v;
  perform set_config('request.jwt.claims', o_claims, true);
  set local role authenticated;
  perform public.staff_refresh_reservation_holds();
  reset role;
  if not exists (select 1 from public.reservations where id = id_v and status = 'PENDING_REVIEW' and review_hold_released_at is not null) then
    raise exception 'FAIL 11: a lapsed review request did not stay PENDING_REVIEW'; end if;

  -- ===== 13: Tingkat, Delivery/Takeaway and customer-account data are untouched =====
  if (select count(*) from public.tingkat_orders) <> n_orders then raise exception 'FAIL 13: Tingkat orders changed'; end if;
  if (select count(*) from public.food_orders) <> n_food then raise exception 'FAIL 13: food orders changed'; end if;
  if (select count(*) from public.customers) <> n_customers then raise exception 'FAIL 13: customers changed'; end if;
  if (select count(*) from public.customer_accounts) <> n_links then raise exception 'FAIL 13: account links changed'; end if;
  if (select count(*) from public.customer_addresses) <> n_addr then raise exception 'FAIL 13: addresses changed'; end if;
  if (select count(*) from public.customer_preferences) <> n_prefs then raise exception 'FAIL 13: preferences changed'; end if;

  raise exception 'GUEST RECOVERY TESTS PASSED - all test rows rolled back';
end $$;
