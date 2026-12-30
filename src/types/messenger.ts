export type ThemeMode = 'dark' | 'light' | 'system';

export type AgentTint = 'helium' | 'antigravity' | 'neutral' | 'amber';

export type TaskStatus =
  | 'open'
  | 'pending_approval'
  | 'approved'
  | 'claimed'
  | 'in_progress'
  | 'awaiting_confirmation'
  | 'done'
  | 'rejected'
  | 'failed'
  | 'blocked';

export type ApprovalState = 'pending' | 'approved' | 'rejected';

export interface SettingsRow {
  id: number;
  owner_user_id: string | null;
  kill_switch: boolean;
  max_handoffs_per_task: number;
  max_retries: number;
  max_tasks_per_hour: number;
  lease_duration_seconds: number;
  updated_at: string;
}

export interface AgentRow {
  id: string;
  name: string;
  role: string;
  tint: AgentTint;
  active: boolean;
  created_at: string;
}

export interface ConversationRow {
  id: string;
  title: string;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface ConversationMemberRow {
  conversation_id: string;
  member_type: 'owner' | 'agent';
  member_id: string;
  joined_at: string;
}

export interface MessageRow {
  id: string;
  conversation_id: string;
  sender_type: 'owner' | 'agent' | 'system';
  sender_id: string;
  sender_name: string;
  body: string;
  summary: string | null;
  reply_to: string | null;
  idempotency_key: string | null;
  created_at: string;
}

export interface AttachmentRow {
  id: string;
  conversation_id: string;
  message_id: string;
  storage_path: string;
  filename: string;
  size_bytes: number;
  mime_type: string;
  checksum: string | null;
  uploaded_by: string;
  created_at: string;
}

export interface TaskRow {
  id: string;
  conversation_id: string;
  message_id: string | null;
  result_message_id: string | null;
  title: string;
  description: string;
  creator: string;
  assignee: string | null;
  status: TaskStatus;
  approval_state: ApprovalState;
  retry_count: number;
  handoff_count: number;
  lease_expires_at: string | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
}

export interface AgentLinkRow {
  id: string;
  conversation_id: string;
  agent_id: string;
  token_prefix: string;
  revoked_at: string | null;
  last_used_at: string | null;
  created_at: string;
}

export interface EventRow {
  id: number;
  actor: string;
  action: string;
  target: string;
  conversation_id: string | null;
  details: Record<string, unknown>;
  created_at: string;
}

export interface CreatedAgentLink {
  link_id: string;
  token: string;
  token_prefix: string;
  conversation_id: string;
  agent_id: string;
  url: string;
  mcpUrl: string;
}

export interface SupabaseConfig {
  url: string;
  anonKey: string;
  source: 'env' | 'local';
}
