-- ===== Stage 2A: reservation foundation (additive; no existing object is modified) =====

create type public.reservation_status as enum (
  'PENDING_REVIEW', 'AWAITING_DEPOSIT', 'DEPOSIT_SUBMITTED', 'CONFIRMED',
  'REJECTED', 'CANCELLED', 'EXPIRED', 'LARGE_PARTY_INQUIRY');
create type public.reservation_deposit_status as enum (
  'NOT_REQUIRED', 'PENDING', 'SUBMITTED', 'VERIFIED', 'REJECTED');
create type public.reservation_preorder_status as enum (
  'NOT_SUBMITTED', 'SUBMITTED', 'WAIVED');

-- Customer-facing reference: random, not sequential, because guests look a booking up with it.
create function public.reservation_reference_new()
returns text language plpgsql volatile set search_path = public as $$
declare
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_bytes bytea;
  v_ref text;
begin
  loop
    v_bytes := uuid_send(gen_random_uuid());
    v_ref := 'PU3R-';
    for i in 0..5 loop
      v_ref := v_ref || substr(v_alphabet, (get_byte(v_bytes, i) % 32) + 1, 1);
    end loop;
    v_ref := v_ref || substr(v_alphabet, (get_byte(v_bytes, 10) % 32) + 1, 1)
                   || substr(v_alphabet, (get_byte(v_bytes, 11) % 32) + 1, 1);
    exit when not exists (select 1 from public.reservations where reservation_reference = v_ref);
  end loop;
  return v_ref;
end $$;

-- ===== Date overrides =====
create table public.reservation_date_overrides (
  id uuid primary key default gen_random_uuid(),
  reservation_date date not null unique,
  online_booking_disabled boolean not null default false,
  capacity_override integer check (capacity_override is null or capacity_override >= 0),
  public_note text check (public_note is null or length(public_note) <= 500),
  internal_note text check (internal_note is null or length(internal_note) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
revoke all on public.reservation_date_overrides from anon, authenticated;
grant select, insert, update, delete on public.reservation_date_overrides to authenticated;
grant all on public.reservation_date_overrides to service_role;
alter table public.reservation_date_overrides enable row level security;

create policy "Reservation staff can view date overrides" on public.reservation_date_overrides
  for select to authenticated
  using ((select public.has_permission((select auth.uid()), 'reservations.read'))
      or (select public.has_permission((select auth.uid()), 'reservations.manage')));
create policy "Reservation managers can add date overrides" on public.reservation_date_overrides
  for insert to authenticated
  with check ((select public.has_permission((select auth.uid()), 'reservations.manage')));
create policy "Reservation managers can change date overrides" on public.reservation_date_overrides
  for update to authenticated
  using ((select public.has_permission((select auth.uid()), 'reservations.manage')))
  with check ((select public.has_permission((select auth.uid()), 'reservations.manage')));
create policy "Reservation managers can remove date overrides" on public.reservation_date_overrides
  for delete to authenticated
  using ((select public.has_permission((select auth.uid()), 'reservations.manage')));

create trigger reservation_date_overrides_set_updated_at
  before update on public.reservation_date_overrides
  for each row execute function public.set_updated_at();
create trigger reservation_date_overrides_audit
  after insert or update or delete on public.reservation_date_overrides
  for each row execute function public.audit_row_change();

-- ===== Reservations =====
create table public.reservations (
  id uuid primary key default gen_random_uuid(),
  reservation_reference text not null unique default public.reservation_reference_new(),
  customer_id uuid references public.customers(id),
  guest_name text not null check (length(btrim(guest_name)) between 1 and 100),
  guest_email text check (guest_email is null or length(guest_email) <= 255),
  guest_mobile text check (guest_mobile is null or length(guest_mobile) <= 20),
  reservation_date date not null,
  start_time time not null,
  end_time time not null,
  pax integer not null check (pax > 0),
  status public.reservation_status not null,
  requires_deposit boolean not null default false,
  deposit_amount_cents integer not null default 0 check (deposit_amount_cents >= 0),
  deposit_status public.reservation_deposit_status not null default 'NOT_REQUIRED',
  hold_expires_at timestamptz,
  deposit_submitted_at timestamptz,
  deposit_proof_reference text check (deposit_proof_reference is null or length(deposit_proof_reference) <= 200),
  deposit_verified_at timestamptz,
  deposit_verified_by uuid,
  requires_preorder boolean not null default false,
  preorder_status public.reservation_preorder_status not null default 'NOT_SUBMITTED',
  review_reason text,
  reviewed_at timestamptz,
  reviewed_by uuid,
  cancelled_at timestamptz,
  cancelled_by uuid,
  cancellation_reason text,
  customer_notes text check (customer_notes is null or length(customer_notes) <= 1000),
  internal_notes text,
  created_by uuid,
  client_request_id uuid unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint reservations_time_order check (end_time > start_time),
  constraint reservations_deposit_amount check (not requires_deposit or deposit_amount_cents > 0),
  constraint reservations_hold_when_awaiting check (status <> 'AWAITING_DEPOSIT' or hold_expires_at is not null),
  constraint reservations_has_contact check (customer_id is not null or guest_mobile is not null or guest_email is not null)
);
create index reservations_date_time_idx on public.reservations (reservation_date, start_time);
create index reservations_customer_id_idx on public.reservations (customer_id);
create index reservations_open_holds_idx on public.reservations (hold_expires_at) where status = 'AWAITING_DEPOSIT';

-- Staff read the table; customers and guests never do (internal notes live here).
revoke all on public.reservations from anon, authenticated;
grant select on public.reservations to authenticated;
grant all on public.reservations to service_role;
alter table public.reservations enable row level security;
create policy "Reservation staff can view reservations" on public.reservations
  for select to authenticated
  using ((select public.has_permission((select auth.uid()), 'reservations.read'))
      or (select public.has_permission((select auth.uid()), 'reservations.manage')));

create trigger reservations_set_updated_at
  before update on public.reservations
  for each row execute function public.set_updated_at();

-- Audit entries carry the action that caused the change; system changes (expiry) have no actor.
create function public.reservations_audit()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_before jsonb;
  v_after jsonb;
  v_action text := nullif(current_setting('pu3.reservation_action', true), '');
begin
  if tg_op <> 'INSERT' then v_before := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then v_after := to_jsonb(new); end if;
  if tg_op = 'UPDATE' and (v_before - 'updated_at') = (v_after - 'updated_at') then
    return null;
  end if;
  insert into public.audit_log (actor_user_id, action, entity_type, entity_id, before_data, after_data)
  values (
    case when current_setting('pu3.reservation_system', true) = '1' then null else auth.uid() end,
    'reservations.' || coalesce(v_action,
      case tg_op when 'INSERT' then 'created' when 'UPDATE' then 'updated' else 'deleted' end),
    'reservations',
    coalesce(v_after ->> 'id', v_before ->> 'id'),
    v_before,
    v_after
  );
  return null;
end $$;
create trigger reservations_audit
  after insert or update or delete on public.reservations
  for each row execute function public.reservations_audit();

-- ===== Rules: one place decides hours, notice, capacity, deposit, review and preorder =====
-- _public = true applies the online booking rules; staff calls pass false and only get the
-- capacity answer. _now exists so the rule check can be tested at a chosen time.
create function public.reservation_rules(
  _date date, _start time, _pax integer, _exclude uuid, _public boolean, _now timestamptz default now())
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_today date := (_now at time zone 'Asia/Singapore')::date;
  v_end time;
  v_ovr public.reservation_date_overrides;
  v_capacity integer;
  v_peak integer;
  v_remaining integer;
  v_tier text;
  v_reason text;
begin
  if _date is null or _start is null or _pax is null or _pax < 1 or _pax > 500
     or _start > time '22:29' then
    return jsonb_build_object('ok', false, 'reason', 'invalid_request');
  end if;
  v_end := _start + interval '90 minutes';
  v_tier := case when _pax <= 9 then 'SMALL' when _pax <= 25 then 'DEPOSIT'
                 when _pax <= 50 then 'REVIEW' else 'LARGE_PARTY' end;
  select * into v_ovr from public.reservation_date_overrides where reservation_date = _date;
  v_capacity := coalesce(v_ovr.capacity_override, 50);

  if _public then
    v_reason := case
      when extract(second from _start) <> 0 or extract(minute from _start)::integer % 15 <> 0
        then 'invalid_time_increment'
      when _start < time '10:30' or _start > time '19:30' then 'outside_booking_hours'
      when _date < v_today then 'date_in_past'
      when _date > (v_today + interval '3 months')::date then 'too_far_ahead'
      when coalesce(v_ovr.online_booking_disabled, false) then 'online_booking_closed'
      when _pax >= 10 and _date < v_today + 1 then 'needs_one_day_notice'
      when _pax < 10 and ((_date + _start) at time zone 'Asia/Singapore') < _now + interval '2 hours'
        then 'needs_two_hours_notice'
    end;
  end if;

  -- Peak pax seated at any moment of the 90-minute window, counting only bookings that hold capacity.
  with active as (
    select r.start_time, r.end_time, r.pax
    from public.reservations r
    where r.reservation_date = _date
      and (_exclude is null or r.id <> _exclude)
      and r.start_time < v_end and r.end_time > _start
      and (r.status in ('CONFIRMED', 'PENDING_REVIEW', 'DEPOSIT_SUBMITTED')
           or (r.status = 'AWAITING_DEPOSIT' and r.hold_expires_at > _now))
  ), points as (
    select _start as t
    union
    select a.start_time from active a where a.start_time > _start
  )
  select coalesce(max((select coalesce(sum(a.pax), 0) from active a
                       where a.start_time <= p.t and a.end_time > p.t)), 0)
    into v_peak from points p;
  v_remaining := greatest(v_capacity - v_peak, 0);

  if v_reason is null and _pax > v_remaining and not (_public and v_tier = 'LARGE_PARTY') then
    v_reason := 'no_capacity';
  end if;

  return jsonb_build_object(
    'ok', v_reason is null,
    'reason', v_reason,
    'tier', v_tier,
    'remaining_capacity', v_remaining,
    'requires_review', v_tier in ('REVIEW', 'LARGE_PARTY'),
    'requires_deposit', v_tier in ('DEPOSIT', 'REVIEW'),
    'deposit_amount_cents', case when v_tier in ('DEPOSIT', 'REVIEW') then 5000 else 0 end,
    'requires_preorder', _start >= time '18:15',
    'large_party', v_tier = 'LARGE_PARTY',
    'public_note', case when v_reason = 'online_booking_closed' then v_ovr.public_note end);
end $$;

-- What a customer may see of a booking: no internal notes, no staff ids, no contact details.
create function public.reservation_customer_view(_r public.reservations)
returns jsonb language sql stable set search_path = public as $$
  select jsonb_build_object(
    'reservation_reference', _r.reservation_reference,
    'guest_name', _r.guest_name,
    'reservation_date', _r.reservation_date,
    'start_time', to_char(_r.start_time, 'HH24:MI'),
    'end_time', to_char(_r.end_time, 'HH24:MI'),
    'pax', _r.pax,
    'status', case when _r.status = 'AWAITING_DEPOSIT' and _r.hold_expires_at <= now()
                   then 'EXPIRED' else _r.status::text end,
    'requires_deposit', _r.requires_deposit,
    'deposit_amount_cents', _r.deposit_amount_cents,
    'deposit_status', _r.deposit_status,
    'hold_expires_at', _r.hold_expires_at,
    'requires_preorder', _r.requires_preorder,
    'preorder_status', _r.preorder_status,
    'customer_notes', _r.customer_notes,
    'created_at', _r.created_at)
$$;

-- Marks unpaid holds past their 15 minutes as EXPIRED. Capacity never depends on this having
-- run (the rules ignore an expired hold); it keeps the stored status truthful.
-- One lock serialises every reservation write so capacity cannot be oversold.
create function public.expire_reservation_holds()
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_rows integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('pu3:reservations', 0));
  perform set_config('pu3.reservation_action', 'expired', true);
  perform set_config('pu3.reservation_system', '1', true);
  update public.reservations set status = 'EXPIRED'
    where status = 'AWAITING_DEPOSIT' and hold_expires_at <= now();
  get diagnostics v_rows = row_count;
  perform set_config('pu3.reservation_action', '', true);
  perform set_config('pu3.reservation_system', '0', true);
  return v_rows;
end $$;

-- ===== Public functions =====
create function public.check_reservation_availability(_reservation_date date, _start_time time, _pax integer)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'available', coalesce((r ->> 'ok')::boolean, false),
    'reason', r -> 'reason',
    'remaining_capacity', r -> 'remaining_capacity',
    'requires_manual_review', r -> 'requires_review',
    'requires_deposit', r -> 'requires_deposit',
    'deposit_amount_cents', r -> 'deposit_amount_cents',
    'requires_preorder', r -> 'requires_preorder',
    'large_party_inquiry', r -> 'large_party',
    'note', r -> 'public_note')
  from (select public.reservation_rules(_reservation_date, _start_time, _pax, null, true) as r) s
$$;

create function public.create_reservation(
  _reservation_date date, _start_time time, _pax integer,
  _guest_name text default null, _guest_email text default null, _guest_mobile text default null,
  _customer_notes text default null, _request_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_customer public.customers;
  v_name text;
  v_email text;
  v_mobile text;
  v_notes text := nullif(btrim(coalesce(_customer_notes, '')), '');
  v_rules jsonb;
  v_tier text;
  v_row public.reservations;
begin
  -- A signed-in customer is attached to the customer record they are already linked to.
  -- Nobody is linked, created or claimed here; guests stay guests.
  if v_uid is not null then
    select c.* into v_customer from public.customer_accounts a
      join public.customers c on c.id = a.customer_id where a.user_id = v_uid;
  end if;
  v_name := btrim(coalesce(nullif(btrim(_guest_name), ''), v_customer.full_name, ''));
  v_email := lower(btrim(coalesce(nullif(btrim(_guest_email), ''), v_customer.email, '')));
  v_mobile := public.normalise_sg_phone(coalesce(nullif(btrim(_guest_mobile), ''), v_customer.phone));

  if _reservation_date is null or _start_time is null or _pax is null or _pax < 1 or _pax > 500 then
    raise exception 'Invalid reservation request';
  end if;
  if length(v_name) not between 1 and 100 then raise exception 'Invalid name'; end if;
  if length(v_email) > 255 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Invalid email'; end if;
  if v_mobile !~ '^[3689][0-9]{7}$' then raise exception 'Invalid phone'; end if;
  if length(coalesce(v_notes, '')) > 1000 then raise exception 'Invalid notes'; end if;

  -- Takes the reservation lock, so everything below sees every committed booking.
  perform public.expire_reservation_holds();

  if _request_id is not null then
    select * into v_row from public.reservations where client_request_id = _request_id;
    if found then
      if v_row.guest_mobile is distinct from v_mobile then raise exception 'Invalid reservation request'; end if;
      return jsonb_build_object('created', true, 'duplicate', true) || public.reservation_customer_view(v_row);
    end if;
  end if;

  v_rules := public.reservation_rules(_reservation_date, _start_time, _pax, null, true);
  if not (v_rules ->> 'ok')::boolean then
    return jsonb_build_object('created', false, 'reason', v_rules -> 'reason',
      'remaining_capacity', v_rules -> 'remaining_capacity', 'note', v_rules -> 'public_note');
  end if;
  v_tier := v_rules ->> 'tier';

  perform set_config('pu3.reservation_action', 'created', true);
  insert into public.reservations (
    customer_id, guest_name, guest_email, guest_mobile, reservation_date, start_time, end_time, pax,
    status, requires_deposit, deposit_amount_cents, deposit_status, hold_expires_at,
    requires_preorder, customer_notes, created_by, client_request_id)
  values (
    v_customer.id, v_name, v_email, v_mobile, _reservation_date, _start_time,
    _start_time + interval '90 minutes', _pax,
    case v_tier when 'SMALL' then 'CONFIRMED' when 'DEPOSIT' then 'AWAITING_DEPOSIT'
                when 'REVIEW' then 'PENDING_REVIEW' else 'LARGE_PARTY_INQUIRY' end::public.reservation_status,
    (v_rules ->> 'requires_deposit')::boolean,
    (v_rules ->> 'deposit_amount_cents')::integer,
    case when (v_rules ->> 'requires_deposit')::boolean then 'PENDING' else 'NOT_REQUIRED' end::public.reservation_deposit_status,
    case when v_tier = 'DEPOSIT' then now() + interval '15 minutes' end,
    (v_rules ->> 'requires_preorder')::boolean,
    v_notes, v_uid, _request_id)
  returning * into v_row;
  perform set_config('pu3.reservation_action', '', true);

  return jsonb_build_object('created', true, 'duplicate', false) || public.reservation_customer_view(v_row);
end $$;

-- Reference + matching mobile or email. Null whichever part is wrong.
create function public.lookup_reservation(_reference text, _contact text)
returns jsonb language sql stable security definer set search_path = public as $$
  select public.reservation_customer_view(r)
  from public.reservations r
  where r.reservation_reference = upper(btrim(coalesce(_reference, '')))
    and length(btrim(coalesce(_contact, ''))) > 0
    and (r.guest_mobile = public.normalise_sg_phone(_contact)
         or lower(r.guest_email) = lower(btrim(_contact)))
$$;

create function public.submit_reservation_deposit(_reference text, _contact text default null, _proof_reference text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_row public.reservations;
  v_proof text := nullif(btrim(coalesce(_proof_reference, '')), '');
begin
  if length(coalesce(v_proof, '')) > 200 then raise exception 'Invalid payment reference'; end if;
  perform public.expire_reservation_holds();
  select r.* into v_row from public.reservations r
    where r.reservation_reference = upper(btrim(coalesce(_reference, '')))
      and r.status = 'AWAITING_DEPOSIT'
      and ((length(btrim(coalesce(_contact, ''))) > 0
            and (r.guest_mobile = public.normalise_sg_phone(_contact)
                 or lower(r.guest_email) = lower(btrim(_contact))))
           or (v_uid is not null and r.customer_id in (
                 select a.customer_id from public.customer_accounts a where a.user_id = v_uid)))
    for update;
  if not found then
    return jsonb_build_object('submitted', false);
  end if;
  perform set_config('pu3.reservation_action', 'deposit_submitted', true);
  update public.reservations
    set status = 'DEPOSIT_SUBMITTED', deposit_status = 'SUBMITTED', deposit_submitted_at = now(),
        deposit_proof_reference = v_proof, hold_expires_at = null
    where id = v_row.id returning * into v_row;
  perform set_config('pu3.reservation_action', '', true);
  return jsonb_build_object('submitted', true) || public.reservation_customer_view(v_row);
end $$;

create function public.get_my_reservations()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(public.reservation_customer_view(r) order by r.reservation_date desc, r.start_time desc)
    from public.reservations r
    where r.customer_id in (select a.customer_id from public.customer_accounts a where a.user_id = v_uid)
  ), '[]'::jsonb);
end $$;

-- ===== Staff actions (reservations.manage; admins pass) =====
create function public.reservation_require_manage()
returns uuid language plpgsql stable security definer set search_path = public as $$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null or not public.has_permission(v_actor, 'reservations.manage') then
    raise exception 'Not allowed to manage reservations' using errcode = '42501';
  end if;
  return v_actor;
end $$;

create function public.staff_approve_reservation_review(_reservation_id uuid, _note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := public.reservation_require_manage();
  v_row public.reservations;
begin
  perform public.expire_reservation_holds();
  select * into v_row from public.reservations where id = _reservation_id for update;
  if not found then raise exception 'Reservation not found'; end if;
  if v_row.status <> 'PENDING_REVIEW' then raise exception 'Reservation is not waiting for review'; end if;
  perform set_config('pu3.reservation_action', 'review_approved', true);
  update public.reservations
    set status = 'AWAITING_DEPOSIT', requires_deposit = true,
        deposit_amount_cents = case when deposit_amount_cents > 0 then deposit_amount_cents else 5000 end,
        deposit_status = 'PENDING', hold_expires_at = now() + interval '15 minutes',
        reviewed_at = now(), reviewed_by = v_actor,
        review_reason = coalesce(nullif(btrim(coalesce(_note, '')), ''), review_reason)
    where id = v_row.id returning * into v_row;
  perform set_config('pu3.reservation_action', '', true);
  return to_jsonb(v_row);
end $$;

create function public.staff_reject_reservation_review(_reservation_id uuid, _reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := public.reservation_require_manage();
  v_row public.reservations;
begin
  if _reason is null or length(btrim(_reason)) not between 1 and 500 then raise exception 'A reason is required'; end if;
  perform public.expire_reservation_holds();
  select * into v_row from public.reservations where id = _reservation_id for update;
  if not found then raise exception 'Reservation not found'; end if;
  if v_row.status not in ('PENDING_REVIEW', 'LARGE_PARTY_INQUIRY') then
    raise exception 'Reservation is not waiting for review';
  end if;
  perform set_config('pu3.reservation_action', 'review_rejected', true);
  update public.reservations
    set status = 'REJECTED', hold_expires_at = null,
        reviewed_at = now(), reviewed_by = v_actor, review_reason = btrim(_reason)
    where id = v_row.id returning * into v_row;
  perform set_config('pu3.reservation_action', '', true);
  return to_jsonb(v_row);
end $$;

create function public.staff_verify_reservation_deposit(_reservation_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := public.reservation_require_manage();
  v_row public.reservations;
begin
  perform public.expire_reservation_holds();
  select * into v_row from public.reservations where id = _reservation_id for update;
  if not found then raise exception 'Reservation not found'; end if;
  if v_row.status not in ('DEPOSIT_SUBMITTED', 'AWAITING_DEPOSIT') then
    raise exception 'Reservation has no deposit to verify';
  end if;
  perform set_config('pu3.reservation_action', 'deposit_verified', true);
  update public.reservations
    set status = 'CONFIRMED', deposit_status = 'VERIFIED', hold_expires_at = null,
        deposit_verified_at = now(), deposit_verified_by = v_actor
    where id = v_row.id returning * into v_row;
  perform set_config('pu3.reservation_action', '', true);
  return to_jsonb(v_row);
end $$;

-- Rejecting a submitted deposit: by default the customer gets a fresh 15 minutes to try again.
create function public.staff_reject_reservation_deposit(
  _reservation_id uuid, _reason text, _allow_resubmission boolean default true)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := public.reservation_require_manage();
  v_row public.reservations;
begin
  if _reason is null or length(btrim(_reason)) not between 1 and 500 then raise exception 'A reason is required'; end if;
  perform public.expire_reservation_holds();
  select * into v_row from public.reservations where id = _reservation_id for update;
  if not found then raise exception 'Reservation not found'; end if;
  if v_row.status <> 'DEPOSIT_SUBMITTED' then raise exception 'Reservation has no submitted deposit'; end if;
  perform set_config('pu3.reservation_action', 'deposit_rejected', true);
  if coalesce(_allow_resubmission, true) then
    update public.reservations
      set status = 'AWAITING_DEPOSIT', deposit_status = 'PENDING', deposit_submitted_at = null,
          hold_expires_at = now() + interval '15 minutes',
          reviewed_at = now(), reviewed_by = v_actor, review_reason = btrim(_reason)
      where id = v_row.id returning * into v_row;
  else
    update public.reservations
      set status = 'REJECTED', deposit_status = 'REJECTED', hold_expires_at = null,
          reviewed_at = now(), reviewed_by = v_actor, review_reason = btrim(_reason)
      where id = v_row.id returning * into v_row;
  end if;
  perform set_config('pu3.reservation_action', '', true);
  return to_jsonb(v_row);
end $$;

create function public.staff_cancel_reservation(_reservation_id uuid, _reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := public.reservation_require_manage();
  v_row public.reservations;
begin
  if _reason is null or length(btrim(_reason)) not between 1 and 500 then raise exception 'A reason is required'; end if;
  perform public.expire_reservation_holds();
  select * into v_row from public.reservations where id = _reservation_id for update;
  if not found then raise exception 'Reservation not found'; end if;
  if v_row.status in ('CANCELLED', 'REJECTED', 'EXPIRED') then
    raise exception 'Reservation is already closed';
  end if;
  perform set_config('pu3.reservation_action', 'cancelled', true);
  update public.reservations
    set status = 'CANCELLED', hold_expires_at = null,
        cancelled_at = now(), cancelled_by = v_actor, cancellation_reason = btrim(_reason)
    where id = v_row.id returning * into v_row;
  perform set_config('pu3.reservation_action', '', true);
  return to_jsonb(v_row);
end $$;

-- Staff override: change date, time, pax, status or internal notes outside the public rules.
-- Capacity is still checked for a booking that holds seats unless staff explicitly allow more.
create function public.staff_update_reservation(
  _reservation_id uuid, _reason text,
  _reservation_date date default null, _start_time time default null, _pax integer default null,
  _status public.reservation_status default null, _internal_notes text default null,
  _allow_over_capacity boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := public.reservation_require_manage();
  v_row public.reservations;
  v_date date;
  v_start time;
  v_pax integer;
  v_status public.reservation_status;
  v_rules jsonb;
begin
  if _reason is null or length(btrim(_reason)) not between 1 and 500 then raise exception 'A reason is required'; end if;
  perform public.expire_reservation_holds();
  select * into v_row from public.reservations where id = _reservation_id for update;
  if not found then raise exception 'Reservation not found'; end if;
  v_date := coalesce(_reservation_date, v_row.reservation_date);
  v_start := coalesce(_start_time, v_row.start_time);
  v_pax := coalesce(_pax, v_row.pax);
  v_status := coalesce(_status, v_row.status);

  v_rules := public.reservation_rules(v_date, v_start, v_pax, v_row.id, false);
  if v_rules ->> 'reason' = 'invalid_request' then raise exception 'Invalid date, time or pax'; end if;
  if v_status in ('CONFIRMED', 'PENDING_REVIEW', 'DEPOSIT_SUBMITTED', 'AWAITING_DEPOSIT')
     and v_rules ->> 'reason' = 'no_capacity' and not coalesce(_allow_over_capacity, false) then
    raise exception 'Not enough capacity for this change';
  end if;

  perform set_config('pu3.reservation_action', 'staff_updated', true);
  update public.reservations
    set reservation_date = v_date, start_time = v_start, end_time = v_start + interval '90 minutes',
        pax = v_pax, status = v_status,
        requires_preorder = (v_start >= time '18:15'),
        requires_deposit = requires_deposit or v_status = 'AWAITING_DEPOSIT',
        deposit_amount_cents = case when v_status = 'AWAITING_DEPOSIT' and deposit_amount_cents = 0
                                    then 5000 else deposit_amount_cents end,
        deposit_status = case when v_status = 'AWAITING_DEPOSIT' then 'PENDING' else deposit_status end,
        hold_expires_at = case
          when v_status <> 'AWAITING_DEPOSIT' then null
          when v_row.status = 'AWAITING_DEPOSIT' then hold_expires_at
          else now() + interval '15 minutes' end,
        cancelled_at = case when v_status = 'CANCELLED' and v_row.status <> 'CANCELLED' then now() else cancelled_at end,
        cancelled_by = case when v_status = 'CANCELLED' and v_row.status <> 'CANCELLED' then v_actor else cancelled_by end,
        internal_notes = coalesce(_internal_notes, internal_notes),
        reviewed_at = now(), reviewed_by = v_actor, review_reason = btrim(_reason)
    where id = v_row.id returning * into v_row;
  perform set_config('pu3.reservation_action', '', true);
  return to_jsonb(v_row);
end $$;

-- Manual booking by staff (phone, walk-in, exceptions): the public hours and notice rules do not apply.
create function public.staff_create_reservation(
  _reservation_date date, _start_time time, _pax integer, _guest_name text,
  _guest_mobile text default null, _guest_email text default null, _customer_id uuid default null,
  _status public.reservation_status default 'CONFIRMED',
  _internal_notes text default null, _customer_notes text default null,
  _allow_over_capacity boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := public.reservation_require_manage();
  v_row public.reservations;
  v_rules jsonb;
  v_mobile text := nullif(public.normalise_sg_phone(_guest_mobile), '');
  v_email text := nullif(lower(btrim(coalesce(_guest_email, ''))), '');
  v_status public.reservation_status := coalesce(_status, 'CONFIRMED');
begin
  if _guest_name is null or length(btrim(_guest_name)) not between 1 and 100 then raise exception 'Invalid name'; end if;
  if v_mobile is null and v_email is null and _customer_id is null then raise exception 'A contact is required'; end if;
  if v_mobile is not null and v_mobile !~ '^[0-9]{6,15}$' then raise exception 'Invalid phone'; end if;
  if v_email is not null and (length(v_email) > 255 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then raise exception 'Invalid email'; end if;
  if _customer_id is not null and not exists (select 1 from public.customers where id = _customer_id) then
    raise exception 'Unknown customer';
  end if;
  perform public.expire_reservation_holds();
  v_rules := public.reservation_rules(_reservation_date, _start_time, _pax, null, false);
  if v_rules ->> 'reason' = 'invalid_request' then raise exception 'Invalid date, time or pax'; end if;
  if v_status in ('CONFIRMED', 'PENDING_REVIEW', 'DEPOSIT_SUBMITTED', 'AWAITING_DEPOSIT')
     and v_rules ->> 'reason' = 'no_capacity' and not coalesce(_allow_over_capacity, false) then
    raise exception 'Not enough capacity for this booking';
  end if;

  perform set_config('pu3.reservation_action', 'staff_created', true);
  insert into public.reservations (
    customer_id, guest_name, guest_email, guest_mobile, reservation_date, start_time, end_time, pax,
    status, requires_deposit, deposit_amount_cents, deposit_status, hold_expires_at,
    requires_preorder, customer_notes, internal_notes, created_by)
  values (
    _customer_id, btrim(_guest_name), v_email, v_mobile, _reservation_date, _start_time,
    _start_time + interval '90 minutes', _pax, v_status,
    v_status = 'AWAITING_DEPOSIT',
    case when v_status = 'AWAITING_DEPOSIT' then 5000 else 0 end,
    case when v_status = 'AWAITING_DEPOSIT' then 'PENDING' else 'NOT_REQUIRED' end::public.reservation_deposit_status,
    case when v_status = 'AWAITING_DEPOSIT' then now() + interval '15 minutes' end,
    _start_time >= time '18:15',
    nullif(btrim(coalesce(_customer_notes, '')), ''), nullif(btrim(coalesce(_internal_notes, '')), ''),
    v_actor)
  returning * into v_row;
  perform set_config('pu3.reservation_action', '', true);
  return to_jsonb(v_row);
end $$;

-- ===== Who may call what =====
revoke execute on function public.reservation_reference_new() from public, anon, authenticated;
revoke execute on function public.reservations_audit() from public, anon, authenticated;
revoke execute on function public.reservation_rules(date, time, integer, uuid, boolean, timestamptz) from public, anon, authenticated;
revoke execute on function public.reservation_customer_view(public.reservations) from public, anon, authenticated;
revoke execute on function public.reservation_require_manage() from public, anon, authenticated;
revoke execute on function public.expire_reservation_holds() from public, anon, authenticated;

revoke execute on function public.check_reservation_availability(date, time, integer) from public;
revoke execute on function public.create_reservation(date, time, integer, text, text, text, text, uuid) from public;
revoke execute on function public.lookup_reservation(text, text) from public;
revoke execute on function public.submit_reservation_deposit(text, text, text) from public;
grant execute on function public.check_reservation_availability(date, time, integer) to anon, authenticated, service_role;
grant execute on function public.create_reservation(date, time, integer, text, text, text, text, uuid) to anon, authenticated, service_role;
grant execute on function public.lookup_reservation(text, text) to anon, authenticated, service_role;
grant execute on function public.submit_reservation_deposit(text, text, text) to anon, authenticated, service_role;

revoke execute on function public.get_my_reservations() from public, anon;
revoke execute on function public.staff_approve_reservation_review(uuid, text) from public, anon;
revoke execute on function public.staff_reject_reservation_review(uuid, text) from public, anon;
revoke execute on function public.staff_verify_reservation_deposit(uuid) from public, anon;
revoke execute on function public.staff_reject_reservation_deposit(uuid, text, boolean) from public, anon;
revoke execute on function public.staff_cancel_reservation(uuid, text) from public, anon;
revoke execute on function public.staff_update_reservation(uuid, text, date, time, integer, public.reservation_status, text, boolean) from public, anon;
revoke execute on function public.staff_create_reservation(date, time, integer, text, text, text, uuid, public.reservation_status, text, text, boolean) from public, anon;
grant execute on function public.get_my_reservations() to authenticated, service_role;
grant execute on function public.staff_approve_reservation_review(uuid, text) to authenticated, service_role;
grant execute on function public.staff_reject_reservation_review(uuid, text) to authenticated, service_role;
grant execute on function public.staff_verify_reservation_deposit(uuid) to authenticated, service_role;
grant execute on function public.staff_reject_reservation_deposit(uuid, text, boolean) to authenticated, service_role;
grant execute on function public.staff_cancel_reservation(uuid, text) to authenticated, service_role;
grant execute on function public.staff_update_reservation(uuid, text, date, time, integer, public.reservation_status, text, boolean) to authenticated, service_role;
grant execute on function public.staff_create_reservation(date, time, integer, text, text, text, uuid, public.reservation_status, text, text, boolean) to authenticated, service_role;