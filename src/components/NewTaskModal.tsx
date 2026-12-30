import { useEffect, useRef, useState, type FormEvent } from 'react';
import { X, Paperclip, Loader2 } from 'lucide-react';
import { ACCEPT_ATTRIBUTE, formatBytes, validateAttachmentFile } from '../lib/files';

interface NewTaskModalProps {
  open: boolean;
  onClose: () => void;
  onCreate: (input: { title: string; description: string; file: File | null }) => Promise<void>;
}

export function NewTaskModal({ open, onClose, onCreate }: NewTaskModalProps) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setTitle('');
      setDescription('');
      setFile(null);
      setError(null);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  function handleFileChange(list: FileList | null) {
    if (!list || list.length === 0) return;
    const picked = list[0];
    const check = validateAttachmentFile(picked);
    if (!check.ok) {
      setError(check.error);
      return;
    }
    setError(null);
    setFile(picked);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      setError('Enter a task title.');
      return;
    }

    setError(null);
    setBusy(true);
    try {
      await onCreate({ title: title.trim(), description: description.trim(), file });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create task.');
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
      aria-labelledby="new-task-title"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-[460px] rounded-[20px] p-6 floating-surface animate-sheet space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="new-task-title" className="text-[20px] font-semibold tracking-[-0.015em]">
              New task
            </h2>
            <p className="mt-1 text-[13px]" style={{ color: 'var(--text-secondary)' }}>
              Starts in pending approval. Approve on the card when ready for an agent to claim.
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

        <div>
          <label htmlFor="task-title-input" className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
            Title
          </label>
          <input
            id="task-title-input"
            type="text"
            autoFocus
            placeholder="e.g. Summarize handoff brief and attach notes"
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

        <div>
          <label htmlFor="task-desc-input" className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
            Description
          </label>
          <textarea
            id="task-desc-input"
            rows={4}
            placeholder="Add acceptance criteria or context for the agent…"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full rounded-[12px] px-3.5 py-2.5 text-[14px] resize-none"
            style={{
              backgroundColor: 'var(--bg-input)',
              border: '1px solid var(--border-strong)',
              color: 'var(--text-primary)',
            }}
          />
        </div>

        <div>
          <input
            ref={fileRef}
            type="file"
            accept={ACCEPT_ATTRIBUTE}
            className="hidden"
            onChange={(e) => handleFileChange(e.target.files)}
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="min-h-[38px] rounded-full px-3.5 text-[13px] font-medium inline-flex items-center gap-2 cursor-pointer"
            style={{
              backgroundColor: 'var(--bg-hover)',
              color: 'var(--text-primary)',
              border: '1px solid var(--border-hairline)',
            }}
          >
            <Paperclip size={14} />
            <span>{file ? `${file.name} (${formatBytes(file.size)})` : 'Attach handoff file (optional)'}</span>
          </button>
          {file && (
            <button
              type="button"
              onClick={() => setFile(null)}
              className="ml-2 text-[12px] cursor-pointer hover:underline"
              style={{ color: 'var(--text-tertiary)' }}
            >
              Remove
            </button>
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
            <span>Create task</span>
          </button>
        </div>
      </form>
    </div>
  );
}
