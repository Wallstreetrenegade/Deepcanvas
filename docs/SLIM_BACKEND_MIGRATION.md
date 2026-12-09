# Deep Canvas slim-backend migration

## Decision

Deep Canvas will replace the JiuwenClaw agent runtime with a small office-product API. PostgreSQL remains the system of record. Existing users, sessions, companies, feature state, CRM records, RingCentral connections, Google integrations, and files are migrated in place; production is not cut over until parity tests pass.

## Keep

- Authentication, company membership, roles, and tenant isolation
- CRM and lead imports/Google Sheets sync
- Kanban, calendar/reminders, personal tasks, storage, Project Flow
- Team Up chat and real-time updates
- RingCentral/Aircall and video/remote-support integrations
- PostgreSQL, Caddy/TLS, backups, monitoring, and audit logs

## Remove

- JiuwenClaw AgentServer, legacy provider configuration, memory/vector database
- JiuwenClaw gateway/channel framework and configuration UI
- Agent cron/heartbeat, browser/command tools, marketplace/extensions
- Telegram, Discord, DingTalk, WeCom, and WhatsApp bridge dependencies

## Chat agent foundation

The slim API keeps a focused chat agent without the JiuwenClaw runtime. Each user may configure an OpenAI or OpenAI-compatible model. This same protocol can point to a company-hosted local model later.

- Credentials are encrypted with AES-256-GCM and bound to both user ID and provider.
- The API never returns a plaintext credential; it returns only the last four-character hint.
- Credential create, test, and delete operations are recorded in the security audit log.
- Provider redirects are disabled and public provider hosts are checked against private/loopback addresses.
- Local/private model hosts require `DEEPCANVAS_ALLOW_PRIVATE_MODEL_HOSTS=true` and should only be enabled after the model server is isolated on the production network.

Production must provide `DEEPCANVAS_CREDENTIAL_MASTER_KEY`, a URL-safe base64 encoding of exactly 32 random bytes. Generate it directly in the production secret manager (for example, `openssl rand -base64 32`) and do not commit it. The key must be included in the encrypted infrastructure-secret backup; losing it makes stored API credentials unrecoverable.

## Cutover gates

1. Read-only parity against a production database copy.
2. Tenant-isolation tests for every API route.
3. Mutation/concurrency tests for CRM, Kanban, Team Up, and lead sync.
4. RingCentral calling and webhook tests.
5. Backup/restore drill and rollback image.
6. Staged deployment, then DNS/reverse-proxy cutover with the old app retained for rollback.

The new code begins in `backend/deepcanvas_api`. Its feature-state endpoint deliberately resolves the same PostgreSQL scope IDs as production, allowing a zero-copy migration.
