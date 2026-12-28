-- ===== Reservation refinements: 60-minute review hold, private deposit proof, customer cancellation =====
-- Additive. No Tingkat or Stage 1 object is touched.

create type public.reservation_cancellation_outcome as enum (
  'NOT_APPLICABLE', 'STAFF_REVIEW_REQUIRED', 'CREDIT_NOTE_ELIGIBLE', 'DEPOSIT_FORFEITED');

alter table public.reservations
  add column review_hold_released_at timestamptz,
  add column deposit_proof_path text check (deposit_proof_path is null or length(deposit_proof_path) <= 300),
  add column deposit_proof_content_type text,
  add column cancelled_by_customer boolean not null default false,
  add column cancellation_financial_outcome public.reservation_cancellation_outcome;

create unique index reservations_deposit_proof_path_key on public.reservations (deposit_proof_path)
  where deposit_proof_path is not null;
create index reservations_open_review_holds_idx on public.reservations (hold_expires_at)
  where status = 'PENDING_REVIEW' and review_hold_released_at is null;
create index reservations_contact_date_idx on public.reservations (reservation_date, guest_mobile);

-- ===== Rules: a review request only holds seats while its provisional hold is live =====
create or replace function public.reservation_rules(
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
  -- A review request holds seats until its provisional hold lapses (no expiry = held until staff act).
  with active as (
    select r.start_time, r.end_time, r.pax
    from public.reservations r
    where r.reservation_date = _date
      and (_exclude is null or r.id <> _exclude)
      and r.start_time < v_end and r.end_time > _start
      and (r.status in ('CONFIRMED', 'DEPOSIT_SUBMITTED')
           or (r.status = 'PENDING_REVIEW' and (r.hold_expires_at is null or r.hold_expires_at > _now))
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

-- Customer view: same keys as before, plus proof / cancellation facts (never the file path).
create or replace function public.reservation_customer_view(_r public.reservations)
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
    'created_at', _r.created_at,
    'has_deposit_proof', _r.deposit_proof_path is not null,
    'cancelled_at', _r.cancelled_at,
    'cancellation_financial_outcome', _r.cancellation_financial_outcome)
$$;

-- Sweep: unpaid deposit holds become EXPIRED; lapsed review holds are stamped as released
-- (the request stays PENDING_REVIEW for staff). Capacity never depends on this having run.
create or replace function public.expire_reservation_holds()
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_rows integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('pu3:reservations', 0));
  perform set_config('pu3.reservation_system', '1', true);
  perform set_config('pu3.reservation_action', 'expired', true);
  update public.reservations set status = 'EXPIRED'
    where status = 'AWAITING_DEPOSIT' and hold_expires_at <= now();
  get diagnostics v_rows = row_count;
  perform set_config('pu3.reservation_action', 'review_hold_expired', true);
  update public.reservations set review_hold_released_at = now()
    where status = 'PENDING_REVIEW' and hold_expires_at <= now() and review_hold_released_at is null;
  perform set_config('pu3.reservation_action', '', true);
  perform set_config('pu3.reservation_system', '0', true);
  return v_rows;
end $$;

-- Public booking: 60-minute provisional hold for review requests; one unconfirmed
-- seat-holding request per email + mobile per date.
create or replace function public.create_reservation(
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
  v_tier := v_rules ->> 'tier';

  -- A new deposit or review request is refused while the same contact already has an
  -- unconfirmed request holding seats on that date. Confirmed bookings never block.
  if v_tier in ('DEPOSIT', 'REVIEW')
     and coalesce(v_rules ->> 'reason', 'no_capacity') = 'no_capacity'
     and exists (
       select 1 from public.reservations r
       where r.reservation_date = _reservation_date
         and r.guest_mobile = v_mobile and lower(r.guest_email) = v_email
         and (r.status = 'DEPOSIT_SUBMITTED'
              or (r.status = 'AWAITING_DEPOSIT' and r.hold_expires_at > now())
              or (r.status = 'PENDING_REVIEW' and (r.hold_expires_at is null or r.hold_expires_at > now())))) then
    return jsonb_build_object('created', false, 'reason', 'duplicate_request');
  end if;

  if not (v_rules ->> 'ok')::boolean then
    return jsonb_build_object('created', false, 'reason', v_rules -> 'reason',
      'remaining_capacity', v_rules -> 'remaining_capacity', 'note', v_rules -> 'public_note');
  end if;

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
    case v_tier when 'DEPOSIT' then now() + interval '15 minutes'
                when 'REVIEW' then now() + interval '60 minutes' end,
    (v_rules ->> 'requires_preorder')::boolean,
    v_notes, v_uid, _request_id)
  returning * into v_row;
  perform set_config('pu3.reservation_action', '', true);

  return jsonb_build_object('created', true, 'duplicate', false) || public.reservation_customer_view(v_row);
end $$;

-- Approval: a request whose provisional hold lapsed gets its seats back only if they are still free.
create or replace function public.staff_approve_reservation_review(_reservation_id uuid, _note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := public.reservation_require_manage();
  v_row public.reservations;
  v_rules jsonb;
begin
  perform public.expire_reservation_holds();
  select * into v_row from public.reservations where id = _reservation_id for update;
  if not found then raise exception 'Reservation not found'; end if;
  if v_row.status <> 'PENDING_REVIEW' then raise exception 'Reservation is not waiting for review'; end if;
  if v_row.hold_expires_at is not null and v_row.hold_expires_at <= now() then
    v_rules := public.reservation_rules(v_row.reservation_date, v_row.start_time, v_row.pax, v_row.id, false);
    if v_rules ->> 'reason' is not null then
      raise exception 'Not enough capacity to approve this request: its 60-minute hold has lapsed and the seats were taken';
    end if;
  end if;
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

-- ===== Deposit proof (private file) =====
-- Step 1: tells the server where this booking's next proof file may be uploaded. Writes nothing.
create function public.request_reservation_deposit_upload(
  _reference text, _content_type text, _contact text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_row public.reservations;
  v_ext text;
  v_count integer;
begin
  v_ext := case lower(btrim(coalesce(_content_type, '')))
    when 'image/jpeg' then 'jpg' when 'image/png' then 'png' when 'image/webp' then 'webp'
    when 'image/heic' then 'heic' when 'image/heif' then 'heif' when 'application/pdf' then 'pdf' end;
  if v_ext is null then
    return jsonb_build_object('allowed', false, 'reason', 'unsupported_file_type');
  end if;
  select r.* into v_row from public.reservations r
    where r.reservation_reference = upper(btrim(coalesce(_reference, '')))
      and r.status = 'AWAITING_DEPOSIT' and r.hold_expires_at > now()
      and ((length(btrim(coalesce(_contact, ''))) > 0
            and (r.guest_mobile = public.normalise_sg_phone(_contact)
                 or lower(r.guest_email) = lower(btrim(_contact))))
           or (v_uid is not null and r.customer_id in (
                 select a.customer_id from public.customer_accounts a where a.user_id = v_uid)));
  if not found then
    return jsonb_build_object('allowed', false, 'reason', 'not_available');
  end if;
  select count(*) into v_count from storage.objects o
    where o.bucket_id = 'reservation-deposit-proofs' and o.name like v_row.id::text || '/%';
  if v_count >= 5 then
    return jsonb_build_object('allowed', false, 'reason', 'too_many_files');
  end if;
  -- The same path is returned until a file lands on it, so repeated requests cannot pile up files.
  return jsonb_build_object('allowed', true,
    'path', v_row.id::text || '/proof-' || (v_count + 1)::text || '.' || v_ext);
end $$;

-- Step 2: records an uploaded proof file and moves the booking to DEPOSIT_SUBMITTED.
create function public.submit_reservation_deposit_proof(
  _reference text, _proof_path text, _contact text default null, _proof_reference text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_row public.reservations;
  v_proof text := nullif(btrim(coalesce(_proof_reference, '')), '');
  v_type text;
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
  -- The file must really be in the private bucket, inside this booking's own folder.
  select o.metadata ->> 'mimetype' into v_type from storage.objects o
    where o.bucket_id = 'reservation-deposit-proofs' and o.name = _proof_path
      and split_part(o.name, '/', 1) = v_row.id::text;
  if not found then
    return jsonb_build_object('submitted', false);
  end if;
  perform set_config('pu3.reservation_action', 'deposit_proof_submitted', true);
  update public.reservations
    set status = 'DEPOSIT_SUBMITTED', deposit_status = 'SUBMITTED', deposit_submitted_at = now(),
        deposit_proof_path = _proof_path, deposit_proof_content_type = v_type,
        deposit_proof_reference = v_proof, hold_expires_at = null
    where id = v_row.id returning * into v_row;
  perform set_config('pu3.reservation_action', '', true);
  return jsonb_build_object('submitted', true) || public.reservation_customer_view(v_row);
end $$;

-- ===== Customer cancellation =====
-- Signed-in owner: the reference is enough. Guest booking: reference + mobile + email must all match.
create function public.customer_cancel_reservation(
  _reference text, _guest_mobile text default null, _guest_email text default null, _reason text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_mobile text := nullif(public.normalise_sg_phone(_guest_mobile), '');
  v_email text := nullif(lower(btrim(coalesce(_guest_email, ''))), '');
  v_reason text := nullif(btrim(coalesce(_reason, '')), '');
  v_row public.reservations;
  v_outcome public.reservation_cancellation_outcome;
begin
  if length(coalesce(v_reason, '')) > 500 then raise exception 'Invalid reason'; end if;
  perform public.expire_reservation_holds();
  select r.* into v_row from public.reservations r
    where r.reservation_reference = upper(btrim(coalesce(_reference, '')))
      and r.status in ('PENDING_REVIEW', 'AWAITING_DEPOSIT', 'DEPOSIT_SUBMITTED', 'CONFIRMED', 'LARGE_PARTY_INQUIRY')
      and ((r.reservation_date + r.start_time) at time zone 'Asia/Singapore') > now()
      and ((v_uid is not null and r.customer_id in (
              select a.customer_id from public.customer_accounts a where a.user_id = v_uid))
           or (r.customer_id is null and v_mobile is not null and v_email is not null
               and r.guest_mobile = v_mobile and lower(r.guest_email) = v_email))
    for update;
  if not found then
    return jsonb_build_object('cancelled', false);
  end if;
  v_outcome := case
    when v_row.status = 'DEPOSIT_SUBMITTED' then 'STAFF_REVIEW_REQUIRED'
    when v_row.status = 'CONFIRMED' and v_row.deposit_status = 'VERIFIED' then
      case when ((v_row.reservation_date + v_row.start_time) at time zone 'Asia/Singapore') - now() >= interval '24 hours'
           then 'CREDIT_NOTE_ELIGIBLE' else 'DEPOSIT_FORFEITED' end
    else 'NOT_APPLICABLE' end::public.reservation_cancellation_outcome;
  perform set_config('pu3.reservation_action', 'customer_cancelled', true);
  update public.reservations
    set status = 'CANCELLED', hold_expires_at = null,
        cancelled_at = now(), cancelled_by = v_uid, cancelled_by_customer = true,
        cancellation_reason = v_reason, cancellation_financial_outcome = v_outcome
    where id = v_row.id returning * into v_row;
  perform set_config('pu3.reservation_action', '', true);
  return jsonb_build_object('cancelled', true) || public.reservation_customer_view(v_row);
end $$;

-- Proof files a signed-in customer may open: only those recorded on their own bookings.
create function public.my_reservation_proof_paths()
returns setof text language sql stable security definer set search_path = public as $$
  select r.deposit_proof_path
  from public.reservations r join public.customer_accounts a on a.customer_id = r.customer_id
  where a.user_id = auth.uid() and r.deposit_proof_path is not null
$$;

revoke execute on function public.request_reservation_deposit_upload(text, text, text) from public;
revoke execute on function public.submit_reservation_deposit_proof(text, text, text, text) from public;
revoke execute on function public.customer_cancel_reservation(text, text, text, text) from public;
grant execute on function public.request_reservation_deposit_upload(text, text, text) to anon, authenticated, service_role;
grant execute on function public.submit_reservation_deposit_proof(text, text, text, text) to anon, authenticated, service_role;
grant execute on function public.customer_cancel_reservation(text, text, text, text) to anon, authenticated, service_role;
revoke execute on function public.my_reservation_proof_paths() from public, anon;
grant execute on function public.my_reservation_proof_paths() to authenticated, service_role;

-- A proof file is now required: the typed-reference-only function stays but customers can no longer call it.
revoke execute on function public.submit_reservation_deposit(text, text, text) from anon, authenticated;

-- ===== Private proof files: read only, by the booking's own customer or reservation staff =====
-- No insert/update/delete policy: files arrive only through upload links the server issues.
create policy "Reservation deposit proofs: own customer and reservation staff read"
  on storage.objects for select to authenticated
  using (bucket_id = 'reservation-deposit-proofs'
         and ((select public.has_permission((select auth.uid()), 'reservations.read'))
           or (select public.has_permission((select auth.uid()), 'reservations.manage'))
           or name in (select public.my_reservation_proof_paths())));