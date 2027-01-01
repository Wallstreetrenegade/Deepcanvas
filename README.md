# Deep Canvas

Deep Canvas is a live, multi-tenant executive workspace built on a heavily customized JiuwenClaw foundation. It combines the Chappie AI assistant with CRM, team messaging, telephony, email/calendar, files, tasks, projects, meetings, automations, governance, and team administration.

Production: <https://deepcanvasai.dev>

The application is live but still being hardened for broader SaaS use. A screen is not complete merely because it renders: production features must use real backend state, enforce permissions and tenant boundaries on the server, persist across sessions, handle error and reconnect states, work responsively in light and dark themes, and have focused regression coverage.

## Start here

Read these documents in order before changing code or production:

1. [Current state and delivery plan](docs/DEEP_CANVAS_CURRENT_STATE.md) — newest source of truth for production state, users, incidents, deployments, risks, and priorities.
2. [Dated engineering handoff](docs/DEEP_CANVAS_ENGINEERING_HANDOFF_2026-12-31.md) — exact December 31 release state, local-only work, verification, rollback locations, and next steps.
3. [Developer and operations handoff](DEVELOPER_HANDOFF.md) — architecture, persistence, hosting, integrations, deployment, recovery, and troubleshooting.
4. [Commas Revenue Hub plan](docs/COMMAS_REVENUE_HUB_DEVELOPMENT_PLAN.md) — product decisions, phase gates, local implementation status, tests, and production block for the new Commas integration.

If documents conflict, use the current-state document first, then verify the code and production state read-only. Never infer that a local change, commit, remote push, database migration, or production deployment implies any of the others.

## Current verified snapshot

- Repository branch: `main`; `origin/main` includes the CRM/dialer release through `61a5e58`.
- Production workspace: one unified `Joshua + Justin` team with ten members. The old `Premium Products Online` workspace was transactionally merged and removed.
- Production CRM: 2,770 leads at the latest December 31 verification. Pipeline configuration deletion persistence and stale personal-view recovery are deployed. Historical column/pipeline catalog cleanup remains a controlled follow-up, not a completed migration.
- Phone: four managed RingCentral assignments belong to the unified team. Each extension retains separate ownership/authorization; actual caller-ID availability depends on a valid token for that extension.
- Team Messages: redesigned, backend-authorized collaboration workspace is deployed.
- Phone workspace: redesigned, viewport-safe, resizable dialer is deployed.
- Commas Revenue Hub: substantial local implementation exists, but it is uncommitted, not pushed, not migrated, and not deployed. Production enablement remains blocked until explicit approval and release gates are complete.

See the dated handoff for exact commits, tags, production assets, backups, tests, limitations, and pending work.

## Architecture

```text
Browser (React + TypeScript + Zustand)
              |
       HTTPS / WebSocket
              |
Caddy -> Python web/gateway/agent runtime
              |
     PostgreSQL + /var/lib/deepcanvas
              |
External providers (RingCentral, Google, QLabs,
Google Sheets, Aircall, Commas when enabled, etc.)
```

The current production runtime is under `jiuwenclaw/`. The `backend/` FastAPI tree is an unfinished migration track and is not the production entry point.

Important paths:

| Path | Responsibility |
|---|---|
| `jiuwenclaw/web/src/` | React/TypeScript application |
| `jiuwenclaw/web/src/components/FeatureWorkspace/` | CRM and feature workspaces |
| `jiuwenclaw/web/src/components/Dialer/` | Phone workspace and browser calling |
| `jiuwenclaw/web/src/components/TeamSettings/` | Team administration UI |
| `jiuwenclaw/web/src/stores/` | Frontend stores and safe display-state caching |
| `jiuwenclaw/app_web.py` | HTTP/static routes and integration callbacks |
| `jiuwenclaw/channel/web_channel.py` | Authenticated WebSocket RPC |
| `jiuwenclaw/auth.py` | Users, sessions, signup policy, settings |
| `jiuwenclaw/team_up.py` | Teams, roles, grants, team/private messaging |
| `jiuwenclaw/pi_agent/state.py` | Durable feature state and CRM/Kanban merge rules |
| `jiuwenclaw/communications.py` | RingCentral, Aircall, call state and audit |
| `jiuwenclaw/google_calendar.py` | Google OAuth, calendar, Gmail capabilities |
| `jiuwenclaw/google_sheets_sync.py` | Google Sheets CRM import |
| `jiuwenclaw/qlabs_buyers_sync.py` | QLabs confirmed-buyer import |
| `jiuwenclaw/commas.py` | Local-only Commas service implementation |
| `deploy/` | Compose, environment template, migrations, timers, backups |
| `tests/unit_tests/` | Focused backend regression tests |

## Tenancy and security invariants

- Resolve identity from the authenticated session and authorize the selected workspace on the backend.
- Scope CRM, files, tasks, integrations, settings, chat, memory, credentials, and audit data correctly; never trust a client-supplied team ID or browser storage alone.
- Keep personal model keys, OAuth credentials, assistant memory, and user settings user-scoped unless a resource explicitly has team ownership.
- Keep provider secrets encrypted server-side and out of frontend state, logs, documentation, screenshots, prompts, and Git.
- Require role checks, confirmations, idempotency, and safe audit records for consequential actions.
- Use explicit target workspace IDs for imports and migrations.
- Test owner/admin/member behavior and an unauthorized workspace for shared-feature changes.
- Never use fake production records or seed a connected state that has not been verified with the provider.

## Local development

Requirements: Python 3.11–3.13, Node.js/npm, and PostgreSQL for production-equivalent database work.

Frontend:

```powershell
cd jiuwenclaw/web
npm.cmd ci
npm.cmd run build
npm.cmd run dev
```

Focused backend tests:

```powershell
cd ../..
.\.venv\Scripts\python.exe -m pytest -q <relevant-test-files>
```

Before handing off a change:

```powershell
cd jiuwenclaw/web
npm.cmd run build
cd ../..
.\.venv\Scripts\python.exe -m pytest -q <relevant-test-files>
git diff --check
git status --short
```

The package currently defines `npm run lint`, but no ESLint configuration is checked in, so lint does not run successfully. Treat that as tooling debt; do not report lint as passing until a reviewed configuration is added. The production build also reports the existing large-bundle warning.

## Production and releases

Production runs on a Hostinger VPS using Caddy, `deepcanvas-app`, PostgreSQL 17 in `deepcanvas-db`, and persistent runtime data under `/var/lib/deepcanvas`. The server application tree is not a clean Git checkout and currently uses selective bind-mounted frontend/source artifacts. Read the operations handoff before deploying.

No code change authorizes a production action by itself. Before production work:

1. Identify the exact commit/artifact and migration set.
2. Back up PostgreSQL, runtime data, deployed source/frontend, and the environment file.
3. Verify the backup and write rollback steps before mutation.
4. Run focused tests and a production build.
5. Deploy only the intended services/files.
6. Wait for healthy status and inspect logs.
7. Smoke-test the real workflow and backend isolation.
8. Record separately: local changes, commit, remote push, migration, deployment, assets, health, tests, and remaining risks.

Do not rely on the current production copy of `deploy/backup.sh` until its CRLF damage is repaired and a restore drill passes. Never overwrite the live database to test a restore.

## Product areas

- Chappie chat, session history, durable per-user memory, governed tools, and activity audit.
- Team CRM with imports, notes, pipeline configuration, views, calling, and lead actions.
- Team and private messaging with attachments, preferences, read state, and meeting/phone handoffs.
- RingCentral/Aircall calling, managed caller IDs, local authenticated call history, transfer, disposition, and power dialing.
- Google Calendar/Gmail connection and action surfaces.
- Kanban, tasks, Project Flow, Lead Generation, Storage, Video Meeting, and Remote Support.
- Team settings, roles, invitations, feature grants, connections, skills, Soul, models/API keys, and workspace settings.
- Gated Commas Revenue Hub development for commerce synchronization, analytics, CRM promotion, Deal Desk, and future Chappie tools.

Some marketplace entries are catalog surfaces rather than completed adapters. The UI and documentation must distinguish unavailable, available, configured, connected, expired, and reconnect-required states honestly.

## Upstream foundation

Deep Canvas originated from the Apache-2.0 JiuwenClaw project. Upstream reference documentation remains under `docs/en/`, but it is not authoritative for Deep Canvas production architecture, branding, tenancy, or deployment.

See [LICENSE](LICENSE) for licensing information.
