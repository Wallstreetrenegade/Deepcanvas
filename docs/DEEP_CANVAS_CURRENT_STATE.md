# Deep Canvas: Project Onboarding, Current State, and Delivery Plan

Last updated: **December 31, 2026 (America/Chicago)**
Production: **https://deepcanvasai.dev**

Repository branch at update: **`main`**

Latest deployed application release commit at update: **`636c2b7` — add per-calendar view filters**

This is the working onboarding and project-status document for developers, coding agents, QA, and operations staff joining Deep Canvas. Read this document, `DEVELOPER_HANDOFF.md`, and `docs/DEEP_CANVAS_ENGINEERING_HANDOFF_2026-12-31.md` before changing code or production.

This document intentionally contains no passwords, API keys, OAuth tokens, database passwords, encryption keys, or administrative PINs. Never add secrets to documentation, Git, tickets, chat, screenshots, or logs.

## 1. Executive summary

Deep Canvas is a multi-tenant executive workspace built on a heavily customized JiuwenClaw codebase. The product combines:

- Chappie, the permanent AI assistant identity.
- Team-isolated CRM and lead workflows.
- Calling, SMS, email, calendar, meetings, tasks, projects, files, and automation.
- Per-user models, API credentials, memory, permissions, and audit history.
- Light and dark responsive interfaces.
- A growing integration marketplace and AI skills library.

The immediate product objective is to move from a manually configured internal application to a public, scalable SaaS workflow:

1. A user signs up or is enrolled.
2. The user creates or owns a workspace.
3. The owner invites team members.
4. Roles and permissions control access.
5. CRM data, files, memory, integrations, phone lines, and tasks remain isolated by workspace.
6. Features work from real backend state; visual mock data is not acceptable.

The product is live, but it is still in hardening. Treat tenant isolation, identity, payments, CRM persistence, telephony, and OAuth token handling as critical systems.

## 2. Source of truth and naming

- Product name: **Deep Canvas**.
- Assistant name: **Chappie**.
- Public production domain: **deepcanvasai.dev**.
- Current production runtime: the Python/React application under `jiuwenclaw/`, not the incomplete `backend/` migration.
- Primary engineering handoff: `DEVELOPER_HANDOFF.md`.
- Current status and delivery plan: this document.
- Environment template: `deploy/.env.production.example`.

Do not reintroduce JiuwenClaw, J-Claw, Larry, or other inherited branding into user-facing Deep Canvas screens.

## 3. Current production topology

| Component | Current implementation |
|---|---|
| Public endpoint | `https://deepcanvasai.dev` |
| Hosting | Hostinger VPS |
| Reverse proxy | Caddy |
| Application | Python app and WebSocket gateway in `deepcanvas-app` |
| Frontend | React + TypeScript + Vite |
| Database | PostgreSQL 17 in `deepcanvas-db` |
| Deployment | Docker Compose using `deploy/compose.hostinger.yaml` |
| Persistent runtime data | `/var/lib/deepcanvas` on production |
| Production application root | `/opt/deepcanvas/app` |

Production currently bind-mounts the built frontend into several runtime paths and bind-mounts `jiuwenclaw/communications.py`. This is legacy deployment debt. Read `DEVELOPER_HANDOFF.md` before changing mounts or rebuilding containers.

## 4. Repository map

| Area | Main files |
|---|---|
| App shell and navigation | `jiuwenclaw/web/src/App.tsx` |
| Settings pages | `jiuwenclaw/web/src/components/AgentSettings/` |
| CRM and feature workspaces | `jiuwenclaw/web/src/components/FeatureWorkspace/` |
| Dialer UI and browser phones | `jiuwenclaw/web/src/components/Dialer/` |
| Frontend RPC client | `jiuwenclaw/web/src/services/webClient.ts` |
| Auth and users | `jiuwenclaw/auth.py` |
| Teams, invitations, roles | `jiuwenclaw/team_up.py` |
| Shared feature persistence | `jiuwenclaw/pi_agent/state.py` |
| Calling and RingCentral | `jiuwenclaw/communications.py` |
| Google Calendar and Gmail | `jiuwenclaw/google_calendar.py` |
| Google Sheets lead import | `jiuwenclaw/google_sheets_sync.py` |
| QLabs confirmed-buyer import | `jiuwenclaw/qlabs_buyers_sync.py` |
| Lead panel reconciliation | `jiuwenclaw/leads_panel_sync.py` |
| Chat persistence | Agent chat: `jiuwenclaw/slim_chat.py`; team/private messaging: `jiuwenclaw/team_up.py` |
| Agent memory | `jiuwenclaw/agent_memory.py` |
| Tool governance and audit | `jiuwenclaw/agent_governance.py` |
| Deployment | `deploy/`, `docker/Dockerfile.render` |
| Focused tests | `tests/unit_tests/` |
| Future backend migration | `backend/` and `docs/SLIM_*` |

## 5. Production workspace and members

The membership list below was last verified directly against production on December 31, 2026. Do not use old screenshots or hard-coded frontend arrays as membership truth.

### Unified workspace: Joshua + Justin

| Field | Value |
|---|---|
| Team ID | `team_cf4af23849f84ec5bcae880ee8d1dcc4` |
| Current name | `Joshua + Justin` |
| Purpose | Unified AI Systems, Premium Products, and Money Labs operations workspace |
| Owner | `joshua@digitalarkitects.com` |
| Admin | `chris@premiumproducts-online.com` |
| Expected visible users | All ten members listed below |
| Automatic lead paths | Google Sheets and QLabs confirmed buyers |

Current production members:

- `joshua@digitalarkitects.com` — owner.
- `chris@premiumproducts-online.com` — admin.
- `boydstransportinc@gmail.com` — member.
- `joelsechrist@gmail.com` — member.
- `kairostech.ai.labs@gmail.com` — member.
- `maitemplo@gmail.com` — member.
- `rstahura@yahoo.com` — member.
- `taustin9@gmail.com` — member.
- `traviskballard79@gmail.com` — member.
- `von@premiumproducts-online.com` — member.

The former `Premium Products Online` workspace (`team_fb40c755f1c54ff6a7509ab397789f9e`) was transactionally merged into this workspace and removed from production on December 29. Its CRM, Kanban, Storage, Video Meeting, audit history, grants, invitations, and four-line phone pool were preserved. QLabs and Google Sheets now both target the unified team ID. Do not recreate the retired team through seed data, migration defaults, imports, or stale browser state. Reece and Allie are not current members.

The December 29 merge verification recorded 2,755 CRM leads, 108 CRM columns, 454 Kanban calendar items, 23 Storage files, nine members, six feature grants, and four managed phone assignments. On December 31, Mai Templo was provisioned directly into the unified workspace as its tenth member; her real login and single-workspace membership were verified. The account-creation backup is `/var/backups/deepcanvas/account-maitemplo-20261231T181438Z`. The merge rollback bundle remains `/var/backups/deepcanvas/team-merge-20261230T014057Z`, and its database, runtime, environment, and Compose artifacts passed SHA-256 validation.

The Google Sheets importer succeeds against the unified workspace. The QLabs timer is active and targets the unified team, but the upstream admin login currently returns the same `401 Unauthorized` observed before the merge; this is an existing provider-credential problem, not a migration failure. The production copy of `deploy/backup.sh` also has CRLF line-ending damage and must not be trusted until repaired and tested; the merge used independently validated task-specific backups instead.

## 6. Tenant isolation rules

These are non-negotiable engineering invariants:

- CRM, Kanban, Lead Gen, Project Flow, Storage, Video Meeting, tasks, and shared notes resolve through the authenticated user's team grants.
- Chat history, assistant memory, personal model keys, OAuth credentials, and personal settings are user-scoped unless a feature explicitly defines a team-owned resource.
- Team membership and roles are checked on the server.
- A client-provided team ID is never sufficient authorization.
- Browser `localStorage` is not authoritative for identity, team access, roles, credentials, or data ownership.
- A connection owned by the production workspace must never be returned to an unrelated workspace or user.
- The four centrally managed RingCentral lines may be used by authenticated members of the unified production workspace. OAuth tokens remain server-side and call records remain user-scoped; no future workspace receives the pool unless explicitly added to the backend allowlist.
- Imports must use an explicit target team ID.
- New developers must test shared features with owner/admin/member accounts and a separate unauthorized test workspace where isolation is relevant.

When adding a new feature, answer these questions before coding:

1. Is the data global, user-scoped, or team-scoped?
2. Who may read it?
3. Who may change or delete it?
4. Which audit record is written?
5. How is the scope enforced on the server?
6. What happens when a user belongs to multiple teams?
7. What is the rollback and migration plan?

## 7. Recently completed work

The following substantial work is present in the recent commit history:

- Models and API Keys page redesigned and connected to runtime settings.
- Connections redesigned into a compact integration marketplace and wired to real connection state where adapters exist.
- Skills redesigned as the Chappie AI Skills Library and wired to stored permissions/capabilities.
- Soul redesigned, persisted, and given light/dark layouts.
- Memory redesigned and wired to durable memory APIs, controls, import/export, and delete/forget actions.
- Team administration redesigned with members, roles, invitations, groups, and workspace controls.
- Activity Log redesigned around real governance/audit records.
- Video Meeting redesigned, fake sample meetings removed, and actions connected to existing scheduling/meeting paths.
- Lead Generation redesigned with source controls, detailed filters, responsive scrolling, and collapsible workspace panels.
- CRM persistence protections added to recover from stale cached snapshots.
- CRM dialer WebSocket recovery improved.
- RingCentral company isolation tests added.
- Dark settings designs added for Soul, Memory, Activity, and Team.
- The former two production workspaces were consolidated into `Joshua + Justin`; the unified roster now contains ten users.
- Both CRM datasets were merged by stable record ID while preserving notes, newest edits, QLabs columns, dialer queues, and existing CRM columns.
- Team Messages was rebuilt around real team/private conversations, backend-authorized attachments and preferences, responsive/fullscreen presentation, and persistent user-specific conversation state.
- CRM configuration merging now treats an explicitly newer pipeline/column configuration as authoritative so deleted options are not resurrected by an older collaborative snapshot.
- The phone workspace was redesigned around live providers, authorized caller IDs, CRM contacts, authenticated call history, browser-call controls, transfer/disposition tools, fullscreen, responsive sizing, and real audio-device input metering.
- The phone viewport hotfix keeps the default window inside the browser, permits desktop resizing, preserves access to the surrounding workspace, and uses a full-viewport layout on mobile.

“Wired” does not mean every catalog integration has a completed third-party OAuth adapter. Marketplace tiles and toggles must distinguish available, configured, connected, and not implemented states honestly.

## 8. Phone system and December 31 dialer release

### Approved shared-phone target

All four managed RingCentral phone-number assignment rows belong to the unified `Joshua + Justin` workspace. `RINGCENTRAL_SHARED_TEAM_IDS` contains only that production team ID, while every unrelated workspace remains isolated.

The assignment order is Justin/extension 101, Terry/102, Joel/103, and Joshua/104. The company pool does not erase extension ownership: each line must continue using its own immutable RingCentral extension and authorization. Never replace these four owners with one global connection.

A December 31 Terry Austin investigation verified that his authenticated backend scope resolves the unified team and all 2,770 CRM leads. His extension 102 authorization was expired, but the normal refresh path renewed it successfully; his assigned `(512) 500-2785` line was available afterward. This was not fixed with a Terry-specific bypass. The production smoke check returned three currently usable caller IDs, while all four assignment rows remained present. A managed assignment is not proof of a usable caller ID: expired, revoked, missing, or wrongly owned authorizations must be repaired through the correct extension's reconnect flow.

The original duplicate-extension incident involved Joshua and Justin both storing RingCentral extension ID `2717784027`. The reliability patch and December 24 cleanup removed only the duplicate Joshua authorization, retained Justin's valid extension, added duplicate-extension protection, preferred direct-extension caller ID, and made invalid refresh handling fail closed into reconnect. Do not repeat the obsolete duplicate-row cleanup steps from older notes.

The December 31 phone release is on `origin/main` and production:

- `fa83678` / tag `crm-dialer-20261231-1` — live phone-workspace redesign.
- `61a5e58` / tag `crm-dialer-20261231-2` — viewport-safe resizable hotfix.
- Current public assets at verification: `assets/index-59dXtk6H.js` and `assets/index-ChYppb3N.css`.
- Production app health and the public `/health` endpoint passed after deployment.

Implemented, live behavior includes provider/caller-ID selection, browser dialing, mute, RingCentral hold, blind/warm transfer, teammate transfer, power dialing, disposition, tenant-scoped CRM contact search/add, authenticated per-user Deep Canvas call history, filters, fullscreen, responsive sizing, audio-device selection, and a real microphone meter.

Limitations are displayed honestly:

- Recent calls are authenticated Deep Canvas `communications_calls`, not a complete provider-side inbound history.
- Voicemail and recordings show unavailable states because the current RingCentral grant does not authorize those APIs; no fake counts or records are shown.
- Automatic recording announcements, queue routing, repeat-offer behavior, and caller presentation may be controlled in RingCentral administration and still require real multi-line testing.

Remaining phone work:

1. Verify all four exact extensions have distinct, valid authorizations and appear as usable caller IDs.
2. Make one inbound and outbound test call per line with only one Deep Canvas tab/endpoint initially.
3. Reject an inbound call and verify it does not re-offer indefinitely.
4. Review queues, shared lines, forwarding, ringing order, availability, Automatic Call Recording/Smart ACR, and caller presentation in the RingCentral console.
5. Add provider-authorized voicemail/recording retrieval only after the required scopes and data-retention rules are approved.

Do not disable legally required recording notices without account-owner and legal approval. Recording consent requirements vary by jurisdiction.

## 9. CRM and lead-data state

CRM is shared per authorized team. It must preserve:

- Existing columns and schema.
- Full customer name in the existing name field.
- Email and normalized phone.
- Source/product label in the existing source/lead-name fields.
- Created date when supplied.
- Stage, called status, notes, dispositions, and user edits.
- Idempotency across re-imports.

Current verified production state on December 31:

- The unified workspace contains 2,770 leads.
- Terry Austin's authenticated backend request returns all 2,770 leads; a missing-leads report should first be checked for stale personal filters/browser state and a fresh sign-in, not repaired by copying CRM data.
- `c2b52a3` resets stale personal CRM view state that could hide valid leads.
- `ae835fb` makes an explicitly newer CRM configuration authoritative, preventing deleted pipeline options from reappearing through an older collaborative snapshot.
- A production synthetic merge check confirmed a deleted stage stayed absent.
- Production still reported 108 CRM columns and 31 stage options during verification. Historical catalog cleanup is not complete and must be handled as a reviewed, backed-up data operation; do not guess which persisted fields may contain customer data.

The product-approved column catalog currently named for cleanup is: Name, Lead Name, Company, Email, Phone, Address, Stage, Created Time, Owner, Source, Score, OPM, Sale Value, Next Action, and Last Contact. This list describes the approved catalog, not a claim that production has already been destructively reduced to it.

Known historical issues that require regression coverage:

- A stale cached snapshot could overwrite newer server leads.
- Duplicate rows such as George Fox appeared across filtered views.
- Notes on a lead could appear missing to another authorized team member.
- One team member did not see the same date range of leads as the owner.
- Dialer state could show connected/disconnected during WebSocket recovery.

Required CRM completion work:

- Add server-level canonical duplicate detection using stable upstream ID, normalized email, and normalized phone.
- Add an auditable lead import job record: source, target team, input count, inserted count, updated count, skipped count, duplicate count, and errors.
- Add team-member visibility tests for notes and lead date ranges.
- Add optimistic concurrency/version checks so stale clients cannot overwrite newer state.
- Ensure manual imports and automated imports use the same normalization pipeline.
- Provide an admin-only repair/reconciliation command for a named target team.

## 10. Chappie agent and connected services

Chappie is intended to work with email, calendars, CRM, files, tasks, projects, meetings, and approved automations. It must not claim a connection is usable based only on a visual toggle.

For every tool invocation:

- Resolve the authenticated user.
- Resolve the allowed team/data scope.
- Verify the skill is enabled.
- Verify the provider connection and token are valid.
- Enforce confirmation for consequential or destructive actions.
- Write a privacy-safe activity record.
- Return a clear reconnect or permission message when blocked.

Google Workspace has previously shown a state where the UI said connected but agent calendar changes returned “Connect Google Calendar first.” This indicates connection ownership/capability resolution must be tested end to end, not only at the Connections page.

On January 1, 2027, release `team-calendar-20270101-2` was deployed. Personal Google connections now expose a persistent Remove action, while explicitly configured permanent team calendars are resolved on the backend from exact team membership and cannot be removed by an individual member. `support@kairostechnologylabs.com` is available to all ten members of `Joshua + Justin`; production verification confirmed all ten members resolve it, an outside workspace resolves none, and Gmail grants remain visible only to their actual OAuth owners. `support@theaielite.com` is in the permanent allowlist but has no production OAuth grant yet, so an owner must authorize it once through Add Google account before it becomes available. The validated rollback bundle is `/var/backups/deepcanvas/team-calendar-20270101T161339Z`.

Release `calendar-views-20270101-1` (`636c2b7`) adds user-scoped calendar display choices for all calendars, Deep Canvas-only items, and each authorized team or personal Google calendar. The preference is stored under the authenticated user's browser-storage namespace and safely falls back to All calendars if a selected connection disappears. Production serves `index-0P75Wnap.js` and `index-W2PTbgzI.css`; health, public asset hashes, the feature marker, the recent-error scan, and all-ten-member team-calendar resolution passed. The pre-release backup is `/var/backups/deepcanvas/calendar-views-20270101T164345Z`.

Email goals include reading, searching, drafting, sending, and replying with real Gmail/Outlook connections. Full access still remains subject to OAuth scopes, tenant policy, user permissions, confirmations, and safety controls.

## 11. Settings page status

### Skills

The Chappie AI Skills Library includes categories for research, documents, sales/CRM, marketing, communication, productivity, finance/analytics, development, automation, and creative work.

Remaining work:

- Ensure every enabled tile maps to a real server capability.
- Disable or label capabilities whose backend adapter is absent.
- Add role-aware permission explanations.
- Add tests proving disabled skills cannot be invoked through direct RPC calls.

### Connections

The marketplace includes communication, CRM, marketing, finance, e-commerce, automation, productivity/storage, development/data, AI/content, and support categories.

Catalog entries include RingCentral, Google Workspace, Microsoft 365, Slack, Teams, Twilio, Zoom, Stripe, QuickBooks, Shopify, Meta Ads, Google Ads, TikTok Ads, GoHighLevel, HubSpot, DocuSign, Zapier, n8n, GitHub, Supabase, Notion, Dropbox, and others.

Remaining work:

- Complete real OAuth/API adapters provider by provider.
- Never mark a provider connected from seed data.
- Add connection test, last-tested timestamp, reconnect state, and scoped disconnect.
- Encrypt credentials at rest and never return secrets to the browser.

### Commas Revenue Hub (local only; not deployed)

The gated Commas workspace now has encrypted team/environment API-key connections, tenant-scoped read models, reconciliation, signed webhook intake, and a first single-person CRM promotion flow. Promotion requires backend write authorization and explicit preview/confirmation; it matches normalized email before phone, refuses ambiguous or identity-conflicted records, preserves existing CRM fields when linking, and records an idempotent team-scoped link and safe audit event. Commas people remain separate from CRM unless a user deliberately promotes them.

Current verification: 40 focused Commas backend tests pass, including cross-workspace denial and concurrent replay, and frontend production builds pass with the Commas flag both disabled and enabled.

Remaining before Phase 4 is complete: prove the transaction path against production-equivalent PostgreSQL, add bulk promotion with per-record outcomes, and add a tenant-safe open-in-CRM action. The additive Commas migration has not been applied, no Commas commit has been created or pushed, and nothing in this integration has been deployed.

### Models and API Keys

Provider and model settings are persisted and drive runtime model selection. Remaining work includes broader provider adapter validation, clearer capability compatibility, usage/cost reporting, and rotation workflows.

### Soul

Soul controls agent identity, role, tone, operating instructions, boundaries, behavior sliders, capability selections, and templates. Server permissions and tenant boundaries always override Soul text.

### Memory

Memory displays durable per-user context and supports controls, search/filter, import/export, and forgetting records. Secrets and authentication data must never be stored as memory. Team-shared memory is not implied by team membership.

### Activity

Activity displays governance/audit records and filtering. Continue replacing synthetic display values with real event metadata. Exports must be authorized and privacy-safe.

### Team

Team handles members, invitations, roles, groups, and workspace settings. Complete the standard SaaS lifecycle: invite, accept, expire, resend, revoke, role change, remove member, transfer ownership, and leave workspace.

### Team Messages (deployed December 31, 2026)

The compact team-chat popup has been rebuilt and deployed as a full collaboration workspace. It uses real team membership and private teammate connections, preserves the existing authorized edit/delete paths, and adds server-authorized team/private attachments, persistent per-user notification/pin/archive/read preferences, personal clear-history cursors, conversation search, member details, responsive fullscreen behavior, and handoffs to the existing Video Meeting and phone dialer features. Attachment downloads re-check current team/private-conversation access on the backend; clearing a conversation no longer deletes another member's history.

Release `4e92280` (`team-chat-20261231-1`) is deployed to production. The PostgreSQL-compatible additive chat tables were created successfully, the public hashed assets were verified, the unified workspace owner can resolve the real team and conversation summaries, and a production user outside the workspace is denied backend access. The pre-release database/runtime/source/environment bundle is `/var/backups/deepcanvas/team-chat-20261231T191335Z`, and the prior image is retained as `deepcanvas-office:pre-team-chat-20261231T191335Z`. Focused team-chat authorization and attachment regressions pass, as does the production frontend build. Manual multi-user visual review remains appropriate for desktop/mobile and light/dark presentation.

## 12. Meta Pixel Purchase tracking

A requested payment task remains important: standard Meta Pixel `Purchase` tracking for the Commas API integration using pixel ID `29329843126686432`.

Acceptance requirements:

- Emit only after backend verification of a successful Commas payment.
- Use actual amount and currency.
- Use the unique transaction ID as Meta `eventID`.
- Include actual product ID and product name.
- Deduplicate refreshes, retries, webhooks, and repeated responses.
- Never emit for pending, declined, canceled, or failed payments.
- Respect consent and Global Privacy Control.
- Do not alter checkout behavior or design.
- Test before production deployment.

New developers must verify whether this has been implemented in the actual payment service before marking it complete. A frontend success-page-only event does not satisfy the requirement.

## 13. Testing expectations

Minimum checks for every change:

```powershell
cd jiuwenclaw/web
npm.cmd run build

cd ..\..\..
.\.venv\Scripts\python.exe -m pytest -q <relevant focused tests>
git diff --check
git status --short
```

For tests that try to write logs under the Windows user profile, point `USERPROFILE` and `HOME` to a temporary workspace-owned directory.

Required test dimensions:

- Unified production workspace versus an unauthorized test workspace.
- Owner versus member.
- Light versus dark theme.
- Desktop versus constrained viewport.
- Fresh browser versus stale local cache.
- Connected, expired, revoked, and disconnected OAuth states.
- Duplicate/replayed webhook or API response.
- Permission denied through direct backend call, not only hidden UI.
- Production-equivalent PostgreSQL for migrations and team scoping.

Known tooling/release debt:

- `npm run lint` is defined and ESLint packages are installed, but no ESLint configuration file is checked in; lint currently fails before analyzing source.
- Frontend builds pass but report the existing bundle-size warning.
- The latest Docker build reported dependency vulnerabilities that need a controlled audit; do not run a forced automatic upgrade against production dependencies.
- The image build pulls unpinned upstream/dependency content, which weakens reproducibility and must be removed from the release path.

## 14. Deployment and release discipline

No developer or coding agent should assume a commit is deployed. A complete handoff must state separately:

- Local changes made.
- Commit created.
- Remote repository push status.
- Production deployment status.
- Database migration status.
- Smoke-test results.

Before production:

1. Preserve unrelated local changes.
2. Build and run focused tests.
3. Review the diff and scan for secrets.
4. Commit with a narrow message.
5. Back up the database and runtime data.
6. Deploy reproducibly.
7. Wait for container health.
8. Run the exact user workflow with owner/admin/member accounts and verify unauthorized workspace isolation.
9. Record rollback instructions.

Production source is not currently a clean Git checkout. The long-term fix is an artifact or tagged-checkout release pipeline with CI, migrations, backups, smoke tests, and rollback.

## 15. Prioritized delivery backlog

### P0 — immediate reliability and security

- Complete distinct authorization and real-call verification for all four managed RingCentral extensions.
- Audit RingCentral recording, queue routing, repeat-offer, caller presentation, and forwarding settings.
- Fix every invalid/revoked phone token through an explicit reconnect workflow.
- Complete the backed-up CRM column/pipeline catalog cleanup without deleting live customer values, and verify deleted configuration stays deleted for two authorized members.
- Verify Google Calendar/Gmail connections from Chappie tool execution.
- Validate CRM note persistence and visibility for Justin and Joshua.
- Add canonical CRM concurrency and deduplication protections.
- Confirm Meta Purchase tracking implementation status and finish it if absent.
- Verify no production page depends on fake sample data.

### P1 — public SaaS readiness

- Complete invitation acceptance, role management, ownership transfer, removal, and workspace switching.
- Centralize role-based permissions and enforce them on every RPC.
- Add rate limits, abuse controls, signup verification, password reset, session/device management, and account recovery.
- Add observability: structured logs, error tracking, uptime, latency, job monitoring, and alerting.
- Establish backups with restore drills and retention policy.
- Establish privacy, terms, consent, data retention, export, and account deletion workflows.
- Add billing/subscription entitlements if required for launch.

### P2 — integration completion

- Implement and test real adapters for prioritized marketplace connections.
- Add provider health and last-sync reporting.
- Add token rotation/revocation handling.
- Add integration-specific scopes and least-privilege explanations.
- Add sync conflict handling and retry/dead-letter behavior.

### P3 — engineering maturity

- Add CI for frontend build, backend focused suite, migrations, linting, and secret scanning.
- Replace manual selective file deployment with immutable releases.
- Add end-to-end Playwright coverage for signup, team invitation, CRM, calling, email/calendar, and settings.
- Complete or retire the slim FastAPI migration after an explicit architecture decision.
- Add architecture decision records for tenancy, permissions, persistence, integrations, and deployment.

## 16. Definition of done

A feature is not done because it matches a screenshot. It is done when:

- The interface matches approved light and dark designs.
- It scrolls and responds correctly at supported viewport sizes.
- Controls perform real backend operations.
- Empty, loading, error, reconnect, denied, and success states work.
- Server authorization and tenant isolation are enforced.
- Data survives refresh, logout/login, and a second authorized team member where appropriate.
- Regression tests cover the material failure mode.
- No fake data or secrets ship.
- Documentation and migration/rollback notes are updated.
- Production deployment and smoke-test status are reported explicitly.

## 17. Onboarding checklist for a new developer or agent

1. Read this file completely.
2. Read `DEVELOPER_HANDOFF.md` completely.
3. Read the source files and tests for the assigned feature.
4. Run `git status --short`; do not overwrite unrelated work.
5. Confirm which team and role are in scope.
6. Identify user/team/global persistence before editing.
7. Reproduce the issue locally or collect production evidence read-only.
8. Add or update a focused regression test.
9. Make the smallest coherent change.
10. Build and test.
11. Report files changed and exact test results.
12. Do not deploy unless deployment is requested or clearly part of incident resolution.
13. If deployed, report the release, health, smoke tests, and any remaining external settings.

## 18. Known documentation drift to avoid

- Old materials may describe separate `Joshua + Justin` and `Premium Products Online` teams. Production now has one unified `Joshua + Justin` workspace with ten members; the Premium team ID is retired.
- Old materials may list Allie or Reece as active. They are not current members.
- Old materials may claim there are no RingCentral rows. Production currently has several, including the duplicate extension incident described above.
- Old materials may describe the duplicate Justin/Joshua extension as still awaiting row cleanup. That cleanup is complete; the current task is distinct authorization and real-call verification for all four assigned extensions.
- A managed phone assignment is not the same as a connected/usable caller ID. Check authorization status rather than deleting an assignment.
- Commas source, migrations, tests, and UI are local-only until explicitly committed, pushed, migrated, and deployed.
- Old screenshots contain illustrative counts and members. Never treat screenshot content as database truth.
- The inherited root `README.md` still contains upstream JiuwenClaw material. Use the Deep Canvas documents linked at its top for product work.

## 19. Maintaining this document

Update this file whenever any of the following changes:

- Production domain, hosting, containers, or deployment process.
- Team IDs, names, owners, or members.
- Tenant isolation or permission rules.
- CRM import sources or target teams.
- Integration ownership or OAuth behavior.
- High-priority incident status.
- Public-launch requirements.
- A major feature becomes truly functional or is retired.

Every update should include a date, a commit reference when possible, and an explicit distinction between local, committed, deployed, and externally configured state.
