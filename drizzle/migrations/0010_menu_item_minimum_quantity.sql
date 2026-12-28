-- Minimum order quantity per menu item (additive).
ALTER TABLE public.menu_items
  ADD COLUMN minimum_quantity integer NOT NULL DEFAULT 1;
ALTER TABLE public.menu_items
  ADD CONSTRAINT menu_items_minimum_quantity_check CHECK (minimum_quantity >= 1);
COMMENT ON COLUMN public.menu_items.minimum_quantity IS
  'Smallest total quantity of this item one order may contain. Enforced in food_order_evaluate.';

-- Menu: each item now carries minimum_quantity.
CREATE OR REPLACE FUNCTION public.get_food_menu()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id, 'name', c.name, 'description', c.description,
      'items', coalesce((select jsonb_agg(jsonb_build_object(
          'id', i.id, 'name', i.name, 'description', i.description, 'base_price_cents', i.base_price_cents,
          'gst_applicable', i.gst_applicable, 'is_available', i.is_available,
          'minimum_quantity', i.minimum_quantity,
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
$function$;

-- Rules: refuse when an item's total quantity is below its minimum.
CREATE OR REPLACE FUNCTION public.food_order_evaluate(_order jsonb, _uid uuid, _public boolean, _now timestamp with time zone DEFAULT now())
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  v_below jsonb;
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
           <= public.food_order_setting('same_day_early_group_until_minutes')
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

  -- ----- minimum quantity per item (lines of the same item count together) -----
  select jsonb_agg(jsonb_build_object('menu_item_id', mi.id, 'item_name', mi.name,
                                      'minimum_quantity', mi.minimum_quantity, 'quantity', s.qty)
                   order by mi.name, mi.id)
    into v_below
    from (select (l ->> 'menu_item_id')::uuid as id, sum((l ->> 'quantity')::integer)::integer as qty
          from jsonb_array_elements(v_lines) l group by 1) s
    join public.menu_items mi on mi.id = s.id
    where s.qty < mi.minimum_quantity;
  if v_below is not null then
    return jsonb_build_object('ok', false, 'reason', 'below_minimum_quantity', 'below_minimum_items', v_below);
  end if;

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
end $function$;

-- Saving an order: a refusal now passes on which items are below their minimum.
CREATE OR REPLACE FUNCTION public.food_order_place(_order jsonb, _request_id uuid, _public boolean, _staff_actor uuid, _now timestamp with time zone DEFAULT now())
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    return jsonb_build_object('created', false, 'reason', v_eval ->> 'reason')
      || case when v_eval ? 'below_minimum_items'
              then jsonb_build_object('below_minimum_items', v_eval -> 'below_minimum_items') else '{}'::jsonb end;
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
end $function$;