import { useState, type FormEvent } from 'react';
import { ArrowRight, KeyRound, Moon, Sun, Monitor } from 'lucide-react';
import { isValidSupabaseUrl, saveSupabaseConfig } from '../lib/supabaseConfig';
import type { SupabaseConfig, ThemeMode } from '../types/messenger';

interface ConnectSupabaseViewProps {
  onConnect: (config: SupabaseConfig) => void;
  themeMode: ThemeMode;
  onChangeTheme: (mode: ThemeMode) => void;
}

export function ConnectSupabaseView({ onConnect, themeMode, onChangeTheme }: ConnectSupabaseViewProps) {
  const [url, setUrl] = useState('');
  const [anonKey, setAnonKey] = useState('');
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (!url.trim() || !anonKey.trim()) {
      setError('Enter both your Supabase project URL and public anon key.');
      return;
    }
    if (!isValidSupabaseUrl(url)) {
      setError('Enter a valid HTTPS Supabase project URL (e.g. https://your-project.supabase.co).');
      return;
    }
    if (anonKey.trim().length < 20) {
      setError('That anon key looks too short. Copy the public anon key from Supabase Project Settings.');
      return;
    }

    const config = saveSupabaseConfig(url, anonKey);
    onConnect(config);
  }

  return (
    <div
      className="min-h-full flex flex-col items-center justify-center px-6 py-12"
      style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
    >
      <div className="w-full max-w-[440px] animate-sheet">
        <div className="mb-8">
          <div
            className="inline-flex h-11 w-11 items-center justify-center rounded-2xl mb-5"
            style={{ backgroundColor: 'var(--bg-surface-elevated)', border: '1px solid var(--border-hairline)' }}
          >
            <KeyRound size={20} strokeWidth={1.6} style={{ color: 'var(--accent)' }} />
          </div>
          <h1 className="text-[28px] font-semibold tracking-[-0.02em] leading-tight">
            Connect AI Messenger
          </h1>
          <p className="mt-2 text-[15px] leading-[1.5]" style={{ color: 'var(--text-secondary)' }}>
            Point this app to your private Supabase project. Only your public project URL and anon key are saved in this browser.
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="rounded-[18px] p-6 space-y-5"
          style={{
            backgroundColor: 'var(--bg-surface)',
            border: '1px solid var(--border-hairline)',
          }}
        >
          <div>
            <label htmlFor="supabase-url" className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
              Supabase URL
            </label>
            <input
              id="supabase-url"
              type="url"
              autoComplete="url"
              placeholder="https://your-project.supabase.co"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              className="w-full min-h-[44px] rounded-[12px] px-3.5 text-[15px] transition-colors"
              style={{
                backgroundColor: 'var(--bg-input)',
                border: '1px solid var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            />
          </div>

          <div>
            <label htmlFor="supabase-anon" className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
              Publishable or anon key
            </label>
            <textarea
              id="supabase-anon"
              rows={3}
              placeholder="sb_publishable_... or eyJhbGciOiJIUzI1NiIsInR5cCI6..."
              value={anonKey}
              onChange={(e) => setAnonKey(e.target.value)}
              className="w-full rounded-[12px] px-3.5 py-2.5 text-[13px] font-mono-tabular resize-none transition-colors"
              style={{
                backgroundColor: 'var(--bg-input)',
                border: '1px solid var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            />
          </div>

          {error && (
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
          )}

          <button
            type="submit"
            className="w-full min-h-[44px] rounded-full px-5 py-2.5 text-[15px] font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
          >
            <span>Continue</span>
            <ArrowRight size={16} strokeWidth={1.8} />
          </button>
        </form>

        <div className="mt-6 flex items-center justify-between gap-4 text-[13px]" style={{ color: 'var(--text-tertiary)' }}>
          <span>See SETUP.md to deploy the schema and Edge Function.</span>
          <ThemeSegment value={themeMode} onChange={onChangeTheme} />
        </div>
      </div>
    </div>
  );
}

export function ThemeSegment({ value, onChange }: { value: ThemeMode; onChange: (mode: ThemeMode) => void }) {
  const options: Array<{ id: ThemeMode; label: string; icon: typeof Sun }> = [
    { id: 'dark', label: 'Dark mode', icon: Moon },
    { id: 'light', label: 'Light mode', icon: Sun },
    { id: 'system', label: 'System theme', icon: Monitor },
  ];

  return (
    <div
      role="group"
      aria-label="Appearance"
      className="inline-flex items-center rounded-full p-0.5 shrink-0"
      style={{
        backgroundColor: 'var(--bg-hover)',
        border: '1px solid var(--border-hairline)',
      }}
    >
      {options.map((opt) => {
        const Icon = opt.icon;
        const active = value === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            onClick={() => onChange(opt.id)}
            aria-label={opt.label}
            aria-pressed={active}
            title={opt.label}
            className="h-7 w-7 rounded-full inline-flex items-center justify-center transition-colors cursor-pointer"
            style={{
              backgroundColor: active ? 'var(--bg-surface-elevated)' : 'transparent',
              color: active ? 'var(--text-primary)' : 'var(--text-tertiary)',
              border: active ? '1px solid var(--border-hairline)' : '1px solid transparent',
            }}
          >
            <Icon size={13} strokeWidth={1.7} />
          </button>
        );
      })}
    </div>
  );
}
