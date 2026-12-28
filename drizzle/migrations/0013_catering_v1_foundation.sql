-- Catering V1 foundation. Additive only: no existing object is changed.

-- ===== Types =====
create type public.package_service as enum ('CATERING', 'MINI_BUFFET');
create type public.catering_order_status as enum (
  'PENDING_REVIEW', 'CORPORATE_REVIEW', 'AWAITING_CUSTOMER', 'AWAITING_DEPOSIT',
  'CONFIRMED', 'COMPLETED', 'DECLINED', 'CANCELLED');
create type public.catering_review_priority as enum ('STANDARD', 'CAPACITY_CHECK', 'URGENT');
create type public.catering_payment_status as enum ('NOT_DUE', 'DEPOSIT_DUE', 'DEPOSIT_PAID', 'PAID_IN_FULL', 'ON_TERMS');
create type public.catering_payment_terms as enum ('DEPOSIT_50', 'CREDIT_TERMS');
create type public.catering_setup_type as enum ('STANDARD', 'NO_TABLE');
create type public.catering_unloading_distance as enum ('UNDER_20M', '20_TO_50M', 'OVER_50M', 'UNSURE');
create type public.catering_cancellation_outcome as enum ('NOTHING_PAYABLE', 'HALF_PAYABLE', 'FULL_PAYABLE');
create type public.catering_adjustment_kind as enum ('DISCOUNT', 'EXTRA_TABLES', 'EXTRA_CHAIRS', 'ACCESS_SURCHARGE', 'OTHER');

-- ===== Package catalogue (shared later with Mini Buffet; not linked to menu_items) =====
create table public.package_menus (
  id uuid primary key default gen_random_uuid(),
  service public.package_service not null,
  code text not null unique check (code ~ '^[A-Z][A-Z0-9_]*$'),
  name text not null,
  course_label text,
  base_price_per_pax_cents integer not null check (base_price_per_pax_cents >= 0),
  min_pax integer not null check (min_pax >= 1),
  pax_step integer not null default 1 check (pax_step >= 1),
  max_pax integer check (max_pax is null or max_pax >= min_pax),
  is_active boolean not null default true,
  display_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.package_menu_courses (
  id uuid primary key default gen_random_uuid(),
  package_id uuid not null references public.package_menus(id) on delete cascade,
  name text not null,
  choose_count integer not null default 1 check (choose_count >= 1),
  display_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (package_id, name)
);

create table public.package_menu_options (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.package_menu_courses(id) on delete cascade,
  name text not null,
  surcharge_per_pax_cents integer not null default 0 check (surcharge_per_pax_cents >= 0),
  display_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (course_id, name)
);

create table public.catering_settings (
  id uuid primary key default gen_random_uuid(),
  key text not null unique check (key ~ '^[a-z][a-z0-9_]*$'),
  value_int integer not null check (value_int >= 0),
  description text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ===== Seed: the owner's Catering catalogue (prices before GST) and settings =====
insert into public.catering_settings (key, value_int, description) values
  ('preferred_lead_days', 14, 'Events closer than this many calendar days need a capacity check'),
  ('urgent_working_days', 3, 'Events with fewer working days than this are urgent'),
  ('setup_fee_standard_cents', 15000, 'Setup and teardown fee before GST'),
  ('setup_fee_late_cents', 20000, 'Setup and teardown fee before GST for late or next-day collection'),
  ('setup_late_from_minutes', 1260, 'Collection at or after this many minutes after midnight is late (1260 = 9:00 PM)'),
  ('deposit_bp', 5000, 'Deposit share of the total in basis points (5000 = 50%)'),
  ('balance_due_days_before', 3, 'Balance is due this many calendar days before the event'),
  ('pax_increase_min_working_days', 3, 'After confirmation, pax may increase only with at least this many working days left'),
  ('cancel_full_charge_hours', 48, 'Cancelling a confirmed order with less notice than this is fully payable'),
  ('cancel_after_confirm_bp', 5000, 'Share of the total payable when a confirmed order is cancelled with enough notice'),
  ('working_weekdays_mask', 31, 'Working weekdays as bits: Mon 1, Tue 2, Wed 4, Thu 8, Fri 16, Sat 32, Sun 64 (31 = Mon-Fri)');

do $$
declare
  d jsonb := $j$[
   {"code":"NUSANTARA_HERITAGE","name":"Nusantara Heritage","label":"8 + 1 course","price":2000,"courses":[
    {"n":"Rice","o":["Nasi Putih","Nasi Kuning|100","Nasi Beras Perang|100"]},
    {"n":"Chicken","o":["Ayam Lemak Cili Api","Ayam Goreng Bumbu","Ayam Masak Merah","Ayam Masak Kicap","Ayam Goreng Belado"]},
    {"n":"Vegetables","c":2,"o":["Sambal Goreng (Tahu Tempe)","Sayur Lemak Lodeh","Lemak Pucuk Ubi","Sambal Terong","Tempe Goreng Petai|100","Urap Cekor","Ulam2 Kampong"]},
    {"n":"Beef/Seafood","o":["Rendang Daging","Semur Daging","Daging Gerang Assam","Assam Pedas Ikan Pari|150","Udang Lemak Cili Api|150","Sambal Sotong Kering"]},
    {"n":"Sides","o":["Begedil","Ikan Kering Asin Bombay","Telur Belado","Sambal Tumis Telur","Tahu & Tempe Goreng Bumbu"]},
    {"n":"Condiments","o":["Sambal Belacan","Sambal Kicap Cili Api","Sambal Belado Merah","Belado Hijau","Serondeng Kelapa"]},
    {"n":"Dessert","o":["Bubur Pulut Hitam","Bubur Kacang Hijau","Bubur Pisang & Keledek","Ice Jelly Cocktail"]},
    {"n":"Drink","o":["Ice Rose Syrup","Ice Fruit Punch","Ice Blueberry","Hot Tea O Pandan","Hot Kopi O"]}]},
   {"code":"SPICES_OF_ASIA","name":"Spices of Asia","label":"7 + 1 course","price":1900,"courses":[
    {"n":"Rice","o":["Bryani Rice","Nasi Minyak","Nasi Kuning"]},
    {"n":"Chicken","o":["Ayam Masak Merah","Chicken 65","Chicken Korma","Black Pepper Chicken","Chicken Curry"]},
    {"n":"Vegetables","o":["Dalcha (Mutton)","Dalcha","Aloo Gobi Masala","Broccoli & Mushroom","Chap Chye (Mixed Veggies)"]},
    {"n":"Beef/Seafood","o":["Beef Masala (Bryani)","Beef Korma","Black Pepper Beef","Sweet & Sour Fish","Mutton Masala (Bryani)|150","Black Pepper Tiger Prawn|150","Sambal Prawn|150"]},
    {"n":"Sides","o":["Archa Rampai Majlis","Pencuk Nenas","Telur Rebus","Pacri Nenas"]},
    {"n":"Snacks","o":["Sambosa","Popiah","Mini Dhal Vade"]},
    {"n":"Dessert","o":["Bubur Pulut Hitam","Bubur Kacang Hijau","Bubur Pisang & Keledek","Ice Jelly Cocktail"]},
    {"n":"Drink","o":["Ice Rose Syrup","Ice Fruit Punch","Ice Blueberry","Hot Tea O Pandan","Hot Kopi O"]}]},
   {"code":"SG_DELIGHTS","name":"SG Delights","label":"8 + 1 course","price":2000,"courses":[
    {"n":"Rice","o":["Golden Egg Fried Rice","Nasi Goreng Kampong","Tom Yum Fried Rice","Chicken Rice"]},
    {"n":"Chicken","o":["Lemon Chicken (bone-in)","Fried Chicken","Black Pepper Chicken","Chicken Curry"]},
    {"n":"Vegetables","o":["Broccoli & Mushroom","Chap Chye (Mixed Veggies)","Sayur Lemak Lodeh","Fried Kailan","Spicy Egg Tofu"]},
    {"n":"Beef/Seafood","o":["Beef Rendang","Beef Masak Merah","Black Pepper Beef","Sweet & Sour Fish","Tom Yum Kung|150","Black Pepper Tiger Prawn|150","Sweet & Sour Prawn|150"]},
    {"n":"Noodles","o":["Mee Siam Goreng","Fried Bee Hoon","Mee Goreng Singapura|100","Laksa Goreng"]},
    {"n":"Sides","c":2,"o":["Sambal Fishball","Sambosa","Popiah","Chicken Seaweed","Fried Fishball","Chicken Nugget"]},
    {"n":"Dessert","o":["Bubur Pulut Hitam","Bubur Kacang Hijau","Ice Grassjelly Longgan","Ice Jelly Cocktails"]},
    {"n":"Drink","o":["Ice Rose Syrup","Ice Fruit Punch","Ice Blueberry","Hot Tea O Pandan","Hot Kopi O"]}]}
  ]$j$;
  p jsonb; c jsonb; pi integer; ci integer; pid uuid; cid uuid;
begin
  for p, pi in select x, n from jsonb_array_elements(d) with ordinality t(x, n) loop
    insert into public.package_menus (service, code, name, course_label, base_price_per_pax_cents, min_pax, pax_step, display_order)
      values ('CATERING', p ->> 'code', p ->> 'name', p ->> 'label', (p ->> 'price')::integer, 50, 1, pi)
      returning id into pid;
    for c, ci in select x, n from jsonb_array_elements(p -> 'courses') with ordinality t(x, n) loop
      insert into public.package_menu_courses (package_id, name, choose_count, display_order)
        values (pid, c ->> 'n', coalesce((c ->> 'c')::integer, 1), ci) returning id into cid;
      insert into public.package_menu_options (course_id, name, surcharge_per_pax_cents, display_order)
        select cid, split_part(x, '|', 1), coalesce(nullif(split_part(x, '|', 2), '')::integer, 0), n
        from jsonb_array_elements_text(c -> 'o') with ordinality t(x, n);
    end loop;
  end loop;
end $$;

create index package_menu_courses_package_idx on public.package_menu_courses (package_id, display_order);
create index package_menu_options_course_idx on public.package_menu_options (course_id, display_order);

-- Catalogue and settings: catering and settings staff read; settings managers edit.
do $$
declare t text;
begin
  foreach t in array array['package_menus', 'package_menu_courses', 'package_menu_options', 'catering_settings'] loop
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('alter table public.%I enable row level security', t);
    execute format($p$create policy "Catering and settings staff can view" on public.%I for select to authenticated
      using ((select public.has_permission((select auth.uid()), 'catering.read'))
          or (select public.has_permission((select auth.uid()), 'catering.manage'))
          or (select public.has_permission((select auth.uid()), 'settings.manage')))$p$, t);
    execute format($p$create policy "Settings managers can add" on public.%I for insert to authenticated
      with check ((select public.has_permission((select auth.uid()), 'settings.manage')))$p$, t);
    execute format($p$create policy "Settings managers can change" on public.%I for update to authenticated
      using ((select public.has_permission((select auth.uid()), 'settings.manage')))
      with check ((select public.has_permission((select auth.uid()), 'settings.manage')))$p$, t);
    execute format($p$create policy "Settings managers can remove" on public.%I for delete to authenticated
      using ((select public.has_permission((select auth.uid()), 'settings.manage')))$p$, t);
    execute format('create trigger %I before update on public.%I for each row execute function public.set_updated_at()', t || '_set_updated_at', t);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public.audit_row_change()', t || '_audit', t);
  end loop;
end $$;

-- ===== Orders =====
create table public.catering_orders (
  id uuid primary key default gen_random_uuid(),
  order_reference text not null unique,
  client_request_id uuid unique,
  customer_id uuid references public.customers(id),
  created_by uuid,
  -- workflow
  status public.catering_order_status not null,
  review_priority public.catering_review_priority not null default 'STANDARD',
  payment_status public.catering_payment_status not null default 'NOT_DUE',
  payment_terms public.catering_payment_terms not null default 'DEPOSIT_50',
  review_reasons text[] not null default '{}',
  logistics_attention boolean not null default false,
  payment_attention boolean not null default false,
  -- contact
  contact_name text not null,
  contact_email text not null check (contact_email = lower(contact_email)),
  contact_mobile text not null,
  onsite_contact_name text,
  onsite_contact_mobile text,
  customer_notes text,
  internal_notes text,
  -- corporate
  company_name text,
  corporate_needs text[] not null default '{}'
    check (corporate_needs <@ array['CREDIT_TERMS_30', 'PURCHASE_ORDER', 'E_INVOICING', 'FORMAL_QUOTATION', 'OTHER']::text[]),
  company_uen text,
  billing_address text,
  po_number text,
  corporate_notes text,
  quote_reference text,
  signed_approval_received_at timestamptz,
  delivery_order_signed_at timestamptz,
  payment_due_on date,
  -- event
  event_date date not null,
  serve_time time not null,
  collection_time time not null,
  collection_next_day boolean not null default false,
  event_type text,
  venue_name text not null,
  venue_address text not null,
  postal_code text not null,
  unit_number text,
  saved_address_id uuid,
  -- setup
  setup_type public.catering_setup_type not null default 'STANDARD',
  extra_tables_requested integer not null default 0 check (extra_tables_requested >= 0),
  extra_chairs_requested integer not null default 0 check (extra_chairs_requested >= 0),
  setup_other_request text,
  -- access
  has_direct_lift boolean,
  unloading_distance public.catering_unloading_distance not null default 'UNSURE',
  difficult_access boolean not null default false,
  security_check boolean not null default false,
  pass_exchange boolean not null default false,
  escort_required boolean not null default false,
  access_notes text,
  -- package snapshot
  package_id uuid references public.package_menus(id) on delete set null,
  package_code text not null,
  package_name text not null,
  base_price_per_pax_cents integer not null check (base_price_per_pax_cents >= 0),
  min_pax integer not null check (min_pax >= 1),
  pax integer not null check (pax >= 1),
  -- price snapshot
  options_per_pax_cents integer not null default 0 check (options_per_pax_cents >= 0),
  price_per_pax_cents integer not null check (price_per_pax_cents >= 0),
  food_subtotal_cents integer not null check (food_subtotal_cents >= 0),
  setup_fee_cents integer not null check (setup_fee_cents >= 0),
  adjustments_cents integer not null default 0,
  gst_rate_bp integer not null check (gst_rate_bp >= 0),
  gst_cents integer not null check (gst_cents >= 0),
  total_cents integer not null check (total_cents >= 0),
  deposit_due_cents integer not null check (deposit_due_cents >= 0),
  paid_cents integer not null default 0 check (paid_cents >= 0),
  balance_due_on date not null,
  price_locked_at timestamptz,
  -- manual Xero tracking
  xero_invoice_number text,
  xero_invoice_total_cents integer check (xero_invoice_total_cents is null or xero_invoice_total_cents >= 0),
  invoice_recorded_at timestamptz,
  invoice_needs_update boolean not null default false,
  -- manual payment reconciliation (cached; detail lives in Xero and the audit log)
  payment_last_reconciled_at timestamptz,
  payment_last_reference text,
  payment_last_method text,
  payment_last_note text,
  -- decline / cancellation
  decline_reason text,
  cancelled_at timestamptz,
  cancelled_by uuid,
  cancelled_by_customer boolean not null default false,
  cancellation_reason text,
  cancellation_outcome public.catering_cancellation_outcome,
  cancellation_amount_payable_cents integer not null default 0 check (cancellation_amount_payable_cents >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index catering_orders_customer_idx on public.catering_orders (customer_id, created_at desc);
create index catering_orders_event_idx on public.catering_orders (event_date, serve_time);
create index catering_orders_status_idx on public.catering_orders (status);
create index catering_orders_package_idx on public.catering_orders (package_id);

create table public.catering_order_selections (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.catering_orders(id),
  position integer not null,
  course_id uuid references public.package_menu_courses(id) on delete set null,
  option_id uuid references public.package_menu_options(id) on delete set null,
  course_name text not null,
  option_name text not null,
  surcharge_per_pax_cents integer not null default 0 check (surcharge_per_pax_cents >= 0),
  created_at timestamptz not null default now()
);
create index catering_order_selections_order_idx on public.catering_order_selections (order_id, position);
create index catering_order_selections_course_idx on public.catering_order_selections (course_id);
create index catering_order_selections_option_idx on public.catering_order_selections (option_id);

create table public.catering_order_adjustments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.catering_orders(id),
  kind public.catering_adjustment_kind not null,
  label text not null,
  amount_cents integer not null check (amount_cents <> 0),
  gst_applicable boolean not null default true,
  internal_reason text not null check (length(btrim(internal_reason)) > 0),
  created_by uuid,
  created_at timestamptz not null default now(),
  voided_at timestamptz,
  voided_by uuid,
  void_reason text
);
create index catering_order_adjustments_order_idx on public.catering_order_adjustments (order_id);

-- Staff read these tables; customers and guests never do. All writes go through functions.
do $$
declare t text;
begin
  foreach t in array array['catering_orders', 'catering_order_selections', 'catering_order_adjustments'] loop
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('alter table public.%I enable row level security', t);
    execute format($p$create policy "Catering staff can view" on public.%I for select to authenticated
      using ((select public.has_permission((select auth.uid()), 'catering.read'))
          or (select public.has_permission((select auth.uid()), 'catering.manage')))$p$, t);
  end loop;
end $$;

create trigger catering_orders_set_updated_at before update on public.catering_orders
  for each row execute function public.set_updated_at();
create trigger catering_order_selections_audit after insert or update or delete on public.catering_order_selections
  for each row execute function public.audit_row_change();
create trigger catering_order_adjustments_audit after insert or update or delete on public.catering_order_adjustments
  for each row execute function public.audit_row_change();

-- Order audit entries carry the action that caused the change.
create function public.catering_orders_audit()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_before jsonb;
  v_after jsonb;
  v_action text := nullif(current_setting('pu3.catering_action', true), '');
begin
  if tg_op <> 'INSERT' then v_before := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then v_after := to_jsonb(new); end if;
  if tg_op = 'UPDATE' and (v_before - 'updated_at') = (v_after - 'updated_at') then
    return null;
  end if;
  insert into public.audit_log (actor_user_id, action, entity_type, entity_id, before_data, after_data)
  values (auth.uid(),
    'catering_orders.' || coalesce(v_action,
      case tg_op when 'INSERT' then 'created' when 'UPDATE' then 'updated' else 'deleted' end),
    'catering_orders', coalesce(v_after ->> 'id', v_before ->> 'id'), v_before, v_after);
  return null;
end $$;
create trigger catering_orders_audit after insert or update or delete on public.catering_orders
  for each row execute function public.catering_orders_audit();

-- ===== Internal helpers (not callable from the app) =====
create function public.catering_setting(_key text)
returns integer language plpgsql stable security definer set search_path = public as $$
declare v integer;
begin
  select value_int into v from public.catering_settings where key = _key;
  if v is null then raise exception 'Missing catering setting %', _key; end if;
  return v;
end $$;

create function public.catering_log(_order_id uuid, _action text, _data jsonb)
returns void language sql security definer set search_path = public as $$
  insert into public.audit_log (actor_user_id, action, entity_type, entity_id, before_data, after_data)
  values (auth.uid(), 'catering_orders.' || _action, 'catering_orders', _order_id::text, null, _data)
$$;

create function public.catering_reference_new()
returns text language plpgsql volatile security definer set search_path = public as $$
declare
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_bytes bytea;
  v_ref text;
begin
  loop
    v_bytes := uuid_send(gen_random_uuid());
    v_ref := 'PU3C-';
    for i in 0..5 loop
      v_ref := v_ref || substr(v_alphabet, (get_byte(v_bytes, i) % 32) + 1, 1);
    end loop;
    v_ref := v_ref || substr(v_alphabet, (get_byte(v_bytes, 10) % 32) + 1, 1)
                   || substr(v_alphabet, (get_byte(v_bytes, 11) % 32) + 1, 1);
    exit when not exists (select 1 from public.catering_orders where order_reference = v_ref);
  end loop;
  return v_ref;
end $$;

-- Working days after _from up to and including _event: weekdays in the configured mask,
-- minus active public holidays. Same day = 0.
create function public.catering_working_days_until(_event date, _from date default null)
returns integer language sql stable security definer set search_path = public as $$
  select count(*)::integer
  from generate_series(coalesce(_from, (now() at time zone 'Asia/Singapore')::date) + 1, _event, interval '1 day') g(d)
  where (public.catering_setting('working_weekdays_mask') & (1 << (extract(isodow from g.d)::integer - 1))) <> 0
    and not exists (select 1 from public.delivery_date_flags f
                    where f.flag_date = g.d::date and f.flag_type = 'PUBLIC_HOLIDAY' and f.is_active)
$$;

create function public.catering_setup_fee(_collection time, _next_day boolean)
returns integer language sql stable security definer set search_path = public as $$
  select case when coalesce(_next_day, false)
                or extract(hour from _collection)::integer * 60 + extract(minute from _collection)::integer
                   >= public.catering_setting('setup_late_from_minutes')
              then public.catering_setting('setup_fee_late_cents')
              else public.catering_setting('setup_fee_standard_cents') end
$$;

-- The one money formula. GST is rounded once on the taxable sum; the deposit is rounded once
-- and the balance is whatever remains, so deposit + balance always equals the total.
create function public.catering_totals(
  _food bigint, _setup bigint, _adj_taxable bigint, _adj_other bigint, _gst_bp integer, _deposit_bp integer)
returns jsonb language sql immutable set search_path = public as $$
  select jsonb_build_object(
    'adjustments_cents', _adj_taxable + _adj_other,
    'gst_cents', t.gst,
    'total_cents', t.total,
    'deposit_due_cents', (t.total * _deposit_bp + 5000) / 10000,
    'balance_after_deposit_cents', t.total - (t.total * _deposit_bp + 5000) / 10000)
  from (select g.gst, _food + _setup + _adj_taxable + _adj_other + g.gst as total
        from (select ((_food + _setup + _adj_taxable) * _gst_bp + 5000) / 10000 as gst) g) t
$$;

-- Checks the chosen dishes against the package: [{ "course_id": ..., "option_ids": [...] }].
create function public.catering_pick_options(_package_id uuid, _selections jsonb)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_course public.package_menu_courses;
  v_ids uuid[];
  v_all uuid[] := '{}';
  v_out jsonb := '[]'::jsonb;
  v_pp integer := 0;
begin
  if _selections is null or jsonb_typeof(_selections) <> 'array' then
    return jsonb_build_object('ok', false, 'reason', 'invalid_selections');
  end if;
  if exists (select 1 from jsonb_array_elements(_selections) s
             where jsonb_typeof(s) <> 'object' or jsonb_typeof(s -> 'option_ids') is distinct from 'array'
                or not exists (select 1 from public.package_menu_courses c
                               where c.id::text = s ->> 'course_id' and c.package_id = _package_id and c.is_active)) then
    return jsonb_build_object('ok', false, 'reason', 'invalid_course');
  end if;
  if (select count(*) <> count(distinct s ->> 'course_id') from jsonb_array_elements(_selections) s) then
    return jsonb_build_object('ok', false, 'reason', 'invalid_selections');
  end if;
  for v_course in select * from public.package_menu_courses c
                  where c.package_id = _package_id and c.is_active order by c.display_order, c.name loop
    select array(select x::uuid from jsonb_array_elements_text(s -> 'option_ids') x) into v_ids
      from jsonb_array_elements(_selections) s where s ->> 'course_id' = v_course.id::text;
    v_ids := coalesce(v_ids, '{}');
    if (select count(distinct x) from unnest(v_ids) x) <> cardinality(v_ids) or v_ids && v_all then
      return jsonb_build_object('ok', false, 'reason', 'duplicate_option', 'course_name', v_course.name);
    end if;
    if exists (select 1 from unnest(v_ids) x where not exists (
                 select 1 from public.package_menu_options o
                 where o.id = x and o.course_id = v_course.id and o.is_active)) then
      return jsonb_build_object('ok', false, 'reason', 'option_not_in_course', 'course_name', v_course.name);
    end if;
    if cardinality(v_ids) <> v_course.choose_count then
      return jsonb_build_object('ok', false, 'reason', 'course_selection_count', 'course_name', v_course.name,
                                'required', v_course.choose_count, 'selected', cardinality(v_ids));
    end if;
    v_all := v_all || v_ids;
    select v_out || coalesce(jsonb_agg(jsonb_build_object(
               'course_id', v_course.id, 'option_id', o.id, 'course_name', v_course.name,
               'option_name', o.name, 'surcharge_per_pax_cents', o.surcharge_per_pax_cents)
             order by o.display_order, o.name), '[]'::jsonb),
           v_pp + coalesce(sum(o.surcharge_per_pax_cents), 0)::integer
      into v_out, v_pp
      from public.package_menu_options o where o.id = any(v_ids);
  end loop;
  return jsonb_build_object('ok', true, 'selections', v_out, 'options_per_pax_cents', v_pp);
exception
  when invalid_text_representation then
    return jsonb_build_object('ok', false, 'reason', 'invalid_selections');
end $$;

-- One place decides package, pax, dishes, setup fee, GST, total, deposit and review routing.
-- Anything in _order that looks like a price, fee, GST or total is ignored.
create function public.catering_evaluate(_order jsonb, _uid uuid, _now timestamptz default now())
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_today date := (_now at time zone 'Asia/Singapore')::date;
  v_pkg public.package_menus;
  v_pax integer;
  v_pick jsonb;
  v_date date; v_serve time; v_coll time; v_next boolean;
  v_f jsonb := '{}'::jsonb;
  v_key text; v_max integer; v_val text;
  v_saved uuid; v_addr public.customer_addresses;
  v_onsite text;
  v_needs text[];
  v_lift boolean; v_dist public.catering_unloading_distance;
  v_difficult boolean; v_security boolean; v_pass boolean; v_escort boolean; v_attention boolean;
  v_wd integer; v_lead integer;
  v_priority public.catering_review_priority;
  v_reasons text[] := '{}';
  v_food bigint; v_setup integer; v_gst_bp integer; v_t jsonb;
begin
  if _order is null or jsonb_typeof(_order) <> 'object' then
    return jsonb_build_object('ok', false, 'reason', 'invalid_request');
  end if;

  -- ----- package and pax -----
  select p.* into v_pkg from public.package_menus p
    where p.service = 'CATERING' and p.is_active
      and (p.code = upper(btrim(coalesce(_order ->> 'package_code', ''))) or p.id::text = _order ->> 'package_id')
    order by p.display_order limit 1;
  if not found then return jsonb_build_object('ok', false, 'reason', 'invalid_package'); end if;
  if coalesce(_order ->> 'pax', '') !~ '^[0-9]{1,5}$' then
    return jsonb_build_object('ok', false, 'reason', 'invalid_pax');
  end if;
  v_pax := (_order ->> 'pax')::integer;
  if v_pax < v_pkg.min_pax then
    return jsonb_build_object('ok', false, 'reason', 'below_min_pax', 'min_pax', v_pkg.min_pax);
  end if;
  if v_pkg.max_pax is not null and v_pax > v_pkg.max_pax then
    return jsonb_build_object('ok', false, 'reason', 'above_max_pax', 'max_pax', v_pkg.max_pax);
  end if;
  if (v_pax - v_pkg.min_pax) % v_pkg.pax_step <> 0 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_pax_step', 'pax_step', v_pkg.pax_step);
  end if;

  -- ----- dishes -----
  v_pick := public.catering_pick_options(v_pkg.id, _order -> 'selections');
  if not (v_pick ->> 'ok')::boolean then return v_pick; end if;

  -- ----- when -----
  v_date := nullif(_order ->> 'event_date', '')::date;
  v_serve := nullif(_order ->> 'serve_time', '')::time;
  v_coll := nullif(_order ->> 'collection_time', '')::time;
  v_next := coalesce((_order ->> 'collection_next_day')::boolean, false);
  if v_date is null or v_serve is null or v_coll is null then
    return jsonb_build_object('ok', false, 'reason', 'invalid_event');
  end if;
  if v_date < v_today then return jsonb_build_object('ok', false, 'reason', 'event_in_past'); end if;
  if not v_next and v_coll <= v_serve then
    return jsonb_build_object('ok', false, 'reason', 'invalid_collection_time');
  end if;

  -- ----- free-text fields -----
  for v_key, v_max in
    select * from (values ('event_type', 100), ('venue_name', 150), ('venue_address', 300), ('postal_code', 6),
      ('unit_number', 30), ('setup_other_request', 1000), ('access_notes', 1000), ('onsite_contact_name', 100),
      ('company_name', 200), ('company_uen', 20), ('billing_address', 300), ('po_number', 60),
      ('corporate_notes', 2000)) t(k, m)
  loop
    v_val := nullif(btrim(coalesce(_order ->> v_key, '')), '');
    if length(v_val) > v_max then
      return jsonb_build_object('ok', false, 'reason', 'invalid_field', 'field', v_key);
    end if;
    v_f := v_f || jsonb_build_object(v_key, v_val);
  end loop;

  -- ----- where: a saved address is used only when it belongs to the signed-in customer -----
  v_saved := nullif(_order ->> 'saved_address_id', '')::uuid;
  if v_saved is not null then
    select a.* into v_addr from public.customer_addresses a
      where a.id = v_saved and _uid is not null
        and a.customer_id in (select ca.customer_id from public.customer_accounts ca where ca.user_id = _uid);
    if not found then return jsonb_build_object('ok', false, 'reason', 'invalid_address'); end if;
    v_f := v_f || jsonb_build_object(
      'venue_address', coalesce(v_f ->> 'venue_address', v_addr.address),
      'postal_code', coalesce(v_f ->> 'postal_code', v_addr.postal_code),
      'unit_number', coalesce(v_f ->> 'unit_number', v_addr.unit_number));
  end if;
  if v_f ->> 'venue_name' is null or length(coalesce(v_f ->> 'venue_address', '')) < 5
     or coalesce(v_f ->> 'postal_code', '') !~ '^[0-9]{6}$' then
    return jsonb_build_object('ok', false, 'reason', 'invalid_venue');
  end if;

  v_onsite := nullif(btrim(coalesce(_order ->> 'onsite_contact_mobile', '')), '');
  if v_onsite is not null then
    v_onsite := public.normalise_sg_phone(v_onsite);
    if v_onsite is null or v_onsite !~ '^[3689][0-9]{7}$' then
      return jsonb_build_object('ok', false, 'reason', 'invalid_field', 'field', 'onsite_contact_mobile');
    end if;
  end if;

  -- ----- setup -----
  if coalesce(_order ->> 'extra_tables_requested', '0') !~ '^[0-9]{1,3}$'
     or coalesce(_order ->> 'extra_chairs_requested', '0') !~ '^[0-9]{1,4}$' then
    return jsonb_build_object('ok', false, 'reason', 'invalid_field', 'field', 'setup');
  end if;

  -- ----- access: anything concerning flags the order, never refuses it -----
  v_lift := (_order ->> 'has_direct_lift')::boolean;
  v_dist := coalesce(nullif(_order ->> 'unloading_distance', ''), 'UNSURE')::public.catering_unloading_distance;
  v_difficult := coalesce((_order ->> 'difficult_access')::boolean, false);
  v_security := coalesce((_order ->> 'security_check')::boolean, false);
  v_pass := coalesce((_order ->> 'pass_exchange')::boolean, false);
  v_escort := coalesce((_order ->> 'escort_required')::boolean, false);
  v_attention := v_lift is false or v_dist in ('OVER_50M', 'UNSURE') or v_difficult or v_security or v_pass or v_escort;

  -- ----- corporate -----
  if _order ? 'corporate_needs' and jsonb_typeof(_order -> 'corporate_needs') not in ('array', 'null') then
    return jsonb_build_object('ok', false, 'reason', 'invalid_corporate_needs');
  end if;
  v_needs := array(select distinct x from jsonb_array_elements_text(
      case when jsonb_typeof(_order -> 'corporate_needs') = 'array' then _order -> 'corporate_needs' else '[]'::jsonb end) x
    order by 1);
  if not v_needs <@ array['CREDIT_TERMS_30', 'PURCHASE_ORDER', 'E_INVOICING', 'FORMAL_QUOTATION', 'OTHER']::text[] then
    return jsonb_build_object('ok', false, 'reason', 'invalid_corporate_needs');
  end if;

  -- ----- review routing: every request is reviewed; nothing confirms itself -----
  v_wd := public.catering_working_days_until(v_date, v_today);
  v_lead := v_date - v_today;
  if cardinality(v_needs) > 0 then v_reasons := v_reasons || 'CORPORATE'::text; end if;
  if v_wd < public.catering_setting('urgent_working_days') then
    v_priority := 'URGENT'; v_reasons := v_reasons || 'URGENT_LEAD_TIME'::text;
  elsif v_lead < public.catering_setting('preferred_lead_days') then
    v_priority := 'CAPACITY_CHECK'; v_reasons := v_reasons || 'SHORT_LEAD_TIME'::text;
  else
    v_priority := 'STANDARD';
  end if;
  if v_attention then v_reasons := v_reasons || 'LOGISTICS_ACCESS'::text; end if;

  -- ----- money -----
  v_food := (v_pkg.base_price_per_pax_cents + (v_pick ->> 'options_per_pax_cents')::integer)::bigint * v_pax;
  v_setup := public.catering_setup_fee(v_coll, v_next);
  v_gst_bp := public.food_order_setting('gst_rate_bp');
  v_t := public.catering_totals(v_food, v_setup, 0, 0, v_gst_bp, public.catering_setting('deposit_bp'));

  return v_f || v_t || jsonb_build_object(
    'ok', true,
    'package_id', v_pkg.id, 'package_code', v_pkg.code, 'package_name', v_pkg.name,
    'base_price_per_pax_cents', v_pkg.base_price_per_pax_cents, 'min_pax', v_pkg.min_pax, 'pax', v_pax,
    'selections', v_pick -> 'selections',
    'options_per_pax_cents', (v_pick ->> 'options_per_pax_cents')::integer,
    'price_per_pax_cents', v_pkg.base_price_per_pax_cents + (v_pick ->> 'options_per_pax_cents')::integer,
    'food_subtotal_cents', v_food, 'setup_fee_cents', v_setup, 'gst_rate_bp', v_gst_bp,
    'balance_due_on', v_date - public.catering_setting('balance_due_days_before'),
    'event_date', v_date, 'serve_time', v_serve, 'collection_time', v_coll, 'collection_next_day', v_next,
    'saved_address_id', v_saved, 'onsite_contact_mobile', v_onsite)
  || jsonb_build_object(
    'setup_type', coalesce(nullif(_order ->> 'setup_type', ''), 'STANDARD')::public.catering_setup_type,
    'extra_tables_requested', coalesce(_order ->> 'extra_tables_requested', '0')::integer,
    'extra_chairs_requested', coalesce(_order ->> 'extra_chairs_requested', '0')::integer,
    'has_direct_lift', v_lift, 'unloading_distance', v_dist, 'difficult_access', v_difficult,
    'security_check', v_security, 'pass_exchange', v_pass, 'escort_required', v_escort,
    'corporate_needs', to_jsonb(v_needs),
    'status', case when cardinality(v_needs) > 0 then 'CORPORATE_REVIEW' else 'PENDING_REVIEW' end,
    'review_priority', v_priority, 'review_reasons', to_jsonb(v_reasons), 'logistics_attention', v_attention,
    'working_days_until_event', v_wd, 'lead_days', v_lead);
exception
  when invalid_text_representation or invalid_datetime_format or datetime_field_overflow
       or invalid_parameter_value or numeric_value_out_of_range then
    return jsonb_build_object('ok', false, 'reason', 'invalid_request');
end $$;

-- What a customer or guest may see of an order: no internal notes, review reasons or Xero data.
create function public.catering_order_customer_view(_o public.catering_orders)
returns jsonb language sql stable set search_path = public as $$
  select jsonb_build_object(
    'order_reference', _o.order_reference, 'status', _o.status,
    'payment_status', _o.payment_status, 'payment_terms', _o.payment_terms,
    'contact_name', _o.contact_name, 'company_name', _o.company_name,
    'corporate_needs', to_jsonb(_o.corporate_needs), 'po_number', _o.po_number, 'payment_due_on', _o.payment_due_on,
    'event_date', _o.event_date, 'serve_time', to_char(_o.serve_time, 'HH24:MI'),
    'collection_time', to_char(_o.collection_time, 'HH24:MI'), 'collection_next_day', _o.collection_next_day,
    'event_type', _o.event_type, 'venue_name', _o.venue_name, 'venue_address', _o.venue_address,
    'postal_code', _o.postal_code, 'unit_number', _o.unit_number,
    'setup_type', _o.setup_type, 'extra_tables_requested', _o.extra_tables_requested,
    'extra_chairs_requested', _o.extra_chairs_requested, 'setup_other_request', _o.setup_other_request,
    'package_code', _o.package_code, 'package_name', _o.package_name, 'pax', _o.pax,
    'customer_notes', _o.customer_notes, 'created_at', _o.created_at)
  || jsonb_build_object(
    'base_price_per_pax_cents', _o.base_price_per_pax_cents, 'options_per_pax_cents', _o.options_per_pax_cents,
    'price_per_pax_cents', _o.price_per_pax_cents, 'food_subtotal_cents', _o.food_subtotal_cents,
    'setup_fee_cents', _o.setup_fee_cents, 'adjustments_cents', _o.adjustments_cents,
    'gst_rate_bp', _o.gst_rate_bp, 'gst_cents', _o.gst_cents, 'total_cents', _o.total_cents,
    'deposit_due_cents', _o.deposit_due_cents,
    'balance_after_deposit_cents', _o.total_cents - _o.deposit_due_cents,
    'paid_cents', _o.paid_cents, 'balance_due_on', _o.balance_due_on,
    'price_is_final', _o.price_locked_at is not null,
    'cancelled_at', _o.cancelled_at, 'cancellation_outcome', _o.cancellation_outcome,
    'cancellation_amount_payable_cents', _o.cancellation_amount_payable_cents,
    'selections', coalesce((select jsonb_agg(jsonb_build_object(
          'course_name', s.course_name, 'option_name', s.option_name,
          'surcharge_per_pax_cents', s.surcharge_per_pax_cents) order by s.position)
        from public.catering_order_selections s where s.order_id = _o.id), '[]'::jsonb),
    'adjustments', coalesce((select jsonb_agg(jsonb_build_object(
          'label', a.label, 'amount_cents', a.amount_cents, 'gst_applicable', a.gst_applicable) order by a.created_at)
        from public.catering_order_adjustments a where a.order_id = _o.id and a.voided_at is null), '[]'::jsonb))
$$;

-- Totals always come from the stored snapshot, the stored dishes and the live adjustments.
-- Also keeps the cached payment state and the attention flags in step.
create function public.catering_recalculate(_order_id uuid)
returns public.catering_orders language plpgsql security definer set search_path = public as $$
declare
  v public.catering_orders;
  v_opt integer; v_tax bigint; v_non bigint; v_food bigint;
  v_t jsonb; v_total bigint; v_dep integer;
  v_pay public.catering_payment_status;
begin
  select * into v from public.catering_orders where id = _order_id for update;
  if not found then raise exception 'Catering order not found'; end if;
  select coalesce(sum(surcharge_per_pax_cents), 0)::integer into v_opt
    from public.catering_order_selections where order_id = _order_id;
  select coalesce(sum(amount_cents) filter (where gst_applicable), 0),
         coalesce(sum(amount_cents) filter (where not gst_applicable), 0) into v_tax, v_non
    from public.catering_order_adjustments where order_id = _order_id and voided_at is null;
  v_food := (v.base_price_per_pax_cents + v_opt)::bigint * v.pax;
  if v_food + v.setup_fee_cents + v_tax < 0 then
    raise exception 'Adjustments cannot take the order below zero';
  end if;
  v_t := public.catering_totals(v_food, v.setup_fee_cents, v_tax, v_non, v.gst_rate_bp,
                                public.catering_setting('deposit_bp'));
  v_total := (v_t ->> 'total_cents')::bigint;
  v_dep := (v_t ->> 'deposit_due_cents')::integer;
  if v_total < 0 then raise exception 'Adjustments cannot take the order below zero'; end if;
  v_pay := case
    when v_total > 0 and v.paid_cents >= v_total then 'PAID_IN_FULL'
    when v.payment_terms = 'CREDIT_TERMS' then 'ON_TERMS'
    when v.paid_cents > 0 and v.paid_cents >= v_dep then 'DEPOSIT_PAID'
    when v.status in ('AWAITING_DEPOSIT', 'CONFIRMED', 'COMPLETED') then 'DEPOSIT_DUE'
    else 'NOT_DUE' end;
  update public.catering_orders
    set options_per_pax_cents = v_opt,
        price_per_pax_cents = base_price_per_pax_cents + v_opt,
        food_subtotal_cents = v_food,
        adjustments_cents = (v_t ->> 'adjustments_cents')::integer,
        gst_cents = (v_t ->> 'gst_cents')::integer,
        total_cents = v_total,
        deposit_due_cents = v_dep,
        balance_due_on = event_date - public.catering_setting('balance_due_days_before'),
        payment_status = v_pay,
        payment_attention = (status = 'CONFIRMED' and payment_terms = 'DEPOSIT_50' and paid_cents < v_dep),
        invoice_needs_update = invoice_needs_update or (invoice_recorded_at is not null and total_cents <> v_total)
    where id = _order_id returning * into v;
  return v;
end $$;

-- The only place a catering status changes, and only along these paths.
create function public.catering_transition(
  _order_id uuid, _to public.catering_order_status, _action text, _note text default null)
returns public.catering_orders language plpgsql security definer set search_path = public as $$
declare
  v public.catering_orders;
  v_from public.catering_order_status;
begin
  select * into v from public.catering_orders where id = _order_id for update;
  if not found then raise exception 'Catering order not found'; end if;
  v_from := v.status;
  if not coalesce(case v_from
       when 'PENDING_REVIEW' then _to in ('AWAITING_CUSTOMER', 'AWAITING_DEPOSIT', 'DECLINED', 'CANCELLED')
       when 'CORPORATE_REVIEW' then _to in ('AWAITING_CUSTOMER', 'AWAITING_DEPOSIT', 'CONFIRMED', 'DECLINED', 'CANCELLED')
       when 'AWAITING_CUSTOMER' then _to in ('PENDING_REVIEW', 'CORPORATE_REVIEW', 'AWAITING_DEPOSIT', 'CONFIRMED', 'DECLINED', 'CANCELLED')
       when 'AWAITING_DEPOSIT' then _to in ('PENDING_REVIEW', 'CORPORATE_REVIEW', 'CONFIRMED', 'DECLINED', 'CANCELLED')
       when 'CONFIRMED' then _to in ('COMPLETED', 'CANCELLED')
       else false end, false) then
    raise exception 'This catering order cannot move from % to %', v_from, _to;
  end if;
  perform set_config('pu3.catering_action', _action, true);
  update public.catering_orders set status = _to where id = _order_id returning * into v;
  if nullif(btrim(coalesce(_note, '')), '') is not null then
    perform public.catering_log(_order_id, _action || '_note',
      jsonb_build_object('from_status', v_from, 'to_status', _to, 'note', btrim(_note)));
  end if;
  return v;
end $$;

create function public.catering_require_manage()
returns uuid language plpgsql stable security definer set search_path = public as $$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null or not public.has_permission(v_actor, 'catering.manage') then
    raise exception 'Not allowed to manage catering' using errcode = '42501';
  end if;
  return v_actor;
end $$;

-- Cancellation money outcome is decided here and nowhere else. It is a label, never a refund.
create function public.catering_cancel(_order_id uuid, _by_customer boolean, _reason text, _action text)
returns public.catering_orders language plpgsql security definer set search_path = public as $$
declare
  v public.catering_orders;
  v_outcome public.catering_cancellation_outcome := 'NOTHING_PAYABLE';
  v_amount bigint := 0;
begin
  select * into v from public.catering_orders where id = _order_id for update;
  if not found then raise exception 'Catering order not found'; end if;
  if v.status = 'CONFIRMED' then
    if ((v.event_date + v.serve_time) at time zone 'Asia/Singapore') - now()
         >= make_interval(hours => public.catering_setting('cancel_full_charge_hours')) then
      v_outcome := 'HALF_PAYABLE';
      v_amount := (v.total_cents::bigint * public.catering_setting('cancel_after_confirm_bp') + 5000) / 10000;
    else
      v_outcome := 'FULL_PAYABLE';
      v_amount := v.total_cents;
    end if;
  end if;
  perform public.catering_transition(_order_id, 'CANCELLED', _action, _reason);
  update public.catering_orders
    set cancelled_at = now(), cancelled_by = auth.uid(), cancelled_by_customer = _by_customer,
        cancellation_reason = nullif(btrim(coalesce(_reason, '')), ''),
        cancellation_outcome = v_outcome, cancellation_amount_payable_cents = v_amount
    where id = _order_id;
  return public.catering_recalculate(_order_id);
end $$;

-- ===== Customer / public =====
create function public.get_catering_packages()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'pricing', jsonb_build_object(
      'gst_rate_bp', public.food_order_setting('gst_rate_bp'),
      'setup_fee_standard_cents', public.catering_setting('setup_fee_standard_cents'),
      'setup_fee_late_cents', public.catering_setting('setup_fee_late_cents'),
      'setup_late_from_minutes', public.catering_setting('setup_late_from_minutes'),
      'deposit_bp', public.catering_setting('deposit_bp'),
      'balance_due_days_before', public.catering_setting('balance_due_days_before'),
      'preferred_lead_days', public.catering_setting('preferred_lead_days'),
      'urgent_working_days', public.catering_setting('urgent_working_days')),
    'packages', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', p.id, 'code', p.code, 'name', p.name, 'course_label', p.course_label,
          'base_price_per_pax_cents', p.base_price_per_pax_cents,
          'min_pax', p.min_pax, 'pax_step', p.pax_step, 'max_pax', p.max_pax,
          'courses', coalesce((
            select jsonb_agg(jsonb_build_object(
                'id', c.id, 'name', c.name, 'choose_count', c.choose_count,
                'options', coalesce((
                  select jsonb_agg(jsonb_build_object(
                      'id', o.id, 'name', o.name, 'surcharge_per_pax_cents', o.surcharge_per_pax_cents)
                    order by o.display_order, o.name)
                  from public.package_menu_options o where o.course_id = c.id and o.is_active), '[]'::jsonb))
              order by c.display_order, c.name)
            from public.package_menu_courses c where c.package_id = p.id and c.is_active), '[]'::jsonb))
        order by p.display_order, p.name)
      from public.package_menus p where p.service = 'CATERING' and p.is_active), '[]'::jsonb))
$$;

create function public.quote_catering_order(_order jsonb)
returns jsonb language sql stable security definer set search_path = public as $$
  select public.catering_evaluate(_order, auth.uid())
$$;

create function public.create_catering_order(_order jsonb, _request_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_customer public.customers;
  v_name text; v_email text; v_mobile text;
  v_notes text;
  v_eval jsonb;
  v_row public.catering_orders;
begin
  if _order is null or jsonb_typeof(_order) <> 'object' then
    return jsonb_build_object('created', false, 'reason', 'invalid_request');
  end if;
  -- A signed-in customer is attached to the customer record they are already linked to.
  -- Nobody is linked, created or claimed here; guests stay guests.
  if v_uid is not null then
    select c.* into v_customer from public.customer_accounts a
      join public.customers c on c.id = a.customer_id where a.user_id = v_uid;
  end if;
  v_notes := nullif(btrim(coalesce(_order ->> 'customer_notes', '')), '');
  v_name := btrim(coalesce(nullif(btrim(_order ->> 'contact_name'), ''), v_customer.full_name, ''));
  v_email := lower(btrim(coalesce(nullif(btrim(_order ->> 'contact_email'), ''), v_customer.email, '')));
  v_mobile := public.normalise_sg_phone(coalesce(nullif(btrim(_order ->> 'contact_mobile'), ''), v_customer.phone));
  if length(v_name) not between 1 and 100
     or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 255
     or v_mobile is null or v_mobile !~ '^[3689][0-9]{7}$' or length(coalesce(v_notes, '')) > 2000 then
    return jsonb_build_object('created', false, 'reason', 'invalid_contact');
  end if;

  -- The same submission sent twice returns the first order instead of making a second.
  if _request_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('pu3:catering_order:' || _request_id::text, 0));
    select * into v_row from public.catering_orders where client_request_id = _request_id;
    if found then
      if v_row.contact_email = v_email and v_row.contact_mobile = v_mobile then
        return jsonb_build_object('created', false, 'duplicate', true,
                                  'order', public.catering_order_customer_view(v_row));
      end if;
      return jsonb_build_object('created', false, 'reason', 'duplicate_request');
    end if;
  end if;

  v_eval := public.catering_evaluate(_order, v_uid);
  if not (v_eval ->> 'ok')::boolean then
    return jsonb_build_object('created', false) || (v_eval - 'ok');
  end if;

  perform set_config('pu3.catering_action', 'created', true);
  insert into public.catering_orders
    select * from jsonb_populate_record(null::public.catering_orders, v_eval || jsonb_build_object(
      'id', gen_random_uuid(), 'order_reference', public.catering_reference_new(),
      'client_request_id', _request_id, 'customer_id', v_customer.id, 'created_by', v_uid,
      'contact_name', v_name, 'contact_email', v_email, 'contact_mobile', v_mobile, 'customer_notes', v_notes,
      'payment_status', 'NOT_DUE', 'payment_terms', 'DEPOSIT_50', 'payment_attention', false,
      'paid_cents', 0, 'invoice_needs_update', false, 'cancelled_by_customer', false,
      'cancellation_amount_payable_cents', 0, 'created_at', now(), 'updated_at', now()))
    returning * into v_row;
  insert into public.catering_order_selections (order_id, position, course_id, option_id, course_name,
      option_name, surcharge_per_pax_cents)
    select v_row.id, e.ord::integer, (e.s ->> 'course_id')::uuid, (e.s ->> 'option_id')::uuid,
           e.s ->> 'course_name', e.s ->> 'option_name', (e.s ->> 'surcharge_per_pax_cents')::integer
    from jsonb_array_elements(v_eval -> 'selections') with ordinality as e(s, ord);
  perform public.catering_log(v_row.id, 'review_routed', jsonb_build_object(
    'status', v_row.status, 'review_priority', v_row.review_priority, 'review_reasons', to_jsonb(v_row.review_reasons),
    'working_days_until_event', v_eval -> 'working_days_until_event', 'lead_days', v_eval -> 'lead_days',
    'total_cents', v_row.total_cents));
  return jsonb_build_object('created', true, 'order', public.catering_order_customer_view(v_row));
end $$;

create function public.get_my_catering_orders()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(public.catering_order_customer_view(o) order by o.created_at desc)
    from public.catering_orders o
    where o.customer_id in (select a.customer_id from public.customer_accounts a where a.user_id = v_uid)
  ), '[]'::jsonb);
end $$;

-- Guests need the reference, the mobile AND the email. Anything else returns nothing at all.
create function public.lookup_catering_order(_reference text, _mobile text, _email text)
returns jsonb language sql stable security definer set search_path = public as $$
  select public.catering_order_customer_view(o)
  from public.catering_orders o
  where o.order_reference = upper(btrim(coalesce(_reference, '')))
    and length(btrim(coalesce(_mobile, ''))) > 0 and length(btrim(coalesce(_email, ''))) > 0
    and o.contact_mobile = public.normalise_sg_phone(_mobile)
    and o.contact_email = lower(btrim(_email))
$$;

-- Customers may cancel only before confirmation; nothing is payable.
create function public.customer_cancel_catering_order(
  _reference text, _mobile text default null, _email text default null, _reason text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_row public.catering_orders;
begin
  if length(coalesce(_reason, '')) > 1000 then raise exception 'Order not found or cannot be cancelled'; end if;
  select o.* into v_row from public.catering_orders o
    where o.order_reference = upper(btrim(coalesce(_reference, '')))
      and ((v_uid is not null and o.customer_id in (
              select a.customer_id from public.customer_accounts a where a.user_id = v_uid))
           or (length(btrim(coalesce(_mobile, ''))) > 0 and length(btrim(coalesce(_email, ''))) > 0
               and o.contact_mobile = public.normalise_sg_phone(_mobile)
               and o.contact_email = lower(btrim(_email))))
    for update;
  if not found or v_row.status not in ('PENDING_REVIEW', 'CORPORATE_REVIEW', 'AWAITING_CUSTOMER', 'AWAITING_DEPOSIT') then
    raise exception 'Order not found or cannot be cancelled';
  end if;
  v_row := public.catering_cancel(v_row.id, true, _reason, 'cancelled_by_customer');
  return public.catering_order_customer_view(v_row);
end $$;

-- ===== Staff (each checks catering.manage) =====
create function public.staff_update_catering_order(_order_id uuid, _changes jsonb, _reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := public.catering_require_manage();
  v public.catering_orders;
  n public.catering_orders;
  v_pkg public.package_menus;
  v_pick jsonb;
  v_today date := (now() at time zone 'Asia/Singapore')::date;
  v_allowed constant text[] := array['pax', 'event_date', 'serve_time', 'collection_time', 'collection_next_day',
    'event_type', 'venue_name', 'venue_address', 'postal_code', 'unit_number', 'setup_type',
    'extra_tables_requested', 'extra_chairs_requested', 'setup_other_request', 'has_direct_lift',
    'unloading_distance', 'difficult_access', 'security_check', 'pass_exchange', 'escort_required', 'access_notes',
    'contact_name', 'contact_email', 'contact_mobile', 'onsite_contact_name', 'onsite_contact_mobile',
    'internal_notes', 'company_name', 'corporate_needs', 'company_uen', 'billing_address', 'po_number',
    'corporate_notes', 'quote_reference', 'signed_approval_received_at', 'delivery_order_signed_at', 'payment_due_on'];
begin
  if nullif(btrim(coalesce(_reason, '')), '') is null then raise exception 'A reason is required'; end if;
  if _changes is null or jsonb_typeof(_changes) <> 'object' or _changes = '{}'::jsonb then
    raise exception 'Nothing to change';
  end if;
  if exists (select 1 from jsonb_object_keys(_changes) k where k <> 'selections' and k <> all (v_allowed)) then
    raise exception 'That field cannot be changed here';
  end if;
  select * into v from public.catering_orders where id = _order_id for update;
  if not found then raise exception 'Catering order not found'; end if;
  if v.status in ('COMPLETED', 'DECLINED', 'CANCELLED') then
    raise exception 'A closed catering order cannot be changed';
  end if;
  n := jsonb_populate_record(v, _changes - 'selections');
  n.contact_email := lower(btrim(n.contact_email));
  n.contact_mobile := public.normalise_sg_phone(n.contact_mobile);
  if n.contact_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or n.contact_mobile is null
     or n.contact_mobile !~ '^[3689][0-9]{7}$' or length(btrim(coalesce(n.contact_name, ''))) = 0 then
    raise exception 'Contact details are not valid';
  end if;
  if n.event_date is distinct from v.event_date and n.event_date < v_today then
    raise exception 'The event date cannot be in the past';
  end if;
  if not n.collection_next_day and n.collection_time <= n.serve_time then
    raise exception 'Collection must be after the serving time';
  end if;

  if n.pax is distinct from v.pax then
    select * into v_pkg from public.package_menus where id = v.package_id;
    if n.pax < v.min_pax or (v_pkg.max_pax is not null and n.pax > v_pkg.max_pax)
       or (n.pax - v.min_pax) % coalesce(v_pkg.pax_step, 1) <> 0 then
      raise exception 'That number of pax is not allowed for this package';
    end if;
    if v.status = 'CONFIRMED' then
      if n.pax < v.pax then raise exception 'Pax cannot be reduced after confirmation'; end if;
      if public.catering_working_days_until(n.event_date, v_today)
           < public.catering_setting('pax_increase_min_working_days') then
        raise exception 'Pax can no longer be increased this close to the event';
      end if;
    end if;
  end if;

  if _changes ? 'selections' then
    if v.package_id is null then raise exception 'The package no longer exists, so dishes cannot be changed'; end if;
    v_pick := public.catering_pick_options(v.package_id, _changes -> 'selections');
    if not (v_pick ->> 'ok')::boolean then
      raise exception 'Dish selection is not valid: %', v_pick ->> 'reason';
    end if;
    delete from public.catering_order_selections where order_id = _order_id;
    insert into public.catering_order_selections (order_id, position, course_id, option_id, course_name,
        option_name, surcharge_per_pax_cents)
      select _order_id, e.ord::integer, (e.s ->> 'course_id')::uuid, (e.s ->> 'option_id')::uuid,
             e.s ->> 'course_name', e.s ->> 'option_name', (e.s ->> 'surcharge_per_pax_cents')::integer
      from jsonb_array_elements(v_pick -> 'selections') with ordinality as e(s, ord);
  end if;

  if (n.collection_time, n.collection_next_day) is distinct from (v.collection_time, v.collection_next_day) then
    n.setup_fee_cents := public.catering_setup_fee(n.collection_time, n.collection_next_day);
  end if;
  n.logistics_attention := n.has_direct_lift is false or n.unloading_distance in ('OVER_50M', 'UNSURE')
    or n.difficult_access or n.security_check or n.pass_exchange or n.escort_required;

  perform set_config('pu3.catering_action', 'staff_updated', true);
  update public.catering_orders set
    (pax, event_date, serve_time, collection_time, collection_next_day, event_type, venue_name, venue_address,
     postal_code, unit_number, setup_type, extra_tables_requested, extra_chairs_requested, setup_other_request,
     has_direct_lift, unloading_distance, difficult_access, security_check, pass_exchange, escort_required,
     access_notes, contact_name, contact_email, contact_mobile, onsite_contact_name, onsite_contact_mobile,
     internal_notes, company_name, corporate_needs, company_uen, billing_address, po_number, corporate_notes,
     quote_reference, signed_approval_received_at, delivery_order_signed_at, payment_due_on,
     setup_fee_cents, logistics_attention)
    = (n.pax, n.event_date, n.serve_time, n.collection_time, n.collection_next_day, n.event_type, n.venue_name,
       n.venue_address, n.postal_code, n.unit_number, n.setup_type, n.extra_tables_requested,
       n.extra_chairs_requested, n.setup_other_request, n.has_direct_lift, n.unloading_distance,
       n.difficult_access, n.security_check, n.pass_exchange, n.escort_required, n.access_notes,
       btrim(n.contact_name), n.contact_email, n.contact_mobile, n.onsite_contact_name, n.onsite_contact_mobile,
       n.internal_notes, n.company_name, n.corporate_needs, n.company_uen, n.billing_address, n.po_number,
       n.corporate_notes, n.quote_reference, n.signed_approval_received_at, n.delivery_order_signed_at,
       n.payment_due_on, n.setup_fee_cents, n.logistics_attention)
    where id = _order_id;
  perform public.catering_log(_order_id, 'staff_update_reason', jsonb_build_object(
    'reason', btrim(_reason), 'fields', (select jsonb_agg(k) from jsonb_object_keys(_changes) k)));
  return to_jsonb(public.catering_recalculate(_order_id));
end $$;

create function public.staff_add_catering_adjustment(
  _order_id uuid, _kind public.catering_adjustment_kind, _label text, _amount_cents integer,
  _gst_applicable boolean, _internal_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := public.catering_require_manage();
  v public.catering_orders;
begin
  select * into v from public.catering_orders where id = _order_id for update;
  if not found then raise exception 'Catering order not found'; end if;
  if v.status in ('COMPLETED', 'DECLINED', 'CANCELLED') then
    raise exception 'A closed catering order cannot be changed';
  end if;
  if nullif(btrim(coalesce(_label, '')), '') is null or nullif(btrim(coalesce(_internal_reason, '')), '') is null then
    raise exception 'A label and an internal reason are required';
  end if;
  if _amount_cents is null or _amount_cents = 0 or (_kind = 'DISCOUNT' and _amount_cents > 0)
     or (_kind in ('EXTRA_TABLES', 'EXTRA_CHAIRS', 'ACCESS_SURCHARGE') and _amount_cents < 0) then
    raise exception 'The amount is not valid for this kind of adjustment';
  end if;
  insert into public.catering_order_adjustments (order_id, kind, label, amount_cents, gst_applicable,
      internal_reason, created_by)
    values (_order_id, _kind, btrim(_label), _amount_cents, coalesce(_gst_applicable, true),
            btrim(_internal_reason), v_actor);
  perform set_config('pu3.catering_action', 'adjustment_added', true);
  return to_jsonb(public.catering_recalculate(_order_id));
end $$;

create function public.staff_void_catering_adjustment(_adjustment_id uuid, _reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := public.catering_require_manage();
  v_order uuid;
  v public.catering_orders;
begin
  if nullif(btrim(coalesce(_reason, '')), '') is null then raise exception 'A reason is required'; end if;
  select order_id into v_order from public.catering_order_adjustments where id = _adjustment_id;
  if v_order is null then raise exception 'Adjustment not found'; end if;
  select * into v from public.catering_orders where id = v_order for update;
  if v.status in ('COMPLETED', 'DECLINED', 'CANCELLED') then
    raise exception 'A closed catering order cannot be changed';
  end if;
  update public.catering_order_adjustments
    set voided_at = now(), voided_by = v_actor, void_reason = btrim(_reason)
    where id = _adjustment_id and voided_at is null;
  if not found then raise exception 'Adjustment is already voided'; end if;
  perform set_config('pu3.catering_action', 'adjustment_voided', true);
  return to_jsonb(public.catering_recalculate(v_order));
end $$;

create function public.staff_request_catering_details(_order_id uuid, _note text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := public.catering_require_manage();
begin
  if nullif(btrim(coalesce(_note, '')), '') is null then raise exception 'A note is required'; end if;
  perform public.catering_transition(_order_id, 'AWAITING_CUSTOMER', 'details_requested', _note);
  return to_jsonb(public.catering_recalculate(_order_id));
end $$;

create function public.staff_return_catering_to_review(_order_id uuid, _note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := public.catering_require_manage();
  v public.catering_orders;
begin
  select * into v from public.catering_orders where id = _order_id for update;
  if not found then raise exception 'Catering order not found'; end if;
  perform public.catering_transition(_order_id,
    case when cardinality(v.corporate_needs) > 0 then 'CORPORATE_REVIEW' else 'PENDING_REVIEW' end::public.catering_order_status,
    'returned_to_review', _note);
  update public.catering_orders set price_locked_at = null where id = _order_id;
  return to_jsonb(public.catering_recalculate(_order_id));
end $$;

-- Approval asks for the 50% deposit. Approving after the balance date flags urgency but keeps
-- the 50% structure. If the deposit is already covered, the order confirms.
create function public.staff_approve_catering_order(_order_id uuid, _note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := public.catering_require_manage();
  v public.catering_orders;
  v_today date := (now() at time zone 'Asia/Singapore')::date;
begin
  perform public.catering_transition(_order_id, 'AWAITING_DEPOSIT', 'approved', _note);
  update public.catering_orders
    set payment_terms = 'DEPOSIT_50', price_locked_at = now(),
        review_priority = case when v_today > balance_due_on then 'URGENT' else review_priority end,
        review_reasons = case when v_today > balance_due_on and not ('BALANCE_DUE_DATE_PASSED' = any (review_reasons))
                              then review_reasons || 'BALANCE_DUE_DATE_PASSED'::text else review_reasons end
    where id = _order_id;
  v := public.catering_recalculate(_order_id);
  if v.paid_cents > 0 and v.paid_cents >= v.deposit_due_cents then
    perform public.catering_transition(_order_id, 'CONFIRMED', 'confirmed_by_deposit');
    v := public.catering_recalculate(_order_id);
  end if;
  return to_jsonb(v);
end $$;

create function public.staff_record_catering_invoice(_order_id uuid, _invoice_number text, _invoice_total_cents integer)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := public.catering_require_manage();
  v public.catering_orders;
begin
  if nullif(btrim(coalesce(_invoice_number, '')), '') is null or _invoice_total_cents is null or _invoice_total_cents < 0 then
    raise exception 'An invoice number and total are required';
  end if;
  select * into v from public.catering_orders where id = _order_id for update;
  if not found then raise exception 'Catering order not found'; end if;
  if v.status = 'DECLINED' then raise exception 'A declined catering order cannot be invoiced'; end if;
  perform set_config('pu3.catering_action',
    case when v.invoice_recorded_at is null then 'invoice_recorded' else 'invoice_updated' end, true);
  update public.catering_orders
    set xero_invoice_number = btrim(_invoice_number), xero_invoice_total_cents = _invoice_total_cents,
        invoice_recorded_at = now(), invoice_needs_update = false
    where id = _order_id;
  return to_jsonb(public.catering_recalculate(_order_id));
end $$;

-- Corporate credit terms: confirms without a deposit once signed approval is in.
create function public.staff_confirm_corporate_catering(
  _order_id uuid, _payment_due_on date, _signed_approval_received_at timestamptz default null, _note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := public.catering_require_manage();
  v public.catering_orders;
begin
  select * into v from public.catering_orders where id = _order_id for update;
  if not found then raise exception 'Catering order not found'; end if;
  if cardinality(v.corporate_needs) = 0 then
    raise exception 'Only a corporate request can be confirmed on credit terms';
  end if;
  if _payment_due_on is null then raise exception 'A payment due date is required'; end if;
  perform public.catering_transition(_order_id, 'CONFIRMED', 'corporate_confirmed', _note);
  update public.catering_orders
    set payment_terms = 'CREDIT_TERMS', payment_due_on = _payment_due_on,
        signed_approval_received_at = coalesce(_signed_approval_received_at, signed_approval_received_at, now()),
        price_locked_at = coalesce(price_locked_at, now())
    where id = _order_id;
  return to_jsonb(public.catering_recalculate(_order_id));
end $$;

-- Staff enter the full amount received so far (from Xero / bank records), not a single payment.
create function public.staff_reconcile_catering_paid_total(
  _order_id uuid, _paid_cents integer, _method text default null, _reference text default null, _note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := public.catering_require_manage();
  v public.catering_orders;
begin
  if _paid_cents is null or _paid_cents < 0 then raise exception 'The amount received is not valid'; end if;
  select * into v from public.catering_orders where id = _order_id for update;
  if not found then raise exception 'Catering order not found'; end if;
  if v.status in ('PENDING_REVIEW', 'CORPORATE_REVIEW', 'AWAITING_CUSTOMER', 'DECLINED') then
    raise exception 'Payment can be recorded only after the order is approved';
  end if;
  perform set_config('pu3.catering_action', 'payment_reconciled', true);
  update public.catering_orders
    set paid_cents = _paid_cents, payment_last_reconciled_at = now(),
        payment_last_method = nullif(btrim(coalesce(_method, '')), ''),
        payment_last_reference = nullif(btrim(coalesce(_reference, '')), ''),
        payment_last_note = nullif(btrim(coalesce(_note, '')), '')
    where id = _order_id;
  v := public.catering_recalculate(_order_id);
  if v.status = 'AWAITING_DEPOSIT' and v.paid_cents > 0 and v.paid_cents >= v.deposit_due_cents then
    perform public.catering_transition(_order_id, 'CONFIRMED', 'confirmed_by_deposit');
    v := public.catering_recalculate(_order_id);
  end if;
  return to_jsonb(v);
end $$;

create function public.staff_complete_catering_order(
  _order_id uuid, _delivery_order_signed_at timestamptz default null, _note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := public.catering_require_manage();
  v public.catering_orders;
begin
  select * into v from public.catering_orders where id = _order_id for update;
  if not found then raise exception 'Catering order not found'; end if;
  if v.event_date > (now() at time zone 'Asia/Singapore')::date then
    raise exception 'A catering order cannot be completed before its event date';
  end if;
  perform public.catering_transition(_order_id, 'COMPLETED', 'completed', _note);
  update public.catering_orders
    set delivery_order_signed_at = coalesce(_delivery_order_signed_at, delivery_order_signed_at)
    where id = _order_id;
  return to_jsonb(public.catering_recalculate(_order_id));
end $$;

create function public.staff_decline_catering_order(_order_id uuid, _reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := public.catering_require_manage();
begin
  if nullif(btrim(coalesce(_reason, '')), '') is null then raise exception 'A reason is required'; end if;
  perform public.catering_transition(_order_id, 'DECLINED', 'declined', _reason);
  update public.catering_orders set decline_reason = btrim(_reason) where id = _order_id;
  return to_jsonb(public.catering_recalculate(_order_id));
end $$;

create function public.staff_cancel_catering_order(_order_id uuid, _reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := public.catering_require_manage();
begin
  if nullif(btrim(coalesce(_reason, '')), '') is null then raise exception 'A reason is required'; end if;
  return to_jsonb(public.catering_cancel(_order_id, false, _reason, 'cancelled_by_staff'));
end $$;

-- ===== Who may call what =====
revoke execute on function public.catering_orders_audit() from public, anon, authenticated;
revoke execute on function public.catering_setting(text) from public, anon, authenticated;
revoke execute on function public.catering_log(uuid, text, jsonb) from public, anon, authenticated;
revoke execute on function public.catering_reference_new() from public, anon, authenticated;
revoke execute on function public.catering_working_days_until(date, date) from public, anon, authenticated;
revoke execute on function public.catering_setup_fee(time, boolean) from public, anon, authenticated;
revoke execute on function public.catering_totals(bigint, bigint, bigint, bigint, integer, integer) from public, anon, authenticated;
revoke execute on function public.catering_pick_options(uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.catering_evaluate(jsonb, uuid, timestamptz) from public, anon, authenticated;
revoke execute on function public.catering_order_customer_view(public.catering_orders) from public, anon, authenticated;
revoke execute on function public.catering_recalculate(uuid) from public, anon, authenticated;
revoke execute on function public.catering_transition(uuid, public.catering_order_status, text, text) from public, anon, authenticated;
revoke execute on function public.catering_require_manage() from public, anon, authenticated;
revoke execute on function public.catering_cancel(uuid, boolean, text, text) from public, anon, authenticated;

revoke execute on function public.get_catering_packages() from public;
revoke execute on function public.quote_catering_order(jsonb) from public;
revoke execute on function public.create_catering_order(jsonb, uuid) from public;
revoke execute on function public.lookup_catering_order(text, text, text) from public;
revoke execute on function public.customer_cancel_catering_order(text, text, text, text) from public;
grant execute on function public.get_catering_packages() to anon, authenticated, service_role;
grant execute on function public.quote_catering_order(jsonb) to anon, authenticated, service_role;
grant execute on function public.create_catering_order(jsonb, uuid) to anon, authenticated, service_role;
grant execute on function public.lookup_catering_order(text, text, text) to anon, authenticated, service_role;
grant execute on function public.customer_cancel_catering_order(text, text, text, text) to anon, authenticated, service_role;

revoke execute on function public.get_my_catering_orders() from public, anon;
revoke execute on function public.staff_update_catering_order(uuid, jsonb, text) from public, anon;
revoke execute on function public.staff_add_catering_adjustment(uuid, public.catering_adjustment_kind, text, integer, boolean, text) from public, anon;
revoke execute on function public.staff_void_catering_adjustment(uuid, text) from public, anon;
revoke execute on function public.staff_request_catering_details(uuid, text) from public, anon;
revoke execute on function public.staff_return_catering_to_review(uuid, text) from public, anon;
revoke execute on function public.staff_approve_catering_order(uuid, text) from public, anon;
revoke execute on function public.staff_record_catering_invoice(uuid, text, integer) from public, anon;
revoke execute on function public.staff_confirm_corporate_catering(uuid, date, timestamptz, text) from public, anon;
revoke execute on function public.staff_reconcile_catering_paid_total(uuid, integer, text, text, text) from public, anon;
revoke execute on function public.staff_complete_catering_order(uuid, timestamptz, text) from public, anon;
revoke execute on function public.staff_decline_catering_order(uuid, text) from public, anon;
revoke execute on function public.staff_cancel_catering_order(uuid, text) from public, anon;
grant execute on function public.get_my_catering_orders() to authenticated, service_role;
grant execute on function public.staff_update_catering_order(uuid, jsonb, text) to authenticated, service_role;
grant execute on function public.staff_add_catering_adjustment(uuid, public.catering_adjustment_kind, text, integer, boolean, text) to authenticated, service_role;
grant execute on function public.staff_void_catering_adjustment(uuid, text) to authenticated, service_role;
grant execute on function public.staff_request_catering_details(uuid, text) to authenticated, service_role;
grant execute on function public.staff_return_catering_to_review(uuid, text) to authenticated, service_role;
grant execute on function public.staff_approve_catering_order(uuid, text) to authenticated, service_role;
grant execute on function public.staff_record_catering_invoice(uuid, text, integer) to authenticated, service_role;
grant execute on function public.staff_confirm_corporate_catering(uuid, date, timestamptz, text) to authenticated, service_role;
grant execute on function public.staff_reconcile_catering_paid_total(uuid, integer, text, text, text) to authenticated, service_role;
grant execute on function public.staff_complete_catering_order(uuid, timestamptz, text) to authenticated, service_role;
grant execute on function public.staff_decline_catering_order(uuid, text) to authenticated, service_role;
grant execute on function public.staff_cancel_catering_order(uuid, text) to authenticated, service_role;
