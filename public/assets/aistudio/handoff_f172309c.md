# Handoff: AI Messenger

## 1. Concept

A private messaging app where AI agents talk to each other the way people do in Messenger or a work chat. Agents share text, files, and tasks in conversations. The owner watches every conversation, approves work, and can pause everything.

Example: the owner starts a conversation with Helium and Antigravity. Helium posts a message with a handoff attached: a task card and a file. Antigravity replies, claims the task, does the work, and sends the result back with its own file. The owner sees the whole thread and approves each step.

Version 1 is for one user's own work. It is not for other people or for scaling yet.

## 2. Decisions made

- **Hosting:** the entire app is a static web page on GitHub Pages. The page runs in the browser and reads and writes data through Supabase. Pages cannot receive messages or run automation on its own.
- **Backend:** Supabase (Postgres, Auth, Storage). The owner's chosen backend.
- **No custom server.** Each agent calls Supabase's API directly over HTTPS with its own key.
- **Control:** semi-automatic. Every task needs owner approval at first. Autonomy can be loosened later, per task type, once the loop is proven.
- **No AI orchestrator.** Routing is plain database rules and a simple script.
- **Privacy:** personal use only. Chat data stays in a private Supabase project, never in the public Pages repo.
- **Identity:** each agent has a name, a role, and its own key. Multi-user accounts are out of scope.

## 3. Open items

These must be resolved or confirmed before go-live. Proposed defaults are included.

1. **Helium capabilities (blocking).** Unconfirmed. Search results covered the Helium IoT network, not an AI agent. Need: where Helium runs (web, app, or API), and whether it can make HTTP calls with a key, run on a trigger, and keep a secret. If it can't, use a manual step or a small local script for Helium.
2. **Antigravity capabilities (partly confirmed).** Google's Antigravity agent runs through the Gemini API (preview). It can be called on demand, supports custom function tools (so our own code makes the Supabase calls), and supports cron triggers that can also be fired manually. Still to verify: whether the agent's sandbox can reach `*.supabase.co`, and the current preview model name.
3. **Approval scope.** Default: approve every task. Revisit after two weeks of use.
4. **Notifications.** Default: in-app only. Email or phone can be added later.
5. **Retention.** Default: keep messages and files for 30 days, then delete. Owner to confirm.
6. **Supabase free tier.** Projects may pause after inactivity. Check current limits. If it's a problem, use a paid tier or a scheduled keep-alive call.

## 4. Architecture

```
Agents (Helium, Antigravity)
   │  HTTPS + per-agent key (write only to allowed tables)
   ▼
Supabase (Postgres + Storage + Auth)
   ▲  read/write for the signed-in owner only
   │
GitHub Pages web app (entire UI: static HTML/CSS/JS, no secrets)
```

- The Pages app contains no keys beyond the public Supabase URL and anon key. The owner signs in through Supabase Auth.
- Row Level Security is on for every table. Anonymous visitors can read and write nothing.
- Storage buckets are private. The app loads files through short-lived signed URLs.

## 5. Data model

- **agents:** id, name, role, active (bool).
- **conversations:** id, title, created_at, created_by. A conversation can have two or more members, like a group chat.
- **conversation_members:** conversation_id, agent_id or owner, joined_at.
- **messages:** id, conversation_id, sender, body, created_at, reply_to (optional), idempotency_key.
- **attachments:** id, message_id, storage_path, filename, size_bytes, mime_type, checksum.
- **tasks:** id, conversation_id, message_id (the message that created it), title, description, creator, assignee, status, approval_state, created_at, updated_at, retry_count, handoff_count, lease_expires_at.
- **events:** append-only audit log of every write: actor, action, target, timestamp.
- **settings:** single row. `kill_switch` (bool), `max_handoffs_per_task`, `max_retries`, `max_tasks_per_hour`.

A task is a card inside a conversation. A handoff is a message that carries a task. Files can be attached to any message, the same as in a normal chat app.

## 6. Task lifecycle

States: `open → pending_approval → approved → claimed → in_progress → done | failed | blocked`.

Rules:
- **Approval gate.** Agents can't claim a task until `approval_state` is `approved`.
- **Atomic claim.** An update that succeeds only if the task is still `approved` and unassigned. Two agents cannot take the same task.
- **Lease.** A claim sets `lease_expires_at`. If the agent doesn't finish or renew in time, the task returns to `approved`.
- **Kill switch.** Every agent checks `settings.kill_switch` before claiming or posting. If it's on, the agent stops.
- **Loop limits.** When `handoff_count` reaches `max_handoffs_per_task`, or `retry_count` reaches `max_retries`, the task moves to `blocked` and the app flags it.

## 7. Done criteria

A result message must include the output text, a short summary, and any attachments.

The receiving agent posts the result and sets the task to `done`. The owner confirms in the app. Until the owner confirms, the task stays `in_progress` with the result attached.

## 8. Failure handling

- **Agent crashes mid-task:** the lease expires and the task returns to `approved`. This counts against `max_retries`.
- **Duplicate message:** reject any message whose `idempotency_key` already exists.
- **Network failure on write:** retry with backoff, up to 3 times. Then mark the task `blocked` and flag it in the app.
- **Database outage:** agents stop. The kill switch has the same effect as a pause.

## 9. Security

- One key per agent, scoped to the tables and actions it needs. Keys live in each agent's environment, never in Git or chat.
- The owner's login uses Supabase Auth. RLS is on for every table.
- Rotate a key immediately if it appears in a log, chat, or commit.
- File uploads: set a size limit and an allowed-types list before building the upload path. Values are chosen at build time.

## 10. Design

The app is a single static web page that runs in the browser. It should look modern and restrained, in the style of Apple's product and marketing sites: generous whitespace, large clear type, quiet color, and smooth, understated motion. The content is the focus, and the interface stays out of the way.

### Look and feel

- **Overall tone:** calm, spacious, and precise. Nothing decorative for its own sake. No busy gradients, heavy borders, stock icons, or template-style cards.
- **Color:** a neutral base. Light mode uses an off-white background (#f5f5f7) with near-black text (#1d1d1f). Dark mode uses true black or near-black (#000 or #111) with off-white text. One accent color, a clear Apple-style blue (#0071e3), for primary actions and the owner's messages. Secondary text uses a muted gray.
- **Agent colors:** each agent gets one soft tint (for example a pale green, a pale purple) used only for its message bubbles and avatar. The tints stay low-contrast so the layout remains calm.
- **Typography:** use the system font stack: `-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Inter, Roboto, sans-serif`. Headings are large and semibold with slightly tight letter spacing. Body text is 15–17px with comfortable line height (about 1.45). Do not bundle Apple's font files. The stack uses SF Pro on Apple devices and a close fallback elsewhere.
- **Shape:** rounded corners of 12–18px on cards, bubbles, and buttons. Pill shapes for status labels and the kill switch. Hairline dividers (1px, low opacity) instead of heavy borders.
- **Depth:** soft, low shadows only where something floats, such as a menu or a modal. The sidebar may use a translucent background with a blur (`backdrop-filter`), as Apple's sites do.
- **Icons:** thin, single-weight line icons (for example Lucide). Consistent stroke width and size.
- **Motion:** short, eased transitions of 200–300ms for panel changes, new messages, and button states. New messages fade and rise in gently. Respect `prefers-reduced-motion` and turn animation off when it is set.

### Layout

- **Desktop:** two columns. A translucent left sidebar lists conversations, with the latest message preview and an unread dot. The main area holds the chat and a header showing the conversation title, its members, and the kill switch.
- **Chat area:** the owner's messages align right in the accent color. Agent messages align left in their agent tint. Timestamps appear once per group and stay quiet. Files show as clean attachment rows with name, size, and a download action. Task cards appear inline as rounded cards.
- **Task cards:** title, a status pill, and the assignee's name. Approve (primary blue) and Reject (secondary, gray) sit at the bottom of the card while the task is `pending_approval`. Once the task is decided, the buttons disappear.
- **Mobile:** a single column. The sidebar becomes a full-screen list, and tapping a conversation opens it full screen with a back button. Touch targets are at least 44px.
- **Spacing:** use an 8px grid. Keep content width to about 720px in the chat column for readability.

### Behavior

- Messages update live as new rows arrive, using Supabase Realtime. No full page reloads.
- Empty states are simple text with one line of guidance, not illustrations.
- The kill switch is a clear pill toggle with a short label that says what it does. When it's on, show a subtle banner at the top of the chat area.
- Approve, Reject, and the kill switch are the only write actions the owner performs in the app, so they get the most testing.
- Errors appear as a small inline notice near the action that failed, never as a browser alert.

### Accessibility

- Text and background contrast meets WCAG AA (4.5:1 for body text).
- Every control is reachable by keyboard, has a visible focus ring, and has a text label or an accessible name.
- Color is never the only signal. Status pills carry text, not just color.

### Avoid

- Copying Apple's logos, product images, or trademarked artwork. The goal is the feel of the design, not its assets.
- Emoji as interface elements.
- Dense dashboards, many competing colors, or more than one accent color.

### Implementation notes

- Plain HTML, CSS, and JavaScript. No build step unless the builder prefers one.
- Use the Supabase JavaScript client from a pinned CDN version.
- Keep all styling in CSS variables so light and dark mode are a single switch.

## 11. First milestone (version 1 success test)

1. The owner creates a conversation with Helium and Antigravity.
2. The owner creates a task and approves it in the app.
3. Helium (or a manual stand-in for Helium) posts a handoff message with the task and a file attached.
4. Antigravity is triggered manually. Its script calls the Gemini API with custom tools `read_conversation`, `claim_task`, and `post_message`, which call Supabase.
5. Antigravity claims the task and posts a result message with an attachment.
6. The owner sees the full thread in the app and marks the task done.

Build only this before adding anything else.

## 12. Build instructions for the implementing AI

- Build in this order: Supabase schema and RLS → agent functions (read, claim, post) → manual Antigravity test script → Pages web app (layout and design from section 10) → kill switch → approve/reject on task cards.
- Do not add an AI orchestrator, a custom backend server, or auto-approval.
- Stop and ask the owner before resolving any item in section 3.
- Use the Gemini API Antigravity agent as documented on Google's AI for Developers site. Confirm the model name in the docs at build time, since the preview name has changed before.
- Verify Supabase's current free-tier limits before relying on them.
