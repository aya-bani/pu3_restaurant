create type public.app_role as enum ('admin');
create type public.order_status as enum ('ORDER SUBMITTED','AWAITING PAYMENT','PAYMENT CHECK','CONFIRMED','ACTIVE','COMPLETED','CANCELLED');
create type public.payment_status as enum ('UNPAID','PAID','REFUNDED');
create type public.change_request_status as enum ('OPEN','RESOLVED');

-- Roles
create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade not null,
  role public.app_role not null,
  unique (user_id, role)
);
grant select on public.user_roles to authenticated;
grant all on public.user_roles to service_role;
alter table public.user_roles enable row level security;
create policy "Users can read their own roles" on public.user_roles
  for select to authenticated using (user_id = (select auth.uid()));

create or replace function public.has_role(_user_id uuid, _role public.app_role)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = _user_id and role = _role)
$$;
revoke execute on function public.has_role(uuid, public.app_role) from public, anon;
grant execute on function public.has_role(uuid, public.app_role) to authenticated, service_role;

-- Pricing rule (cents, nett)
create or replace function public.tingkat_price_cents(_pax integer)
returns integer language sql immutable set search_path = public as $$
  select case _pax
    when 2 then 67800
    when 3 then 89800
    when 4 then 111800
    when 5 then 133800
    when 6 then 155800
  end
$$;

create sequence public.tingkat_order_number_seq;

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  email text not null,
  phone text not null,
  created_at timestamptz not null default now()
);
create index customers_email_idx on public.customers (lower(email));
grant select on public.customers to authenticated;
grant all on public.customers to service_role;
alter table public.customers enable row level security;
create policy "Admins can view customers" on public.customers
  for select to authenticated using ((select public.has_role((select auth.uid()), 'admin')));

create table public.tingkat_orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique
    default ('RT27-' || lpad(nextval('public.tingkat_order_number_seq')::text, 4, '0')),
  customer_id uuid not null references public.customers(id) on delete restrict,
  pax integer not null check (pax between 2 and 6),
  price_cents integer not null check (price_cents > 0),
  delivery_address text not null,
  postal_code text not null,
  unit_number text,
  delivery_instructions text,
  status public.order_status not null default 'ORDER SUBMITTED',
  confirmation_token uuid not null unique default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index tingkat_orders_customer_id_idx on public.tingkat_orders (customer_id);
create index tingkat_orders_created_at_idx on public.tingkat_orders (created_at desc);
grant select, update on public.tingkat_orders to authenticated;
grant all on public.tingkat_orders to service_role;
alter table public.tingkat_orders enable row level security;
create policy "Admins can view orders" on public.tingkat_orders
  for select to authenticated using ((select public.has_role((select auth.uid()), 'admin')));
create policy "Admins can update orders" on public.tingkat_orders
  for update to authenticated
  using ((select public.has_role((select auth.uid()), 'admin')))
  with check ((select public.has_role((select auth.uid()), 'admin')));

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.tingkat_orders(id) on delete cascade,
  amount_cents integer not null check (amount_cents > 0),
  status public.payment_status not null default 'UNPAID',
  method text,
  reference text,
  paid_at timestamptz,
  created_at timestamptz not null default now()
);
grant select, update on public.payments to authenticated;
grant all on public.payments to service_role;
alter table public.payments enable row level security;
create policy "Admins can view payments" on public.payments
  for select to authenticated using ((select public.has_role((select auth.uid()), 'admin')));
create policy "Admins can update payments" on public.payments
  for update to authenticated
  using ((select public.has_role((select auth.uid()), 'admin')))
  with check ((select public.has_role((select auth.uid()), 'admin')));

create table public.change_requests (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.tingkat_orders(id) on delete cascade,
  message text not null,
  status public.change_request_status not null default 'OPEN',
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index change_requests_order_id_idx on public.change_requests (order_id);
create index change_requests_created_at_idx on public.change_requests (created_at desc);
grant select, update on public.change_requests to authenticated;
grant all on public.change_requests to service_role;
alter table public.change_requests enable row level security;
create policy "Admins can view change requests" on public.change_requests
  for select to authenticated using ((select public.has_role((select auth.uid()), 'admin')));
create policy "Admins can update change requests" on public.change_requests
  for update to authenticated
  using ((select public.has_role((select auth.uid()), 'admin')))
  with check ((select public.has_role((select auth.uid()), 'admin')));

-- Public ordering: customers never touch the tables directly.
create or replace function public.place_tingkat_order(
  _full_name text, _email text, _phone text, _pax integer,
  _delivery_address text, _postal_code text, _unit_number text, _delivery_instructions text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_customer_id uuid;
  v_price integer;
  v_order public.tingkat_orders;
begin
  v_price := public.tingkat_price_cents(_pax);
  if v_price is null then raise exception 'Invalid package'; end if;
  if _full_name is null or length(btrim(_full_name)) not between 1 and 100 then raise exception 'Invalid name'; end if;
  if _email is null or length(_email) > 255 or _email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Invalid email'; end if;
  if _phone is null or _phone !~ '^[3689][0-9]{7}$' then raise exception 'Invalid phone'; end if;
  if _delivery_address is null or length(btrim(_delivery_address)) not between 1 and 300 then raise exception 'Invalid address'; end if;
  if _postal_code is null or _postal_code !~ '^[0-9]{6}$' then raise exception 'Invalid postal code'; end if;
  if length(coalesce(_unit_number, '')) > 20 then raise exception 'Invalid unit number'; end if;
  if length(coalesce(_delivery_instructions, '')) > 500 then raise exception 'Invalid instructions'; end if;

  select id into v_customer_id from public.customers
    where lower(email) = lower(btrim(_email)) and phone = _phone
    order by created_at limit 1;
  if v_customer_id is null then
    insert into public.customers (full_name, email, phone)
      values (btrim(_full_name), lower(btrim(_email)), _phone)
      returning id into v_customer_id;
  end if;

  insert into public.tingkat_orders (customer_id, pax, price_cents, delivery_address, postal_code, unit_number, delivery_instructions)
    values (v_customer_id, _pax, v_price, btrim(_delivery_address), _postal_code,
            nullif(btrim(coalesce(_unit_number, '')), ''), nullif(btrim(coalesce(_delivery_instructions, '')), ''))
    returning * into v_order;

  insert into public.payments (order_id, amount_cents) values (v_order.id, v_price);

  return jsonb_build_object('order_number', v_order.order_number, 'confirmation_token', v_order.confirmation_token);
end $$;

create or replace function public.get_order_confirmation(_token uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'order_number', o.order_number,
    'pax', o.pax,
    'price_cents', o.price_cents,
    'status', o.status,
    'full_name', c.full_name,
    'email', c.email,
    'phone', c.phone,
    'delivery_address', o.delivery_address,
    'postal_code', o.postal_code,
    'unit_number', o.unit_number,
    'delivery_instructions', o.delivery_instructions,
    'created_at', o.created_at)
  from public.tingkat_orders o join public.customers c on c.id = o.customer_id
  where o.confirmation_token = _token
$$;

create or replace function public.submit_change_request(_order_number text, _phone text, _message text)
returns boolean language plpgsql security definer set search_path = public as $$
declare v_order_id uuid;
begin
  if _message is null or length(btrim(_message)) not between 1 and 1000 then raise exception 'Invalid message'; end if;
  select o.id into v_order_id from public.tingkat_orders o
    join public.customers c on c.id = o.customer_id
    where o.order_number = upper(btrim(_order_number)) and c.phone = _phone;
  if v_order_id is null then return false; end if;
  insert into public.change_requests (order_id, message) values (v_order_id, btrim(_message));
  return true;
end $$;

revoke execute on function public.place_tingkat_order(text, text, text, integer, text, text, text, text) from public;
revoke execute on function public.get_order_confirmation(uuid) from public;
revoke execute on function public.submit_change_request(text, text, text) from public;
grant execute on function public.place_tingkat_order(text, text, text, integer, text, text, text, text) to anon, authenticated, service_role;
grant execute on function public.get_order_confirmation(uuid) to anon, authenticated, service_role;
grant execute on function public.submit_change_request(text, text, text) to anon, authenticated, service_role;