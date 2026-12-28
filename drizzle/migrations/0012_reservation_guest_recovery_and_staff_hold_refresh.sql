-- 1. Signed-in customers also see their own earlier guest bookings.
--    Same signature; only the WHERE clause grows. Read-only: no customer_id is rewritten.
create or replace function public.get_my_reservations()
returns jsonb
language plpgsql
stable security definer
set search_path to 'public'
as $function$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(public.reservation_customer_view(r) order by r.reservation_date desc, r.start_time desc)
    from public.reservations r
    where
      -- A. bookings already linked to the caller's customer record
      r.customer_id in (select a.customer_id from public.customer_accounts a where a.user_id = v_uid)
      -- B. unlinked guest bookings whose email AND mobile both match the caller:
      --    verified sign-in email + mobile of the linked customer profile. Never one alone.
      or (r.customer_id is null
          and r.guest_email is not null and r.guest_mobile is not null
          and exists (
            select 1
            from auth.users u
            join public.customer_accounts a on a.user_id = u.id
            join public.customers c on c.id = a.customer_id
            where u.id = v_uid
              and u.email_confirmed_at is not null
              and length(btrim(coalesce(u.email, ''))) > 0
              and lower(btrim(r.guest_email)) = lower(btrim(u.email))
              and length(public.normalise_sg_phone(c.phone)) > 0
              and public.normalise_sg_phone(r.guest_mobile) = public.normalise_sg_phone(c.phone)))
  ), '[]'::jsonb);
end $function$;

-- 2. Staff reads: store lapsed deposit holds as EXPIRED through the existing expiry step.
create function public.staff_refresh_reservation_holds()
returns integer
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null
     or not (public.has_permission(v_uid, 'reservations.read')
             or public.has_permission(v_uid, 'reservations.manage')) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return public.expire_reservation_holds();
end $function$;

revoke all on function public.staff_refresh_reservation_holds() from public, anon;
grant execute on function public.staff_refresh_reservation_holds() to authenticated, service_role;

comment on function public.staff_refresh_reservation_holds() is
  'Staff (reservations.read / reservations.manage) run the existing lazy hold expiry before reading lists.';