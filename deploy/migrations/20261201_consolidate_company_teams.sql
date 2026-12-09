\set ON_ERROR_STOP on

BEGIN;

-- The original one-to-one Team Up flow made separate CRM and Kanban teams
-- for the same four people. Consolidate them into one company boundary while
-- preserving both feature payloads, chat history, members, and invitations.
INSERT INTO team_feature_grants(team_id, feature, created_at)
SELECT 'team_cf4af23849f84ec5bcae880ee8d1dcc4', 'kanban', EXTRACT(EPOCH FROM NOW())::bigint
WHERE EXISTS (SELECT 1 FROM teams WHERE id = 'team_cf4af23849f84ec5bcae880ee8d1dcc4')
ON CONFLICT (team_id, feature) DO NOTHING;

UPDATE feature_state
SET scope_id = '/var/data/.jiuwenclaw/teams/team_cf4af23849f84ec5bcae880ee8d1dcc4/pi_agent'
WHERE scope_id = '/var/data/.jiuwenclaw/teams/team_9237ebc0c73849cbbb9c763faa2a6a23/pi_agent'
  AND feature = 'kanban'
  AND NOT EXISTS (
    SELECT 1 FROM feature_state
    WHERE scope_id = '/var/data/.jiuwenclaw/teams/team_cf4af23849f84ec5bcae880ee8d1dcc4/pi_agent'
      AND feature = 'kanban'
  );

UPDATE team_messages
SET team_id = 'team_cf4af23849f84ec5bcae880ee8d1dcc4'
WHERE team_id = 'team_9237ebc0c73849cbbb9c763faa2a6a23';

UPDATE team_invites
SET team_id = 'team_cf4af23849f84ec5bcae880ee8d1dcc4'
WHERE team_id = 'team_9237ebc0c73849cbbb9c763faa2a6a23';

DELETE FROM teams WHERE id = 'team_9237ebc0c73849cbbb9c763faa2a6a23';

COMMIT;
