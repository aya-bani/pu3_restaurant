-- Same-day cutoff grouping correction (Stage 3A). No schema change.
-- Lunch group  = fulfilment at or before 2:00 PM (windows 11-12, 12-1, 1-2; pickup up to 2:00 PM) -> order before 9:00 AM.
-- Evening group = fulfilment after 2:00 PM (windows 4-5, 5-6, 6-7; pickup after 2:00 PM)          -> order before 2:00 PM.
-- The dividing line is a setting; the old 12:00 PM "morning ends" setting is no longer read.

insert into public.food_order_settings (key, value_int, description) values
  ('same_day_early_group_until_minutes', 840,
   'Same-day cutoff grouping: fulfilment (delivery window start, specific time or pickup time) at or before this many minutes after midnight belongs to the lunch group (840 = 2:00 PM); anything later belongs to the evening group');

update public.food_order_settings
   set description = 'NO LONGER USED: replaced by same_day_early_group_until_minutes. Was: fulfilment before this counts as morning (720 = 12:00 PM)'
 where key = 'morning_ends_minutes';

update public.food_order_settings
   set description = 'Same-day lunch group (delivery windows 11-12, 12-1, 1-2; pickup at or before 2:00 PM): order before this many minutes after midnight (540 = 9:00 AM)'
 where key = 'same_day_cutoff_morning_minutes';

update public.food_order_settings
   set description = 'Same-day evening group (delivery windows 4-5, 5-6, 6-7; pickup after 2:00 PM): order before this many minutes after midnight (840 = 2:00 PM)'
 where key = 'same_day_cutoff_afternoon_minutes';

-- Change exactly one comparison inside food_order_evaluate; everything else in the function stays byte-for-byte.
do $mig$
declare
  v_old text := pg_get_functiondef('public.food_order_evaluate(jsonb,uuid,boolean,timestamptz)'::regprocedure);
  v_new text;
begin
  v_new := replace(v_old,
    '< public.food_order_setting(''morning_ends_minutes'')',
    '<= public.food_order_setting(''same_day_early_group_until_minutes'')');
  if v_new = v_old or position('morning_ends_minutes' in v_new) > 0 then
    raise exception 'food_order_evaluate: the cutoff comparison was not found as expected';
  end if;
  execute v_new;
end $mig$;