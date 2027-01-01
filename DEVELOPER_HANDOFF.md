# Deep Canvas Developer and Operations Handoff

> **December 31, 2026 update:** production now has one unified `Joshua + Justin` workspace with ten members. Also read [Deep Canvas Project Onboarding, Current State, and Delivery Plan](docs/DEEP_CANVAS_CURRENT_STATE.md) for the verified status and the [December 31 engineering handoff](docs/DEEP_CANVAS_ENGINEERING_HANDOFF_2026-12-31.md) for the exact deployed/local boundary, release evidence, rollback anchors, and continuation steps. Where older information conflicts, the current-state document takes precedence.

Last verified: **December 31, 2026 (America/Chicago)**

Latest deployed application release baseline: **`636c2b7` — add per-calendar view filters**

Production application: **https://deepcanvasai.dev**

This document is the primary handoff for engineers and coding agents working on Deep Canvas. Read it completely before changing production. The product is a customized, multi-tenant business workspace built from the JiuwenClaw codebase. The current product name is **Deep Canvas**, and its permanent assistant name is **Chappie**.

> Security rule: this file intentionally contains no passwords, API keys, admin PINs, OAuth tokens, database passwords, or encryption keys. Production secrets live only in the server's untracked `/opt/deepcanvas/app/deploy/.env.production`. Never copy that file into Git, logs, tickets, chat, or documentation.

## 1. Current status at handoff

- `main` matches `origin/main` through `61a5e58`; release tags `crm-dialer-20261231-1` and `crm-dialer-20261231-2` identify the December 31 phone releases.
- The working tree is intentionally dirty with local Commas implementation, its plan/tests/migration/timer files, the team-merge migration, and related Team/feature UI changes. Preserve these files; they are not production evidence.
- The React/TypeScript production build passes. `npm run lint` does not currently run because the repository has ESLint dependencies/script but no checked-in configuration.
- Production is hosted on a Hostinger VPS, runs Docker Compose behind Caddy, and uses PostgreSQL 17 plus `/var/lib/deepcanvas` runtime data.
- One ten-member `Joshua + Justin` production workspace is active. Multi-tenant authorization remains mandatory for every future/test workspace.
- The production CRM contained 2,770 leads at final verification. Pipeline configuration deletion durability and stale personal-view recovery are deployed.
- Team Messages and the viewport-safe, resizable phone workspace are deployed. Production health and public health checks passed.
- Four managed RingCentral assignments exist. Availability is token/extension specific; the final Terry smoke check found his expected line and three usable caller IDs, not proof that all four authorizations were active.
- Google Sheets synchronization succeeds. QLabs still receives the pre-existing upstream `401 Unauthorized` and requires provider credential repair.
- Commas Revenue Hub is local only: no Commas commit, remote push, production migration, configuration, webhook, or deployment exists.
- Exact release evidence and next work are in `docs/DEEP_CANVAS_ENGINEERING_HANDOFF_2026-12-31.md`.

## 2. Product scope

Deep Canvas currently provides:

- Chappie AI chat with per-user sessions and history.
- Durable per-user memory and session summaries.
- Built-in tools with server-side governance and audit records.
- Team-shared CRM data with tenant isolation.
- Automatic CRM imports from Google Sheets and QLabs.
- Kanban boards, tasks, appointments, and calendar views.
- Google Calendar and Google Workspace integration surfaces.
- Storage, folders, notes, uploads, and external storage connection surfaces.
- RingCentral calling/SMS integration and browser-phone support.
- Aircall integration support.
- Video Meeting and Remote Support workspaces.
- Project Flow, Lead Gen, Team Up, notifications, daily briefings, and task panels.
- Light and dark themes with custom Deep Canvas page designs.

Legacy Jiuwen/Larry/Social Station/Creative Studio/App Builder code and large CE.SDK assets were intentionally removed from the Deep Canvas baseline. Do not restore them unless product ownership explicitly asks for them.

## 3. Repository layout

Important paths:

| Path | Purpose |
|---|---|
| `jiuwenclaw/web/src/` | React/TypeScript frontend |
| `jiuwenclaw/web/src/App.tsx` | Main application shell, navigation, authentication flow |
| `jiuwenclaw/web/src/components/FeatureWorkspace/` | CRM, Kanban, Calendar, Storage, Meeting, Lead Gen, Project Flow pages |
| `jiuwenclaw/web/src/components/Dialer/` | Calling UI, RingCentral/Aircall/browser-phone logic |
| `jiuwenclaw/web/src/components/AgentSettings/` | Chappie settings, model/API, connections, skills and Soul UI |
| `jiuwenclaw/web/src/components/SessionSidebar/` | History tab, new chat, rename, favorite, delete |
| `jiuwenclaw/web/src/components/PersonalTasksPanel/` | Tasks/My Tasks and notes panel |
| `jiuwenclaw/web/src/stores/` | Zustand client state and persistence/mirroring |
| `jiuwenclaw/app_web.py` | HTTP/static server and OAuth callback routes |
| `jiuwenclaw/app_gateway.py` | Gateway startup and agent request flow |
| `jiuwenclaw/channel/web_channel.py` | Authenticated WebSocket RPC channel |
| `jiuwenclaw/auth.py` | Users, sessions, settings, signup policy and user workspace bootstrap |
| `jiuwenclaw/database.py` | PostgreSQL/SQLite connection compatibility layer |
| `jiuwenclaw/team_up.py` | Teams, memberships, grants, team chat and shared feature scopes |
| `jiuwenclaw/pi_agent/state.py` | Durable feature state, merge rules, team-scoped CRM/Kanban state |
| `jiuwenclaw/communications.py` | RingCentral, Aircall, calls, presence and call audit logic |
| `jiuwenclaw/google_calendar.py` | Google OAuth, calendar/email capabilities, scheduling and audit |
| `jiuwenclaw/google_sheets_sync.py` | Unified-team Google Sheets CRM importer |
| `jiuwenclaw/qlabs_buyers_sync.py` | Unified-team QLabs confirmed-buyers importer |
| `jiuwenclaw/commas.py` | Local-only Commas service, synchronization, webhooks and CRM promotion |
| `jiuwenclaw/commas_reconcile.py` | Local-only Commas reconciliation entry point |
| `jiuwenclaw/slim_chat.py` | Chat sessions, messages, favorites, titles and daily briefings |
| `jiuwenclaw/agent_memory.py` | Durable user memory and session summaries |
| `jiuwenclaw/agent_governance.py` | Tool authorization and audit boundaries |
| `jiuwenclaw/safe_browser.py` | Restricted browser/internet tooling |
| `backend/` | In-progress slim FastAPI backend migration; not the current production entrypoint |
| `deploy/` | Compose, Caddy, environment template, systemd units, migrations and backup scripts |
| `docker/Dockerfile.render` | Current full application image build |
| `tests/unit_tests/` | Deep Canvas and inherited unit tests |

## 4. Local development

Requirements:

- Python 3.11–3.13. The checked-in virtual environment used during handoff runs Python 3.12.
- Node.js and npm.
- PostgreSQL for production-equivalent testing; SQLite compatibility is retained for some local tests.
- Chromium dependencies if browser tools are exercised.

Frontend:

```powershell
cd jiuwenclaw/web
npm.cmd ci
npm.cmd run build
npm.cmd run dev
```

Backend tests used for the baseline:

```powershell
.\.venv\Scripts\python.exe -m pytest -q `
  tests/unit_tests/test_auth_signup_policy.py `
  tests/unit_tests/test_team_up.py `
  tests/unit_tests/test_agent_governance.py `
  tests/unit_tests/test_agent_memory.py `
  tests/unit_tests/test_agent_model_config_isolation.py `
  tests/unit_tests/test_calendar_assistant.py `
  tests/unit_tests/test_crm_called_badge.py `
  tests/unit_tests/test_google_email_actions.py `
  tests/unit_tests/test_ringcentral_company_isolation.py `
  tests/unit_tests/test_slim_credential_crypto.py
```

If PowerShell blocks `npm.ps1`, use `npm.cmd`, as shown above.

Before any commit:

```powershell
npm.cmd run build
.\.venv\Scripts\python.exe -m pytest -q <relevant tests>
git diff --check
git status --short
```

## 5. Production hosting

Current production host:

| Item | Value |
|---|---|
| Public domain | `deepcanvasai.dev` |
| VPS IPv4 | `179.66.130.4` |
| Hostname | `srv2121712` |
| SSH user | `root` |
| Local SSH key path | `%USERPROFILE%\.ssh\deepcanvas_hostinger_ed25519` |
| Application root | `/opt/deepcanvas/app` |
| Compose file | `/opt/deepcanvas/app/deploy/compose.hostinger.yaml` |
| Production environment | `/opt/deepcanvas/app/deploy/.env.production` |
| Persistent application data | `/var/lib/deepcanvas` |
| Backups | `/var/backups/deepcanvas` plus task-specific backups under `/var/backups` |

Connection example:

```powershell
$key = Join-Path $env:USERPROFILE '.ssh\deepcanvas_hostinger_ed25519'
ssh -i $key -o BatchMode=yes root@179.66.130.4
```

The older `deepcanvas.app` domain currently resolves to `187.7.24.208`. It is a separate older server and is not accessible using the current Hostinger SSH key. Do not assume that server shares the production database or runtime.

## 6. Production services

Docker Compose project: `deepcanvas`

| Container | Image | Purpose |
|---|---|---|
| `deepcanvas-app` | `deepcanvas-office:latest` | Python app, HTTP server, WebSocket gateway, agent runtime |
| `deepcanvas-db` | `postgres:17-alpine` | Private PostgreSQL database |
| `deepcanvas-caddy` | `caddy:2.10.2-alpine` | HTTPS termination and reverse proxy |

Network exposure:

- Caddy exposes TCP 80/443 and UDP 443.
- The app listens on container port 10000 and is not published directly.
- PostgreSQL is private to the Compose network.
- The internal web gateway uses `127.0.0.1:19000/ws` inside the app container.
- The internal agent WebSocket server uses port 18092 inside the app container.

Useful checks:

```sh
cd /opt/deepcanvas/app/deploy
docker compose --env-file .env.production -f compose.hostinger.yaml ps
docker inspect --format='{{.State.Health.Status}}' deepcanvas-app
docker logs --since 20m --tail 300 deepcanvas-app
docker logs --since 20m --tail 200 deepcanvas-caddy
curl -fsS https://deepcanvasai.dev/health
```

## 7. Important deployment caveat: live files versus image files

The production Compose file bind-mounts the deployed frontend into three locations because different runtime modes may resolve the static directory differently:

```text
../jiuwenclaw/web/dist -> /usr/local/lib/python3.11/site-packages/jiuwenclaw/web/dist
../jiuwenclaw/web/dist -> /app/jiuwenclaw/web/dist
../jiuwenclaw/web/dist -> /app/build/lib/jiuwenclaw/web/dist
```

It also bind-mounts:

```text
../jiuwenclaw/communications.py -> /app/jiuwenclaw/communications.py
```

These mounts were added after a container recreation silently restored stale JiuwenClaw browser assets and caused endless “Loading config” behavior. Do not remove these mounts until the image/release process is consolidated and verified.

At handoff, `/opt/deepcanvas/app` on the server is **not a Git checkout**. Production has historically been updated by copying selected source/build files and recreating the container. A new maintainer should migrate it to a clean tagged checkout or artifact-based release process, but only after taking a backup and comparing the server tree, mounted files, and public assets with the intended release commit. The latest CRM/dialer baseline is `61a5e58`; other selectively deployed files may come from their own recorded releases.

Never run `git reset --hard`, delete `/var/lib/deepcanvas`, or remove Docker volumes as part of deployment.

## 8. Safe deployment procedure

1. Confirm local build and relevant tests pass.
2. Commit and tag the release.
3. Create database and runtime backups.
4. Synchronize the complete committed source to the server; do not copy only a random subset unless performing a documented emergency patch.
5. Validate the environment and Compose configuration.
6. Build the image.
7. Recreate only the app service unless the database or proxy configuration changed.
8. Wait for `healthy`.
9. Run smoke tests with owner/admin/member accounts and a separate unauthorized test workspace where relevant.

Commands after the server source is safely synchronized:

```sh
cd /opt/deepcanvas/app/deploy
./validate-env.sh
./backup.sh
docker compose --env-file .env.production -f compose.hostinger.yaml config --quiet
docker compose --env-file .env.production -f compose.hostinger.yaml build app
docker compose --env-file .env.production -f compose.hostinger.yaml up -d --no-deps --force-recreate app
docker inspect --format='{{.State.Health.Status}}' deepcanvas-app
docker logs --since 10m --tail 300 deepcanvas-app
```

After any frontend release, verify the public HTML references the new asset names:

```sh
curl -fsS https://deepcanvasai.dev/ | sed -n '7,14p'
```

## 9. Database and persistence

Production uses PostgreSQL 17. The application compatibility layer is in `jiuwenclaw/database.py`.

Key tables currently include:

- Identity: `users`, `sessions`, `user_settings`, `login_attempts`.
- Teams: `teams`, `team_members`, `team_feature_grants`, `team_invites`, `team_messages`, `direct_messages`.
- Shared features: `feature_state`, `task_audit_log`.
- Chat/memory: `deepcanvas_chat_sessions`, `deepcanvas_chat_messages`, `deepcanvas_chat_favorites`, `deepcanvas_daily_briefings`, `deepcanvas_memory_items`, `deepcanvas_session_memory`.
- Communications: `communications_accounts`, `communications_calls`, `communications_presence`, `communications_subscribers`, `ringcentral_connections`, `ringcentral_oauth_states`, `aircall_connections`.
- Google: `google_calendar_connections`, `google_calendar_oauth_states`, `google_calendar_audit`, `google_calendar_change_confirmations`, `google_workspace_capabilities`, `google_email_send_confirmations`.
- Agent controls: `agent_tool_audit`.

The December 9 counts of 6 chat sessions, 18 stored chat messages, and 0 extracted durable-memory records are historical baseline figures, not current production counts. Do not use them for incident decisions. A zero memory count is not automatically a schema failure; extraction depends on successful model runs and eligible content.

Team messaging also uses `chat_conversation_preferences`, `team_message_attachments`, and `direct_message_attachments`. The local-only Commas migration adds dedicated `commas_*` connection, sync, webhook, people, product, transaction, subscription, CRM-link, preview, and audit tables; none has been applied in production.

Runtime files under `/var/lib/deepcanvas` include user/team feature scopes, generated workspace content, storage files and application runtime data. PostgreSQL alone is not a complete backup.

## 10. Teams, memberships and isolation

There is one active production workspace. On December 29, 2026, `Premium Products Online` was merged transactionally into `Joshua + Justin` and the source workspace was removed. Future or test workspaces must remain isolated on the backend.

### Unified production workspace

Database team:

```text
Name: Joshua + Justin
ID: team_cf4af23849f84ec5bcae880ee8d1dcc4
Owner: joshua@digitalarkitects.com
```

Members:

- Joshua — owner
- Chris Holmgren — admin
- Justin — member
- Joel Sechrist — member
- Joshua Support — member
- Mai Templo — member
- Rob Stahura — member
- Terry Austin — member
- Travis Ballard — member
- Von Peterman — member

Team feature grants: `crm`, `kanban`, `lead_gen`, `project_flow`, `storage`, `video_meeting`.

Automatic CRM sources: Google Sheets and QLabs **confirmed buyers only**. Do not import QLabs opt-in leads. The retired Premium team ID must not be restored or used as an import target.

### Isolation implementation

- `team_up.py` owns memberships and feature grants.
- Shared feature state resolves to a team scope under `/var/lib/deepcanvas/teams/<team-id>/pi_agent`.
- `pi_agent/state.py` enforces merge and persistence rules.
- Integration connection ownership must resolve by authenticated user and company membership.
- RingCentral sharing is constrained to the unified production team allowlist. See `test_ringcentral_company_isolation.py`.
- Model credentials and memory are user-scoped. See `test_agent_model_config_isolation.py` and `test_agent_memory.py`.
- Never use display name, browser storage or a client-provided team ID as the sole authorization decision.

Whenever team behavior changes, test owner/admin/member accounts plus an unauthorized test workspace in separate browser profiles.

## 11. Automatic CRM imports

### Google Sheets importer

Files:

- `jiuwenclaw/google_sheets_sync.py`
- `deploy/deepcanvas-sheets-sync.service`
- `deploy/deepcanvas-sheets-sync.timer`

Environment variables:

- `GOOGLE_SHEETS_LEADS_CSV_URL`
- `GOOGLE_SHEETS_CRM_TEAM_ID`

The timer runs every 60 seconds and targets the unified production team.

### QLabs confirmed-buyers importer

Files:

- `jiuwenclaw/qlabs_buyers_sync.py`
- `deploy/deepcanvas-qlabs-buyers-sync.service`
- `deploy/deepcanvas-qlabs-buyers-sync.timer`

Environment variables:

- `QLABS_BASE_URL`
- `QLABS_ADMIN_PIN`
- `QLABS_CRM_TEAM_ID`
- `QLABS_CRM_LEAD_NAME=Money Labs`

The timer runs every 60 seconds. The importer intentionally fetches confirmed buyers and must never query or merge the ordinary QLabs leads feed.

Operations:

```sh
systemctl status deepcanvas-sheets-sync.timer
systemctl status deepcanvas-qlabs-buyers-sync.timer
journalctl -u deepcanvas-sheets-sync.service --since '30 minutes ago' --no-pager
journalctl -u deepcanvas-qlabs-buyers-sync.service --since '30 minutes ago' --no-pager
docker exec deepcanvas-app python -m jiuwenclaw.google_sheets_sync
docker exec deepcanvas-app python -m jiuwenclaw.qlabs_buyers_sync
```

The importer must be idempotent. It must preserve user edits, stages and called status when the upstream record already exists. Never solve missing leads by replacing the unified CRM snapshot.

## 12. RingCentral status and phone assignments

Desired phone assignment:

| Workspace | User/seat | Extension | Primary number |
|---|---|---:|---|
| Joshua + Justin | Justin | 101 | `(512) 430-1235` |
| Joshua + Justin | Joshua | 104 | `(512) 559-6335` |
| Joshua + Justin | Terry | 102 | `(512) 500-2785` |
| Joshua + Justin | Joel | 103 | `(512) 541-4073` |

Each user/extension should authorize separately. Do not replace distinct extension ownership with one global RingCentral user ID.

Current verified state:

- All four assignment rows are in the unified workspace and correspond to distinct intended extension owners.
- Terry's extension 102 token was expired during the December 31 investigation; the normal refresh path renewed it and his expected `(512) 500-2785` line became available.
- The final Terry production check resolved all 2,770 CRM leads and three usable caller IDs. Do not convert that three-line observation into four-line success; check each authorization separately.
- The earlier Justin/Joshua duplicate-extension row cleanup is complete. Older instructions to remove Joshua's duplicate row are obsolete.
- A managed assignment is not a usable connection. An expired, revoked, missing, or wrong-extension token must be repaired through the correct user's reconnect flow without deleting the assignment.

Required follow-up:

1. Verify each of extensions 101–104 maps to one unique immutable RingCentral extension ID and valid authorization.
2. Test caller-ID retrieval and WebPhone provisioning for each line.
3. Place one outbound and receive/reject one inbound call per line, starting with one browser tab and one endpoint.
4. Confirm dispositions and authenticated call audit records.
5. Review queues, forwarding, ringing order, availability, recording policy, and caller presentation in RingCentral administration.

The callback route is implemented in `jiuwenclaw/app_web.py`. OAuth state/token handling and WebPhone/RingOut behavior are in `jiuwenclaw/communications.py`.

Token encryption warning: never change `RINGCENTRAL_TOKEN_ENCRYPTION_KEY` while connections exist. A changed key makes stored tokens undecryptable. The backend now fails closed, removes only an unusable authorization and requests reconnection instead of producing a generic handler crash.

## 13. Google Calendar, email and scheduling

OAuth callback:

```text
https://deepcanvasai.dev/integrations/google-calendar/callback
```

The scheduling assistant supports availability, conflict checks, slot suggestions, create/reschedule/cancel flows, attendees, notes and audit records. Destructive calendar changes require user confirmation.

Important environment keys:

- `GOOGLE_CALENDAR_CLIENT_ID`
- `GOOGLE_CALENDAR_CLIENT_SECRET`
- `GOOGLE_CALENDAR_REDIRECT_URI`
- `GOOGLE_CALENDAR_TOKEN_ENCRYPTION_KEY`
- `GOOGLE_TEAM_SHARED_CALENDARS_JSON` — Compose-safe, single-quoted JSON mapping exact team IDs to approved calendar-account emails. This shares Calendar capability only; it must never make another user's Gmail grant available.

Never expose Google refresh tokens to the browser. Email sending and destructive calendar actions must remain confirmation-gated and user-scoped.

January 1, 2027 production state: release `team-calendar-20270101-2` is active. All ten unified-workspace members resolve the permanent `support@kairostechnologylabs.com` calendar and cannot remove it individually; an outside workspace is denied and the cross-user Gmail leakage check returned zero. `support@theaielite.com` is configured but has zero OAuth grants, so it will not appear until an owner authorizes that account once. Backup and rollback assets are under `/var/backups/deepcanvas/team-calendar-20270101T161339Z`, with the prior image retained as `deepcanvas-office:pre-team-calendar-20270101T161339Z`.

The follow-up release `calendar-views-20270101-1` is also active. Users can show All calendars, Deep Canvas-only items, or one authorized Google calendar; the last choice is browser-persisted per authenticated user and invalid disconnected selections fall back safely. Public assets are `index-0P75Wnap.js` and `index-W2PTbgzI.css`. The frontend-only rollback bundle is `/var/backups/deepcanvas/calendar-views-20270101T164345Z`; restoring its `deployed-frontend.tar.gz` does not require a database rollback.

## 14. Chappie chat, history and memory

- The assistant name is permanently **Chappie** for every user.
- User-editable agent naming from the old Jiuwen/J-Claw personality system should not be reintroduced.
- Session history supports new chat, rename, favorite, delete and favorites-first display.
- Chat sessions and messages are stored in PostgreSQL.
- Durable memory is per user and must never cross company/user boundaries.
- Daily briefings should remind a signed-in user of today's appointments and due tasks.
- The main task panel must use the same underlying Kanban task data rather than a separate task universe.
- Notes created through the task panel are stored through the storage system.

Relevant files:

- `jiuwenclaw/slim_chat.py`
- `jiuwenclaw/agent_memory.py`
- `jiuwenclaw/web/src/components/SessionSidebar/`
- `jiuwenclaw/web/src/components/ChatPanel/`
- `jiuwenclaw/web/src/components/PersonalTasksPanel/`
- `jiuwenclaw/web/src/stores/chatStore.ts`
- `jiuwenclaw/web/src/stores/sessionStore.ts`

## 15. Calling and CRM invariants

These are product invariants, not optional styling:

- Opening a lead must never place or end a call automatically.
- A normal CRM Call click prepares the dialer; the user deliberately starts the call.
- Navigating, rerendering or unmounting must not unexpectedly terminate a valid active call.
- A lead's pink `NEW` badge must disappear after the first call attempt.
- Once cleared, an upstream sync must not resurrect the `NEW` badge.
- Calls and dispositions must be audited against the authenticated user.
- Provider tokens and caller IDs must not cross company boundaries.

Tests:

- `tests/unit_tests/test_crm_called_badge.py`
- `tests/unit_tests/test_ringcentral_company_isolation.py`

## 16. Styling and UI expectations

The product has custom light and dark visual systems. Preserve layout dimensions when switching themes; only colors, surfaces, borders and shadows should change unless a responsive breakpoint requires otherwise.

Major themed pages:

- Chat
- CRM
- Kanban and Calendar
- Storage
- Video Meeting and Remote Support
- Shared left navigation and top header

Reference screenshots used during development are not all committed. Existing CSS is the authoritative implementation. Before changing shared selectors, test every major page in both themes and at common desktop widths.

The deployed UI build after the December 31 dialer viewport hotfix referenced:

```text
assets/index-59dXtk6H.js
assets/index-ChYppb3N.css
```

Asset hashes will change on the next build; these names are included only to identify the handoff deployment.

The phone window defaults to approximately `52rem × 44rem`, is bounded to the browser viewport, uses desktop `resize: both`, leaves the surrounding workspace clickable, retains fullscreen, and switches to a mobile full-viewport layout where manual resize is disabled. The implementation is in `jiuwenclaw/web/src/components/Dialer/index.tsx` and `style.css`.

## 17. Backups and recovery

`deploy/backup.sh` is intended to create:

- A runtime archive from `/var/lib/deepcanvas`, excluding logs.
- A compressed PostgreSQL dump.
- Fourteen-day local retention.

As of December 29, the production copy has CRLF line-ending damage and does not produce a trustworthy backup. Repair and restore-test it before relying on it or `deepcanvas-backup.timer`. Confirm off-server/Hostinger snapshots as well; a local backup on the same disk is not sufficient disaster recovery.

Before a risky change:

```sh
mkdir -p /var/backups/deepcanvas/<task-and-timestamp>
docker exec deepcanvas-db pg_dump -U deepcanvas -d deepcanvas -Fc -f /tmp/deepcanvas.dump
docker cp deepcanvas-db:/tmp/deepcanvas.dump /var/backups/deepcanvas/<task-and-timestamp>/deepcanvas.dump
docker exec -i deepcanvas-db pg_restore -l < /var/backups/deepcanvas/<task-and-timestamp>/deepcanvas.dump
tar -C /var/lib/deepcanvas -czf /var/backups/deepcanvas/<task-and-timestamp>/runtime.tar.gz .jiuwenclaw
cp /opt/deepcanvas/app/deploy/.env.production /var/backups/deepcanvas/<task-and-timestamp>/env.production
sha256sum /var/backups/deepcanvas/<task-and-timestamp>/*
```

Restore testing should be performed on a separate database/container. Never test restore procedures by overwriting production.

## 18. Pending product work

### Highest-priority pending CRM work

The pipeline deletion bug is fixed and deployed in `ae835fb`; a production synthetic merge confirmed a deleted stage remained absent. Production still contained 108 columns and 31 stage options at verification, so the requested cleanup is not complete.

The approved CRM column catalog named by product ownership is: Name, Lead Name, Company, Email, Phone, Address, Stage, Created Time, Owner, Source, Score, OPM, Sale Value, Next Action, and Last Contact. Treat this as the target catalog, not permission to blindly delete stored values. Before cleanup:

1. Back up PostgreSQL, runtime feature state, deployed source/frontend, and environment.
2. Inventory every persisted column key, usage count, non-empty value count, view dependency, import mapping, and agent/tool reference.
3. Separate display configuration deletion from customer-field deletion.
4. Preserve all lead data and user edits; obtain explicit approval for any destructive data removal.
5. Test two authorized members, refresh/logout/login, stale clients, and an unauthorized workspace.
6. Keep the deployed configuration timestamp/authoritative-merge regression passing.

Likely files: `jiuwenclaw/pi_agent/state.py`, `CrmWorkspace.tsx/.css`, `crmStore.ts`, importer mappings, and `tests/unit_tests/test_crm_configuration_merge.py`.

### RingCentral

Complete distinct authorization and real-call verification for all four extensions as described in section 12. Do not remove a managed assignment merely because its token needs refresh/reconnect.

### Commas Revenue Hub

The local working tree contains the feature shell, encrypted team/environment API-key connections, provider reads, normalized read models, reconciliation, signed webhooks, single-person CRM promotion, frontend workspace/store, additive migration, timer templates, and focused tests. It is intentionally not committed, pushed, migrated, or deployed.

Before continuing, read `docs/COMMAS_REVENUE_HUB_DEVELOPMENT_PLAN.md` and the dated handoff. Immediate remaining Phase 4 work is production-equivalent PostgreSQL transaction proof, bulk promotion with per-record outcomes, and a tenant-safe open-in-CRM action. Do not enable the feature or configure real credentials without explicit approval.

### Release engineering

- Convert `/opt/deepcanvas/app` into a reproducible tagged checkout or immutable artifact deployment.
- Remove emergency bind mounts only after the image reliably contains and serves the current build.
- Add automated post-deploy smoke tests.
- Add CI for frontend build and the focused test suite.

### Slim backend migration

The `backend/` FastAPI service is a migration track, not current production. Read:

- `docs/SLIM_BACKEND_MIGRATION.md`
- `docs/SLIM_BASELINE_2026-12-01.md`
- `docs/SLIM_MIGRATION_CHECKLIST.md`

Do not switch production to it until feature parity, data migration, authentication, WebSocket behavior and rollback are verified.

## 19. Environment variable inventory

See `deploy/.env.production.example` for the non-secret template. Major groups:

- Host/database: `DOMAIN`, `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`.
- Authentication: `DEEPCANVAS_REQUIRE_WEB_AUTH`, `DEEPCANVAS_ALLOW_SIGNUPS`, admin/session settings.
- Chappie default model: `DEEPCANVAS_DEFAULT_OPENAI_API_KEY`, `DEEPCANVAS_DEFAULT_OPENAI_MODEL`, `DEEPCANVAS_DEFAULT_OPENAI_API_BASE`.
- RingCentral: server, client ID/secret, redirect URI, token-encryption key and optional shared owner ID.
- Google Calendar/Workspace: client ID/secret, redirect URI and token-encryption key.
- Google Sheets CRM sync: CSV URL and target team ID.
- QLabs buyers sync: base URL, admin PIN, target team ID and lead-name label.
- Optional services: DocuSeal and other enabled integrations.

Rules:

- Production signups should remain disabled except during an explicitly controlled enrollment window.
- Encryption keys are stable data keys, not disposable deploy secrets.
- A default model API key stays server-side and must never be serialized to the frontend.
- Personal provider credentials are user-scoped and encrypted.
- After environment changes, recreate the app container and re-run integration smoke tests.

## 20. Troubleshooting guide

### Endless `Loading config`

1. Check app health and WebSocket logs.
2. Inspect public `index.html` asset names.
3. Compare public assets with `/opt/deepcanvas/app/jiuwenclaw/web/dist`.
4. Verify the three frontend bind mounts in Compose.
5. Do not assume an internal WebSocket log means the browser has the same build.

### `Failed to restore session`

Check that the session belongs to the authenticated user and still exists in `deepcanvas_chat_sessions`. The UI should recover to a new session rather than remain unusable.

### CRM leads missing

1. Identify the authenticated user's company/team.
2. Check the corresponding timer only.
3. Review that service's journal.
4. Run the importer manually once.
5. Inspect the target team scope and upstream timestamp/ID mapping.
6. Never copy another team's CRM payload as a shortcut.

### `Connection unavailable`

Check browser WebSocket connectivity to `/ws`, Caddy logs, app health, origin allowlists, authentication expiry and duplicate stale frontend clients.

### RingCentral popup shows JSON/text

Inspect the JSON error. `OAU-109` means the exact redirect URI is not registered. Do not hide it with a cosmetic loading change.

### RingCentral looks connected but calls fail

Check token decryption, expiration/refresh, extension ownership, caller IDs and WebPhone provisioning. Never log access or refresh tokens.

## 21. Security requirements

- Keep authentication required in production.
- Keep public signups disabled by default.
- Enforce authorization on the server for every team, feature and integration operation.
- Never rely on hidden UI controls as authorization.
- Never place bearer tokens in WebSocket URLs or query strings.
- Never log model keys, OAuth tokens, passwords, admin PINs, email bodies or private memory content.
- Validate WebSocket origins against the production host allowlist.
- Require confirmation for destructive calendar/email/tool actions.
- Audit tool actions without storing sensitive payloads.
- Treat CRM, chat history, memory, storage and call records as tenant data.
- Back up before migrations or bulk data operations.
- Use recoverable migrations and explicit target team IDs.

## 22. Change checklist for agents

Before editing:

- Read this handoff and the relevant source/tests.
- Run `git status --short` and preserve unrelated user changes.
- Identify whether the operation is per-user, per-team or global.
- Confirm which company is in scope.

Before declaring completion:

- Run the frontend build for UI changes.
- Run focused backend tests.
- Add a regression test for bugs involving isolation, persistence or external integrations.
- Verify light and dark themes for UI work.
- Verify owner/admin/member behavior and an unauthorized workspace for shared-feature work.
- Confirm no secrets are staged.
- Document migrations and rollback.
- If deployed, verify health, logs, public assets and the exact user workflow.

## 23. Latest verification record

December 31 CRM/dialer release commits:

```text
ae835fb make CRM configuration deletions durable
fa83678 redesign phone workspace with live CRM and call data
61a5e58 keep dialer resizable within viewport
```

Verification recorded for that release:

- Clean frontend production builds — passed; existing bundle-size warning remained.
- RingCentral safety/company-isolation suite — 8 passed.
- `git diff --check` for the dialer changes — passed.
- Production CRM synthetic configuration merge — deleted stage remained absent.
- Terry authenticated CRM check — 2,770 leads.
- Terry expected RingCentral line — present after normal token refresh.
- Terry usable caller IDs at final check — 3; all 4 assignment rows remained present.
- Production app — healthy.
- Public `/health` — `{"ok": true, "service": "deepcanvas-web"}`.
- Public assets — `assets/index-59dXtk6H.js`, `assets/index-ChYppb3N.css`.
- ESLint — not run successfully because no configuration is checked in; this is a tooling gap, not a pass.
- Dependency audit/build output reported unresolved vulnerabilities and an unpinned build path; treat both as controlled security/reproducibility work.

Release backups and rollback anchors are listed in the dated engineering handoff. The December 9 `45c6caf` / 25-test record remains historical and must not be treated as the latest production baseline.

This document should be updated whenever hosting, team membership, integration ownership, deployment mechanics or a high-priority blocker changes.
