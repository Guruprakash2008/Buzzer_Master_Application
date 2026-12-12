-- ============================================================================
-- BuzzMaster – Real-Time Multiplayer Buzzer Application
-- Complete Supabase PostgreSQL Schema, RLS Policies, Realtime & Atomic RPCs
-- ============================================================================
-- Run this entire script in the Supabase SQL Editor (Dashboard -> SQL Editor).
-- Safe to re-run for idempotency where noted.
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. Tables
-- ----------------------------------------------------------------------------

create table if not exists public.sessions (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  title text not null default 'BuzzMaster Live Session',
  created_by uuid not null references auth.users(id) on delete cascade,
  status text not null default 'waiting' check (status in ('waiting', 'active', 'ended')),
  current_round_id uuid null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.hosts (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  email text,
  display_name text not null,
  role text not null default 'cohost' check (role in ('owner', 'cohost')),
  created_at timestamptz not null default now(),
  unique (session_id, user_id)
);

create table if not exists public.host_invites (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(id) on delete cascade,
  invite_token text not null unique,
  created_by uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null,
  used_count integer not null default 0,
  max_uses integer not null default 10,
  created_at timestamptz not null default now()
);

create table if not exists public.participants (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(id) on delete cascade,
  name text not null,
  normalized_name text not null,
  is_online boolean not null default true,
  warning_count integer not null default 0,
  last_seen_at timestamptz not null default now(),
  joined_at timestamptz not null default now(),
  unique (session_id, normalized_name)
);

-- Private token store so participant secrets are never readable via public SELECT
create table if not exists public.participant_secrets (
  participant_id uuid primary key references public.participants(id) on delete cascade,
  client_token text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.rounds (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(id) on delete cascade,
  round_number integer not null,
  status text not null default 'waiting' check (status in ('waiting', 'countdown', 'live', 'locked', 'stopped')),
  countdown_seconds integer not null default 0,
  countdown_ends_at timestamptz null,
  started_at timestamptz null,
  ended_at timestamptz null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (session_id, round_number)
);

-- Link sessions.current_round_id -> rounds.id safely
do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'sessions_current_round_fkey'
  ) then
    alter table public.sessions
      add constraint sessions_current_round_fkey
      foreign key (current_round_id) references public.rounds(id) on delete set null;
  end if;
end $$;

create table if not exists public.buzzer_winners (
  id uuid primary key default gen_random_uuid(),
  round_id uuid not null unique references public.rounds(id) on delete cascade,
  session_id uuid not null references public.sessions(id) on delete cascade,
  participant_id uuid not null references public.participants(id) on delete cascade,
  participant_name text not null,
  reaction_ms integer null,
  buzzed_at timestamptz not null default clock_timestamp()
);

create table if not exists public.buzzer_attempts (
  id uuid primary key default gen_random_uuid(),
  round_id uuid not null references public.rounds(id) on delete cascade,
  session_id uuid not null references public.sessions(id) on delete cascade,
  participant_id uuid not null references public.participants(id) on delete cascade,
  accepted_as_winner boolean not null default false,
  buzzed_at timestamptz not null default clock_timestamp(),
  unique (round_id, participant_id)
);

create table if not exists public.tab_switch_warnings (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(id) on delete cascade,
  round_id uuid null references public.rounds(id) on delete set null,
  participant_id uuid not null references public.participants(id) on delete cascade,
  participant_name text not null,
  event_type text not null check (event_type in ('visibility_hidden', 'window_blur')),
  created_at timestamptz not null default now()
);

-- Indexes for performance
create index if not exists idx_sessions_code on public.sessions(code);
create index if not exists idx_hosts_user_id on public.hosts(user_id);
create index if not exists idx_hosts_session_id on public.hosts(session_id);
create index if not exists idx_participants_session_id on public.participants(session_id);
create index if not exists idx_rounds_session_id on public.rounds(session_id);
create index if not exists idx_winners_session_id on public.buzzer_winners(session_id);
create index if not exists idx_warnings_session_id on public.tab_switch_warnings(session_id);

-- ----------------------------------------------------------------------------
-- 2. Helper Functions
-- ----------------------------------------------------------------------------

create or replace function public.is_session_host(p_session_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.hosts h
    where h.session_id = p_session_id
      and h.user_id = auth.uid()
  );
$$;

create or replace function public.generate_session_code()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_chars constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_code text;
  v_i integer;
  v_attempt integer := 0;
begin
  loop
    v_attempt := v_attempt + 1;
    v_code := '';
    for v_i in 1..6 loop
      v_code := v_code || substr(v_chars, 1 + floor(random() * length(v_chars))::int, 1);
    end loop;

    if not exists (select 1 from public.sessions where code = v_code) then
      return v_code;
    end if;

    if v_attempt > 30 then
      raise exception 'Failed to generate unique session code';
    end if;
  end loop;
end;
$$;

-- ----------------------------------------------------------------------------
-- 3. Row Level Security (RLS)
-- ----------------------------------------------------------------------------

alter table public.sessions enable row level security;
alter table public.hosts enable row level security;
alter table public.host_invites enable row level security;
alter table public.participants enable row level security;
alter table public.participant_secrets enable row level security;
alter table public.rounds enable row level security;
alter table public.buzzer_winners enable row level security;
alter table public.buzzer_attempts enable row level security;
alter table public.tab_switch_warnings enable row level security;

-- Drop existing policies so re-running script is clean
drop policy if exists "sessions_select_all" on public.sessions;
drop policy if exists "hosts_select_authorized" on public.hosts;
drop policy if exists "host_invites_select_authorized" on public.host_invites;
drop policy if exists "participants_select_all" on public.participants;
drop policy if exists "rounds_select_all" on public.rounds;
drop policy if exists "buzzer_winners_select_all" on public.buzzer_winners;
drop policy if exists "buzzer_attempts_select_all" on public.buzzer_attempts;
drop policy if exists "tab_switch_warnings_select_hosts" on public.tab_switch_warnings;

-- Public read access for live gameplay state (all mutations happen via SECURITY DEFINER RPCs)
create policy "sessions_select_all"
  on public.sessions for select
  using (true);

create policy "participants_select_all"
  on public.participants for select
  using (true);

create policy "rounds_select_all"
  on public.rounds for select
  using (true);

create policy "buzzer_winners_select_all"
  on public.buzzer_winners for select
  using (true);

create policy "buzzer_attempts_select_all"
  on public.buzzer_attempts for select
  using (true);

-- Restricted read access for host management & moderation logs
create policy "hosts_select_authorized"
  on public.hosts for select
  using (auth.uid() is not null and (user_id = auth.uid() or public.is_session_host(session_id)));

create policy "host_invites_select_authorized"
  on public.host_invites for select
  using (auth.uid() is not null and public.is_session_host(session_id));

create policy "tab_switch_warnings_select_hosts"
  on public.tab_switch_warnings for select
  using (auth.uid() is not null and public.is_session_host(session_id));

-- participant_secrets intentionally has NO policies (accessible only inside SECURITY DEFINER functions)

-- ----------------------------------------------------------------------------
-- 4. Atomic Server-Side RPC Functions
-- ----------------------------------------------------------------------------

-- 4a. Create a new buzzer session (Authenticated Host only)
create or replace function public.create_buzz_session(
  p_title text default 'BuzzMaster Live Session',
  p_host_name text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_host_name text;
  v_code text;
  v_session public.sessions%rowtype;
  v_round public.rounds%rowtype;
  v_host public.hosts%rowtype;
begin
  if v_uid is null then
    raise exception 'Authentication required to create a session';
  end if;

  select email into v_email from auth.users where id = v_uid;
  v_host_name := coalesce(nullif(trim(p_host_name), ''), split_part(coalesce(v_email, 'Host'), '@', 1));
  v_code := public.generate_session_code();

  insert into public.sessions (code, title, created_by, status)
  values (
    v_code,
    coalesce(nullif(trim(p_title), ''), 'BuzzMaster Live Session'),
    v_uid,
    'waiting'
  )
  returning * into v_session;

  insert into public.hosts (session_id, user_id, email, display_name, role)
  values (v_session.id, v_uid, v_email, v_host_name, 'owner')
  returning * into v_host;

  insert into public.rounds (session_id, round_number, status, created_by)
  values (v_session.id, 1, 'waiting', v_uid)
  returning * into v_round;

  update public.sessions
  set current_round_id = v_round.id,
      updated_at = now()
  where id = v_session.id
  returning * into v_session;

  return jsonb_build_object(
    'session', to_jsonb(v_session),
    'host', to_jsonb(v_host),
    'round', to_jsonb(v_round)
  );
end;
$$;

-- 4b. Generate a co-host invitation token (Authorized Host only)
create or replace function public.create_host_invite(
  p_session_id uuid,
  p_expires_minutes integer default 180
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_token text;
  v_invite public.host_invites%rowtype;
begin
  if v_uid is null or not public.is_session_host(p_session_id) then
    raise exception 'Unauthorized: Only an authorized host can invite co-hosts';
  end if;

  v_token := upper(encode(gen_random_bytes(6), 'hex'));

  insert into public.host_invites (session_id, invite_token, created_by, expires_at)
  values (
    p_session_id,
    v_token,
    v_uid,
    now() + make_interval(mins => greatest(5, p_expires_minutes))
  )
  returning * into v_invite;

  return to_jsonb(v_invite);
end;
$$;

-- 4c. Accept a co-host invitation (Authenticated User)
create or replace function public.accept_host_invite(
  p_session_code text,
  p_invite_token text,
  p_host_name text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_host_name text;
  v_session public.sessions%rowtype;
  v_invite public.host_invites%rowtype;
  v_host public.hosts%rowtype;
begin
  if v_uid is null then
    raise exception 'Please sign in as a host before accepting an invitation';
  end if;

  select * into v_session
  from public.sessions
  where code = upper(trim(p_session_code));

  if not found then
    raise exception 'Session not found for code %', upper(trim(p_session_code));
  end if;

  if v_session.status = 'ended' then
    raise exception 'This session has already ended';
  end if;

  -- If already a host, return existing record
  select * into v_host
  from public.hosts
  where session_id = v_session.id and user_id = v_uid;

  if found then
    return jsonb_build_object('session', to_jsonb(v_session), 'host', to_jsonb(v_host));
  end if;

  select * into v_invite
  from public.host_invites
  where session_id = v_session.id
    and invite_token = upper(trim(p_invite_token))
    and expires_at > now()
    and used_count < max_uses
  for update;

  if not found then
    raise exception 'Invalid or expired host invitation token';
  end if;

  select email into v_email from auth.users where id = v_uid;
  v_host_name := coalesce(nullif(trim(p_host_name), ''), split_part(coalesce(v_email, 'Co-Host'), '@', 1));

  insert into public.hosts (session_id, user_id, email, display_name, role)
  values (v_session.id, v_uid, v_email, v_host_name, 'cohost')
  returning * into v_host;

  update public.host_invites
  set used_count = used_count + 1
  where id = v_invite.id;

  return jsonb_build_object(
    'session', to_jsonb(v_session),
    'host', to_jsonb(v_host)
  );
end;
$$;

-- 4d. Join a session as a participant (duplicate-safe with reconnect token)
create or replace function public.join_buzz_session(
  p_session_code text,
  p_name text,
  p_client_token text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_clean_code text := upper(trim(coalesce(p_session_code, '')));
  v_clean_name text := trim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_norm_name text := lower(v_clean_name);
  v_token text := trim(coalesce(p_client_token, ''));
  v_session public.sessions%rowtype;
  v_participant public.participants%rowtype;
  v_existing_token text;
begin
  if length(v_clean_code) <> 6 then
    raise exception 'Please enter a valid 6-character session code';
  end if;

  if length(v_clean_name) < 2 or length(v_clean_name) > 32 then
    raise exception 'Display name must be between 2 and 32 characters';
  end if;

  if length(v_token) < 8 then
    raise exception 'Invalid client session token';
  end if;

  select * into v_session
  from public.sessions
  where code = v_clean_code;

  if not found then
    raise exception 'Session "%" not found. Check the code and try again.', v_clean_code;
  end if;

  if v_session.status = 'ended' then
    raise exception 'This session has already ended.';
  end if;

  select * into v_participant
  from public.participants
  where session_id = v_session.id
    and normalized_name = v_norm_name
  for update;

  if found then
    select client_token into v_existing_token
    from public.participant_secrets
    where participant_id = v_participant.id;

    if v_existing_token = v_token then
      update public.participants
      set is_online = true,
          last_seen_at = now(),
          name = v_clean_name
      where id = v_participant.id
      returning * into v_participant;

      return jsonb_build_object(
        'session', to_jsonb(v_session),
        'participant', to_jsonb(v_participant),
        'reconnected', true
      );
    else
      raise exception 'The name "%" is already taken in this session. Choose a different name.', v_clean_name;
    end if;
  end if;

  insert into public.participants (session_id, name, normalized_name, is_online, last_seen_at)
  values (v_session.id, v_clean_name, v_norm_name, true, now())
  returning * into v_participant;

  insert into public.participant_secrets (participant_id, client_token)
  values (v_participant.id, v_token);

  return jsonb_build_object(
    'session', to_jsonb(v_session),
    'participant', to_jsonb(v_participant),
    'reconnected', false
  );
end;
$$;

-- 4e. Host controls for round lifecycle (Authorized Host only)
create or replace function public.host_control_round(
  p_session_id uuid,
  p_action text,
  p_countdown_seconds integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_session public.sessions%rowtype;
  v_round public.rounds%rowtype;
  v_next_number integer;
  v_cd integer := greatest(0, least(30, coalesce(p_countdown_seconds, 0)));
begin
  if v_uid is null or not public.is_session_host(p_session_id) then
    raise exception 'Unauthorized: Only an authorized host can control rounds';
  end if;

  select * into v_session
  from public.sessions
  where id = p_session_id
  for update;

  if not found then
    raise exception 'Session not found';
  end if;

  if v_session.status = 'ended' then
    raise exception 'Cannot control rounds on an ended session';
  end if;

  if v_session.current_round_id is not null then
    select * into v_round
    from public.rounds
    where id = v_session.current_round_id
    for update;
  end if;

  if p_action = 'start' then
    if v_round.id is null then
      raise exception 'No active round found';
    end if;

    if v_round.status = 'locked' then
      raise exception 'Round % already has a winner. Reset this round or start a new round.', v_round.round_number;
    end if;

    if v_cd > 0 then
      update public.rounds
      set status = 'countdown',
          countdown_seconds = v_cd,
          countdown_ends_at = clock_timestamp() + make_interval(secs => v_cd),
          started_at = null,
          ended_at = null
      where id = v_round.id
      returning * into v_round;
    else
      update public.rounds
      set status = 'live',
          countdown_seconds = 0,
          countdown_ends_at = null,
          started_at = clock_timestamp(),
          ended_at = null
      where id = v_round.id
      returning * into v_round;
    end if;

    update public.sessions
    set status = 'active',
        updated_at = now()
    where id = p_session_id
    returning * into v_session;

  elsif p_action = 'activate_countdown' then
    if v_round.id is not null and v_round.status = 'countdown' then
      if v_round.countdown_ends_at <= clock_timestamp() + interval '250 milliseconds' then
        update public.rounds
        set status = 'live',
            started_at = coalesce(v_round.countdown_ends_at, clock_timestamp())
        where id = v_round.id
        returning * into v_round;
      end if;
    end if;

  elsif p_action = 'stop' then
    if v_round.id is not null and v_round.status in ('countdown', 'live', 'waiting') then
      update public.rounds
      set status = 'stopped',
          ended_at = clock_timestamp()
      where id = v_round.id
      returning * into v_round;
    end if;

  elsif p_action = 'reset' then
    if v_round.id is null then
      raise exception 'No round to reset';
    end if;

    delete from public.buzzer_winners where round_id = v_round.id;
    delete from public.buzzer_attempts where round_id = v_round.id;

    update public.rounds
    set status = 'waiting',
        countdown_seconds = 0,
        countdown_ends_at = null,
        started_at = null,
        ended_at = null
    where id = v_round.id
    returning * into v_round;

    update public.sessions
    set status = 'waiting',
        updated_at = now()
    where id = p_session_id
    returning * into v_session;

  elsif p_action = 'new_round' then
    select coalesce(max(round_number), 0) + 1 into v_next_number
    from public.rounds
    where session_id = p_session_id;

    -- Close out previous round if it was still open without a winner
    if v_round.id is not null and v_round.status in ('waiting', 'countdown', 'live') then
      update public.rounds
      set status = 'stopped',
          ended_at = coalesce(ended_at, clock_timestamp())
      where id = v_round.id;
    end if;

    insert into public.rounds (session_id, round_number, status, created_by)
    values (p_session_id, v_next_number, 'waiting', v_uid)
    returning * into v_round;

    update public.sessions
    set current_round_id = v_round.id,
        status = 'waiting',
        updated_at = now()
    where id = p_session_id
    returning * into v_session;

  else
    raise exception 'Unknown host round action: %', p_action;
  end if;

  return jsonb_build_object(
    'session', to_jsonb(v_session),
    'round', to_jsonb(v_round)
  );
end;
$$;

-- 4f. End session permanently (Authorized Host only)
create or replace function public.end_buzz_session(p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session public.sessions%rowtype;
begin
  if auth.uid() is null or not public.is_session_host(p_session_id) then
    raise exception 'Unauthorized: Only an authorized host can end this session';
  end if;

  update public.rounds
  set status = 'stopped',
      ended_at = coalesce(ended_at, clock_timestamp())
  where session_id = p_session_id
    and status in ('waiting', 'countdown', 'live');

  update public.sessions
  set status = 'ended',
      updated_at = now()
  where id = p_session_id
  returning * into v_session;

  return to_jsonb(v_session);
end;
$$;

-- 4g. CRITICAL: Atomic Buzz Submission (First Finger Wins, Strict Single Winner)
create or replace function public.submit_buzz(
  p_session_id uuid,
  p_round_id uuid,
  p_participant_id uuid,
  p_client_token text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_participant public.participants%rowtype;
  v_secret_token text;
  v_round public.rounds%rowtype;
  v_winner public.buzzer_winners%rowtype;
  v_now timestamptz := clock_timestamp();
  v_reaction_ms integer;
begin
  -- 1. Verify participant & secret token
  select * into v_participant
  from public.participants
  where id = p_participant_id
    and session_id = p_session_id;

  if not found then
    raise exception 'Participant is not registered in this session';
  end if;

  select client_token into v_secret_token
  from public.participant_secrets
  where participant_id = p_participant_id;

  if v_secret_token is distinct from p_client_token then
    raise exception 'Invalid participant session token';
  end if;

  -- 2. Lock the round row FOR UPDATE so concurrent buzzes serialize cleanly
  select * into v_round
  from public.rounds
  where id = p_round_id
    and session_id = p_session_id
  for update;

  if not found then
    raise exception 'Round not found';
  end if;

  -- Promote expired countdown to live atomically so 0s buzzes are never dropped
  if v_round.status = 'countdown' and v_round.countdown_ends_at is not null and v_now >= v_round.countdown_ends_at then
    update public.rounds
    set status = 'live',
        started_at = v_round.countdown_ends_at
    where id = v_round.id
    returning * into v_round;
  end if;

  -- 3. Prevent buzzing twice in the same round
  if exists (
    select 1 from public.buzzer_attempts
    where round_id = p_round_id and participant_id = p_participant_id
  ) then
    select * into v_winner from public.buzzer_winners where round_id = p_round_id;
    return jsonb_build_object(
      'accepted', false,
      'is_winner', coalesce(v_winner.participant_id = p_participant_id, false),
      'reason', 'already_buzzed',
      'winner', to_jsonb(v_winner)
    );
  end if;

  -- 4. Reject if round is not live (waiting, stopped, countdown, or already locked)
  if v_round.status <> 'live' then
    select * into v_winner from public.buzzer_winners where round_id = p_round_id;
    return jsonb_build_object(
      'accepted', false,
      'is_winner', coalesce(v_winner.participant_id = p_participant_id, false),
      'reason', case when v_round.status = 'locked' then 'already_won' else 'round_not_live' end,
      'round_status', v_round.status,
      'winner', to_jsonb(v_winner)
    );
  end if;

  v_reaction_ms := greatest(
    0,
    floor(extract(epoch from (v_now - coalesce(v_round.started_at, v_now))) * 1000)::integer
  );

  -- 5. Attempt atomic winner insert guarded by UNIQUE(round_id)
  insert into public.buzzer_winners (
    round_id,
    session_id,
    participant_id,
    participant_name,
    reaction_ms,
    buzzed_at
  )
  values (
    p_round_id,
    p_session_id,
    p_participant_id,
    v_participant.name,
    v_reaction_ms,
    v_now
  )
  on conflict (round_id) do nothing
  returning * into v_winner;

  if v_winner.id is not null then
    -- Winner claimed! Lock round immediately
    insert into public.buzzer_attempts (round_id, session_id, participant_id, accepted_as_winner, buzzed_at)
    values (p_round_id, p_session_id, p_participant_id, true, v_now)
    on conflict (round_id, participant_id) do nothing;

    update public.rounds
    set status = 'locked',
        ended_at = v_now
    where id = p_round_id;

    return jsonb_build_object(
      'accepted', true,
      'is_winner', true,
      'reason', 'winner',
      'winner', to_jsonb(v_winner)
    );
  else
    -- Another participant won first
    insert into public.buzzer_attempts (round_id, session_id, participant_id, accepted_as_winner, buzzed_at)
    values (p_round_id, p_session_id, p_participant_id, false, v_now)
    on conflict (round_id, participant_id) do nothing;

    select * into v_winner from public.buzzer_winners where round_id = p_round_id;

    return jsonb_build_object(
      'accepted', false,
      'is_winner', false,
      'reason', 'already_won',
      'winner', to_jsonb(v_winner)
    );
  end if;
end;
$$;

-- 4h. Record a tab-switch / window-blur warning during a live round
create or replace function public.record_tab_switch(
  p_session_id uuid,
  p_round_id uuid,
  p_participant_id uuid,
  p_client_token text,
  p_event_type text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_participant public.participants%rowtype;
  v_secret_token text;
  v_warning public.tab_switch_warnings%rowtype;
begin
  if p_event_type not in ('visibility_hidden', 'window_blur') then
    raise exception 'Invalid warning event type';
  end if;

  select * into v_participant
  from public.participants
  where id = p_participant_id
    and session_id = p_session_id
  for update;

  if not found then
    raise exception 'Participant not found';
  end if;

  select client_token into v_secret_token
  from public.participant_secrets
  where participant_id = p_participant_id;

  if v_secret_token is distinct from p_client_token then
    raise exception 'Invalid participant session token';
  end if;

  insert into public.tab_switch_warnings (
    session_id,
    round_id,
    participant_id,
    participant_name,
    event_type
  )
  values (
    p_session_id,
    p_round_id,
    p_participant_id,
    v_participant.name,
    p_event_type
  )
  returning * into v_warning;

  update public.participants
  set warning_count = warning_count + 1,
      last_seen_at = now()
  where id = p_participant_id
  returning * into v_participant;

  return jsonb_build_object(
    'participant', to_jsonb(v_participant),
    'warning', to_jsonb(v_warning)
  );
end;
$$;

-- 4i. Update participant online/offline status
create or replace function public.update_participant_status(
  p_participant_id uuid,
  p_client_token text,
  p_is_online boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_secret_token text;
begin
  select client_token into v_secret_token
  from public.participant_secrets
  where participant_id = p_participant_id;

  if v_secret_token is distinct from p_client_token then
    return;
  end if;

  update public.participants
  set is_online = coalesce(p_is_online, true),
      last_seen_at = now()
  where id = p_participant_id;
end;
$$;

-- ----------------------------------------------------------------------------
-- 5. Grants & Supabase Realtime Publication
-- ----------------------------------------------------------------------------

grant usage on schema public to anon, authenticated;
grant select on public.sessions, public.participants, public.rounds, public.buzzer_winners, public.buzzer_attempts to anon, authenticated;
grant select on public.hosts, public.host_invites, public.tab_switch_warnings to authenticated;

grant execute on function public.create_buzz_session(text, text) to authenticated;
grant execute on function public.create_host_invite(uuid, integer) to authenticated;
grant execute on function public.accept_host_invite(text, text, text) to authenticated;
grant execute on function public.host_control_round(uuid, text, integer) to authenticated;
grant execute on function public.end_buzz_session(uuid) to authenticated;

grant execute on function public.join_buzz_session(text, text, text) to anon, authenticated;
grant execute on function public.submit_buzz(uuid, uuid, uuid, text) to anon, authenticated;
grant execute on function public.record_tab_switch(uuid, uuid, uuid, text, text) to anon, authenticated;
grant execute on function public.update_participant_status(uuid, text, boolean) to anon, authenticated;

-- Ensure full row data on UPDATE/DELETE in Realtime payloads
alter table public.sessions replica identity full;
alter table public.hosts replica identity full;
alter table public.participants replica identity full;
alter table public.rounds replica identity full;
alter table public.buzzer_winners replica identity full;
alter table public.tab_switch_warnings replica identity full;

-- Add tables to Supabase Realtime publication safely
do $$
declare
  v_table text;
  v_tables text[] := array[
    'sessions',
    'hosts',
    'participants',
    'rounds',
    'buzzer_winners',
    'tab_switch_warnings'
  ];
begin
  foreach v_table in array v_tables loop
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = v_table
    ) then
      execute format('alter publication supabase_realtime add table public.%I', v_table);
    end if;
  end loop;
end $$;
