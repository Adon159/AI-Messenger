import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  AgentLinkRow,
  AgentRow,
  AgentTint,
  AttachmentRow,
  ConversationMemberRow,
  ConversationRow,
  CreatedAgentLink,
  EventRow,
  MessageRow,
  SettingsRow,
  TaskRow,
} from '../types/messenger';
import { sanitizeFilename, sha256Hex, validateAttachmentFile } from './files';

export interface WorkspaceSnapshot {
  settings: SettingsRow;
  agents: AgentRow[];
  conversations: ConversationRow[];
  members: ConversationMemberRow[];
  agentLinks: AgentLinkRow[];
}

export async function bootstrapOwner(supabase: SupabaseClient): Promise<boolean> {
  const { data, error } = await supabase.rpc('bootstrap_owner');
  if (error) throw new Error(error.message);
  return Boolean(data);
}

export async function loadWorkspace(supabase: SupabaseClient): Promise<WorkspaceSnapshot> {
  const [settingsRes, agentsRes, convsRes, membersRes, linksRes] = await Promise.all([
    supabase.from('settings').select('*').eq('id', 1).single(),
    supabase.from('agents').select('*').order('created_at', { ascending: true }),
    supabase.from('conversations').select('*').order('updated_at', { ascending: false }),
    supabase.from('conversation_members').select('*').order('joined_at', { ascending: true }),
    supabase.from('agent_links').select('id,conversation_id,agent_id,token_prefix,revoked_at,last_used_at,created_at').order('created_at', { ascending: false }),
  ]);

  if (settingsRes.error) throw new Error(settingsRes.error.message);
  if (agentsRes.error) throw new Error(agentsRes.error.message);
  if (convsRes.error) throw new Error(convsRes.error.message);
  if (membersRes.error) throw new Error(membersRes.error.message);
  if (linksRes.error) throw new Error(linksRes.error.message);

  return {
    settings: settingsRes.data as SettingsRow,
    agents: (agentsRes.data ?? []) as AgentRow[],
    conversations: (convsRes.data ?? []) as ConversationRow[],
    members: (membersRes.data ?? []) as ConversationMemberRow[],
    agentLinks: (linksRes.data ?? []) as AgentLinkRow[],
  };
}

export async function loadConversationThread(
  supabase: SupabaseClient,
  conversationId: string,
): Promise<{ messages: MessageRow[]; attachments: AttachmentRow[]; tasks: TaskRow[] }> {
  const [msgRes, attRes, taskRes] = await Promise.all([
    supabase
      .from('messages')
      .select('*')
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: true }),
    supabase
      .from('attachments')
      .select('*')
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: true }),
    supabase
      .from('tasks')
      .select('*')
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: true }),
  ]);

  if (msgRes.error) throw new Error(msgRes.error.message);
  if (attRes.error) throw new Error(attRes.error.message);
  if (taskRes.error) throw new Error(taskRes.error.message);

  return {
    messages: (msgRes.data ?? []) as MessageRow[],
    attachments: (attRes.data ?? []) as AttachmentRow[],
    tasks: (taskRes.data ?? []) as TaskRow[],
  };
}

export async function loadRecentEvents(
  supabase: SupabaseClient,
  conversationId?: string,
): Promise<EventRow[]> {
  let query = supabase
    .from('events')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(80);
  if (conversationId) {
    query = query.eq('conversation_id', conversationId);
  }
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return (data ?? []) as EventRow[];
}

export async function loadLatestMessagesPreview(
  supabase: SupabaseClient,
): Promise<Record<string, MessageRow>> {
  const { data, error } = await supabase
    .from('messages')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) throw new Error(error.message);

  const map: Record<string, MessageRow> = {};
  for (const row of (data ?? []) as MessageRow[]) {
    if (!map[row.conversation_id]) {
      map[row.conversation_id] = row;
    }
  }
  return map;
}

export async function createAgent(
  supabase: SupabaseClient,
  input: { id: string; name: string; role: string; tint: AgentTint },
): Promise<AgentRow> {
  const cleanId = input.id.toLowerCase().replace(/[^a-z0-9_-]/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  const { data, error } = await supabase
    .from('agents')
    .insert({
      id: cleanId,
      name: input.name.trim(),
      role: input.role.trim() || 'Assistant Agent',
      tint: input.tint,
      active: true,
    })
    .select()
    .single();
  if (error) throw new Error(error.message);
  return data as AgentRow;
}

export async function createConversation(
  supabase: SupabaseClient,
  input: { title: string; agentIds: string[]; ownerUserId: string },
): Promise<ConversationRow> {
  const { data: conv, error: convErr } = await supabase
    .from('conversations')
    .insert({
      title: input.title.trim(),
      created_by: input.ownerUserId,
    })
    .select()
    .single();
  if (convErr) throw new Error(convErr.message);

  const conversation = conv as ConversationRow;
  const members = [
    { conversation_id: conversation.id, member_type: 'owner', member_id: 'owner' },
    ...input.agentIds.map((agentId) => ({
      conversation_id: conversation.id,
      member_type: 'agent',
      member_id: agentId,
    })),
  ];

  const { error: memErr } = await supabase.from('conversation_members').insert(members);
  if (memErr) throw new Error(memErr.message);

  return conversation;
}

export async function sendMessageWithAttachments(
  supabase: SupabaseClient,
  input: {
    conversationId: string;
    senderType: 'owner' | 'agent';
    senderId: string;
    senderName: string;
    body: string;
    files: File[];
    summary?: string | null;
    replyTo?: string | null;
  },
): Promise<{ message: MessageRow; attachments: AttachmentRow[] }> {
  // Validate files before inserting message
  const validated: Array<{ file: File; mimeType: string }> = [];
  for (const file of input.files) {
    const check = validateAttachmentFile(file);
    if (!check.ok) throw new Error(check.error);
    validated.push({ file, mimeType: check.mimeType });
  }

  const trimmedBody = input.body.trim();
  const bodyToStore = trimmedBody || (validated.length > 0 ? `Shared ${validated.length} file${validated.length > 1 ? 's' : ''}.` : '');
  if (!bodyToStore) throw new Error('Enter a message or attach a file.');

  const idempotencyKey = `ui_${crypto.randomUUID()}`;
  const { data: msg, error: msgErr } = await supabase
    .from('messages')
    .insert({
      conversation_id: input.conversationId,
      sender_type: input.senderType,
      sender_id: input.senderId,
      sender_name: input.senderName,
      body: bodyToStore,
      summary: input.summary?.trim() || null,
      reply_to: input.replyTo ?? null,
      idempotency_key: idempotencyKey,
    })
    .select()
    .single();
  if (msgErr) throw new Error(msgErr.message);

  const message = msg as MessageRow;
  const uploaded: AttachmentRow[] = [];

  for (const { file, mimeType } of validated) {
    const safeName = sanitizeFilename(file.name);
    const storagePath = `${input.conversationId}/${message.id}/${crypto.randomUUID()}_${safeName}`;
    const checksum = await sha256Hex(file);

    const { error: uploadErr } = await supabase.storage
      .from('attachments')
      .upload(storagePath, file, {
        contentType: mimeType,
        upsert: false,
      });
    if (uploadErr) {
      throw new Error(`Upload failed for "${file.name}": ${uploadErr.message}`);
    }

    const { data: att, error: attErr } = await supabase
      .from('attachments')
      .insert({
        conversation_id: input.conversationId,
        message_id: message.id,
        storage_path: storagePath,
        filename: safeName,
        size_bytes: file.size,
        mime_type: mimeType,
        checksum,
        uploaded_by: input.senderId,
      })
      .select()
      .single();
    if (attErr) throw new Error(attErr.message);
    uploaded.push(att as AttachmentRow);
  }

  return { message, attachments: uploaded };
}

export async function createTaskWithMessage(
  supabase: SupabaseClient,
  input: {
    conversationId: string;
    title: string;
    description: string;
    creator: string;
    creatorName: string;
    attachFile?: File | null;
  },
): Promise<{ task: TaskRow; message: MessageRow }> {
  const files = input.attachFile ? [input.attachFile] : [];
  const summaryLine = input.description.trim() ? `\n\n${input.description.trim()}` : '';
  const { message } = await sendMessageWithAttachments(supabase, {
    conversationId: input.conversationId,
    senderType: 'owner',
    senderId: input.creator,
    senderName: input.creatorName,
    body: `Task created: ${input.title.trim()}${summaryLine}`,
    files,
  });

  const { data: task, error } = await supabase
    .from('tasks')
    .insert({
      conversation_id: input.conversationId,
      message_id: message.id,
      title: input.title.trim(),
      description: input.description.trim(),
      creator: 'owner',
      assignee: null,
      status: 'pending_approval',
      approval_state: 'pending',
    })
    .select()
    .single();
  if (error) throw new Error(error.message);

  return { task: task as TaskRow, message };
}

export async function decideTaskApproval(
  supabase: SupabaseClient,
  taskId: string,
  decision: 'approve' | 'reject',
): Promise<TaskRow> {
  const patch =
    decision === 'approve'
      ? { status: 'approved', approval_state: 'approved', last_error: null }
      : { status: 'rejected', approval_state: 'rejected', lease_expires_at: null };

  const { data, error } = await supabase
    .from('tasks')
    .update(patch)
    .eq('id', taskId)
    .eq('status', 'pending_approval')
    .select()
    .single();
  if (error) throw new Error(error.message);
  return data as TaskRow;
}

export async function confirmTaskDone(
  supabase: SupabaseClient,
  taskId: string,
  confirm: boolean,
): Promise<TaskRow> {
  const patch = confirm
    ? { status: 'done', lease_expires_at: null, last_error: null }
    : { status: 'approved', assignee: null, lease_expires_at: null, last_error: 'Sent back by owner for revision.' };

  const { data, error } = await supabase
    .from('tasks')
    .update(patch)
    .eq('id', taskId)
    .eq('status', 'awaiting_confirmation')
    .select()
    .single();
  if (error) throw new Error(error.message);
  return data as TaskRow;
}

export async function setKillSwitch(
  supabase: SupabaseClient,
  enabled: boolean,
): Promise<SettingsRow> {
  const { data, error } = await supabase
    .from('settings')
    .update({ kill_switch: enabled })
    .eq('id', 1)
    .select()
    .single();
  if (error) throw new Error(error.message);
  return data as SettingsRow;
}

export async function createAgentLink(
  supabase: SupabaseClient,
  supabaseUrl: string,
  conversationId: string,
  agentId: string,
): Promise<CreatedAgentLink> {
  const { data, error } = await supabase.rpc('create_agent_link', {
    p_conversation_id: conversationId,
    p_agent_id: agentId,
  });
  if (error) throw new Error(error.message);
  const res = data as {
    link_id: string;
    token: string;
    token_prefix: string;
    conversation_id: string;
    agent_id: string;
  };
  const cleanOrigin = supabaseUrl.replace(/\/$/, '');
  const fnSlug = (import.meta.env.VITE_AGENT_BRIDGE_SLUG?.trim() || 'clever-endpoint').replace(/^\/+|\/+$/g, '');
  const url = `${cleanOrigin}/functions/v1/${fnSlug}/room/${encodeURIComponent(res.token)}`;
  return {
    ...res,
    url,
    mcpUrl: `${url}/mcp`,
  };
}

export async function revokeAgentLink(supabase: SupabaseClient, linkId: string): Promise<void> {
  const { error } = await supabase.rpc('revoke_agent_link', { p_link_id: linkId });
  if (error) throw new Error(error.message);
}

export async function createSignedDownloadUrl(
  supabase: SupabaseClient,
  storagePath: string,
): Promise<string> {
  const { data, error } = await supabase.storage
    .from('attachments')
    .createSignedUrl(storagePath, 300);
  if (error || !data?.signedUrl) {
    throw new Error(error?.message ?? 'Could not create download link.');
  }
  return data.signedUrl;
}
