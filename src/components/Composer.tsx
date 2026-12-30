import { useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Paperclip, ArrowUp, X, Loader2 } from 'lucide-react';
import type { AgentRow } from '../types/messenger';
import { ACCEPT_ATTRIBUTE, formatBytes, validateAttachmentFile } from '../lib/files';

interface ComposerProps {
  agents: AgentRow[];
  disabled?: boolean;
  onSend: (input: {
    body: string;
    files: File[];
    senderMode: 'owner' | string; // 'owner' or agent.id (for paste-as-agent fallback)
  }) => Promise<void>;
}

export function Composer({ agents, disabled = false, onSend }: ComposerProps) {
  const [body, setBody] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [senderMode, setSenderMode] = useState<string>('owner');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  function handleFilePick(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    setError(null);
    const next: File[] = [...files];
    for (const file of Array.from(fileList)) {
      const check = validateAttachmentFile(file);
      if (!check.ok) {
        setError(check.error);
        continue;
      }
      next.push(file);
    }
    setFiles(next);
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  function removeFile(index: number) {
    setFiles((prev) => prev.filter((_, i) => i !== index));
  }

  async function submit() {
    if (sending || disabled) return;
    if (!body.trim() && files.length === 0) return;

    setError(null);
    setSending(true);
    try {
      await onSend({ body, files, senderMode });
      setBody('');
      setFiles([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Message failed to send.');
    } finally {
      setSending(false);
    }
  }

  function handleFormSubmit(e: FormEvent) {
    e.preventDefault();
    void submit();
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void submit();
    }
  }

  const canSend = !sending && !disabled && (body.trim().length > 0 || files.length > 0);
  const selectedAgent = senderMode === 'owner' ? null : agents.find((a) => a.id === senderMode);

  return (
    <form
      onSubmit={handleFormSubmit}
      className="px-4 py-3 shrink-0"
      style={{
        borderTop: '1px solid var(--border-hairline)',
        backgroundColor: 'var(--bg-canvas)',
      }}
    >
      <div className="mx-auto w-full max-w-[720px] space-y-2">
        {error && (
          <div
            role="alert"
            className="rounded-[12px] px-3 py-2 text-[12px]"
            style={{
              backgroundColor: 'var(--danger-bg)',
              color: 'var(--danger-text)',
              border: '1px solid var(--danger-border)',
            }}
          >
            {error}
          </div>
        )}

        {files.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {files.map((file, idx) => (
              <div
                key={`${file.name}-${idx}`}
                className="inline-flex items-center gap-2 rounded-full pl-3 pr-1.5 py-1 text-[12px]"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--text-primary)',
                }}
              >
                <span className="max-w-[180px] truncate">{file.name}</span>
                <span className="tabular-nums" style={{ color: 'var(--text-tertiary)' }}>
                  {formatBytes(file.size)}
                </span>
                <button
                  type="button"
                  onClick={() => removeFile(idx)}
                  aria-label={`Remove ${file.name}`}
                  className="h-5 w-5 rounded-full inline-flex items-center justify-center cursor-pointer"
                  style={{ color: 'var(--text-tertiary)' }}
                >
                  <X size={12} />
                </button>
              </div>
            ))}
          </div>
        )}

        <div
          className="rounded-[18px] p-2 flex items-end gap-2"
          style={{
            backgroundColor: 'var(--bg-surface)',
            border: '1px solid var(--border-strong)',
          }}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept={ACCEPT_ATTRIBUTE}
            className="hidden"
            onChange={(e) => handleFilePick(e.target.files)}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={disabled || sending}
            aria-label="Attach file"
            title="Attach file (max 10 MB)"
            className="h-10 w-10 md:h-9 md:w-9 rounded-full inline-flex items-center justify-center shrink-0 transition-colors cursor-pointer disabled:opacity-50"
            style={{ color: 'var(--text-secondary)' }}
          >
            <Paperclip size={17} strokeWidth={1.7} />
          </button>

          <textarea
            rows={1}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={disabled || sending}
            placeholder={
              selectedAgent
                ? `Paste reply from ${selectedAgent.name}…`
                : 'Message this conversation…'
            }
            aria-label="Message body"
            className="flex-1 min-h-[38px] max-h-[160px] py-2 px-1 bg-transparent resize-none text-[15px] leading-[1.4] focus:outline-none"
            style={{ color: 'var(--text-primary)' }}
          />

          <button
            type="submit"
            disabled={!canSend}
            aria-label="Send message"
            className="h-10 w-10 md:h-9 md:w-9 rounded-full inline-flex items-center justify-center shrink-0 transition-colors cursor-pointer disabled:opacity-35"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
          >
            {sending ? <Loader2 size={16} className="animate-spin" /> : <ArrowUp size={17} strokeWidth={2.1} />}
          </button>
        </div>

        <div className="flex items-center justify-between gap-3 px-1 text-[12px]" style={{ color: 'var(--text-tertiary)' }}>
          <label className="inline-flex items-center gap-2">
            <span>Post as</span>
            <select
              value={senderMode}
              onChange={(e) => setSenderMode(e.target.value)}
              className="rounded-full px-2.5 py-0.5 text-[12px] cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--text-primary)',
                border: '1px solid var(--border-hairline)',
              }}
              aria-label="Select sender"
            >
              <option value="owner">Owner</option>
              {agents.map((agent) => (
                <option key={agent.id} value={agent.id}>
                  {agent.name} (paste reply)
                </option>
              ))}
            </select>
          </label>
          <span className="hidden sm:inline">Max 10 MB · md, txt, json, csv, pdf, images, zip</span>
        </div>
      </div>
    </form>
  );
}
