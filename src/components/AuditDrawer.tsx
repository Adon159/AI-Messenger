import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { X, Loader2 } from 'lucide-react';
import type { EventRow, SettingsRow } from '../types/messenger';
import { loadRecentEvents } from '../lib/dataApi';
import { formatGroupTimestamp } from '../lib/uiHelpers';

interface AuditDrawerProps {
  open: boolean;
  onClose: () => void;
  supabase: SupabaseClient;
  settings: SettingsRow | null;
}

export function AuditDrawer({ open, onClose, supabase, settings }: AuditDrawerProps) {
  const [events, setEvents] = useState<EventRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    setError(null);
    loadRecentEvents(supabase)
      .then((rows) => {
        if (active) setEvents(rows);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Could not load audit log.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => {
      active = false;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, supabase, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end animate-fade"
      style={{ backgroundColor: 'rgba(0, 0, 0, 0.45)' }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="audit-drawer-title"
    >
      <div
        className="w-full max-w-[440px] h-full flex flex-col floating-surface"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="px-5 py-4 flex items-center justify-between gap-3 shrink-0"
          style={{ borderBottom: '1px solid var(--border-hairline)' }}
        >
          <div>
            <h2 id="audit-drawer-title" className="text-[18px] font-semibold tracking-[-0.015em]">
              Audit log
            </h2>
            <p className="text-[12px]" style={{ color: 'var(--text-tertiary)' }}>
              Append-only record of owner and agent writes
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="h-9 w-9 rounded-full inline-flex items-center justify-center cursor-pointer"
            style={{ backgroundColor: 'var(--bg-hover)', color: 'var(--text-secondary)' }}
          >
            <X size={16} />
          </button>
        </div>

        {settings && (
          <div
            className="px-5 py-3 text-[12px] flex flex-wrap gap-x-4 gap-y-1 tabular-nums shrink-0"
            style={{ borderBottom: '1px solid var(--border-hairline)', color: 'var(--text-secondary)' }}
          >
            <span>Max handoffs: {settings.max_handoffs_per_task}</span>
            <span>Max retries: {settings.max_retries}</span>
            <span>Max tasks/hr: {settings.max_tasks_per_hour}</span>
            <span>Lease: {Math.round(settings.lease_duration_seconds / 60)} min</span>
          </div>
        )}

        <div className="flex-1 overflow-y-auto quiet-scroll px-5 py-4">
          {loading ? (
            <div className="py-12 flex justify-center">
              <Loader2 size={18} className="animate-spin" style={{ color: 'var(--text-tertiary)' }} />
            </div>
          ) : error ? (
            <div
              role="alert"
              className="rounded-[12px] px-3.5 py-2.5 text-[13px]"
              style={{
                backgroundColor: 'var(--danger-bg)',
                color: 'var(--danger-text)',
                border: '1px solid var(--danger-border)',
              }}
            >
              {error}
            </div>
          ) : events.length === 0 ? (
            <p className="text-[14px] py-8 text-center" style={{ color: 'var(--text-tertiary)' }}>
              No audit events recorded yet.
            </p>
          ) : (
            <div className="divide-y" style={{ borderColor: 'var(--border-hairline)' }}>
              {events.map((ev) => (
                <div key={ev.id} className="py-3 space-y-1">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-[13px] font-medium font-mono-tabular" style={{ color: 'var(--text-primary)' }}>
                      {ev.action}
                    </span>
                    <span className="text-[12px] tabular-nums shrink-0" style={{ color: 'var(--text-tertiary)' }}>
                      {formatGroupTimestamp(ev.created_at)}
                    </span>
                  </div>
                  <div className="text-[12px] font-mono-tabular truncate" style={{ color: 'var(--text-secondary)' }}>
                    {ev.actor} · {ev.target}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
