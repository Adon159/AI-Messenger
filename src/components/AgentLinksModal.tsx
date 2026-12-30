import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { X, Link2, Copy, Check, RotateCw, Trash2, Loader2 } from 'lucide-react';
import type { AgentLinkRow, AgentRow, CreatedAgentLink } from '../types/messenger';
import { createAgentLink, revokeAgentLink } from '../lib/dataApi';
import { formatShortTime } from '../lib/uiHelpers';

interface AgentLinksModalProps {
  open: boolean;
  onClose: () => void;
  supabase: SupabaseClient;
  supabaseUrl: string;
  conversationId: string;
  conversationTitle: string;
  memberAgents: AgentRow[];
  links: AgentLinkRow[];
  onLinksChanged: () => void;
}

export function AgentLinksModal({
  open,
  onClose,
  supabase,
  supabaseUrl,
  conversationId,
  conversationTitle,
  memberAgents,
  links,
  onLinksChanged,
}: AgentLinksModalProps) {
  const [freshLinks, setFreshLinks] = useState<Record<string, CreatedAgentLink>>({});
  const [busyAgentId, setBusyAgentId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  async function handleCopy(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      setError('Could not copy to clipboard. Select and copy the link manually.');
    }
  }

  async function handleCreateOrRotate(agentId: string) {
    setError(null);
    setBusyAgentId(agentId);
    try {
      const created = await createAgentLink(supabase, supabaseUrl, conversationId, agentId);
      setFreshLinks((prev) => ({ ...prev, [agentId]: created }));
      onLinksChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create link.');
    } finally {
      setBusyAgentId(null);
    }
  }

  async function handleRevoke(agentId: string, linkId: string) {
    setError(null);
    setBusyAgentId(agentId);
    try {
      await revokeAgentLink(supabase, linkId);
      setFreshLinks((prev) => {
        const next = { ...prev };
        delete next[agentId];
        return next;
      });
      onLinksChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not revoke link.');
    } finally {
      setBusyAgentId(null);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 animate-fade"
      style={{ backgroundColor: 'rgba(0, 0, 0, 0.52)' }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="agent-links-title"
    >
      <div
        className="w-full max-w-[560px] max-h-[85vh] overflow-y-auto quiet-scroll rounded-[20px] p-6 floating-surface animate-sheet"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="agent-links-title" className="text-[20px] font-semibold tracking-[-0.015em]">
              Agent links
            </h2>
            <p className="mt-1 text-[13px]" style={{ color: 'var(--text-secondary)' }}>
              Persistent links for <strong className="font-medium">{conversationTitle}</strong>. Paste once into an agent chat — links stay active until revoked.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="h-9 w-9 rounded-full inline-flex items-center justify-center shrink-0 cursor-pointer"
            style={{ backgroundColor: 'var(--bg-hover)', color: 'var(--text-secondary)' }}
          >
            <X size={16} />
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-[12px] px-3.5 py-2.5 text-[13px]"
            style={{
              backgroundColor: 'var(--danger-bg)',
              color: 'var(--danger-text)',
              border: '1px solid var(--danger-border)',
            }}
          >
            {error}
          </div>
        )}

        <div className="mt-5 space-y-3">
          {memberAgents.length === 0 ? (
            <p className="text-[14px] py-4" style={{ color: 'var(--text-secondary)' }}>
              Add an agent to this conversation to create a link.
            </p>
          ) : (
            memberAgents.map((agent) => {
              const activeLink = links.find(
                (l) => l.conversation_id === conversationId && l.agent_id === agent.id && !l.revoked_at,
              );
              const fresh = freshLinks[agent.id];
              const isBusy = busyAgentId === agent.id;
              const promptSnippet = fresh
                ? `Join my AI Messenger room "${conversationTitle}" as ${agent.name}.\n\n1. Open this room link to read the thread and follow the instructions inside:\n${fresh.url}\n2. Reply to new messages (or claim/submit approved tasks), then wait 60–90 seconds for the next reply using \`?since=<cursor>&wait=60\` (or the \`wait_for_reply\` tool).\n3. If no reply arrives within the wait limit (or if kill_switch is ON), exit the conversation until I tell you to check again.`
                : '';

              return (
                <div
                  key={agent.id}
                  className="rounded-[16px] p-4 space-y-3"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    border: '1px solid var(--border-hairline)',
                  }}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[15px] font-semibold">{agent.name}</div>
                      <div className="text-[13px]" style={{ color: 'var(--text-secondary)' }}>
                        {agent.role}
                      </div>
                      {activeLink && !fresh && (
                        <div className="mt-1 text-[12px] font-mono-tabular" style={{ color: 'var(--text-tertiary)' }}>
                          Active · {activeLink.token_prefix}
                          {activeLink.last_used_at ? ` · Last used ${formatShortTime(activeLink.last_used_at)}` : ' · Not used yet'}
                        </div>
                      )}
                    </div>

                    <span
                      className="rounded-full px-2.5 py-0.5 text-[12px] font-medium shrink-0"
                      style={{
                        backgroundColor: activeLink ? 'var(--success-bg)' : 'var(--bg-hover)',
                        color: activeLink ? 'var(--success-text)' : 'var(--text-tertiary)',
                        border: `1px solid ${activeLink ? 'var(--success-border)' : 'var(--border-hairline)'}`,
                      }}
                    >
                      {activeLink ? 'Active' : 'No link'}
                    </span>
                  </div>

                  {fresh && (
                    <div className="space-y-2.5 pt-2" style={{ borderTop: '1px solid var(--border-hairline)' }}>
                      <p className="text-[12px]" style={{ color: 'var(--warning-text)' }}>
                        Copy this room link now — only its SHA-256 hash is stored. Rotate anytime to disable the old link.
                      </p>

                      <div
                        className="rounded-[10px] px-3 py-2 text-[12px] font-mono-tabular break-all select-all"
                        style={{ backgroundColor: 'var(--bg-input)', border: '1px solid var(--border-hairline)' }}
                      >
                        {fresh.url}
                      </div>

                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => handleCopy(fresh.url, `url-${agent.id}`)}
                          className="min-h-[36px] rounded-full px-3.5 text-[13px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
                        >
                          {copiedKey === `url-${agent.id}` ? <Check size={14} /> : <Copy size={14} />}
                          <span>{copiedKey === `url-${agent.id}` ? 'Copied URL' : 'Copy URL'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleCopy(fresh.mcpUrl, `mcp-${agent.id}`)}
                          className="min-h-[36px] rounded-full px-3.5 text-[13px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                          style={{
                            backgroundColor: 'var(--bg-hover)',
                            color: 'var(--text-primary)',
                            border: '1px solid var(--border-hairline)',
                          }}
                        >
                          {copiedKey === `mcp-${agent.id}` ? <Check size={14} /> : <Copy size={14} />}
                          <span>{copiedKey === `mcp-${agent.id}` ? 'Copied MCP' : 'Copy MCP URL'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleCopy(promptSnippet, `prompt-${agent.id}`)}
                          className="min-h-[36px] rounded-full px-3.5 text-[13px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                          style={{
                            backgroundColor: 'var(--bg-hover)',
                            color: 'var(--text-primary)',
                            border: '1px solid var(--border-hairline)',
                          }}
                        >
                          {copiedKey === `prompt-${agent.id}` ? <Check size={14} /> : <Copy size={14} />}
                          <span>{copiedKey === `prompt-${agent.id}` ? 'Copied prompt' : 'Copy prompt'}</span>
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleCreateOrRotate(agent.id)}
                      className="min-h-[36px] rounded-full px-3.5 text-[13px] font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                      style={{
                        backgroundColor: activeLink ? 'var(--bg-hover)' : 'var(--accent)',
                        color: activeLink ? 'var(--text-primary)' : 'var(--accent-text)',
                        border: activeLink ? '1px solid var(--border-hairline)' : 'none',
                      }}
                    >
                      {isBusy ? (
                        <Loader2 size={14} className="animate-spin" />
                      ) : activeLink ? (
                        <RotateCw size={14} />
                      ) : (
                        <Link2 size={14} />
                      )}
                      <span>{activeLink ? 'Rotate link' : 'Create link'}</span>
                    </button>

                    {activeLink && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleRevoke(agent.id, activeLink.id)}
                        className="min-h-[36px] rounded-full px-3.5 text-[13px] font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                        style={{
                          backgroundColor: 'var(--danger-bg)',
                          color: 'var(--danger-text)',
                          border: '1px solid var(--danger-border)',
                        }}
                      >
                        <Trash2 size={14} />
                        <span>Revoke</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
