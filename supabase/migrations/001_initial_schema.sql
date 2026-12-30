-- AI Messenger — Initial Schema, RLS, Storage, and Atomic Agent RPCs
-- Target: Supabase (PostgreSQL 15+)
-- Safe to run once in Supabase SQL Editor or via `supabase db push`.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------

create table if not exists public.settings (
  id integer primary key check (id = 1),
  owner_user_id uuid references auth.users(id) on delete set null,
  kill_switch boolean not null default false,
  max_handoffs_per_task integer not null default 5 check (max_handoffs_per_task between 1 and 50),
  max_retries integer not null default 3 check (max_retries between 1 and 20),
  max_tasks_per_hour integer not null default 20 check (max_tasks_per_hour between 1 and 500),
  lease_duration_seconds integer not null default 900 check (lease_duration_seconds between 60 and 86400),
  updated_at timestamptz not null default now()
);

insert into public.settings (id)
values (1)
on conflict (id) do nothing;

create table if not exists public.agents (
  id text primary key check (id ~ '^[a-z0-9][a-z0-9_-]{1,40}$'),
  name text not null check (char_length(trim(name)) between 1 and 80),
  role text not null check (char_length(trim(role)) between 1 and 160),
  tint text not null default 'neutral' check (tint in ('helium', 'antigravity', 'neutral', 'amber')),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

insert into public.agents (id, name, role, tint, active)
values
  ('helium', 'Helium', 'Planner & Handoff Agent', 'helium', true),
  ('antigravity', 'Antigravity', 'Builder & Sandbox Agent', 'antigravity', true)
on conflict (id) do nothing;

create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(trim(title)) between 1 and 160),
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.conversation_members (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  member_type text not null check (member_type in ('owner', 'agent')),
  member_id text not null check (char_length(trim(member_id)) between 1 and 80),
  joined_at timestamptz not null default now(),
  primary key (conversation_id, member_type, member_id)
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_type text not null check (sender_type in ('owner', 'agent', 'system')),
  sender_id text not null,
  sender_name text not null,
  body text not null check (char_length(body) between 1 and 32000),
  summary text check (summary is null or char_length(summary) <= 2000),
  reply_to uuid references public.messages(id) on delete set null,
  idempotency_key text check (idempotency_key is null or char_length(idempotency_key) <= 200),
  created_at timestamptz not null default now()
);

create unique index if not exists messages_conversation_idempotency_idx
  on public.messages (conversation_id, idempotency_key)
  where idempotency_key is not null;

create index if not exists messages_conversation_created_idx
  on public.messages (conversation_id, created_at asc);

create table if not exists public.attachments (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  message_id uuid not null references public.messages(id) on delete cascade,
  storage_path text not null unique,
  filename text not null check (char_length(trim(filename)) between 1 and 255),
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 10485760),
  mime_type text not null check (mime_type in (
    'text/markdown',
    'text/plain',
    'application/json',
    'text/csv',
    'application/pdf',
    'image/png',
    'image/jpeg',
    'image/webp',
    'application/zip',
    'application/x-zip-compressed'
  )),
  checksum text check (checksum is null or checksum ~ '^[a-fA-F0-9]{64}$'),
  uploaded_by text not null,
  created_at timestamptz not null default now()
);

create index if not exists attachments_message_idx
  on public.attachments (message_id);

create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  message_id uuid references public.messages(id) on delete set null,
  result_message_id uuid references public.messages(id) on delete set null,
  title text not null check (char_length(trim(title)) between 1 and 200),
  description text not null default '' check (char_length(description) <= 8000),
  creator text not null,
  assignee text references public.agents(id) on delete set null,
  status text not null default 'pending_approval' check (status in (
    'open',
    'pending_approval',
    'approved',
    'claimed',
    'in_progress',
    'awaiting_confirmation',
    'done',
    'rejected',
    'failed',
    'blocked'
  )),
  approval_state text not null default 'pending' check (approval_state in ('pending', 'approved', 'rejected')),
  retry_count integer not null default 0 check (retry_count >= 0),
  handoff_count integer not null default 0 check (handoff_count >= 0),
  lease_expires_at timestamptz,
  last_error text check (last_error is null or char_length(last_error) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists tasks_conversation_created_idx
  on public.tasks (conversation_id, created_at asc);

create table if not exists public.agent_links (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  agent_id text not null references public.agents(id) on delete cascade,
  token_hash text not null unique,
  token_prefix text not null,
  revoked_at timestamptz,
  last_used_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists agent_links_conversation_agent_idx
  on public.agent_links (conversation_id, agent_id);

-- Append-only audit log
create table if not exists public.events (
  id bigint generated always as identity primary key,
  actor text not null,
  action text not null,
  target text not null,
  conversation_id uuid,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists events_created_idx
  on public.events (created_at desc);

create index if not exists events_conversation_idx
  on public.events (conversation_id, created_at desc);

-- ---------------------------------------------------------------------------
-- 2. Helpers & Audit Triggers
-- ---------------------------------------------------------------------------

create or replace function public.is_owner()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    auth.uid() is not null
    and exists (
      select 1
      from public.settings s
      where s.id = 1
        and s.owner_user_id = auth.uid()
    );
$$;

grant execute on function public.is_owner() to authenticated, service_role;

create or replace function public.owner_can_bootstrap()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    auth.uid() is not null
    and exists (
      select 1
      from public.settings s
      where s.id = 1
        and s.owner_user_id is null
    );
$$;

grant execute on function public.owner_can_bootstrap() to authenticated;

create or replace function public.bootstrap_owner()
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_updated integer;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  update public.settings
  set owner_user_id = v_uid,
      updated_at = now()
  where id = 1
    and owner_user_id is null;

  get diagnostics v_updated = row_count;

  if v_updated = 1 then
    insert into public.events (actor, action, target, details)
    values (v_uid::text, 'owner.bootstrapped', 'settings:1', '{}'::jsonb);
    return true;
  end if;

  return exists (
    select 1 from public.settings where id = 1 and owner_user_id = v_uid
  );
end;
$$;

revoke all on function public.bootstrap_owner() from public, anon;
grant execute on function public.bootstrap_owner() to authenticated;

-- Bump conversation.updated_at on new messages or tasks
create or replace function public.touch_conversation_updated_at()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.conversations
  set updated_at = now()
  where id = new.conversation_id;
  return new;
end;
$$;

drop trigger if exists trg_messages_touch_conv on public.messages;
create trigger trg_messages_touch_conv
  after insert on public.messages
  for each row execute function public.touch_conversation_updated_at();

drop trigger if exists trg_tasks_touch_conv on public.tasks;
create trigger trg_tasks_touch_conv
  after insert or update on public.tasks
  for each row execute function public.touch_conversation_updated_at();

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_tasks_updated_at on public.tasks;
create trigger trg_tasks_updated_at
  before update on public.tasks
  for each row execute function public.set_updated_at();

drop trigger if exists trg_settings_updated_at on public.settings;
create trigger trg_settings_updated_at
  before update on public.settings
  for each row execute function public.set_updated_at();

-- Append-only audit triggers for owner writes
create or replace function public.audit_settings_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.kill_switch is distinct from old.kill_switch then
    insert into public.events (actor, action, target, details)
    values (
      coalesce(auth.uid()::text, 'system'),
      case when new.kill_switch then 'kill_switch.enabled' else 'kill_switch.disabled' end,
      'settings:1',
      jsonb_build_object('kill_switch', new.kill_switch)
    );
  end if;
  return new;
end;
$$;

drop trigger if exists trg_audit_settings on public.settings;
create trigger trg_audit_settings
  after update on public.settings
  for each row execute function public.audit_settings_change();

create or replace function public.audit_task_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.events (actor, action, target, conversation_id, details)
    values (
      coalesce(auth.uid()::text, new.creator),
      'task.created',
      'task:' || new.id::text,
      new.conversation_id,
      jsonb_build_object('title', new.title, 'status', new.status, 'approval_state', new.approval_state)
    );
  elsif tg_op = 'UPDATE' and (new.status is distinct from old.status or new.approval_state is distinct from old.approval_state) then
    insert into public.events (actor, action, target, conversation_id, details)
    values (
      coalesce(auth.uid()::text, coalesce(new.assignee, 'system')),
      'task.status_changed',
      'task:' || new.id::text,
      new.conversation_id,
      jsonb_build_object(
        'from_status', old.status,
        'to_status', new.status,
        'approval_state', new.approval_state,
        'assignee', new.assignee
      )
    );
  end if;
  return new;
end;
$$;

drop trigger if exists trg_audit_tasks on public.tasks;
create trigger trg_audit_tasks
  after insert or update on public.tasks
  for each row execute function public.audit_task_change();

-- Expire stale leases (safe to call from read/claim/renew RPCs)
create or replace function public.expire_stale_leases(p_conversation_id uuid default null)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_max_retries integer;
  v_count integer := 0;
  v_row record;
begin
  select max_retries into v_max_retries from public.settings where id = 1;

  for v_row in
    select id, conversation_id, retry_count
    from public.tasks
    where status in ('claimed', 'in_progress')
      and lease_expires_at is not null
      and lease_expires_at < now()
      and (p_conversation_id is null or conversation_id = p_conversation_id)
    for update
  loop
    if v_row.retry_count + 1 >= v_max_retries then
      update public.tasks
      set status = 'blocked',
          assignee = null,
          lease_expires_at = null,
          retry_count = v_row.retry_count + 1,
          last_error = 'Lease expired and max retries reached.'
      where id = v_row.id;

      insert into public.events (actor, action, target, conversation_id, details)
      values (
        'system',
        'task.lease_expired_blocked',
        'task:' || v_row.id::text,
        v_row.conversation_id,
        jsonb_build_object('retry_count', v_row.retry_count + 1)
      );
    else
      update public.tasks
      set status = 'approved',
          assignee = null,
          lease_expires_at = null,
          retry_count = v_row.retry_count + 1,
          last_error = 'Lease expired; returned to approved queue.'
      where id = v_row.id;

      insert into public.events (actor, action, target, conversation_id, details)
      values (
        'system',
        'task.lease_expired',
        'task:' || v_row.id::text,
        v_row.conversation_id,
        jsonb_build_object('retry_count', v_row.retry_count + 1)
      );
    end if;

    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

revoke all on function public.expire_stale_leases(uuid) from public, anon, authenticated;
grant execute on function public.expire_stale_leases(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 3. Owner RPCs for Persistent Agent Links (hash-only storage)
-- ---------------------------------------------------------------------------

create or replace function public.create_agent_link(
  p_conversation_id uuid,
  p_agent_id text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_alphabet constant text := 'abcdefghjkmnpqrstuvwxyz23456789'; -- 31 unambiguous chars
  v_bytes bytea;
  v_code text := '';
  v_i integer;
  v_raw_token text;
  v_hash text;
  v_prefix text;
  v_link_id uuid;
begin
  if not public.is_owner() then
    raise exception 'Owner access required';
  end if;

  if not exists (
    select 1 from public.conversations where id = p_conversation_id
  ) then
    raise exception 'Conversation not found';
  end if;

  if not exists (
    select 1 from public.agents where id = p_agent_id
  ) then
    raise exception 'Agent not found';
  end if;

  -- Ensure agent is a member of this conversation
  insert into public.conversation_members (conversation_id, member_type, member_id)
  values (p_conversation_id, 'agent', p_agent_id)
  on conflict do nothing;

  -- Revoke any prior active link for this conversation + agent (one active persistent link per pair)
  update public.agent_links
  set revoked_at = now()
  where conversation_id = p_conversation_id
    and agent_id = p_agent_id
    and revoked_at is null;

  -- Generate clean 16-char room code (~79 bits entropy, no secret-key prefix/hex blob)
  v_bytes := extensions.gen_random_bytes(16);
  for v_i in 0..15 loop
    v_code := v_code || substr(v_alphabet, (get_byte(v_bytes, v_i) % length(v_alphabet)) + 1, 1);
  end loop;

  v_raw_token := p_agent_id || '-' || v_code;
  v_hash := encode(extensions.digest(convert_to(v_raw_token, 'UTF8'), 'sha256'), 'hex');
  v_prefix := p_agent_id || '-' || substr(v_code, 1, 4) || '…';

  insert into public.agent_links (conversation_id, agent_id, token_hash, token_prefix)
  values (p_conversation_id, p_agent_id, v_hash, v_prefix)
  returning id into v_link_id;

  insert into public.events (actor, action, target, conversation_id, details)
  values (
    auth.uid()::text,
    'agent_link.created',
    'agent_link:' || v_link_id::text,
    p_conversation_id,
    jsonb_build_object('agent_id', p_agent_id, 'token_prefix', v_prefix)
  );

  return jsonb_build_object(
    'link_id', v_link_id,
    'token', v_raw_token,
    'token_prefix', v_prefix,
    'conversation_id', p_conversation_id,
    'agent_id', p_agent_id
  );
end;
$$;

revoke all on function public.create_agent_link(uuid, text) from public, anon;
grant execute on function public.create_agent_link(uuid, text) to authenticated;

create or replace function public.revoke_agent_link(p_link_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_conv uuid;
  v_agent text;
begin
  if not public.is_owner() then
    raise exception 'Owner access required';
  end if;

  update public.agent_links
  set revoked_at = now()
  where id = p_link_id
    and revoked_at is null
  returning conversation_id, agent_id into v_conv, v_agent;

  if v_conv is null then
    return false;
  end if;

  insert into public.events (actor, action, target, conversation_id, details)
  values (
    auth.uid()::text,
    'agent_link.revoked',
    'agent_link:' || p_link_id::text,
    v_conv,
    jsonb_build_object('agent_id', v_agent)
  );

  return true;
end;
$$;

revoke all on function public.revoke_agent_link(uuid) from public, anon;
grant execute on function public.revoke_agent_link(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Service-Role-Only Agent RPCs (invoked exclusively by agent-bridge Edge Function)
-- ---------------------------------------------------------------------------

create or replace function public.resolve_agent_link(p_token text)
returns table (
  link_id uuid,
  conversation_id uuid,
  agent_id text,
  agent_name text,
  agent_role text
)
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_hash text;
  v_link_id uuid;
begin
  if p_token is null or char_length(p_token) < 12 then
    return;
  end if;

  v_hash := encode(extensions.digest(convert_to(p_token, 'UTF8'), 'sha256'), 'hex');

  select al.id into v_link_id
  from public.agent_links al
  join public.agents a on a.id = al.agent_id
  where al.token_hash = v_hash
    and al.revoked_at is null
    and a.active = true;

  if v_link_id is null then
    return;
  end if;

  update public.agent_links
  set last_used_at = now()
  where id = v_link_id;

  return query
  select al.id, al.conversation_id, a.id, a.name, a.role
  from public.agent_links al
  join public.agents a on a.id = al.agent_id
  where al.id = v_link_id;
end;
$$;

revoke all on function public.resolve_agent_link(text) from public, anon, authenticated;
grant execute on function public.resolve_agent_link(text) to service_role;

create or replace function public.agent_read_conversation(
  p_token text,
  p_since timestamptz default null,
  p_limit integer default 50
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_ctx record;
  v_settings record;
  v_conv record;
  v_members jsonb;
  v_messages jsonb;
  v_tasks jsonb;
  v_safe_limit integer := least(greatest(coalesce(p_limit, 50), 1), 200);
begin
  select * into v_ctx from public.resolve_agent_link(p_token);
  if v_ctx.link_id is null then
    return jsonb_build_object('ok', false, 'error', 'invalid_or_revoked_link');
  end if;

  perform public.expire_stale_leases(v_ctx.conversation_id);

  select * into v_settings from public.settings where id = 1;
  select id, title, created_by, created_at, updated_at into v_conv
  from public.conversations
  where id = v_ctx.conversation_id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'member_type', cm.member_type,
    'member_id', cm.member_id,
    'name', case when cm.member_type = 'owner' then 'Owner' else coalesce(a.name, cm.member_id) end,
    'role', case when cm.member_type = 'owner' then 'Owner' else coalesce(a.role, 'Agent') end
  ) order by cm.joined_at asc), '[]'::jsonb)
  into v_members
  from public.conversation_members cm
  left join public.agents a on cm.member_type = 'agent' and a.id = cm.member_id
  where cm.conversation_id = v_ctx.conversation_id;

  select coalesce(jsonb_agg(row_json order by created_at asc), '[]'::jsonb)
  into v_messages
  from (
    select
      m.created_at,
      jsonb_build_object(
        'id', m.id,
        'sender_type', m.sender_type,
        'sender_id', m.sender_id,
        'sender_name', m.sender_name,
        'body', m.body,
        'summary', m.summary,
        'reply_to', m.reply_to,
        'created_at', m.created_at,
        'attachments', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', att.id,
            'storage_path', att.storage_path,
            'filename', att.filename,
            'size_bytes', att.size_bytes,
            'mime_type', att.mime_type,
            'checksum', att.checksum
          ) order by att.created_at asc)
          from public.attachments att
          where att.message_id = m.id
        ), '[]'::jsonb)
      ) as row_json
    from public.messages m
    where m.conversation_id = v_ctx.conversation_id
      and (p_since is null or m.created_at > p_since)
    order by m.created_at desc
    limit v_safe_limit
  ) sub;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', t.id,
    'title', t.title,
    'description', t.description,
    'creator', t.creator,
    'assignee', t.assignee,
    'status', t.status,
    'approval_state', t.approval_state,
    'retry_count', t.retry_count,
    'handoff_count', t.handoff_count,
    'lease_expires_at', t.lease_expires_at,
    'message_id', t.message_id,
    'result_message_id', t.result_message_id,
    'last_error', t.last_error,
    'updated_at', t.updated_at
  ) order by t.created_at asc), '[]'::jsonb)
  into v_tasks
  from public.tasks t
  where t.conversation_id = v_ctx.conversation_id;

  return jsonb_build_object(
    'ok', true,
    'agent', jsonb_build_object('id', v_ctx.agent_id, 'name', v_ctx.agent_name, 'role', v_ctx.agent_role),
    'conversation', to_jsonb(v_conv),
    'members', v_members,
    'kill_switch', v_settings.kill_switch,
    'limits', jsonb_build_object(
      'max_handoffs_per_task', v_settings.max_handoffs_per_task,
      'max_retries', v_settings.max_retries,
      'max_tasks_per_hour', v_settings.max_tasks_per_hour,
      'lease_duration_seconds', v_settings.lease_duration_seconds
    ),
    'messages', v_messages,
    'tasks', v_tasks,
    'cursor', coalesce((
      select max(m.created_at) from public.messages m where m.conversation_id = v_ctx.conversation_id
    ), now())
  );
end;
$$;

create or replace function public.agent_claim_task(
  p_token text,
  p_task_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_ctx record;
  v_settings record;
  v_task record;
  v_lease_until timestamptz;
begin
  select * into v_ctx from public.resolve_agent_link(p_token);
  if v_ctx.link_id is null then
    return jsonb_build_object('ok', false, 'error', 'invalid_or_revoked_link');
  end if;

  select * into v_settings from public.settings where id = 1;
  if v_settings.kill_switch then
    insert into public.events (actor, action, target, conversation_id, details)
    values (v_ctx.agent_id, 'agent.blocked_by_kill_switch', 'task:' || p_task_id::text, v_ctx.conversation_id, '{}'::jsonb);
    return jsonb_build_object('ok', false, 'error', 'kill_switch_active');
  end if;

  perform public.expire_stale_leases(v_ctx.conversation_id);

  v_lease_until := now() + make_interval(secs => v_settings.lease_duration_seconds);

  update public.tasks
  set status = 'claimed',
      assignee = v_ctx.agent_id,
      lease_expires_at = v_lease_until
  where id = p_task_id
    and conversation_id = v_ctx.conversation_id
    and status = 'approved'
    and approval_state = 'approved'
    and assignee is null
  returning * into v_task;

  if v_task.id is null then
    return jsonb_build_object(
      'ok', false,
      'error', 'task_not_claimable',
      'detail', 'Task must exist in this conversation, be approved by the owner, and remain unassigned.'
    );
  end if;

  insert into public.events (actor, action, target, conversation_id, details)
  values (
    v_ctx.agent_id,
    'task.claimed',
    'task:' || v_task.id::text,
    v_ctx.conversation_id,
    jsonb_build_object('lease_expires_at', v_lease_until)
  );

  return jsonb_build_object('ok', true, 'task', to_jsonb(v_task));
end;
$$;

create or replace function public.agent_renew_lease(
  p_token text,
  p_task_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_ctx record;
  v_settings record;
  v_task record;
  v_lease_until timestamptz;
begin
  select * into v_ctx from public.resolve_agent_link(p_token);
  if v_ctx.link_id is null then
    return jsonb_build_object('ok', false, 'error', 'invalid_or_revoked_link');
  end if;

  select * into v_settings from public.settings where id = 1;
  if v_settings.kill_switch then
    return jsonb_build_object('ok', false, 'error', 'kill_switch_active');
  end if;

  v_lease_until := now() + make_interval(secs => v_settings.lease_duration_seconds);

  update public.tasks
  set status = 'in_progress',
      lease_expires_at = v_lease_until
  where id = p_task_id
    and conversation_id = v_ctx.conversation_id
    and assignee = v_ctx.agent_id
    and status in ('claimed', 'in_progress')
  returning * into v_task;

  if v_task.id is null then
    return jsonb_build_object('ok', false, 'error', 'lease_not_owned');
  end if;

  return jsonb_build_object('ok', true, 'task', to_jsonb(v_task));
end;
$$;

create or replace function public.agent_post_message(
  p_token text,
  p_body text,
  p_reply_to uuid default null,
  p_idempotency_key text default null,
  p_summary text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_ctx record;
  v_settings record;
  v_existing record;
  v_msg record;
begin
  select * into v_ctx from public.resolve_agent_link(p_token);
  if v_ctx.link_id is null then
    return jsonb_build_object('ok', false, 'error', 'invalid_or_revoked_link');
  end if;

  select * into v_settings from public.settings where id = 1;
  if v_settings.kill_switch then
    insert into public.events (actor, action, target, conversation_id, details)
    values (v_ctx.agent_id, 'agent.blocked_by_kill_switch', 'conversation:' || v_ctx.conversation_id::text, v_ctx.conversation_id, '{}'::jsonb);
    return jsonb_build_object('ok', false, 'error', 'kill_switch_active');
  end if;

  if p_body is null or char_length(trim(p_body)) = 0 then
    return jsonb_build_object('ok', false, 'error', 'empty_body');
  end if;

  if p_idempotency_key is not null and char_length(trim(p_idempotency_key)) > 0 then
    select * into v_existing
    from public.messages
    where conversation_id = v_ctx.conversation_id
      and idempotency_key = trim(p_idempotency_key);
    if v_existing.id is not null then
      return jsonb_build_object('ok', true, 'duplicate', true, 'message', to_jsonb(v_existing));
    end if;
  end if;

  if p_reply_to is not null and not exists (
    select 1 from public.messages where id = p_reply_to and conversation_id = v_ctx.conversation_id
  ) then
    return jsonb_build_object('ok', false, 'error', 'invalid_reply_to');
  end if;

  insert into public.messages (
    conversation_id,
    sender_type,
    sender_id,
    sender_name,
    body,
    summary,
    reply_to,
    idempotency_key
  )
  values (
    v_ctx.conversation_id,
    'agent',
    v_ctx.agent_id,
    v_ctx.agent_name,
    left(p_body, 32000),
    case when p_summary is not null then left(p_summary, 2000) else null end,
    p_reply_to,
    nullif(trim(coalesce(p_idempotency_key, '')), '')
  )
  returning * into v_msg;

  insert into public.events (actor, action, target, conversation_id, details)
  values (v_ctx.agent_id, 'message.posted', 'message:' || v_msg.id::text, v_ctx.conversation_id, '{}'::jsonb);

  return jsonb_build_object('ok', true, 'duplicate', false, 'message', to_jsonb(v_msg));
end;
$$;

create or replace function public.agent_submit_result(
  p_token text,
  p_task_id uuid,
  p_body text,
  p_summary text,
  p_idempotency_key text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_ctx record;
  v_settings record;
  v_task record;
  v_msg_result jsonb;
  v_msg_id uuid;
begin
  select * into v_ctx from public.resolve_agent_link(p_token);
  if v_ctx.link_id is null then
    return jsonb_build_object('ok', false, 'error', 'invalid_or_revoked_link');
  end if;

  select * into v_settings from public.settings where id = 1;
  if v_settings.kill_switch then
    return jsonb_build_object('ok', false, 'error', 'kill_switch_active');
  end if;

  if p_summary is null or char_length(trim(p_summary)) = 0 then
    return jsonb_build_object('ok', false, 'error', 'summary_required');
  end if;

  select * into v_task
  from public.tasks
  where id = p_task_id
    and conversation_id = v_ctx.conversation_id
  for update;

  if v_task.id is null then
    return jsonb_build_object('ok', false, 'error', 'task_not_found');
  end if;

  if v_task.assignee is distinct from v_ctx.agent_id or v_task.status not in ('claimed', 'in_progress') then
    return jsonb_build_object('ok', false, 'error', 'task_not_assigned_to_agent');
  end if;

  v_msg_result := public.agent_post_message(
    p_token,
    p_body,
    v_task.message_id,
    p_idempotency_key,
    p_summary
  );

  if not coalesce((v_msg_result->>'ok')::boolean, false) then
    return v_msg_result;
  end if;

  v_msg_id := (v_msg_result->'message'->>'id')::uuid;

  update public.tasks
  set status = 'awaiting_confirmation',
      result_message_id = v_msg_id,
      lease_expires_at = null,
      last_error = null
  where id = p_task_id
  returning * into v_task;

  insert into public.events (actor, action, target, conversation_id, details)
  values (
    v_ctx.agent_id,
    'task.result_submitted',
    'task:' || v_task.id::text,
    v_ctx.conversation_id,
    jsonb_build_object('result_message_id', v_msg_id)
  );

  return jsonb_build_object(
    'ok', true,
    'task', to_jsonb(v_task),
    'message', v_msg_result->'message'
  );
end;
$$;

create or replace function public.agent_fail_task(
  p_token text,
  p_task_id uuid,
  p_error text,
  p_block boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_ctx record;
  v_settings record;
  v_task record;
  v_next_retries integer;
  v_new_status text;
begin
  select * into v_ctx from public.resolve_agent_link(p_token);
  if v_ctx.link_id is null then
    return jsonb_build_object('ok', false, 'error', 'invalid_or_revoked_link');
  end if;

  select * into v_settings from public.settings where id = 1;

  select * into v_task
  from public.tasks
  where id = p_task_id
    and conversation_id = v_ctx.conversation_id
  for update;

  if v_task.id is null or v_task.assignee is distinct from v_ctx.agent_id then
    return jsonb_build_object('ok', false, 'error', 'task_not_assigned_to_agent');
  end if;

  v_next_retries := v_task.retry_count + 1;
  if p_block or v_next_retries >= v_settings.max_retries then
    v_new_status := 'blocked';
  else
    v_new_status := 'failed';
  end if;

  update public.tasks
  set status = v_new_status,
      retry_count = v_next_retries,
      lease_expires_at = null,
      last_error = left(coalesce(p_error, 'Agent reported a failure.'), 2000)
  where id = p_task_id
  returning * into v_task;

  insert into public.events (actor, action, target, conversation_id, details)
  values (
    v_ctx.agent_id,
    'task.failed',
    'task:' || v_task.id::text,
    v_ctx.conversation_id,
    jsonb_build_object('status', v_new_status, 'retry_count', v_next_retries)
  );

  return jsonb_build_object('ok', true, 'task', to_jsonb(v_task));
end;
$$;

create or replace function public.agent_create_handoff_task(
  p_token text,
  p_title text,
  p_description text default '',
  p_message_id uuid default null,
  p_parent_task_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_ctx record;
  v_settings record;
  v_recent_count integer;
  v_handoff_count integer := 1;
  v_task record;
begin
  select * into v_ctx from public.resolve_agent_link(p_token);
  if v_ctx.link_id is null then
    return jsonb_build_object('ok', false, 'error', 'invalid_or_revoked_link');
  end if;

  select * into v_settings from public.settings where id = 1;
  if v_settings.kill_switch then
    return jsonb_build_object('ok', false, 'error', 'kill_switch_active');
  end if;

  select count(*) into v_recent_count
  from public.tasks
  where created_at > now() - interval '1 hour';

  if v_recent_count >= v_settings.max_tasks_per_hour then
    return jsonb_build_object('ok', false, 'error', 'rate_limit_max_tasks_per_hour');
  end if;

  if p_parent_task_id is not null then
    select handoff_count + 1 into v_handoff_count
    from public.tasks
    where id = p_parent_task_id
      and conversation_id = v_ctx.conversation_id;

    if v_handoff_count >= v_settings.max_handoffs_per_task then
      update public.tasks
      set status = 'blocked',
          last_error = 'Max handoffs per task reached.'
      where id = p_parent_task_id;
      return jsonb_build_object('ok', false, 'error', 'max_handoffs_reached');
    end if;
  end if;

  insert into public.tasks (
    conversation_id,
    message_id,
    title,
    description,
    creator,
    status,
    approval_state,
    handoff_count
  )
  values (
    v_ctx.conversation_id,
    p_message_id,
    left(trim(p_title), 200),
    left(coalesce(p_description, ''), 8000),
    v_ctx.agent_id,
    'pending_approval',
    'pending',
    coalesce(v_handoff_count, 1)
  )
  returning * into v_task;

  return jsonb_build_object('ok', true, 'task', to_jsonb(v_task));
end;
$$;

create or replace function public.agent_register_attachment(
  p_token text,
  p_message_id uuid,
  p_storage_path text,
  p_filename text,
  p_size_bytes bigint,
  p_mime_type text,
  p_checksum text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_ctx record;
  v_settings record;
  v_att record;
begin
  select * into v_ctx from public.resolve_agent_link(p_token);
  if v_ctx.link_id is null then
    return jsonb_build_object('ok', false, 'error', 'invalid_or_revoked_link');
  end if;

  select * into v_settings from public.settings where id = 1;
  if v_settings.kill_switch then
    return jsonb_build_object('ok', false, 'error', 'kill_switch_active');
  end if;

  if not exists (
    select 1 from public.messages where id = p_message_id and conversation_id = v_ctx.conversation_id
  ) then
    return jsonb_build_object('ok', false, 'error', 'message_not_found');
  end if;

  if p_storage_path not like (v_ctx.conversation_id::text || '/' || p_message_id::text || '/%') then
    return jsonb_build_object('ok', false, 'error', 'invalid_storage_path');
  end if;

  insert into public.attachments (
    conversation_id,
    message_id,
    storage_path,
    filename,
    size_bytes,
    mime_type,
    checksum,
    uploaded_by
  )
  values (
    v_ctx.conversation_id,
    p_message_id,
    p_storage_path,
    left(trim(p_filename), 255),
    p_size_bytes,
    p_mime_type,
    p_checksum,
    v_ctx.agent_id
  )
  returning * into v_att;

  insert into public.events (actor, action, target, conversation_id, details)
  values (v_ctx.agent_id, 'attachment.uploaded', 'attachment:' || v_att.id::text, v_ctx.conversation_id, jsonb_build_object('filename', v_att.filename, 'size_bytes', v_att.size_bytes));

  return jsonb_build_object('ok', true, 'attachment', to_jsonb(v_att));
end;
$$;

revoke all on function public.agent_read_conversation(text, timestamptz, integer) from public, anon, authenticated;
revoke all on function public.agent_claim_task(text, uuid) from public, anon, authenticated;
revoke all on function public.agent_renew_lease(text, uuid) from public, anon, authenticated;
revoke all on function public.agent_post_message(text, text, uuid, text, text) from public, anon, authenticated;
revoke all on function public.agent_submit_result(text, uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.agent_fail_task(text, uuid, text, boolean) from public, anon, authenticated;
revoke all on function public.agent_create_handoff_task(text, text, text, uuid, uuid) from public, anon, authenticated;
revoke all on function public.agent_register_attachment(text, uuid, text, text, bigint, text, text) from public, anon, authenticated;

grant execute on function public.agent_read_conversation(text, timestamptz, integer) to service_role;
grant execute on function public.agent_claim_task(text, uuid) to service_role;
grant execute on function public.agent_renew_lease(text, uuid) to service_role;
grant execute on function public.agent_post_message(text, text, uuid, text, text) to service_role;
grant execute on function public.agent_submit_result(text, uuid, text, text, text) to service_role;
grant execute on function public.agent_fail_task(text, uuid, text, boolean) to service_role;
grant execute on function public.agent_create_handoff_task(text, text, text, uuid, uuid) to service_role;
grant execute on function public.agent_register_attachment(text, uuid, text, text, bigint, text, text) to service_role;

-- ---------------------------------------------------------------------------
-- 5. Row Level Security (strict owner-only; anon gets nothing)
-- ---------------------------------------------------------------------------

alter table public.settings enable row level security;
alter table public.agents enable row level security;
alter table public.conversations enable row level security;
alter table public.conversation_members enable row level security;
alter table public.messages enable row level security;
alter table public.attachments enable row level security;
alter table public.tasks enable row level security;
alter table public.agent_links enable row level security;
alter table public.events enable row level security;

create policy "owner_select_settings" on public.settings for select to authenticated using (public.is_owner());
create policy "owner_update_settings" on public.settings for update to authenticated using (public.is_owner()) with check (public.is_owner());

create policy "owner_all_agents" on public.agents for all to authenticated using (public.is_owner()) with check (public.is_owner());
create policy "owner_all_conversations" on public.conversations for all to authenticated using (public.is_owner()) with check (public.is_owner());
create policy "owner_all_members" on public.conversation_members for all to authenticated using (public.is_owner()) with check (public.is_owner());
create policy "owner_all_messages" on public.messages for all to authenticated using (public.is_owner()) with check (public.is_owner());
create policy "owner_all_attachments" on public.attachments for all to authenticated using (public.is_owner()) with check (public.is_owner());
create policy "owner_all_tasks" on public.tasks for all to authenticated using (public.is_owner()) with check (public.is_owner());

-- Owner can view/revoke metadata; link creation uses create_agent_link RPC
create policy "owner_select_agent_links" on public.agent_links for select to authenticated using (public.is_owner());
create policy "owner_update_agent_links" on public.agent_links for update to authenticated using (public.is_owner()) with check (public.is_owner());
create policy "owner_delete_agent_links" on public.agent_links for delete to authenticated using (public.is_owner());

-- Append-only events: owner reads only
create policy "owner_select_events" on public.events for select to authenticated using (public.is_owner());

-- Explicit SQL table grants (required when default Data API auto-grants are disabled).
-- RLS above still restricts every authenticated query strictly to settings.owner_user_id.
revoke all on table
  public.settings,
  public.agents,
  public.conversations,
  public.conversation_members,
  public.messages,
  public.attachments,
  public.tasks,
  public.agent_links,
  public.events
from anon;

grant select, update on table public.settings to authenticated;
grant select, insert, update, delete on table
  public.agents,
  public.conversations,
  public.conversation_members,
  public.messages,
  public.attachments,
  public.tasks
to authenticated;
grant select, update, delete on table public.agent_links to authenticated;
grant select on table public.events to authenticated;

grant all on table
  public.settings,
  public.agents,
  public.conversations,
  public.conversation_members,
  public.messages,
  public.attachments,
  public.tasks,
  public.agent_links,
  public.events
to service_role;
grant usage, select on all sequences in schema public to service_role;

-- ---------------------------------------------------------------------------
-- 6. Private Storage Bucket (10 MB max, strict MIME allowlist)
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'attachments',
  'attachments',
  false,
  10485760,
  array[
    'text/markdown',
    'text/plain',
    'application/json',
    'text/csv',
    'application/pdf',
    'image/png',
    'image/jpeg',
    'image/webp',
    'application/zip',
    'application/x-zip-compressed'
  ]
)
on conflict (id) do update set
  public = false,
  file_size_limit = 10485760,
  allowed_mime_types = excluded.allowed_mime_types;

create policy "owner_select_attachments_storage"
  on storage.objects for select to authenticated
  using (bucket_id = 'attachments' and public.is_owner());

create policy "owner_insert_attachments_storage"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'attachments' and public.is_owner());

create policy "owner_delete_attachments_storage"
  on storage.objects for delete to authenticated
  using (bucket_id = 'attachments' and public.is_owner());

-- ---------------------------------------------------------------------------
-- 7. Realtime Publication
-- ---------------------------------------------------------------------------

do $$
declare
  v_table text;
begin
  foreach v_table in array array[
    'settings',
    'agents',
    'conversations',
    'conversation_members',
    'messages',
    'attachments',
    'tasks',
    'agent_links'
  ]
  loop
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

-- ---------------------------------------------------------------------------
-- 8. Optional 30-day Retention Cleanup (uncomment pg_cron snippet to enable)
-- ---------------------------------------------------------------------------
/*
create or replace function public.cleanup_old_records(p_days integer default 30)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.messages
  where created_at < now() - make_interval(days => p_days);

  delete from public.tasks
  where status in ('done', 'rejected', 'failed')
    and updated_at < now() - make_interval(days => p_days);
end;
$$;

-- Enable pg_cron extension in Supabase Dashboard first, then schedule daily:
-- select cron.schedule('ai-messenger-retention-30d', '0 3 * * *', $$select public.cleanup_old_records(30);$$);
*/
