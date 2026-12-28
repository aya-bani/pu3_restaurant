-- Run with the data-change tool. The final exception rolls back every fixture,
-- permission and temporary role change. No Tingkat order is placed.
-- Non-admin sessions are simulated using the existing admin's profile inside
-- this transaction; the real admin role is restored by the final rollback.
do $$
declare
  u uuid;
  own_customer uuid;
  other_customer uuid;
  n integer;
begin
  select r.user_id into u from public.user_roles r
    join public.profiles p on p.id = r.user_id
    where r.role = 'admin' order by r.user_id limit 1;
  if u is null then raise exception 'SETUP: an admin with a profile is required'; end if;
  if exists (select 1 from public.customer_accounts where user_id = u) then
    raise exception 'SETUP: use an admin without a customer link';
  end if;

  insert into public.customers (full_name, email, phone)
    values ('Read Policy Own Fixture', 'read-policy-own@example.com', '91234567')
    returning id into own_customer;
  insert into public.customers (full_name, email, phone)
    values ('Read Policy Other Fixture', 'read-policy-other@example.com', '98765432')
    returning id into other_customer;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', u, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.customers where id in (own_customer, other_customer);
  if n <> 2 then raise exception 'FAIL: admin cannot read both customer records'; end if;
  -- Grant only through the existing authorised grant function.
  perform public.grant_staff_permission(u, 'customers.read');
  reset role;

  -- Temporary removal is confined to this rollback-only test, not a migration.
  delete from public.user_roles where user_id = u and role = 'admin';
  set local role authenticated;
  if public.has_role(u, 'admin') then raise exception 'FAIL: staff test still has admin access'; end if;
  if not public.has_permission(u, 'customers.read') then raise exception 'FAIL: missing staff permission'; end if;
  select count(*) into n from public.customers
    where (id = own_customer and full_name = 'Read Policy Own Fixture'
      and email = 'read-policy-own@example.com' and phone = '91234567')
    or (id = other_customer and full_name = 'Read Policy Other Fixture'
      and email = 'read-policy-other@example.com' and phone = '98765432');
  if n <> 2 then raise exception 'FAIL: authorised non-admin cannot read name/email/mobile'; end if;
  reset role;

  -- Restore admin briefly to revoke through the existing authorised function.
  insert into public.user_roles (user_id, role) values (u, 'admin');
  set local role authenticated;
  perform public.revoke_staff_permission(u, 'customers.read');
  reset role;
  delete from public.user_roles where user_id = u and role = 'admin';
  set local role authenticated;
  if public.has_permission(u, 'customers.read') then raise exception 'FAIL: unprivileged test has permission'; end if;
  select count(*) into n from public.customers;
  if n <> 0 then raise exception 'FAIL: signed-in user can browse customers'; end if;
  reset role;

  insert into public.customer_accounts (user_id, customer_id) values (u, own_customer);
  set local role authenticated;
  select count(*) into n from public.customer_accounts where customer_id = own_customer;
  if n <> 1 then raise exception 'FAIL: normal customer fixture has no own link'; end if;
  select count(*) into n from public.customers where id = other_customer;
  if n <> 0 then raise exception 'FAIL: normal customer can browse another customer'; end if;
  select count(*) into n from public.customers;
  if n <> 0 then raise exception 'FAIL: account link grants customer browse access'; end if;
  reset role;

  if exists (select 1 from pg_policies where schemaname = 'public'
    and tablename = 'customers' and cmd <> 'SELECT') then
    raise exception 'FAIL: customer write policy added';
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public'
    and tablename = 'customers' and policyname = 'Admins can view customers'
    and cmd = 'SELECT' and roles = array['authenticated']::name[]) then
    raise exception 'FAIL: original admin policy missing';
  end if;

  raise exception 'CUSTOMERS STAFF READ TESTS PASSED - all fixtures and role changes rolled back';
end $$;