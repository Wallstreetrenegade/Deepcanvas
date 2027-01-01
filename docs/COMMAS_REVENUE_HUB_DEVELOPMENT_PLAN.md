# Deep Canvas Commas Revenue Hub: Product and Development Plan

Last updated: **December 31, 2026 (America/Chicago)**

Status: **Phase 4 CRM promotion is in progress locally; PostgreSQL transaction proof, bulk actions, and CRM open action remain**

Production status: **No Commas changes deployed**

Remote status: **No Commas changes pushed**

This is the durable working plan for the Deep Canvas integration with **Commas (formerly FanBasis)**. Update the status, decisions, completed checkboxes, test evidence, migrations, and rollback notes here as work progresses so development can safely resume after an interruption.

For the exact repository/production boundary and the dirty-file continuation point, also read `docs/DEEP_CANVAS_ENGINEERING_HANDOFF_2026-12-31.md`. December 31 CRM, phone, team-chat, and production incident work did not deploy, migrate, commit, or push any Commas code.

## 1. Product decision

Commas will be a new, standalone feature under **Features**. It will not automatically pour all Commas buyers, subscribers, or prospects into the existing CRM.

The Commas workspace will own its own team-scoped commerce data:

- People: buyers, subscribers, customers, and prospects available from Commas.
- Sales: transactions, products, discounts, refunds, disputes, and order bumps.
- Subscriptions: active, trialing, past-due, recovered, canceled, renewed, and completed subscriptions.
- Affiliate intelligence: attributed revenue, commissions, refunds, disputes, product performance, and quality indicators.
- Deal Desk: checkout links, subscription offers, discounts, and later invoices or embedded checkout.
- Agent: Chappie analysis and approved actions over the team's Commas data.

Users may deliberately select a Commas person and choose **Add to CRM**. That operation creates or links a CRM contact while retaining the original Commas record and its history. It is a linked promotion, not a destructive move.

Version 1 will use a Commas API key. OAuth, official partner installation, and official Commas MCP support may replace or supplement API-key authentication after the partnership is confirmed.

## 2. Non-negotiable constraints

- Every Commas connection and record is scoped to one validated Deep Canvas team.
- The live users are now consolidated under `Joshua + Justin`, but the product remains multi-tenant: one workspace must never see another workspace's Commas keys, people, sales, subscriptions, offers, webhook events, CRM links, reports, or agent results.
- A client-provided team ID is only a workspace selector. The backend must independently verify membership, feature access, and role for every request.
- API keys and webhook secrets are encrypted server-side and are never returned to the browser, stored in `localStorage`, inserted into `feature_state`, sent to the model, or written to logs/audit summaries.
- Commas commerce data is server-authoritative. It must not use the current browser snapshot-mirroring pattern used by some older features.
- The existing CRM structure and columns remain unchanged. A promoted person uses the existing full-name field and existing CRM fields only.
- No fake production records or fabricated connection states will be used.
- External write actions require role checks, idempotency protection, and appropriate confirmation.
- No production push, migration, deployment, key configuration, or webhook registration occurs until Joshua explicitly approves it.
- Before any production change, create database, runtime, source/environment, and frontend backups and record exact rollback steps.

## 3. Version 1 product scope

### 3.1 Navigation and tabs

Display name: **Commas**

Internal feature key: **`commas`**

Planned tabs:

1. **Overview**
   - Gross revenue, net revenue where available, sales, subscription metrics, refunds, disputes, commissions, and recent activity.
   - Date, product, affiliate, and status filters.
   - Last successful synchronization and visible sync-health warnings.
2. **People**
   - Buyers, customers, and subscribers with contact information, total spend, purchases, subscription state, affiliate attribution, and CRM-link state.
   - Single and bulk **Add to CRM** actions.
3. **Sales**
   - Transactions and product purchases with amount, currency, status, payment type, product, discount, affiliate, refund/dispute state, and timestamps.
4. **Subscriptions**
   - Subscription status, current period, product, amount, customer, renewal history, and recovery state.
5. **Affiliates**
   - Revenue and commission attribution from available payment data.
   - Rankings, refund/dispute rates, product mix, and quality indicators.
   - Version 1 must clearly label metrics that are unavailable without partner-only affiliate APIs.
6. **Deal Desk**
   - Create hosted one-time or subscription checkout links.
   - Attach Deep Canvas string metadata to preserve team, CRM, campaign, and creator context.
   - Add discounts, trials, expiration, and supported order bumps/upsells when the selected API supports them.
7. **Agent**
   - Suggested prompts, recent approved agent actions, and permission explanations.
   - Uses the same backend services and authorization as the normal UI.
8. **Settings**
   - Connect/replace/test/disconnect API key.
   - Sandbox/live environment selection with an always-visible environment badge.
   - Scope status, webhook status, last sync, reconciliation status, and diagnostics.

### 3.2 Explicitly deferred from the first safe release

- Direct charges against saved payment methods.
- Agent-initiated refunds or invoice marking without a separately approved confirmation flow.
- Automatic promotion of all Commas people into CRM.
- Full affiliate onboarding, link/click tracking, payout management, or commission-rule management until Commas supplies the necessary partner APIs.
- Dependency on the interim third-party-hosted Commas MCP endpoint.
- Multi-provider marketplace packaging and partner OAuth installation.
- Production Meta tracking until its exact browser/server design and consent behavior are approved and tested.

## 4. Core user journeys

### 4.1 Connect a team

1. An owner/admin opens Commas Settings in an explicit workspace.
2. The UI submits the API key and environment over authenticated HTTPS.
3. The backend validates membership, management role, and the `commas` feature grant.
4. The backend tests the credential against a low-risk read endpoint.
5. The key is encrypted with a stable production encryption key bound to the team/connection.
6. The response contains only status, environment, masked fingerprint, scopes/capabilities, and test timestamps.
7. The initial backfill is queued; the UI never waits synchronously for the full import.

### 4.2 Synchronize commerce data

1. Initial backfill imports supported products, customers, transactions, subscribers/subscriptions, checkout sessions, and invoices when supported.
2. A signed webhook is persisted before returning success.
3. A background worker normalizes the event and updates team-scoped read models.
4. A reconciliation job polls authoritative API endpoints because Commas webhooks are documented as at-most-once without retry.
5. Duplicate webhook IDs and repeated API results are idempotent.
6. Failures remain visible in Sync Health and can be safely retried.

### 4.3 Add a Commas person to CRM

1. A permitted user selects one or more people and requests **Add to CRM**.
2. The backend loads those people using both `team_id` and external ID.
3. The backend compares normalized email first, normalized phone second, and never merges solely on a common name.
4. A preview reports one of:
   - Create a new CRM lead.
   - Link to one unambiguous existing lead.
   - Conflict requiring the user to choose.
   - Already linked; no new action required.
5. The user selects CRM owner, stage, source/tags, or confirms the proposed existing link.
6. The backend performs an atomic/idempotent CRM mutation and stores the Commas-to-CRM link.
7. The Commas person remains in People with a linked CRM indicator.
8. Repeating the request returns the existing link rather than duplicating the lead.

Promotion field mapping for Version 1:

| Commas value | Existing CRM field | Rule |
|---|---|---|
| Full buyer/customer name | `name` | First and last name remain together |
| Email | `email` | Trimmed and lowercased for matching |
| Phone | `phone` | Stored in existing display format; normalized only for matching |
| Product/offer label | `leadName` | Use the most relevant real product/offer name |
| Provider | `source` | `Commas` |
| Verified spend | `saleAmount` | Only actual verified amount; no estimates |
| Address | `address` | Only when supplied by Commas |
| Creation/purchase time | `createdAt` | Preserve actual upstream time where available |
| Commas context | Existing notes/tags/custom fields only if already supported | Do not create new CRM columns |

### 4.4 Create an offer from Deal Desk

1. A sales operator chooses a Commas person or a linked CRM contact.
2. Deep Canvas loads real products and applicable offer options from the team's Commas account.
3. The user configures one-time/subscription type, price supported by the API, trial, discount, expiration, and supported additions.
4. The backend validates the payload and writes a pending action audit.
5. After required confirmation, the backend creates the checkout with a unique idempotency key and Deep Canvas metadata.
6. The resulting URL is displayed and may later be passed to connected email/SMS workflows.
7. Payment webhooks connect the sale back to the person, offer, affiliate, and CRM record where linked.

### 4.5 Chappie agent access

Initial read prompts:

- Which affiliates generated the most net revenue this month?
- Show buyers who spent more than a selected amount and are not in CRM.
- Which subscriptions are past due?
- What has this customer purchased?
- Compare refund and dispute rates by product or affiliate.

Initial write prompts:

- Prepare a checkout link for this customer.
- Add these selected people to CRM.
- Prepare a discount for approval.

Version 1 write tools must return a preview and confirmation token before any external write. High-risk actions such as charge, refund, cancel, void, mark paid, upgrade, extend, or delete remain disabled until separately implemented and approved.

## 5. Architecture

```text
Commas REST API + signed webhooks
                 |
                 v
Team-scoped Commas service and encrypted connection
                 |
        +--------+---------+
        |                  |
        v                  v
Durable webhook inbox   Reconciliation/sync jobs
        |                  |
        +--------+---------+
                 v
Team-scoped normalized Commas read models
        +--------+---------+----------------+
        |                  |                |
        v                  v                v
Commas feature UI   CRM promotion service   Chappie tools
```

### 5.1 Backend boundaries

Create a dedicated module instead of adding provider logic directly to `app_web.py`:

- `jiuwenclaw/commas.py`: schema, connection service, API client, normalization, sync, webhook processing, CRM promotion, offers, authorization helpers, and audit operations. Split into a package later if the module becomes too large.
- `jiuwenclaw/app_web.py`: thin authenticated HTTP route dispatch plus the public webhook entry point that preserves raw request bytes.
- `jiuwenclaw/agentserver/tools/commas_tools.py`: governed Chappie tools calling the same service layer.
- A worker/timer entry point for reconciliation; exact deployment shape is chosen before implementation.

Do not put API keys into `feature_state`, frontend state, query strings, agent arguments, or MCP configuration visible to users.

### 5.2 Workspace resolution

The existing shared-feature helper can select the first team grant, which is insufficient for a user who belongs to multiple workspaces. Commas requests must carry an explicit workspace selection and then pass this backend sequence:

1. Authenticate the user/session.
2. Load membership for the requested workspace.
3. Verify the workspace has the `commas` feature grant.
4. Verify the member role permits the requested capability.
5. Query every Commas table with that validated `team_id` and, where relevant, `connection_id`.

No Commas query may load by external customer, transaction, subscription, checkout, or event ID alone.

### 5.3 Proposed additive data model

This plan uses new PostgreSQL tables rather than altering existing CRM or shared-feature tables. The additive migration was created locally after implementation authorization; it has not been run in production.

Every tenant-owned table includes `team_id` and appropriate composite uniqueness/indexing:

- `commas_connections`
  - Team, environment, encrypted API key, key fingerprint, connection status, capability/scopes snapshot, creator, test/sync timestamps.
- `commas_webhook_subscriptions`
  - Connection, Commas subscription ID, endpoint identity, encrypted signing secret if supplied, subscribed event types, status.
- `commas_webhook_events`
  - Team, connection, unique event UUID, type, protected raw payload, received/processed timestamps, processing state, attempts, safe error summary.
- `commas_sync_cursors`
  - Team, connection, resource kind, cursor/watermark, last successful reconciliation, safe error state.
- `commas_sync_runs`
  - Team, connection, type, status, counts, start/end, safe error summary.
- `commas_people`
  - Team, connection, stable external ID, identity/contact fields, normalized match fields, aggregate fields, upstream timestamps, last synchronized time.
- `commas_products`
  - Team, connection, stable external IDs, title/type/status/pricing fields returned by the API, last synchronized time.
- `commas_transactions`
  - Team, connection, transaction/payment IDs, person/product links, amount in normalized minor units, currency, status/type/method, discount, affiliate/commission, refund/dispute facts, upstream timestamps.
- `commas_subscriptions`
  - Team, connection, external subscription/person/product IDs, status, trial/period/cancellation fields, normalized amounts/currency, timestamps.
- `commas_checkout_sessions`
  - Team, connection, external session ID, creator, linked person/CRM lead, type/status, safe URL/metadata, idempotency key, timestamps.
- `commas_invoices`
  - Deferred until invoice support is enabled and sandbox/production behavior is verified.
- `commas_crm_links`
  - Team, Commas connection/person ID, CRM lead ID, link method, actor, timestamps, unique link constraints.
- `commas_action_audit`
  - Team, actor, action, target type/ID, confirmation state, outcome, idempotency key, safe argument summary, timestamps.

Money is stored internally as integer minor units plus uppercase ISO currency. Provider responses that return dollars/decimal strings are normalized at the API boundary. Raw provider IDs are treated as opaque strings because Commas endpoints use inconsistent numeric and hash identifiers.

### 5.4 Credential encryption

- Add a stable `COMMAS_CREDENTIAL_ENCRYPTION_KEY` production secret or use an approved centralized credential master key after reviewing current runtime compatibility.
- Bind encrypted values to connection/team context where the chosen crypto helper supports associated context.
- Fail closed when the key is missing or incorrect.
- Never silently delete an unreadable connection. Mark it as requiring reconnection and preserve non-secret historical data.
- Rotation requires a documented re-encryption procedure before changing the production key.

### 5.5 API client requirements

- Production base: current Commas/FanBasis public API base documented by Commas.
- Sandbox base: `https://api-sandbox.commas.net` unless Commas changes it.
- `x-api-key` authentication from server memory only.
- Explicit connect/read timeouts and bounded retries only for safe/idempotent reads.
- Respect `Retry-After` and provider rate limits.
- HTTP status plus safe provider message handling; never rely on a machine error code that the API does not supply.
- Generate and persist idempotency keys for supported writes; do not assume the provider's short replay window is sufficient for Deep Canvas deduplication.
- Sanitize URLs and errors before logging.
- Never retry a non-idempotent write unless Deep Canvas can prove the prior result.

### 5.6 Webhook reliability

- Use the raw request bytes for HMAC-SHA256 verification and a constant-time comparison.
- Resolve the opaque connection endpoint before accepting the event.
- Reject invalid signatures without storing the untrusted payload as a valid event.
- Persist a verified event before returning HTTP 200.
- Deduplicate on provider event UUID within the connection/team.
- Queue processing separately from request acknowledgment.
- Support both documented real event envelopes and known test-payload differences without treating an unsigned flat body as production-valid.
- Reconcile periodically because failed or timed-out Commas deliveries are not automatically redelivered.
- Store only required payloads, apply a retention policy, and never log full buyer/payment payloads.

## 6. Authorization model

| Capability | Viewer | Member | Admin | Owner |
|---|---:|---:|---:|---:|
| View dashboards/people/sales/subscriptions | Yes | Yes | Yes | Yes |
| Export data | No initially | No initially | Yes | Yes |
| Add/link people to CRM | No | Yes | Yes | Yes |
| Prepare Deal Desk offer | No | Yes | Yes | Yes |
| Confirm checkout/discount creation | No | Yes, if enabled | Yes | Yes |
| Connect/test/replace/disconnect API key | No | No | Yes | Yes |
| Configure webhooks/sync | No | No | Yes | Yes |
| Refund/charge/cancel/void/upgrade/extend | Disabled V1 | Disabled V1 | Disabled V1 | Disabled V1 |

All agent tools must be added to `agent_governance.py` with explicit capability and feature mapping. Unknown tools remain denied. Audit summaries record identifiers and field names, not API keys, personal message bodies, or full customer payloads.

## 7. Planned HTTP/service surface

Exact payloads will be specified in implementation tests before route code is written.

Authenticated team-scoped routes:

- `GET /api/v1/features/commas/connection`
- `POST /api/v1/features/commas/connection`
- `POST /api/v1/features/commas/connection/test`
- `DELETE /api/v1/features/commas/connection`
- `GET /api/v1/features/commas/overview`
- `GET /api/v1/features/commas/people`
- `GET /api/v1/features/commas/sales`
- `GET /api/v1/features/commas/subscriptions`
- `GET /api/v1/features/commas/affiliates`
- `GET /api/v1/features/commas/sync-health`
- `POST /api/v1/features/commas/sync`
- `POST /api/v1/features/commas/crm-promotion-preview`
- `POST /api/v1/features/commas/crm-promote`
- `POST /api/v1/features/commas/offers/preview`
- `POST /api/v1/features/commas/offers/confirm`

Public provider callback:

- `POST /api/v1/integrations/commas/webhooks/{opaque_connection_endpoint}`

Pagination, filters, sort fields, and maximum page sizes must be server validated. Responses never include encrypted keys, signing secrets, raw authorization headers, or unrestricted raw webhook bodies.

## 8. Frontend plan

Likely existing files to modify:

- `jiuwenclaw/web/src/stores/featureStore.ts`
- `jiuwenclaw/web/src/components/SessionSidebar/index.tsx`
- `jiuwenclaw/web/src/components/FeatureWorkspace/featureRegistry.tsx`
- `jiuwenclaw/web/src/stores/index.ts`

Likely new files:

- `jiuwenclaw/web/src/components/FeatureWorkspace/CommasWorkspace.tsx`
- `jiuwenclaw/web/src/components/FeatureWorkspace/CommasWorkspace.css`
- `jiuwenclaw/web/src/stores/commasStore.ts`
- Optional smaller tab components under `FeatureWorkspace/commas/` if the main workspace becomes too large.

Frontend requirements:

- Lazy-load the Commas bundle.
- Use server data as authoritative; browser state stores filters, selected tab, pagination, and safe cached display data only.
- Provide loading, empty, partial-sync, error, reconnect, permission-denied, sandbox, success, and stale-data states.
- Never imply connected based on a local toggle.
- Preserve the existing application shell and avoid broad shared CSS changes.
- Work in light/dark themes and desktop/constrained widths.
- Use accessible tables, buttons, dialogs, focus handling, and confirmation text.

## 9. Backend and agent files

Likely existing files to modify:

- `jiuwenclaw/team_up.py` — add `commas` to shareable/team-granted features only after authorization design tests exist.
- `jiuwenclaw/app_web.py` — thin routes and raw webhook entry point.
- `jiuwenclaw/agent_governance.py` — Commas tool capability, tenant resolution, confirmation, and safe auditing.
- `jiuwenclaw/agentserver/tools/features_tools.py` — catalog visibility/summary only if appropriate.
- Agent tool registration entry point identified during implementation.
- `deploy/.env.production.example` — names and descriptions only; never real secrets.
- Deployment/timer files if reconciliation runs as a separate scheduled service.

Likely new files:

- `jiuwenclaw/commas.py`
- `jiuwenclaw/agentserver/tools/commas_tools.py`
- `tests/unit_tests/test_commas_api_client.py`
- `tests/unit_tests/test_commas_connections.py`
- `tests/unit_tests/test_commas_tenant_isolation.py`
- `tests/unit_tests/test_commas_webhooks.py`
- `tests/unit_tests/test_commas_sync.py`
- `tests/unit_tests/test_commas_crm_promotion.py`
- `tests/unit_tests/test_commas_agent_tools.py`
- Frontend store/component tests in the existing frontend test structure, adding a runner only if the project already supports it or the addition is approved.

## 10. Development phases and gates

### Phase 0 — plan and architecture

- [x] Review current-state, handoff, README, Git status/history, and relevant code/tests.
- [x] Review public Commas REST, webhook, checkout, embedded SDK, and MCP documentation.
- [x] Decide standalone Commas workspace with manual CRM promotion.
- [x] Decide API-key authentication for Version 1.
- [x] Joshua accepts this written plan and authorizes Phase 1 foundation work.
- [x] Approve the additive schema and workspace-selection approach before migration work.

Exit gate: plan accepted; no unresolved security or data-ownership decision.

### Phase 1 — safe feature shell and contracts

- [x] Complete normalized provider ID/money/time rules with explicit money units, opaque provider IDs, and UTC timestamps.
- [x] Add `commas` feature key/grant with isolation tests first.
- [x] Add lazy-loaded Commas workspace shell and tabs using honest disconnected/empty states.
- [x] Add the first status service/route contract and focused payload tests before live provider calls.
- [x] Add off-by-default backend and frontend feature flags.

Exit gate: build passes; feature is isolated, empty, and non-destructive; no keys or external writes.

### Phase 2 — connection, schema, and read synchronization

- [x] Create reviewed additive migration/new tables.
- [x] Implement encrypted team/environment connection storage and masked status responses.
- [x] Implement an allowlisted API client with sandbox/live separation, bounded responses, and safe timeouts/errors.
- [x] Implement API-key connection test and initial read capability reporting through the documented products endpoint.
- [x] Implement initial read-only backfill for agreed resources.
- [x] Implement paginated People, Sales, Subscriptions, Overview, and Sync Health endpoints/UI.
- [x] Add reconciliation job and observable run records.

Exit gate: sandbox data persists across refresh/login, remains isolated between teams, and reports failures honestly.

### Phase 3 — signed webhooks and event processing

- [x] Implement raw-body signature verification.
- [x] Implement durable inbox, deduplication, async processing, and retries.
- [ ] Normalize payment/subscription/refund/dispute events.
- [x] Add webhook registration/status/test controls where supported.
- [x] Prove reconciliation repairs an intentionally missed webhook.

Exit gate: duplicate, out-of-order, invalid-signature, dropped-delivery, and test-vs-live payload cases pass.

### Phase 4 — CRM promotion

- [x] Implement server-side promotion preview and conflict model.
- [ ] Complete atomic/idempotent create/link operation. The recoverable local path, replay protection, and concurrent same-key behavior are implemented; PostgreSQL transaction proof remains.
- [x] Add the single-person People action with explicit preview and confirmation.
- [ ] Add bulk People actions with per-record result reporting.
- [x] Preserve full name in one CRM field and use only existing CRM columns.
- [x] Preserve existing CRM notes, stage, owner, edits, and columns when linking.
- [ ] Add CRM backlink/open action without exposing another team.

Exit gate: promotion tests pass for create, exact match, ambiguous match, already linked, replay, stale CRM snapshot, and cross-team attack.

### Phase 5 — Affiliate Intelligence

- [ ] Build attributed revenue and commission summaries from verified transaction data.
- [ ] Add product/date/affiliate filters and quality indicators.
- [ ] Clearly distinguish gross revenue, refund-adjusted revenue, commission, and unavailable metrics.
- [ ] Document missing partner API capabilities for the Commas partnership presentation.

Exit gate: totals reconcile to imported transactions for the same filters and currency boundaries.

### Phase 6 — Deal Desk

- [ ] Load selectable real products/options.
- [ ] Implement offer preview and confirmation token.
- [ ] Create checkout sessions with Deep Canvas metadata and idempotency.
- [ ] Persist checkout records and connect purchase events to their origin.
- [ ] Add optional Gmail/SMS handoff only through existing confirmed delivery workflows.

Exit gate: sandbox offer creation works end to end and a successful payment connects to the correct team/person/CRM link.

### Phase 7 — Chappie tools

- [ ] Add read-only tools first.
- [ ] Add CRM promotion preview/confirmation tool.
- [ ] Add checkout/discount preview/confirmation tools.
- [ ] Enforce feature grants, team membership, roles, and audit on direct tool invocation.
- [ ] Ensure prompts/results never expose credentials or another team's data.
- [ ] Keep raw remote MCP disabled unless a stable official partner endpoint and security model are approved.

Exit gate: UI and agent return the same authorized facts; direct unauthorized calls fail and are audited.

### Phase 8 — hardening and partner demonstration

- [ ] Validate light/dark themes and responsive layouts.
- [ ] Run production-equivalent PostgreSQL migrations in a disposable environment.
- [x] Run focused backend suite and frontend build.
- [x] Scan changed/staged files for secrets and private customer data.
- [ ] Prepare a deterministic sandbox demo journey with no fake production data.
- [ ] Document partner-only API asks and Version 2 roadmap.
- [ ] Record backup, rollout, smoke-test, and rollback commands.

Exit gate: Joshua accepts the local/staging demonstration and separately authorizes any production work.

### Phase 9 — production release (blocked pending explicit approval)

- [ ] Receive explicit production authorization.
- [ ] Confirm exact commit/artifact and migration set.
- [ ] Back up PostgreSQL, `/var/lib/deepcanvas`, deployed source/environment, and frontend assets.
- [ ] Record and verify rollback procedure before deployment.
- [ ] Apply additive migrations and deploy feature disabled.
- [ ] Enable for one approved workspace/environment first.
- [ ] Run owner/member and two-workspace isolation smoke tests.
- [ ] Verify public health, logs, assets, webhook acceptance, sync, CRM promotion, and one sandbox/live-approved offer flow.
- [ ] Expand enablement only after evidence is recorded.

## 11. Test plan

### 11.1 Tenant and permission tests

- Workspace A cannot list, retrieve, infer, promote, or mutate Workspace B Commas objects and vice versa.
- Supplying another team's ID, connection ID, customer ID, transaction ID, webhook endpoint, CRM lead ID, or checkout ID is denied/not found.
- A multi-workspace user must choose a validated active workspace; no silent first-team selection.
- Viewer writes fail through direct backend and direct agent calls.
- Members cannot manage API keys/webhooks.
- Disabling the feature grant blocks routes and tools even if the UI is bypassed.

### 11.2 Credential tests

- Ciphertext never embeds plaintext.
- Credential decrypts only in its bound team/connection context.
- Missing/wrong encryption key fails closed and produces reconnect-required state without deleting history.
- API responses and logs never contain the key.
- Sandbox and live keys cannot be accidentally interchanged.

### 11.3 Webhook/sync tests

- Correct raw-body HMAC passes; altered body, wrong secret, missing signature, and malformed signature fail.
- Replayed event UUID produces one business mutation.
- Out-of-order payment/subscription events converge correctly.
- Flat test payload and real envelope are handled only in their intended paths.
- Provider timeout does not cause an unsafe duplicated write.
- Missed webhook is repaired by reconciliation.
- Cursor restart resumes without skipping or duplicating records.
- Money, time zones, numeric IDs, and hash IDs normalize consistently.

### 11.4 CRM promotion tests

- New person creates one valid lead using the existing schema.
- Full name remains in the single existing name field.
- Matching is email-first and normalized-phone-second.
- Name-only collision does not auto-merge.
- Ambiguous email/phone collision requires a decision.
- Repeated and concurrent promotion is idempotent.
- Existing notes, owner, stage, called state, user edits, columns, and ordering survive.
- A stale browser CRM snapshot cannot remove a promoted lead.
- Bulk operation reports created, linked, skipped, conflicted, and failed counts.

### 11.5 Agent/action tests

- Read tools return only the active validated team's data.
- Write tools preview without executing.
- Confirmation token is user/team/action-bound, single-use, and expires.
- Tool governance blocks unknown, viewer, cross-team, and disabled-feature actions.
- Audit records contain safe structure/identifiers but no keys or full customer payloads.

### 11.6 Frontend and regression tests

- Feature navigation does not change existing CRM, Kanban, Storage, Lead Gen, Project Flow, Video Meeting, Chat, Settings, or Dialer behavior.
- Loading, empty, error, disconnected, stale, denied, sandbox, partial-sync, and success states render correctly.
- Light and dark themes retain layout and readable contrast.
- Desktop and constrained viewports scroll correctly.
- Refresh/logout/login and a second authorized member show durable server state.
- Required baseline commands:

```powershell
cd jiuwenclaw/web
npm.cmd run build

cd ..\..\..
.\.venv\Scripts\python.exe -m pytest -q <focused Commas and affected regression tests>
git diff --check
git status --short
```

## 12. Protecting the current build

- Work in narrow phases with reviewable diffs and focused local commits only after implementation is authorized.
- Do not refactor unrelated integration, CRM, feature-navigation, phone, or deployment code while adding Commas.
- Add routes by delegating to a dedicated service rather than expanding `app_web.py` with provider logic.
- Use an off-by-default feature flag and explicit team grant during rollout.
- Use additive tables only; do not alter existing CRM columns or repurpose `feature_state`.
- Preserve all unrelated working-tree changes discovered during each phase.
- Run the current focused regressions whenever tenant resolution, CRM persistence, agent governance, or application navigation changes.
- Never interpret a passing UI build as proof of backend connection, authorization, persistence, or synchronization.

## 13. Rollback strategy

Before production, replace this section with exact verified commands for the chosen release.

Logical rollback order:

1. Disable `DEEPCANVAS_COMMAS_ENABLED` and/or remove only the `commas` team grant.
2. Stop the Commas reconciliation worker/timer.
3. Disable Commas webhook subscriptions at the provider if required.
4. Roll back the application artifact to the known prior version.
5. Leave additive Commas tables intact initially to avoid destructive data loss.
6. Restore PostgreSQL/runtime data only if a migration or processing defect corrupted existing state.
7. Revoke/rotate affected Commas API keys if credential exposure is suspected.

No rollback may delete existing CRM, feature, team, user, phone, Google, memory, or communication data. Dropping Commas tables is a separate destructive operation requiring explicit approval and a verified backup.

## 14. Partnership demonstration and Version 2 story

The first partnership presentation should show real sandbox/provider data through this sequence:

1. Connect a team-scoped Commas API key.
2. Synchronize people, transactions, subscriptions, and affiliate attribution.
3. Ask Chappie for revenue/affiliate/customer analysis.
4. Select high-value people and safely add/link them to CRM.
5. Create a tailored checkout/subscription offer in Deal Desk.
6. Receive a signed payment webhook and show the sale reflected in Commas, the linked CRM context, affiliate analytics, and agent reporting.

Partner API requests for Version 2:

- OAuth partner install and deauthorization lifecycle.
- Stable official MCP endpoint, OAuth/resource model, and service expectations.
- Affiliate directory/onboarding, link/code creation, click/impression, attribution-window, commission-rule, clawback, and payout APIs.
- Webhook retries, replay/event history, signing-key rotation, source details, and delivery diagnostics.
- Fine-grained read/write scopes.
- Marketplace/embedded launch and SSO context.
- Sandbox parity, invoicing support, rate limits, and versioning/deprecation policy.

## 15. Open decisions requiring product approval

- [ ] Final user-facing name: `Commas`, `Commas Revenue Hub`, or another approved label.
- [ ] Which workspace receives the Version 1 `commas` feature grant locally/staging; production remains blocked.
- [ ] Whether Version 1 supports one Commas connection per team/environment or multiple seller accounts per team. Recommended: one per environment initially, schema capable of multiple later.
- [ ] Whether members may confirm checkout creation or only admins/owners. Recommended: member allowed only through an explicit `sales_operator`/permission capability when centralized permissions support it.
- [ ] Data-retention period for raw webhook payloads. Recommended: shortest operationally useful period, with normalized facts retained according to the product privacy policy.
- [ ] Which currencies may be combined in dashboard totals. Recommended: never sum unlike currencies without an approved conversion source.
- [ ] Exact Meta Pixel Purchase design: hosted return page/embedded checkout versus server-side Conversions API, consent/GPC behavior, and deduplication ownership.

## 16. Work log

Use one row per meaningful checkpoint.

| Date | Phase | Change/evidence | Local commit | Remote push | Migration | Production |
|---|---|---|---|---|---|---|
| 2026-12-29 | 0 | Product direction and development plan documented after repository/docs/code review | None | None | None | None |
| 2026-12-29 | 1 | Added gated Commas shell, typed status/access foundation, validated workspace-role boundary, thin status route, and focused isolation tests; no external calls or persistence tables | None | None | None | None |
| 2026-12-29 | 2 | Added local encrypted team/environment API-key connections, fixed-host provider client, safe credential probe, explicit multi-workspace selection, Settings UI, and normalization contracts; 16 focused tests plus enabled/disabled frontend builds passed; read sync not started | None | None | Additive connection-table implementation exercised only in temporary test databases; production untouched | None |
| 2026-12-30 | 2 | Added additive read-model migration, bounded products/customers/transactions/subscriptions backfill, identity safeguards, currency-segregated totals, paginated tenant-scoped APIs, real Overview/People/Sales/Subscriptions/Sync Health UI, and disconnect history retention; 22 focused backend tests and frontend production build passed | None | None | `20261230_add_commas_read_models.sql` created locally only; not applied | None |
| 2026-12-30 | 2 | Added off-by-default one-shot reconciliation worker and five-minute timer template, server-owned due-connection selection, database overlap lease/stale-run recovery, safe batch results, and observable reconciliation runs; 24 focused backend tests passed | None | None | Existing local migration extended with a partial unique running-sync index; not applied | None |
| 2026-12-30 | 3 | Added opaque public webhook endpoints, raw-body constant-time HMAC-SHA256 verification, encrypted durable payload inbox, replay/conflict handling, bounded worker retries, authoritative API reconciliation, provider registration/test/delete controls, and Settings health UI; 31 focused backend tests plus frontend build passed | None | None | Existing local migration extended with webhook subscription/event tables; not applied | None |
| 2026-12-30 | 4 | Added team-scoped CRM promotion preview/confirmation, email-first and normalized-phone matching, explicit ambiguity selection, identity-conflict blocking, deterministic lead creation using the existing CRM schema, recoverable pending links, replay/concurrency/idempotency protection, safe audit records, linked People status, and responsive light/dark confirmation UI; 40 focused backend tests and both feature-flag frontend builds passed | None | None | Existing local migration extended with CRM link, preview, and action-audit tables/indexes; not applied | None |
| 2026-12-31 | Handoff | Reconciled Commas state against the CRM/dialer/team-chat production releases and created a dated continuation handoff; implementation status remains local-only and unchanged | None | None | Not applied | None |

## 17. Documentation references reviewed

- `docs/DEEP_CANVAS_CURRENT_STATE.md`
- `DEVELOPER_HANDOFF.md`
- `README.md`
- <https://commasdocs.com/>
- <https://apidocs.fan/mcp/ai-agent>
- <https://apidocs.fan/api/playground>
- <https://apidocs.fan/api/webhook-events-reference>
- <https://apidocs.fan/api/checkout-sessions>
- <https://demo.embedded.fanbasis.io/docs>

Public provider documentation can change. Reverify endpoints, payloads, authentication, money units, IDs, webhook behavior, and sandbox parity immediately before implementing each integration phase.
