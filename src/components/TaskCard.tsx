import { useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Check, X, RotateCcw, Loader2, AlertCircle } from 'lucide-react';
import type { AgentRow, TaskRow } from '../types/messenger';
import { confirmTaskDone, decideTaskApproval } from '../lib/dataApi';
import { findAgentById, getTaskStatusMeta } from '../lib/uiHelpers';

interface TaskCardProps {
  supabase: SupabaseClient;
  task: TaskRow;
  agents: AgentRow[];
  onUpdated: (task: TaskRow) => void;
}

export function TaskCard({ supabase, task, agents, onUpdated }: TaskCardProps) {
  const [busyAction, setBusyAction] = useState<'approve' | 'reject' | 'done' | 'rework' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const meta = getTaskStatusMeta(task.status);
  const assignee = findAgentById(agents, task.assignee);

  const pillStyles: Record<typeof meta.tone, { bg: string; color: string; border: string }> = {
    neutral: {
      bg: 'var(--bg-hover)',
      color: 'var(--text-secondary)',
      border: 'var(--border-hairline)',
    },
    accent: {
      bg: 'var(--bg-active)',
      color: 'var(--accent)',
      border: 'rgba(0, 113, 227, 0.25)',
    },
    warning: {
      bg: 'var(--warning-bg)',
      color: 'var(--warning-text)',
      border: 'var(--warning-border)',
    },
    success: {
      bg: 'var(--success-bg)',
      color: 'var(--success-text)',
      border: 'var(--success-border)',
    },
    danger: {
      bg: 'var(--danger-bg)',
      color: 'var(--danger-text)',
      border: 'var(--danger-border)',
    },
  };

  const pill = pillStyles[meta.tone];

  async function handleApproval(decision: 'approve' | 'reject') {
    setError(null);
    setBusyAction(decision);
    try {
      const updated = await decideTaskApproval(supabase, task.id, decision);
      onUpdated(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update task.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleConfirm(confirm: boolean) {
    setError(null);
    setBusyAction(confirm ? 'done' : 'rework');
    try {
      const updated = await confirmTaskDone(supabase, task.id, confirm);
      onUpdated(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update task.');
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <div
      className="w-full max-w-[520px] rounded-[16px] p-4 animate-msg"
      style={{
        backgroundColor: 'var(--bg-surface)',
        border: '1px solid var(--border-hairline)',
      }}
      data-testid={`task-card-${task.id}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="text-[15px] font-semibold tracking-[-0.01em] leading-snug" style={{ color: 'var(--text-primary)' }}>
            {task.title}
          </h3>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px]" style={{ color: 'var(--text-secondary)' }}>
            <span>{assignee ? assignee.name : 'Unassigned'}</span>
            {(task.retry_count > 0 || task.handoff_count > 0) && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">
                  {task.retry_count > 0 ? `Retry ${task.retry_count}` : ''}
                  {task.retry_count > 0 && task.handoff_count > 0 ? ' · ' : ''}
                  {task.handoff_count > 0 ? `Handoff ${task.handoff_count}` : ''}
                </span>
              </>
            )}
          </div>
        </div>

        <span
          className="inline-flex items-center rounded-full px-2.5 py-1 text-[12px] font-medium whitespace-nowrap shrink-0"
          style={{
            backgroundColor: pill.bg,
            color: pill.color,
            border: `1px solid ${pill.border}`,
          }}
        >
          {meta.label}
        </span>
      </div>

      {task.description && (
        <p className="mt-2.5 text-[14px] leading-[1.45] whitespace-pre-wrap" style={{ color: 'var(--text-secondary)' }}>
          {task.description}
        </p>
      )}

      {task.last_error && (task.status === 'blocked' || task.status === 'failed' || task.status === 'approved') && (
        <div
          className="mt-3 flex items-start gap-2 rounded-[10px] px-3 py-2 text-[12px]"
          style={{
            backgroundColor: task.status === 'approved' ? 'var(--warning-bg)' : 'var(--danger-bg)',
            color: task.status === 'approved' ? 'var(--warning-text)' : 'var(--danger-text)',
            border: `1px solid ${task.status === 'approved' ? 'var(--warning-border)' : 'var(--danger-border)'}`,
          }}
        >
          <AlertCircle size={14} className="shrink-0 mt-0.5" />
          <span>{task.last_error}</span>
        </div>
      )}

      {task.status === 'pending_approval' && (
        <div className="mt-3.5 pt-3 flex items-center gap-2" style={{ borderTop: '1px solid var(--border-hairline)' }}>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => handleApproval('approve')}
            className="min-h-[40px] sm:min-h-[36px] flex-1 rounded-full px-4 py-1.5 text-[13px] font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
          >
            {busyAction === 'approve' ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} strokeWidth={2} />}
            <span>Approve</span>
          </button>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => handleApproval('reject')}
            className="min-h-[40px] sm:min-h-[36px] flex-1 rounded-full px-4 py-1.5 text-[13px] font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
            style={{
              backgroundColor: 'var(--bg-hover)',
              color: 'var(--text-primary)',
              border: '1px solid var(--border-hairline)',
            }}
          >
            {busyAction === 'reject' ? <Loader2 size={14} className="animate-spin" /> : <X size={14} strokeWidth={2} />}
            <span>Reject</span>
          </button>
        </div>
      )}

      {task.status === 'awaiting_confirmation' && (
        <div className="mt-3.5 pt-3 flex items-center gap-2" style={{ borderTop: '1px solid var(--border-hairline)' }}>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => handleConfirm(true)}
            className="min-h-[40px] sm:min-h-[36px] flex-1 rounded-full px-4 py-1.5 text-[13px] font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
          >
            {busyAction === 'done' ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} strokeWidth={2} />}
            <span>Confirm done</span>
          </button>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => handleConfirm(false)}
            className="min-h-[40px] sm:min-h-[36px] rounded-full px-4 py-1.5 text-[13px] font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
            style={{
              backgroundColor: 'var(--bg-hover)',
              color: 'var(--text-primary)',
              border: '1px solid var(--border-hairline)',
            }}
          >
            {busyAction === 'rework' ? <Loader2 size={14} className="animate-spin" /> : <RotateCcw size={14} strokeWidth={1.8} />}
            <span>Send back</span>
          </button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mt-2.5 rounded-[10px] px-3 py-2 text-[12px]"
          style={{
            backgroundColor: 'var(--danger-bg)',
            color: 'var(--danger-text)',
            border: '1px solid var(--danger-border)',
          }}
        >
          {error}
        </div>
      )}
    </div>
  );
}
