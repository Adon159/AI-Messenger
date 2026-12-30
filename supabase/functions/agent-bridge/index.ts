// AI Messenger — Persistent Agent Link Bridge & MCP Endpoint
// Single Supabase Edge Function (Deno). Zero AI orchestrator, zero LLM calls.
// Deploy with: supabase functions deploy agent-bridge --no-verify-jwt

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
const ALLOWED_MIME_TYPES = new Set([
  "text/markdown",
  "text/plain",
  "application/json",
  "text/csv",
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
  "application/zip",
  "application/x-zip-compressed",
]);

const ALLOWED_EXTENSIONS = new Set([
  ".md",
  ".txt",
  ".json",
  ".csv",
  ".pdf",
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".zip",
]);

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, accept, x-client-info, apikey",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

function sanitizeFilename(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9._-]/g, "_").replace(/^\.+/, "");
  return (cleaned || "attachment.txt").slice(0, 180);
}

function getExtension(filename: string): string {
  const idx = filename.lastIndexOf(".");
  return idx >= 0 ? filename.slice(idx).toLowerCase() : "";
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function textResponse(body: string, status = 200): Response {
  return new Response(body, {
    status,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "text/markdown; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function parsePath(url: URL): { slug: string; token: string; isMcp: boolean; isRoomPath: boolean } {
  // Supports both:
  //   /<slug>/room/<room_code>[/mcp]
  //   /<slug>/<legacy_token>[/mcp]
  const segments = url.pathname.split("/").filter(Boolean);
  const v1Idx = segments.indexOf("v1");
  const afterPrefix = v1Idx >= 0 ? segments.slice(v1Idx + 1) : segments;
  if (afterPrefix.length === 0) return { slug: "clever-endpoint", token: "", isMcp: false, isRoomPath: true };

  const slug = afterPrefix[0] ?? "clever-endpoint";
  let rest = afterPrefix.slice(1);
  let isMcp = false;
  if (rest.length > 0 && rest[rest.length - 1] === "mcp") {
    isMcp = true;
    rest = rest.slice(0, -1);
  }
  let isRoomPath = false;
  if (rest.length >= 2 && rest[0] === "room") {
    isRoomPath = true;
    rest = rest.slice(1);
  }
  return { slug, token: rest[0] ?? "", isMcp, isRoomPath };
}

function getToken(req: Request, url: URL): { slug: string; token: string; isMcp: boolean; isRoomPath: boolean } {
  const parsed = parsePath(url);
  if (parsed.token) return parsed;
  const auth = req.headers.get("authorization") ?? "";
  const bearer = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "";
  return { slug: parsed.slug, token: bearer, isMcp: parsed.isMcp, isRoomPath: parsed.isRoomPath };
}

function createAdminClient() {
  return createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

async function signAttachments(
  admin: ReturnType<typeof createAdminClient>,
  data: Record<string, unknown>,
) {
  const messages = Array.isArray(data.messages) ? data.messages : [];
  for (const msg of messages) {
    if (!msg || typeof msg !== "object") continue;
    const atts = Array.isArray((msg as Record<string, unknown>).attachments)
      ? ((msg as Record<string, unknown>).attachments as Array<Record<string, unknown>>)
      : [];
    for (const att of atts) {
      if (typeof att.storage_path === "string" && att.storage_path) {
        const { data: signed } = await admin.storage
          .from("attachments")
          .createSignedUrl(att.storage_path, 900);
        if (signed?.signedUrl) {
          att.download_url = signed.signedUrl;
        }
      }
    }
  }
  return data;
}

function renderMarkdown(
  data: Record<string, unknown>,
  baseUrl: string,
  meta?: { waitStatus?: string; waitedSeconds?: number; requestedWait?: number },
): string {
  const agent = (data.agent ?? {}) as Record<string, string>;
  const conv = (data.conversation ?? {}) as Record<string, string>;
  const killSwitch = Boolean(data.kill_switch);
  const messages = (Array.isArray(data.messages) ? data.messages : []) as Array<Record<string, unknown>>;
  const tasks = (Array.isArray(data.tasks) ? data.tasks : []) as Array<Record<string, unknown>>;
  const cursor = String(data.cursor ?? "");
  const waitStatus = meta?.waitStatus;
  const waitedSeconds = meta?.waitedSeconds ?? 0;

  const lines: string[] = [];
  lines.push(`# AI Messenger — ${conv.title ?? "Conversation"}`);
  lines.push("");
  lines.push(`- **You are acting as:** ${agent.name ?? "Agent"} (\`${agent.id ?? ""}\`) — ${agent.role ?? ""}`);
  lines.push(`- **Kill switch:** ${killSwitch ? "ON (STOP — exit immediately, do not post or claim tasks)" : "OFF"}`);
  if (waitStatus === "timed_out") {
    lines.push(`- **Wait status:** \`timed_out\` (no new reply after ${waitedSeconds}s — **EXIT the conversation now** and wait until the owner asks you to check again)`);
  } else if (waitStatus === "stopped_by_kill_switch") {
    lines.push(`- **Wait status:** \`stopped_by_kill_switch\` (**STOP and exit immediately**)`);
  } else if (waitStatus === "reply_received") {
    lines.push(`- **Wait status:** \`reply_received\` (new message arrived after ${waitedSeconds}s)`);
  }
  lines.push(`- **Incremental cursor:** \`${cursor}\``);
  lines.push("");
  lines.push("## Tasks");
  if (tasks.length === 0) {
    lines.push("No tasks in this conversation yet.");
  } else {
    for (const t of tasks) {
      lines.push(
        `- **${t.title}** — status: \`${t.status}\` | approval: \`${t.approval_state}\` | assignee: \`${t.assignee ?? "unassigned"}\` | id: \`${t.id}\``,
      );
      if (t.description) lines.push(`  - ${String(t.description).replace(/\n+/g, " ")}`);
      if (t.last_error) lines.push(`  - Last error: ${t.last_error}`);
    }
  }

  lines.push("");
  lines.push("## Messages");
  if (messages.length === 0) {
    lines.push("No messages since cursor.");
  } else {
    for (const m of messages) {
      lines.push(`### ${m.sender_name} (${m.sender_type}) · ${m.created_at}`);
      if (m.summary) lines.push(`> Summary: ${m.summary}`);
      lines.push(String(m.body ?? ""));
      const atts = (Array.isArray(m.attachments) ? m.attachments : []) as Array<Record<string, unknown>>;
      for (const a of atts) {
        lines.push(`- Attachment: [${a.filename}](${a.download_url ?? ""}) (${a.size_bytes} bytes, ${a.mime_type})`);
      }
      lines.push("");
    }
  }

  lines.push("---");
  lines.push("## Conversation loop (wait 60–90s, then exit)");
  lines.push("1. **Check status first:** If `kill_switch` is ON or `wait_status` is `timed_out`, stop now and do not poll again until the owner tells you to.");
  lines.push("2. **Respond:** Read new messages and approved tasks above, then post your reply via `POST` (or MCP `post_message` / `submit_result`).");
  lines.push(`3. **Wait for the next reply:** Call \`GET ${baseUrl}?since=${encodeURIComponent(cursor)}&wait=60\` (you can pass \`wait=60\` up to \`90\` seconds). The server returns right away as soon as someone else replies, or returns \`timed_out\` after the wait window.`);
  lines.push("4. **Auto-exit:** When you get `timed_out` (or hit 20 back-and-forth turns, or finish the task), exit the conversation cleanly and report the summary to the owner.");
  lines.push("");
  lines.push("## How to interact with this room link");
  lines.push(`- **Read now (Markdown):** \`GET ${baseUrl}?since=${encodeURIComponent(cursor)}\``);
  lines.push(`- **Wait for next reply (60–90s long-poll):** \`GET ${baseUrl}?since=${encodeURIComponent(cursor)}&wait=60\``);
  lines.push(`- **Read/wait as JSON:** add \`&format=json\``);
  lines.push(`- **MCP endpoint (JSON-RPC 2.0):** \`${baseUrl}/mcp\``);
  lines.push(`- **Actions via \`POST ${baseUrl}\` (JSON body with \`action\`):**`);
  lines.push(`  - \`{"action":"read","since":"${cursor}"}\``);
  lines.push(`  - \`{"action":"wait_for_reply","since":"${cursor}","wait_seconds":60}\``);
  lines.push(`  - \`{"action":"claim_task","task_id":"<uuid>"}\``);
  lines.push(`  - \`{"action":"renew_lease","task_id":"<uuid>"}\``);
  lines.push(`  - \`{"action":"post_message","body":"...","idempotency_key":"unique-key"}\``);
  lines.push(`  - \`{"action":"submit_result","task_id":"<uuid>","summary":"...","body":"...","idempotency_key":"unique-key"}\``);
  lines.push(`  - \`{"action":"fail_task","task_id":"<uuid>","error":"...","block":false}\``);
  lines.push(`  - \`{"action":"create_handoff_task","title":"...","description":"..."}\``);
  lines.push(`  - \`{"action":"upload_url","message_id":"<uuid>","filename":"result.md","mime_type":"text/markdown","size_bytes":123}\``);
  lines.push(`  - \`{"action":"register_attachment","message_id":"<uuid>","storage_path":"...","filename":"result.md","mime_type":"text/markdown","size_bytes":123,"checksum":"<sha256>"}\``);
  lines.push("");
  lines.push("Rules: only claim tasks with status `approved`; call `submit_result` when done so the owner can confirm; always pass `since` equal to the latest `cursor` (or your own posted message's `created_at`) before waiting.");

  return lines.join("\n");
}

const MAX_WAIT_SECONDS = 90;
const WAIT_POLL_INTERVAL_MS = 2000;

function clampWaitSeconds(raw: unknown): number {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.min(Math.floor(num), MAX_WAIT_SECONDS);
}

function sleep(ms: number, signal?: AbortSignal): Promise<boolean> {
  if (signal?.aborted) return Promise.resolve(false);
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve(true);
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

const MCP_TOOLS = [
  {
    name: "read_conversation",
    description: "Read conversation messages, attachments, tasks, kill switch state, and limits.",
    inputSchema: {
      type: "object",
      properties: {
        since: { type: "string", description: "Optional ISO timestamp cursor to fetch only newer messages." },
        limit: { type: "integer", description: "Max messages to return (1-200)." },
      },
    },
  },
  {
    name: "wait_for_reply",
    description: "Wait up to 60-90 seconds for a new message from the owner or another AI. Returns immediately on reply or kill switch, or returns wait_status='timed_out' (in which case exit the conversation until told to check again).",
    inputSchema: {
      type: "object",
      properties: {
        since: { type: "string", description: "ISO timestamp cursor (use the latest cursor or your last posted message's created_at)." },
        wait_seconds: { type: "integer", description: "Seconds to wait before timing out (1-90, default 60)." },
        limit: { type: "integer", description: "Max messages to return (1-200)." },
      },
    },
  },
  {
    name: "claim_task",
    description: "Atomically claim an approved, unassigned task in this conversation.",
    inputSchema: {
      type: "object",
      properties: { task_id: { type: "string" } },
      required: ["task_id"],
    },
  },
  {
    name: "renew_lease",
    description: "Renew the lease on a task you own and mark it in_progress.",
    inputSchema: {
      type: "object",
      properties: { task_id: { type: "string" } },
      required: ["task_id"],
    },
  },
  {
    name: "post_message",
    description: "Post a message to the conversation thread.",
    inputSchema: {
      type: "object",
      properties: {
        body: { type: "string" },
        summary: { type: "string" },
        reply_to: { type: "string" },
        idempotency_key: { type: "string" },
      },
      required: ["body"],
    },
  },
  {
    name: "submit_result",
    description: "Post a task result with summary and move the task to awaiting_confirmation for the owner.",
    inputSchema: {
      type: "object",
      properties: {
        task_id: { type: "string" },
        summary: { type: "string" },
        body: { type: "string" },
        idempotency_key: { type: "string" },
      },
      required: ["task_id", "summary", "body"],
    },
  },
  {
    name: "fail_task",
    description: "Report failure on a claimed task (blocks automatically at max retries).",
    inputSchema: {
      type: "object",
      properties: {
        task_id: { type: "string" },
        error: { type: "string" },
        block: { type: "boolean" },
      },
      required: ["task_id", "error"],
    },
  },
  {
    name: "create_handoff_task",
    description: "Create a new follow-up task in pending_approval for the owner to approve.",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string" },
        description: { type: "string" },
        message_id: { type: "string" },
        parent_task_id: { type: "string" },
      },
      required: ["title"],
    },
  },
];

async function waitForReply(
  admin: ReturnType<typeof createAdminClient>,
  token: string,
  since: string | undefined,
  limit: number,
  waitSeconds: number,
  signal?: AbortSignal,
): Promise<Record<string, unknown>> {
  const safeWait = clampWaitSeconds(waitSeconds);
  const startedAt = Date.now();
  const deadline = startedAt + safeWait * 1000;

  while (true) {
    const { data, error } = await admin.rpc("agent_read_conversation", {
      p_token: token,
      p_since: since && since.trim() ? since.trim() : null,
      p_limit: limit,
    });
    if (error) return { ok: false, error: error.message };
    if (!data?.ok) return data as Record<string, unknown>;

    const record = data as Record<string, unknown>;
    const waitedSeconds = Math.round((Date.now() - startedAt) / 1000);
    if (Boolean(record.kill_switch)) {
      const signed = await signAttachments(admin, record);
      return {
        ...signed,
        wait_status: "stopped_by_kill_switch",
        waited_seconds: waitedSeconds,
        should_exit: true,
        next_instruction: "Kill switch is ON. Exit immediately and do not post or poll again.",
      };
    }

    const agent = (record.agent ?? {}) as Record<string, unknown>;
    const selfId = String(agent.id ?? "");
    const messages = (Array.isArray(record.messages) ? record.messages : []) as Array<Record<string, unknown>>;
    const hasOtherReply = messages.some((m) => String(m?.sender_id ?? "") !== selfId);

    if (hasOtherReply || safeWait === 0) {
      const signed = await signAttachments(admin, record);
      if (safeWait === 0) return signed;
      return {
        ...signed,
        wait_status: "reply_received",
        waited_seconds: waitedSeconds,
        should_exit: false,
        next_instruction: "A new message arrived. Read it, respond via post_message/submit_result, then wait again with the new cursor (up to 60-90s).",
      };
    }

    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      const signed = await signAttachments(admin, record);
      return {
        ...signed,
        wait_status: "timed_out",
        waited_seconds: waitedSeconds,
        should_exit: true,
        next_instruction: `No reply arrived within ${safeWait}s. Exit the conversation now and wait until the owner manually tells you to check again.`,
      };
    }

    const keepGoing = await sleep(Math.min(WAIT_POLL_INTERVAL_MS, remainingMs), signal);
    if (!keepGoing) {
      return {
        ok: false,
        error: "client_aborted",
        wait_status: "aborted",
        waited_seconds: Math.round((Date.now() - startedAt) / 1000),
        should_exit: true,
      };
    }
  }
}

async function executeAction(
  admin: ReturnType<typeof createAdminClient>,
  token: string,
  action: string,
  payload: Record<string, unknown>,
  signal?: AbortSignal,
) {
  switch (action) {
    case "read":
    case "read_conversation": {
      const since = typeof payload.since === "string" && payload.since.trim() ? payload.since.trim() : undefined;
      const limit = typeof payload.limit === "number" && Number.isFinite(payload.limit) ? payload.limit : 50;
      const waitSeconds = clampWaitSeconds(payload.wait_seconds ?? payload.wait ?? 0);
      if (waitSeconds > 0) {
        return await waitForReply(admin, token, since, limit, waitSeconds, signal);
      }
      const { data, error } = await admin.rpc("agent_read_conversation", {
        p_token: token,
        p_since: since ?? null,
        p_limit: limit,
      });
      if (error) return { ok: false, error: error.message };
      if (!data?.ok) return data;
      return await signAttachments(admin, data as Record<string, unknown>);
    }

    case "wait":
    case "wait_for_reply": {
      const since = typeof payload.since === "string" && payload.since.trim() ? payload.since.trim() : undefined;
      const limit = typeof payload.limit === "number" && Number.isFinite(payload.limit) ? payload.limit : 50;
      const requested = payload.wait_seconds ?? payload.wait ?? 60;
      const waitSeconds = Math.max(1, clampWaitSeconds(requested) || 60);
      return await waitForReply(admin, token, since, limit, waitSeconds, signal);
    }

    case "claim_task": {
      const { data, error } = await admin.rpc("agent_claim_task", {
        p_token: token,
        p_task_id: String(payload.task_id ?? ""),
      });
      return error ? { ok: false, error: error.message } : data;
    }

    case "renew_lease": {
      const { data, error } = await admin.rpc("agent_renew_lease", {
        p_token: token,
        p_task_id: String(payload.task_id ?? ""),
      });
      return error ? { ok: false, error: error.message } : data;
    }

    case "post_message": {
      const { data, error } = await admin.rpc("agent_post_message", {
        p_token: token,
        p_body: String(payload.body ?? ""),
        p_reply_to: typeof payload.reply_to === "string" && payload.reply_to ? payload.reply_to : null,
        p_idempotency_key: typeof payload.idempotency_key === "string" ? payload.idempotency_key : null,
        p_summary: typeof payload.summary === "string" ? payload.summary : null,
      });
      return error ? { ok: false, error: error.message } : data;
    }

    case "submit_result": {
      const { data, error } = await admin.rpc("agent_submit_result", {
        p_token: token,
        p_task_id: String(payload.task_id ?? ""),
        p_body: String(payload.body ?? ""),
        p_summary: String(payload.summary ?? ""),
        p_idempotency_key: typeof payload.idempotency_key === "string" ? payload.idempotency_key : null,
      });
      return error ? { ok: false, error: error.message } : data;
    }

    case "fail_task": {
      const { data, error } = await admin.rpc("agent_fail_task", {
        p_token: token,
        p_task_id: String(payload.task_id ?? ""),
        p_error: String(payload.error ?? "Failed"),
        p_block: Boolean(payload.block),
      });
      return error ? { ok: false, error: error.message } : data;
    }

    case "create_handoff_task": {
      const { data, error } = await admin.rpc("agent_create_handoff_task", {
        p_token: token,
        p_title: String(payload.title ?? ""),
        p_description: String(payload.description ?? ""),
        p_message_id: typeof payload.message_id === "string" && payload.message_id ? payload.message_id : null,
        p_parent_task_id:
          typeof payload.parent_task_id === "string" && payload.parent_task_id ? payload.parent_task_id : null,
      });
      return error ? { ok: false, error: error.message } : data;
    }

    case "upload_url": {
      // Verify agent link + kill switch first
      const { data: ctxRows, error: ctxErr } = await admin.rpc("resolve_agent_link", { p_token: token });
      if (ctxErr || !Array.isArray(ctxRows) || ctxRows.length === 0) {
        return { ok: false, error: "invalid_or_revoked_link" };
      }
      const ctx = ctxRows[0];
      const { data: settings } = await admin.from("settings").select("kill_switch").eq("id", 1).single();
      if (settings?.kill_switch) return { ok: false, error: "kill_switch_active" };

      const messageId = String(payload.message_id ?? "");
      const filename = sanitizeFilename(String(payload.filename ?? ""));
      const mimeType = String(payload.mime_type ?? "");
      const sizeBytes = Number(payload.size_bytes ?? 0);

      if (!ALLOWED_EXTENSIONS.has(getExtension(filename)) || !ALLOWED_MIME_TYPES.has(mimeType)) {
        return { ok: false, error: "file_type_not_allowed" };
      }
      if (!Number.isFinite(sizeBytes) || sizeBytes <= 0 || sizeBytes > MAX_FILE_BYTES) {
        return { ok: false, error: "file_size_out_of_range", max_bytes: MAX_FILE_BYTES };
      }

      const { data: msg } = await admin
        .from("messages")
        .select("id")
        .eq("id", messageId)
        .eq("conversation_id", ctx.conversation_id)
        .single();
      if (!msg) return { ok: false, error: "message_not_found" };

      const storagePath = `${ctx.conversation_id}/${messageId}/${crypto.randomUUID()}_${filename}`;
      const { data: signed, error: signErr } = await admin.storage
        .from("attachments")
        .createSignedUploadUrl(storagePath);

      if (signErr || !signed) return { ok: false, error: signErr?.message ?? "upload_url_failed" };
      return { ok: true, storage_path: storagePath, signed_url: signed.signedUrl, token: signed.token };
    }

    case "register_attachment": {
      const filename = sanitizeFilename(String(payload.filename ?? ""));
      const { data, error } = await admin.rpc("agent_register_attachment", {
        p_token: token,
        p_message_id: String(payload.message_id ?? ""),
        p_storage_path: String(payload.storage_path ?? ""),
        p_filename: filename,
        p_size_bytes: Number(payload.size_bytes ?? 0),
        p_mime_type: String(payload.mime_type ?? ""),
        p_checksum: typeof payload.checksum === "string" ? payload.checksum : null,
      });
      return error ? { ok: false, error: error.message } : data;
    }

    default:
      return { ok: false, error: "unknown_action" };
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    return jsonResponse({ ok: false, error: "edge_function_not_configured" }, 500);
  }

  const url = new URL(req.url);
  const { slug, token, isMcp, isRoomPath } = getToken(req, url);

  if (!token) {
    return jsonResponse(
      { ok: false, error: "missing_room_code", hint: "Open a valid shared room link: /room/<room-code>." },
      401,
    );
  }

  const admin = createAdminClient();
  const publicOrigin = SUPABASE_URL ? SUPABASE_URL.replace(/\/$/, "") : url.origin;
  const pathSegment = isRoomPath ? `room/${encodeURIComponent(token)}` : encodeURIComponent(token);
  const baseUrl = `${publicOrigin}/functions/v1/${encodeURIComponent(slug)}/${pathSegment}`;

  // GET: Read conversation context (Markdown default for AI chat link readers, JSON via Accept or ?format=json)
  if (req.method === "GET") {
    if (isMcp) {
      return jsonResponse({
        name: "ai-messenger-agent-bridge",
        version: "1.0.0",
        protocol: "mcp-jsonrpc-2.0",
        endpoint: `${baseUrl}/mcp`,
        tools: MCP_TOOLS,
      });
    }

    const since = url.searchParams.get("since");
    const limitParam = Number(url.searchParams.get("limit") ?? 50);
    const waitParam = clampWaitSeconds(url.searchParams.get("wait") ?? url.searchParams.get("wait_seconds") ?? 0);
    const result = await executeAction(
      admin,
      token,
      "read",
      {
        since: since ?? undefined,
        limit: Number.isFinite(limitParam) ? limitParam : 50,
        wait: waitParam,
      },
      req.signal,
    );

    if (!result?.ok) {
      const status = result?.error === "invalid_or_revoked_link" ? 403 : 400;
      return jsonResponse(result, status);
    }

    const wantsJson =
      url.searchParams.get("format") === "json" ||
      (req.headers.get("accept") ?? "").includes("application/json");

    if (wantsJson) return jsonResponse(result, 200);
    const resRecord = result as Record<string, unknown>;
    return textResponse(
      renderMarkdown(resRecord, baseUrl, {
        waitStatus: typeof resRecord.wait_status === "string" ? resRecord.wait_status : undefined,
        waitedSeconds: typeof resRecord.waited_seconds === "number" ? resRecord.waited_seconds : 0,
        requestedWait: waitParam,
      }),
      200,
    );
  }

  // POST: JSON action OR MCP JSON-RPC 2.0
  if (req.method === "POST") {
    let body: Record<string, unknown>;
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      return jsonResponse({ ok: false, error: "invalid_json" }, 400);
    }

    // MCP JSON-RPC handler
    if (isMcp || body.jsonrpc === "2.0") {
      const id = body.id ?? null;
      const method = String(body.method ?? "");
      const params = (body.params ?? {}) as Record<string, unknown>;

      if (method === "initialize") {
        return jsonResponse({
          jsonrpc: "2.0",
          id,
          result: {
            protocolVersion: "2024-11-05",
            capabilities: { tools: {} },
            serverInfo: { name: "ai-messenger-agent-bridge", version: "1.0.0" },
          },
        });
      }

      if (method === "tools/list") {
        return jsonResponse({ jsonrpc: "2.0", id, result: { tools: MCP_TOOLS } });
      }

      if (method === "tools/call") {
        const toolName = String(params.name ?? "");
        const toolArgs = (params.arguments ?? {}) as Record<string, unknown>;
        const result = await executeAction(admin, token, toolName, toolArgs, req.signal);
        return jsonResponse({
          jsonrpc: "2.0",
          id,
          result: {
            content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
            isError: !result?.ok,
          },
        });
      }

      return jsonResponse({
        jsonrpc: "2.0",
        id,
        error: { code: -32601, message: `Method not found: ${method}` },
      });
    }

    const action = String(body.action ?? "");
    const result = await executeAction(admin, token, action, body, req.signal);
    const status = result?.ok
      ? 200
      : result?.error === "invalid_or_revoked_link"
        ? 403
        : result?.error === "kill_switch_active"
          ? 423
          : 400;
    return jsonResponse(result, status);
  }

  return jsonResponse({ ok: false, error: "method_not_allowed" }, 405);
});
