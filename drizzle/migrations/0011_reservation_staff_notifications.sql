create table public.reservation_notifications (
  id uuid primary key default gen_random_uuid(),
  reservation_id uuid not null references public.reservations(id),
  reservation_reference text not null,
  event_type text not null check (event_type in (
    'DEPOSIT_PROOF_SUBMITTED', 'DEPOSIT_PROOF_RESUBMITTED', 'PENDING_REVIEW',
    'LARGE_PARTY_INQUIRY', 'DEPOSIT_CANCELLATION')),
  dedupe_key text not null unique,
  details jsonb not null default '{}'::jsonb,
  recipient text,
  status text not null default 'PENDING' check (status in ('PENDING', 'SENT', 'FAILED')),
  attempts integer not null default 0,
  attempted_at timestamptz,
  failure_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index reservation_notifications_reservation_idx on public.reservation_notifications (reservation_id, created_at);
create index reservation_notifications_pending_idx on public.reservation_notifications (created_at) where status = 'PENDING';

revoke all on public.reservation_notifications from anon, authenticated;
grant select on public.reservation_notifications to authenticated;
grant all on public.reservation_notifications to service_role;

alter table public.reservation_notifications enable row level security;

create policy "Staff with reservations.read can view reservation notifications"
on public.reservation_notifications for select to authenticated
using ((select public.has_permission((select auth.uid()), 'reservations.read')));

create trigger reservation_notifications_set_updated_at
before update on public.reservation_notifications
for each row execute function public.set_updated_at();

-- Records which staff emails are due. It reads the named action the reservation functions
-- set, so only the customer-facing actions count, and it can never fail the action itself.
create or replace function public.reservations_notify_staff()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_action text := nullif(current_setting('pu3.reservation_action', true), '');
  v_event text;
  v_key text;
  v_resubmission boolean := false;
  v_n integer;
begin
  begin
    if tg_op = 'INSERT' then
      if v_action = 'created' and new.status = 'PENDING_REVIEW' then
        v_event := 'PENDING_REVIEW';
      elsif v_action = 'created' and new.status = 'LARGE_PARTY_INQUIRY' then
        v_event := 'LARGE_PARTY_INQUIRY';
      end if;
      v_key := new.id::text || ':' || v_event;
    elsif v_action = 'deposit_proof_submitted'
          and new.status = 'DEPOSIT_SUBMITTED' and old.status is distinct from 'DEPOSIT_SUBMITTED' then
      -- A proof file recorded before this submission means staff asked for another one.
      v_resubmission := old.deposit_proof_path is not null;
      v_event := case when v_resubmission then 'DEPOSIT_PROOF_RESUBMITTED' else 'DEPOSIT_PROOF_SUBMITTED' end;
      select count(*) into v_n from public.reservation_notifications n
        where n.reservation_id = new.id
          and n.event_type in ('DEPOSIT_PROOF_SUBMITTED', 'DEPOSIT_PROOF_RESUBMITTED');
      v_key := new.id::text || ':proof:' || (v_n + 1)::text;
    elsif v_action = 'customer_cancelled'
          and new.status = 'CANCELLED' and old.status is distinct from 'CANCELLED'
          and old.deposit_status in ('SUBMITTED', 'VERIFIED') then
      v_event := 'DEPOSIT_CANCELLATION';
      v_key := new.id::text || ':cancelled';
    end if;

    if v_event is not null then
      insert into public.reservation_notifications
        (reservation_id, reservation_reference, event_type, dedupe_key, details)
      values (
        new.id, new.reservation_reference, v_event, v_key,
        jsonb_build_object(
          'guest_name', new.guest_name,
          'reservation_date', new.reservation_date,
          'start_time', new.start_time,
          'pax', new.pax,
          'status', new.status,
          'deposit_status', new.deposit_status,
          'resubmission', v_resubmission,
          'previous_status', case when tg_op = 'UPDATE' then old.status end,
          'previous_deposit_status', case when tg_op = 'UPDATE' then old.deposit_status end,
          'cancelled_at', new.cancelled_at,
          'cancellation_outcome', new.cancellation_financial_outcome))
      on conflict (dedupe_key) do nothing;
    end if;
  exception when others then
    raise warning 'reservation notification not recorded: %', sqlerrm;
  end;
  return null;
end $function$;

revoke execute on function public.reservations_notify_staff() from public, anon, authenticated;

create trigger reservations_notify_staff
after insert or update on public.reservations
for each row execute function public.reservations_notify_staff();

-- Hands each waiting notification to one sender at a time.
create or replace function public.claim_reservation_notifications(_limit integer default 10)
returns setof public.reservation_notifications
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  update public.reservation_notifications
    set status = 'FAILED', failure_reason = 'No delivery result was recorded after 3 attempts'
    where status = 'PENDING' and attempts >= 3 and attempted_at < now() - interval '2 minutes';
  return query
  update public.reservation_notifications n
    set attempts = n.attempts + 1, attempted_at = clock_timestamp()
    where n.id in (
      select p.id from public.reservation_notifications p
      where p.status = 'PENDING' and p.attempts < 3
        and (p.attempted_at is null or p.attempted_at < now() - interval '2 minutes')
      order by p.created_at
      limit greatest(1, least(coalesce(_limit, 10), 25))
      for update skip locked)
    returning n.*;
end $function$;

create or replace function public.record_reservation_notification_result(
  _id uuid, _sent boolean, _recipient text default null, _failure_reason text default null)
returns boolean
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  update public.reservation_notifications
    set status = case when _sent then 'SENT' else 'FAILED' end,
        recipient = nullif(left(btrim(coalesce(_recipient, '')), 255), ''),
        failure_reason = case when _sent then null
          else left(coalesce(nullif(btrim(coalesce(_failure_reason, '')), ''), 'Unknown error'), 500) end
    where id = _id and status = 'PENDING';
  return found;
end $function$;

revoke execute on function public.claim_reservation_notifications(integer) from public, anon, authenticated;
revoke execute on function public.record_reservation_notification_result(uuid, boolean, text, text) from public, anon, authenticated;
grant execute on function public.claim_reservation_notifications(integer) to service_role;
grant execute on function public.record_reservation_notification_result(uuid, boolean, text, text) to service_role;