export const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

export const ALLOWED_EXTENSIONS = [
  '.md',
  '.txt',
  '.json',
  '.csv',
  '.pdf',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.zip',
] as const;

export const ALLOWED_MIME_TYPES = [
  'text/markdown',
  'text/plain',
  'application/json',
  'text/csv',
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/zip',
  'application/x-zip-compressed',
] as const;

export const ACCEPT_ATTRIBUTE = ALLOWED_EXTENSIONS.join(',');

const EXTENSION_MIME_MAP: Record<string, string> = {
  '.md': 'text/markdown',
  '.txt': 'text/plain',
  '.json': 'application/json',
  '.csv': 'text/csv',
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.zip': 'application/zip',
};

export function getFileExtension(filename: string): string {
  const idx = filename.lastIndexOf('.');
  return idx >= 0 ? filename.slice(idx).toLowerCase() : '';
}

export function sanitizeFilename(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '');
  return (cleaned || 'attachment.txt').slice(0, 180);
}

export function resolveMimeType(file: File): string {
  if (file.type && (ALLOWED_MIME_TYPES as readonly string[]).includes(file.type)) {
    return file.type;
  }
  const ext = getFileExtension(file.name);
  return EXTENSION_MIME_MAP[ext] ?? file.type;
}

export function validateAttachmentFile(file: File): { ok: true; mimeType: string } | { ok: false; error: string } {
  const ext = getFileExtension(file.name);
  if (!(ALLOWED_EXTENSIONS as readonly string[]).includes(ext)) {
    return {
      ok: false,
      error: `File type "${ext || 'unknown'}" is not allowed. Allowed: ${ALLOWED_EXTENSIONS.join(', ')}.`,
    };
  }

  const mimeType = resolveMimeType(file);
  if (!(ALLOWED_MIME_TYPES as readonly string[]).includes(mimeType)) {
    return {
      ok: false,
      error: `MIME type "${mimeType || 'unknown'}" is not allowed.`,
    };
  }

  if (file.size <= 0) {
    return { ok: false, error: 'File is empty.' };
  }

  if (file.size > MAX_FILE_BYTES) {
    return {
      ok: false,
      error: `File exceeds the 10 MB limit (${formatBytes(file.size)}).`,
    };
  }

  return { ok: true, mimeType };
}

export async function sha256Hex(file: File): Promise<string | null> {
  try {
    if (!window.crypto?.subtle) return null;
    const buffer = await file.arrayBuffer();
    const hashBuffer = await window.crypto.subtle.digest('SHA-256', buffer);
    const bytes = new Uint8Array(hashBuffer);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return null;
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function isSafeHttpUrl(raw: string | null | undefined): boolean {
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}
