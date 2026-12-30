import { useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Lock, Loader2 } from 'lucide-react';
import type { SupabaseConfig, ThemeMode } from '../types/messenger';
import { ThemeSegment } from './ConnectSupabaseView';

interface AuthViewProps {
  supabase: SupabaseClient;
  config: SupabaseConfig;
  themeMode: ThemeMode;
  onChangeTheme: (mode: ThemeMode) => void;
  onDisconnect: () => void;
  onAuthenticated: () => void;
}

export function AuthView({
  supabase,
  config,
  themeMode,
  onChangeTheme,
  onDisconnect,
  onAuthenticated,
}: AuthViewProps) {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (!email.trim() || !password) {
      setError('Enter your email and password.');
      return;
    }

    setLoading(true);
    try {
      if (mode === 'signin') {
        const { error: authErr } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (authErr) throw authErr;
        onAuthenticated();
      } else {
        const { data, error: signUpErr } = await supabase.auth.signUp({
          email: email.trim(),
          password,
        });
        if (signUpErr) throw signUpErr;
        if (data.session) {
          onAuthenticated();
        } else {
          setNotice('Check your email to confirm your account, then sign in.');
          setMode('signin');
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  }

  let hostLabel = config.url;
  try {
    hostLabel = new URL(config.url).host;
  } catch {
    // keep raw
  }

  return (
    <div
      className="min-h-full flex flex-col items-center justify-center px-6 py-12"
      style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
    >
      <div className="w-full max-w-[400px] animate-sheet">
        <div className="mb-8">
          <div
            className="inline-flex h-11 w-11 items-center justify-center rounded-2xl mb-5"
            style={{ backgroundColor: 'var(--bg-surface-elevated)', border: '1px solid var(--border-hairline)' }}
          >
            <Lock size={19} strokeWidth={1.6} style={{ color: 'var(--accent)' }} />
          </div>
          <h1 className="text-[28px] font-semibold tracking-[-0.02em] leading-tight">
            {mode === 'signin' ? 'Sign in' : 'Create owner account'}
          </h1>
          <p className="mt-2 text-[14px]" style={{ color: 'var(--text-secondary)' }}>
            Connected to <span className="font-mono-tabular">{hostLabel}</span>
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="rounded-[18px] p-6 space-y-4"
          style={{
            backgroundColor: 'var(--bg-surface)',
            border: '1px solid var(--border-hairline)',
          }}
        >
          <div>
            <label htmlFor="auth-email" className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
              Email
            </label>
            <input
              id="auth-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full min-h-[44px] rounded-[12px] px-3.5 text-[15px]"
              style={{
                backgroundColor: 'var(--bg-input)',
                border: '1px solid var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            />
          </div>

          <div>
            <label htmlFor="auth-password" className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
              Password
            </label>
            <input
              id="auth-password"
              type="password"
              autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full min-h-[44px] rounded-[12px] px-3.5 text-[15px]"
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

          {notice && (
            <div
              className="rounded-[12px] px-3.5 py-2.5 text-[13px]"
              style={{
                backgroundColor: 'var(--success-bg)',
                color: 'var(--success-text)',
                border: '1px solid var(--success-border)',
              }}
            >
              {notice}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full min-h-[44px] rounded-full px-5 py-2.5 text-[15px] font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
          >
            {loading && <Loader2 size={16} className="animate-spin" />}
            <span>{mode === 'signin' ? 'Sign in' : 'Create account'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setMode(mode === 'signin' ? 'signup' : 'signin');
              setError(null);
              setNotice(null);
            }}
            className="w-full min-h-[38px] text-[13px] transition-colors cursor-pointer"
            style={{ color: 'var(--text-secondary)' }}
          >
            {mode === 'signin' ? 'First time? Create owner account' : 'Already have an account? Sign in'}
          </button>
        </form>

        <div className="mt-6 flex items-center justify-between gap-4">
          {config.source === 'local' ? (
            <button
              type="button"
              onClick={onDisconnect}
              className="text-[13px] cursor-pointer hover:underline"
              style={{ color: 'var(--text-tertiary)' }}
            >
              Change Supabase project
            </button>
          ) : (
            <span className="text-[12px]" style={{ color: 'var(--text-tertiary)' }}>
              Single-owner workspace
            </span>
          )}
          <ThemeSegment value={themeMode} onChange={onChangeTheme} />
        </div>
      </div>
    </div>
  );
}
