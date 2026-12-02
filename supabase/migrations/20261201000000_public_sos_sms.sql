do $$
begin
  if to_regclass('public.emergency_sos_sender_attestations') is not null
    or to_regclass('public.emergency_sos_recipients') is not null
    or to_regclass('public.emergency_sos_alerts') is not null
    or to_regclass('public.emergency_sos_messages') is not null
    or to_regclass('public.emergency_sos_recipients_owner_phone_hash') is not null
    or to_regclass('public.emergency_sos_recipients_owner_created') is not null
    or to_regclass('public.emergency_sos_alerts_owner_created') is not null
    or to_regclass('public.emergency_sos_messages_alert_created') is not null
    or exists (
      select 1
      from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public'
        and p.proname in (
          'record_emergency_sos_sender_attestation',
          'create_emergency_sos_recipient',
          'revoke_emergency_sos_recipient',
          'claim_emergency_sos_alert',
          'update_emergency_sos_message',
          'revoke_emergency_sos_recipients_by_phone_hash',
          'verify_emergency_sos_recipient',
          'decline_emergency_sos_recipient'
        )
    )
  then
    raise exception using
      errcode = '55000',
      message = 'Existing Emergency SOS schema detected; this bootstrap migration refuses to modify it. Inspect the database and create a separately reviewed upgrade migration.';
  end if;
end;
$$;

create extension if not exists pgcrypto;

create table public.emergency_sos_sender_attestations (
  owner_id uuid not null references auth.users(id) on delete cascade,
  attestation_version text not null check (length(attestation_version) between 1 and 64),
  attested_at timestamptz not null default now(),
  request_ip_hash text not null check (
    request_ip_hash is not null and request_ip_hash ~ '^[a-f0-9]{64}$'
  ),
  user_agent_hash text not null check (
    user_agent_hash is not null and user_agent_hash ~ '^[a-f0-9]{64}$'
  ),
  source text not null check (source = 'trusted_contacts_setup'),
  primary key (owner_id, attestation_version)
);

create table public.emergency_sos_recipients (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  display_name text not null check (length(btrim(display_name)) between 1 and 80),
  phone_ciphertext text,
  phone_iv text,
  phone_tag text,
  phone_hash text not null check (phone_hash ~ '^[a-f0-9]{64}$'),
  phone_last4 text not null check (phone_last4 ~ '^[0-9]{4}$'),
  status text not null default 'active' check (status in ('active', 'revoked')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    (
      status = 'active'
      and phone_ciphertext is not null
      and phone_ciphertext ~ '^[A-Za-z0-9_-]{11,22}$'
      and phone_iv is not null
      and phone_iv ~ '^[A-Za-z0-9_-]{16}$'
      and phone_tag is not null
      and phone_tag ~ '^[A-Za-z0-9_-]{22}$'
    )
    or (
      status = 'revoked'
      and phone_ciphertext is null
      and phone_iv is null
      and phone_tag is null
    )
  )
);

create unique index emergency_sos_recipients_owner_phone_hash
  on public.emergency_sos_recipients (owner_id, phone_hash)
  where status = 'active';
create index emergency_sos_recipients_owner_created
  on public.emergency_sos_recipients (owner_id, created_at desc)
  where status = 'active';

create table public.emergency_sos_alerts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  local_alert_id text not null check (
    length(local_alert_id) between 8 and 80
    and local_alert_id ~ '^sos-[A-Za-z0-9-]+$'
  ),
  include_location boolean not null default false,
  latitude double precision,
  longitude double precision,
  accuracy double precision,
  created_at timestamptz not null default now(),
  unique (owner_id, local_alert_id),
  check (
    (
      include_location = false
      and latitude is null
      and longitude is null
      and accuracy is null
    )
    or (
      include_location = true
      and latitude is not null
      and latitude between -90 and 90
      and longitude is not null
      and longitude between -180 and 180
      and accuracy is not null
      and accuracy between 0 and 100000
    )
  )
);

create table public.emergency_sos_messages (
  id uuid primary key default gen_random_uuid(),
  alert_id uuid not null references public.emergency_sos_alerts(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  recipient_id uuid not null references public.emergency_sos_recipients(id),
  recipient_name text not null check (length(btrim(recipient_name)) between 1 and 80),
  recipient_phone_last4 text not null check (recipient_phone_last4 ~ '^[0-9]{4}$'),
  status text not null default 'sending'
    check (status in ('sending', 'accepted', 'delivered', 'failed', 'uncertain')),
  twilio_sid text unique check (
    twilio_sid is null or twilio_sid ~ '^SM[0-9a-fA-F]{32}$'
  ),
  error_code text check (error_code is null or error_code ~ '^[0-9]{1,6}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (alert_id, recipient_id)
);

create index emergency_sos_alerts_owner_created
  on public.emergency_sos_alerts (owner_id, created_at desc);
create index emergency_sos_messages_alert_created
  on public.emergency_sos_messages (alert_id, created_at);

alter table public.emergency_sos_sender_attestations enable row level security;
alter table public.emergency_sos_recipients enable row level security;
alter table public.emergency_sos_alerts enable row level security;
alter table public.emergency_sos_messages enable row level security;

revoke all on public.emergency_sos_sender_attestations from anon, authenticated;
revoke all on public.emergency_sos_recipients from anon, authenticated;
revoke all on public.emergency_sos_alerts from anon, authenticated;
revoke all on public.emergency_sos_messages from anon, authenticated;
grant all on public.emergency_sos_sender_attestations to service_role;
grant all on public.emergency_sos_recipients to service_role;
grant all on public.emergency_sos_alerts to service_role;
grant all on public.emergency_sos_messages to service_role;

create or replace function public.record_emergency_sos_sender_attestation(
  p_owner_id uuid,
  p_attestation_version text,
  p_request_ip_hash text,
  p_user_agent_hash text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_owner_id is null
    or p_attestation_version is null
    or length(p_attestation_version) not between 1 and 64
    or p_request_ip_hash is null
    or p_request_ip_hash !~ '^[a-f0-9]{64}$'
    or p_user_agent_hash is null
    or p_user_agent_hash !~ '^[a-f0-9]{64}$'
  then
    raise exception using errcode = '22023', message = 'invalid_sender_attestation';
  end if;

  if not exists (
    select 1 from auth.users u
    where u.id = p_owner_id and u.is_anonymous = true
  ) then
    raise exception using errcode = '42501', message = 'anonymous_owner_required';
  end if;

  insert into public.emergency_sos_sender_attestations (
    owner_id,
    attestation_version,
    request_ip_hash,
    user_agent_hash,
    source
  )
  values (
    p_owner_id,
    p_attestation_version,
    p_request_ip_hash,
    p_user_agent_hash,
    'trusted_contacts_setup'
  )
  on conflict (owner_id, attestation_version) do nothing;

  return exists (
    select 1
    from public.emergency_sos_sender_attestations a
    where a.owner_id = p_owner_id
      and a.attestation_version = p_attestation_version
  );
end;
$$;

create or replace function public.create_emergency_sos_recipient(
  p_owner_id uuid,
  p_attestation_version text,
  p_display_name text,
  p_phone_ciphertext text,
  p_phone_iv text,
  p_phone_tag text,
  p_phone_hash text,
  p_phone_last4 text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_owner_id is null
    or p_attestation_version is null
    or p_display_name is null
    or length(btrim(p_display_name)) not between 1 and 80
    or p_phone_ciphertext is null
    or p_phone_ciphertext !~ '^[A-Za-z0-9_-]{11,22}$'
    or p_phone_iv is null
    or p_phone_iv !~ '^[A-Za-z0-9_-]{16}$'
    or p_phone_tag is null
    or p_phone_tag !~ '^[A-Za-z0-9_-]{22}$'
    or p_phone_hash is null
    or p_phone_hash !~ '^[a-f0-9]{64}$'
    or p_phone_last4 is null
    or p_phone_last4 !~ '^[0-9]{4}$'
  then
    raise exception using errcode = '22023', message = 'invalid_recipient';
  end if;

  if not exists (
    select 1 from auth.users u
    where u.id = p_owner_id and u.is_anonymous = true
  ) then
    raise exception using errcode = '42501', message = 'anonymous_owner_required';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_owner_id::text, 0));

  if not exists (
    select 1
    from public.emergency_sos_sender_attestations a
    where a.owner_id = p_owner_id
      and a.attestation_version = p_attestation_version
  ) then
    raise exception using errcode = 'P0001', message = 'sender_attestation_required';
  end if;

  if (
    select count(*)
    from public.emergency_sos_recipients r
    where r.owner_id = p_owner_id
      and r.status = 'active'
  ) >= 5 then
    raise exception using errcode = 'P0001', message = 'recipient_limit_reached';
  end if;

  insert into public.emergency_sos_recipients (
    owner_id,
    display_name,
    phone_ciphertext,
    phone_iv,
    phone_tag,
    phone_hash,
    phone_last4,
    status
  )
  values (
    p_owner_id,
    btrim(p_display_name),
    p_phone_ciphertext,
    p_phone_iv,
    p_phone_tag,
    p_phone_hash,
    p_phone_last4,
    'active'
  )
  returning id into v_id;

  return v_id;
end;
$$;

create or replace function public.revoke_emergency_sos_recipient(
  p_owner_id uuid,
  p_recipient_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rows integer;
begin
  if p_owner_id is null or not exists (
    select 1 from auth.users u
    where u.id = p_owner_id and u.is_anonymous = true
  ) then
    raise exception using errcode = '42501', message = 'anonymous_owner_required';
  end if;

  update public.emergency_sos_recipients
  set status = 'revoked',
      phone_ciphertext = null,
      phone_iv = null,
      phone_tag = null,
      updated_at = now()
  where id = p_recipient_id
    and owner_id = p_owner_id
    and status = 'active';

  get diagnostics v_rows = row_count;
  return v_rows = 1;
end;
$$;

create or replace function public.claim_emergency_sos_alert(
  p_owner_id uuid,
  p_attestation_version text,
  p_local_alert_id text,
  p_recipient_ids uuid[],
  p_include_location boolean,
  p_latitude double precision,
  p_longitude double precision,
  p_accuracy double precision
)
returns table (
  message_id uuid,
  recipient_id uuid,
  recipient_name text,
  phone_ciphertext text,
  phone_iv text,
  phone_tag text,
  phone_hash text,
  phone_last4 text,
  message_status text,
  is_new boolean
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_alert_id uuid;
  v_active_count integer;
  v_requested_count integer;
begin
  if p_owner_id is null
    or p_attestation_version is null
    or p_local_alert_id is null
    or length(p_local_alert_id) not between 8 and 80
    or p_local_alert_id !~ '^sos-[A-Za-z0-9-]+$'
    or p_recipient_ids is null
    or cardinality(p_recipient_ids) > 5
    or p_include_location is null
  then
    raise exception using errcode = '22023', message = 'invalid_alert';
  end if;

  if not exists (
    select 1 from auth.users u
    where u.id = p_owner_id and u.is_anonymous = true
  ) then
    raise exception using errcode = '42501', message = 'anonymous_owner_required';
  end if;

  if p_include_location then
    if p_latitude is null or p_latitude not between -90 and 90
      or p_longitude is null or p_longitude not between -180 and 180
      or p_accuracy is null or p_accuracy not between 0 and 100000
    then
      raise exception using errcode = '22023', message = 'invalid_location';
    end if;
  elsif p_latitude is not null or p_longitude is not null or p_accuracy is not null then
    raise exception using errcode = '22023', message = 'location_not_included';
  end if;

  if not exists (
    select 1
    from public.emergency_sos_sender_attestations a
    where a.owner_id = p_owner_id
      and a.attestation_version = p_attestation_version
  ) then
    raise exception using errcode = 'P0001', message = 'sender_attestation_required';
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended(p_owner_id::text || ':' || p_local_alert_id, 0)
  );

  select a.id into v_alert_id
  from public.emergency_sos_alerts a
  where a.owner_id = p_owner_id
    and a.local_alert_id = p_local_alert_id
  for update;

  if v_alert_id is not null then
    return query
    select
      m.id,
      r.id,
      m.recipient_name,
      r.phone_ciphertext,
      r.phone_iv,
      r.phone_tag,
      r.phone_hash,
      m.recipient_phone_last4,
      m.status,
      false
    from public.emergency_sos_messages m
    join public.emergency_sos_recipients r
      on r.id = m.recipient_id
     and r.owner_id = p_owner_id
    where m.alert_id = v_alert_id
      and m.owner_id = p_owner_id
    order by m.created_at;
    return;
  end if;

  if cardinality(p_recipient_ids) < 1 then
    raise exception using errcode = 'P0001', message = 'active_recipients_changed';
  end if;

  select count(*) into v_active_count
  from public.emergency_sos_recipients r
  where r.owner_id = p_owner_id and r.status = 'active';

  select count(distinct requested.id) into v_requested_count
  from unnest(p_recipient_ids) as requested(id);

  if v_requested_count <> cardinality(p_recipient_ids) or v_active_count < 1 then
    raise exception using errcode = 'P0001', message = 'active_recipients_changed';
  end if;

  insert into public.emergency_sos_alerts (
    owner_id,
    local_alert_id,
    include_location,
    latitude,
    longitude,
    accuracy
  )
  values (
    p_owner_id,
    p_local_alert_id,
    p_include_location,
    case when p_include_location then p_latitude else null end,
    case when p_include_location then p_longitude else null end,
    case when p_include_location then p_accuracy else null end
  )
  returning id into v_alert_id;

  if (
    select count(*)
    from public.emergency_sos_recipients r
    where r.owner_id = p_owner_id
      and r.status = 'active'
      and r.id = any(p_recipient_ids)
  ) <> v_requested_count then
    raise exception using errcode = 'P0001', message = 'active_recipients_changed';
  end if;

  return query
  with inserted_messages as (
    insert into public.emergency_sos_messages (
      alert_id,
      owner_id,
      recipient_id,
      recipient_name,
      recipient_phone_last4,
      status
    )
    select
      v_alert_id,
      p_owner_id,
      r.id,
      r.display_name,
      r.phone_last4,
      'sending'
    from public.emergency_sos_recipients r
    where r.owner_id = p_owner_id
      and r.status = 'active'
      and r.id = any(p_recipient_ids)
    returning
      id,
      emergency_sos_messages.recipient_id,
      emergency_sos_messages.recipient_name,
      emergency_sos_messages.status
  )
  select
    m.id,
    r.id,
    m.recipient_name,
    r.phone_ciphertext,
    r.phone_iv,
    r.phone_tag,
    r.phone_hash,
    r.phone_last4,
    m.status,
    true
  from inserted_messages m
  join public.emergency_sos_recipients r
    on r.id = m.recipient_id
   and r.owner_id = p_owner_id;
end;
$$;

create or replace function public.update_emergency_sos_message(
  p_message_id uuid,
  p_twilio_sid text,
  p_status text,
  p_error_code text,
  p_source text
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
begin
  if p_message_id is null
    or (p_twilio_sid is not null and p_twilio_sid !~ '^SM[0-9a-fA-F]{32}$')
    or p_status is null
    or p_source is null
    or p_source not in ('api', 'callback')
    or (p_source = 'api' and p_status not in ('accepted', 'delivered', 'failed', 'uncertain'))
    or (p_source = 'callback' and p_status not in ('accepted', 'delivered', 'failed'))
    or (p_source = 'callback' and p_twilio_sid is null)
    or (p_status in ('accepted', 'delivered') and p_twilio_sid is null)
    or (p_error_code is not null and p_error_code !~ '^[0-9]{1,6}$')
  then
    raise exception using errcode = '22023', message = 'invalid_message_status';
  end if;

  update public.emergency_sos_messages
  set twilio_sid = coalesce(p_twilio_sid, twilio_sid),
      status = p_status,
      error_code = p_error_code,
      updated_at = now()
  where id = p_message_id
    and (twilio_sid is null or p_twilio_sid is null or twilio_sid = p_twilio_sid)
    and (
      (p_source = 'api' and status = 'sending')
      or (
        p_source = 'callback'
        and (
          status in ('sending', 'uncertain')
          or (status = 'accepted' and p_status in ('delivered', 'failed'))
          or status = p_status
        )
      )
    );

  select m.status into v_status
  from public.emergency_sos_messages m
  where m.id = p_message_id
    and (p_twilio_sid is null or m.twilio_sid = p_twilio_sid);
  return v_status;
end;
$$;

create or replace function public.revoke_emergency_sos_recipients_by_phone_hash(
  p_phone_hash text
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rows integer;
begin
  if p_phone_hash is null or p_phone_hash !~ '^[a-f0-9]{64}$' then
    raise exception using errcode = '22023', message = 'invalid_phone_hash';
  end if;

  update public.emergency_sos_recipients
  set status = 'revoked',
      phone_ciphertext = null,
      phone_iv = null,
      phone_tag = null,
      updated_at = now()
  where phone_hash = p_phone_hash
    and status = 'active';

  get diagnostics v_rows = row_count;
  return v_rows;
end;
$$;

revoke all on function public.record_emergency_sos_sender_attestation(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.create_emergency_sos_recipient(uuid, text, text, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.revoke_emergency_sos_recipient(uuid, uuid) from public, anon, authenticated;
revoke all on function public.claim_emergency_sos_alert(uuid, text, text, uuid[], boolean, double precision, double precision, double precision) from public, anon, authenticated;
revoke all on function public.update_emergency_sos_message(uuid, text, text, text, text) from public, anon, authenticated;
revoke all on function public.revoke_emergency_sos_recipients_by_phone_hash(text) from public, anon, authenticated;
grant execute on function public.record_emergency_sos_sender_attestation(uuid, text, text, text) to service_role;
grant execute on function public.create_emergency_sos_recipient(uuid, text, text, text, text, text, text, text) to service_role;
grant execute on function public.revoke_emergency_sos_recipient(uuid, uuid) to service_role;
grant execute on function public.claim_emergency_sos_alert(uuid, text, text, uuid[], boolean, double precision, double precision, double precision) to service_role;
grant execute on function public.update_emergency_sos_message(uuid, text, text, text, text) to service_role;
grant execute on function public.revoke_emergency_sos_recipients_by_phone_hash(text) to service_role;
