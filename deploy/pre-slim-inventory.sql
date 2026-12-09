\pset tuples_only on
\pset format unaligned

SELECT 'table|' || tablename
FROM pg_tables
WHERE schemaname = 'public'
ORDER BY tablename;

SELECT 'users|' || COUNT(*) FROM users;
SELECT 'companies|' || COUNT(*) FROM teams;
SELECT 'memberships|' || COUNT(*) FROM team_members;
SELECT 'feature_states|' || COUNT(*) FROM feature_state;
SELECT 'crm_scopes|' || COUNT(*) FROM feature_state WHERE feature = 'crm';
SELECT 'team_messages|' || COUNT(*) FROM team_messages;
SELECT 'direct_messages|' || COUNT(*) FROM direct_messages;
SELECT 'calls|' || COUNT(*) FROM communications_calls;
SELECT 'ringcentral_connections|' || COUNT(*) FROM ringcentral_connections;
SELECT 'aircall_connections|' || COUNT(*) FROM aircall_connections;

SELECT 'duplicate_emails|' || COUNT(*)
FROM (SELECT LOWER(email) FROM users GROUP BY LOWER(email) HAVING COUNT(*) > 1) duplicates;

SELECT 'orphan_memberships|' || COUNT(*)
FROM team_members membership
LEFT JOIN teams team ON team.id = membership.team_id
LEFT JOIN users account ON account.id = membership.user_id
WHERE team.id IS NULL OR account.id IS NULL;

SELECT 'orphan_feature_grants|' || COUNT(*)
FROM team_feature_grants grant_row
LEFT JOIN teams team ON team.id = grant_row.team_id
WHERE team.id IS NULL;

SELECT 'cross_company_feature_conflicts|' || COUNT(*)
FROM (
  SELECT membership.user_id, grant_row.feature
  FROM team_members membership
  JOIN team_feature_grants grant_row ON grant_row.team_id = membership.team_id
  GROUP BY membership.user_id, grant_row.feature
  HAVING COUNT(DISTINCT membership.team_id) > 1
) conflicts;
