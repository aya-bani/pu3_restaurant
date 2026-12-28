-- ===== Shared helpers =====
create or replace function public.set_updated_at()
returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- Same Singapore rule as the Tingkat order form: strip spaces, dashes, brackets and "+",
-- then drop a leading 65 from a 10-digit number.
create or replace function public.normalise_sg_phone(_input text)
returns text language sql immutable set search_path = public as $$
  select case when d ~ '^65[0-9]{8}$' then substr(d, 3) else d end
  from (select regexp_replace(coalesce(_input, ''), '[\s\-()+]', '', 'g') as d) s
$$;

-- ===== Staff permissions =====
create table public.staff_permissions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  permission text not null
    check (length(permission) <= 64 and permission ~ '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$'),
  created_at timestamptz not null default now(),
  granted_by uuid,
  unique (user_id, permission)
);
grant select on public.staff_permissions to authenticated;
grant all on public.staff_permissions to service_role;
alter table public.staff_permissions enable row level security;

create or replace function public.has_permission(_user_id uuid, _permission text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_role(_user_id, 'admin')
      or exists (select 1 from public.staff_permissions
                 where user_id = _user_id and permission = _permission)
$$;
revoke execute on function public.has_permission(uuid, text) from public, anon;
grant execute on function public.has_permission(uuid, text) to authenticated, service_role;

create policy "Staff read own permissions, user managers read all" on public.staff_permissions
  for select to authenticated
  using (user_id = (select auth.uid())
         or (select public.has_permission((select auth.uid()), 'users.manage')));

-- ===== Audit log (append-only) =====
create table public.audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid,
  action text not null,
  entity_type text not null,
  entity_id text,
  before_data jsonb,
  after_data jsonb,
  created_at timestamptz not null default now()
);
create index audit_log_created_at_idx on public.audit_log (created_at desc);
create index audit_log_entity_idx on public.audit_log (entity_type, entity_id);
create index audit_log_actor_idx on public.audit_log (actor_user_id);
grant select on public.audit_log to authenticated;
grant select, insert on public.audit_log to service_role;
alter table public.audit_log enable row level security;
create policy "Staff with audit.read can view the audit log" on public.audit_log
  for select to authenticated
  using ((select public.has_permission((select auth.uid()), 'audit.read')));

create or replace function public.audit_log_block_changes()
returns trigger language plpgsql set search_path = public as $$
begin
  raise exception 'audit_log is append-only';
end $$;
create trigger audit_log_no_update_delete
  before update or delete on public.audit_log
  for each row execute function public.audit_log_block_changes();
create trigger audit_log_no_truncate
  before truncate on public.audit_log
  for each statement execute function public.audit_log_block_changes();

-- Generic row-change recorder for the Stage 1 tables only.
create or replace function public.audit_row_change()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_before jsonb;
  v_after jsonb;
  v_row jsonb;
begin
  if tg_op <> 'INSERT' then v_before := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then v_after := to_jsonb(new); end if;
  if tg_op = 'UPDATE' and (v_before - 'updated_at') = (v_after - 'updated_at') then
    return null;
  end if;
  v_row := coalesce(v_after, v_before);
  insert into public.audit_log (actor_user_id, action, entity_type, entity_id, before_data, after_data)
  values (
    auth.uid(),
    tg_table_name || '.' || case tg_op when 'INSERT' then 'created' when 'UPDATE' then 'updated' else 'deleted' end,
    tg_table_name,
    coalesce(v_row ->> 'id', v_row ->> 'customer_id'),
    v_before,
    v_after
  );
  return null;
end $$;

create trigger staff_permissions_audit
  after insert or update or delete on public.staff_permissions
  for each row execute function public.audit_row_change();

-- Admin-only actions for granting and revoking permissions.
create or replace function public.grant_staff_permission(_user_id uuid, _permission text)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := auth.uid();
  v_rows integer;
begin
  if v_actor is null or not public.has_role(v_actor, 'admin') then
    raise exception 'Only admins can change staff permissions' using errcode = '42501';
  end if;
  if _permission is null or length(_permission) > 64
     or _permission !~ '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$' then
    raise exception 'Invalid permission name';
  end if;
  if _user_id is null or not exists (select 1 from public.profiles where id = _user_id) then
    raise exception 'Unknown staff account';
  end if;
  insert into public.staff_permissions (user_id, permission, granted_by)
    values (_user_id, _permission, v_actor)
    on conflict (user_id, permission) do nothing;
  get diagnostics v_rows = row_count;
  return v_rows > 0;
end $$;

create or replace function public.revoke_staff_permission(_user_id uuid, _permission text)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := auth.uid();
  v_rows integer;
begin
  if v_actor is null or not public.has_role(v_actor, 'admin') then
    raise exception 'Only admins can change staff permissions' using errcode = '42501';
  end if;
  delete from public.staff_permissions where user_id = _user_id and permission = _permission;
  get diagnostics v_rows = row_count;
  return v_rows > 0;
end $$;

-- ===== Customer accounts =====
create table public.customer_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles(id) on delete cascade,
  customer_id uuid not null unique references public.customers(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
grant select on public.customer_accounts to authenticated;
grant all on public.customer_accounts to service_role;
alter table public.customer_accounts enable row level security;
create policy "Customers read own link, staff with customers.read read all" on public.customer_accounts
  for select to authenticated
  using (user_id = (select auth.uid())
         or (select public.has_permission((select auth.uid()), 'customers.read')));
create trigger customer_accounts_set_updated_at
  before update on public.customer_accounts
  for each row execute function public.set_updated_at();
create trigger customer_accounts_audit
  after insert or update or delete on public.customer_accounts
  for each row execute function public.audit_row_change();

create or replace function public.ensure_my_customer(_mobile_number text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_confirmed timestamptz;
  v_meta jsonb;
  v_name text;
  v_phone text;
  v_customer_id uuid;
  v_matches uuid[];
  v_result text;
begin
  if v_uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('customer_account:' || v_uid::text, 0));

  select customer_id into v_customer_id from public.customer_accounts where user_id = v_uid;
  if v_customer_id is not null then
    v_result := 'already_linked';
  else
    select u.email, u.email_confirmed_at, u.raw_user_meta_data
      into v_email, v_confirmed, v_meta
      from auth.users u where u.id = v_uid;
    if v_email is null or v_confirmed is null then
      raise exception 'Email address is not verified' using errcode = '42501';
    end if;
    v_email := lower(btrim(v_email));

    v_phone := public.normalise_sg_phone(_mobile_number);
    if v_phone !~ '^[3689][0-9]{7}$' then
      raise exception 'Invalid phone';
    end if;

    -- Both the verified email and the phone must match, and the record must be unclaimed.
    select array_agg(c.id) into v_matches
      from public.customers c
      where lower(c.email) = v_email and c.phone = v_phone
        and not exists (select 1 from public.customer_accounts a where a.customer_id = c.id);

    if coalesce(array_length(v_matches, 1), 0) = 1 then
      v_customer_id := v_matches[1];
      v_result := 'linked_existing';
    else
      v_name := left(coalesce(
        nullif(btrim(v_meta ->> 'full_name'), ''),
        nullif(btrim(v_meta ->> 'name'), ''),
        split_part(v_email, '@', 1)), 100);
      insert into public.customers (full_name, email, phone)
        values (v_name, v_email, v_phone)
        returning id into v_customer_id;
      v_result := 'created';
    end if;

    insert into public.customer_accounts (user_id, customer_id) values (v_uid, v_customer_id);
  end if;

  return (select jsonb_build_object(
      'customer_id', c.id, 'full_name', c.full_name, 'email', c.email, 'phone', c.phone,
      'result', v_result)
    from public.customers c where c.id = v_customer_id);
end $$;

create or replace function public.get_my_customer()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'customer_id', c.id, 'full_name', c.full_name, 'email', c.email, 'phone', c.phone)
  from public.customer_accounts a join public.customers c on c.id = a.customer_id
  where a.user_id = auth.uid()
$$;

-- ===== Saved addresses =====
create table public.customer_addresses (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete cascade,
  label text not null default 'Home' check (length(btrim(label)) between 1 and 40),
  recipient_name text check (recipient_name is null or length(recipient_name) <= 100),
  recipient_phone text check (recipient_phone is null or recipient_phone ~ '^[3689][0-9]{7}$'),
  address text not null check (length(btrim(address)) between 1 and 300),
  postal_code text not null check (postal_code ~ '^[0-9]{6}$'),
  unit_number text check (unit_number is null or length(unit_number) <= 20),
  delivery_instructions text check (delivery_instructions is null or length(delivery_instructions) <= 500),
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index customer_addresses_customer_id_idx on public.customer_addresses (customer_id);
create unique index customer_addresses_one_default_idx
  on public.customer_addresses (customer_id) where is_default;
grant select, insert, update, delete on public.customer_addresses to authenticated;
grant all on public.customer_addresses to service_role;
alter table public.customer_addresses enable row level security;

create policy "Customers read own addresses, staff with customers.read read all" on public.customer_addresses
  for select to authenticated
  using (customer_id in (select a.customer_id from public.customer_accounts a where a.user_id = (select auth.uid()))
         or (select public.has_permission((select auth.uid()), 'customers.read')));
create policy "Customers add own addresses" on public.customer_addresses
  for insert to authenticated
  with check (customer_id in (select a.customer_id from public.customer_accounts a where a.user_id = (select auth.uid())));
create policy "Customers update own addresses" on public.customer_addresses
  for update to authenticated
  using (customer_id in (select a.customer_id from public.customer_accounts a where a.user_id = (select auth.uid())))
  with check (customer_id in (select a.customer_id from public.customer_accounts a where a.user_id = (select auth.uid())));
create policy "Customers delete own addresses" on public.customer_addresses
  for delete to authenticated
  using (customer_id in (select a.customer_id from public.customer_accounts a where a.user_id = (select auth.uid())));

-- Keeps exactly one default per customer while they have any saved address.
create or replace function public.customer_addresses_keep_default()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if current_setting('pu3.address_default_sync', true) = '1' then
    return new;
  end if;
  new.recipient_phone := nullif(public.normalise_sg_phone(new.recipient_phone), '');
  if tg_op = 'UPDATE' then
    if new.customer_id <> old.customer_id then
      raise exception 'An address cannot be moved to another customer';
    end if;
    -- The default changes only by marking another address as default.
    if old.is_default and not new.is_default then
      new.is_default := true;
    end if;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('customer_addresses:' || new.customer_id::text, 0));
  if tg_op = 'INSERT' and not exists (
       select 1 from public.customer_addresses where customer_id = new.customer_id) then
    new.is_default := true;
  end if;
  if new.is_default then
    perform set_config('pu3.address_default_sync', '1', true);
    update public.customer_addresses set is_default = false
      where customer_id = new.customer_id and is_default and id <> new.id;
    perform set_config('pu3.address_default_sync', '0', true);
  end if;
  return new;
end $$;

create or replace function public.customer_addresses_promote_default()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.is_default then
    perform set_config('pu3.address_default_sync', '1', true);
    update public.customer_addresses set is_default = true
      where id = (select id from public.customer_addresses
                  where customer_id = old.customer_id
                  order by updated_at desc, created_at desc limit 1);
    perform set_config('pu3.address_default_sync', '0', true);
  end if;
  return null;
end $$;

create trigger customer_addresses_keep_default
  before insert or update on public.customer_addresses
  for each row execute function public.customer_addresses_keep_default();
create trigger customer_addresses_promote_default
  after delete on public.customer_addresses
  for each row execute function public.customer_addresses_promote_default();
create trigger customer_addresses_set_updated_at
  before update on public.customer_addresses
  for each row execute function public.set_updated_at();
create trigger customer_addresses_audit
  after insert or update or delete on public.customer_addresses
  for each row execute function public.audit_row_change();

-- ===== Marketing preferences (guests and account holders) =====
create table public.customer_preferences (
  customer_id uuid primary key references public.customers(id) on delete cascade,
  email_marketing_opt_in boolean not null default false,
  whatsapp_marketing_opt_in boolean not null default false,
  marketing_consent_updated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
grant select, insert, update on public.customer_preferences to authenticated;
grant all on public.customer_preferences to service_role;
alter table public.customer_preferences enable row level security;

create policy "Customers read own preferences, staff with customers.read read all" on public.customer_preferences
  for select to authenticated
  using (customer_id in (select a.customer_id from public.customer_accounts a where a.user_id = (select auth.uid()))
         or (select public.has_permission((select auth.uid()), 'customers.read')));
create policy "Customers create own preferences" on public.customer_preferences
  for insert to authenticated
  with check (customer_id in (select a.customer_id from public.customer_accounts a where a.user_id = (select auth.uid())));
create policy "Customers update own preferences" on public.customer_preferences
  for update to authenticated
  using (customer_id in (select a.customer_id from public.customer_accounts a where a.user_id = (select auth.uid())))
  with check (customer_id in (select a.customer_id from public.customer_accounts a where a.user_id = (select auth.uid())));

-- The consent timestamp is set by the database, never by the caller.
create or replace function public.customer_preferences_stamp_consent()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.marketing_consent_updated_at :=
      case when new.email_marketing_opt_in or new.whatsapp_marketing_opt_in then now() end;
  elsif new.email_marketing_opt_in is distinct from old.email_marketing_opt_in
     or new.whatsapp_marketing_opt_in is distinct from old.whatsapp_marketing_opt_in then
    new.marketing_consent_updated_at := now();
  else
    new.marketing_consent_updated_at := old.marketing_consent_updated_at;
  end if;
  return new;
end $$;

create trigger customer_preferences_stamp_consent
  before insert or update on public.customer_preferences
  for each row execute function public.customer_preferences_stamp_consent();
create trigger customer_preferences_set_updated_at
  before update on public.customer_preferences
  for each row execute function public.set_updated_at();
create trigger customer_preferences_audit
  after insert or update or delete on public.customer_preferences
  for each row execute function public.audit_row_change();

-- ===== Who may call what =====
revoke execute on function public.set_updated_at() from public, anon, authenticated;
revoke execute on function public.audit_log_block_changes() from public, anon, authenticated;
revoke execute on function public.audit_row_change() from public, anon, authenticated;
revoke execute on function public.customer_addresses_keep_default() from public, anon, authenticated;
revoke execute on function public.customer_addresses_promote_default() from public, anon, authenticated;
revoke execute on function public.customer_preferences_stamp_consent() from public, anon, authenticated;
revoke execute on function public.normalise_sg_phone(text) from public, anon;
grant execute on function public.normalise_sg_phone(text) to authenticated, service_role;
revoke execute on function public.grant_staff_permission(uuid, text) from public, anon;
revoke execute on function public.revoke_staff_permission(uuid, text) from public, anon;
revoke execute on function public.ensure_my_customer(text) from public, anon;
revoke execute on function public.get_my_customer() from public, anon;
grant execute on function public.grant_staff_permission(uuid, text) to authenticated;
grant execute on function public.revoke_staff_permission(uuid, text) to authenticated;
grant execute on function public.ensure_my_customer(text) to authenticated;
grant execute on function public.get_my_customer() to authenticated;