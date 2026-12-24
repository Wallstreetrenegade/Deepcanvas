# Deep Canvas: Project Onboarding, Current State, and Delivery Plan

Last updated: **December 24, 2026 (America/Chicago)**
Production: **https://deepcanvasai.dev**  
Repository branch at update: **`main`**  
Latest local commit at update: **`4b9c3a4` — prefill assigned RingCentral line during OAuth**

This is the working onboarding and project-status document for developers, coding agents, QA, and operations staff joining Deep Canvas. Read this document and `DEVELOPER_HANDOFF.md` before changing code or production.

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
| Original-team lead import | `jiuwenclaw/google_sheets_sync.py` |
| Premium-team buyer import | `jiuwenclaw/qlabs_buyers_sync.py` |
| Lead panel reconciliation | `jiuwenclaw/leads_panel_sync.py` |
| Chat persistence | `jiuwenclaw/slim_chat.py` |
| Agent memory | `jiuwenclaw/agent_memory.py` |
| Tool governance and audit | `jiuwenclaw/agent_governance.py` |
| Deployment | `deploy/`, `docker/Dockerfile.render` |
| Focused tests | `tests/unit_tests/` |
| Future backend migration | `backend/` and `docs/SLIM_*` |

## 5. Production workspaces and members

The membership list below was read from production on December 22, 2026. Do not use old screenshots or hard-coded frontend arrays as membership truth.

### Team A: Joshua + Justin

| Field | Value |
|---|---|
| Team ID | `team_cf4af23849f84ec5bcae880ee8d1dcc4` |
| Current name | `Joshua + Justin` |
| Purpose | Original Kairos / AI Systems sales and CRM workspace |
| Owner | `joshua@digitalarkitects.com` |
| Member | `boydstransportinc@gmail.com` |
| Expected visible users | Joshua and Justin only |
| Primary lead path | Google Sheets and approved manual imports |

Reece and Allie are not current members and must not be restored through seed data, mock data, migration defaults, or stale browser state.

### Team B: Premium Products Online

| Field | Value |
|---|---|
| Team ID | `team_fb40c755f1c54ff6a7509ab397789f9e` |
| Current name | `Premium Products Online` |
| Purpose | Premium Products / Money Labs buyer operations |
| Owner | `chris@premiumproducts-online.com` |

Current production members:

- `chris@premiumproducts-online.com` — owner.
- `joelsechrist@gmail.com` — member.
- `kairostech.ai.labs@gmail.com` — member.
- `rstahura@yahoo.com` — member.
- `taustin9@gmail.com` — member.
- `traviskballard79@gmail.com` — member.
- `von@premiumproducts-online.com` — member.

The premium-team automatic source is QLabs confirmed buyers. Do not import the ordinary opt-in feed unless product ownership explicitly changes that rule.

## 6. Tenant isolation rules

These are non-negotiable engineering invariants:

- CRM, Kanban, Lead Gen, Project Flow, Storage, Video Meeting, tasks, and shared notes resolve through the authenticated user's team grants.
- Chat history, assistant memory, personal model keys, OAuth credentials, and personal settings are user-scoped unless a feature explicitly defines a team-owned resource.
- Team membership and roles are checked on the server.
- A client-provided team ID is never sufficient authorization.
- Browser `localStorage` is not authoritative for identity, team access, roles, credentials, or data ownership.
- A connection owned by Team A must never be returned to Team B.
- Approved phone-pool exception: the four centrally managed RingCentral lines may be used by authenticated members of Team A and Team B. This exception shares line availability only; OAuth tokens remain server-side, call records remain user-scoped, CRM context remains team-scoped, and no future workspace receives the pool unless it is explicitly added to the backend allowlist.
- Imports must use an explicit target team ID.
- New developers must test each shared feature from at least one account in each team, preferably in separate browser profiles.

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
- Team A membership corrected to Joshua and Justin only.
- Multiple lead batches were imported into both teams while retaining the existing CRM columns.

“Wired” does not mean every catalog integration has a completed third-party OAuth adapter. Marketplace tiles and toggles must distinguish available, configured, connected, and not implemented states honestly.

## 8. Current critical incident: phone system

### Approved shared-phone target

As of December 23, 2026, product ownership approved making all four managed RingCentral phone numbers available to both production teams. Local code now supports an explicit `RINGCENTRAL_SHARED_TEAM_IDS` backend allowlist containing Team A and Team B, while preserving the prior isolated behavior for every other workspace. Duplicate per-team line assignments are collapsed before caller IDs are returned.

The shared-pool backend and frontend reconnect controls were deployed on December 24 after a verified database/runtime/source/environment/frontend backup. `RINGCENTRAL_SHARED_TEAM_IDS` is active for Team A and Team B, production environment validation passes, and the app is healthy with a passing public health check. Backend smoke checks confirm both teams resolve the same connected lines while an unrelated identity resolves none. The commits have not been pushed remotely.

A read-only RingCentral account check confirmed that all four direct numbers and extensions remain enabled. All four now have explicit managed-line assignments. Extensions 101 (`+1 512-430-1235`) and 102 (`+1 512-500-2785`) have refreshed working authorizations and are available to both teams. Extension 103 (`+1 512-541-4073`) had an unrecoverably expired refresh token, and extension 104 (`+1 512-559-6335`) had never held a distinct authorization; both remain hidden from the usable caller-ID list until reconnected. Deep Canvas now keeps a managed pool's `Connect my line` action available and pre-fills OAuth with the assigned direct number so shared contact email addresses do not select extension 101 accidentally.

Reported symptoms:

- Calls announce that they are being recorded.
- Calls appear to join, merge, or leak across lines.
- Rejected calls ring repeatedly.
- Incoming identity sometimes displays the company name instead of the caller.
- Some lines report invalid tokens while others work.

### Confirmed application-side finding

Production contained two Deep Canvas users connected to the same immutable RingCentral extension ID and the same direct number:

- Justin's Deep Canvas account.
- Joshua's Deep Canvas account.
- RingCentral extension ID: `2717784027`.
- Stored extension name: `Justin Arden Boyd`.
- Stored number: `+1 512-430-1235`.

Competing WebPhone registrations for the same extension can cause confusing call presentation and state collisions. Commit `32dd87a` adds:

- Duplicate extension protection during RingCentral OAuth connection.
- Direct-extension caller-ID preference instead of defaulting to the company main number.
- Controlled invalid/revoked refresh-token handling so the UI asks for one reconnection instead of oscillating indefinitely.
- Focused regression tests.

The original backend reliability patch was copied to production and the app container restarted on December 22, 2026. After the December 24 backup, the duplicate Joshua authorization was removed successfully and production was verified healthy. The shared pool is active with extensions 101 and 102; extensions 103 and 104 require their exact RingCentral users to complete OAuth before all four can be used.

### Required phone follow-up

1. Back up or quarantine Joshua's duplicate RingCentral connection row.
2. Remove only Joshua's duplicate connection, leaving Justin's valid extension connected.
3. Reconnect Joshua using Joshua's own RingCentral extension and number.
4. Verify every Deep Canvas user maps to a unique RingCentral immutable extension ID.
5. Test one incoming and one outgoing call per line.
6. Reject an inbound call and verify it does not re-offer indefinitely.
7. Test with only one Deep Canvas tab and one RingCentral desktop/mobile endpoint first; then add endpoints one at a time.
8. Review RingCentral call queues, shared lines, forwarding targets, simultaneous/sequential ringing, agent availability, and queue refusal behavior.
9. Review RingCentral Automatic Call Recording and Smart ACR notification settings. The spoken recording disclosure is controlled by RingCentral account/site/user policy; Deep Canvas does not currently call a recording API.
10. Verify inbound caller presentation and queue-name display settings in RingCentral. Queue calls can intentionally present a queue/company name; direct calls should preserve the caller's identity.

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

- Team A versus Team B.
- Owner versus member.
- Light versus dark theme.
- Desktop versus constrained viewport.
- Fresh browser versus stale local cache.
- Connected, expired, revoked, and disconnected OAuth states.
- Duplicate/replayed webhook or API response.
- Permission denied through direct backend call, not only hidden UI.
- Production-equivalent PostgreSQL for migrations and team scoping.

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
8. Run the exact user workflow in both teams.
9. Record rollback instructions.

Production source is not currently a clean Git checkout. The long-term fix is an artifact or tagged-checkout release pipeline with CI, migrations, backups, smoke tests, and rollback.

## 15. Prioritized delivery backlog

### P0 — immediate reliability and security

- Finish RingCentral duplicate-line cleanup and real-call verification.
- Audit RingCentral recording, queue routing, repeat-offer, caller presentation, and forwarding settings.
- Fix every invalid/revoked phone token through an explicit reconnect workflow.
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

- Old materials may call Team A `Joshua + Justin + Reece`; production now calls it `Joshua + Justin` and contains only Joshua and Justin.
- Old materials may list Allie or Reece as active. They are not current members.
- Old materials may claim there are no RingCentral rows. Production currently has several, including the duplicate extension incident described above.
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
