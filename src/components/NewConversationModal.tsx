import { useEffect, useState, type FormEvent } from 'react';
import { X, Loader2, Plus } from 'lucide-react';
import type { AgentRow, AgentTint } from '../types/messenger';

interface NewConversationModalProps {
  open: boolean;
  onClose: () => void;
  agents: AgentRow[];
  onCreateConversation: (input: { title: string; agentIds: string[] }) => Promise<void>;
  onCreateAgent: (input: { id: string; name: string; role: string; tint: AgentTint }) => Promise<AgentRow>;
}

export function NewConversationModal({
  open,
  onClose,
  agents,
  onCreateConversation,
  onCreateAgent,
}: NewConversationModalProps) {
  const [title, setTitle] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [showAddAgent, setShowAddAgent] = useState(false);
  const [newAgentName, setNewAgentName] = useState('');
  const [newAgentRole, setNewAgentRole] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setTitle('');
      setSelectedIds(agents.map((a) => a.id));
      setError(null);
      setShowAddAgent(false);
    }
  }, [open, agents]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  function toggleAgent(id: string) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  }

  async function handleAddAgent() {
    if (!newAgentName.trim()) {
      setError('Enter an agent name.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const slug = newAgentName
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
      const created = await onCreateAgent({
        id: slug || `agent-${Date.now()}`,
        name: newAgentName.trim(),
        role: newAgentRole.trim() || 'Assistant Agent',
        tint: agents.length % 2 === 0 ? 'neutral' : 'amber',
      });
      setSelectedIds((prev) => [...prev, created.id]);
      setNewAgentName('');
      setNewAgentRole('');
      setShowAddAgent(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add agent.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      setError('Enter a conversation title.');
      return;
    }
    if (selectedIds.length === 0) {
      setError('Select at least one agent.');
      return;
    }

    setError(null);
    setBusy(true);
    try {
      await onCreateConversation({ title: title.trim(), agentIds: selectedIds });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create conversation.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 animate-fade"
      style={{ backgroundColor: 'rgba(0, 0, 0, 0.52)' }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-conv-title"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-[460px] rounded-[20px] p-6 floating-surface animate-sheet space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <h2 id="new-conv-title" className="text-[20px] font-semibold tracking-[-0.015em]">
            New conversation
          </h2>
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

        <div>
          <label htmlFor="conv-title-input" className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
            Title
          </label>
          <input
            id="conv-title-input"
            type="text"
            autoFocus
            placeholder="e.g. Research handoff"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full min-h-[44px] rounded-[12px] px-3.5 text-[15px]"
            style={{
              backgroundColor: 'var(--bg-input)',
              border: '1px solid var(--border-strong)',
              color: 'var(--text-primary)',
            }}
          />
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[13px] font-medium" style={{ color: 'var(--text-secondary)' }}>
              Members
            </span>
            <button
              type="button"
              onClick={() => setShowAddAgent((v) => !v)}
              className="text-[12px] font-medium inline-flex items-center gap-1 cursor-pointer"
              style={{ color: 'var(--accent)' }}
            >
              <Plus size={13} />
              <span>Add agent</span>
            </button>
          </div>

          <div className="space-y-1.5">
            {agents.map((agent) => {
              const checked = selectedIds.includes(agent.id);
              return (
                <label
                  key={agent.id}
                  className="flex items-center gap-3 rounded-[12px] px-3 py-2.5 cursor-pointer"
                  style={{
                    backgroundColor: checked ? 'var(--bg-active)' : 'var(--bg-surface)',
                    border: '1px solid var(--border-hairline)',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleAgent(agent.id)}
                    className="h-4 w-4 accent-[#0071e3]"
                  />
                  <div className="min-w-0">
                    <div className="text-[14px] font-medium">{agent.name}</div>
                    <div className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                      {agent.role}
                    </div>
                  </div>
                </label>
              );
            })}
          </div>

          {showAddAgent && (
            <div
              className="rounded-[12px] p-3 space-y-2.5"
              style={{ backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-hairline)' }}
            >
              <input
                type="text"
                placeholder="Agent name (e.g. Reviewer)"
                value={newAgentName}
                onChange={(e) => setNewAgentName(e.target.value)}
                className="w-full min-h-[38px] rounded-[10px] px-3 text-[14px]"
                style={{
                  backgroundColor: 'var(--bg-input)',
                  border: '1px solid var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              />
              <input
                type="text"
                placeholder="Role (e.g. Code Review)"
                value={newAgentRole}
                onChange={(e) => setNewAgentRole(e.target.value)}
                className="w-full min-h-[38px] rounded-[10px] px-3 text-[14px]"
                style={{
                  backgroundColor: 'var(--bg-input)',
                  border: '1px solid var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleAddAgent()}
                className="min-h-[36px] rounded-full px-4 text-[13px] font-medium cursor-pointer"
                style={{
                  backgroundColor: 'var(--bg-hover)',
                  color: 'var(--text-primary)',
                  border: '1px solid var(--border-hairline)',
                }}
              >
                Save agent
              </button>
            </div>
          )}
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-[12px] px-3.5 py-2 text-[13px]"
            style={{
              backgroundColor: 'var(--danger-bg)',
              color: 'var(--danger-text)',
              border: '1px solid var(--danger-border)',
            }}
          >
            {error}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] rounded-full px-4 text-[14px] font-medium cursor-pointer"
            style={{ backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' }}
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy}
            className="min-h-[40px] rounded-full px-5 text-[14px] font-medium inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
          >
            {busy && <Loader2 size={14} className="animate-spin" />}
            <span>Create</span>
          </button>
        </div>
      </form>
    </div>
  );
}
