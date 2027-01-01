# Deep Canvas Engineering Handoff — December 31, 2026

Status date: **December 31, 2026 (America/Chicago)**

Production: **https://deepcanvasai.dev**

Branch: **`main`**

Latest pushed/deployed commit: **`61a5e58` — keep dialer resizable within viewport**

This document is the exact continuation point for the next engineer or coding agent. It records what is in production, what exists only in the dirty local working tree, what was verified, what remains unfinished, and how to continue without breaking tenant isolation or losing work.

It intentionally contains no passwords, API keys, OAuth tokens, encryption keys, database passwords, admin PINs, or private customer records. Never add them.

## 1. Required reading and precedence

Before editing:

1. Read `docs/DEEP_CANVAS_CURRENT_STATE.md` completely. It is the newest project-status source.
2. Read `DEVELOPER_HANDOFF.md` completely for architecture and operations.
3. Read this dated handoff completely.
4. For Commas work, read `docs/COMMAS_REVENUE_HUB_DEVELOPMENT_PLAN.md` completely.
5. Run `git status --short` and `git log -15 --oneline`.
6. Read the source and focused tests for the assigned task.

If an older document conflicts, verify the current code and production state read-only. Do not use a screenshot, browser cache, hard-coded array, old team name, or old incident note as authoritative state.

## 2. State matrix

| Workstream | Local source | Commit | Pushed to `origin/main` | DB migration | Production |
|---|---|---|---|---|---|
| Unified team merge | Migration remains untracked locally; production operation completed | No dedicated merge commit in current dirty tree | No migration commit | Applied operationally with verified backup | Complete; one ten-member team |
| Team Messages redesign | In committed source | `4e92280`, `04553bc`, `b6e7e81` | Yes | Additive chat tables created | Deployed |
| CRM stale-view recovery | In committed source | `c2b52a3` | Yes | No new production migration | Deployed |
| CRM configuration deletion durability | In committed source | `ae835fb` | Yes | No new production migration | Deployed |
| Phone workspace redesign | In committed source | `fa83678` | Yes; tag `crm-dialer-20261231-1` | None | Deployed |
| Dialer viewport/resize hotfix | In committed source | `61a5e58` | Yes; tag `crm-dialer-20261231-2` | None | Deployed |
| Commas Revenue Hub | Dirty/untracked local implementation | None | No | Additive SQL exists locally only | Not deployed or configured |
| CRM historical catalog cleanup | Target catalog documented | None | No | None | Not completed |

Never collapse these columns into the word “done.” A local file, commit, push, migration, feature flag, provider configuration, and deployment are separate facts.

## 3. Architecture at a glance

Deep Canvas is a multi-tenant React/TypeScript and Python application built from JiuwenClaw:

```text
React + TypeScript + Zustand browser client
                 |
          HTTPS / WebSocket
                 |
       Caddy reverse proxy
                 |
Python app_web + web channel + agent/gateway runtime
          |                         |
     PostgreSQL 17          /var/lib/deepcanvas
          |
External providers and importers
```

Production uses the `jiuwenclaw/` runtime. `backend/` is an incomplete FastAPI migration and must not replace production without an explicit parity/migration/rollback project.

Core ownership boundaries:

- `auth.py`: authenticated users, sessions, settings, signup policy.
- `team_up.py`: teams, memberships, roles, grants, team/private messaging.
- `pi_agent/state.py`: canonical durable feature state and collaborative merge rules.
- `app_web.py` and `channel/web_channel.py`: HTTP, OAuth callbacks, WebSocket RPC.
- `communications.py`: RingCentral/Aircall connections, calls, presence, audit.
- `google_calendar.py`: Google OAuth, Calendar and Gmail capabilities.
- `google_sheets_sync.py` / `qlabs_buyers_sync.py`: explicit-team CRM imports.
- React feature workspaces and Zustand stores: rendering and safe client state; not authorization truth.
- PostgreSQL plus `/var/lib/deepcanvas`: both are required for a complete recovery.

## 4. Non-negotiable data and authorization rules

- Deep Canvas remains multi-tenant even though production currently has one business workspace.
- Authenticate first; validate membership, feature grant, role, and selected workspace on the server.
- Never accept a client-provided team ID as authorization by itself.
- Never treat `localStorage`, a display name, a hidden control, or a frontend toggle as authority.
- Keep CRM, files, tasks, team messages, integration state, and shared feature data in the validated workspace scope.
- Keep personal model credentials, OAuth credentials, Chappie memory, personal chat/history, and user settings user-scoped unless a resource explicitly defines team ownership.
- Never copy one workspace snapshot into another to fix visibility.
- Never expose secrets to the browser, model, logs, documentation, screenshots, audit summaries, or Git.
- Imports and migrations must name an explicit target workspace and preserve user edits.
- Consequential writes require permissions, idempotency, confirmation where appropriate, and privacy-safe audit.
- Test owner/admin/member behavior and an unrelated workspace at the backend, not only the UI.

## 5. Production workspace

There is one active production workspace:

| Field | Value |
|---|---|
| Name | `Joshua + Justin` |
| ID | `team_cf4af23849f84ec5bcae880ee8d1dcc4` |
| Owner | Joshua |
| Admin | Chris Holmgren |
| Members | 10 active members total |
| Feature grants | CRM, Kanban, Lead Gen, Project Flow, Storage, Video Meeting |

Verified roster:

- Joshua — owner.
- Chris Holmgren — admin.
- Justin — member.
- Joel Sechrist — member.
- Joshua Support — member.
- Mai Templo — member.
- Rob Stahura — member.
- Terry Austin — member.
- Travis Ballard — member.
- Von Peterman — member.

The former `Premium Products Online` workspace was transactionally merged into this team and removed on December 29. Do not recreate it or target imports at its retired ID. The merge preserved CRM, Kanban, Storage, Video Meeting, audit history, grants, invitations, and phone assignments. Reece and Allie are not active members.

Rollback bundle: `/var/backups/deepcanvas/team-merge-20261230T014057Z`.

Mai Templo was added as the tenth member on December 31. Her account exists; no password belongs in source or documentation. Account-operation backup: `/var/backups/deepcanvas/account-maitemplo-20261231T181438Z`.

## 6. Production CRM state

Latest verified count: **2,770 leads** in the unified workspace.

Completed and deployed:

- `c2b52a3` recovers from stale personal CRM view/filter state that could hide valid leads.
- `ae835fb` adds configuration version/timestamp handling so an explicitly newer pipeline/column configuration wins over an older collaborative snapshot.
- A production synthetic merge confirmed a deleted stage remained absent.
- Terry Austin's authenticated backend scope returned all 2,770 leads. His report was not resolved through data copying or user-specific access bypass.

Important behavior after this release: users may need to delete an already-resurrected unwanted option once after loading the fixed build. Subsequent older collaborative snapshots should not recreate it.

Unfinished cleanup:

- Production reported **108 columns** and **31 stage options** during verification.
- Product ownership wants the maintained catalog limited to: Name, Lead Name, Company, Email, Phone, Address, Stage, Created Time, Owner, Source, Score, OPM, Sale Value, Next Action, and Last Contact.
- This cleanup has not been executed. Do not delete data merely because a column is not visible; first inventory non-empty values, import mappings, saved views, agent/tool dependencies, and display configuration.
- Back up and obtain explicit approval for any destructive value removal. Prefer removing unused catalog/configuration entries while preserving lead payloads unless the data-removal scope is explicitly approved.

Likely files for CRM persistence/catalog work:

- `jiuwenclaw/pi_agent/state.py`
- `jiuwenclaw/web/src/components/FeatureWorkspace/CrmWorkspace.tsx`
- `jiuwenclaw/web/src/components/FeatureWorkspace/CrmWorkspace.css`
- `jiuwenclaw/web/src/stores/crmStore.ts`
- `jiuwenclaw/google_sheets_sync.py`
- `jiuwenclaw/qlabs_buyers_sync.py`
- `tests/unit_tests/test_crm_configuration_merge.py`

## 7. RingCentral and phone workspace

Managed assignments:

| Owner | Extension | Direct number | Assignment state |
|---|---:|---|---|
| Justin | 101 | `(512) 430-1235` | Row exists |
| Terry | 102 | `(512) 500-2785` | Row exists; refresh succeeded December 31 |
| Joel | 103 | `(512) 541-4073` | Row exists; authorization must be verified |
| Joshua | 104 | `(512) 559-6335` | Row exists; authorization must be verified |

All four assignments belong to the unified team. Assignment is not connection: a line only appears as usable when its distinct extension has a valid, correctly owned authorization. Never overwrite the pool with one global extension token.

Terry investigation result:

- Team/CRM authorization was correct and returned all 2,770 leads.
- His RingCentral extension ID is `2952157027` and the assigned line is `(512) 500-2785`.
- The access token was expired; the normal refresh flow renewed it.
- Final check found Terry's expected line and three usable caller IDs.
- All four managed assignment rows remained present.
- No Terry-specific permission bypass or duplicate data was added.

The earlier Joshua/Justin duplicate-extension connection cleanup is complete. Do not follow old instructions to delete Joshua's row again.

Deployed dialer features:

- RingCentral, Aircall, and SignalWire provider surfaces already supported by the application.
- Managed authorized caller-ID selection.
- Browser calls, mute, RingCentral hold, blind/warm transfer, teammate transfer, power dialing, and disposition.
- Tenant-scoped CRM contact search and add-contact workflow.
- Authenticated per-user Deep Canvas call history and filters.
- Fullscreen and viewport-safe desktop resizing.
- Audio output/input device selection and real microphone input meter.
- Responsive light/dark design.

Honest limitations:

- Local recent history is not a complete provider-side inbound call log.
- Voicemail and call recordings are unavailable placeholders because current RingCentral authorization does not grant those data APIs.
- Recording announcements and queue/caller presentation can be controlled by RingCentral account policy, not only application code.

Dialer files:

- `jiuwenclaw/web/src/components/Dialer/index.tsx`
- `jiuwenclaw/web/src/components/Dialer/style.css`
- Backend provider work: `jiuwenclaw/communications.py`
- Safety/isolation tests: `test_ringcentral_call_safety.py`, `test_ringcentral_company_isolation.py`

## 8. Team Messages

Deployed commits:

- `4e92280` — redesign and secure team messaging.
- `04553bc` — fix team chat viewport positioning.
- `b6e7e81` — make team chat a resizable floating window.

The production feature uses real team and private conversations with server-authorized attachments, notification/pin/archive/read preferences, personal clear-history cursors, search, member details, fullscreen/responsive behavior, and handoffs to Video Meeting and phone. Attachment downloads re-check authorization; one user's clear-history action does not erase another user's history.

Backup: `/var/backups/deepcanvas/team-chat-20261231T191335Z`.

Previous image: `deepcanvas-office:pre-team-chat-20261231T191335Z`.

Manual multi-user visual review remains appropriate at desktop/mobile widths and in both themes.

## 9. Commas Revenue Hub — local only

Product direction:

- Commas is a separate feature workspace, not an automatic flood into CRM.
- People, sales, subscriptions, affiliate intelligence, Deal Desk, Agent, and Settings live under the Commas feature.
- A user explicitly promotes selected people to CRM; the Commas source record remains intact and linked.
- Version 1 uses a team-scoped encrypted API key. Partner OAuth and official MCP can follow after the partnership is confirmed.
- Existing CRM columns are reused; first and last name stay together in the existing full-name field.

Implemented locally:

- Off-by-default backend/frontend feature flags and team feature grant.
- Explicit workspace/member/role validation.
- Encrypted sandbox/live API-key connections with masked status.
- Fixed-host provider client, safe timeouts/errors, normalization rules, and capability probe.
- Products, people, transactions, subscriptions, overview, pagination, and sync-health read models/UI.
- Reconciliation worker, database overlap lease, stale-run recovery, and timer/service templates.
- Opaque webhook endpoint, raw-body HMAC verification, encrypted durable inbox, replay/conflict handling, retries, registration/test/delete controls, and reconciliation repair.
- Single-person CRM promotion preview/confirmation, email-first then normalized-phone matching, ambiguity/conflict refusal, existing-field preservation, links, idempotency, safe audit, and responsive UI.

Verified locally before this handoff:

- 40 focused Commas backend tests passed.
- Frontend production builds passed with the feature flag disabled and enabled.
- Cross-workspace denial and concurrent replay paths are included.

Still required before Phase 4 exit:

1. Prove the promotion transaction path against production-equivalent PostgreSQL.
2. Add bulk promotion with a result for each selected record.
3. Add a tenant-safe open-in-CRM action.
4. Complete remaining webhook event normalization.
5. Continue later phases for affiliate intelligence, Deal Desk, and governed Chappie tools.

Nothing Commas-related has been committed, pushed, migrated, enabled, configured with a production key, registered as a production webhook, or deployed. The additive migration must not be run without explicit production approval, a verified backup, and exact rollback notes.

## 10. Current dirty working tree

At handoff, preserve these pre-existing local changes.

Modified:

- `DEVELOPER_HANDOFF.md`
- `deploy/.env.production.example`
- `docs/DEEP_CANVAS_CURRENT_STATE.md`
- `jiuwenclaw/app_web.py`
- `jiuwenclaw/team_up.py`
- `jiuwenclaw/web/src/components/FeatureWorkspace/featureRegistry.tsx`
- `jiuwenclaw/web/src/components/SessionSidebar/index.tsx`
- `jiuwenclaw/web/src/components/TeamSettings/TeamSettings.css`
- `jiuwenclaw/web/src/components/TeamSettings/index.tsx`
- `jiuwenclaw/web/src/components/TeamUp/index.tsx`
- `jiuwenclaw/web/src/stores/featureStore.ts`
- `jiuwenclaw/web/src/stores/index.ts`
- `jiuwenclaw/web/src/vite-env.d.ts`

Untracked implementation/planning files:

- `deploy/deepcanvas-commas-reconcile.service`
- `deploy/deepcanvas-commas-reconcile.timer`
- `deploy/migrations/20261229_merge_premium_into_joshua_justin.py`
- `deploy/migrations/20261230_add_commas_read_models.sql`
- `docs/COMMAS_REVENUE_HUB_DEVELOPMENT_PLAN.md`
- `jiuwenclaw/commas.py`
- `jiuwenclaw/commas_reconcile.py`
- `jiuwenclaw/web/src/components/FeatureWorkspace/CommasWorkspace.css`
- `jiuwenclaw/web/src/components/FeatureWorkspace/CommasWorkspace.tsx`
- `jiuwenclaw/web/src/stores/commasStore.ts`
- `tests/unit_tests/test_commas_crm_promotion.py`
- `tests/unit_tests/test_commas_foundation.py`
- `tests/unit_tests/test_commas_sync.py`
- `tests/unit_tests/test_commas_webhooks.py`
- `tests/unit_tests/test_merge_company_workspaces.py`

This document and the rewritten README are new documentation work from this handoff. Re-run `git status --short`; the list above is a snapshot, not permission to discard anything added later.

## 11. December 31 release evidence

CRM/dialer commits:

- `ae835fb` — make CRM configuration deletions durable.
- `fa83678` — redesign phone workspace with live CRM and call data.
- `61a5e58` — keep dialer resizable within viewport.

Production assets after the viewport hotfix:

- `assets/index-59dXtk6H.js`
- `assets/index-ChYppb3N.css`

Recorded checks:

- Clean frontend production build: passed.
- RingCentral safety/isolation tests: **8 passed**.
- Dialer `git diff --check`: passed.
- Production synthetic CRM merge: deleted stage absent.
- Terry CRM scope: **2,770 leads**.
- Terry assigned line: present after token refresh.
- Terry usable caller-ID count: **3**.
- Production container health: healthy.
- Public health: `{"ok": true, "service": "deepcanvas-web"}`.

Tooling caveats:

- ESLint dependencies and a lint script exist, but no ESLint configuration is checked in. The lint command fails before source analysis and must not be reported as a pass.
- Frontend build reports the existing bundle-size warning.
- Docker/npm audit output reported unresolved dependency vulnerabilities; perform a controlled compatibility/security upgrade, not `npm audit fix --force` on the production branch.
- The Docker build pulls unpinned upstream/dependency content, so identical source does not guarantee an identical artifact.

## 12. Production hosting and deployment reality

| Item | Value |
|---|---|
| VPS | Hostinger, `179.66.130.4` |
| SSH user | `root` |
| Local key | `%USERPROFILE%\.ssh\deepcanvas_hostinger_ed25519` |
| App root | `/opt/deepcanvas/app` |
| Compose | `/opt/deepcanvas/app/deploy/compose.hostinger.yaml` |
| Environment | `/opt/deepcanvas/app/deploy/.env.production` |
| Runtime | `/var/lib/deepcanvas` |
| Containers | `deepcanvas-app`, `deepcanvas-db`, `deepcanvas-caddy` |

The production application root is not a clean Git checkout. The frontend dist is bind-mounted into multiple runtime locations, and `communications.py` is also bind-mounted. A GitHub push does not deploy production, and a production file copy does not update GitHub.

The older `deepcanvas.app` host at `187.7.24.208` is separate. Do not treat it as the current database or OAuth callback host.

## 13. Backups and rollback anchors

December 31 backups:

- Terry/RingCentral pre-refresh database: `/var/backups/deepcanvas/terry-crm-ringcentral-20261231T234250Z/database.dump`.
- CRM/dialer release bundle: `/var/backups/deepcanvas/crm-dialer-20261231T234326Z`.
  - Includes database dump, deployed frontend/source archive, environment copy, runtime archive, and checksums.
- Pre-release image: `deepcanvas-office:pre-crm-dialer-20261231T234326Z`.
- Dialer viewport hotfix frontend backup: `/var/backups/deepcanvas/dialer-viewport-20261231T235400Z/frontend-before.tgz`.

Rollback principles:

1. Stop and identify whether the defect is frontend, source, image, database, runtime, or provider configuration.
2. Restore only the affected artifact when possible.
3. Recreate the app using the preserved prior image for a complete application rollback.
4. Validate public assets, app health, logs, login, CRM, and phone after rollback.
5. Never restore a full database over live production merely to recover one row. Restore the dump to a temporary database and extract/compare the targeted data.

The production copy of `deploy/backup.sh` has CRLF damage and is not trusted until repaired and restore-tested. A local backup on the same VPS is not sufficient disaster recovery; verify off-server/Hostinger snapshots.

## 14. Active P0 and operational risks

1. Verify all four RingCentral extensions have distinct valid authorizations and complete real inbound/outbound/reject tests.
2. Audit RingCentral queue, forwarding, ringing, recording-notice, and caller-presentation settings.
3. Complete CRM catalog cleanup safely; preserve customer data and prove deleted options do not return for multiple users.
4. Repair QLabs upstream `401 Unauthorized`; the timer targeting is correct, but the provider credential is not.
5. Verify Google Calendar/Gmail from actual Chappie tool execution, not a connection badge.
6. Add canonical CRM concurrency/deduplication/import job auditing and note/date-range visibility regression tests.
7. Repair and restore-test backups; add off-server recovery.
8. Add CI, ESLint configuration, secret scanning, dependency audit/remediation, and reproducible pinned builds.
9. Complete public SaaS account recovery, invitation lifecycle, centralized permissions, rate limits, observability, retention/export/delete policy, and release automation.
10. Verify Meta Purchase tracking status before claiming the Commas payment requirement is complete.

## 15. Recommended next development sequence

If returning to Commas:

1. Re-read the Commas plan and inspect the dirty diff without formatting unrelated files.
2. Run the four focused Commas test files and both flag-state frontend builds to re-establish the baseline.
3. Create a disposable PostgreSQL environment and prove create/link/replay/concurrency rollback semantics.
4. Implement bulk preview/promotion using the existing single-person service; return created/linked/already-linked/conflicted/failed per person.
5. Implement open-in-CRM from a server-validated team/person/link, never a raw cross-team lead ID.
6. Add/update focused tenant, role, stale-state, replay, and PostgreSQL tests.
7. Update the Commas plan work log and this handoff.
8. Review the complete diff and secret/customer-data scan before any commit.
9. Keep production blocked until explicit authorization and the Phase 8/9 gates pass.

If working on CRM cleanup first:

1. Take read-only production inventory and prepare a proposed removal report.
2. Distinguish empty catalog entries from non-empty lead fields.
3. Obtain explicit approval for the exact mutation set.
4. Back up and verify restore listing/checksums.
5. Add a migration/repair command with dry-run and explicit team ID.
6. Test stale-client/config merge behavior and two-user persistence.
7. Deploy narrowly, smoke-test, and document rollback.

If working on phone first:

1. Do not delete assignment rows.
2. Inspect non-secret connection metadata for extensions 101–104.
3. Reconnect only the exact extension whose authorization is unusable.
4. Run the one-line-at-a-time real call matrix and record results.
5. Change application code only for a reproduced application defect; provider administration is a separate workstream.

## 16. Standard verification commands

```powershell
git status --short
git log -15 --oneline

cd jiuwenclaw/web
npm.cmd run build

cd ..\..\..
.\.venv\Scripts\python.exe -m pytest -q <focused-tests>
git diff --check
git status --short
```

For Commas baseline:

```powershell
.\.venv\Scripts\python.exe -m pytest -q `
  tests/unit_tests/test_commas_foundation.py `
  tests/unit_tests/test_commas_sync.py `
  tests/unit_tests/test_commas_webhooks.py `
  tests/unit_tests/test_commas_crm_promotion.py
```

For RingCentral safety:

```powershell
.\.venv\Scripts\python.exe -m pytest -q `
  tests/unit_tests/test_ringcentral_call_safety.py `
  tests/unit_tests/test_ringcentral_company_isolation.py
```

For CRM configuration persistence:

```powershell
.\.venv\Scripts\python.exe -m pytest -q tests/unit_tests/test_crm_configuration_merge.py
```

Report exact command output. Do not turn an older passing count into a claim about a later edit.

## 17. Completion/reporting template

Every handoff should state:

- Local files changed.
- Tests/build/lint actually run and their exact results.
- Commit ID, or explicitly no commit.
- Remote push status.
- Database migration status.
- Production deployment status.
- Provider/external configuration status.
- Backup path and verification.
- Health/log/smoke-test evidence.
- Rollback steps.
- Known limitations and next action.

Do not say “pushed” when only committed, “deployed” when only pushed, “connected” when only configured, or “fixed” when only the UI changed.
