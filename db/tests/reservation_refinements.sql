-- Rule check for the reservation refinements: 60-minute review hold, private deposit proof,
-- customer cancellation. Run it as one statement with the data-change tool. It always ends
-- with an exception so every row and file record it creates is rolled back:
--   "REFINEMENT TESTS PASSED - all test rows rolled back"  = success
--   "FAIL n: ..."                                          = check n of the brief is broken
-- Needs the owner account and two other signed-in accounts that are linked to a customer.
-- It never calls place_tingkat_order. Real file uploads are checked separately (see the end).
do $$
declare
  o uuid; t1 uuid; t2 uuid; c1 uuid; c2 uuid;
  sg_now timestamp := now() at time zone 'Asia/Singapore';
  sg_today date := (now() at time zone 'Asia/Singapore')::date;
  d1 date := sg_today + 50;  -- review hold, late approval, proof
  d2 date := sg_today + 51;  -- same contact, another date
  d3 date := sg_today + 52;  -- signed-in customer's booking
  d4 date := sg_today + 53;  -- cancellations
  soon_date date; soon_time time;
  r jsonb; a jsonb;
  ref_a text; ref_e text; ref_t1 text; ref_b text; ref_c text; ref_d text; ref_s text;
  id_a uuid; id_e uuid; id_t1 uuid; id_s uuid;
  p_a text; p_t1 text; c1_phone text; c1_email text;
  n integer; n_customers integer; n_links integer; n_orders integer;
  ok boolean;
  anon_claims text := '{"role":"anon"}';
  t1_claims text; t2_claims text; o_claims text;
  bucket constant text := 'reservation-deposit-proofs';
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
  -- a start that is in the future but less than 24 hours away, inside one calendar day
  if sg_now::time < time '15:00' then soon_date := sg_today; soon_time := time '20:00';
  else soon_date := sg_today + 1; soon_time := time '10:00'; end if;
  if exists (select 1 from public.reservations where reservation_date between d1 and d4 or reservation_date = soon_date)
     or exists (select 1 from public.reservation_date_overrides where reservation_date between sg_today and d4)
     or exists (select 1 from storage.objects where bucket_id = bucket) then
    raise exception 'SETUP: the test dates or the proof bucket are already in use';
  end if;
  o_claims := json_build_object('sub', o, 'role', 'authenticated')::text;
  t1_claims := json_build_object('sub', t1, 'role', 'authenticated')::text;
  t2_claims := json_build_object('sub', t2, 'role', 'authenticated')::text;
  select phone, email into c1_phone, c1_email from public.customers where id = c1;
  select count(*) into n_customers from public.customers;
  select count(*) into n_links from public.customer_accounts;
  select count(*) into n_orders from public.tingkat_orders;

  -- ===== 1, 2: a 26-50 pax request waits for review and holds seats for 60 minutes =====
  perform set_config('request.jwt.claims', anon_claims, true);
  set local role anon;
  r := public.create_reservation(d1, '13:00', 30, 'Guest A', 'guest.a@example.com', '91240001');
  if r ->> 'status' <> 'PENDING_REVIEW' then raise exception 'FAIL 1: %', r; end if;
  if (r ->> 'hold_expires_at')::timestamptz <> now() + interval '60 minutes' then raise exception 'FAIL 2: hold is not 60 minutes: %', r; end if;
  ref_a := r ->> 'reservation_reference';
  a := public.check_reservation_availability(d1, '13:00', 2);
  if (a ->> 'remaining_capacity')::integer <> 20 then raise exception 'FAIL 1: review request not holding seats: %', a; end if;

  -- ===== 7: one unconfirmed seat-holding request per email + mobile per date =====
  r := public.create_reservation(d1, '18:00', 12, 'Guest A', 'Guest.A@example.com', '+65 9124 0001');
  if (r ->> 'created')::boolean or r ->> 'reason' <> 'duplicate_request' then raise exception 'FAIL 7: second holding request accepted: %', r; end if;
  r := public.create_reservation(d1, '13:00', 28, 'Guest A', 'guest.a@example.com', '91240001');
  if (r ->> 'created')::boolean or r ->> 'reason' <> 'duplicate_request' then raise exception 'FAIL 7: second review request accepted: %', r; end if;
  r := public.create_reservation(d1, '13:00', 4, 'Guest A', 'guest.a@example.com', '91240001');
  if r ->> 'status' <> 'CONFIRMED' then raise exception 'FAIL 7: a separate confirmed booking was blocked: %', r; end if;
  r := public.create_reservation(d2, '12:00', 12, 'Guest A', 'guest.a@example.com', '91240001');
  if r ->> 'status' <> 'AWAITING_DEPOSIT' then raise exception 'FAIL 7: another date was blocked: %', r; end if;
  -- a confirmed booking never blocks a later request from the same contact
  r := public.create_reservation(d2, '18:00', 3, 'Guest F', 'guest.f@example.com', '91240006');
  r := public.create_reservation(d2, '18:00', 11, 'Guest F', 'guest.f@example.com', '91240006');
  if r ->> 'status' <> 'AWAITING_DEPOSIT' then raise exception 'FAIL 7: blocked by own confirmed booking: %', r; end if;
  reset role;
  select id into id_a from public.reservations where reservation_reference = ref_a;

  -- ===== 3: after 60 minutes the request stays, but takes no seats =====
  update public.reservations set hold_expires_at = now() - interval '1 minute' where id = id_a;
  perform set_config('request.jwt.claims', anon_claims, true);
  set local role anon;
  a := public.check_reservation_availability(d1, '13:00', 2);
  if (a ->> 'remaining_capacity')::integer <> 46 then raise exception 'FAIL 3: lapsed review hold still counted: %', a; end if;
  if public.lookup_reservation(ref_a, '91240001') ->> 'status' <> 'PENDING_REVIEW' then raise exception 'FAIL 3: request no longer shown as waiting'; end if;
  -- someone else takes most of the seats meanwhile (this also runs the sweep)
  r := public.create_reservation(d1, '13:00', 25, 'Guest E', 'guest.e@example.com', '91240005');
  if r ->> 'status' <> 'AWAITING_DEPOSIT' then raise exception 'FAIL 3: freed seats could not be booked: %', r; end if;
  ref_e := r ->> 'reservation_reference';
  reset role;
  select id into id_e from public.reservations where reservation_reference = ref_e;
  if (select status from public.reservations where id = id_a) <> 'PENDING_REVIEW'
     or (select review_hold_released_at from public.reservations where id = id_a) is null then raise exception 'FAIL 3: request was changed or release not stamped'; end if;
  if not exists (select 1 from public.audit_log where action = 'reservations.review_hold_expired'
                 and entity_id = id_a::text and actor_user_id is null) then raise exception 'FAIL 19: review hold release not audited'; end if;
  perform set_config('request.jwt.claims', o_claims, true);
  set local role authenticated;
  select count(*) into n from public.reservations where id = id_a and status = 'PENDING_REVIEW';
  if n <> 1 then raise exception 'FAIL 3: staff cannot see the lapsed request'; end if;

  -- ===== 4, 5: late approval re-checks capacity and fails safely when the seats are gone =====
  ok := false;
  begin perform public.staff_approve_reservation_review(id_a);
  exception when others then ok := sqlerrm like 'Not enough capacity%'; end;
  if not ok then raise exception 'FAIL 5: late approval oversold the restaurant'; end if;
  if (select status from public.reservations where id = id_a) <> 'PENDING_REVIEW' then raise exception 'FAIL 5: request changed by a refused approval'; end if;

  -- ===== 6: once seats are free again, late approval starts a fresh 15-minute deposit hold =====
  perform public.staff_cancel_reservation(id_e, 'Test: freeing seats');
  r := public.staff_approve_reservation_review(id_a, 'Seats free again');
  if r ->> 'status' <> 'AWAITING_DEPOSIT' or (r ->> 'hold_expires_at')::timestamptz <> now() + interval '15 minutes'
     or (r ->> 'deposit_amount_cents')::integer <> 5000 then raise exception 'FAIL 6: %', r; end if;
  reset role;
  a := public.check_reservation_availability(d1, '13:00', 2);
  if (a ->> 'remaining_capacity')::integer <> 16 then raise exception 'FAIL 6: approved request not holding seats: %', a; end if;

  -- ===== 8: proof file submission =====
  perform set_config('request.jwt.claims', anon_claims, true);
  set local role anon;
  ok := false; begin perform public.submit_reservation_deposit(ref_a, '91240001', 'TYPED-ONLY'); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL 8: typed reference without a file still accepted'; end if;
  r := public.request_reservation_deposit_upload(ref_a, 'text/plain', '91240001');
  if (r ->> 'allowed')::boolean or r ->> 'reason' <> 'unsupported_file_type' then raise exception 'FAIL 8: text file allowed: %', r; end if;
  r := public.request_reservation_deposit_upload(ref_a, 'application/pdf', '98888888');
  if (r ->> 'allowed')::boolean or r ->> 'reason' <> 'not_available' then raise exception 'FAIL 8: wrong contact got an upload path: %', r; end if;
  r := public.request_reservation_deposit_upload(ref_a, 'application/pdf', 'guest.a@example.com');
  if (r ->> 'allowed')::boolean is not true or r ->> 'path' <> id_a::text || '/proof-1.pdf' then raise exception 'FAIL 8: upload path: %', r; end if;
  p_a := r ->> 'path';
  if (public.submit_reservation_deposit_proof(ref_a, p_a, '91240001') ->> 'submitted')::boolean then raise exception 'FAIL 8: accepted without an uploaded file'; end if;
  reset role;
  insert into storage.objects (bucket_id, name, metadata) values (bucket, p_a, '{"mimetype":"application/pdf","size":120000}');
  insert into storage.objects (bucket_id, name, metadata) values (bucket, id_e::text || '/proof-1.png', '{"mimetype":"image/png","size":5000}');
  perform set_config('request.jwt.claims', anon_claims, true);
  set local role anon;
  if (public.submit_reservation_deposit_proof(ref_a, id_e::text || '/proof-1.png', '91240001') ->> 'submitted')::boolean then raise exception 'FAIL 8: accepted a file from another booking'; end if;
  if (public.submit_reservation_deposit_proof(ref_a, p_a, '98888888') ->> 'submitted')::boolean then raise exception 'FAIL 8: wrong contact accepted'; end if;
  r := public.submit_reservation_deposit_proof(ref_a, p_a, '(65) 9124-0001', 'PAYNOW-778');
  if (r ->> 'submitted')::boolean is not true or r ->> 'status' <> 'DEPOSIT_SUBMITTED' or r ->> 'hold_expires_at' is not null
     or (r ->> 'has_deposit_proof')::boolean is not true or r ? 'deposit_proof_path' then raise exception 'FAIL 8: %', r; end if;
  reset role;
  if not exists (select 1 from public.reservations where id = id_a and deposit_proof_path = p_a
                 and deposit_proof_content_type = 'application/pdf' and deposit_proof_reference = 'PAYNOW-778'
                 and deposit_submitted_at = now() and deposit_status = 'SUBMITTED') then raise exception 'FAIL 8: proof not recorded'; end if;

  -- ===== 10: proof submitted in time keeps the seats while staff verify =====
  update public.reservations set hold_expires_at = now() - interval '2 hours' where id = id_a;
  perform public.expire_reservation_holds();
  if (select status from public.reservations where id = id_a) <> 'DEPOSIT_SUBMITTED' then raise exception 'FAIL 10: submitted deposit expired'; end if;
  a := public.check_reservation_availability(d1, '13:00', 2);
  if (a ->> 'remaining_capacity')::integer <> 16 then raise exception 'FAIL 10: seats released during verification: %', a; end if;

  -- ===== 9: who can open a proof file =====
  perform set_config('request.jwt.claims', t1_claims, true);
  set local role authenticated;
  r := public.create_reservation(d3, '12:00', 12);
  if r ->> 'status' <> 'AWAITING_DEPOSIT' then raise exception 'FAIL 9 setup: %', r; end if;
  ref_t1 := r ->> 'reservation_reference';
  r := public.request_reservation_deposit_upload(ref_t1, 'image/jpeg');
  if (r ->> 'allowed')::boolean is not true then raise exception 'FAIL 8: signed-in owner refused an upload path: %', r; end if;
  p_t1 := r ->> 'path';
  ok := false; begin insert into storage.objects (bucket_id, name, metadata) values (bucket, p_t1, '{"mimetype":"image/jpeg"}'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 9: a customer could write into the proof bucket directly'; end if;
  reset role;
  select id into id_t1 from public.reservations where reservation_reference = ref_t1;
  if (select customer_id from public.reservations where id = id_t1) is distinct from c1 then raise exception 'FAIL 9 setup: not attached to the customer'; end if;
  insert into storage.objects (bucket_id, name, metadata) values (bucket, p_t1, '{"mimetype":"image/jpeg","size":90000}');
  perform set_config('request.jwt.claims', t2_claims, true);
  set local role authenticated;
  if (public.request_reservation_deposit_upload(ref_t1, 'image/jpeg') ->> 'allowed')::boolean then raise exception 'FAIL 9: another customer got an upload path'; end if;
  if (public.submit_reservation_deposit_proof(ref_t1, p_t1) ->> 'submitted')::boolean then raise exception 'FAIL 9: another customer submitted proof'; end if;
  reset role;
  perform set_config('request.jwt.claims', t1_claims, true);
  set local role authenticated;
  select count(*) into n from storage.objects where bucket_id = bucket;
  if n <> 0 then raise exception 'FAIL 9: customer sees % files before any is recorded on their booking', n; end if;
  r := public.submit_reservation_deposit_proof(ref_t1, p_t1);
  if (r ->> 'submitted')::boolean is not true then raise exception 'FAIL 8: signed-in owner could not submit proof: %', r; end if;
  select count(*) into n from storage.objects where bucket_id = bucket;
  if n <> 1 or not exists (select 1 from storage.objects where bucket_id = bucket and name = p_t1) then raise exception 'FAIL 9: owner sees % files instead of their own one', n; end if;
  begin delete from storage.objects where bucket_id = bucket and name = p_t1; exception when others then null; end;
  begin update storage.objects set name = name || 'x' where bucket_id = bucket and name = p_t1; exception when others then null; end;
  reset role;
  if not exists (select 1 from storage.objects where bucket_id = bucket and name = p_t1) then raise exception 'FAIL 9: a customer could remove or rename a proof file'; end if;
  perform set_config('request.jwt.claims', t2_claims, true);
  set local role authenticated;
  select count(*) into n from storage.objects where bucket_id = bucket;
  if n <> 0 then raise exception 'FAIL 9: another customer sees % proof files', n; end if;
  reset role;
  perform set_config('request.jwt.claims', anon_claims, true);
  set local role anon;
  n := 0; begin select count(*) into n from storage.objects where bucket_id = bucket; exception when insufficient_privilege then n := 0; end;
  if n <> 0 then raise exception 'FAIL 9: a signed-out visitor sees % proof files', n; end if;
  reset role;
  -- staff: reservations.read is enough to open proofs; the admin sees them too
  insert into public.staff_permissions (user_id, permission, granted_by) values (t2, 'reservations.read', o);
  perform set_config('request.jwt.claims', t2_claims, true);
  set local role authenticated;
  select count(*) into n from storage.objects where bucket_id = bucket;
  if n <> 3 then raise exception 'FAIL 9: staff with reservations.read sees % of 3 proof files', n; end if;
  reset role;
  delete from public.staff_permissions where user_id = t2 and permission = 'reservations.read';
  perform set_config('request.jwt.claims', o_claims, true);
  set local role authenticated;
  select count(*) into n from storage.objects where bucket_id = bucket;
  if n <> 3 then raise exception 'FAIL 9: admin sees % of 3 proof files', n; end if;
  reset role;

  -- ===== 11, 15, 18: cancel a request waiting for review =====
  perform set_config('request.jwt.claims', anon_claims, true);
  set local role anon;
  r := public.create_reservation(d4, '13:00', 30, 'Guest B', 'guest.b@example.com', '91240002');
  ref_b := r ->> 'reservation_reference';
  if (public.check_reservation_availability(d4, '13:00', 2) ->> 'remaining_capacity')::integer <> 20 then raise exception 'FAIL 15 setup'; end if;
  if (public.customer_cancel_reservation(ref_b, '91240002', 'wrong@example.com') ->> 'cancelled')::boolean then raise exception 'FAIL 18: wrong email accepted'; end if;
  if (public.customer_cancel_reservation(ref_b, '98888888', 'guest.b@example.com') ->> 'cancelled')::boolean then raise exception 'FAIL 18: wrong mobile accepted'; end if;
  if (public.customer_cancel_reservation(ref_b, '91240002') ->> 'cancelled')::boolean then raise exception 'FAIL 18: mobile alone accepted'; end if;
  if (public.customer_cancel_reservation(ref_b, null, 'guest.b@example.com') ->> 'cancelled')::boolean then raise exception 'FAIL 18: email alone accepted'; end if;
  if (public.customer_cancel_reservation('PU3R-ZZZZZZZZ', '91240002', 'guest.b@example.com'))
       <> (public.customer_cancel_reservation(ref_b, '91240002', 'wrong@example.com')) then raise exception 'FAIL 18: failures are not generic'; end if;
  r := public.customer_cancel_reservation(ref_b, '+65 9124 0002', 'Guest.B@example.com', 'Plans changed');
  if (r ->> 'cancelled')::boolean is not true or r ->> 'status' <> 'CANCELLED'
     or r ->> 'cancellation_financial_outcome' <> 'NOT_APPLICABLE' then raise exception 'FAIL 11: %', r; end if;
  if (public.check_reservation_availability(d4, '13:00', 2) ->> 'remaining_capacity')::integer <> 50 then raise exception 'FAIL 15: seats not released at once'; end if;
  if (public.customer_cancel_reservation(ref_b, '91240002', 'guest.b@example.com') ->> 'cancelled')::boolean then raise exception 'FAIL 11: cancelled twice'; end if;

  -- ===== 12: cancel while awaiting deposit =====
  r := public.create_reservation(d4, '13:00', 12, 'Guest C', 'guest.c@example.com', '91240003');
  ref_c := r ->> 'reservation_reference';
  r := public.customer_cancel_reservation(ref_c, '91240003', 'guest.c@example.com');
  if (r ->> 'cancelled')::boolean is not true or r ->> 'status' <> 'CANCELLED' or r ->> 'hold_expires_at' is not null
     or r ->> 'cancellation_financial_outcome' <> 'NOT_APPLICABLE' then raise exception 'FAIL 12: %', r; end if;
  if (public.check_reservation_availability(d4, '13:00', 2) ->> 'remaining_capacity')::integer <> 50 then raise exception 'FAIL 15: hold not released'; end if;

  -- ===== 14: cancel a confirmed booking with no deposit =====
  r := public.create_reservation(d4, '13:00', 6, 'Guest D', 'guest.d@example.com', '91240004');
  ref_d := r ->> 'reservation_reference';
  r := public.customer_cancel_reservation(ref_d, '91240004', 'guest.d@example.com');
  if (r ->> 'cancelled')::boolean is not true or r ->> 'cancellation_financial_outcome' <> 'NOT_APPLICABLE' then raise exception 'FAIL 14: %', r; end if;
  if (public.check_reservation_availability(d4, '13:00', 2) ->> 'remaining_capacity')::integer <> 50 then raise exception 'FAIL 15: confirmed seats not released'; end if;

  -- ===== 13: cancel with a deposit submitted but not yet verified (signed-in owner) =====
  -- a customer's own booking cannot be cancelled with contact details alone, or by someone else
  if (public.customer_cancel_reservation(ref_t1, c1_phone, c1_email) ->> 'cancelled')::boolean then raise exception 'FAIL 13: account booking cancelled without signing in'; end if;
  reset role;
  perform set_config('request.jwt.claims', t2_claims, true);
  set local role authenticated;
  if (public.customer_cancel_reservation(ref_t1) ->> 'cancelled')::boolean then raise exception 'FAIL 13: cancelled another customer''s booking'; end if;
  reset role;
  perform set_config('request.jwt.claims', t1_claims, true);
  set local role authenticated;
  r := public.customer_cancel_reservation(ref_t1, null, null, 'Cannot make it');
  if (r ->> 'cancelled')::boolean is not true or r ->> 'cancellation_financial_outcome' <> 'STAFF_REVIEW_REQUIRED' then raise exception 'FAIL 13: %', r; end if;
  reset role;
  if not exists (select 1 from public.reservations where id = id_t1 and status = 'CANCELLED' and cancelled_by = t1
                 and cancelled_by_customer and cancelled_at = now() and cancellation_reason = 'Cannot make it'
                 and deposit_proof_path = p_t1 and deposit_status = 'SUBMITTED' and deposit_submitted_at is not null) then
    raise exception 'FAIL 13: proof or deposit history lost on cancellation'; end if;
  if (public.check_reservation_availability(d3, '12:00', 2) ->> 'remaining_capacity')::integer <> 50 then raise exception 'FAIL 15: submitted-deposit seats not released'; end if;

  -- ===== 16: verified deposit, cancelled 24 hours or more ahead =====
  perform set_config('request.jwt.claims', o_claims, true);
  set local role authenticated;
  r := public.staff_verify_reservation_deposit(id_a);
  if r ->> 'status' <> 'CONFIRMED' or r ->> 'deposit_status' <> 'VERIFIED' then raise exception 'FAIL 16 setup: %', r; end if;
  -- 17 setup: a paid booking starting in under 24 hours
  r := public.staff_create_reservation(soon_date, soon_time, 12, 'Guest Soon', '91240007', 'guest.soon@example.com', null, 'AWAITING_DEPOSIT');
  id_s := (r ->> 'id')::uuid; ref_s := r ->> 'reservation_reference';
  r := public.staff_verify_reservation_deposit(id_s);
  if r ->> 'deposit_status' <> 'VERIFIED' then raise exception 'FAIL 17 setup: %', r; end if;
  reset role;
  perform set_config('request.jwt.claims', anon_claims, true);
  set local role anon;
  r := public.customer_cancel_reservation(ref_a, '91240001', 'guest.a@example.com');
  if (r ->> 'cancelled')::boolean is not true or r ->> 'cancellation_financial_outcome' <> 'CREDIT_NOTE_ELIGIBLE' then raise exception 'FAIL 16: %', r; end if;
  if (public.check_reservation_availability(d1, '13:00', 2) ->> 'remaining_capacity')::integer <> 46 then raise exception 'FAIL 15: paid booking seats not released'; end if;

  -- ===== 17: verified deposit, cancelled under 24 hours ahead =====
  r := public.customer_cancel_reservation(ref_s, '91240007', 'guest.soon@example.com');
  if (r ->> 'cancelled')::boolean is not true or r ->> 'cancellation_financial_outcome' <> 'DEPOSIT_FORFEITED' then raise exception 'FAIL 17: %', r; end if;
  reset role;
  if not exists (select 1 from public.reservations where id = id_a and status = 'CANCELLED' and deposit_status = 'VERIFIED'
                 and deposit_verified_at is not null and deposit_proof_path = p_a and deposit_amount_cents = 5000) then
    raise exception 'FAIL 16: deposit information lost on cancellation'; end if;

  -- ===== 19: audit =====
  if not exists (select 1 from public.audit_log where action = 'reservations.deposit_proof_submitted' and entity_id = id_a::text
                 and after_data ->> 'deposit_proof_path' = p_a and after_data ->> 'status' = 'DEPOSIT_SUBMITTED') then raise exception 'FAIL 19: proof submission not audited'; end if;
  if not exists (select 1 from public.audit_log where action = 'reservations.customer_cancelled' and entity_id = id_s::text
                 and after_data ->> 'cancellation_financial_outcome' = 'DEPOSIT_FORFEITED' and actor_user_id is null) then raise exception 'FAIL 19: guest cancellation outcome not audited'; end if;
  if not exists (select 1 from public.audit_log where action = 'reservations.customer_cancelled' and entity_id = id_t1::text
                 and after_data ->> 'cancellation_financial_outcome' = 'STAFF_REVIEW_REQUIRED' and actor_user_id = t1) then raise exception 'FAIL 19: customer cancellation not audited with its actor'; end if;
  if not exists (select 1 from public.audit_log where action = 'reservations.review_approved' and entity_id = id_a::text and actor_user_id = o) then raise exception 'FAIL 19: late approval not audited'; end if;
  if not exists (select 1 from public.audit_log where action = 'reservations.deposit_verified' and entity_id = id_a::text and actor_user_id = o) then raise exception 'FAIL 19: verification not audited'; end if;

  -- ===== 21: Tingkat and Stage 1 untouched =====
  if (select count(*) from public.customers) <> n_customers or (select count(*) from public.customer_accounts) <> n_links
     or (select count(*) from public.tingkat_orders) <> n_orders then raise exception 'FAIL 21: customer, account or order rows changed'; end if;
  if exists (select 1 from pg_trigger g join pg_class c on c.oid = g.tgrelid join pg_namespace s on s.oid = c.relnamespace
             where s.nspname = 'public' and c.relname in ('tingkat_orders', 'payments', 'change_requests', 'customers') and not g.tgisinternal) then raise exception 'FAIL 21: trigger added to a Tingkat table'; end if;
  if exists (select 1 from public.tingkat_orders o_ where public.get_order_confirmation(o_.confirmation_token) is null) then raise exception 'FAIL 21: order confirmation lookup'; end if;
  if public.tingkat_price_cents(2) <> 67800 or public.tingkat_price_cents(6) <> 155800 then raise exception 'FAIL 21: Tingkat prices'; end if;
  perform set_config('request.jwt.claims', t1_claims, true);
  set local role authenticated;
  if (public.get_my_customer() ->> 'customer_id')::uuid <> c1 then raise exception 'FAIL 21: customer account lookup'; end if;
  select count(*) into n from public.customer_addresses where customer_id <> c1;
  if n <> 0 then raise exception 'FAIL 21: customer reads other customers'' addresses'; end if;
  reset role;

  raise exception 'REFINEMENT TESTS PASSED - all test rows rolled back';
end $$;

-- Real uploads (run by hand with the server keys, nothing is kept): a server-issued upload link
-- accepts a PNG and a PDF into the private bucket; a text file and a file over 5 MB are refused;
-- a signed-out visitor can neither read, list nor upload; there is no public address for a file.
