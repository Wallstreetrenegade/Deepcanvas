# Deep Canvas slim-backend preservation checklist

No production cutover is permitted until every required row is marked complete and the rollback drill succeeds.

## Immutable baseline

- [x] Full PostgreSQL logical backup created before slim-backend work
- [x] Application-data archive created before slim-backend work
- [x] Schema-only backup created and checksummed
- [x] Existing production container retained
- [x] Restore the backups into an isolated test database and run integrity checks
- [ ] Record exact pre-cutover counts and checksums immediately before cutover

## Identity and tenant boundary

- [ ] Preserve all users and password hashes without forcing password resets
- [ ] Preserve company/team IDs, owners, members, roles, invites, and grants
- [ ] Preserve the Joshua support account without granting it global application-admin access
- [ ] Prove that users cannot read, search, mutate, export, call, or subscribe across companies
- [ ] Test removed-member access revocation and expired-session behavior
- [ ] Add password change/reset and administrative session revocation

## CRM and leads

- [ ] Preserve every lead field, note, status, source/lead name, stage, tag, batch, owner, timestamp, appointment, sale, and revenue value
- [ ] Preserve custom stages, colors, favorites, filters, column widths, and import mappings
- [ ] Preserve tombstones so stale browsers cannot restore deleted leads
- [ ] Replace whole-snapshot writes with row-level, transactional mutations and optimistic concurrency
- [ ] Verify CSV import order, name/source mappings, duplicate detection, and large imports
- [ ] Verify Google Sheets first+last name mapping and incremental ingestion
- [ ] Verify Digital WiFi revenue exclusions and Authorize.net transaction classification

## Calling and communications

- [ ] Preserve RingCentral account/company binding, OAuth refresh data, dialer settings, call history, dispositions, and lead association
- [ ] Preserve Aircall connections and settings
- [ ] Test outbound call, answer, hangup, transfer, mute, presence, webhook replay, token refresh, and failure recovery
- [ ] Evaluate DialerBee behind a provider adapter without disrupting RingCentral
- [ ] Encrypt provider credentials at rest and ensure no credential appears in logs or API responses

## Team collaboration

- [ ] Preserve Team Up companies, invitations, memberships, chats, direct messages, and edit/delete/clear authorization
- [ ] Implement company-scoped real-time events for CRM, leads, Kanban, tasks, and presence
- [ ] Test two simultaneous users editing the same record
- [ ] Test reconnect, missed-event recovery, ordering, and idempotency

## Remaining product features

- [ ] Kanban boards, columns, tasks, subtasks, dates, colors, reminders, and calendar entries
- [ ] Personal tasks and notes
- [ ] Storage folders, files, permissions, download, rename, move, and delete
- [ ] Project Flow boards, nodes, edges, and settings
- [ ] Lead Gen prospects and campaigns
- [ ] Video Meeting plus embedded Remote Support
- [ ] Google Calendar authorization and event lifecycle
- [ ] Theme, navigation, refresh-on-current-page, connection indicator, and responsive layout

## Explicitly removed with JiuwenClaw

- [ ] AI chat composer/history and agent sessions
- [ ] Model/API-key configuration banner and settings
- [ ] AgentServer and gateway/channel framework
- [ ] Skills, memory/vector database, browser/command tools, updater, agent heartbeat, and agent cron
- [ ] Unused Telegram, Discord, DingTalk, WeCom, and WhatsApp bridge dependencies

## Operations and release gates

- [ ] Automated schema migrations with forward and rollback paths
- [ ] Health/readiness endpoints, structured redacted logs, metrics, and alerting
- [ ] Rate limits, request-size limits, CSRF/origin policy, secure headers, and dependency scans
- [ ] Automated backups and a successful timed restore drill
- [ ] Unit, integration, tenant-isolation, concurrency, provider sandbox, and browser end-to-end suites
- [ ] Staging soak test with representative data and multiple companies
- [ ] Blue/green production deployment with old image and database backup retained
- [ ] Post-cutover count/checksum comparison and user acceptance test
