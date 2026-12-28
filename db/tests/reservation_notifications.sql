-- Rule check for staff reservation notifications. Run it as one statement with the
-- data-change tool. It always ends with an exception so everything it creates is rolled back:
--   "NOTIFICATION TESTS PASSED - all test rows rolled back"  = success
--   "FAIL n: ..."                                            = check n is broken
-- Needs the owner account and one signed-in account that is linked to a customer and is not
-- staff. It sends no email and never calls place_tingkat_order.
do $$
declare
  o uuid; t1 uuid;
  sg_today date := (now() at time zone 'Asia/Singapore')::date;
  d1 date := sg_today + 60;
  r jsonb;
  ref_s text; ref_b text; ref_r text; ref_l text; ref_x text;
  id_s uuid; id_b uuid; id_r uuid; id_l uuid;
  p1 text; p2 text;
  n integer; n0 integer; ok boolean;
  n_orders integer; n_customers integer; n_links integer; n_food integer;
  nid uuid;
  anon_claims text := '{"role":"anon"}';
  o_claims text; t1_claims text;
  bucket constant text := 'reservation-deposit-proofs';
begin
  select r_.user_id into o from public.user_roles r_ where r_.role = 'admin' order by r_.user_id limit 1;
  select a_.user_id into t1 from public.customer_accounts a_
    where not exists (select 1 from public.user_roles x where x.user_id = a_.user_id)
      and not exists (select 1 from public.staff_permissions s where s.user_id = a_.user_id)
    order by a_.created_at limit 1;
  if o is null or t1 is null then raise exception 'SETUP: need the owner and one linked non-staff account'; end if;
  if exists (select 1 from public.reservations where reservation_date = d1)
     or exists (select 1 from public.reservation_date_overrides where reservation_date = d1) then
    raise exception 'SETUP: the test date is already in use';
  end if;
  o_claims := json_build_object('sub', o, 'role', 'authenticated')::text;
  t1_claims := json_build_object('sub', t1, 'role', 'authenticated')::text;
  select count(*) into n_orders from public.tingkat_orders;
  select count(*) into n_customers from public.customers;
  select count(*) into n_links from public.customer_accounts;
  select count(*) into n_food from public.food_orders;
  select count(*) into n0 from public.reservation_notifications;

  -- ===== 7: an ordinary small booking and a plain deposit booking notify nobody =====
  perform set_config('request.jwt.claims', anon_claims, true);
  set local role anon;
  r := public.create_reservation(d1, '12:00', 4, 'Small Party', 'small@example.com', '91250001');
  if r ->> 'status' <> 'CONFIRMED' then raise exception 'SETUP: small booking %', r; end if;
  ref_s := r ->> 'reservation_reference';
  r := public.create_reservation(d1, '12:00', 12, 'Deposit Party', 'deposit@example.com', '91250002');
  if r ->> 'status' <> 'AWAITING_DEPOSIT' then raise exception 'SETUP: deposit booking %', r; end if;
  ref_b := r ->> 'reservation_reference';
  reset role;
  select id into id_s from public.reservations where reservation_reference = ref_s;
  select id into id_b from public.reservations where reservation_reference = ref_b;
  select count(*) into n from public.reservation_notifications;
  if n <> n0 then raise exception 'FAIL 7: % notification(s) for ordinary bookings', n - n0; end if;

  -- ===== 4: a 26-50 pax request needing review is recorded once =====
  set local role anon;
  r := public.create_reservation(d1, '16:00', 30, 'Review Party', 'review@example.com', '91250003');
  if r ->> 'status' <> 'PENDING_REVIEW' then raise exception 'SETUP: review booking %', r; end if;
  ref_r := r ->> 'reservation_reference';
  -- ===== 5: a 51+ pax inquiry is recorded once =====
  r := public.create_reservation(d1, '16:00', 60, 'Large Party', 'large@example.com', '91250004');
  if r ->> 'status' <> 'LARGE_PARTY_INQUIRY' then raise exception 'SETUP: large booking %', r; end if;
  ref_l := r ->> 'reservation_reference';
  reset role;
  select id into id_r from public.reservations where reservation_reference = ref_r;
  select id into id_l from public.reservations where reservation_reference = ref_l;
  select count(*) into n from public.reservation_notifications
    where reservation_id = id_r and event_type = 'PENDING_REVIEW' and status = 'PENDING' and reservation_reference = ref_r;
  if n <> 1 then raise exception 'FAIL 4: % review notification(s)', n; end if;
  select count(*) into n from public.reservation_notifications
    where reservation_id = id_l and event_type = 'LARGE_PARTY_INQUIRY' and (details ->> 'pax')::integer = 60;
  if n <> 1 then raise exception 'FAIL 5: % large-party notification(s)', n; end if;
  -- a request staff key in themselves is not emailed back to staff
  perform set_config('request.jwt.claims', o_claims, true);
  set local role authenticated;
  r := public.staff_create_reservation(d1, '19:00', 28, 'Staff Made', '91250009', null, null, 'PENDING_REVIEW');
  reset role;
  if exists (select 1 from public.reservation_notifications where reservation_id = (r ->> 'id')::uuid) then
    raise exception 'FAIL 4: a staff-created request raised a notification'; end if;

  -- ===== 1: first deposit proof creates exactly one notification =====
  perform set_config('request.jwt.claims', anon_claims, true);
  set local role anon;
  p1 := public.request_reservation_deposit_upload(ref_b, 'image/png', '91250002') ->> 'path';
  reset role;
  if p1 is null then raise exception 'SETUP: no upload path'; end if;
  insert into storage.objects (bucket_id, name, metadata) values (bucket, p1, '{"mimetype":"image/png","size":5000}');
  set local role anon;
  r := public.submit_reservation_deposit_proof(ref_b, p1, '91250002');
  if (r ->> 'submitted')::boolean is not true then raise exception 'SETUP: proof not accepted %', r; end if;
  -- ===== 3: a retry of the same action and re-reading the booking add nothing =====
  r := public.submit_reservation_deposit_proof(ref_b, p1, '91250002');
  if (r ->> 'submitted')::boolean then raise exception 'FAIL 3: the same proof was accepted twice'; end if;
  perform public.lookup_reservation(ref_b, '91250002');
  reset role;
  select count(*) into n from public.reservation_notifications where reservation_id = id_b;
  if n <> 1 then raise exception 'FAIL 1/3: % proof notification(s) instead of 1', n; end if;
  if not exists (select 1 from public.reservation_notifications where reservation_id = id_b
      and event_type = 'DEPOSIT_PROOF_SUBMITTED' and (details ->> 'resubmission')::boolean is false
      and details ->> 'status' = 'DEPOSIT_SUBMITTED' and details ->> 'deposit_status' = 'SUBMITTED') then
    raise exception 'FAIL 1: first proof not recorded as a first submission'; end if;

  -- ===== 2: after staff ask for another proof, the replacement is a new re-submission event =====
  perform set_config('request.jwt.claims', o_claims, true);
  set local role authenticated;
  perform public.staff_reject_reservation_deposit(id_b, 'Test: unreadable', true);
  reset role;
  select count(*) into n from public.reservation_notifications where reservation_id = id_b;
  if n <> 1 then raise exception 'FAIL 2: a staff rejection raised a notification'; end if;
  perform set_config('request.jwt.claims', anon_claims, true);
  set local role anon;
  p2 := public.request_reservation_deposit_upload(ref_b, 'application/pdf', '91250002') ->> 'path';
  reset role;
  if p2 is null then raise exception 'SETUP: no second upload path'; end if;
  if not exists (select 1 from storage.objects where bucket_id = bucket and name = p2) then
    insert into storage.objects (bucket_id, name, metadata) values (bucket, p2, '{"mimetype":"application/pdf","size":9000}');
  end if;
  set local role anon;
  r := public.submit_reservation_deposit_proof(ref_b, p2, '91250002');
  if (r ->> 'submitted')::boolean is not true then raise exception 'SETUP: replacement proof not accepted %', r; end if;
  reset role;
  select count(*) into n from public.reservation_notifications where reservation_id = id_b
    and event_type = 'DEPOSIT_PROOF_RESUBMITTED' and (details ->> 'resubmission')::boolean;
  if n <> 1 then raise exception 'FAIL 2: % re-submission notification(s)', n; end if;
  select count(*) into n from public.reservation_notifications where reservation_id = id_b;
  if n <> 2 then raise exception 'FAIL 2: % notifications for two proofs', n; end if;

  -- ===== 9: nothing recorded for the email names the proof file =====
  if exists (select 1 from public.reservation_notifications
             where reservation_id = id_b and (details::text like '%proof-%' or details::text like '%' || bucket || '%'
               or details ? 'deposit_proof_path')) then
    raise exception 'FAIL 9: the proof file location was recorded for the email'; end if;

  -- ===== 10: customers and visitors cannot read or use the notification log =====
  perform set_config('request.jwt.claims', t1_claims, true);
  set local role authenticated;
  select count(*) into n from public.reservation_notifications;
  if n <> 0 then raise exception 'FAIL 10: a customer sees % notification(s)', n; end if;
  ok := false; begin insert into public.reservation_notifications (reservation_id, reservation_reference, event_type, dedupe_key)
    values (id_s, ref_s, 'PENDING_REVIEW', 'x'); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL 10: a customer could add a notification'; end if;
  ok := false; begin perform public.claim_reservation_notifications(5); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL 10: a customer could claim notifications'; end if;
  ok := false; begin perform public.record_reservation_notification_result(gen_random_uuid(), true); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL 10: a customer could record a result'; end if;
  reset role;
  perform set_config('request.jwt.claims', anon_claims, true);
  set local role anon;
  ok := false; begin select count(*) into n from public.reservation_notifications; exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL 10: a visitor can read the notification log'; end if;
  ok := false; begin perform public.claim_reservation_notifications(5); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL 10: a visitor could claim notifications'; end if;
  reset role;
  perform set_config('request.jwt.claims', o_claims, true);
  set local role authenticated;
  select count(*) into n from public.reservation_notifications where reservation_id in (id_b, id_r, id_l);
  if n <> 4 then raise exception 'FAIL 10: staff see % of 4 notifications', n; end if;
  reset role;

  -- ===== 3: each waiting notification is handed out once =====
  set local role service_role;
  select count(*) into n from public.claim_reservation_notifications(25) c where c.reservation_id in (id_b, id_r, id_l);
  if n <> 4 then raise exception 'FAIL 3: % of 4 notifications handed out', n; end if;
  select count(*) into n from public.claim_reservation_notifications(25) c where c.reservation_id in (id_b, id_r, id_l);
  if n <> 0 then raise exception 'FAIL 3: % notification(s) handed out a second time', n; end if;

  -- ===== 8: a failed email is recorded and the proof submission stays as it was =====
  select id into nid from public.reservation_notifications where reservation_id = id_b and event_type = 'DEPOSIT_PROOF_RESUBMITTED';
  if not public.record_reservation_notification_result(nid, false, 'ops@example.com', 'provider offline') then
    raise exception 'FAIL 8: failure not recorded'; end if;
  if public.record_reservation_notification_result(nid, true, 'ops@example.com') then
    raise exception 'FAIL 8: a finished notification was changed again'; end if;
  select id into nid from public.reservation_notifications where reservation_id = id_r;
  perform public.record_reservation_notification_result(nid, true, 'ops@example.com');
  reset role;
  if not exists (select 1 from public.reservation_notifications where reservation_id = id_b
      and event_type = 'DEPOSIT_PROOF_RESUBMITTED' and status = 'FAILED' and failure_reason = 'provider offline'
      and recipient = 'ops@example.com' and attempted_at is not null and attempts = 1) then
    raise exception 'FAIL 8: failed email not logged with its reason'; end if;
  if not exists (select 1 from public.reservation_notifications where reservation_id = id_r
      and status = 'SENT' and failure_reason is null and recipient = 'ops@example.com') then
    raise exception 'FAIL 8: sent email not logged'; end if;
  if (select status from public.reservations where id = id_b) <> 'DEPOSIT_SUBMITTED'
     or (select deposit_proof_path from public.reservations where id = id_b) <> p2 then
    raise exception 'FAIL 8: a failed email changed the proof submission'; end if;

  -- ===== 8: even if the notification itself cannot be recorded, the customer's action succeeds =====
  alter table public.reservation_notifications
    add constraint tmp_block_large check (event_type <> 'LARGE_PARTY_INQUIRY') not valid;
  perform set_config('request.jwt.claims', anon_claims, true);
  set local role anon;
  r := public.create_reservation(d1, '16:00', 70, 'Blocked Note', 'blocked@example.com', '91250005');
  reset role;
  alter table public.reservation_notifications drop constraint tmp_block_large;
  ref_x := r ->> 'reservation_reference';
  if r ->> 'status' <> 'LARGE_PARTY_INQUIRY' or not exists (select 1 from public.reservations where reservation_reference = ref_x) then
    raise exception 'FAIL 8: a notification problem stopped the booking: %', r; end if;
  if exists (select 1 from public.reservation_notifications n_ join public.reservations x on x.id = n_.reservation_id
             where x.reservation_reference = ref_x) then raise exception 'SETUP: the blocked notification was recorded'; end if;

  -- ===== 6: cancelling after a deposit was submitted notifies staff; an ordinary cancellation does not =====
  set local role anon;
  r := public.customer_cancel_reservation(ref_b, '91250002', 'deposit@example.com', 'Test');
  if (r ->> 'cancelled')::boolean is not true then raise exception 'SETUP: cancellation refused %', r; end if;
  r := public.customer_cancel_reservation(ref_b, '91250002', 'deposit@example.com', 'Test again');
  if (r ->> 'cancelled')::boolean then raise exception 'SETUP: cancelled twice'; end if;
  r := public.customer_cancel_reservation(ref_s, '91250001', 'small@example.com');
  if (r ->> 'cancelled')::boolean is not true then raise exception 'SETUP: small cancellation refused %', r; end if;
  r := public.customer_cancel_reservation(ref_r, '91250003', 'review@example.com');
  if (r ->> 'cancelled')::boolean is not true then raise exception 'SETUP: review cancellation refused %', r; end if;
  reset role;
  select count(*) into n from public.reservation_notifications where reservation_id = id_b and event_type = 'DEPOSIT_CANCELLATION'
    and details ->> 'cancellation_outcome' = 'STAFF_REVIEW_REQUIRED' and details ->> 'cancelled_at' is not null
    and details ->> 'previous_deposit_status' = 'SUBMITTED' and status = 'PENDING';
  if n <> 1 then raise exception 'FAIL 6: % cancellation notification(s)', n; end if;
  if exists (select 1 from public.reservation_notifications where reservation_id in (id_s, id_r) and event_type = 'DEPOSIT_CANCELLATION') then
    raise exception 'FAIL 7: a cancellation without a deposit raised a notification'; end if;
  if exists (select 1 from public.reservation_notifications where reservation_id = id_s) then
    raise exception 'FAIL 7: the small booking raised a notification'; end if;

  -- ===== 12-14: nothing outside reservations moved =====
  if (select count(*) from public.tingkat_orders) <> n_orders or (select count(*) from public.customers) <> n_customers
     or (select count(*) from public.customer_accounts) <> n_links or (select count(*) from public.food_orders) <> n_food then
    raise exception 'FAIL 12-14: Tingkat, customer or food-order rows changed'; end if;

  raise exception 'NOTIFICATION TESTS PASSED - all test rows rolled back';
end $$;
