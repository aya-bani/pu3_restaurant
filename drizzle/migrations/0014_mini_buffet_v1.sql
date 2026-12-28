-- Mini Buffet V1 (backend only). Additive: reuses package_menus, delivery_windows, delivery_date_flags,
-- food_order_settings (one GST rate), orders.read / orders.manage and audit_log.

-- ===== Catalogue: fixed dishes and block pricing on the shared package table =====
alter table public.package_menus
  add column included_items text[],
  add column block_base_price_cents integer,
  add column block_step_price_cents integer;
alter table public.package_menus
  add constraint package_menus_block_prices_check
    check ((block_base_price_cents is null or block_base_price_cents >= 0)
       and (block_step_price_cents is null or block_step_price_cents >= 0)),
  add constraint package_menus_mini_buffet_check
    check (service <> 'MINI_BUFFET'
       or (block_base_price_cents is not null and block_step_price_cents is not null
           and included_items is not null and cardinality(included_items) > 0));
comment on column public.package_menus.included_items is
  'Fixed dishes of a Mini Buffet package (no choices). Null for Catering packages.';
comment on column public.package_menus.block_base_price_cents is
  'Mini Buffet: price before GST for the first min_pax people. Null for Catering.';
comment on column public.package_menus.block_step_price_cents is
  'Mini Buffet: price before GST for each further pax_step people. Null for Catering.';

-- base_price_per_pax_cents is required by the shared table; Mini Buffet never prices from it.
insert into public.package_menus
  (service, code, name, base_price_per_pax_cents, min_pax, pax_step, display_order,
   block_base_price_cents, block_step_price_cents, included_items)
values
  ('MINI_BUFFET', 'MINI_BUFFET_NASI_KAMPONG', 'Nasi Kampong', 2400, 15, 5, 1, 36000, 12000,
   array['Nasi Putih', 'Asam Pedas Ikan', 'Udang Nenas Lemak Cili Api', 'Ayam Goreng Bumbu', 'Telur Asin',
         'Lemak D Turi & Keledek', 'Ikan Kering', 'Ulam Kampong', 'Sambal Belacan', 'Ice Jelly Cocktail']),
  ('MINI_BUFFET', 'MINI_BUFFET_NASI_AMBENG', 'Nasi Ambeng', 2000, 15, 5, 2, 30000, 10000,
   array['Nasi Putih', 'Beef Rendang', 'Ayam Lemak Cili Api', 'Sambal Telur', 'Sambal Goreng (Tahu Tempe)',
         'Begerdil', 'Urap Cekor', 'Serondeng', 'Sambal Belacan', 'Ice Jelly Cocktail']),
  ('MINI_BUFFET', 'MINI_BUFFET_NASI_RAWON', 'Nasi Rawon', 2000, 15, 5, 3, 30000, 10000,
   array['Nasi Putih', 'Kuah Rawon + Tetel', 'Ayam Goreng Bumbu', 'Sambal Sotong (Kering)', 'Paru Goreng',
         'Sambal Goreng (Tahu Tempe)', 'Begerdil', 'Serondeng', 'Sambal Belacan', 'Ice Jelly Cocktail']);

insert into public.food_order_settings (key, value_int, description) values
  ('mini_buffet_delivery_fee_standard_cents', 1700, 'Mini Buffet delivery fee before GST, standard window'),
  ('mini_buffet_delivery_fee_specific_time_cents', 2400, 'Mini Buffet delivery fee before GST, specific time'),
  ('mini_buffet_delivery_fee_holiday_surcharge_cents', 300, 'Mini Buffet: added on an Eve of / Public Holiday'),
  ('mini_buffet_bulk_over_pax', 45, 'Mini Buffet: orders with more total pax than this pay at least the bulk delivery fee'),
  ('mini_buffet_bulk_delivery_fee_min_cents', 2700, 'Mini Buffet: smallest delivery fee before GST for a bulk order'),
  ('mini_buffet_min_lead_days', 1, 'Mini Buffet: delivery must be at least this many calendar days ahead');

-- ===== Orders =====
create type public.mini_buffet_order_status as enum (
  'AWAITING_PAYMENT', 'PAID', 'CONFIRMED', 'PREPARING', 'OUT_FOR_DELIVERY', 'COMPLETED', 'CANCELLED', 'PAYMENT_FAILED');

create table public.mini_buffet_orders (
  id uuid primary key default gen_random_uuid(),
  order_reference text not null unique,
  client_request_id uuid unique,
  customer_id uuid references public.customers(id),
  created_by uuid,
  status public.mini_buffet_order_status not null default 'AWAITING_PAYMENT',
  payment_status public.food_order_payment_status not null default 'AWAITING_PAYMENT'
    check (payment_status <> 'NOT_REQUESTED'),
  -- contact
  customer_name text not null,
  customer_email text not null check (customer_email = lower(customer_email)),
  customer_mobile text not null,
  delivery_contact_name text,
  delivery_contact_mobile text,
  -- delivery (delivery only)
  delivery_date date not null,
  delivery_window_id uuid references public.delivery_windows(id) on delete set null,
  window_start time,
  window_end time,
  requested_specific_time time,
  date_flag public.delivery_date_flag_type,
  delivery_address text not null,
  postal_code text not null,
  unit_number text,
  saved_address_id uuid,
  delivery_notes text,
  -- money (snapshot)
  total_pax integer not null check (total_pax >= 1),
  food_subtotal_cents integer not null check (food_subtotal_cents >= 0),
  delivery_fee_cents integer not null check (delivery_fee_cents >= 0),
  delivery_fee_breakdown jsonb not null default '{}'::jsonb,
  gst_rate_bp integer not null check (gst_rate_bp >= 0),
  gst_cents integer not null check (gst_cents >= 0),
  total_cents integer not null check (total_cents >= 0),
  paid_cents integer not null default 0 check (paid_cents >= 0),
  paid_at timestamptz,
  payment_provider text,
  payment_reference text,
  payment_note text,
  -- one complimentary Hot Teh Tarik 3L per order
  complimentary_teh_tarik_3l boolean not null default true,
  customer_notes text,
  internal_notes text,
  cancelled_at timestamptz,
  cancelled_by uuid,
  cancelled_by_customer boolean not null default false,
  cancellation_reason text,
  cancellation_outcome public.food_order_cancellation_outcome,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint mini_buffet_orders_time_check check ((requested_specific_time is null) <> (window_start is null))
);
create index mini_buffet_orders_customer_idx on public.mini_buffet_orders (customer_id, created_at desc);
create index mini_buffet_orders_delivery_idx on public.mini_buffet_orders (delivery_date);
create index mini_buffet_orders_status_idx on public.mini_buffet_orders (status);
create index mini_buffet_orders_window_idx on public.mini_buffet_orders (delivery_window_id);

create table public.mini_buffet_order_packages (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.mini_buffet_orders(id),
  position integer not null,
  package_id uuid references public.package_menus(id) on delete set null,
  package_code text not null,
  package_name text not null,
  pax integer not null check (pax >= 1),
  base_15_pax_cents integer not null check (base_15_pax_cents >= 0),
  add_5_pax_cents integer not null check (add_5_pax_cents >= 0),
  line_subtotal_cents integer not null check (line_subtotal_cents >= 0),
  included_items text[] not null,
  created_at timestamptz not null default now(),
  unique (order_id, package_code)
);
create index mini_buffet_order_packages_order_idx on public.mini_buffet_order_packages (order_id, position);
create index mini_buffet_order_packages_package_idx on public.mini_buffet_order_packages (package_id);

-- Order staff read these tables; customers and guests never do. All writes go through functions.
do $$
declare t text;
begin
  foreach t in array array['mini_buffet_orders', 'mini_buffet_order_packages'] loop
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('alter table public.%I enable row level security', t);
    execute format($p$create policy "Order staff can view" on public.%I for select to authenticated
      using ((select public.has_permission((select auth.uid()), 'orders.read'))
          or (select public.has_permission((select auth.uid()), 'orders.manage')))$p$, t);
  end loop;
end $$;

create trigger mini_buffet_orders_set_updated_at before update on public.mini_buffet_orders
  for each row execute function public.set_updated_at();
create trigger mini_buffet_order_packages_audit after insert or update or delete on public.mini_buffet_order_packages
  for each row execute function public.audit_row_change();

-- Order audit entries carry the action that caused the change.
create function public.mini_buffet_orders_audit()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_before jsonb;
  v_after jsonb;
  v_action text := nullif(current_setting('pu3.mini_buffet_action', true), '');
begin
  if tg_op <> 'INSERT' then v_before := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then v_after := to_jsonb(new); end if;
  if tg_op = 'UPDATE' and (v_before - 'updated_at') = (v_after - 'updated_at') then
    return null;
  end if;
  insert into public.audit_log (actor_user_id, action, entity_type, entity_id, before_data, after_data)
  values (auth.uid(),
    'mini_buffet_orders.' || coalesce(v_action,
      case tg_op when 'INSERT' then 'created' when 'UPDATE' then 'updated' else 'deleted' end),
    'mini_buffet_orders', coalesce(v_after ->> 'id', v_before ->> 'id'), v_before, v_after);
  return null;
end $$;
create trigger mini_buffet_orders_audit after insert or update or delete on public.mini_buffet_orders
  for each row execute function public.mini_buffet_orders_audit();

-- ===== Internal helpers (not callable from the app) =====
create function public.mini_buffet_log(_order_id uuid, _action text, _data jsonb)
returns void language sql security definer set search_path = public as $$
  insert into public.audit_log (actor_user_id, action, entity_type, entity_id, before_data, after_data)
  values (auth.uid(), 'mini_buffet_orders.' || _action, 'mini_buffet_orders', _order_id::text, null, _data)
$$;

create function public.mini_buffet_reference_new()
returns text language plpgsql volatile security definer set search_path = public as $$
declare
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_bytes bytea;
  v_ref text;
begin
  loop
    v_bytes := uuid_send(gen_random_uuid());
    v_ref := 'PU3M-';
    for i in 0..5 loop
      v_ref := v_ref || substr(v_alphabet, (get_byte(v_bytes, i) % 32) + 1, 1);
    end loop;
    v_ref := v_ref || substr(v_alphabet, (get_byte(v_bytes, 10) % 32) + 1, 1)
                   || substr(v_alphabet, (get_byte(v_bytes, 11) % 32) + 1, 1);
    exit when not exists (select 1 from public.mini_buffet_orders where order_reference = v_ref);
  end loop;
  return v_ref;
end $$;

-- The one complimentary item every order carries. Never priced, never from the food menu.
create function public.mini_buffet_complimentary_items()
returns jsonb language sql immutable set search_path = public as $$
  select '[{"code":"HOT_TEH_TARIK_3L","name":"Hot Teh Tarik 3L","quantity":1,"price_cents":0}]'::jsonb
$$;

-- Where: address (a saved address only when it belongs to the signed-in customer) and delivery contact.
create function public.mini_buffet_address_evaluate(_order jsonb, _uid uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_addr public.customer_addresses;
  v_saved uuid;
  v_address text; v_postal text; v_unit text; v_notes text; v_cname text; v_cmobile text;
begin
  v_saved := nullif(_order ->> 'saved_address_id', '')::uuid;
  if v_saved is not null then
    select a.* into v_addr from public.customer_addresses a
      where a.id = v_saved and _uid is not null
        and a.customer_id in (select ca.customer_id from public.customer_accounts ca where ca.user_id = _uid);
    if not found then return jsonb_build_object('ok', false, 'reason', 'invalid_address'); end if;
    v_address := v_addr.address; v_postal := v_addr.postal_code; v_unit := v_addr.unit_number;
    v_notes := coalesce(nullif(btrim(_order ->> 'delivery_notes'), ''), v_addr.delivery_instructions);
  else
    v_address := _order ->> 'delivery_address'; v_postal := _order ->> 'postal_code';
    v_unit := _order ->> 'unit_number'; v_notes := _order ->> 'delivery_notes';
  end if;
  v_address := btrim(coalesce(v_address, ''));
  v_postal := regexp_replace(coalesce(v_postal, ''), '[^0-9]', '', 'g');
  v_unit := nullif(btrim(coalesce(v_unit, '')), '');
  v_notes := nullif(btrim(coalesce(v_notes, '')), '');
  if length(v_address) not between 5 and 300 or v_postal !~ '^[0-9]{6}$'
     or length(coalesce(v_unit, '')) > 30 or length(coalesce(v_notes, '')) > 500 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_address');
  end if;
  v_cname := nullif(btrim(coalesce(_order ->> 'delivery_contact_name', '')), '');
  v_cmobile := nullif(btrim(coalesce(_order ->> 'delivery_contact_mobile', '')), '');
  if v_cmobile is not null then v_cmobile := public.normalise_sg_phone(v_cmobile); end if;
  if length(coalesce(v_cname, '')) > 100
     or (v_cmobile is not null and v_cmobile !~ '^[3689][0-9]{7}$') then
    return jsonb_build_object('ok', false, 'reason', 'invalid_delivery_contact');
  end if;
  return jsonb_build_object('ok', true, 'delivery_address', v_address, 'postal_code', v_postal,
    'unit_number', v_unit, 'delivery_notes', v_notes, 'saved_address_id', v_saved,
    'delivery_contact_name', v_cname, 'delivery_contact_mobile', v_cmobile);
exception
  when invalid_text_representation then
    return jsonb_build_object('ok', false, 'reason', 'invalid_address');
end $$;

-- When, and what delivery costs. The fee depends only on the date, window/specific time and total pax.
create function public.mini_buffet_schedule_evaluate(
  _order jsonb, _total_pax integer, _enforce_lead boolean, _now timestamptz default now())
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_today date := (_now at time zone 'Asia/Singapore')::date;
  v_date date;
  v_time time;
  v_specific boolean := false;
  v_win public.delivery_windows;
  v_flag public.delivery_date_flag_type;
  v_lead integer := public.food_order_setting('mini_buffet_min_lead_days');
  v_base integer; v_sur integer := 0; v_fee integer;
  v_bulk boolean; v_bulk_min integer := public.food_order_setting('mini_buffet_bulk_delivery_fee_min_cents');
begin
  v_date := nullif(_order ->> 'delivery_date', '')::date;
  if v_date is null then return jsonb_build_object('ok', false, 'reason', 'delivery_date_required'); end if;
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
  end if;
  if v_date < v_today then return jsonb_build_object('ok', false, 'reason', 'date_in_past'); end if;
  if _enforce_lead and v_date < v_today + v_lead then
    return jsonb_build_object('ok', false, 'reason', 'lead_time_too_short', 'min_lead_days', v_lead);
  end if;

  select f.flag_type into v_flag from public.delivery_date_flags f
    where f.flag_date = v_date and f.is_active;
  v_base := case when v_specific then public.food_order_setting('mini_buffet_delivery_fee_specific_time_cents')
                 else public.food_order_setting('mini_buffet_delivery_fee_standard_cents') end;
  if v_flag is not null then
    v_sur := public.food_order_setting('mini_buffet_delivery_fee_holiday_surcharge_cents');
  end if;
  v_bulk := _total_pax > public.food_order_setting('mini_buffet_bulk_over_pax');
  v_fee := case when v_bulk then greatest(v_base + v_sur, v_bulk_min) else v_base + v_sur end;

  return jsonb_build_object('ok', true, 'delivery_date', v_date,
    'delivery_window_id', v_win.id,
    'window_start', to_char(v_win.start_time, 'HH24:MI'), 'window_end', to_char(v_win.end_time, 'HH24:MI'),
    'is_specific_time', v_specific,
    'requested_specific_time', case when v_specific then to_char(v_time, 'HH24:MI') end,
    'date_flag', v_flag, 'delivery_fee_cents', v_fee,
    'delivery_fee_breakdown', jsonb_build_object(
      'basis', case when v_specific then 'SPECIFIC_TIME' else 'STANDARD' end,
      'base_cents', v_base, 'holiday_surcharge_cents', v_sur, 'date_flag', v_flag,
      'total_pax', _total_pax, 'bulk_order', v_bulk,
      'bulk_minimum_cents', case when v_bulk then v_bulk_min end));
exception
  when invalid_text_representation or invalid_datetime_format or datetime_field_overflow
       or invalid_parameter_value or numeric_value_out_of_range then
    return jsonb_build_object('ok', false, 'reason', 'invalid_request');
end $$;

-- One place decides packages, pax, prices, delivery fee, GST and total.
-- Anything in _order that looks like a price, fee, GST, total, status or payment is ignored.
create function public.mini_buffet_evaluate(_order jsonb, _uid uuid, _now timestamptz default now())
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_pk jsonb; v_item jsonb; v_pos integer;
  v_pkg public.package_menus;
  v_seen uuid[] := '{}';
  v_pax integer; v_total_pax integer := 0;
  v_line bigint; v_food bigint := 0;
  v_lines jsonb := '[]'::jsonb;
  v_a jsonb; v_s jsonb;
  v_gst_bp integer := public.food_order_setting('gst_rate_bp');
  v_fee integer; v_gst integer;
begin
  if _order is null or jsonb_typeof(_order) <> 'object' then
    return jsonb_build_object('ok', false, 'reason', 'invalid_request');
  end if;
  -- Delivery only: no takeaway, self-collection or setup.
  if upper(btrim(coalesce(nullif(_order ->> 'order_type', ''), nullif(_order ->> 'fulfilment_type', ''), 'DELIVERY'))) <> 'DELIVERY' then
    return jsonb_build_object('ok', false, 'reason', 'delivery_only');
  end if;

  -- ----- what -----
  v_pk := _order -> 'packages';
  if v_pk is null or jsonb_typeof(v_pk) <> 'array' or jsonb_array_length(v_pk) = 0 then
    return jsonb_build_object('ok', false, 'reason', 'package_required');
  end if;
  if jsonb_array_length(v_pk) > 20 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_packages');
  end if;
  for v_item, v_pos in select x, n from jsonb_array_elements(v_pk) with ordinality t(x, n) loop
    if jsonb_typeof(v_item) <> 'object' then
      return jsonb_build_object('ok', false, 'reason', 'invalid_package');
    end if;
    select p.* into v_pkg from public.package_menus p
      where p.service = 'MINI_BUFFET' and p.is_active
        and (p.id::text = v_item ->> 'package_id'
             or p.code = upper(btrim(coalesce(v_item ->> 'package_code', ''))))
      order by p.display_order limit 1;
    if not found then return jsonb_build_object('ok', false, 'reason', 'invalid_package'); end if;
    if v_pkg.id = any (v_seen) then
      return jsonb_build_object('ok', false, 'reason', 'duplicate_package', 'package_code', v_pkg.code);
    end if;
    v_seen := v_seen || v_pkg.id;
    if coalesce(v_item ->> 'pax', '') !~ '^[0-9]{1,5}$' then
      return jsonb_build_object('ok', false, 'reason', 'invalid_pax', 'package_code', v_pkg.code);
    end if;
    v_pax := (v_item ->> 'pax')::integer;
    if v_pax < v_pkg.min_pax then
      return jsonb_build_object('ok', false, 'reason', 'below_min_pax', 'package_code', v_pkg.code, 'min_pax', v_pkg.min_pax);
    end if;
    if v_pkg.max_pax is not null and v_pax > v_pkg.max_pax then
      return jsonb_build_object('ok', false, 'reason', 'above_max_pax', 'package_code', v_pkg.code, 'max_pax', v_pkg.max_pax);
    end if;
    if (v_pax - v_pkg.min_pax) % v_pkg.pax_step <> 0 then
      return jsonb_build_object('ok', false, 'reason', 'invalid_pax_step', 'package_code', v_pkg.code,
                                'min_pax', v_pkg.min_pax, 'pax_step', v_pkg.pax_step);
    end if;
    -- Block pricing: the first min_pax people, then one block per further pax_step people.
    v_line := v_pkg.block_base_price_cents
            + ((v_pax - v_pkg.min_pax) / v_pkg.pax_step)::bigint * v_pkg.block_step_price_cents;
    v_food := v_food + v_line;
    v_total_pax := v_total_pax + v_pax;
    v_lines := v_lines || jsonb_build_object(
      'position', v_pos, 'package_id', v_pkg.id, 'package_code', v_pkg.code, 'package_name', v_pkg.name,
      'pax', v_pax, 'base_15_pax_cents', v_pkg.block_base_price_cents,
      'add_5_pax_cents', v_pkg.block_step_price_cents, 'line_subtotal_cents', v_line,
      'included_items', to_jsonb(v_pkg.included_items));
  end loop;
  if v_food > 100000000 then return jsonb_build_object('ok', false, 'reason', 'order_too_large'); end if;

  -- ----- where and when -----
  v_a := public.mini_buffet_address_evaluate(_order, _uid);
  if not (v_a ->> 'ok')::boolean then return v_a; end if;
  v_s := public.mini_buffet_schedule_evaluate(_order, v_total_pax, true, _now);
  if not (v_s ->> 'ok')::boolean then return v_s; end if;

  -- ----- money: GST once on food + delivery, same rounding as Food Orders -----
  v_fee := (v_s ->> 'delivery_fee_cents')::integer;
  v_gst := round((v_food + v_fee) * v_gst_bp / 10000.0)::integer;

  return v_a || v_s || jsonb_build_object(
    'ok', true, 'status', 'AWAITING_PAYMENT', 'payment_status', 'AWAITING_PAYMENT',
    'packages', v_lines, 'total_pax', v_total_pax,
    'food_subtotal_cents', v_food::integer, 'gst_rate_bp', v_gst_bp, 'gst_cents', v_gst,
    'total_cents', (v_food + v_fee + v_gst)::integer,
    'complimentary_teh_tarik_3l', true,
    'complimentary_items', public.mini_buffet_complimentary_items());
exception
  when invalid_text_representation or invalid_datetime_format or datetime_field_overflow
       or invalid_parameter_value or numeric_value_out_of_range then
    return jsonb_build_object('ok', false, 'reason', 'invalid_request');
end $$;

create function public.mini_buffet_order_packages_json(_order_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'package_code', l.package_code, 'package_name', l.package_name, 'pax', l.pax,
      'base_15_pax_cents', l.base_15_pax_cents, 'add_5_pax_cents', l.add_5_pax_cents,
      'line_subtotal_cents', l.line_subtotal_cents, 'included_items', to_jsonb(l.included_items))
    order by l.position), '[]'::jsonb)
  from public.mini_buffet_order_packages l where l.order_id = _order_id
$$;

-- What a customer or guest may see of an order: no internal notes or payment references.
create function public.mini_buffet_order_customer_view(_o public.mini_buffet_orders)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'order_reference', _o.order_reference, 'status', _o.status, 'payment_status', _o.payment_status,
    'customer_name', _o.customer_name,
    'delivery_contact_name', _o.delivery_contact_name, 'delivery_contact_mobile', _o.delivery_contact_mobile,
    'delivery_date', _o.delivery_date,
    'window_start', to_char(_o.window_start, 'HH24:MI'), 'window_end', to_char(_o.window_end, 'HH24:MI'),
    'is_specific_time', _o.requested_specific_time is not null,
    'requested_specific_time', to_char(_o.requested_specific_time, 'HH24:MI'),
    'delivery_address', _o.delivery_address, 'postal_code', _o.postal_code, 'unit_number', _o.unit_number,
    'delivery_notes', _o.delivery_notes, 'customer_notes', _o.customer_notes,
    'created_at', _o.created_at)
  || jsonb_build_object(
    'packages', public.mini_buffet_order_packages_json(_o.id),
    'total_pax', _o.total_pax,
    'complimentary_teh_tarik_3l', _o.complimentary_teh_tarik_3l,
    'complimentary_items', case when _o.complimentary_teh_tarik_3l
                                then public.mini_buffet_complimentary_items() else '[]'::jsonb end,
    'food_subtotal_cents', _o.food_subtotal_cents, 'delivery_fee_cents', _o.delivery_fee_cents,
    'gst_rate_bp', _o.gst_rate_bp, 'gst_cents', _o.gst_cents, 'total_cents', _o.total_cents,
    'paid_cents', _o.paid_cents,
    'can_cancel', _o.status in ('AWAITING_PAYMENT', 'PAYMENT_FAILED') and _o.paid_cents = 0,
    'cancelled_at', _o.cancelled_at, 'cancellation_outcome', _o.cancellation_outcome)
$$;

create function public.mini_buffet_order_staff_view(_o public.mini_buffet_orders)
returns jsonb language sql stable security definer set search_path = public as $$
  select to_jsonb(_o) || jsonb_build_object(
    'packages', public.mini_buffet_order_packages_json(_o.id),
    'complimentary_items', case when _o.complimentary_teh_tarik_3l
                                then public.mini_buffet_complimentary_items() else '[]'::jsonb end)
$$;

-- The only place a Mini Buffet status changes, and only along these paths.
create function public.mini_buffet_transition(
  _order_id uuid, _to public.mini_buffet_order_status, _action text, _note text default null)
returns public.mini_buffet_orders language plpgsql security definer set search_path = public as $$
declare
  v public.mini_buffet_orders;
  v_from public.mini_buffet_order_status;
begin
  select * into v from public.mini_buffet_orders where id = _order_id for update;
  if not found then raise exception 'Mini Buffet order not found'; end if;
  v_from := v.status;
  if not coalesce(case v_from
       when 'AWAITING_PAYMENT' then _to in ('PAID', 'PAYMENT_FAILED', 'CANCELLED')
       when 'PAYMENT_FAILED' then _to in ('AWAITING_PAYMENT', 'PAID', 'CANCELLED')
       when 'PAID' then _to in ('CONFIRMED', 'CANCELLED')
       when 'CONFIRMED' then _to in ('PREPARING', 'CANCELLED')
       when 'PREPARING' then _to in ('OUT_FOR_DELIVERY', 'CANCELLED')
       when 'OUT_FOR_DELIVERY' then _to = 'COMPLETED'
       else false end, false) then
    raise exception 'This Mini Buffet order cannot move from % to %', v_from, _to;
  end if;
  if _to = 'PAID' and v.paid_cents < v.total_cents then
    raise exception 'This Mini Buffet order is not fully paid';
  end if;
  perform set_config('pu3.mini_buffet_action', _action, true);
  update public.mini_buffet_orders
    set status = _to,
        payment_status = case when _to = 'PAYMENT_FAILED' then 'FAILED'::public.food_order_payment_status
                              when _to = 'AWAITING_PAYMENT' then 'AWAITING_PAYMENT'::public.food_order_payment_status
                              else payment_status end
    where id = _order_id returning * into v;
  if nullif(btrim(coalesce(_note, '')), '') is not null then
    perform public.mini_buffet_log(_order_id, _action || '_note',
      jsonb_build_object('from_status', v_from, 'to_status', _to, 'note', btrim(_note)));
  end if;
  return v;
end $$;

-- The only place an amount paid is stored. Full payment moves the order to PAID and then CONFIRMED.
-- The future online-payment webhook calls this too; the browser never can.
create function public.mini_buffet_apply_payment(
  _order_id uuid, _paid_total_cents integer, _provider text default null,
  _reference text default null, _note text default null)
returns public.mini_buffet_orders language plpgsql security definer set search_path = public as $$
declare
  v public.mini_buffet_orders;
begin
  if _paid_total_cents is null or _paid_total_cents < 0 then raise exception 'The amount paid is not valid'; end if;
  select * into v from public.mini_buffet_orders where id = _order_id for update;
  if not found then raise exception 'Mini Buffet order not found'; end if;
  if v.status = 'CANCELLED' then raise exception 'A cancelled Mini Buffet order cannot take a payment'; end if;
  perform set_config('pu3.mini_buffet_action', 'payment_reconciled', true);
  update public.mini_buffet_orders
    set paid_cents = _paid_total_cents,
        payment_status = case when _paid_total_cents >= total_cents then 'PAID'::public.food_order_payment_status
                              when status = 'PAYMENT_FAILED' then 'FAILED'::public.food_order_payment_status
                              else 'AWAITING_PAYMENT'::public.food_order_payment_status end,
        paid_at = case when _paid_total_cents >= total_cents then coalesce(paid_at, now()) end,
        payment_provider = coalesce(nullif(btrim(coalesce(_provider, '')), ''), payment_provider),
        payment_reference = coalesce(nullif(btrim(coalesce(_reference, '')), ''), payment_reference),
        payment_note = coalesce(nullif(btrim(coalesce(_note, '')), ''), payment_note)
    where id = _order_id returning * into v;
  if v.payment_status = 'PAID' and v.status in ('AWAITING_PAYMENT', 'PAYMENT_FAILED') then
    perform public.mini_buffet_transition(_order_id, 'PAID', 'payment_received');
    v := public.mini_buffet_transition(_order_id, 'CONFIRMED', 'confirmed_by_payment');
  end if;
  return v;
end $$;

-- Cancellation money outcome is a label decided here, never a refund.
create function public.mini_buffet_cancel(_order_id uuid, _by_customer boolean, _reason text, _action text)
returns public.mini_buffet_orders language plpgsql security definer set search_path = public as $$
declare
  v public.mini_buffet_orders;
  v_outcome public.food_order_cancellation_outcome := 'NOT_APPLICABLE';
  v_at timestamptz;
begin
  select * into v from public.mini_buffet_orders where id = _order_id for update;
  if not found then raise exception 'Mini Buffet order not found'; end if;
  if v.paid_cents > 0 then
    v_at := (v.delivery_date + coalesce(v.requested_specific_time, v.window_start)) at time zone 'Asia/Singapore';
    v_outcome := case
      when v_at - now() > make_interval(hours => public.food_order_setting('cancellation_refund_notice_hours'))
        then 'REFUND_ELIGIBLE' else 'CREDIT_NOTE_PREFERRED' end;
  end if;
  perform public.mini_buffet_transition(_order_id, 'CANCELLED', _action, _reason);
  perform set_config('pu3.mini_buffet_action', _action || '_recorded', true);
  update public.mini_buffet_orders
    set cancelled_at = now(), cancelled_by = auth.uid(), cancelled_by_customer = _by_customer,
        cancellation_reason = nullif(btrim(coalesce(_reason, '')), ''),
        cancellation_outcome = v_outcome
    where id = _order_id returning * into v;
  return v;
end $$;

-- ===== Customer / public =====
create function public.get_mini_buffet_packages()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'pricing', jsonb_build_object(
      'gst_rate_bp', public.food_order_setting('gst_rate_bp'),
      'delivery_fee_standard_cents', public.food_order_setting('mini_buffet_delivery_fee_standard_cents'),
      'delivery_fee_specific_time_cents', public.food_order_setting('mini_buffet_delivery_fee_specific_time_cents'),
      'delivery_fee_holiday_surcharge_cents', public.food_order_setting('mini_buffet_delivery_fee_holiday_surcharge_cents'),
      'bulk_over_pax', public.food_order_setting('mini_buffet_bulk_over_pax'),
      'bulk_delivery_fee_min_cents', public.food_order_setting('mini_buffet_bulk_delivery_fee_min_cents'),
      'min_lead_days', public.food_order_setting('mini_buffet_min_lead_days')),
    'complimentary_items', public.mini_buffet_complimentary_items(),
    'packages', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', p.id, 'code', p.code, 'name', p.name,
          'min_pax', p.min_pax, 'pax_step', p.pax_step, 'max_pax', p.max_pax,
          'base_15_pax_cents', p.block_base_price_cents, 'add_5_pax_cents', p.block_step_price_cents,
          'included_items', to_jsonb(p.included_items),
          'gst_rate_bp', public.food_order_setting('gst_rate_bp'))
        order by p.display_order, p.name)
      from public.package_menus p where p.service = 'MINI_BUFFET' and p.is_active), '[]'::jsonb))
$$;

create function public.quote_mini_buffet_order(_request jsonb)
returns jsonb language sql stable security definer set search_path = public as $$
  select public.mini_buffet_evaluate(_request, auth.uid())
$$;

create function public.create_mini_buffet_order(_request jsonb, _client_request_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_customer public.customers;
  v_name text; v_email text; v_mobile text; v_notes text;
  v_eval jsonb;
  v_row public.mini_buffet_orders;
begin
  if _request is null or jsonb_typeof(_request) <> 'object' then
    return jsonb_build_object('created', false, 'reason', 'invalid_request');
  end if;
  -- A signed-in customer is attached to the customer record they are already linked to.
  -- Nobody is linked, created or claimed here; guests stay guests.
  if v_uid is not null then
    select c.* into v_customer from public.customer_accounts a
      join public.customers c on c.id = a.customer_id where a.user_id = v_uid;
  end if;
  v_notes := nullif(btrim(coalesce(_request ->> 'customer_notes', '')), '');
  v_name := btrim(coalesce(nullif(btrim(_request ->> 'customer_name'), ''), v_customer.full_name, ''));
  v_email := lower(btrim(coalesce(nullif(btrim(_request ->> 'customer_email'), ''), v_customer.email, '')));
  v_mobile := public.normalise_sg_phone(coalesce(nullif(btrim(_request ->> 'customer_mobile'), ''), v_customer.phone));
  if length(v_name) not between 1 and 100
     or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 255
     or v_mobile is null or v_mobile !~ '^[3689][0-9]{7}$' or length(coalesce(v_notes, '')) > 1000 then
    return jsonb_build_object('created', false, 'reason', 'invalid_contact');
  end if;

  -- The same submission sent twice returns the first order instead of making a second.
  if _client_request_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('pu3:mini_buffet_order:' || _client_request_id::text, 0));
    select * into v_row from public.mini_buffet_orders where client_request_id = _client_request_id;
    if found then
      if v_row.customer_email = v_email and v_row.customer_mobile = v_mobile then
        return jsonb_build_object('created', false, 'duplicate', true,
                                  'order', public.mini_buffet_order_customer_view(v_row));
      end if;
      return jsonb_build_object('created', false, 'reason', 'duplicate_request');
    end if;
  end if;

  v_eval := public.mini_buffet_evaluate(_request, v_uid);
  if not (v_eval ->> 'ok')::boolean then
    return jsonb_build_object('created', false) || (v_eval - 'ok');
  end if;

  perform set_config('pu3.mini_buffet_action', 'created', true);
  insert into public.mini_buffet_orders (
      order_reference, client_request_id, customer_id, created_by,
      customer_name, customer_email, customer_mobile, delivery_contact_name, delivery_contact_mobile,
      delivery_date, delivery_window_id, window_start, window_end, requested_specific_time, date_flag,
      delivery_address, postal_code, unit_number, saved_address_id, delivery_notes,
      total_pax, food_subtotal_cents, delivery_fee_cents, delivery_fee_breakdown,
      gst_rate_bp, gst_cents, total_cents, customer_notes)
    values (
      public.mini_buffet_reference_new(), _client_request_id, v_customer.id, v_uid,
      v_name, v_email, v_mobile, v_eval ->> 'delivery_contact_name', v_eval ->> 'delivery_contact_mobile',
      (v_eval ->> 'delivery_date')::date, (v_eval ->> 'delivery_window_id')::uuid,
      (v_eval ->> 'window_start')::time, (v_eval ->> 'window_end')::time,
      (v_eval ->> 'requested_specific_time')::time, (v_eval ->> 'date_flag')::public.delivery_date_flag_type,
      v_eval ->> 'delivery_address', v_eval ->> 'postal_code', v_eval ->> 'unit_number',
      (v_eval ->> 'saved_address_id')::uuid, v_eval ->> 'delivery_notes',
      (v_eval ->> 'total_pax')::integer, (v_eval ->> 'food_subtotal_cents')::integer,
      (v_eval ->> 'delivery_fee_cents')::integer, v_eval -> 'delivery_fee_breakdown',
      (v_eval ->> 'gst_rate_bp')::integer, (v_eval ->> 'gst_cents')::integer,
      (v_eval ->> 'total_cents')::integer, v_notes)
    returning * into v_row;
  insert into public.mini_buffet_order_packages (order_id, position, package_id, package_code, package_name,
      pax, base_15_pax_cents, add_5_pax_cents, line_subtotal_cents, included_items)
    select v_row.id, e.ord::integer, (e.l ->> 'package_id')::uuid, e.l ->> 'package_code', e.l ->> 'package_name',
           (e.l ->> 'pax')::integer, (e.l ->> 'base_15_pax_cents')::integer, (e.l ->> 'add_5_pax_cents')::integer,
           (e.l ->> 'line_subtotal_cents')::integer,
           array(select jsonb_array_elements_text(e.l -> 'included_items'))
    from jsonb_array_elements(v_eval -> 'packages') with ordinality as e(l, ord);
  perform public.mini_buffet_log(v_row.id, 'fee_calculated', jsonb_build_object(
    'total_pax', v_row.total_pax, 'food_subtotal_cents', v_row.food_subtotal_cents,
    'delivery_fee_cents', v_row.delivery_fee_cents, 'delivery_fee_breakdown', v_row.delivery_fee_breakdown,
    'gst_rate_bp', v_row.gst_rate_bp, 'gst_cents', v_row.gst_cents, 'total_cents', v_row.total_cents,
    'complimentary_items', public.mini_buffet_complimentary_items()));
  return jsonb_build_object('created', true, 'order', public.mini_buffet_order_customer_view(v_row));
end $$;

create function public.get_my_mini_buffet_orders()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(public.mini_buffet_order_customer_view(o) order by o.created_at desc)
    from public.mini_buffet_orders o
    where o.customer_id in (select a.customer_id from public.customer_accounts a where a.user_id = v_uid)
  ), '[]'::jsonb);
end $$;

-- Guests need the reference, the mobile AND the email. Anything else returns nothing at all.
create function public.lookup_mini_buffet_order(_reference text, _mobile text, _email text)
returns jsonb language sql stable security definer set search_path = public as $$
  select public.mini_buffet_order_customer_view(o)
  from public.mini_buffet_orders o
  where o.order_reference = upper(btrim(coalesce(_reference, '')))
    and length(btrim(coalesce(_mobile, ''))) > 0 and length(btrim(coalesce(_email, ''))) > 0
    and o.customer_mobile = public.normalise_sg_phone(_mobile)
    and o.customer_email = lower(btrim(_email))
$$;

-- Customers may cancel only while nothing has been paid; paid orders go through staff.
create function public.customer_cancel_mini_buffet_order(
  _reference text, _mobile text default null, _email text default null, _reason text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_row public.mini_buffet_orders;
begin
  if length(coalesce(_reason, '')) > 1000 then raise exception 'Order not found or cannot be cancelled'; end if;
  select o.* into v_row from public.mini_buffet_orders o
    where o.order_reference = upper(btrim(coalesce(_reference, '')))
      and ((v_uid is not null and o.customer_id in (
              select a.customer_id from public.customer_accounts a where a.user_id = v_uid))
           or (length(btrim(coalesce(_mobile, ''))) > 0 and length(btrim(coalesce(_email, ''))) > 0
               and o.customer_mobile = public.normalise_sg_phone(_mobile)
               and o.customer_email = lower(btrim(_email))))
    for update;
  if not found or v_row.status not in ('AWAITING_PAYMENT', 'PAYMENT_FAILED') or v_row.paid_cents > 0 then
    raise exception 'Order not found or cannot be cancelled';
  end if;
  v_row := public.mini_buffet_cancel(v_row.id, true, _reason, 'cancelled_by_customer');
  return public.mini_buffet_order_customer_view(v_row);
end $$;

-- ===== Staff (each checks orders.manage) =====
-- Delivery details and notes only. Packages and pax are never edited: cancel and place a new order.
create function public.staff_update_mini_buffet_order(_order_id uuid, _changes jsonb, _reason text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := public.food_order_require_manage();
  v public.mini_buffet_orders;
  v_allowed constant text[] := array['delivery_date', 'delivery_window_id', 'specific_time',
    'delivery_address', 'postal_code', 'unit_number', 'delivery_notes',
    'delivery_contact_name', 'delivery_contact_mobile', 'customer_notes', 'internal_notes'];
  v_sched boolean;
  v_req jsonb; v_a jsonb; v_s jsonb;
  v_fee integer; v_gst integer; v_total integer;
  v_cn text; v_in text;
begin
  if _changes is null or jsonb_typeof(_changes) <> 'object' or _changes = '{}'::jsonb then
    raise exception 'Nothing to change';
  end if;
  if exists (select 1 from jsonb_object_keys(_changes) k where k <> all (v_allowed)) then
    raise exception 'That field cannot be changed here';
  end if;
  select * into v from public.mini_buffet_orders where id = _order_id for update;
  if not found then raise exception 'Mini Buffet order not found'; end if;
  if v.status in ('COMPLETED', 'CANCELLED') then
    raise exception 'A closed Mini Buffet order cannot be changed';
  end if;

  v_req := jsonb_build_object(
    'delivery_date', v.delivery_date,
    'delivery_window_id', case when v.requested_specific_time is null then v.delivery_window_id end,
    'specific_time', to_char(v.requested_specific_time, 'HH24:MI'),
    'delivery_address', v.delivery_address, 'postal_code', v.postal_code, 'unit_number', v.unit_number,
    'delivery_notes', v.delivery_notes,
    'delivery_contact_name', v.delivery_contact_name, 'delivery_contact_mobile', v.delivery_contact_mobile);
  -- choosing a window replaces a specific time, and the other way round
  if nullif(_changes ->> 'specific_time', '') is not null and not (_changes ? 'delivery_window_id') then
    v_req := v_req - 'delivery_window_id';
  end if;
  if nullif(_changes ->> 'delivery_window_id', '') is not null and not (_changes ? 'specific_time') then
    v_req := v_req - 'specific_time';
  end if;
  v_req := v_req || (_changes - 'customer_notes' - 'internal_notes');

  v_a := public.mini_buffet_address_evaluate(v_req, null);
  if not (v_a ->> 'ok')::boolean then raise exception 'Delivery details are not valid (%)', v_a ->> 'reason'; end if;

  v_fee := v.delivery_fee_cents; v_gst := v.gst_cents; v_total := v.total_cents;
  v_sched := _changes ?| array['delivery_date', 'delivery_window_id', 'specific_time'];
  if v_sched then
    -- staff are not held to the customer notice period; the fee is worked out again
    v_s := public.mini_buffet_schedule_evaluate(v_req, v.total_pax, false);
    if not (v_s ->> 'ok')::boolean then raise exception 'Delivery time is not valid (%)', v_s ->> 'reason'; end if;
    v_fee := (v_s ->> 'delivery_fee_cents')::integer;
    v_gst := round((v.food_subtotal_cents + v_fee) * v.gst_rate_bp / 10000.0)::integer;
    v_total := v.food_subtotal_cents + v_fee + v_gst;
    if v_total <> v.total_cents and (v.status not in ('AWAITING_PAYMENT', 'PAYMENT_FAILED') or v.paid_cents > 0) then
      raise exception 'This change would alter the price of an order that has been paid';
    end if;
  end if;

  v_cn := case when _changes ? 'customer_notes' then nullif(btrim(coalesce(_changes ->> 'customer_notes', '')), '') else v.customer_notes end;
  v_in := case when _changes ? 'internal_notes' then nullif(btrim(coalesce(_changes ->> 'internal_notes', '')), '') else v.internal_notes end;
  if length(coalesce(v_cn, '')) > 1000 or length(coalesce(v_in, '')) > 4000 then
    raise exception 'Notes are too long';
  end if;

  perform set_config('pu3.mini_buffet_action', 'staff_updated', true);
  update public.mini_buffet_orders
    set delivery_address = v_a ->> 'delivery_address', postal_code = v_a ->> 'postal_code',
        unit_number = v_a ->> 'unit_number', delivery_notes = v_a ->> 'delivery_notes',
        saved_address_id = case when _changes ?| array['delivery_address', 'postal_code', 'unit_number']
                                then null else saved_address_id end,
        delivery_contact_name = v_a ->> 'delivery_contact_name',
        delivery_contact_mobile = v_a ->> 'delivery_contact_mobile',
        customer_notes = v_cn, internal_notes = v_in
    where id = _order_id;
  if v_sched then
    update public.mini_buffet_orders
      set delivery_date = (v_s ->> 'delivery_date')::date,
          delivery_window_id = (v_s ->> 'delivery_window_id')::uuid,
          window_start = (v_s ->> 'window_start')::time, window_end = (v_s ->> 'window_end')::time,
          requested_specific_time = (v_s ->> 'requested_specific_time')::time,
          date_flag = (v_s ->> 'date_flag')::public.delivery_date_flag_type,
          delivery_fee_cents = v_fee, delivery_fee_breakdown = v_s -> 'delivery_fee_breakdown',
          gst_cents = v_gst, total_cents = v_total
      where id = _order_id;
  end if;
  if nullif(btrim(coalesce(_reason, '')), '') is not null then
    perform public.mini_buffet_log(_order_id, 'staff_update_reason',
      jsonb_build_object('reason', btrim(_reason), 'fields', (select jsonb_agg(k) from jsonb_object_keys(_changes) k)));
  end if;
  select * into v from public.mini_buffet_orders where id = _order_id;
  return public.mini_buffet_order_staff_view(v);
end $$;

create function public.staff_cancel_mini_buffet_order(_order_id uuid, _reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := public.food_order_require_manage();
begin
  if nullif(btrim(coalesce(_reason, '')), '') is null then raise exception 'A reason is required'; end if;
  return public.mini_buffet_order_staff_view(
    public.mini_buffet_cancel(_order_id, false, _reason, 'cancelled_by_staff'));
end $$;

-- Staff move an order only along the kitchen/delivery path. PAID and CONFIRMED come from payment only,
-- CANCELLED from the cancel function only.
create function public.staff_update_mini_buffet_status(
  _order_id uuid, _status public.mini_buffet_order_status, _note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := public.food_order_require_manage();
begin
  if _status is null or _status not in ('PAYMENT_FAILED', 'AWAITING_PAYMENT', 'PREPARING', 'OUT_FOR_DELIVERY', 'COMPLETED') then
    raise exception 'That status cannot be set here';
  end if;
  return public.mini_buffet_order_staff_view(
    public.mini_buffet_transition(_order_id, _status, 'status_changed', _note));
end $$;

-- Operational correction until online payment is connected: sets the total amount received so far.
create function public.staff_reconcile_mini_buffet_paid_total(
  _order_id uuid, _paid_total_cents integer, _method text default null,
  _reference text default null, _note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := public.food_order_require_manage();
begin
  return public.mini_buffet_order_staff_view(
    public.mini_buffet_apply_payment(_order_id, _paid_total_cents, _method, _reference, _note));
end $$;

-- ===== Who may call what =====
revoke execute on function public.mini_buffet_orders_audit() from public, anon, authenticated;
revoke execute on function public.mini_buffet_log(uuid, text, jsonb) from public, anon, authenticated;
revoke execute on function public.mini_buffet_reference_new() from public, anon, authenticated;
revoke execute on function public.mini_buffet_complimentary_items() from public, anon, authenticated;
revoke execute on function public.mini_buffet_address_evaluate(jsonb, uuid) from public, anon, authenticated;
revoke execute on function public.mini_buffet_schedule_evaluate(jsonb, integer, boolean, timestamptz) from public, anon, authenticated;
revoke execute on function public.mini_buffet_evaluate(jsonb, uuid, timestamptz) from public, anon, authenticated;
revoke execute on function public.mini_buffet_order_packages_json(uuid) from public, anon, authenticated;
revoke execute on function public.mini_buffet_order_customer_view(public.mini_buffet_orders) from public, anon, authenticated;
revoke execute on function public.mini_buffet_order_staff_view(public.mini_buffet_orders) from public, anon, authenticated;
revoke execute on function public.mini_buffet_transition(uuid, public.mini_buffet_order_status, text, text) from public, anon, authenticated;
revoke execute on function public.mini_buffet_apply_payment(uuid, integer, text, text, text) from public, anon, authenticated;
revoke execute on function public.mini_buffet_cancel(uuid, boolean, text, text) from public, anon, authenticated;
grant execute on function public.mini_buffet_apply_payment(uuid, integer, text, text, text) to service_role;

revoke execute on function public.get_mini_buffet_packages() from public;
revoke execute on function public.quote_mini_buffet_order(jsonb) from public;
revoke execute on function public.create_mini_buffet_order(jsonb, uuid) from public;
revoke execute on function public.lookup_mini_buffet_order(text, text, text) from public;
revoke execute on function public.customer_cancel_mini_buffet_order(text, text, text, text) from public;
grant execute on function public.get_mini_buffet_packages() to anon, authenticated, service_role;
grant execute on function public.quote_mini_buffet_order(jsonb) to anon, authenticated, service_role;
grant execute on function public.create_mini_buffet_order(jsonb, uuid) to anon, authenticated, service_role;
grant execute on function public.lookup_mini_buffet_order(text, text, text) to anon, authenticated, service_role;
grant execute on function public.customer_cancel_mini_buffet_order(text, text, text, text) to anon, authenticated, service_role;

revoke execute on function public.get_my_mini_buffet_orders() from public, anon;
revoke execute on function public.staff_update_mini_buffet_order(uuid, jsonb, text) from public, anon;
revoke execute on function public.staff_cancel_mini_buffet_order(uuid, text) from public, anon;
revoke execute on function public.staff_update_mini_buffet_status(uuid, public.mini_buffet_order_status, text) from public, anon;
revoke execute on function public.staff_reconcile_mini_buffet_paid_total(uuid, integer, text, text, text) from public, anon;
grant execute on function public.get_my_mini_buffet_orders() to authenticated, service_role;
grant execute on function public.staff_update_mini_buffet_order(uuid, jsonb, text) to authenticated, service_role;
grant execute on function public.staff_cancel_mini_buffet_order(uuid, text) to authenticated, service_role;
grant execute on function public.staff_update_mini_buffet_status(uuid, public.mini_buffet_order_status, text) to authenticated, service_role;
grant execute on function public.staff_reconcile_mini_buffet_paid_total(uuid, integer, text, text, text) to authenticated, service_role;
