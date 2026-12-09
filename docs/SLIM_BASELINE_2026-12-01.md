# Pre-slim production baseline — 2026-12-01

This record contains counts only; it intentionally contains no customer data or credentials.

## Recovery artifacts

- Application data: `/var/backups/deepcanvas/deepcanvas-20261201T211957Z.tgz`
- PostgreSQL dump: `/var/backups/deepcanvas/deepcanvas-postgres-20261201T211957Z.sql.gz`
- Schema-only dump: `/var/backups/deepcanvas/deepcanvas-pre-slim-schema-20261201.sql.gz`
- Schema SHA-256: `6d1cdf7398d6d1ca6a191f42f3c1f2d871900cfa7db0f28a817a64a53ced75e6`

## Baseline counts

| Entity | Count |
| --- | ---: |
| Users | 10 |
| Companies | 2 |
| Company memberships | 9 |
| Feature-state scopes | 14 |
| CRM scopes | 3 |
| Team messages | 100 |
| Direct messages | 4 |
| Communication calls | 4,855 |
| RingCentral connections | 2 |
| Aircall connections | 0 |

The database backup restored successfully into an isolated temporary database. Its call count was 4,854; the live count was 4,855 when the later inventory ran, reflecting one legitimate call record created after the backup. All other listed counts matched. The temporary restore database was removed after verification.

## Integrity checks

| Check | Result |
| --- | ---: |
| Duplicate normalized emails | 0 |
| Orphan company memberships | 0 |
| Orphan feature grants | 0 |
| Cross-company feature conflicts | 0 |

These figures are comparison gates, not assumptions. They must be regenerated immediately before and after production cutover. Expected business activity between baselines must be reconciled rather than treated as data loss.
