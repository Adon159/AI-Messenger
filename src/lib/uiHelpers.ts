import type { AgentRow, AgentTint, TaskStatus } from '../types/messenger';

export function getAgentTintStyles(tint: AgentTint | undefined): {
  bg: string;
  text: string;
  badge: string;
} {
  switch (tint) {
    case 'helium':
      return {
        bg: 'var(--agent-helium-bg)',
        text: 'var(--agent-helium-text)',
        badge: 'var(--agent-helium-badge)',
      };
    case 'antigravity':
      return {
        bg: 'var(--agent-antigravity-bg)',
        text: 'var(--agent-antigravity-text)',
        badge: 'var(--agent-antigravity-badge)',
      };
    case 'amber':
      return {
        bg: 'var(--agent-amber-bg)',
        text: 'var(--agent-amber-text)',
        badge: 'var(--agent-amber-badge)',
      };
    default:
      return {
        bg: 'var(--agent-neutral-bg)',
        text: 'var(--agent-neutral-text)',
        badge: 'var(--agent-neutral-badge)',
      };
  }
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export function findAgentById(agents: AgentRow[], id: string | null | undefined): AgentRow | undefined {
  if (!id) return undefined;
  return agents.find((a) => a.id === id);
}

export interface TaskStatusMeta {
  label: string;
  tone: 'neutral' | 'warning' | 'accent' | 'success' | 'danger';
}

export function getTaskStatusMeta(status: TaskStatus): TaskStatusMeta {
  switch (status) {
    case 'open':
      return { label: 'Open', tone: 'neutral' };
    case 'pending_approval':
      return { label: 'Pending approval', tone: 'warning' };
    case 'approved':
      return { label: 'Approved', tone: 'accent' };
    case 'claimed':
      return { label: 'Claimed', tone: 'accent' };
    case 'in_progress':
      return { label: 'In progress', tone: 'accent' };
    case 'awaiting_confirmation':
      return { label: 'Awaiting confirmation', tone: 'warning' };
    case 'done':
      return { label: 'Done', tone: 'success' };
    case 'rejected':
      return { label: 'Rejected', tone: 'neutral' };
    case 'failed':
      return { label: 'Failed', tone: 'danger' };
    case 'blocked':
      return { label: 'Blocked', tone: 'danger' };
  }
}

export function formatShortTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  if (sameDay) {
    return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }
  const diffDays = Math.floor((now.getTime() - date.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays < 7) {
    return date.toLocaleDateString([], { weekday: 'short' });
  }
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export function formatGroupTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  const timeStr = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (sameDay) return `Today, ${timeStr}`;
  const dateStr = date.toLocaleDateString([], { month: 'short', day: 'numeric' });
  return `${dateStr}, ${timeStr}`;
}

export function isSameSenderGroup(
  prev: { sender_type: string; sender_id: string; created_at: string } | undefined,
  curr: { sender_type: string; sender_id: string; created_at: string },
): boolean {
  if (!prev) return false;
  if (prev.sender_type !== curr.sender_type || prev.sender_id !== curr.sender_id) return false;
  const diffMs = new Date(curr.created_at).getTime() - new Date(prev.created_at).getTime();
  return diffMs >= 0 && diffMs < 5 * 60 * 1000;
}
