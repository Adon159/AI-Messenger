import { Plus, LogOut, ShieldAlert, History } from 'lucide-react';
import type { AgentRow, ConversationRow, MessageRow, ThemeMode } from '../types/messenger';
import { formatShortTime } from '../lib/uiHelpers';
import { ThemeSegment } from './ConnectSupabaseView';

interface SidebarProps {
  conversations: ConversationRow[];
  activeConversationId: string | null;
  latestMessages: Record<string, MessageRow>;
  unreadMap: Record<string, boolean>;
  memberNamesByConv: Record<string, string[]>;
  killSwitch: boolean;
  themeMode: ThemeMode;
  onChangeTheme: (mode: ThemeMode) => void;
  onSelectConversation: (id: string) => void;
  onNewConversation: () => void;
  onOpenAudit: () => void;
  onSignOut: () => void;
  agents: AgentRow[];
  ownerEmail: string | null;
}

export function Sidebar({
  conversations,
  activeConversationId,
  latestMessages,
  unreadMap,
  memberNamesByConv,
  killSwitch,
  themeMode,
  onChangeTheme,
  onSelectConversation,
  onNewConversation,
  onOpenAudit,
  onSignOut,
  ownerEmail,
}: SidebarProps) {
  return (
    <aside
      className="h-full w-full md:w-[300px] lg:w-[320px] shrink-0 flex flex-col sidebar-glass"
      style={{ borderRight: '1px solid var(--border-hairline)' }}
      aria-label="Conversations"
    >
      <div
        className="px-4 py-3.5 flex items-center justify-between gap-2 shrink-0"
        style={{ borderBottom: '1px solid var(--border-hairline)' }}
      >
        <h1 className="text-[19px] font-semibold tracking-[-0.02em] whitespace-nowrap">
          AI Messenger
        </h1>
        <button
          type="button"
          onClick={onNewConversation}
          aria-label="New conversation"
          title="New conversation"
          className="min-h-[38px] min-w-[38px] md:min-h-[34px] md:min-w-[34px] rounded-full inline-flex items-center justify-center transition-colors cursor-pointer"
          style={{
            backgroundColor: 'var(--bg-hover)',
            color: 'var(--text-primary)',
            border: '1px solid var(--border-hairline)',
          }}
        >
          <Plus size={17} strokeWidth={1.8} />
        </button>
      </div>

      {killSwitch && (
        <div
          className="mx-3 mt-3 px-3 py-2 rounded-[12px] flex items-center gap-2 text-[12px] font-medium"
          style={{
            backgroundColor: 'var(--danger-bg)',
            color: 'var(--danger-text)',
            border: '1px solid var(--danger-border)',
          }}
        >
          <ShieldAlert size={14} className="shrink-0" />
          <span>Agents paused globally</span>
        </div>
      )}

      <div className="flex-1 overflow-y-auto quiet-scroll px-2 py-2 space-y-0.5">
        {conversations.length === 0 ? (
          <div className="px-3 py-10 text-center">
            <p className="text-[14px]" style={{ color: 'var(--text-secondary)' }}>
              No conversations yet.
            </p>
            <p className="mt-1 text-[13px]" style={{ color: 'var(--text-tertiary)' }}>
              Start one with Helium and Antigravity.
            </p>
          </div>
        ) : (
          conversations.map((conv) => {
            const active = conv.id === activeConversationId;
            const preview = latestMessages[conv.id];
            const unread = Boolean(unreadMap[conv.id]) && !active;
            const memberNames = memberNamesByConv[conv.id] ?? [];

            return (
              <button
                key={conv.id}
                type="button"
                onClick={() => onSelectConversation(conv.id)}
                className="w-full min-h-[60px] rounded-[14px] px-3 py-2.5 text-left flex items-start gap-2.5 transition-colors cursor-pointer"
                style={{
                  backgroundColor: active ? 'var(--bg-active)' : 'transparent',
                }}
              >
                <div className="pt-2 w-2.5 shrink-0 flex justify-center">
                  {unread && (
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: 'var(--accent)' }}
                      aria-label="Unread messages"
                    />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span
                      className="text-[14px] truncate"
                      style={{
                        fontWeight: unread || active ? 600 : 500,
                        color: 'var(--text-primary)',
                      }}
                    >
                      {conv.title}
                    </span>
                    <span
                      className="text-[12px] tabular-nums shrink-0"
                      style={{ color: 'var(--text-tertiary)' }}
                    >
                      {formatShortTime(preview?.created_at ?? conv.updated_at)}
                    </span>
                  </div>

                  <p
                    className="mt-0.5 text-[13px] truncate"
                    style={{ color: unread ? 'var(--text-primary)' : 'var(--text-secondary)' }}
                  >
                    {preview
                      ? `${preview.sender_name}: ${preview.body}`
                      : memberNames.length > 0
                        ? memberNames.join(', ')
                        : 'No messages yet'}
                  </p>
                </div>
              </button>
            );
          })
        )}
      </div>

      <div
        className="px-3 py-3 shrink-0 space-y-2.5"
        style={{ borderTop: '1px solid var(--border-hairline)' }}
      >
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onOpenAudit}
            className="min-h-[34px] rounded-full px-3 text-[12px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            style={{
              backgroundColor: 'var(--bg-hover)',
              color: 'var(--text-secondary)',
            }}
          >
            <History size={13} strokeWidth={1.8} />
            <span>Audit log</span>
          </button>
          <ThemeSegment value={themeMode} onChange={onChangeTheme} />
        </div>

        <div className="flex items-center justify-between gap-2 px-1">
          <span className="text-[12px] truncate" style={{ color: 'var(--text-tertiary)' }}>
            {ownerEmail ?? 'Owner'}
          </span>
          <button
            type="button"
            onClick={onSignOut}
            aria-label="Sign out"
            title="Sign out"
            className="min-h-[32px] px-2 rounded-full inline-flex items-center gap-1 text-[12px] transition-colors cursor-pointer shrink-0"
            style={{ color: 'var(--text-tertiary)' }}
          >
            <LogOut size={13} strokeWidth={1.7} />
            <span>Sign out</span>
          </button>
        </div>
      </div>
    </aside>
  );
}
