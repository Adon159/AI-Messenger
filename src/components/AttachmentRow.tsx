import { useState } from 'react';
import { Download, FileText, Image as ImageIcon, Archive, Loader2 } from 'lucide-react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AttachmentRow } from '../types/messenger';
import { createSignedDownloadUrl } from '../lib/dataApi';
import { formatBytes, isSafeHttpUrl } from '../lib/files';

interface AttachmentRowProps {
  supabase: SupabaseClient;
  attachment: AttachmentRow;
  isOwnerBubble?: boolean;
}

export function AttachmentRowView({ supabase, attachment, isOwnerBubble = false }: AttachmentRowProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const Icon = attachment.mime_type.startsWith('image/')
    ? ImageIcon
    : attachment.mime_type.includes('zip')
      ? Archive
      : FileText;

  async function handleDownload() {
    setError(null);
    setLoading(true);
    try {
      const signedUrl = await createSignedDownloadUrl(supabase, attachment.storage_path);
      if (!isSafeHttpUrl(signedUrl)) {
        throw new Error('Blocked unsafe download URL.');
      }
      const anchor = document.createElement('a');
      anchor.href = signedUrl;
      anchor.download = attachment.filename;
      anchor.rel = 'noopener noreferrer';
      anchor.target = '_blank';
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Download failed.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-1">
      <button
        type="button"
        onClick={handleDownload}
        disabled={loading}
        className="w-full min-h-[44px] flex items-center gap-3 rounded-[12px] px-3 py-2 text-left transition-colors cursor-pointer disabled:opacity-70"
        style={{
          backgroundColor: isOwnerBubble ? 'rgba(255,255,255,0.14)' : 'var(--bg-surface)',
          border: isOwnerBubble ? '1px solid rgba(255,255,255,0.2)' : '1px solid var(--border-hairline)',
          color: isOwnerBubble ? '#ffffff' : 'var(--text-primary)',
        }}
        aria-label={`Download ${attachment.filename}`}
      >
        <Icon size={16} strokeWidth={1.6} className="shrink-0 opacity-85" />
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-medium truncate">{attachment.filename}</div>
          <div
            className="text-[12px] tabular-nums"
            style={{ color: isOwnerBubble ? 'rgba(255,255,255,0.82)' : 'var(--text-tertiary)' }}
          >
            {formatBytes(attachment.size_bytes)}
          </div>
        </div>
        {loading ? (
          <Loader2 size={15} className="animate-spin shrink-0 opacity-85" />
        ) : (
          <Download size={15} strokeWidth={1.7} className="shrink-0 opacity-85" />
        )}
      </button>
      {error && (
        <div
          role="alert"
          className="text-[12px] px-2"
          style={{ color: isOwnerBubble ? '#ffe5e3' : 'var(--danger-text)' }}
        >
          {error}
        </div>
      )}
    </div>
  );
}
