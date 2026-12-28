-- Rule check for the per-item minimum quantity. Run it as one statement with the data-change
-- tool. It always ends with an exception so every row it creates is rolled back:
--   "MINIMUM QUANTITY TESTS PASSED - all test rows rolled back"  = success
--   "FAIL n: ..."                                                = that rule is broken
-- Needs the owner account. It adds a temporary menu category and items; it never calls
-- place_tingkat_order.
do $$
declare
  o uuid; cat uuid; item_a uuid; item_v uuid; id_o uuid;
  d1 date := (now() at time zone 'Asia/Singapore')::date + 7;
  base jsonb; q jsonb; r jsonb; v jsonb; b jsonb; snap_before jsonb; snap_after jsonb;
  qty integer; ok boolean;
  n_res integer; n_tk integer; n_cust integer; n_links integer; n_addr integer; n_pay integer; n_orders integer;
  row_o public.food_orders; row_o2 public.food_orders;
begin
  select r_.user_id into o from public.user_roles r_ where r_.role = 'admin' order by r_.user_id limit 1;
  if o is null then raise exception 'SETUP: need the owner account'; end if;
  select count(*) into n_res from public.reservations;
  select count(*) into n_tk from public.tingkat_orders;
  select count(*) into n_cust from public.customers;
  select count(*) into n_links from public.customer_accounts;
  select count(*) into n_addr from public.customer_addresses;
  select count(*) into n_pay from public.payments;
  select count(*) into n_orders from public.food_orders;

  insert into public.menu_categories (name) values ('ZZ Min Test Category') returning id into cat;
  insert into public.menu_items (category_id, name, base_price_cents, gst_applicable)
    values (cat, 'ZZ Min Plain', 1000, true) returning id into item_a;
  insert into public.menu_items (category_id, name, base_price_cents, gst_applicable, minimum_quantity)
    values (cat, 'ZZ Min Set Meal', 800, true, 10) returning id into item_v;
  if (select minimum_quantity from public.menu_items where id = item_a) <> 1 then
    raise exception 'FAIL 1: default minimum is not 1'; end if;

  -- a minimum below 1 cannot be stored
  ok := false;
  begin update public.menu_items set minimum_quantity = 0 where id = item_a;
  exception when check_violation then ok := true; end;
  if not ok then raise exception 'FAIL 0: a minimum of 0 was stored'; end if;

  base := jsonb_build_object('order_type', 'TAKEAWAY', 'fulfilment_date', d1, 'pickup_time', '12:15',
    'guest_name', 'Guest Min', 'guest_email', 'guest.min@example.com', 'guest_mobile', '91240077');

  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  set local role anon;

  -- ===== 1: default minimum 1 accepts quantity 1 =====
  q := public.quote_food_order(base || jsonb_build_object('items',
        jsonb_build_array(jsonb_build_object('menu_item_id', item_a, 'quantity', 1))));
  if not (q ->> 'ok')::boolean or (q ->> 'subtotal_cents')::int <> 1000 then raise exception 'FAIL 1: %', q; end if;

  -- ===== 2, 3: minimum 10 refuses 1 and 9, naming the item =====
  foreach qty in array array[1, 9] loop
    q := public.quote_food_order(base || jsonb_build_object('items',
          jsonb_build_array(jsonb_build_object('menu_item_id', item_v, 'quantity', qty))));
    b := q -> 'below_minimum_items' -> 0;
    if (q ->> 'ok')::boolean or q ->> 'reason' <> 'below_minimum_quantity'
       or jsonb_array_length(q -> 'below_minimum_items') <> 1
       or b ->> 'menu_item_id' <> item_v::text or b ->> 'item_name' <> 'ZZ Min Set Meal'
       or (b ->> 'minimum_quantity')::int <> 10 or (b ->> 'quantity')::int <> qty
       or q ? 'total_cents' then
      raise exception 'FAIL 2/3: quantity % gave %', qty, q; end if;
  end loop;

  -- ===== 4, 5: 10 and 11 are accepted =====
  foreach qty in array array[10, 11] loop
    q := public.quote_food_order(base || jsonb_build_object('items',
          jsonb_build_array(jsonb_build_object('menu_item_id', item_v, 'quantity', qty))));
    if not (q ->> 'ok')::boolean or (q ->> 'subtotal_cents')::int <> 800 * qty then
      raise exception 'FAIL 4/5: quantity % gave %', qty, q; end if;
  end loop;

  -- lines of the same item count together; other items do not count towards it
  q := public.quote_food_order(base || jsonb_build_object('items', jsonb_build_array(
        jsonb_build_object('menu_item_id', item_v, 'quantity', 5), jsonb_build_object('menu_item_id', item_v, 'quantity', 5))));
  if not (q ->> 'ok')::boolean then raise exception 'FAIL 4b: 5 + 5 refused: %', q; end if;
  q := public.quote_food_order(base || jsonb_build_object('items', jsonb_build_array(
        jsonb_build_object('menu_item_id', item_v, 'quantity', 4), jsonb_build_object('menu_item_id', item_v, 'quantity', 5),
        jsonb_build_object('menu_item_id', item_a, 'quantity', 20))));
  if q ->> 'reason' <> 'below_minimum_quantity' or (q -> 'below_minimum_items' -> 0 ->> 'quantity')::int <> 9 then
    raise exception 'FAIL 3b: 4 + 5 accepted: %', q; end if;

  -- ===== 6: values sent by the browser cannot get round the minimum =====
  q := public.quote_food_order(base || jsonb_build_object('minimum_quantity', 1, 'skip_minimum', true, 'items',
        jsonb_build_array(jsonb_build_object('menu_item_id', item_v, 'quantity', 9, 'minimum_quantity', 1,
                                             'item_name', 'ZZ Min Plain', 'total_quantity', 10))));
  if q ->> 'reason' <> 'below_minimum_quantity' then raise exception 'FAIL 6: quote bypassed: %', q; end if;
  r := public.create_food_order(base || jsonb_build_object('minimum_quantity', 1, 'items',
        jsonb_build_array(jsonb_build_object('menu_item_id', item_v, 'quantity', 9, 'minimum_quantity', 1))), gen_random_uuid());
  if (r ->> 'created')::boolean or r ->> 'reason' <> 'below_minimum_quantity' or r ? 'order'
     or r -> 'below_minimum_items' -> 0 ->> 'menu_item_id' <> item_v::text
     or (r -> 'below_minimum_items' -> 0 ->> 'minimum_quantity')::int <> 10 then
    raise exception 'FAIL 6: order bypassed: %', r; end if;

  -- ===== 7: the menu shows the minimum =====
  select i into v from jsonb_array_elements(public.get_food_menu()) c, jsonb_array_elements(c -> 'items') i
    where i ->> 'id' = item_v::text;
  if (v ->> 'minimum_quantity')::int is distinct from 10 then raise exception 'FAIL 7: %', v; end if;
  select i into v from jsonb_array_elements(public.get_food_menu()) c, jsonb_array_elements(c -> 'items') i
    where i ->> 'id' = item_a::text;
  if (v ->> 'minimum_quantity')::int is distinct from 1 then raise exception 'FAIL 7: %', v; end if;

  -- ===== 8: a later change of minimum leaves a placed order alone =====
  r := public.create_food_order(base || jsonb_build_object('items',
        jsonb_build_array(jsonb_build_object('menu_item_id', item_v, 'quantity', 10))), gen_random_uuid());
  if not (r ->> 'created')::boolean then raise exception 'FAIL 8: order of 10 refused: %', r; end if;
  reset role;
  if (select count(*) from public.food_orders) <> n_orders + 1 then
    raise exception 'FAIL 6: a refused order was saved'; end if;
  select * into row_o from public.food_orders where order_reference = r -> 'order' ->> 'order_reference';
  id_o := row_o.id;
  select jsonb_agg(to_jsonb(i) order by i.position) into snap_before from public.food_order_items i where i.order_id = id_o;
  if (snap_before -> 0 ->> 'quantity')::int <> 10 or (snap_before -> 0 ->> 'line_total_cents')::int <> 8000 then
    raise exception 'FAIL 8: snapshot %', snap_before; end if;

  update public.menu_items set minimum_quantity = 20 where id = item_v;
  select jsonb_agg(to_jsonb(i) order by i.position) into snap_after from public.food_order_items i where i.order_id = id_o;
  select * into row_o2 from public.food_orders where id = id_o;
  if snap_after is distinct from snap_before or to_jsonb(row_o2) is distinct from to_jsonb(row_o) then
    raise exception 'FAIL 8: the placed order changed'; end if;

  set local role anon;
  q := public.quote_food_order(base || jsonb_build_object('items',
        jsonb_build_array(jsonb_build_object('menu_item_id', item_v, 'quantity', 10))));
  if q ->> 'reason' <> 'below_minimum_quantity' or (q -> 'below_minimum_items' -> 0 ->> 'minimum_quantity')::int <> 20 then
    raise exception 'FAIL 8: new minimum not applied to a new quote: %', q; end if;
  v := public.lookup_food_order(row_o.order_reference, '91240077', 'guest.min@example.com');
  if v is null or v::text not like '%ZZ Min Set Meal%' then raise exception 'FAIL 8: placed order no longer readable: %', v; end if;
  reset role;

  -- staff-created orders follow the same minimum (bypassing the cutoff does not bypass it)
  perform set_config('request.jwt.claims', json_build_object('sub', o, 'role', 'authenticated')::text, true);
  set local role authenticated;
  r := public.staff_create_food_order(base || jsonb_build_object('items',
        jsonb_build_array(jsonb_build_object('menu_item_id', item_v, 'quantity', 19))), true, null);
  if (r ->> 'created')::boolean or r ->> 'reason' <> 'below_minimum_quantity' then
    raise exception 'FAIL 6: staff order bypassed: %', r; end if;
  reset role;

  -- ===== 10, 11, 12: everything else untouched =====
  if (select count(*) from public.reservations) <> n_res or (select count(*) from public.tingkat_orders) <> n_tk
     or (select count(*) from public.customers) <> n_cust or (select count(*) from public.customer_accounts) <> n_links
     or (select count(*) from public.customer_addresses) <> n_addr or (select count(*) from public.payments) <> n_pay then
    raise exception 'FAIL 10-12: another area changed'; end if;

  raise exception 'MINIMUM QUANTITY TESTS PASSED - all test rows rolled back';
end $$;
