import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { SupabaseConfig } from '../types/messenger';

const STORAGE_KEY = 'ai_messenger_supabase_config_v1';

export function isValidSupabaseUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'https:' || (parsed.protocol === 'http:' && parsed.hostname === 'localhost');
  } catch {
    return false;
  }
}

export function loadSupabaseConfig(): SupabaseConfig | null {
  const envUrl = import.meta.env.VITE_SUPABASE_URL?.trim() ?? '';
  const envKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim() ?? '';

  if (envUrl && envKey && isValidSupabaseUrl(envUrl)) {
    return { url: envUrl.replace(/\/$/, ''), anonKey: envKey, source: 'env' };
  }

  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (!stored) return null;
    const parsed = JSON.parse(stored) as { url?: string; anonKey?: string };
    const url = parsed.url?.trim() ?? '';
    const anonKey = parsed.anonKey?.trim() ?? '';
    if (url && anonKey && isValidSupabaseUrl(url)) {
      return { url: url.replace(/\/$/, ''), anonKey, source: 'local' };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveSupabaseConfig(url: string, anonKey: string): SupabaseConfig {
  const cleanUrl = url.trim().replace(/\/$/, '');
  const cleanKey = anonKey.trim();
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ url: cleanUrl, anonKey: cleanKey }));
  return { url: cleanUrl, anonKey: cleanKey, source: 'local' };
}

export function clearSupabaseConfig(): void {
  window.localStorage.removeItem(STORAGE_KEY);
}

let cachedClient: SupabaseClient | null = null;
let cachedKey = '';

export function getSupabaseClient(config: SupabaseConfig): SupabaseClient {
  const fingerprint = `${config.url}::${config.anonKey}`;
  if (cachedClient && cachedKey === fingerprint) {
    return cachedClient;
  }
  cachedClient = createClient(config.url, config.anonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });
  cachedKey = fingerprint;
  return cachedClient;
}
