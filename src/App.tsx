import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  ChevronLeft,
  Link2,
  ListPlus,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Pause,
  Play,
} from 'lucide-react';
import {
  clearSupabaseConfig,
  getSupabaseClient,
  loadSupabaseConfig,
} from './lib/supabaseConfig';
import {
  bootstrapOwner,
  createAgent,
  createConversation,
  createTaskWithMessage,
  loadConversationThread,
  loadLatestMessagesPreview,
  loadWorkspace,
  sendMessageWithAttachments,
  setKillSwitch,
} from './lib/dataApi';
import {
  findAgentById,
  formatGroupTimestamp,
  getAgentTintStyles,
  getInitials,
  isSameSenderGroup,
} from './lib/uiHelpers';
import type {
  AgentLinkRow,
  AgentRow,
  AgentTint,
  AttachmentRow,
  ConversationMemberRow,
  ConversationRow,
  MessageRow,
  SettingsRow,
  SupabaseConfig,
  TaskRow,
  ThemeMode,
} from './types/messenger';
import { ConnectSupabaseView } from './components/ConnectSupabaseView';
import { AuthView } from './components/AuthView';
import { Sidebar } from './components/Sidebar';
import { TaskCard } from './components/TaskCard';
import { AttachmentRowView } from './components/AttachmentRow';
import { Composer } from './components/Composer';
import { AgentLinksModal } from './components/AgentLinksModal';
import { NewConversationModal } from './components/NewConversationModal';
import { NewTaskModal } from './components/NewTaskModal';
import { AuditDrawer } from './components/AuditDrawer';

const THEME_STORAGE_KEY = 'ai_messenger_theme_mode_v1';
const LAST_SEEN_KEY = 'ai_messenger_last_seen_v1';

function readInitialTheme(): ThemeMode {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark' || saved === 'system') return saved;
  } catch {
    // ignore
  }
  return 'dark';
}

function readLastSeen(): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(LAST_SEEN_KEY);
    return raw ? (JSON.parse(raw) as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function saveLastSeen(map: Record<string, string>): void {
  try {
    window.localStorage.setItem(LAST_SEEN_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

export default function App() {
  const [themeMode, setThemeMode] = useState<ThemeMode>(readInitialTheme);
  const [config, setConfig] = useState<SupabaseConfig | null>(() => loadSupabaseConfig());
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [ownerStatus, setOwnerStatus] = useState<'checking' | 'owner' | 'denied' | 'error'>('checking');
  const [ownerError, setOwnerError] = useState<string | null>(null);

  const [settings, setSettings] = useState<SettingsRow | null>(null);
  const [agents, setAgents] = useState<AgentRow[]>([]);
  const [conversations, setConversations] = useState<ConversationRow[]>([]);
  const [members, setMembers] = useState<ConversationMemberRow[]>([]);
  const [agentLinks, setAgentLinks] = useState<AgentLinkRow[]>([]);
  const [latestMessages, setLatestMessages] = useState<Record<string, MessageRow>>({});
  const [lastSeen, setLastSeen] = useState<Record<string, string>>(readLastSeen);

  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [mobileShowChat, setMobileShowChat] = useState(false);
  const [messages, setMessages] = useState<MessageRow[]>([]);
  const [attachments, setAttachments] = useState<AttachmentRow[]>([]);
  const [tasks, setTasks] = useState<TaskRow[]>([]);
  const [threadLoading, setThreadLoading] = useState(false);
  const [threadRefreshing, setThreadRefreshing] = useState(false);
  const [threadError, setThreadError] = useState<string | null>(null);
  const [killBusy, setKillBusy] = useState(false);
  const [killError, setKillError] = useState<string | null>(null);

  const [showNewConv, setShowNewConv] = useState(false);
  const [showNewTask, setShowNewTask] = useState(false);
  const [showAgentLinks, setShowAgentLinks] = useState(false);
  const [showAudit, setShowAudit] = useState(false);

  const bottomRef = useRef<HTMLDivElement>(null);
  const activeConvRef = useRef<string | null>(null);
  activeConvRef.current = activeConversationId;

  const supabase = useMemo(() => (config ? getSupabaseClient(config) : null), [config]);

  // Apply light/dark/system theme class on <html>
  useEffect(() => {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, themeMode);
    } catch {
      // ignore
    }

    const root = document.documentElement;
    const media = window.matchMedia('(prefers-color-scheme: dark)');

    function apply() {
      const useDark = themeMode === 'dark' || (themeMode === 'system' && media.matches);
      root.classList.toggle('dark', useDark);
    }

    apply();
    if (themeMode === 'system') {
      media.addEventListener('change', apply);
      return () => media.removeEventListener('change', apply);
    }
    return undefined;
  }, [themeMode]);

  // Track Supabase Auth session
  useEffect(() => {
    if (!supabase) {
      setSession(null);
      setAuthReady(true);
      return;
    }

    let mounted = true;
    setAuthReady(false);
    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      setSession(data.session ?? null);
      setAuthReady(true);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!mounted) return;
      setSession(nextSession);
      setAuthReady(true);
    });

    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, [supabase]);

  const markConversationSeen = useCallback((convId: string, timestamp?: string) => {
    const iso = timestamp ?? new Date().toISOString();
    setLastSeen((prev) => {
      if (prev[convId] === iso) return prev;
      const next = { ...prev, [convId]: iso };
      saveLastSeen(next);
      return next;
    });
  }, []);

  const refreshWorkspace = useCallback(async () => {
    if (!supabase) return;
    const [snapshot, previews] = await Promise.all([
      loadWorkspace(supabase),
      loadLatestMessagesPreview(supabase),
    ]);
    setSettings(snapshot.settings);
    setAgents(snapshot.agents);
    setConversations(snapshot.conversations);
    setMembers(snapshot.members);
    setAgentLinks(snapshot.agentLinks);
    setLatestMessages(previews);
  }, [supabase]);

  // Bootstrap owner & load workspace on session change
  useEffect(() => {
    if (!supabase || !session) {
      setOwnerStatus('checking');
      setOwnerError(null);
      setSettings(null);
      setConversations([]);
      setMessages([]);
      setAttachments([]);
      setTasks([]);
      setActiveConversationId(null);
      return;
    }

    let active = true;
    setOwnerStatus('checking');
    setOwnerError(null);

    (async () => {
      try {
        const isOwner = await bootstrapOwner(supabase);
        if (!active) return;
        if (!isOwner) {
          setOwnerStatus('denied');
          return;
        }
        await refreshWorkspace();
        if (!active) return;
        setOwnerStatus('owner');
      } catch (err) {
        if (!active) return;
        setOwnerError(err instanceof Error ? err.message : 'Failed to initialize workspace.');
        setOwnerStatus('error');
      }
    })();

    return () => {
      active = false;
    };
  }, [supabase, session, refreshWorkspace]);

  // Auto-select first conversation on desktop
  useEffect(() => {
    if (ownerStatus !== 'owner') return;
    if (!activeConversationId && conversations.length > 0 && window.innerWidth >= 768) {
      setActiveConversationId(conversations[0].id);
    }
  }, [ownerStatus, activeConversationId, conversations]);

  // Load thread whenever active conversation changes
  useEffect(() => {
    if (!supabase || ownerStatus !== 'owner' || !activeConversationId) {
      setMessages([]);
      setAttachments([]);
      setTasks([]);
      return;
    }

    let active = true;
    setThreadLoading(true);
    setThreadError(null);

    loadConversationThread(supabase, activeConversationId)
      .then((thread) => {
        if (!active) return;
        setMessages(thread.messages);
        setAttachments(thread.attachments);
        setTasks(thread.tasks);
        const latest = thread.messages[thread.messages.length - 1];
        markConversationSeen(activeConversationId, latest?.created_at);
      })
      .catch((err) => {
        if (!active) return;
        setThreadError(err instanceof Error ? err.message : 'Could not load conversation.');
      })
      .finally(() => {
        if (active) setThreadLoading(false);
      });

    return () => {
      active = false;
    };
  }, [supabase, ownerStatus, activeConversationId, markConversationSeen]);

  // Scroll to bottom when active messages update
  useEffect(() => {
    if (!threadLoading && messages.length > 0) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages.length, tasks.length, threadLoading, activeConversationId]);

  const syncActiveThread = useCallback(
    async (convId: string) => {
      if (!supabase) return;
      const thread = await loadConversationThread(supabase, convId);
      if (activeConvRef.current !== convId) return;
      setMessages(thread.messages);
      setAttachments(thread.attachments);
      setTasks(thread.tasks);
      const latest = thread.messages[thread.messages.length - 1];
      if (latest) {
        setLatestMessages((prev) => ({ ...prev, [convId]: latest }));
        markConversationSeen(convId, latest.created_at);
      }
    },
    [supabase, markConversationSeen],
  );

  // Silent fallback sync (catches missed Realtime events, dropped WebSockets, or background tabs)
  useEffect(() => {
    if (!supabase || ownerStatus !== 'owner') return;

    let running = false;
    async function runSilentSync() {
      if (running || document.visibilityState !== 'visible') return;
      running = true;
      try {
        await refreshWorkspace();
        if (activeConvRef.current) {
          await syncActiveThread(activeConvRef.current);
        }
      } catch {
        // Ignore transient background poll errors; Realtime or next tick will retry
      } finally {
        running = false;
      }
    }

    const intervalId = window.setInterval(() => {
      void runSilentSync();
    }, 4000);

    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        void runSilentSync();
      }
    };

    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [supabase, ownerStatus, refreshWorkspace, syncActiveThread]);

  // Realtime subscriptions
  useEffect(() => {
    if (!supabase || ownerStatus !== 'owner') return;

    const channel = supabase
      .channel('ai-messenger-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'settings' }, (payload) => {
        if (payload.new && typeof payload.new === 'object') {
          setSettings(payload.new as SettingsRow);
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversations' }, () => {
        void refreshWorkspace();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversation_members' }, () => {
        void refreshWorkspace();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'agents' }, () => {
        void refreshWorkspace();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'agent_links' }, () => {
        void refreshWorkspace();
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (payload) => {
        const msg = payload.new as MessageRow;
        setLatestMessages((prev) => ({ ...prev, [msg.conversation_id]: msg }));
        if (msg.conversation_id === activeConvRef.current) {
          setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
          markConversationSeen(msg.conversation_id, msg.created_at);
        }
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'attachments' }, (payload) => {
        const att = payload.new as AttachmentRow;
        if (att.conversation_id === activeConvRef.current) {
          setAttachments((prev) => (prev.some((a) => a.id === att.id) ? prev : [...prev, att]));
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, (payload) => {
        if (payload.eventType === 'DELETE') {
          const oldId = (payload.old as { id?: string }).id;
          if (oldId) setTasks((prev) => prev.filter((t) => t.id !== oldId));
          return;
        }
        const task = payload.new as TaskRow;
        if (task.conversation_id === activeConvRef.current) {
          setTasks((prev) => {
            const exists = prev.some((t) => t.id === task.id);
            return exists ? prev.map((t) => (t.id === task.id ? task : t)) : [...prev, task];
          });
        }
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          void refreshWorkspace();
          if (activeConvRef.current) {
            void syncActiveThread(activeConvRef.current);
          }
        }
      });

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [supabase, ownerStatus, refreshWorkspace, syncActiveThread, markConversationSeen]);

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeConversationId) ?? null,
    [conversations, activeConversationId],
  );

  const memberNamesByConv = useMemo(() => {
    const map: Record<string, string[]> = {};
    for (const m of members) {
      if (m.member_type !== 'agent') continue;
      const agent = findAgentById(agents, m.member_id);
      if (!agent) continue;
      if (!map[m.conversation_id]) map[m.conversation_id] = [];
      map[m.conversation_id].push(agent.name);
    }
    return map;
  }, [members, agents]);

  const activeMemberAgents = useMemo(() => {
    if (!activeConversationId) return [];
    const ids = new Set(
      members
        .filter((m) => m.conversation_id === activeConversationId && m.member_type === 'agent')
        .map((m) => m.member_id),
    );
    return agents.filter((a) => ids.has(a.id));
  }, [members, agents, activeConversationId]);

  const unreadMap = useMemo(() => {
    const map: Record<string, boolean> = {};
    for (const conv of conversations) {
      const latest = latestMessages[conv.id];
      if (!latest) continue;
      const seenAt = lastSeen[conv.id];
      if (!seenAt || new Date(latest.created_at).getTime() > new Date(seenAt).getTime()) {
        map[conv.id] = latest.sender_type !== 'owner';
      }
    }
    return map;
  }, [conversations, latestMessages, lastSeen]);

  const attachmentsByMessage = useMemo(() => {
    const map: Record<string, AttachmentRow[]> = {};
    for (const att of attachments) {
      if (!map[att.message_id]) map[att.message_id] = [];
      map[att.message_id].push(att);
    }
    return map;
  }, [attachments]);

  const tasksByMessage = useMemo(() => {
    const map: Record<string, TaskRow[]> = {};
    for (const task of tasks) {
      if (!task.message_id) continue;
      if (!map[task.message_id]) map[task.message_id] = [];
      map[task.message_id].push(task);
    }
    return map;
  }, [tasks]);

  const unlinkedTasks = useMemo(() => {
    const msgIds = new Set(messages.map((m) => m.id));
    return tasks.filter((t) => !t.message_id || !msgIds.has(t.message_id));
  }, [tasks, messages]);

  async function handleToggleKillSwitch() {
    if (!supabase || !settings || killBusy) return;
    setKillError(null);
    setKillBusy(true);
    try {
      const updated = await setKillSwitch(supabase, !settings.kill_switch);
      setSettings(updated);
    } catch (err) {
      setKillError(err instanceof Error ? err.message : 'Could not toggle kill switch.');
    } finally {
      setKillBusy(false);
    }
  }

  async function handleCreateConversation(input: { title: string; agentIds: string[] }) {
    if (!supabase || !session) return;
    const conv = await createConversation(supabase, {
      title: input.title,
      agentIds: input.agentIds,
      ownerUserId: session.user.id,
    });
    await refreshWorkspace();
    setActiveConversationId(conv.id);
    setMobileShowChat(true);
  }

  async function handleCreateAgent(input: { id: string; name: string; role: string; tint: AgentTint }) {
    if (!supabase) throw new Error('Not connected.');
    const agent = await createAgent(supabase, input);
    setAgents((prev) => [...prev, agent]);
    return agent;
  }

  async function handleCreateTask(input: { title: string; description: string; file: File | null }) {
    if (!supabase || !session || !activeConversationId) return;
    const { task, message } = await createTaskWithMessage(supabase, {
      conversationId: activeConversationId,
      title: input.title,
      description: input.description,
      creator: session.user.id,
      creatorName: 'Owner',
      attachFile: input.file,
    });
    setMessages((prev) => (prev.some((m) => m.id === message.id) ? prev : [...prev, message]));
    setTasks((prev) => (prev.some((t) => t.id === task.id) ? prev : [...prev, task]));
    setLatestMessages((prev) => ({ ...prev, [activeConversationId]: message }));
  }

  async function handleSendMessage(input: { body: string; files: File[]; senderMode: string }) {
    if (!supabase || !session || !activeConversationId) return;
    const isOwner = input.senderMode === 'owner';
    const agent = isOwner ? undefined : findAgentById(agents, input.senderMode);
    const { message, attachments: newAtts } = await sendMessageWithAttachments(supabase, {
      conversationId: activeConversationId,
      senderType: isOwner ? 'owner' : 'agent',
      senderId: isOwner ? session.user.id : agent?.id ?? 'agent',
      senderName: isOwner ? 'Owner' : agent?.name ?? 'Agent',
      body: input.body,
      files: input.files,
    });
    setMessages((prev) => (prev.some((m) => m.id === message.id) ? prev : [...prev, message]));
    if (newAtts.length > 0) {
      setAttachments((prev) => {
        const ids = new Set(prev.map((a) => a.id));
        return [...prev, ...newAtts.filter((a) => !ids.has(a.id))];
      });
    }
    setLatestMessages((prev) => ({ ...prev, [activeConversationId]: message }));
    markConversationSeen(activeConversationId, message.created_at);
  }

  function handleSelectConversation(id: string) {
    setActiveConversationId(id);
    setMobileShowChat(true);
    const latest = latestMessages[id];
    markConversationSeen(id, latest?.created_at);
  }

  async function handleManualRefresh() {
    if (!supabase || threadRefreshing) return;
    setThreadRefreshing(true);
    setThreadError(null);
    try {
      await refreshWorkspace();
      if (activeConversationId) {
        await syncActiveThread(activeConversationId);
      }
    } catch (err) {
      setThreadError(err instanceof Error ? err.message : 'Could not refresh conversation.');
    } finally {
      setThreadRefreshing(false);
    }
  }

  async function handleSignOut() {
    if (!supabase) return;
    await supabase.auth.signOut();
  }

  function handleDisconnect() {
    clearSupabaseConfig();
    setConfig(null);
    setSession(null);
  }

  // Stage 1: No Supabase config yet
  if (!config || !supabase) {
    return (
      <ConnectSupabaseView
        onConnect={(nextConfig) => setConfig(nextConfig)}
        themeMode={themeMode}
        onChangeTheme={setThemeMode}
      />
    );
  }

  // Stage 2: Checking session
  if (!authReady) {
    return (
      <div
        className="h-full flex items-center justify-center"
        style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-tertiary)' }}
      >
        <Loader2 size={20} className="animate-spin" />
      </div>
    );
  }

  // Stage 3: Owner sign-in
  if (!session) {
    return (
      <AuthView
        supabase={supabase}
        config={config}
        themeMode={themeMode}
        onChangeTheme={setThemeMode}
        onDisconnect={handleDisconnect}
        onAuthenticated={() => {
          // session listener triggers workspace load
        }}
      />
    );
  }

  // Stage 4: Checking single-owner claim
  if (ownerStatus === 'checking') {
    return (
      <div
        className="h-full flex items-center justify-center"
        style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-tertiary)' }}
      >
        <Loader2 size={20} className="animate-spin" />
      </div>
    );
  }

  if (ownerStatus === 'denied' || ownerStatus === 'error') {
    return (
      <div
        className="h-full flex items-center justify-center px-6"
        style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
      >
        <div
          className="w-full max-w-[420px] rounded-[20px] p-6 space-y-4"
          style={{ backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-hairline)' }}
        >
          <h1 className="text-[20px] font-semibold">
            {ownerStatus === 'denied' ? 'Access restricted' : 'Setup incomplete'}
          </h1>
          <p className="text-[14px] leading-[1.5]" style={{ color: 'var(--text-secondary)' }}>
            {ownerStatus === 'denied'
              ? 'This AI Messenger workspace is already claimed by another owner account.'
              : ownerError ?? 'Run supabase/migrations/001_initial_schema.sql in your Supabase SQL Editor first.'}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleSignOut}
              className="min-h-[40px] rounded-full px-4 text-[14px] font-medium cursor-pointer"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
            >
              Sign out
            </button>
            {config.source === 'local' && (
              <button
                type="button"
                onClick={handleDisconnect}
                className="min-h-[40px] rounded-full px-4 text-[14px] font-medium cursor-pointer"
                style={{ backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' }}
              >
                Change project
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  const killSwitchOn = Boolean(settings?.kill_switch);

  return (
    <div
      className="h-full w-full flex overflow-hidden"
      style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
    >
      {/* Left Sidebar (full-screen on mobile when chat closed) */}
      <div className={`${mobileShowChat ? 'hidden md:flex' : 'flex'} w-full md:w-auto h-full shrink-0`}>
        <Sidebar
          conversations={conversations}
          activeConversationId={activeConversationId}
          latestMessages={latestMessages}
          unreadMap={unreadMap}
          memberNamesByConv={memberNamesByConv}
          killSwitch={killSwitchOn}
          themeMode={themeMode}
          onChangeTheme={setThemeMode}
          onSelectConversation={handleSelectConversation}
          onNewConversation={() => setShowNewConv(true)}
          onOpenAudit={() => setShowAudit(true)}
          onSignOut={() => void handleSignOut()}
          agents={agents}
          ownerEmail={session.user.email ?? null}
        />
      </div>

      {/* Main Chat Area */}
      <main
        className={`${mobileShowChat ? 'flex' : 'hidden md:flex'} flex-1 min-w-0 h-full flex-col`}
        style={{ backgroundColor: 'var(--bg-canvas)' }}
      >
        {!activeConversation ? (
          <div className="flex-1 flex flex-col items-center justify-center px-6 text-center">
            <h2 className="text-[20px] font-semibold tracking-[-0.015em]">
              AI Messenger
            </h2>
            <p className="mt-2 max-w-[360px] text-[14px]" style={{ color: 'var(--text-secondary)' }}>
              Create a conversation with Helium and Antigravity to share tasks, files, and persistent agent links.
            </p>
            <button
              type="button"
              onClick={() => setShowNewConv(true)}
              className="mt-5 min-h-[42px] rounded-full px-5 text-[14px] font-medium cursor-pointer"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
            >
              New conversation
            </button>
          </div>
        ) : (
          <>
            {/* Conversation Header */}
            <header
              className="px-4 py-3 flex items-center justify-between gap-3 shrink-0"
              style={{
                borderBottom: '1px solid var(--border-hairline)',
                backgroundColor: 'var(--bg-canvas)',
              }}
            >
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => setMobileShowChat(false)}
                  aria-label="Back to conversations"
                  className="md:hidden h-10 w-10 rounded-full inline-flex items-center justify-center shrink-0 cursor-pointer"
                  style={{ backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' }}
                >
                  <ChevronLeft size={19} strokeWidth={1.8} />
                </button>
                <div className="min-w-0">
                  <h2 className="text-[16px] font-semibold tracking-[-0.01em] truncate">
                    {activeConversation.title}
                  </h2>
                  <p className="text-[12px] truncate" style={{ color: 'var(--text-tertiary)' }}>
                    {activeMemberAgents.map((a) => a.name).join(', ') || 'Owner only'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleManualRefresh()}
                  disabled={threadRefreshing}
                  aria-label="Refresh messages"
                  title="Refresh messages"
                  className="min-h-[38px] md:min-h-[34px] w-[38px] md:w-[34px] rounded-full inline-flex items-center justify-center transition-colors cursor-pointer disabled:opacity-60"
                  style={{
                    backgroundColor: 'var(--bg-hover)',
                    color: 'var(--text-primary)',
                    border: '1px solid var(--border-hairline)',
                  }}
                >
                  <RefreshCw size={14} strokeWidth={1.8} className={threadRefreshing ? 'animate-spin' : ''} />
                </button>

                <button
                  type="button"
                  onClick={() => setShowNewTask(true)}
                  className="min-h-[38px] md:min-h-[34px] rounded-full px-3 text-[13px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                  style={{
                    backgroundColor: 'var(--bg-hover)',
                    color: 'var(--text-primary)',
                    border: '1px solid var(--border-hairline)',
                  }}
                >
                  <ListPlus size={15} strokeWidth={1.7} />
                  <span className="hidden sm:inline">New task</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowAgentLinks(true)}
                  className="min-h-[38px] md:min-h-[34px] rounded-full px-3 text-[13px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                  style={{
                    backgroundColor: 'var(--bg-hover)',
                    color: 'var(--text-primary)',
                    border: '1px solid var(--border-hairline)',
                  }}
                >
                  <Link2 size={15} strokeWidth={1.7} />
                  <span className="hidden sm:inline">Agent links</span>
                </button>

                <button
                  type="button"
                  role="switch"
                  aria-checked={killSwitchOn}
                  aria-label={killSwitchOn ? 'Resume agents (turn off kill switch)' : 'Pause all agents (kill switch)'}
                  disabled={killBusy}
                  onClick={() => void handleToggleKillSwitch()}
                  className="min-h-[38px] md:min-h-[34px] rounded-full px-3.5 text-[13px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60"
                  style={{
                    backgroundColor: killSwitchOn ? 'var(--danger-bg)' : 'var(--bg-hover)',
                    color: killSwitchOn ? 'var(--danger-text)' : 'var(--text-primary)',
                    border: `1px solid ${killSwitchOn ? 'var(--danger-border)' : 'var(--border-hairline)'}`,
                  }}
                >
                  {killSwitchOn ? <Play size={13} strokeWidth={2} /> : <Pause size={13} strokeWidth={2} />}
                  <span>{killSwitchOn ? 'Paused' : 'Pause all'}</span>
                </button>
              </div>
            </header>

            {killError && (
              <div
                role="alert"
                className="mx-4 mt-2 rounded-[12px] px-3.5 py-2 text-[12px]"
                style={{
                  backgroundColor: 'var(--danger-bg)',
                  color: 'var(--danger-text)',
                  border: '1px solid var(--danger-border)',
                }}
              >
                {killError}
              </div>
            )}

            {killSwitchOn && (
              <div
                className="px-4 py-2.5 flex items-center justify-center gap-2 text-[13px]"
                style={{
                  backgroundColor: 'var(--danger-bg)',
                  color: 'var(--danger-text)',
                  borderBottom: '1px solid var(--danger-border)',
                }}
              >
                <ShieldAlert size={15} className="shrink-0" />
                <span>Kill switch is on — agents cannot claim tasks or post messages until you resume.</span>
              </div>
            )}

            {/* Thread */}
            <div className="flex-1 overflow-y-auto quiet-scroll px-4 py-6">
              <div className="mx-auto w-full max-w-[720px] space-y-3">
                {threadLoading ? (
                  <div className="py-16 flex justify-center">
                    <Loader2 size={18} className="animate-spin" style={{ color: 'var(--text-tertiary)' }} />
                  </div>
                ) : threadError ? (
                  <div
                    role="alert"
                    className="rounded-[12px] px-4 py-3 text-[13px]"
                    style={{
                      backgroundColor: 'var(--danger-bg)',
                      color: 'var(--danger-text)',
                      border: '1px solid var(--danger-border)',
                    }}
                  >
                    {threadError}
                  </div>
                ) : messages.length === 0 && tasks.length === 0 ? (
                  <div className="py-20 text-center">
                    <p className="text-[15px]" style={{ color: 'var(--text-secondary)' }}>
                      This conversation is empty.
                    </p>
                    <p className="mt-1 text-[13px]" style={{ color: 'var(--text-tertiary)' }}>
                      Create a task or open Agent links to invite Helium and Antigravity.
                    </p>
                  </div>
                ) : (
                  <>
                    {messages.map((msg, idx) => {
                      const prev = messages[idx - 1];
                      const grouped = isSameSenderGroup(prev, msg);
                      const isOwner = msg.sender_type === 'owner';
                      const agent = isOwner ? undefined : findAgentById(agents, msg.sender_id);
                      const tint = getAgentTintStyles(agent?.tint);
                      const msgAtts = attachmentsByMessage[msg.id] ?? [];
                      const msgTasks = tasksByMessage[msg.id] ?? [];

                      return (
                        <div key={msg.id} className={grouped ? 'space-y-1.5' : 'pt-3 space-y-1.5'}>
                          {!grouped && (
                            <div
                              className={`text-[12px] tabular-nums flex items-center gap-2 ${
                                isOwner ? 'justify-end' : 'justify-start pl-10'
                              }`}
                              style={{ color: 'var(--text-tertiary)' }}
                            >
                              {!isOwner && <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>{msg.sender_name}</span>}
                              <span>{formatGroupTimestamp(msg.created_at)}</span>
                            </div>
                          )}

                          <div className={`flex items-end gap-2.5 ${isOwner ? 'justify-end' : 'justify-start'}`}>
                            {!isOwner && (
                              <div className="w-7 shrink-0">
                                {!grouped && (
                                  <div
                                    className="h-7 w-7 rounded-full flex items-center justify-center text-[11px] font-semibold"
                                    style={{ backgroundColor: tint.badge, color: tint.text }}
                                    aria-hidden="true"
                                  >
                                    {getInitials(msg.sender_name)}
                                  </div>
                                )}
                              </div>
                            )}

                            <div
                              className={`max-w-[82%] sm:max-w-[74%] rounded-[18px] px-4 py-2.5 space-y-2 animate-msg ${
                                isOwner ? 'rounded-br-[6px]' : 'rounded-bl-[6px]'
                              }`}
                              style={{
                                backgroundColor: isOwner ? 'var(--accent)' : tint.bg,
                                color: isOwner ? 'var(--accent-text)' : tint.text,
                              }}
                            >
                              {msg.summary && (
                                <div
                                  className="text-[12px] font-medium pb-1.5"
                                  style={{
                                    borderBottom: isOwner
                                      ? '1px solid rgba(255,255,255,0.2)'
                                      : '1px solid var(--border-hairline)',
                                    opacity: 0.9,
                                  }}
                                >
                                  Summary: {msg.summary}
                                </div>
                              )}
                              <div className="text-[15px] leading-[1.45] whitespace-pre-wrap break-words">
                                {msg.body}
                              </div>
                              {msgAtts.length > 0 && (
                                <div className="space-y-1.5 pt-1">
                                  {msgAtts.map((att) => (
                                    <AttachmentRowView
                                      key={att.id}
                                      supabase={supabase}
                                      attachment={att}
                                      isOwnerBubble={isOwner}
                                    />
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>

                          {msgTasks.length > 0 && (
                            <div className={`pt-1 flex ${isOwner ? 'justify-end' : 'justify-start pl-10'}`}>
                              <div className="w-full max-w-[520px] space-y-2">
                                {msgTasks.map((task) => (
                                  <TaskCard
                                    key={task.id}
                                    supabase={supabase}
                                    task={task}
                                    agents={agents}
                                    onUpdated={(updated) =>
                                      setTasks((prev) => prev.map((t) => (t.id === updated.id ? updated : t)))
                                    }
                                  />
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}

                    {unlinkedTasks.length > 0 && (
                      <div className="pt-4 space-y-2">
                        {unlinkedTasks.map((task) => (
                          <div key={task.id} className="flex justify-start pl-10">
                            <TaskCard
                              supabase={supabase}
                              task={task}
                              agents={agents}
                              onUpdated={(updated) =>
                                setTasks((prev) => prev.map((t) => (t.id === updated.id ? updated : t)))
                              }
                            />
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )}
                <div ref={bottomRef} />
              </div>
            </div>

            <Composer agents={activeMemberAgents} onSend={handleSendMessage} />
          </>
        )}
      </main>

      <NewConversationModal
        open={showNewConv}
        onClose={() => setShowNewConv(false)}
        agents={agents}
        onCreateConversation={handleCreateConversation}
        onCreateAgent={handleCreateAgent}
      />

      <NewTaskModal
        open={showNewTask}
        onClose={() => setShowNewTask(false)}
        onCreate={handleCreateTask}
      />

      {activeConversation && (
        <AgentLinksModal
          open={showAgentLinks}
          onClose={() => setShowAgentLinks(false)}
          supabase={supabase}
          supabaseUrl={config.url}
          conversationId={activeConversation.id}
          conversationTitle={activeConversation.title}
          memberAgents={activeMemberAgents}
          links={agentLinks}
          onLinksChanged={() => void refreshWorkspace()}
        />
      )}

      <AuditDrawer
        open={showAudit}
        onClose={() => setShowAudit(false)}
        supabase={supabase}
        settings={settings}
      />
    </div>
  );
}
