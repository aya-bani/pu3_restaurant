-- Rule check for the Stage 1 foundation (customer accounts, addresses, preferences,
-- staff permissions, audit log). Run it as one statement with the data-change tool.
-- It always ends with an exception so every row it creates is rolled back:
--   "STAGE 1 TESTS PASSED - all test rows rolled back"  = success
--   "FAIL: ..."                                         = a rule is broken
-- Needs the owner account and one other verified, non-admin Google account to exist
-- (ensure_my_customer refuses anything that is not a Google sign-in; see google_only_linking.sql).
-- It never calls place_tingkat_order, so no order number is used up.
do $$
declare
  t uuid;            -- a signed-in, verified, non-admin account
  t_email text;
  o uuid;            -- the owner account
  o_email text := 'pu3restaurant@gmail.com';
  r jsonb;
  c1 uuid; c2 uuid; c3 uuid; c_new uuid;
  a1 uuid; a2 uuid; a_other uuid;
  n integer;
  ok boolean;
  ts timestamptz;
begin
  select u.id, lower(u.email) into t, t_email from auth.users u
    where u.email_confirmed_at is not null and lower(u.email) <> o_email
      and not exists (select 1 from public.user_roles x where x.user_id = u.id)
      and exists (select 1 from auth.identities i where i.user_id = u.id and i.provider = 'google')
    order by u.created_at desc limit 1;
  select id into o from auth.users where lower(email) = o_email;
  if t is null or o is null then raise exception 'SETUP: need the owner and one other verified account'; end if;

  -- Guest records: c1 matches t on email+phone; c2 matches the owner on email only; c3 on phone only.
  insert into public.customers (full_name, email, phone) values ('Guest One', t_email, '91234567') returning id into c1;
  insert into public.customers (full_name, email, phone) values ('Guest Two', o_email, '98765432') returning id into c2;
  insert into public.customers (full_name, email, phone) values ('Guest Three', 'someone.else@example.com', '81234599') returning id into c3;

  -- ===== anonymous visitors get nothing =====
  set local role anon;
  ok := false; begin perform public.ensure_my_customer('91234567'); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL: anon could call ensure_my_customer'; end if;
  ok := false; begin perform 1 from public.customer_addresses; exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL: anon could read customer_addresses'; end if;
  ok := false; begin perform 1 from public.audit_log; exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL: anon could read audit_log'; end if;
  ok := false; begin perform public.has_permission(o, 'audit.read'); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL: anon could call has_permission'; end if;
  reset role;

  -- ===== account linking as t =====
  perform set_config('request.jwt.claims', json_build_object('sub', t, 'role', 'authenticated', 'amr', json_build_array(json_build_object('method', 'oauth', 'timestamp', 1)))::text, true);
  set local role authenticated;
  if public.get_my_customer() is not null then raise exception 'FAIL: unlinked user has a customer'; end if;
  ok := false; begin perform public.ensure_my_customer('12345'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL: bad phone accepted'; end if;
  r := public.ensure_my_customer('+65 9123 4567');
  if r ->> 'result' <> 'linked_existing' or (r ->> 'customer_id')::uuid <> c1 then raise exception 'FAIL: email+phone match not linked: %', r; end if;
  r := public.ensure_my_customer('81112222');
  if r ->> 'result' <> 'already_linked' or (r ->> 'customer_id')::uuid <> c1 then raise exception 'FAIL: second call made another customer: %', r; end if;
  if (public.get_my_customer() ->> 'customer_id')::uuid <> c1 then raise exception 'FAIL: get_my_customer'; end if;
  select count(*) into n from public.customer_accounts;
  if n <> 1 then raise exception 'FAIL: t sees % account links', n; end if;
  select count(*) into n from public.customers;
  if n <> 0 then raise exception 'FAIL: customer can read the customers table (% rows)', n; end if;
  ok := false; begin insert into public.customer_accounts (user_id, customer_id) values (t, c3); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL: customer wrote an account link directly'; end if;

  -- ===== addresses as t =====
  insert into public.customer_addresses (customer_id, label, address, postal_code, recipient_phone)
    values (c1, 'Home', 'Blk 1 Test Road', '521123', '+65 8123 4567') returning id into a1;
  if not (select is_default from public.customer_addresses where id = a1) then raise exception 'FAIL: first address not default'; end if;
  if (select recipient_phone from public.customer_addresses where id = a1) <> '81234567' then raise exception 'FAIL: recipient phone not normalised'; end if;
  insert into public.customer_addresses (customer_id, label, address, postal_code, is_default)
    values (c1, 'Office', '2 Test Avenue', '049999', true) returning id into a2;
  select count(*) into n from public.customer_addresses where customer_id = c1 and is_default;
  if n <> 1 or not (select is_default from public.customer_addresses where id = a2) then raise exception 'FAIL: default did not move to the new address'; end if;
  update public.customer_addresses set is_default = false where id = a2;
  if not (select is_default from public.customer_addresses where id = a2) then raise exception 'FAIL: customer left with no default'; end if;
  update public.customer_addresses set label = 'Work' where id = a2;
  if (select updated_at >= created_at from public.customer_addresses where id = a2) is not true then raise exception 'FAIL: updated_at'; end if;
  delete from public.customer_addresses where id = a2;
  if not (select is_default from public.customer_addresses where id = a1) then raise exception 'FAIL: deleting the default did not promote another'; end if;
  ok := false; begin insert into public.customer_addresses (customer_id, address, postal_code) values (c2, 'X', '111111'); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL: customer added an address to another customer'; end if;
  ok := false; begin insert into public.customer_addresses (customer_id, address, postal_code) values (c1, 'X', '12'); exception when check_violation then ok := true; end;
  if not ok then raise exception 'FAIL: bad postal code accepted'; end if;

  -- ===== preferences as t =====
  insert into public.customer_preferences (customer_id) values (c1);
  select marketing_consent_updated_at into ts from public.customer_preferences where customer_id = c1;
  if ts is not null or (select email_marketing_opt_in or whatsapp_marketing_opt_in from public.customer_preferences where customer_id = c1) then raise exception 'FAIL: opt-ins not off by default'; end if;
  update public.customer_preferences set whatsapp_marketing_opt_in = true where customer_id = c1;
  if (select marketing_consent_updated_at from public.customer_preferences where customer_id = c1) is null then raise exception 'FAIL: consent time not stamped'; end if;
  ok := false; begin insert into public.customer_preferences (customer_id) values (c2); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL: customer set preferences for another customer'; end if;

  -- ===== non-admin cannot grant, read audit or see others' permissions =====
  ok := false; begin perform public.grant_staff_permission(t, 'audit.read'); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL: non-admin granted a permission'; end if;
  if public.has_permission(t, 'audit.read') then raise exception 'FAIL: has_permission true without a grant'; end if;
  select count(*) into n from public.audit_log;
  if n <> 0 then raise exception 'FAIL: non-staff can read the audit log'; end if;
  reset role;

  -- ===== owner: email alone and phone alone must not link =====
  perform set_config('request.jwt.claims', json_build_object('sub', o, 'role', 'authenticated', 'amr', json_build_array(json_build_object('method', 'oauth', 'timestamp', 1)))::text, true);
  set local role authenticated;
  r := public.ensure_my_customer('81234599');
  c_new := (r ->> 'customer_id')::uuid;
  if r ->> 'result' <> 'created' or c_new in (c1, c2, c3) then raise exception 'FAIL: linked on email alone or phone alone: %', r; end if;
  insert into public.customer_addresses (customer_id, address, postal_code) values (c_new, 'Owner Road', '238888') returning id into a_other;
  reset role;
  if exists (select 1 from public.customer_accounts where customer_id in (c2, c3)) then raise exception 'FAIL: guest record claimed'; end if;

  -- t cannot see or touch the owner's address
  perform set_config('request.jwt.claims', json_build_object('sub', t, 'role', 'authenticated', 'amr', json_build_array(json_build_object('method', 'oauth', 'timestamp', 1)))::text, true);
  set local role authenticated;
  select count(*) into n from public.customer_addresses;
  if n <> 1 then raise exception 'FAIL: customer sees % addresses, expected only their own', n; end if;
  update public.customer_addresses set label = 'Hacked' where id = a_other;
  delete from public.customer_addresses where id = a_other;
  reset role;
  if (select label from public.customer_addresses where id = a_other) is distinct from 'Home' then raise exception 'FAIL: customer changed or deleted another customer''s address'; end if;

  -- ===== admin: permissions and audit =====
  insert into public.user_roles (user_id, role) values (o, 'admin') on conflict (user_id, role) do nothing;
  perform set_config('request.jwt.claims', json_build_object('sub', o, 'role', 'authenticated', 'amr', json_build_array(json_build_object('method', 'oauth', 'timestamp', 1)))::text, true);
  set local role authenticated;
  if not public.has_permission(o, 'settings.manage') then raise exception 'FAIL: admin lacks a permission'; end if;
  if not public.grant_staff_permission(t, 'audit.read') then raise exception 'FAIL: grant returned false'; end if;
  if public.grant_staff_permission(t, 'audit.read') then raise exception 'FAIL: duplicate grant'; end if;
  ok := false; begin perform public.grant_staff_permission(t, 'Not A Permission'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL: bad permission name accepted'; end if;
  select count(*) into n from public.customer_addresses;
  if n <> 2 then raise exception 'FAIL: admin sees % addresses, expected 2', n; end if;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', t, 'role', 'authenticated', 'amr', json_build_array(json_build_object('method', 'oauth', 'timestamp', 1)))::text, true);
  set local role authenticated;
  if not public.has_permission(t, 'audit.read') or public.has_permission(t, 'customers.read') then raise exception 'FAIL: has_permission after grant'; end if;
  select count(*) into n from public.audit_log where action = 'staff_permissions.created' and actor_user_id = o;
  if n <> 1 then raise exception 'FAIL: grant not in audit log for audit.read staff (%)', n; end if;
  select count(*) into n from public.audit_log where action = 'customer_accounts.created';
  if n <> 2 then raise exception 'FAIL: account links not audited (%)', n; end if;
  if not exists (select 1 from public.audit_log where action = 'customer_addresses.deleted')
     or not exists (select 1 from public.audit_log where action = 'customer_preferences.updated') then raise exception 'FAIL: address/preference changes not audited'; end if;
  ok := false; begin insert into public.audit_log (action, entity_type) values ('fake', 'fake'); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL: staff wrote to the audit log directly'; end if;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', o, 'role', 'authenticated', 'amr', json_build_array(json_build_object('method', 'oauth', 'timestamp', 1)))::text, true);
  set local role authenticated;
  if not public.revoke_staff_permission(t, 'audit.read') then raise exception 'FAIL: revoke returned false'; end if;
  reset role;
  if public.has_permission(t, 'audit.read') then raise exception 'FAIL: permission survived revoke'; end if;
  if not exists (select 1 from public.audit_log where action = 'staff_permissions.deleted' and actor_user_id = o) then raise exception 'FAIL: revoke not audited'; end if;

  -- ===== audit log cannot be edited, even by the database owner =====
  ok := false; begin update public.audit_log set action = 'x'; exception when others then ok := true; end;
  if not ok then raise exception 'FAIL: audit log updated'; end if;
  ok := false; begin delete from public.audit_log; exception when others then ok := true; end;
  if not ok then raise exception 'FAIL: audit log deleted'; end if;

  raise exception 'STAGE 1 TESTS PASSED - all test rows rolled back';
end $$;
