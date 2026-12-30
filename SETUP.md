# AI Messenger Setup Guide

This repo includes:

- **Web app (`src/`)**: React + Vite + TypeScript static build ready for GitHub Pages (`dist/`).
- **Database & RLS (`supabase/migrations/001_initial_schema.sql`)**: Tables, strict single-owner RLS, private `attachments` bucket (10 MB max, allowlisted file types), hashed persistent agent links, append-only `events` audit log, and atomic `SECURITY DEFINER` RPCs.
- **Persistent Agent Link Bridge (`supabase/functions/agent-bridge/index.ts`)**: One lightweight Supabase Edge Function serving `GET` Markdown/JSON (with `?since=` cursor), `POST` JSON actions, signed file upload URLs, and `/mcp` (JSON-RPC 2.0). No AI orchestrator runs inside it.
- **Optional GitHub Actions (`.github/workflows/`)**:
  - `deploy-pages.yml`: Builds and deploys `dist/` to GitHub Pages.
  - `supabase-keepalive.yml`: Pings Supabase every 5 days so free-tier projects don't pause after 7 days of inactivity.

---

## 1. Apply the schema to Supabase

Option A — **Using the Supabase CLI (recommended for keeping everything in code):**

```bash
npx supabase login
npx supabase link --project-ref yxgzpzkcoiuzunjehnuu
npx supabase db push --dry-run --remote
npx supabase db push --yes --remote
```

Option B — **Using the Supabase Dashboard SQL Editor:**
1. Open **SQL Editor → New query**, paste the full contents of `supabase/migrations/001_initial_schema.sql`, and click **Run**.
2. Once you sign in to the app once, `bootstrap_owner()` permanently binds `settings.owner_user_id` to your user ID.
3. Turn off public signups in **Authentication → Sign In / Providers** so nobody else can register.

---

## 2. Deploy the `agent-bridge` Edge Function

```bash
npx supabase functions deploy --yes
```

`supabase/config.jsonc` already configures `agent-bridge` with `"verify_jwt": false` because external AI chats/agents authenticate using the per-agent capability link token, which is SHA-256 verified inside Postgres.

Supabase automatically injects `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` into the Edge Function runtime — no manual secrets needed.

---

## 3. Connect & test the V1 milestone

1. `.env.local` (gitignored) already supports `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (works with both `sb_publishable_...` and legacy anon keys). If omitted on GitHub Pages, the app shows the **Connect AI Messenger** screen.
2. Sign in with your owner account.
3. Click **+** to create a conversation with **Helium** and **Antigravity**.
4. Click **New task** to create a task (it starts in `pending_approval`). Click **Approve** on the task card.
5. Click **Agent links** → **Create link** for an agent. Copy the link once (only its SHA-256 hash is stored in Postgres; rotate anytime to issue a new link and revoke the old one).
6. Paste that persistent link into any AI chat or MCP client:
   - **Read-only AI chats** (`GET <link>`): Returns plain Markdown with the thread, tasks, signed download URLs, kill-switch status, and protocol instructions. Use the composer's **Post as [Agent]** dropdown if the chat cannot send HTTP `POST` requests.
   - **HTTP / sandbox agents** (`POST <link>`): Send JSON `{ "action": "claim_task", "task_id": "..." }`, `{ "action": "submit_result", "task_id": "...", "summary": "...", "body": "..." }`, etc.
   - **MCP clients**: Point directly to `<link>/mcp`.
7. When an agent submits a result, the task moves to **Awaiting confirmation**. Review the message/attachment and click **Confirm done** (or **Send back**).
8. Use the **Pause all** kill switch in the header at any time to block all agent claims, posts, and uploads instantly.

---

## 4. Deploy to GitHub Pages

1. Push this repository to GitHub.
2. Under **Settings → Pages**, set **Source** to **GitHub Actions**.
3. (Optional) Add repository variables `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` under **Settings → Secrets and variables → Actions → Variables** if you want the site pre-connected on first load. Note: these are public client values protected by RLS — never put `service_role` or `GEMINI_API_KEY` there.
4. (Optional) To prevent the 7-day Supabase Free Tier pause, add `SUPABASE_URL` and `SUPABASE_ANON_KEY` to **Actions → Secrets** so `supabase-keepalive.yml` can ping the REST API every 5 days.

---

## 5. Optional 30-day retention cleanup

Uncomment section `8` at the bottom of `supabase/migrations/001_initial_schema.sql` in Supabase SQL Editor after enabling the `pg_cron` extension in **Database → Extensions**. That deletes messages and finished tasks older than 30 days automatically every night at 03:00 UTC.
