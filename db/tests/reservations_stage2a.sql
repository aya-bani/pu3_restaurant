-- Rule check for the Stage 2A reservation foundation. Run it as one statement with the
-- data-change tool. It always ends with an exception so every row it creates is rolled back:
--   "RESERVATION TESTS PASSED - all test rows rolled back"  = success
--   "FAIL n: ..."                                           = rule n of the brief is broken
-- Needs the owner account and two other signed-in accounts that are linked to a customer.
-- It never calls place_tingkat_order. True two-session locking is checked separately
-- (see the note at the end of this file).
do $$
declare
  o uuid; t1 uuid; t2 uuid; c1 uuid; c2 uuid;
  sg_today date := (now() at time zone 'Asia/Singapore')::date;
  d date := sg_today + 40;   -- general
  d2 date := sg_today + 41;  -- review flow
  d3 date := sg_today + 42;  -- reject / large party
  d4 date := sg_today + 43;  -- overlap
  d5 date := sg_today + 44;  -- fill to capacity
  d6 date := sg_today + 45;  -- closed date
  d7 date := sg_today + 46;  -- capacity override
  r jsonb; a jsonb;
  ref1 text; ref2 text; ref3 text; ref4 text; ref_t1 text; ref_t2 text;
  id1 uuid; id3 uuid; id4 uuid; idx uuid;
  n integer; n_customers integer; n_links integer;
  ok boolean;
  p3 text; p4 text;
  anon_claims text := '{"role":"anon"}';
  t1_claims text; t2_claims text; o_claims text;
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
  if exists (select 1 from public.reservations where reservation_date between d and d7)
     or exists (select 1 from public.reservation_date_overrides where reservation_date between sg_today and d7) then
    raise exception 'SETUP: the test dates are already in use';
  end if;
  o_claims := json_build_object('sub', o, 'role', 'authenticated')::text;
  t1_claims := json_build_object('sub', t1, 'role', 'authenticated')::text;
  t2_claims := json_build_object('sub', t2, 'role', 'authenticated')::text;
  select count(*) into n_customers from public.customers;
  select count(*) into n_links from public.customer_accounts;

  -- ===== guests: no direct table access, internal helpers closed =====
  perform set_config('request.jwt.claims', anon_claims, true);
  set local role anon;
  ok := false; begin perform 1 from public.reservations; exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL 9: anon could read reservations'; end if;
  ok := false; begin insert into public.reservations (guest_name, guest_mobile, reservation_date, start_time, end_time, pax, status)
    values ('x', '91230000', d, '12:00', '13:30', 2, 'CONFIRMED'); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL 9: anon could insert a reservation row'; end if;
  ok := false; begin perform public.reservation_rules(d, '12:00', 2, null, false); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL: anon could call the internal rules function'; end if;
  ok := false; begin perform public.expire_reservation_holds(); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL: anon could call the expiry sweep'; end if;
  ok := false; begin perform public.staff_cancel_reservation(gen_random_uuid(), 'x'); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL 21: anon could call a staff action'; end if;
  ok := false; begin perform public.get_my_reservations(); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL 20: anon could call get_my_reservations'; end if;

  -- 1, 2: small party confirms at once with no deposit
  r := public.create_reservation(d, '12:00', 4, 'Guest One', 'guest.one@example.com', '+65 9123 0001', 'Window seat', null);
  if (r ->> 'created')::boolean is not true or r ->> 'status' <> 'CONFIRMED' then raise exception 'FAIL 1: %', r; end if;
  if (r ->> 'requires_deposit')::boolean or (r ->> 'deposit_amount_cents')::integer <> 0 or r ->> 'deposit_status' <> 'NOT_REQUIRED' then raise exception 'FAIL 2: %', r; end if;
  ref1 := r ->> 'reservation_reference';
  if ref1 !~ '^PU3R-[A-Z2-9]{8}$' or r ? 'internal_notes' or r ? 'guest_mobile' or r ? 'id' then raise exception 'FAIL: customer view leaks or bad reference: %', r; end if;

  -- 3: same-day notice (10+ pax uses the real clock; the 2-hour rule is checked at a chosen time below)
  r := public.create_reservation(sg_today, '19:30', 12, 'Guest Late', 'late@example.com', '91230009');
  if (r ->> 'created')::boolean or r ->> 'reason' <> 'needs_one_day_notice' then raise exception 'FAIL 3: 10+ pax same day: %', r; end if;

  -- 4: 10–25 pax: $50 deposit and a 15-minute hold
  r := public.create_reservation(d, '12:00', 12, 'Guest Two', 'guest.two@example.com', '91230002');
  if r ->> 'status' <> 'AWAITING_DEPOSIT' or (r ->> 'deposit_amount_cents')::integer <> 5000
     or (r ->> 'requires_deposit')::boolean is not true
     or (r ->> 'hold_expires_at')::timestamptz <> now() + interval '15 minutes' then raise exception 'FAIL 4: %', r; end if;
  ref2 := r ->> 'reservation_reference';
  a := public.check_reservation_availability(d, '12:00', 2);
  if (a ->> 'remaining_capacity')::integer <> 34 then raise exception 'FAIL 4: hold not counted: %', a; end if;
  if a ? 'reservation_reference' or a ? 'guest_name' then raise exception 'FAIL: availability leaks: %', a; end if;
  reset role;

  -- 3 (continued): 2-hour rule at a chosen time
  r := public.reservation_rules(sg_today, '12:00', 4, null, true, (sg_today + time '10:30') at time zone 'Asia/Singapore');
  if r ->> 'reason' <> 'needs_two_hours_notice' then raise exception 'FAIL 3: 1h30 ahead accepted: %', r; end if;
  r := public.reservation_rules(sg_today, '12:00', 4, null, true, (sg_today + time '10:00') at time zone 'Asia/Singapore');
  if (r ->> 'ok')::boolean is not true then raise exception 'FAIL 3: exactly 2h ahead refused: %', r; end if;
  r := public.reservation_rules(sg_today, '12:00', 4, null, false, (sg_today + time '11:59') at time zone 'Asia/Singapore');
  if (r ->> 'ok')::boolean is not true then raise exception 'FAIL: staff rules applied public notice: %', r; end if;

  -- 5: an unpaid hold past 15 minutes releases capacity, even before the sweep runs
  update public.reservations set hold_expires_at = now() - interval '1 minute' where reservation_reference = ref2;
  perform set_config('request.jwt.claims', anon_claims, true);
  set local role anon;
  a := public.check_reservation_availability(d, '12:00', 2);
  if (a ->> 'remaining_capacity')::integer <> 46 then raise exception 'FAIL 5: expired hold still counted: %', a; end if;
  if public.lookup_reservation(ref2, '91230002') ->> 'status' <> 'EXPIRED' then raise exception 'FAIL 5: lookup does not show EXPIRED'; end if;
  r := public.submit_reservation_deposit_proof(ref2, 'none/proof-1.png', '91230002', 'TOO-LATE');
  if (r ->> 'submitted')::boolean then raise exception 'FAIL 5: deposit accepted after expiry'; end if;
  reset role;
  if (select status from public.reservations where reservation_reference = ref2) <> 'EXPIRED' then raise exception 'FAIL 5: status not stored as EXPIRED'; end if;
  if not exists (select 1 from public.audit_log where action = 'reservations.expired' and actor_user_id is null) then raise exception 'FAIL 24: expiry not audited as a system action'; end if;

  -- 6: deposit submitted in time keeps the seats, whatever happens to the old expiry
  perform set_config('request.jwt.claims', anon_claims, true);
  set local role anon;
  r := public.create_reservation(d, '12:00', 15, 'Guest Three', 'guest.three@example.com', '91230003');
  ref3 := r ->> 'reservation_reference';
  -- a typed reference alone is no longer accepted from customers: a proof file is required
  ok := false; begin perform public.submit_reservation_deposit(ref3, '91230003', 'X'); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL 6: typed reference without a file still accepted'; end if;
  reset role;
  p3 := (select id::text from public.reservations where reservation_reference = ref3) || '/proof-1.png';
  insert into storage.objects (bucket_id, name, metadata) values ('reservation-deposit-proofs', p3, '{"mimetype":"image/png","size":1000}');
  perform set_config('request.jwt.claims', anon_claims, true);
  set local role anon;
  if (public.submit_reservation_deposit_proof(ref3, p3, '98888888', 'X') ->> 'submitted')::boolean then raise exception 'FAIL 6: wrong contact accepted'; end if;
  r := public.submit_reservation_deposit_proof(ref3, p3, '(65) 9123-0003', 'PAYNOW-123');
  if (r ->> 'submitted')::boolean is not true or r ->> 'status' <> 'DEPOSIT_SUBMITTED' or r ->> 'hold_expires_at' is not null then raise exception 'FAIL 6: %', r; end if;
  reset role;
  update public.reservations set hold_expires_at = now() - interval '1 hour' where reservation_reference = ref3;
  perform public.expire_reservation_holds();
  if (select status from public.reservations where reservation_reference = ref3) <> 'DEPOSIT_SUBMITTED' then raise exception 'FAIL 6: submitted deposit expired'; end if;
  a := public.check_reservation_availability(d, '12:00', 2);
  if (a ->> 'remaining_capacity')::integer <> 31 then raise exception 'FAIL 6: seats not held: %', a; end if;

  -- 7: 26–50 pax waits for review and holds seats
  perform set_config('request.jwt.claims', anon_claims, true);
  set local role anon;
  r := public.create_reservation(d2, '13:00', 30, 'Guest Four', 'guest.four@example.com', '91230004');
  if r ->> 'status' <> 'PENDING_REVIEW' or (r ->> 'deposit_amount_cents')::integer <> 5000 or (r ->> 'hold_expires_at')::timestamptz <> now() + interval '60 minutes' then raise exception 'FAIL 7: %', r; end if;
  ref4 := r ->> 'reservation_reference';
  a := public.check_reservation_availability(d2, '13:00', 21);
  if (a ->> 'available')::boolean or (a ->> 'remaining_capacity')::integer <> 20 or a ->> 'reason' <> 'no_capacity' then raise exception 'FAIL 7: %', a; end if;
  a := public.check_reservation_availability(d2, '13:00', 30);
  if (a ->> 'requires_manual_review')::boolean is not true or (a ->> 'requires_deposit')::boolean is not true then raise exception 'FAIL: availability flags: %', a; end if;

  -- 10: 51+ is an inquiry only and takes no seats
  r := public.create_reservation(d3, '13:00', 60, 'Guest Big', 'big@example.com', '91230010');
  if r ->> 'status' <> 'LARGE_PARTY_INQUIRY' then raise exception 'FAIL 10: %', r; end if;
  a := public.check_reservation_availability(d3, '13:00', 2);
  if (a ->> 'remaining_capacity')::integer <> 50 then raise exception 'FAIL 10: inquiry took seats: %', a; end if;
  a := public.check_reservation_availability(d3, '13:00', 60);
  if (a ->> 'large_party_inquiry')::boolean is not true then raise exception 'FAIL 10: %', a; end if;

  -- 13–18: preorder and time rules
  if (public.check_reservation_availability(d, '18:00', 2) ->> 'requires_preorder')::boolean then raise exception 'FAIL 13'; end if;
  r := public.create_reservation(d, '18:00', 2, 'Guest Six', 'six@example.com', '91230013');
  if (r ->> 'requires_preorder')::boolean then raise exception 'FAIL 13: %', r; end if;
  r := public.create_reservation(d, '18:15', 2, 'Guest Six15', 'six15@example.com', '91230014');
  if (r ->> 'requires_preorder')::boolean is not true then raise exception 'FAIL 14: %', r; end if;
  if (public.check_reservation_availability(d, '17:45', 2) ->> 'requires_preorder')::boolean then raise exception 'FAIL 13: earlier time'; end if;
  r := public.create_reservation(d, '19:30', 2, 'Guest Last', 'last@example.com', '91230015');
  if r ->> 'status' <> 'CONFIRMED' or r ->> 'end_time' <> '21:00' then raise exception 'FAIL 15: %', r; end if;
  r := public.create_reservation(d, '19:45', 2, 'Guest Late', 'late@example.com', '91230016');
  if (r ->> 'created')::boolean or r ->> 'reason' <> 'outside_booking_hours' then raise exception 'FAIL 16: %', r; end if;
  r := public.create_reservation(d, '10:15', 2, 'Guest Early', 'early@example.com', '91230016');
  if (r ->> 'created')::boolean or r ->> 'reason' <> 'outside_booking_hours' then raise exception 'FAIL 16: before 10:30: %', r; end if;
  if (public.create_reservation(d, '10:30', 2, 'Guest First', 'first@example.com', '91230016') ->> 'created')::boolean is not true then raise exception 'FAIL: 10:30 refused'; end if;
  r := public.create_reservation(d, '12:10', 2, 'Guest Odd', 'odd@example.com', '91230017');
  if (r ->> 'created')::boolean or r ->> 'reason' <> 'invalid_time_increment' then raise exception 'FAIL 17: %', r; end if;
  r := public.create_reservation((sg_today + interval '3 months')::date + 1, '12:00', 2, 'Guest Far', 'far@example.com', '91230018');
  if (r ->> 'created')::boolean or r ->> 'reason' <> 'too_far_ahead' then raise exception 'FAIL 18: %', r; end if;
  if (public.check_reservation_availability((sg_today + interval '3 months')::date, '12:00', 2) ->> 'available')::boolean is not true then raise exception 'FAIL 18: exactly 3 months refused'; end if;
  if public.check_reservation_availability(sg_today - 1, '12:00', 2) ->> 'reason' <> 'date_in_past' then raise exception 'FAIL: past date'; end if;
  ok := false; begin perform public.create_reservation(d, '12:00', 2, 'No Phone', 'x@example.com', '12345'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL: bad mobile accepted'; end if;
  ok := false; begin perform public.create_reservation(d, '12:00', 2, 'No Email', null, '91230019'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL: guest without email accepted'; end if;

  -- 11: overlap is by 90-minute window, and capacity is the peak at any one moment
  perform public.create_reservation(d4, '12:00', 30, 'Guest Lunch', 'lunch@example.com', '91230020');
  if (public.check_reservation_availability(d4, '13:15', 2) ->> 'remaining_capacity')::integer <> 20 then raise exception 'FAIL 11: 13:15 overlaps 12:00–13:30'; end if;
  if (public.check_reservation_availability(d4, '10:45', 2) ->> 'remaining_capacity')::integer <> 20 then raise exception 'FAIL 11: 10:45 overlaps 12:00–13:30'; end if;
  if (public.check_reservation_availability(d4, '13:30', 2) ->> 'remaining_capacity')::integer <> 50 then raise exception 'FAIL 11: 13:30 does not overlap'; end if;
  if (public.check_reservation_availability(d4, '10:30', 2) ->> 'remaining_capacity')::integer <> 50 then raise exception 'FAIL 11: 10:30 does not overlap'; end if;
  if (public.create_reservation(d4, '13:15', 25, 'Guest Clash', 'clash@example.com', '91230021') ->> 'reason') <> 'no_capacity' then raise exception 'FAIL 11: overlapping booking oversold'; end if;
  perform public.create_reservation(d4, '13:30', 30, 'Guest Tea', 'tea@example.com', '91230022');
  if (public.check_reservation_availability(d4, '12:45', 2) ->> 'remaining_capacity')::integer <> 20 then raise exception 'FAIL 11: back-to-back bookings were added together'; end if;

  -- 12: the last seats cannot be sold twice (bookings are serialised by one lock)
  for i in 1..5 loop
    perform public.create_reservation(d5, '12:00', 9, 'Guest Fill', 'fill@example.com', '9123003' || i);
  end loop;
  r := public.create_reservation(d5, '12:30', 6, 'Guest Over', 'over@example.com', '91230041');
  if (r ->> 'created')::boolean or r ->> 'reason' <> 'no_capacity' or (r ->> 'remaining_capacity')::integer <> 5 then raise exception 'FAIL 12: %', r; end if;
  if (public.create_reservation(d5, '12:30', 5, 'Guest Fit', 'fit@example.com', '91230042') ->> 'created')::boolean is not true then raise exception 'FAIL 12: last 5 seats refused'; end if;
  if (public.create_reservation(d5, '13:15', 1, 'Guest One More', 'more@example.com', '91230043') ->> 'reason') <> 'no_capacity' then raise exception 'FAIL 12: 51st seat sold'; end if;

  -- duplicate submissions: the same request id returns the first booking
  idx := gen_random_uuid();
  r := public.create_reservation(d, '15:00', 2, 'Guest Twice', 'twice@example.com', '91230050', null, idx);
  a := public.create_reservation(d, '15:00', 2, 'Guest Twice', 'twice@example.com', '91230050', null, idx);
  if (a ->> 'duplicate')::boolean is not true or a ->> 'reservation_reference' <> r ->> 'reservation_reference' then raise exception 'FAIL: duplicate submission made a second booking: %', a; end if;

  -- 10 (guest lookup): reference + matching contact, same answer whichever part is wrong
  if public.lookup_reservation(lower(ref1), '9123 0001') is null or public.lookup_reservation(ref1, 'Guest.One@example.com') is null then raise exception 'FAIL: guest lookup with correct details'; end if;
  if public.lookup_reservation(ref1, '91230002') is not null or public.lookup_reservation('PU3R-ZZZZZZZZ', '91230001') is not null
     or public.lookup_reservation(ref1, '') is not null or public.lookup_reservation(ref1, null) is not null then raise exception 'FAIL: guest lookup matched wrong details'; end if;
  reset role;
  if (select count(*) from public.reservations where client_request_id = idx) <> 1 then raise exception 'FAIL: duplicate row stored'; end if;
  if exists (select 1 from public.reservations where reservation_date between d and d7 and customer_id is not null) then raise exception 'FAIL: guest booking attached to a customer'; end if;
  if (select count(*) from public.customers) <> n_customers or (select count(*) from public.customer_accounts) <> n_links then raise exception 'FAIL: guest booking created a customer or account'; end if;

  -- 19: a closed date refuses online booking; a capacity override is used
  insert into public.reservation_date_overrides (reservation_date, online_booking_disabled, public_note) values (d6, true, 'Closed for a private event');
  insert into public.reservation_date_overrides (reservation_date, capacity_override) values (d7, 10);
  perform set_config('request.jwt.claims', anon_claims, true);
  set local role anon;
  r := public.create_reservation(d6, '12:00', 2, 'Guest Closed', 'closed@example.com', '91230060');
  if (r ->> 'created')::boolean or r ->> 'reason' <> 'online_booking_closed' or r ->> 'note' <> 'Closed for a private event' then raise exception 'FAIL 19: %', r; end if;
  if (public.check_reservation_availability(d6, '12:00', 2) ->> 'available')::boolean then raise exception 'FAIL 19: availability says open'; end if;
  if (public.create_reservation(d7, '12:00', 9, 'Guest Cap', 'cap@example.com', '91230061') ->> 'created')::boolean is not true then raise exception 'FAIL: capacity override refused 9 of 10'; end if;
  if (public.create_reservation(d7, '12:00', 2, 'Guest Cap2', 'cap2@example.com', '91230062') ->> 'reason') <> 'no_capacity' then raise exception 'FAIL: capacity override ignored'; end if;
  ok := false; begin perform 1 from public.reservation_date_overrides; exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL: anon could read date overrides'; end if;
  reset role;

  -- ===== 20: signed-in customers =====
  perform set_config('request.jwt.claims', t1_claims, true);
  set local role authenticated;
  r := public.create_reservation(d, '16:00', 2);
  if (r ->> 'created')::boolean is not true then raise exception 'FAIL 20: signed-in booking: %', r; end if;
  ref_t1 := r ->> 'reservation_reference';
  reset role;
  perform set_config('request.jwt.claims', t2_claims, true);
  set local role authenticated;
  ref_t2 := public.create_reservation(d, '16:00', 3) ->> 'reservation_reference';
  a := public.get_my_reservations();
  -- the test account may see real bookings of its own on other dates (linked, or earlier guest bookings matching its email and mobile)
  if (select count(*) from jsonb_array_elements(a) e where (e ->> 'reservation_date')::date between d and d7) <> 1
     or not exists (select 1 from jsonb_array_elements(a) e where e ->> 'reservation_reference' = ref_t2)
     or exists (select 1 from jsonb_array_elements(a) e where e ->> 'reservation_reference' = ref_t1) then raise exception 'FAIL 20: t2 sees %', a; end if;
  reset role;
  if (select customer_id from public.reservations where reservation_reference = ref_t1) is distinct from c1
     or (select customer_id from public.reservations where reservation_reference = ref_t2) is distinct from c2 then raise exception 'FAIL 20: not attached to the linked customer'; end if;
  perform set_config('request.jwt.claims', t1_claims, true);
  set local role authenticated;
  a := public.get_my_reservations();
  -- the test account may hold real bookings of its own on other dates, so only the test dates are counted
  if (select count(*) from jsonb_array_elements(a) e where (e ->> 'reservation_date')::date between d and d7) <> 1
     or not exists (select 1 from jsonb_array_elements(a) e where e ->> 'reservation_reference' = ref_t1)
     or exists (select 1 from jsonb_array_elements(a) e where e ? 'internal_notes' or e ->> 'reservation_reference' = ref_t2) then raise exception 'FAIL 20: t1 sees %', a; end if;
  select count(*) into n from public.reservations;
  if n <> 0 then raise exception 'FAIL 20: customer reads % reservation rows directly', n; end if;
  if public.lookup_reservation(ref_t2, (select phone from public.customers where id = c1)) is not null then raise exception 'FAIL 20: read another customer''s booking'; end if;
  if (public.submit_reservation_deposit_proof(ref4, 'none/proof-1.png') ->> 'submitted')::boolean then raise exception 'FAIL 20: acted on another booking'; end if;

  -- 21: signed in without permission cannot manage
  ok := false; begin perform public.staff_approve_reservation_review(gen_random_uuid()); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL 21: unauthorised approve'; end if;
  ok := false; begin perform public.staff_create_reservation(d, '12:00', 2, 'Sneaky', '91230070'); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL 21: unauthorised staff create'; end if;
  ok := false; begin perform public.staff_update_reservation(gen_random_uuid(), 'x', null, null, null, 'CONFIRMED'); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL 21: unauthorised override'; end if;
  ok := false; begin insert into public.reservation_date_overrides (reservation_date, online_booking_disabled) values (d5, true); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL 21: unauthorised date override'; end if;
  ok := false; begin update public.reservations set status = 'CONFIRMED'; exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL 21: direct status update allowed'; end if;

  -- 25: existing account and address functions still work
  if (public.get_my_customer() ->> 'customer_id')::uuid <> c1 then raise exception 'FAIL 25: get_my_customer'; end if;
  insert into public.customer_addresses (customer_id, label, address, postal_code) values (c1, 'Stage 2A check', 'Blk 2 Test Road', '521124') returning id into idx;
  if not exists (select 1 from public.customer_addresses where id = idx) then raise exception 'FAIL 25: address not readable'; end if;
  delete from public.customer_addresses where id = idx;
  reset role;

  -- ===== 22: reservations.read reads but cannot manage =====
  select id into id1 from public.reservations where reservation_reference = ref1;
  select id into id3 from public.reservations where reservation_reference = ref3;
  select id into id4 from public.reservations where reservation_reference = ref4;
  insert into public.staff_permissions (user_id, permission, granted_by) values (t2, 'reservations.read', o);
  perform set_config('request.jwt.claims', t2_claims, true);
  set local role authenticated;
  select count(*) into n from public.reservations where reservation_date between d and d7;
  if n < 10 then raise exception 'FAIL 22: reader sees % reservations', n; end if;
  if (select count(*) from public.reservation_date_overrides) <> 2 then raise exception 'FAIL 22: reader cannot see date overrides'; end if;
  ok := false; begin perform public.staff_approve_reservation_review(id4); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL 21: reader approved a review'; end if;
  ok := false; begin perform public.staff_cancel_reservation(id1, 'no'); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL 21: reader cancelled'; end if;
  ok := false; begin insert into public.reservation_date_overrides (reservation_date, online_booking_disabled) values (d5, true); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL 21: reader added a date override'; end if;
  update public.reservation_date_overrides set online_booking_disabled = false where reservation_date = d6;
  -- a reader may run the hold refresh
  perform public.staff_refresh_reservation_holds();
  reset role;
  if not (select online_booking_disabled from public.reservation_date_overrides where reservation_date = d6) then raise exception 'FAIL 21: reader changed a date override'; end if;

  -- ===== 23, 8, 9: reservations.manage performs the actions =====
  insert into public.staff_permissions (user_id, permission, granted_by) values (t1, 'reservations.manage', o);
  perform set_config('request.jwt.claims', t1_claims, true);
  set local role authenticated;
  ok := false; begin perform public.staff_verify_reservation_deposit(id4); exception when insufficient_privilege then null; when others then ok := true; end;
  if not ok then raise exception 'FAIL 2: verified a deposit while still in review'; end if;
  r := public.staff_approve_reservation_review(id4, 'Fine for a weekday');
  if r ->> 'status' <> 'AWAITING_DEPOSIT' or (r ->> 'hold_expires_at')::timestamptz <> now() + interval '15 minutes'
     or (r ->> 'reviewed_by')::uuid <> t1 or r ->> 'reviewed_at' is null or (r ->> 'deposit_amount_cents')::integer <> 5000 then raise exception 'FAIL 8: %', r; end if;
  ok := false; begin perform public.staff_approve_reservation_review(id4); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 2: approved twice'; end if;
  reset role;
  p4 := id4::text || '/proof-1.pdf';
  insert into storage.objects (bucket_id, name, metadata) values ('reservation-deposit-proofs', p4, '{"mimetype":"application/pdf","size":1000}');
  perform set_config('request.jwt.claims', anon_claims, true);
  set local role anon;
  if (public.submit_reservation_deposit_proof(ref4, p4, 'guest.four@example.com', 'BANK-1') ->> 'submitted')::boolean is not true then raise exception 'FAIL 8: deposit after approval'; end if;
  reset role;
  perform set_config('request.jwt.claims', t1_claims, true);
  set local role authenticated;
  r := public.staff_reject_reservation_deposit(id4, 'Amount does not match');
  if r ->> 'status' <> 'AWAITING_DEPOSIT' or r ->> 'deposit_status' <> 'PENDING' or (r ->> 'hold_expires_at')::timestamptz <> now() + interval '15 minutes' then raise exception 'FAIL 23: deposit rejection: %', r; end if;
  r := public.staff_verify_reservation_deposit(id4);
  if r ->> 'status' <> 'CONFIRMED' or r ->> 'deposit_status' <> 'VERIFIED' or (r ->> 'deposit_verified_by')::uuid <> t1 or r ->> 'deposit_verified_at' is null then raise exception 'FAIL 23: verify: %', r; end if;
  r := public.staff_reject_reservation_deposit(id3, 'Fake slip', false);
  if r ->> 'status' <> 'REJECTED' or r ->> 'deposit_status' <> 'REJECTED' then raise exception 'FAIL 23: final deposit rejection: %', r; end if;
  r := public.staff_cancel_reservation(id1, 'Customer called');
  if r ->> 'status' <> 'CANCELLED' or (r ->> 'cancelled_by')::uuid <> t1 or r ->> 'cancellation_reason' <> 'Customer called' then raise exception 'FAIL 23: cancel: %', r; end if;
  ok := false; begin perform public.staff_cancel_reservation(id1, 'again'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 2: cancelled twice'; end if;
  if (public.check_reservation_availability(d, '12:00', 2) ->> 'remaining_capacity')::integer <> 50 then raise exception 'FAIL: cancelled/rejected/expired still hold seats at 12:00'; end if;

  -- 9: rejected review releases the seats
  reset role;
  perform set_config('request.jwt.claims', anon_claims, true);
  set local role anon;
  ref2 := public.create_reservation(d3, '13:00', 40, 'Guest Nine', 'nine@example.com', '91230090') ->> 'reservation_reference';
  if (public.check_reservation_availability(d3, '13:00', 2) ->> 'remaining_capacity')::integer <> 10 then raise exception 'FAIL 9: review does not hold seats'; end if;
  reset role;
  select id into idx from public.reservations where reservation_reference = ref2;
  perform set_config('request.jwt.claims', t1_claims, true);
  set local role authenticated;
  r := public.staff_reject_reservation_review(idx, 'Kitchen fully committed');
  if r ->> 'status' <> 'REJECTED' or r ->> 'review_reason' <> 'Kitchen fully committed' or (r ->> 'reviewed_by')::uuid <> t1 then raise exception 'FAIL 9: %', r; end if;
  if (public.check_reservation_availability(d3, '13:00', 2) ->> 'remaining_capacity')::integer <> 50 then raise exception 'FAIL 9: rejected review still holds seats'; end if;

  -- staff override and manual bookings: public rules do not apply, capacity still does unless allowed
  r := public.staff_create_reservation(sg_today, '21:00', 12, 'Walk-in group', '6591230100');
  if r ->> 'status' <> 'CONFIRMED' or r ->> 'guest_mobile' <> '91230100' or (r ->> 'created_by')::uuid <> t1 then raise exception 'FAIL 23: manual booking: %', r; end if;
  ok := false; begin perform public.staff_create_reservation(d5, '12:30', 5, 'Too many', '91230101'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL: manual booking oversold without the override flag'; end if;
  r := public.staff_create_reservation(d5, '12:30', 5, 'VIP table', '91230101', null, null, 'CONFIRMED', 'Owner approved', null, true);
  if r ->> 'status' <> 'CONFIRMED' then raise exception 'FAIL 23: over-capacity override: %', r; end if;
  r := public.staff_update_reservation(id4, 'Customer asked to move', d2, '18:30', 28);
  if r ->> 'start_time' <> '18:30:00' or r ->> 'end_time' <> '20:00:00' or (r ->> 'pax')::integer <> 28 or (r ->> 'requires_preorder')::boolean is not true then raise exception 'FAIL 23: staff change: %', r; end if;
  ok := false; begin perform public.staff_update_reservation(id4, 'Too big', d5, '12:00'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL: staff move oversold without the override flag'; end if;
  r := public.staff_update_reservation(id1, 'Cancelled by mistake', null, null, null, 'CONFIRMED');
  if r ->> 'status' <> 'CONFIRMED' then raise exception 'FAIL 23: status override: %', r; end if;
  insert into public.reservation_date_overrides (reservation_date, online_booking_disabled, internal_note) values (d5, true, 'Full house');
  update public.reservation_date_overrides set capacity_override = 12 where reservation_date = d7;
  delete from public.reservation_date_overrides where reservation_date = d6;
  reset role;

  -- 24: audit log
  for r in select jsonb_build_object('a', x) from unnest(array[
      'reservations.created', 'reservations.expired', 'reservations.deposit_proof_submitted', 'reservations.review_approved',
      'reservations.review_rejected', 'reservations.deposit_rejected', 'reservations.deposit_verified',
      'reservations.cancelled', 'reservations.staff_created', 'reservations.staff_updated',
      'reservation_date_overrides.created', 'reservation_date_overrides.updated', 'reservation_date_overrides.deleted']) x loop
    if not exists (select 1 from public.audit_log where action = r ->> 'a') then raise exception 'FAIL 24: no audit entry for %', r ->> 'a'; end if;
  end loop;
  if not exists (select 1 from public.audit_log where action = 'reservations.review_approved' and actor_user_id = t1 and entity_id = id4::text
                 and before_data ->> 'status' = 'PENDING_REVIEW' and after_data ->> 'status' = 'AWAITING_DEPOSIT') then raise exception 'FAIL 24: approval entry incomplete'; end if;
  if not exists (select 1 from public.audit_log where action = 'reservations.staff_updated' and actor_user_id = t1
                 and before_data ->> 'pax' = '30' and after_data ->> 'pax' = '28') then raise exception 'FAIL 24: staff change entry incomplete'; end if;
  if not exists (select 1 from public.audit_log where action = 'reservations.created' and actor_user_id is null)
     or not exists (select 1 from public.audit_log where action = 'reservations.created' and actor_user_id = t2) then raise exception 'FAIL 24: creation actor'; end if;

  -- 26: Tingkat untouched
  if public.tingkat_price_cents(2) <> 67800 or public.tingkat_price_cents(6) <> 155800 then raise exception 'FAIL 26: Tingkat prices'; end if;
  if (select count(*) from pg_policies where schemaname = 'public' and tablename in ('tingkat_orders', 'payments', 'change_requests')) <> 6
     or (select count(*) from pg_policies where schemaname = 'public' and tablename = 'customers') <> 2 then raise exception 'FAIL 26: Tingkat policies changed'; end if;
  if exists (select 1 from pg_trigger g join pg_class c on c.oid = g.tgrelid join pg_namespace s on s.oid = c.relnamespace
             where s.nspname = 'public' and c.relname in ('tingkat_orders', 'payments', 'change_requests', 'customers') and not g.tgisinternal) then raise exception 'FAIL 26: trigger added to a Tingkat table'; end if;
  if exists (select 1 from public.tingkat_orders o_ where public.get_order_confirmation(o_.confirmation_token) is null) then raise exception 'FAIL 26: order confirmation lookup'; end if;

  raise exception 'RESERVATION TESTS PASSED - all test rows rolled back';
end $$;

-- Two-session check for rule 12 (run by hand, nothing is kept):
--   session A:  do $$ begin perform public.expire_reservation_holds(); perform pg_sleep(8);
--               raise exception 'A done'; end $$;
--   session B (while A sleeps): the same block, or any create_reservation call. B waits in
--   pg_locks (locktype 'advisory', granted = false) until A ends, so B always decides on
--   capacity after A's booking is final.
