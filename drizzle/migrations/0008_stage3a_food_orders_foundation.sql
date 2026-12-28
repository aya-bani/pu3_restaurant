-- ===== Stage 3A: Delivery + Takeaway foundation (additive; no existing object is modified) =====

create type public.food_order_type as enum ('DELIVERY', 'TAKEAWAY');
create type public.food_order_status as enum (
  'DRAFT', 'PENDING_REVIEW', 'AWAITING_PAYMENT', 'PAID', 'CONFIRMED', 'PREPARING', 'READY',
  'OUT_FOR_DELIVERY', 'COMPLETED', 'CANCELLED', 'PAYMENT_FAILED');
create type public.food_order_payment_status as enum (
  'NOT_REQUESTED', 'AWAITING_PAYMENT', 'PAID', 'FAILED', 'REFUNDED');
create type public.food_order_review_status as enum ('NOT_REQUIRED', 'PENDING', 'APPROVED', 'REJECTED');
create type public.food_order_cancellation_outcome as enum (
  'NOT_APPLICABLE', 'REFUND_ELIGIBLE', 'CREDIT_NOTE_PREFERRED');
create type public.delivery_charge_reason as enum (
  'RESTRICTED_LOCATION', 'WRONG_ADDRESS', 'REDIRECT', 'UNDISCLOSED_ACCESS_RESTRICTION',
  'PASS_SECURITY_REQUIREMENT', 'NO_LIFT_DIFFICULT_ACCESS', 'OTHER');
create type public.delivery_date_flag_type as enum ('PUBLIC_HOLIDAY', 'EVE_OF_PUBLIC_HOLIDAY');
create type public.restricted_location_match as enum (
  'POSTCODE', 'POSTCODE_PREFIX', 'POSTCODE_RANGE', 'BUILDING_NAME', 'KEYWORD');

-- ===== Maintained configuration =====
create table public.menu_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 120),
  description text check (description is null or length(description) <= 1000),
  display_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.menu_items (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.menu_categories(id),
  name text not null check (length(btrim(name)) between 1 and 160),
  description text check (description is null or length(description) <= 2000),
  base_price_cents integer not null check (base_price_cents >= 0),
  gst_applicable boolean not null default true,
  is_active boolean not null default true,
  is_available boolean not null default true,
  display_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index menu_items_category_id_idx on public.menu_items (category_id, display_order);

create table public.menu_modifier_groups (
  id uuid primary key default gen_random_uuid(),
  menu_item_id uuid not null references public.menu_items(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 120),
  min_select integer not null default 0 check (min_select >= 0),
  max_select integer not null default 1 check (max_select >= 1),
  display_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint menu_modifier_groups_select_range check (max_select >= min_select)
);
create index menu_modifier_groups_item_idx on public.menu_modifier_groups (menu_item_id);

create table public.menu_modifier_options (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.menu_modifier_groups(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 120),
  price_delta_cents integer not null default 0,
  display_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index menu_modifier_options_group_idx on public.menu_modifier_options (group_id);

-- Fees, GST rate and ordering limits are rows here so they can change without code changes.
create table public.food_order_settings (
  id uuid primary key default gen_random_uuid(),
  key text not null unique check (key ~ '^[a-z][a-z0-9_]*$'),
  value_int integer not null check (value_int >= 0),
  description text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.delivery_windows (
  id uuid primary key default gen_random_uuid(),
  start_time time not null,
  end_time time not null,
  excluded_isodow smallint[] not null default '{}',  -- 1 = Monday ... 5 = Friday ... 7 = Sunday
  display_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint delivery_windows_time_order check (end_time > start_time),
  constraint delivery_windows_unique unique (start_time, end_time)
);

-- Only dates flagged here count as a public holiday or its eve; no flag = normal day.
create table public.delivery_date_flags (
  id uuid primary key default gen_random_uuid(),
  flag_date date not null unique,
  flag_type public.delivery_date_flag_type not null,
  note text check (note is null or length(note) <= 300),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.delivery_restricted_locations (
  id uuid primary key default gen_random_uuid(),
  match_type public.restricted_location_match not null,
  match_value text not null,
  range_end text,
  category text check (category is null or length(category) <= 120),
  reason text not null check (length(btrim(reason)) between 1 and 500),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint delivery_restricted_locations_value check (
    case match_type
      when 'POSTCODE' then match_value ~ '^[0-9]{6}$' and range_end is null
      when 'POSTCODE_PREFIX' then match_value ~ '^[0-9]{2,5}$' and range_end is null
      when 'POSTCODE_RANGE' then match_value ~ '^[0-9]{6}$' and range_end ~ '^[0-9]{6}$' and range_end >= match_value
      else length(btrim(match_value)) between 3 and 200 and match_value = btrim(match_value) and range_end is null
    end)
);
create index delivery_restricted_locations_active_idx on public.delivery_restricted_locations (match_type) where is_active;

do $$
declare t text;
begin
  foreach t in array array['menu_categories', 'menu_items', 'menu_modifier_groups', 'menu_modifier_options',
                           'food_order_settings', 'delivery_windows', 'delivery_date_flags',
                           'delivery_restricted_locations'] loop
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('alter table public.%I enable row level security', t);
    execute format($p$create policy "Order and settings staff can view" on public.%I for select to authenticated
      using ((select public.has_permission((select auth.uid()), 'orders.read'))
          or (select public.has_permission((select auth.uid()), 'orders.manage'))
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

-- The owner's stated values (Stage 3A brief). GST rate is in basis points: 900 = 9%.
insert into public.food_order_settings (key, value_int, description) values
  ('gst_rate_bp', 900, 'GST rate in basis points (900 = 9%)'),
  ('delivery_fee_standard_cents', 1200, 'Standard delivery fee before GST'),
  ('delivery_fee_specific_time_cents', 1900, 'Specific-time delivery fee before GST'),
  ('delivery_fee_holiday_surcharge_cents', 200, 'Added to the delivery fee on a public holiday or its eve'),
  ('max_advance_days', 60, 'How many days ahead an order may be placed'),
  ('same_day_cutoff_morning_minutes', 540, 'Same-day morning fulfilment: order before this many minutes after midnight (540 = 9:00 AM)'),
  ('same_day_cutoff_afternoon_minutes', 840, 'Same-day afternoon/evening fulfilment: order before this (840 = 2:00 PM)'),
  ('morning_ends_minutes', 720, 'Fulfilment before this counts as morning (720 = 12:00 PM)'),
  ('takeaway_time_step_minutes', 15, 'Pickup times must fall on this step'),
  ('cancellation_refund_notice_hours', 24, 'Cancelling more than this many hours ahead is refund eligible');

insert into public.delivery_windows (start_time, end_time, excluded_isodow, display_order) values
  ('11:00', '12:00', '{}', 1),
  ('12:00', '13:00', '{5}', 2),
  ('13:00', '14:00', '{5}', 3),
  ('16:00', '17:00', '{}', 4),
  ('17:00', '18:00', '{}', 5),
  ('18:00', '19:00', '{}', 6);

-- ===== Orders =====
create table public.food_orders (
  id uuid primary key default gen_random_uuid(),
  order_reference text not null unique check (order_reference ~ '^PU3[DT]-[A-Z2-9]{8}$'),
  order_type public.food_order_type not null,
  status public.food_order_status not null,
  review_reason text check (review_reason is null or review_reason in ('DELIVERY_QUOTE_REQUIRED', 'SPECIFIC_TIME_REQUEST')),
  customer_id uuid references public.customers(id),
  guest_name text not null check (length(btrim(guest_name)) between 1 and 100),
  guest_email text not null check (length(guest_email) between 3 and 255),
  guest_mobile text not null check (length(guest_mobile) between 8 and 20),
  fulfilment_date date not null,
  fulfilment_time time not null,
  subtotal_cents integer not null check (subtotal_cents >= 0),
  delivery_fee_cents integer not null default 0 check (delivery_fee_cents >= 0),
  extra_delivery_fee_cents integer not null default 0 check (extra_delivery_fee_cents >= 0),
  gst_rate_bp integer not null check (gst_rate_bp >= 0),
  gst_cents integer not null check (gst_cents >= 0),
  total_cents integer not null check (total_cents >= 0),
  payment_status public.food_order_payment_status not null default 'NOT_REQUESTED',
  payment_requested_at timestamptz,
  payment_provider text check (payment_provider is null or length(payment_provider) <= 40),
  payment_reference text unique check (payment_reference is null or length(payment_reference) <= 255),
  paid_amount_cents integer check (paid_amount_cents is null or paid_amount_cents >= 0),
  paid_at timestamptz,
  customer_notes text check (customer_notes is null or length(customer_notes) <= 1000),
  internal_notes text,
  created_by uuid,
  client_request_id uuid unique,
  cancelled_at timestamptz,
  cancelled_by uuid,
  cancelled_by_customer boolean not null default false,
  cancellation_reason text check (cancellation_reason is null or length(cancellation_reason) <= 1000),
  cancellation_financial_outcome public.food_order_cancellation_outcome,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint food_orders_total_adds_up check (
    total_cents = subtotal_cents + delivery_fee_cents + extra_delivery_fee_cents + gst_cents),
  constraint food_orders_takeaway_no_delivery_fee check (
    order_type = 'DELIVERY' or (delivery_fee_cents = 0 and extra_delivery_fee_cents = 0))
);
create index food_orders_customer_id_idx on public.food_orders (customer_id, created_at desc);
create index food_orders_fulfilment_idx on public.food_orders (fulfilment_date, fulfilment_time);
create index food_orders_status_idx on public.food_orders (status);

create table public.food_order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.food_orders(id) on delete cascade,
  position integer not null,
  menu_item_id uuid references public.menu_items(id) on delete set null,
  item_name text not null,
  category_name text not null,
  unit_price_cents integer not null check (unit_price_cents >= 0),
  modifiers jsonb not null default '[]'::jsonb,
  modifiers_total_cents integer not null default 0,
  quantity integer not null check (quantity between 1 and 99),
  gst_applicable boolean not null,
  line_total_cents integer not null check (line_total_cents >= 0),
  notes text check (notes is null or length(notes) <= 300),
  created_at timestamptz not null default now(),
  constraint food_order_items_line_adds_up check (
    line_total_cents = (unit_price_cents + modifiers_total_cents) * quantity)
);
create index food_order_items_order_idx on public.food_order_items (order_id, position);
create index food_order_items_menu_item_idx on public.food_order_items (menu_item_id);

create table public.food_order_delivery_details (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.food_orders(id) on delete cascade,
  delivery_address text not null check (length(btrim(delivery_address)) between 5 and 300),
  postal_code text not null check (postal_code ~ '^[0-9]{6}$'),
  unit_number text check (unit_number is null or length(unit_number) <= 30),
  delivery_instructions text check (delivery_instructions is null or length(delivery_instructions) <= 500),
  saved_address_id uuid,
  delivery_window_id uuid references public.delivery_windows(id) on delete set null,
  window_start time,
  window_end time,
  is_specific_time boolean not null default false,
  requested_time time,
  date_flag public.delivery_date_flag_type,
  base_delivery_fee_cents integer not null check (base_delivery_fee_cents >= 0),
  fee_breakdown jsonb not null,
  specific_time_status public.food_order_review_status not null default 'NOT_REQUIRED',
  specific_time_reviewed_by uuid,
  specific_time_reviewed_at timestamptz,
  specific_time_note text,
  restricted_status public.food_order_review_status not null default 'NOT_REQUIRED',
  restricted_rule_id uuid references public.delivery_restricted_locations(id) on delete set null,
  restricted_reason text,
  restricted_fee_cents integer check (restricted_fee_cents is null or restricted_fee_cents >= 0),
  restricted_confirmed_by uuid,
  restricted_confirmed_at timestamptz,
  restricted_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint food_order_delivery_slot check (
    (is_specific_time and requested_time is not null and window_start is null and window_end is null)
    or (not is_specific_time and requested_time is null and window_start is not null and window_end is not null))
);
create index food_order_delivery_details_window_idx on public.food_order_delivery_details (delivery_window_id);
create index food_order_delivery_details_rule_idx on public.food_order_delivery_details (restricted_rule_id);

-- Actual extra delivery costs recorded by staff. included_in_total = false means it was
-- recorded after payment and is not collected by anything yet.
create table public.food_order_delivery_charges (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.food_orders(id) on delete cascade,
  reason public.delivery_charge_reason not null,
  amount_cents integer not null check (amount_cents > 0),
  note text check (note is null or length(note) <= 500),
  included_in_total boolean not null,
  recorded_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index food_order_delivery_charges_order_idx on public.food_order_delivery_charges (order_id);

create table public.food_order_status_history (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.food_orders(id) on delete cascade,
  from_status public.food_order_status,
  to_status public.food_order_status not null,
  action text not null,
  actor_user_id uuid,
  note text,
  created_at timestamptz not null default now()
);
create index food_order_status_history_order_idx on public.food_order_status_history (order_id, created_at);

-- Staff read these tables; customers and guests never do. All writes go through functions.
do $$
declare t text;
begin
  foreach t in array array['food_orders', 'food_order_items', 'food_order_delivery_details',
                           'food_order_delivery_charges', 'food_order_status_history'] loop
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('alter table public.%I enable row level security', t);
    execute format($p$create policy "Order staff can view" on public.%I for select to authenticated
      using ((select public.has_permission((select auth.uid()), 'orders.read'))
          or (select public.has_permission((select auth.uid()), 'orders.manage')))$p$, t);
  end loop;
end $$;

create trigger food_orders_set_updated_at before update on public.food_orders
  for each row execute function public.set_updated_at();
create trigger food_order_delivery_details_set_updated_at before update on public.food_order_delivery_details
  for each row execute function public.set_updated_at();
create trigger food_order_delivery_charges_set_updated_at before update on public.food_order_delivery_charges
  for each row execute function public.set_updated_at();
create trigger food_order_items_audit after insert or update or delete on public.food_order_items
  for each row execute function public.audit_row_change();
create trigger food_order_delivery_details_audit after insert or update or delete on public.food_order_delivery_details
  for each row execute function public.audit_row_change();
create trigger food_order_delivery_charges_audit after insert or update or delete on public.food_order_delivery_charges
  for each row execute function public.audit_row_change();

-- Order audit entries carry the action that caused the change.
create function public.food_orders_audit()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_before jsonb;
  v_after jsonb;
  v_action text := nullif(current_setting('pu3.food_order_action', true), '');
begin
  if tg_op <> 'INSERT' then v_before := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then v_after := to_jsonb(new); end if;
  if tg_op = 'UPDATE' and (v_before - 'updated_at') = (v_after - 'updated_at') then
    return null;
  end if;
  insert into public.audit_log (actor_user_id, action, entity_type, entity_id, before_data, after_data)
  values (auth.uid(),
    'food_orders.' || coalesce(v_action,
      case tg_op when 'INSERT' then 'created' when 'UPDATE' then 'updated' else 'deleted' end),
    'food_orders', coalesce(v_after ->> 'id', v_before ->> 'id'), v_before, v_after);
  return null;
end $$;
create trigger food_orders_audit after insert or update or delete on public.food_orders
  for each row execute function public.food_orders_audit();

-- ===== Internal helpers (not callable from the app) =====
create function public.food_order_setting(_key text)
returns integer language plpgsql stable security definer set search_path = public as $$
declare v integer;
begin
  select value_int into v from public.food_order_settings where key = _key;
  if v is null then raise exception 'Missing order setting %', _key; end if;
  return v;
end $$;

create function public.food_order_log(_order_id uuid, _action text, _data jsonb)
returns void language sql security definer set search_path = public as $$
  insert into public.audit_log (actor_user_id, action, entity_type, entity_id, before_data, after_data)
  values (auth.uid(), 'food_orders.' || _action, 'food_orders', _order_id::text, null, _data)
$$;

create function public.food_order_reference_new(_type public.food_order_type)
returns text language plpgsql volatile security definer set search_path = public as $$
declare
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_bytes bytea;
  v_ref text;
begin
  loop
    v_bytes := uuid_send(gen_random_uuid());
    v_ref := case _type when 'DELIVERY' then 'PU3D-' else 'PU3T-' end;
    for i in 0..5 loop
      v_ref := v_ref || substr(v_alphabet, (get_byte(v_bytes, i) % 32) + 1, 1);
    end loop;
    v_ref := v_ref || substr(v_alphabet, (get_byte(v_bytes, 10) % 32) + 1, 1)
                   || substr(v_alphabet, (get_byte(v_bytes, 11) % 32) + 1, 1);
    exit when not exists (select 1 from public.food_orders where order_reference = v_ref);
  end loop;
  return v_ref;
end $$;

-- One place decides dates, cutoffs, windows, fees, restricted locations, GST and totals.
-- _public = true applies the online checkout cutoffs. _uid is the signed-in customer (for a
-- saved address). _now exists so the rules can be checked at a chosen time.
-- Anything in _order that looks like a price, fee or total is ignored.
create function public.food_order_evaluate(_order jsonb, _uid uuid, _public boolean, _now timestamptz default now())
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_sg timestamp := _now at time zone 'Asia/Singapore';
  v_today date := (_now at time zone 'Asia/Singapore')::date;
  v_now_min integer;
  v_type public.food_order_type;
  v_date date;
  v_time time;
  v_specific boolean := false;
  v_win public.delivery_windows;
  v_addr public.customer_addresses;
  v_saved uuid;
  v_address text; v_postal text; v_unit text; v_instr text;
  v_flag public.delivery_date_flag_type;
  v_rule public.delivery_restricted_locations;
  v_hay text;
  v_fee integer := 0;
  v_surcharge integer := 0;
  v_breakdown jsonb := '{}'::jsonb;
  v_gst_bp integer := public.food_order_setting('gst_rate_bp');
  v_step integer := public.food_order_setting('takeaway_time_step_minutes');
  v_cutoff integer;
  v_items jsonb;
  v_item jsonb;
  v_mi record;
  v_qty integer;
  v_opt_ids uuid[];
  v_opts jsonb;
  v_opt_total integer;
  v_n integer;
  v_line integer;
  v_lines jsonb := '[]'::jsonb;
  v_subtotal bigint := 0;
  v_taxable bigint := 0;
  v_gst integer;
  v_status public.food_order_status;
  v_reason text;
begin
  if _order is null or jsonb_typeof(_order) <> 'object' then
    return jsonb_build_object('ok', false, 'reason', 'invalid_request');
  end if;
  v_type := (_order ->> 'order_type')::public.food_order_type;
  v_date := (_order ->> 'fulfilment_date')::date;
  if v_type is null or v_date is null then
    return jsonb_build_object('ok', false, 'reason', 'invalid_request');
  end if;

  -- ----- when -----
  if v_type = 'TAKEAWAY' then
    v_time := (_order ->> 'pickup_time')::time;
    if v_time is null then return jsonb_build_object('ok', false, 'reason', 'pickup_time_required'); end if;
    if extract(second from v_time) <> 0
       or (extract(hour from v_time)::integer * 60 + extract(minute from v_time)::integer) % v_step <> 0 then
      return jsonb_build_object('ok', false, 'reason', 'invalid_pickup_time');
    end if;
  else
    if nullif(_order ->> 'specific_time', '') is not null then
      if nullif(_order ->> 'delivery_window_id', '') is not null then
        return jsonb_build_object('ok', false, 'reason', 'invalid_request');
      end if;
      v_specific := true;
      v_time := date_trunc('minute', (_order ->> 'specific_time')::time);
    else
      if nullif(_order ->> 'delivery_window_id', '') is null then
        return jsonb_build_object('ok', false, 'reason', 'delivery_time_required');
      end if;
      select * into v_win from public.delivery_windows
        where id = (_order ->> 'delivery_window_id')::uuid and is_active;
      if not found then return jsonb_build_object('ok', false, 'reason', 'invalid_delivery_window'); end if;
      if extract(isodow from v_date)::smallint = any (v_win.excluded_isodow) then
        return jsonb_build_object('ok', false, 'reason', 'delivery_window_unavailable');
      end if;
      v_time := v_win.start_time;
    end if;
  end if;

  if v_date < v_today then return jsonb_build_object('ok', false, 'reason', 'date_in_past'); end if;
  if v_date > v_today + public.food_order_setting('max_advance_days') then
    return jsonb_build_object('ok', false, 'reason', 'too_far_ahead');
  end if;
  if _public and v_date = v_today then
    v_now_min := extract(hour from v_sg)::integer * 60 + extract(minute from v_sg)::integer;
    v_cutoff := case
      when extract(hour from v_time)::integer * 60 + extract(minute from v_time)::integer
           < public.food_order_setting('morning_ends_minutes')
        then public.food_order_setting('same_day_cutoff_morning_minutes')
      else public.food_order_setting('same_day_cutoff_afternoon_minutes') end;
    if v_now_min >= v_cutoff then
      return jsonb_build_object('ok', false, 'reason', 'same_day_cutoff_passed');
    end if;
    if v_time <= v_sg::time then
      return jsonb_build_object('ok', false, 'reason', 'time_in_past');
    end if;
  end if;

  -- ----- where (delivery only) -----
  if v_type = 'DELIVERY' then
    v_saved := nullif(_order ->> 'saved_address_id', '')::uuid;
    if v_saved is not null then
      select a.* into v_addr from public.customer_addresses a
        where a.id = v_saved and _uid is not null
          and a.customer_id in (select ca.customer_id from public.customer_accounts ca where ca.user_id = _uid);
      if not found then return jsonb_build_object('ok', false, 'reason', 'invalid_address'); end if;
      v_address := v_addr.address; v_postal := v_addr.postal_code; v_unit := v_addr.unit_number;
      v_instr := coalesce(nullif(btrim(_order ->> 'delivery_instructions'), ''), v_addr.delivery_instructions);
    else
      v_address := _order ->> 'delivery_address'; v_postal := _order ->> 'postal_code';
      v_unit := _order ->> 'unit_number'; v_instr := _order ->> 'delivery_instructions';
    end if;
    v_address := btrim(coalesce(v_address, ''));
    v_postal := regexp_replace(coalesce(v_postal, ''), '[^0-9]', '', 'g');
    v_unit := nullif(btrim(coalesce(v_unit, '')), '');
    v_instr := nullif(btrim(coalesce(v_instr, '')), '');
    if length(v_address) not between 5 and 300 or v_postal !~ '^[0-9]{6}$'
       or length(coalesce(v_unit, '')) > 30 or length(coalesce(v_instr, '')) > 500 then
      return jsonb_build_object('ok', false, 'reason', 'invalid_address');
    end if;

    select f.flag_type into v_flag from public.delivery_date_flags f
      where f.flag_date = v_date and f.is_active;
    v_fee := case when v_specific then public.food_order_setting('delivery_fee_specific_time_cents')
                  else public.food_order_setting('delivery_fee_standard_cents') end;
    if v_flag is not null then
      v_surcharge := public.food_order_setting('delivery_fee_holiday_surcharge_cents');
    end if;
    v_breakdown := jsonb_build_object(
      'base_cents', v_fee, 'basis', case when v_specific then 'SPECIFIC_TIME' else 'STANDARD' end,
      'holiday_surcharge_cents', v_surcharge, 'date_flag', v_flag);
    v_fee := v_fee + v_surcharge;

    -- Restricted locations: checked on every order, saved address or not.
    v_hay := lower(regexp_replace(v_address || ' ' || coalesce(v_unit, '') || ' ' || coalesce(v_instr, ''), '\s+', ' ', 'g'));
    select l.* into v_rule from public.delivery_restricted_locations l
      where l.is_active and (
        (l.match_type = 'POSTCODE' and v_postal = l.match_value)
        or (l.match_type = 'POSTCODE_PREFIX' and left(v_postal, length(l.match_value)) = l.match_value)
        or (l.match_type = 'POSTCODE_RANGE' and v_postal between l.match_value and l.range_end)
        or (l.match_type in ('BUILDING_NAME', 'KEYWORD')
            and position(lower(regexp_replace(l.match_value, '\s+', ' ', 'g')) in v_hay) > 0))
      order by l.created_at, l.id limit 1;
  end if;

  -- ----- what -----
  v_items := _order -> 'items';
  if v_items is null or jsonb_typeof(v_items) <> 'array'
     or jsonb_array_length(v_items) not between 1 and 50 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_items');
  end if;
  for v_item in select * from jsonb_array_elements(v_items) loop
    v_qty := (v_item ->> 'quantity')::integer;
    if v_qty is null or v_qty not between 1 and 99 or length(coalesce(v_item ->> 'notes', '')) > 300 then
      return jsonb_build_object('ok', false, 'reason', 'invalid_items');
    end if;
    select mi.id, mi.name, mi.base_price_cents, mi.gst_applicable, c.name as category_name into v_mi
      from public.menu_items mi join public.menu_categories c on c.id = mi.category_id
      where mi.id = (v_item ->> 'menu_item_id')::uuid and mi.is_active and mi.is_available and c.is_active;
    if not found then return jsonb_build_object('ok', false, 'reason', 'item_unavailable'); end if;

    v_opt_ids := coalesce(array(
      select distinct e::uuid from jsonb_array_elements_text(coalesce(v_item -> 'option_ids', '[]'::jsonb)) e), '{}');
    select count(*)::integer, coalesce(sum(o.price_delta_cents), 0)::integer,
           coalesce(jsonb_agg(jsonb_build_object('option_id', o.id, 'group', g.name, 'name', o.name,
                                                'price_delta_cents', o.price_delta_cents)
                              order by g.display_order, o.display_order, o.name), '[]'::jsonb)
      into v_n, v_opt_total, v_opts
      from public.menu_modifier_options o join public.menu_modifier_groups g on g.id = o.group_id
      where o.id = any (v_opt_ids) and o.is_active and g.is_active and g.menu_item_id = v_mi.id;
    if v_n <> cardinality(v_opt_ids)
       or v_mi.base_price_cents + v_opt_total < 0
       or exists (
         select 1 from public.menu_modifier_groups g
         where g.menu_item_id = v_mi.id and g.is_active
           and (select count(*) from public.menu_modifier_options o
                where o.group_id = g.id and o.id = any (v_opt_ids)) not between g.min_select and g.max_select) then
      return jsonb_build_object('ok', false, 'reason', 'invalid_item_options');
    end if;

    v_line := (v_mi.base_price_cents + v_opt_total) * v_qty;
    v_subtotal := v_subtotal + v_line;
    if v_mi.gst_applicable then v_taxable := v_taxable + v_line; end if;
    v_lines := v_lines || jsonb_build_object(
      'menu_item_id', v_mi.id, 'item_name', v_mi.name, 'category_name', v_mi.category_name,
      'unit_price_cents', v_mi.base_price_cents, 'modifiers', v_opts, 'modifiers_total_cents', v_opt_total,
      'quantity', v_qty, 'gst_applicable', v_mi.gst_applicable, 'line_total_cents', v_line,
      'notes', nullif(btrim(coalesce(v_item ->> 'notes', '')), ''));
  end loop;
  if v_subtotal > 100000000 then return jsonb_build_object('ok', false, 'reason', 'invalid_items'); end if;

  -- ----- totals (delivery fees carry GST) -----
  v_gst := round((v_taxable + v_fee) * v_gst_bp / 10000.0)::integer;
  if v_rule.id is not null then
    v_status := 'PENDING_REVIEW'; v_reason := 'DELIVERY_QUOTE_REQUIRED';
  elsif v_specific then
    v_status := 'PENDING_REVIEW'; v_reason := 'SPECIFIC_TIME_REQUEST';
  else
    v_status := 'AWAITING_PAYMENT';
  end if;

  return jsonb_build_object(
    'ok', true, 'order_type', v_type, 'fulfilment_date', v_date, 'fulfilment_time', to_char(v_time, 'HH24:MI'),
    'status', v_status, 'review_reason', v_reason,
    'payment_required_now', v_status = 'AWAITING_PAYMENT',
    'total_is_final', v_rule.id is null,
    'subtotal_cents', v_subtotal::integer, 'delivery_fee_cents', v_fee, 'extra_delivery_fee_cents', 0,
    'gst_rate_bp', v_gst_bp, 'gst_cents', v_gst, 'total_cents', (v_subtotal + v_fee + v_gst)::integer,
    'items', v_lines,
    'delivery', case when v_type = 'DELIVERY' then jsonb_build_object(
      'delivery_address', v_address, 'postal_code', v_postal, 'unit_number', v_unit,
      'delivery_instructions', v_instr, 'saved_address_id', v_saved,
      'delivery_window_id', v_win.id,
      'window_start', to_char(v_win.start_time, 'HH24:MI'), 'window_end', to_char(v_win.end_time, 'HH24:MI'),
      'is_specific_time', v_specific, 'requested_time', case when v_specific then to_char(v_time, 'HH24:MI') end,
      'date_flag', v_flag, 'fee_breakdown', v_breakdown,
      'restricted', v_rule.id is not null, 'restricted_rule_id', v_rule.id, 'restricted_reason', v_rule.reason) end);
exception
  when invalid_text_representation or invalid_datetime_format or datetime_field_overflow
       or invalid_parameter_value or numeric_value_out_of_range then
    return jsonb_build_object('ok', false, 'reason', 'invalid_request');
end $$;

-- What a customer or guest may see of an order (no internal notes, no staff ids).
create function public.food_order_customer_view(_o public.food_orders)
returns jsonb language sql stable set search_path = public as $$
  select jsonb_build_object(
    'order_reference', _o.order_reference, 'order_type', _o.order_type, 'status', _o.status,
    'review_reason', case when _o.status = 'PENDING_REVIEW' then _o.review_reason end,
    'fulfilment_date', _o.fulfilment_date, 'fulfilment_time', to_char(_o.fulfilment_time, 'HH24:MI'),
    'guest_name', _o.guest_name,
    'subtotal_cents', _o.subtotal_cents, 'delivery_fee_cents', _o.delivery_fee_cents,
    'extra_delivery_fee_cents', _o.extra_delivery_fee_cents, 'gst_rate_bp', _o.gst_rate_bp,
    'gst_cents', _o.gst_cents, 'total_cents', _o.total_cents,
    'total_is_final', not (_o.status = 'PENDING_REVIEW' and exists (
      select 1 from public.food_order_delivery_details d where d.order_id = _o.id and d.restricted_status = 'PENDING')),
    'payment_status', _o.payment_status,
    'payment_due', _o.status in ('AWAITING_PAYMENT', 'PAYMENT_FAILED'),
    'customer_notes', _o.customer_notes, 'created_at', _o.created_at,
    'cancelled_at', _o.cancelled_at, 'cancellation_financial_outcome', _o.cancellation_financial_outcome,
    'delivery', (select jsonb_build_object(
        'delivery_address', d.delivery_address, 'postal_code', d.postal_code, 'unit_number', d.unit_number,
        'delivery_instructions', d.delivery_instructions,
        'window_start', to_char(d.window_start, 'HH24:MI'), 'window_end', to_char(d.window_end, 'HH24:MI'),
        'is_specific_time', d.is_specific_time, 'requested_time', to_char(d.requested_time, 'HH24:MI'),
        'specific_time_status', d.specific_time_status, 'restricted_status', d.restricted_status)
      from public.food_order_delivery_details d where d.order_id = _o.id),
    'items', coalesce((select jsonb_agg(jsonb_build_object(
        'item_name', i.item_name, 'category_name', i.category_name, 'quantity', i.quantity,
        'unit_price_cents', i.unit_price_cents, 'modifiers', i.modifiers,
        'line_total_cents', i.line_total_cents, 'notes', i.notes) order by i.position)
      from public.food_order_items i where i.order_id = _o.id), '[]'::jsonb))
$$;

-- The only way an order's status changes. Records the step in the status history.
create function public.food_order_transition(
  _order_id uuid, _to public.food_order_status, _action text, _note text default null)
returns public.food_orders language plpgsql security definer set search_path = public as $$
declare
  v_old public.food_order_status;
  v_row public.food_orders;
begin
  select status into v_old from public.food_orders where id = _order_id for update;
  if not found then raise exception 'Order not found'; end if;
  perform set_config('pu3.food_order_action', _action, true);
  update public.food_orders
    set status = _to,
        payment_status = case when _to = 'AWAITING_PAYMENT' and payment_status in ('NOT_REQUESTED', 'FAILED')
                              then 'AWAITING_PAYMENT'::public.food_order_payment_status else payment_status end,
        payment_requested_at = case when _to = 'AWAITING_PAYMENT' then coalesce(payment_requested_at, now())
                                    else payment_requested_at end
    where id = _order_id returning * into v_row;
  insert into public.food_order_status_history (order_id, from_status, to_status, action, actor_user_id, note)
    values (_order_id, v_old, _to, _action, auth.uid(), nullif(btrim(coalesce(_note, '')), ''));
  return v_row;
end $$;

-- Totals always come from the stored lines, the stored fee and the recorded charges.
create function public.food_order_recalculate(_order_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_sub bigint; v_taxable bigint; v_extra bigint;
begin
  select coalesce(sum(line_total_cents), 0), coalesce(sum(line_total_cents) filter (where gst_applicable), 0)
    into v_sub, v_taxable from public.food_order_items where order_id = _order_id;
  select coalesce(sum(amount_cents), 0) into v_extra
    from public.food_order_delivery_charges where order_id = _order_id and included_in_total;
  update public.food_orders o
    set subtotal_cents = v_sub::integer,
        extra_delivery_fee_cents = v_extra::integer,
        gst_cents = round((v_taxable + o.delivery_fee_cents + v_extra) * o.gst_rate_bp / 10000.0)::integer,
        total_cents = (v_sub + o.delivery_fee_cents + v_extra
                       + round((v_taxable + o.delivery_fee_cents + v_extra) * o.gst_rate_bp / 10000.0))::integer
    where o.id = _order_id;
end $$;

create function public.food_order_cancel(
  _order_id uuid, _by_customer boolean, _reason text, _action text, _now timestamptz default now())
returns public.food_orders language plpgsql security definer set search_path = public as $$
declare
  v_row public.food_orders;
  v_outcome public.food_order_cancellation_outcome := 'NOT_APPLICABLE';
  v_at timestamptz;
begin
  select * into v_row from public.food_orders where id = _order_id for update;
  if not found then raise exception 'Order not found'; end if;
  if v_row.payment_status = 'PAID' then
    v_at := (v_row.fulfilment_date + v_row.fulfilment_time) at time zone 'Asia/Singapore';
    v_outcome := case
      when v_at - _now > make_interval(hours => public.food_order_setting('cancellation_refund_notice_hours'))
        then 'REFUND_ELIGIBLE' else 'CREDIT_NOTE_PREFERRED' end;
  end if;
  perform set_config('pu3.food_order_action', _action || '_recorded', true);
  update public.food_orders
    set cancelled_at = now(), cancelled_by = auth.uid(), cancelled_by_customer = _by_customer,
        cancellation_reason = nullif(btrim(coalesce(_reason, '')), ''),
        cancellation_financial_outcome = v_outcome
    where id = _order_id;
  return public.food_order_transition(_order_id, 'CANCELLED', _action, _reason);
end $$;

-- Creates an order. _staff_actor is null for public checkout.
create function public.food_order_place(
  _order jsonb, _request_id uuid, _public boolean, _staff_actor uuid, _now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_customer public.customers;
  v_name text; v_email text; v_mobile text;
  v_notes text := nullif(btrim(coalesce(_order ->> 'customer_notes', '')), '');
  v_eval jsonb;
  v_d jsonb;
  v_row public.food_orders;
  v_type public.food_order_type;
  v_tries integer := 0;
  v_con text;
begin
  if _order is null or jsonb_typeof(_order) <> 'object' then
    return jsonb_build_object('created', false, 'reason', 'invalid_request');
  end if;
  -- A signed-in customer is attached to the customer record they are already linked to.
  -- Nobody is linked, created or claimed here; guests stay guests.
  if _staff_actor is null and v_uid is not null then
    select c.* into v_customer from public.customer_accounts a
      join public.customers c on c.id = a.customer_id where a.user_id = v_uid;
  elsif _staff_actor is not null and nullif(_order ->> 'customer_id', '') is not null then
    begin
      select c.* into v_customer from public.customers c where c.id = (_order ->> 'customer_id')::uuid;
    exception when invalid_text_representation then
      return jsonb_build_object('created', false, 'reason', 'invalid_request');
    end;
    if v_customer.id is null then return jsonb_build_object('created', false, 'reason', 'invalid_request'); end if;
  end if;
  v_name := btrim(coalesce(nullif(btrim(_order ->> 'guest_name'), ''), v_customer.full_name, ''));
  v_email := lower(btrim(coalesce(nullif(btrim(_order ->> 'guest_email'), ''), v_customer.email, '')));
  v_mobile := public.normalise_sg_phone(coalesce(nullif(btrim(_order ->> 'guest_mobile'), ''), v_customer.phone));
  if length(v_name) not between 1 and 100
     or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 255
     or v_mobile !~ '^[3689][0-9]{7}$' or length(coalesce(v_notes, '')) > 1000 then
    return jsonb_build_object('created', false, 'reason', 'invalid_contact');
  end if;

  -- The same submission sent twice returns the first order instead of making a second.
  if _request_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('pu3:food_order:' || _request_id::text, 0));
    select * into v_row from public.food_orders where client_request_id = _request_id;
    if found then
      if v_row.guest_email = v_email and v_row.guest_mobile = v_mobile then
        return jsonb_build_object('created', false, 'duplicate', true,
                                  'order', public.food_order_customer_view(v_row));
      end if;
      return jsonb_build_object('created', false, 'reason', 'duplicate_request');
    end if;
  end if;

  v_eval := public.food_order_evaluate(_order, case when _staff_actor is null then v_uid end, _public, _now);
  if not (v_eval ->> 'ok')::boolean then
    return jsonb_build_object('created', false, 'reason', v_eval ->> 'reason');
  end if;
  v_type := (v_eval ->> 'order_type')::public.food_order_type;
  v_d := v_eval -> 'delivery';

  perform set_config('pu3.food_order_action', 'created', true);
  loop
    begin
      insert into public.food_orders (
        order_reference, order_type, status, review_reason, customer_id, guest_name, guest_email, guest_mobile,
        fulfilment_date, fulfilment_time, subtotal_cents, delivery_fee_cents, extra_delivery_fee_cents,
        gst_rate_bp, gst_cents, total_cents, payment_status, payment_requested_at,
        customer_notes, created_by, client_request_id)
      values (
        public.food_order_reference_new(v_type), v_type, (v_eval ->> 'status')::public.food_order_status,
        v_eval ->> 'review_reason', v_customer.id, v_name, v_email, v_mobile,
        (v_eval ->> 'fulfilment_date')::date, (v_eval ->> 'fulfilment_time')::time,
        (v_eval ->> 'subtotal_cents')::integer, (v_eval ->> 'delivery_fee_cents')::integer, 0,
        (v_eval ->> 'gst_rate_bp')::integer, (v_eval ->> 'gst_cents')::integer, (v_eval ->> 'total_cents')::integer,
        case when v_eval ->> 'status' = 'AWAITING_PAYMENT' then 'AWAITING_PAYMENT' else 'NOT_REQUESTED' end::public.food_order_payment_status,
        case when v_eval ->> 'status' = 'AWAITING_PAYMENT' then now() end,
        v_notes, _staff_actor, _request_id)
      returning * into v_row;
      exit;
    exception when unique_violation then
      get stacked diagnostics v_con = constraint_name;
      v_tries := v_tries + 1;
      if v_con <> 'food_orders_order_reference_key' or v_tries >= 5 then raise; end if;
    end;
  end loop;

  insert into public.food_order_items (order_id, position, menu_item_id, item_name, category_name,
      unit_price_cents, modifiers, modifiers_total_cents, quantity, gst_applicable, line_total_cents, notes)
    select v_row.id, e.ord::integer, (e.l ->> 'menu_item_id')::uuid, e.l ->> 'item_name', e.l ->> 'category_name',
           (e.l ->> 'unit_price_cents')::integer, e.l -> 'modifiers', (e.l ->> 'modifiers_total_cents')::integer,
           (e.l ->> 'quantity')::integer, (e.l ->> 'gst_applicable')::boolean,
           (e.l ->> 'line_total_cents')::integer, e.l ->> 'notes'
    from jsonb_array_elements(v_eval -> 'items') with ordinality as e(l, ord);

  if v_type = 'DELIVERY' then
    insert into public.food_order_delivery_details (order_id, delivery_address, postal_code, unit_number,
        delivery_instructions, saved_address_id, delivery_window_id, window_start, window_end,
        is_specific_time, requested_time, date_flag, base_delivery_fee_cents, fee_breakdown,
        specific_time_status, restricted_status, restricted_rule_id, restricted_reason)
      values (v_row.id, v_d ->> 'delivery_address', v_d ->> 'postal_code', v_d ->> 'unit_number',
        v_d ->> 'delivery_instructions', (v_d ->> 'saved_address_id')::uuid, (v_d ->> 'delivery_window_id')::uuid,
        (v_d ->> 'window_start')::time, (v_d ->> 'window_end')::time,
        (v_d ->> 'is_specific_time')::boolean, (v_d ->> 'requested_time')::time,
        (v_d ->> 'date_flag')::public.delivery_date_flag_type,
        (v_eval ->> 'delivery_fee_cents')::integer, v_d -> 'fee_breakdown',
        case when (v_d ->> 'is_specific_time')::boolean then 'PENDING' else 'NOT_REQUIRED' end::public.food_order_review_status,
        case when (v_d ->> 'restricted')::boolean then 'PENDING' else 'NOT_REQUIRED' end::public.food_order_review_status,
        (v_d ->> 'restricted_rule_id')::uuid, v_d ->> 'restricted_reason');
  end if;

  insert into public.food_order_status_history (order_id, from_status, to_status, action, actor_user_id)
    values (v_row.id, null, v_row.status, 'created', coalesce(_staff_actor, v_uid));

  perform public.food_order_log(v_row.id, 'fulfilment_requested', jsonb_build_object(
    'order_type', v_type, 'fulfilment_date', v_row.fulfilment_date, 'fulfilment_time', v_row.fulfilment_time,
    'delivery_window', case when v_d is not null and jsonb_typeof(v_d) = 'object' and not (v_d ->> 'is_specific_time')::boolean
                            then (v_d ->> 'window_start') || '-' || (v_d ->> 'window_end') end,
    'specific_time_requested', coalesce((v_d ->> 'is_specific_time')::boolean, false),
    'cutoffs_applied', _public));
  perform public.food_order_log(v_row.id, 'fee_calculated', jsonb_build_object(
    'subtotal_cents', v_row.subtotal_cents, 'delivery_fee_cents', v_row.delivery_fee_cents,
    'fee_breakdown', v_d -> 'fee_breakdown', 'gst_rate_bp', v_row.gst_rate_bp,
    'gst_cents', v_row.gst_cents, 'total_cents', v_row.total_cents));
  if v_type = 'DELIVERY' and (v_d ->> 'restricted')::boolean then
    perform public.food_order_log(v_row.id, 'restricted_location_detected', jsonb_build_object(
      'rule_id', v_d ->> 'restricted_rule_id', 'reason', v_d ->> 'restricted_reason',
      'postal_code', v_d ->> 'postal_code'));
  end if;

  return jsonb_build_object('created', true, 'order', public.food_order_customer_view(v_row));
end $$;

create function public.food_order_require_manage()
returns uuid language plpgsql stable security definer set search_path = public as $$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null or not public.has_permission(v_actor, 'orders.manage') then
    raise exception 'Not allowed to manage orders' using errcode = '42501';
  end if;
  return v_actor;
end $$;

-- After a review decision: payment is requested only when nothing is left to review.
create function public.food_order_after_review(_order_id uuid, _action text, _note text)
returns public.food_orders language plpgsql security definer set search_path = public as $$
declare
  v_d public.food_order_delivery_details;
  v_row public.food_orders;
begin
  select * into v_d from public.food_order_delivery_details where order_id = _order_id;
  if v_d.restricted_status = 'PENDING' or v_d.specific_time_status = 'PENDING' then
    perform set_config('pu3.food_order_action', _action, true);
    update public.food_orders
      set review_reason = case when v_d.restricted_status = 'PENDING' then 'DELIVERY_QUOTE_REQUIRED'
                               else 'SPECIFIC_TIME_REQUEST' end
      where id = _order_id returning * into v_row;
    return v_row;
  end if;
  return public.food_order_transition(_order_id, 'AWAITING_PAYMENT', _action, _note);
end $$;

-- ===== Customer and guest functions =====
create function public.get_food_menu()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id, 'name', c.name, 'description', c.description,
      'items', coalesce((select jsonb_agg(jsonb_build_object(
          'id', i.id, 'name', i.name, 'description', i.description, 'base_price_cents', i.base_price_cents,
          'gst_applicable', i.gst_applicable, 'is_available', i.is_available,
          'option_groups', coalesce((select jsonb_agg(jsonb_build_object(
              'id', g.id, 'name', g.name, 'min_select', g.min_select, 'max_select', g.max_select,
              'options', coalesce((select jsonb_agg(jsonb_build_object(
                  'id', o.id, 'name', o.name, 'price_delta_cents', o.price_delta_cents)
                  order by o.display_order, o.name)
                from public.menu_modifier_options o where o.group_id = g.id and o.is_active), '[]'::jsonb))
              order by g.display_order, g.name)
            from public.menu_modifier_groups g where g.menu_item_id = i.id and g.is_active), '[]'::jsonb))
          order by i.display_order, i.name)
        from public.menu_items i where i.category_id = c.id and i.is_active), '[]'::jsonb))
    order by c.display_order, c.name), '[]'::jsonb)
  from public.menu_categories c where c.is_active
$$;

create function public.get_delivery_windows(_date date)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'date', _date,
    'date_flag', (select f.flag_type from public.delivery_date_flags f where f.flag_date = _date and f.is_active),
    'windows', coalesce((select jsonb_agg(jsonb_build_object(
        'id', w.id, 'start_time', to_char(w.start_time, 'HH24:MI'), 'end_time', to_char(w.end_time, 'HH24:MI'),
        'available', not (extract(isodow from _date)::smallint = any (w.excluded_isodow)))
        order by w.display_order, w.start_time)
      from public.delivery_windows w where w.is_active), '[]'::jsonb))
$$;

create function public.quote_food_order(_order jsonb)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when q ? 'delivery' and jsonb_typeof(q -> 'delivery') = 'object'
              then jsonb_set(q, '{delivery}', (q -> 'delivery') - 'restricted_rule_id') else q end
  from (select public.food_order_evaluate(_order, auth.uid(), true)) s(q)
$$;

create function public.create_food_order(_order jsonb, _request_id uuid default null)
returns jsonb language sql security definer set search_path = public as $$
  select public.food_order_place(_order, _request_id, true, null)
$$;

create function public.get_my_food_orders()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(public.food_order_customer_view(o) order by o.created_at desc)
    from public.food_orders o
    where o.customer_id in (select a.customer_id from public.customer_accounts a where a.user_id = v_uid)
  ), '[]'::jsonb);
end $$;

-- Guests need the reference, the mobile AND the email. Anything else returns nothing at all.
create function public.lookup_food_order(_reference text, _mobile text, _email text)
returns jsonb language sql stable security definer set search_path = public as $$
  select public.food_order_customer_view(o)
  from public.food_orders o
  where o.order_reference = upper(btrim(coalesce(_reference, '')))
    and length(btrim(coalesce(_mobile, ''))) > 0 and length(btrim(coalesce(_email, ''))) > 0
    and o.guest_mobile = public.normalise_sg_phone(_mobile)
    and o.guest_email = lower(btrim(_email))
$$;

create function public.customer_cancel_food_order(
  _reference text, _mobile text default null, _email text default null, _reason text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_row public.food_orders;
begin
  if length(coalesce(_reason, '')) > 1000 then raise exception 'Order not found or cannot be cancelled'; end if;
  select o.* into v_row from public.food_orders o
    where o.order_reference = upper(btrim(coalesce(_reference, '')))
      and ((v_uid is not null and o.customer_id in (
              select a.customer_id from public.customer_accounts a where a.user_id = v_uid))
           or (length(btrim(coalesce(_mobile, ''))) > 0 and length(btrim(coalesce(_email, ''))) > 0
               and o.guest_mobile = public.normalise_sg_phone(_mobile)
               and o.guest_email = lower(btrim(_email))))
    for update;
  if not found
     or v_row.status not in ('PENDING_REVIEW', 'AWAITING_PAYMENT', 'PAYMENT_FAILED', 'PAID', 'CONFIRMED')
     or (v_row.fulfilment_date + v_row.fulfilment_time) at time zone 'Asia/Singapore' <= now() then
    raise exception 'Order not found or cannot be cancelled';
  end if;
  v_row := public.food_order_cancel(v_row.id, true, _reason, 'cancelled_by_customer');
  return public.food_order_customer_view(v_row);
end $$;

-- ===== Staff functions (orders.manage; admins pass) =====
create function public.staff_create_food_order(
  _order jsonb, _bypass_cutoff boolean default false, _request_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := public.food_order_require_manage();
begin
  return public.food_order_place(_order, _request_id, not coalesce(_bypass_cutoff, false), v_actor);
end $$;

create function public.staff_approve_specific_time(_order_id uuid, _note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := public.food_order_require_manage();
  v_row public.food_orders;
begin
  select * into v_row from public.food_orders where id = _order_id for update;
  if not found then raise exception 'Order not found'; end if;
  if v_row.status <> 'PENDING_REVIEW' then raise exception 'Order is not waiting for review'; end if;
  update public.food_order_delivery_details
    set specific_time_status = 'APPROVED', specific_time_reviewed_by = v_actor,
        specific_time_reviewed_at = now(), specific_time_note = nullif(btrim(coalesce(_note, '')), '')
    where order_id = _order_id and specific_time_status = 'PENDING';
  if not found then raise exception 'Order has no specific-time request waiting'; end if;
  v_row := public.food_order_after_review(_order_id, 'specific_time_approved', _note);
  return to_jsonb(v_row);
end $$;

create function public.staff_reject_specific_time(_order_id uuid, _reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := public.food_order_require_manage();
  v_row public.food_orders;
begin
  if length(btrim(coalesce(_reason, ''))) = 0 then raise exception 'A reason is required'; end if;
  select * into v_row from public.food_orders where id = _order_id for update;
  if not found then raise exception 'Order not found'; end if;
  if v_row.status <> 'PENDING_REVIEW' then raise exception 'Order is not waiting for review'; end if;
  update public.food_order_delivery_details
    set specific_time_status = 'REJECTED', specific_time_reviewed_by = v_actor,
        specific_time_reviewed_at = now(), specific_time_note = btrim(_reason)
    where order_id = _order_id and specific_time_status = 'PENDING';
  if not found then raise exception 'Order has no specific-time request waiting'; end if;
  v_row := public.food_order_cancel(_order_id, false, _reason, 'specific_time_rejected');
  return to_jsonb(v_row);
end $$;

-- Staff confirm the actual extra charge for a restricted location; 0 means no extra charge.
create function public.staff_approve_restricted_quote(_order_id uuid, _extra_fee_cents integer, _note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := public.food_order_require_manage();
  v_row public.food_orders;
begin
  if _extra_fee_cents is null or _extra_fee_cents < 0 or _extra_fee_cents > 10000000 then
    raise exception 'Enter the confirmed extra delivery charge';
  end if;
  select * into v_row from public.food_orders where id = _order_id for update;
  if not found then raise exception 'Order not found'; end if;
  if v_row.status <> 'PENDING_REVIEW' then raise exception 'Order is not waiting for review'; end if;
  update public.food_order_delivery_details
    set restricted_status = 'APPROVED', restricted_fee_cents = _extra_fee_cents,
        restricted_confirmed_by = v_actor, restricted_confirmed_at = now(),
        restricted_note = nullif(btrim(coalesce(_note, '')), '')
    where order_id = _order_id and restricted_status = 'PENDING';
  if not found then raise exception 'Order has no delivery quote waiting'; end if;
  if _extra_fee_cents > 0 then
    insert into public.food_order_delivery_charges (order_id, reason, amount_cents, note, included_in_total, recorded_by)
      values (_order_id, 'RESTRICTED_LOCATION', _extra_fee_cents, nullif(btrim(coalesce(_note, '')), ''), true, v_actor);
  end if;
  perform set_config('pu3.food_order_action', 'restricted_quote_approved', true);
  perform public.food_order_recalculate(_order_id);
  v_row := public.food_order_after_review(_order_id, 'restricted_quote_approved', _note);
  return to_jsonb(v_row);
end $$;

create function public.staff_reject_restricted_quote(_order_id uuid, _reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := public.food_order_require_manage();
  v_row public.food_orders;
begin
  if length(btrim(coalesce(_reason, ''))) = 0 then raise exception 'A reason is required'; end if;
  select * into v_row from public.food_orders where id = _order_id for update;
  if not found then raise exception 'Order not found'; end if;
  if v_row.status <> 'PENDING_REVIEW' then raise exception 'Order is not waiting for review'; end if;
  update public.food_order_delivery_details
    set restricted_status = 'REJECTED', restricted_confirmed_by = v_actor,
        restricted_confirmed_at = now(), restricted_note = btrim(_reason)
    where order_id = _order_id and restricted_status = 'PENDING';
  if not found then raise exception 'Order has no delivery quote waiting'; end if;
  v_row := public.food_order_cancel(_order_id, false, _reason, 'restricted_quote_rejected');
  return to_jsonb(v_row);
end $$;

-- Records the actual extra delivery cost. Before payment it joins the total; after payment it
-- is only recorded (nothing collects it yet).
create function public.staff_add_delivery_charge(
  _order_id uuid, _reason public.delivery_charge_reason, _amount_cents integer, _note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := public.food_order_require_manage();
  v_row public.food_orders;
  v_included boolean;
begin
  if _reason is null or _reason = 'RESTRICTED_LOCATION' then
    raise exception 'Use the restricted-location quote for that charge';
  end if;
  if _amount_cents is null or _amount_cents <= 0 or _amount_cents > 10000000 then
    raise exception 'Enter the actual extra delivery charge';
  end if;
  select * into v_row from public.food_orders where id = _order_id for update;
  if not found then raise exception 'Order not found'; end if;
  if v_row.order_type <> 'DELIVERY' or v_row.status in ('DRAFT', 'CANCELLED') then
    raise exception 'This order cannot take a delivery charge';
  end if;
  v_included := v_row.status in ('PENDING_REVIEW', 'AWAITING_PAYMENT', 'PAYMENT_FAILED');
  insert into public.food_order_delivery_charges (order_id, reason, amount_cents, note, included_in_total, recorded_by)
    values (_order_id, _reason, _amount_cents, nullif(btrim(coalesce(_note, '')), ''), v_included, v_actor);
  if v_included then
    perform set_config('pu3.food_order_action', 'delivery_charge_added', true);
    perform public.food_order_recalculate(_order_id);
  end if;
  perform public.food_order_log(_order_id, 'delivery_charge_added', jsonb_build_object(
    'reason', _reason, 'amount_cents', _amount_cents, 'included_in_total', v_included));
  select * into v_row from public.food_orders where id = _order_id;
  return to_jsonb(v_row);
end $$;

create function public.staff_confirm_food_order(_order_id uuid, _note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := public.food_order_require_manage();
  v_row public.food_orders;
begin
  select * into v_row from public.food_orders where id = _order_id for update;
  if not found then raise exception 'Order not found'; end if;
  if v_row.status <> 'PAID' then raise exception 'Only a paid order can be confirmed'; end if;
  return to_jsonb(public.food_order_transition(_order_id, 'CONFIRMED', 'confirmed', _note));
end $$;

create function public.staff_cancel_food_order(_order_id uuid, _reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := public.food_order_require_manage();
  v_row public.food_orders;
begin
  if length(btrim(coalesce(_reason, ''))) = 0 then raise exception 'A reason is required'; end if;
  select * into v_row from public.food_orders where id = _order_id for update;
  if not found then raise exception 'Order not found'; end if;
  if v_row.status in ('COMPLETED', 'CANCELLED') then raise exception 'Order is already closed'; end if;
  return to_jsonb(public.food_order_cancel(_order_id, false, _reason, 'cancelled_by_staff'));
end $$;

-- Kitchen and delivery steps, in order only.
create function public.staff_update_food_order_status(
  _order_id uuid, _to_status public.food_order_status, _note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := public.food_order_require_manage();
  v_row public.food_orders;
  v_ok boolean;
begin
  select * into v_row from public.food_orders where id = _order_id for update;
  if not found then raise exception 'Order not found'; end if;
  v_ok := case
    when v_row.status = 'CONFIRMED' and _to_status = 'PREPARING' then true
    when v_row.status = 'PREPARING' and _to_status = 'READY' then true
    when v_row.status = 'READY' and _to_status = 'OUT_FOR_DELIVERY' then v_row.order_type = 'DELIVERY'
    when v_row.status = 'READY' and _to_status = 'COMPLETED' then v_row.order_type = 'TAKEAWAY'
    when v_row.status = 'OUT_FOR_DELIVERY' and _to_status = 'COMPLETED' then true
    else false end;
  if not coalesce(v_ok, false) then
    raise exception 'Order cannot move from % to %', v_row.status, _to_status;
  end if;
  return to_jsonb(public.food_order_transition(_order_id, _to_status, 'status_' || lower(_to_status::text), _note));
end $$;

-- ===== Payment result: server only (the future Stripe webhook). Never callable from a browser. =====
create function public.record_food_order_payment(
  _order_id uuid, _outcome text, _provider text, _provider_reference text, _amount_cents integer default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_row public.food_orders;
  v_ref text := nullif(btrim(coalesce(_provider_reference, '')), '');
begin
  if v_ref is null or nullif(btrim(coalesce(_provider, '')), '') is null then
    raise exception 'A payment provider and reference are required';
  end if;
  select * into v_row from public.food_orders where id = _order_id for update;
  if not found then raise exception 'Order not found'; end if;
  if _outcome = 'SUCCEEDED' then
    if v_row.payment_status = 'PAID' and v_row.payment_reference = v_ref then return to_jsonb(v_row); end if;
    if v_row.status not in ('AWAITING_PAYMENT', 'PAYMENT_FAILED') then
      raise exception 'Order is not waiting for payment';
    end if;
    if _amount_cents is distinct from v_row.total_cents then
      raise exception 'Paid amount does not match the order total';
    end if;
    perform set_config('pu3.food_order_action', 'payment_succeeded', true);
    update public.food_orders
      set payment_status = 'PAID', payment_provider = btrim(_provider), payment_reference = v_ref,
          paid_amount_cents = _amount_cents, paid_at = now()
      where id = _order_id;
    return to_jsonb(public.food_order_transition(_order_id, 'PAID', 'payment_succeeded'));
  elsif _outcome = 'FAILED' then
    if v_row.status = 'PAYMENT_FAILED' then return to_jsonb(v_row); end if;
    if v_row.status <> 'AWAITING_PAYMENT' then raise exception 'Order is not waiting for payment'; end if;
    perform set_config('pu3.food_order_action', 'payment_failed', true);
    update public.food_orders set payment_status = 'FAILED', payment_provider = btrim(_provider)
      where id = _order_id;
    return to_jsonb(public.food_order_transition(_order_id, 'PAYMENT_FAILED', 'payment_failed'));
  end if;
  raise exception 'Unknown payment outcome';
end $$;

-- ===== Who may call what =====
revoke execute on function public.food_orders_audit() from public, anon, authenticated;
revoke execute on function public.food_order_setting(text) from public, anon, authenticated;
revoke execute on function public.food_order_log(uuid, text, jsonb) from public, anon, authenticated;
revoke execute on function public.food_order_reference_new(public.food_order_type) from public, anon, authenticated;
revoke execute on function public.food_order_evaluate(jsonb, uuid, boolean, timestamptz) from public, anon, authenticated;
revoke execute on function public.food_order_customer_view(public.food_orders) from public, anon, authenticated;
revoke execute on function public.food_order_transition(uuid, public.food_order_status, text, text) from public, anon, authenticated;
revoke execute on function public.food_order_recalculate(uuid) from public, anon, authenticated;
revoke execute on function public.food_order_cancel(uuid, boolean, text, text, timestamptz) from public, anon, authenticated;
revoke execute on function public.food_order_place(jsonb, uuid, boolean, uuid, timestamptz) from public, anon, authenticated;
revoke execute on function public.food_order_require_manage() from public, anon, authenticated;
revoke execute on function public.food_order_after_review(uuid, text, text) from public, anon, authenticated;
revoke execute on function public.record_food_order_payment(uuid, text, text, text, integer) from public, anon, authenticated;
grant execute on function public.record_food_order_payment(uuid, text, text, text, integer) to service_role;

revoke execute on function public.get_food_menu() from public;
revoke execute on function public.get_delivery_windows(date) from public;
revoke execute on function public.quote_food_order(jsonb) from public;
revoke execute on function public.create_food_order(jsonb, uuid) from public;
revoke execute on function public.lookup_food_order(text, text, text) from public;
revoke execute on function public.customer_cancel_food_order(text, text, text, text) from public;
grant execute on function public.get_food_menu() to anon, authenticated, service_role;
grant execute on function public.get_delivery_windows(date) to anon, authenticated, service_role;
grant execute on function public.quote_food_order(jsonb) to anon, authenticated, service_role;
grant execute on function public.create_food_order(jsonb, uuid) to anon, authenticated, service_role;
grant execute on function public.lookup_food_order(text, text, text) to anon, authenticated, service_role;
grant execute on function public.customer_cancel_food_order(text, text, text, text) to anon, authenticated, service_role;

revoke execute on function public.get_my_food_orders() from public, anon;
revoke execute on function public.staff_create_food_order(jsonb, boolean, uuid) from public, anon;
revoke execute on function public.staff_approve_specific_time(uuid, text) from public, anon;
revoke execute on function public.staff_reject_specific_time(uuid, text) from public, anon;
revoke execute on function public.staff_approve_restricted_quote(uuid, integer, text) from public, anon;
revoke execute on function public.staff_reject_restricted_quote(uuid, text) from public, anon;
revoke execute on function public.staff_add_delivery_charge(uuid, public.delivery_charge_reason, integer, text) from public, anon;
revoke execute on function public.staff_confirm_food_order(uuid, text) from public, anon;
revoke execute on function public.staff_cancel_food_order(uuid, text) from public, anon;
revoke execute on function public.staff_update_food_order_status(uuid, public.food_order_status, text) from public, anon;
grant execute on function public.get_my_food_orders() to authenticated, service_role;
grant execute on function public.staff_create_food_order(jsonb, boolean, uuid) to authenticated, service_role;
grant execute on function public.staff_approve_specific_time(uuid, text) to authenticated, service_role;
grant execute on function public.staff_reject_specific_time(uuid, text) to authenticated, service_role;
grant execute on function public.staff_approve_restricted_quote(uuid, integer, text) to authenticated, service_role;
grant execute on function public.staff_reject_restricted_quote(uuid, text) to authenticated, service_role;
grant execute on function public.staff_add_delivery_charge(uuid, public.delivery_charge_reason, integer, text) to authenticated, service_role;
grant execute on function public.staff_confirm_food_order(uuid, text) to authenticated, service_role;
grant execute on function public.staff_cancel_food_order(uuid, text) to authenticated, service_role;
grant execute on function public.staff_update_food_order_status(uuid, public.food_order_status, text) to authenticated, service_role;