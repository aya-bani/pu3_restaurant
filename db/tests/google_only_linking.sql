-- Rule check: ensure_my_customer links or creates a customer only for a Google sign-in.
-- Run it as one statement with the data-change tool. It always ends with an exception so
-- every row it creates is rolled back:
--   "GOOGLE-ONLY LINKING TESTS PASSED - all test rows rolled back"  = success
--   "FAIL: ..."                                                     = a rule is broken
-- Needs only the owner's Google account. It never calls place_tingkat_order.
do $$
declare
  o uuid;
  o_email text := 'pu3restaurant@gmail.com';
  stranger uuid := gen_random_uuid();  -- an id with no Google identity behind it
  google jsonb := '[{"method":"oauth","timestamp":1}]';
  r jsonb;
  c_match uuid; c_email_only uuid; c_phone_only uuid; c_new uuid;
  n_customers integer; n_links integer; n integer;
  ok boolean;
  claims jsonb;
begin
  select id into o from auth.users where lower(email) = o_email;
  if o is null then raise exception 'SETUP: owner account not found'; end if;
  if exists (select 1 from public.customer_accounts where user_id = o) then raise exception 'SETUP: owner is already linked'; end if;

  insert into public.customers (full_name, email, phone) values ('Guest Match', o_email, '80000001') returning id into c_match;
  insert into public.customers (full_name, email, phone) values ('Guest Phone Only', 'someone.else@example.com', '80000002') returning id into c_phone_only;
  select count(*) into n_customers from public.customers;
  select count(*) into n_links from public.customer_accounts;

  -- ===== refused: signed in, but not through Google =====
  foreach claims in array array[
    jsonb_build_object('sub', o, 'role', 'authenticated', 'amr', '[{"method":"password","timestamp":1}]'::jsonb),
    jsonb_build_object('sub', o, 'role', 'authenticated', 'amr', '[{"method":"otp","timestamp":1}]'::jsonb),
    jsonb_build_object('sub', o, 'role', 'authenticated', 'amr', '[{"method":"magiclink","timestamp":1}]'::jsonb),
    jsonb_build_object('sub', o, 'role', 'authenticated'),                    -- no sign-in method recorded
    jsonb_build_object('sub', stranger, 'role', 'authenticated', 'amr', google) -- OAuth claimed, no Google identity
  ] loop
    perform set_config('request.jwt.claims', claims::text, true);
    set local role authenticated;
    ok := false;
    begin
      perform public.ensure_my_customer('80000001');
    exception when insufficient_privilege then
      ok := sqlerrm = 'Google sign-in is required';
    end;
    reset role;
    if not ok then raise exception 'FAIL: non-Google sign-in was not refused: %', claims; end if;
    select count(*) into n from public.customers;
    if n <> n_customers then raise exception 'FAIL: refused call created a customer: %', claims; end if;
    select count(*) into n from public.customer_accounts;
    if n <> n_links then raise exception 'FAIL: refused call created an account link: %', claims; end if;
  end loop;

  -- ===== anonymous visitors still cannot call it at all =====
  set local role anon;
  ok := false; begin perform public.ensure_my_customer('80000001'); exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'FAIL: anon could call ensure_my_customer'; end if;

  -- ===== Google + wrong mobile number: the old record is not claimed =====
  perform set_config('request.jwt.claims', jsonb_build_object('sub', o, 'role', 'authenticated', 'amr', google)::text, true);
  set local role authenticated;
  r := public.ensure_my_customer('80000009');
  reset role;
  c_new := (r ->> 'customer_id')::uuid;
  if r ->> 'result' <> 'created' or c_new in (c_match, c_phone_only) then raise exception 'FAIL: wrong mobile claimed an old customer: %', r; end if;
  if exists (select 1 from public.customer_accounts where customer_id = c_match) then raise exception 'FAIL: old customer claimed on email alone'; end if;
  delete from public.customer_accounts where user_id = o;

  -- ===== Google + phone matches someone else's record (phone alone): not claimed, new one made =====
  set local role authenticated;
  r := public.ensure_my_customer('8000 0002');
  reset role;
  c_new := (r ->> 'customer_id')::uuid;
  if r ->> 'result' <> 'created' or c_new in (c_match, c_phone_only) then raise exception 'FAIL: linked on phone alone: %', r; end if;
  if (select count(*) from public.customer_accounts where user_id = o and customer_id = c_new) <> 1 then raise exception 'FAIL: new customer not linked'; end if;
  if r ->> 'email' <> o_email or r ->> 'phone' <> '80000002' then raise exception 'FAIL: new customer details wrong: %', r; end if;
  delete from public.customer_accounts where user_id = o;

  -- ===== Google + matching email and phone: links the existing record =====
  select count(*) into n_customers from public.customers;
  set local role authenticated;
  r := public.ensure_my_customer('+65 8000 0001');
  if r ->> 'result' <> 'linked_existing' or (r ->> 'customer_id')::uuid <> c_match then raise exception 'FAIL: email+phone match not linked: %', r; end if;
  r := public.ensure_my_customer('80000009');
  if r ->> 'result' <> 'already_linked' or (r ->> 'customer_id')::uuid <> c_match then raise exception 'FAIL: second call changed the link: %', r; end if;
  reset role;
  select count(*) into n from public.customers;
  if n <> n_customers then raise exception 'FAIL: linking an existing record created a customer'; end if;
  if (select count(*) from public.customer_accounts where user_id = o) <> 1 then raise exception 'FAIL: owner has more than one link'; end if;

  -- ===== a linked account that is no longer a Google sign-in gets nothing back =====
  perform set_config('request.jwt.claims', jsonb_build_object('sub', o, 'role', 'authenticated', 'amr', '[{"method":"password","timestamp":1}]'::jsonb)::text, true);
  set local role authenticated;
  ok := false; begin perform public.ensure_my_customer('80000001'); exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'FAIL: linked non-Google sign-in was answered'; end if;

  -- ===== admin access untouched =====
  if not public.has_role(o, 'admin') then raise exception 'FAIL: owner lost admin'; end if;

  raise exception 'GOOGLE-ONLY LINKING TESTS PASSED - all test rows rolled back';
end $$;
