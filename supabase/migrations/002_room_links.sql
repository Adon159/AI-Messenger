-- AI Messenger — Additive migration: clean room-style persistent agent links
-- Safe to run on an existing Project Unicorn database (preserves all data & old links).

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

  -- Revoke any prior active link for this conversation + agent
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

notify pgrst, 'reload schema';
