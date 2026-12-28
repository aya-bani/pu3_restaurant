create or replace function public.ensure_my_customer(_mobile_number text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_uid uuid := auth.uid();
  v_jwt jsonb := coalesce(auth.jwt(), '{}'::jsonb);
  v_email text;
  v_confirmed timestamptz;
  v_meta jsonb;
  v_name text;
  v_phone text;
  v_customer_id uuid;
  v_matches uuid[];
  v_result text;
begin
  if v_uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;

  select u.email, u.email_confirmed_at, u.raw_user_meta_data
    into v_email, v_confirmed, v_meta
    from auth.users u where u.id = v_uid;
  v_email := lower(btrim(v_email));

  -- Google sign-in only. All three must hold, otherwise nothing is read, linked or created:
  --   1. this session was started with an OAuth sign-in (the signed token's "amr" claim),
  --   2. the account has a Google identity carrying the same email address,
  --   3. the account has no identity from any other provider, so the OAuth sign-in can only be Google.
  if not exists (
       select 1
       from jsonb_array_elements(
              case when jsonb_typeof(v_jwt -> 'amr') = 'array' then v_jwt -> 'amr' else '[]'::jsonb end) e
       where (case when jsonb_typeof(e) = 'object' then e ->> 'method' else e #>> '{}' end) = 'oauth')
     or not exists (
       select 1 from auth.identities i
       where i.user_id = v_uid and i.provider = 'google'
         and lower(btrim(i.identity_data ->> 'email')) = v_email)
     or exists (
       select 1 from auth.identities i
       where i.user_id = v_uid and i.provider <> 'google')
  then
    raise exception 'Google sign-in is required' using errcode = '42501';
  end if;

  if v_email is null or v_confirmed is null then
    raise exception 'Email address is not verified' using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('customer_account:' || v_uid::text, 0));

  select customer_id into v_customer_id from public.customer_accounts where user_id = v_uid;
  if v_customer_id is not null then
    v_result := 'already_linked';
  else
    v_phone := public.normalise_sg_phone(_mobile_number);
    if v_phone !~ '^[3689][0-9]{7}$' then
      raise exception 'Invalid phone';
    end if;

    -- Both the verified email and the phone must match, and the record must be unclaimed.
    select array_agg(c.id) into v_matches
      from public.customers c
      where lower(c.email) = v_email and c.phone = v_phone
        and not exists (select 1 from public.customer_accounts a where a.customer_id = c.id);

    if coalesce(array_length(v_matches, 1), 0) = 1 then
      v_customer_id := v_matches[1];
      v_result := 'linked_existing';
    else
      v_name := left(coalesce(
        nullif(btrim(v_meta ->> 'full_name'), ''),
        nullif(btrim(v_meta ->> 'name'), ''),
        split_part(v_email, '@', 1)), 100);
      insert into public.customers (full_name, email, phone)
        values (v_name, v_email, v_phone)
        returning id into v_customer_id;
      v_result := 'created';
    end if;

    insert into public.customer_accounts (user_id, customer_id) values (v_uid, v_customer_id);
  end if;

  return (select jsonb_build_object(
      'customer_id', c.id, 'full_name', c.full_name, 'email', c.email, 'phone', c.phone,
      'result', v_result)
    from public.customers c where c.id = v_customer_id);
end $function$;