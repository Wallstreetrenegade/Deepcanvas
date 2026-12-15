import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Copy, Crown, MailPlus, RefreshCw, ShieldCheck, Trash2, UserCog, Users } from 'lucide-react';
import { webClient, webRequest } from '../../services/webClient';
import './TeamSettings.css';

type Role = 'owner' | 'admin' | 'member' | 'viewer';
type Member = { id: string; email: string; displayName: string; role: Role; joinedAt: number };
type Invite = { id: string; email: string; role: Role; status: string; createdAt: number; expiresAt: number };
type Team = { id: string; name: string; ownerUserId: string; currentRole: Role; canManage: boolean; isOwner: boolean; members: Member[]; pendingInvites: Invite[] };
type TeamState = { teams: Team[]; roles: Array<{ id: Exclude<Role, 'owner'>; name: string; description: string }> };
type InviteResult = { inviteUrl: string; emailSent: boolean };

const EMPTY: TeamState = { teams: [], roles: [] };
const ROLE_LABEL: Record<Role, string> = { owner: 'Owner', admin: 'Admin', member: 'Member', viewer: 'Viewer' };

export function TeamSettings() {
  const [state, setState] = useState<TeamState>(EMPTY);
  const [teamId, setTeamId] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Exclude<Role, 'owner'>>('member');
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [lastInviteUrl, setLastInviteUrl] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const value = await webRequest<TeamState>('team_up.state', {}, { timeoutMs: 15000 });
      setState(value);
      setError('');
      setTeamId((current) => value.teams.some((team) => team.id === current) ? current : value.teams[0]?.id || '');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const run = () => void load().catch((reason) => setError(reason instanceof Error ? reason.message : 'Team could not be loaded.'));
    run();
    return webClient.onStateChange((connectionState) => {
      if (connectionState === 'ready') run();
    });
  }, [load]);

  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get('invite');
    if (!token) return;
    setBusy('accept');
    void webRequest('team_up.accept_workspace_invite', { token }, { timeoutMs: 15000 })
      .then(async () => {
        window.history.replaceState({}, '', window.location.pathname);
        setNotice('Invitation accepted. Welcome to your workspace.');
        await load();
      })
      .catch((reason) => setError(reason instanceof Error ? reason.message : 'Invitation could not be accepted.'))
      .finally(() => setBusy(''));
  }, [load]);

  const team = useMemo(() => state.teams.find((item) => item.id === teamId) || state.teams[0], [state.teams, teamId]);

  const invite = async () => {
    if (!team || !email.trim()) return;
    setBusy('invite'); setError(''); setNotice(''); setLastInviteUrl('');
    try {
      const result = await webRequest<InviteResult>('team_up.workspace_invite', { teamId: team.id, email, role }, { timeoutMs: 20000 });
      setEmail(''); setLastInviteUrl(result.inviteUrl);
      setNotice(result.emailSent ? 'Invitation emailed successfully.' : 'Invitation created. Copy the secure link below to send it.');
      await load();
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Invitation could not be created.'); }
    finally { setBusy(''); }
  };

  const copyInvite = async (url = lastInviteUrl) => {
    await navigator.clipboard.writeText(url);
    setNotice('Secure invitation link copied.');
  };

  const changeRole = async (member: Member, nextRole: string) => {
    if (!team) return;
    setBusy(member.id); setError('');
    try { await webRequest('team_up.member_role', { teamId: team.id, userId: member.id, role: nextRole }, { timeoutMs: 12000 }); await load(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Role could not be changed.'); }
    finally { setBusy(''); }
  };

  const removeMember = async (member: Member) => {
    if (!team || !window.confirm(`Remove ${member.displayName || member.email} from ${team.name}?`)) return;
    setBusy(member.id); setError('');
    try { await webRequest('team_up.remove_member', { teamId: team.id, userId: member.id }, { timeoutMs: 12000 }); await load(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Member could not be removed.'); }
    finally { setBusy(''); }
  };

  const revoke = async (inviteItem: Invite) => {
    if (!team) return;
    setBusy(inviteItem.id); setError('');
    try { await webRequest('team_up.revoke_invite', { teamId: team.id, inviteId: inviteItem.id }, { timeoutMs: 12000 }); await load(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Invitation could not be revoked.'); }
    finally { setBusy(''); }
  };

  if (!team && loading) return <div className="team-settings__loading" aria-label="Loading team workspace"><div /><div /><div /></div>;
  if (!team) return <div className="team-settings__empty"><Users size={30} /><h2>Team workspace unavailable</h2><p>{error || 'Your workspace could not be loaded.'}</p><button className="btn primary" onClick={() => void load()}>Try again</button></div>;

  return <section className="team-settings">
    <header className="team-settings__hero">
      <div><span className="team-settings__eyebrow">WORKSPACE ADMINISTRATION</span><h1>Team</h1><p>Invite people, assign access, and keep every client workspace securely isolated.</p></div>
      <div className="team-settings__workspace"><span>Current workspace</span><select value={team.id} onChange={(event) => setTeamId(event.target.value)}>{state.teams.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></div>
    </header>

    {error && <div className="team-settings__alert is-error">{error}</div>}
    {notice && <div className="team-settings__alert"><Check size={16} />{notice}</div>}

    <div className="team-settings__stats">
      <article><Users /><div><strong>{team.members.length}</strong><span>Active members</span></div></article>
      <article><MailPlus /><div><strong>{team.pendingInvites.length}</strong><span>Pending invitations</span></div></article>
      <article><ShieldCheck /><div><strong>{ROLE_LABEL[team.currentRole]}</strong><span>Your access</span></div></article>
    </div>

    {team.canManage && <article className="team-settings__panel team-settings__invite-panel">
      <div className="team-settings__panel-heading"><div className="team-settings__panel-icon"><MailPlus /></div><div><h2>Invite a team member</h2><p>They will join only this workspace. Invitations expire automatically after seven days.</p></div></div>
      <div className="team-settings__invite-form"><label><span>Email address</span><input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="name@company.com" /></label><label><span>Role</span><select value={role} onChange={(event) => setRole(event.target.value as Exclude<Role, 'owner'>)}>{state.roles.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><button className="btn primary" disabled={busy === 'invite' || !email.trim()} onClick={() => void invite()}>{busy === 'invite' ? <RefreshCw className="is-spinning" /> : <MailPlus />}Send invitation</button></div>
      {lastInviteUrl && <div className="team-settings__share-link"><span>Secure invite link</span><code>{lastInviteUrl}</code><button className="btn" onClick={() => void copyInvite()}><Copy size={15} />Copy</button></div>}
    </article>}

    <article className="team-settings__panel">
      <div className="team-settings__panel-heading"><div className="team-settings__panel-icon"><Users /></div><div><h2>Members</h2><p>Control who can access this isolated workspace.</p></div></div>
      <div className="team-settings__table"><div className="team-settings__table-head"><span>Person</span><span>Role</span><span>Joined</span><span>Actions</span></div>{team.members.map((member) => <div className="team-settings__row" key={member.id}>
        <div className="team-settings__person"><span className="team-settings__avatar">{(member.displayName || member.email).slice(0, 2).toUpperCase()}</span><div><strong>{member.displayName || member.email}</strong><small>{member.email}</small></div></div>
        <div>{member.role === 'owner' ? <span className="team-settings__owner"><Crown size={14} />Owner</span> : team.canManage ? <select disabled={busy === member.id} value={member.role} onChange={(event) => void changeRole(member, event.target.value)}><option value="admin">Admin</option><option value="member">Member</option><option value="viewer">Viewer</option></select> : <span>{ROLE_LABEL[member.role]}</span>}</div>
        <time>{new Date(member.joinedAt * 1000).toLocaleDateString()}</time>
        <div>{team.canManage && member.role !== 'owner' ? <button className="team-settings__icon-button is-danger" title="Remove member" disabled={busy === member.id} onClick={() => void removeMember(member)}><Trash2 size={16} /></button> : <span className="team-settings__protected"><ShieldCheck size={14} />Protected</span>}</div>
      </div>)}</div>
    </article>

    {team.canManage && team.pendingInvites.length > 0 && <article className="team-settings__panel">
      <div className="team-settings__panel-heading"><div className="team-settings__panel-icon"><MailPlus /></div><div><h2>Pending invitations</h2><p>Review access that has been offered but not yet accepted.</p></div></div>
      <div className="team-settings__pending">{team.pendingInvites.map((item) => <div key={item.id}><div><strong>{item.email}</strong><span>{ROLE_LABEL[item.role]} · Expires {new Date(item.expiresAt * 1000).toLocaleDateString()}</span></div><button className="btn team-settings__danger" disabled={busy === item.id} onClick={() => void revoke(item)}>Revoke</button></div>)}</div>
    </article>}

    <article className="team-settings__panel">
      <div className="team-settings__panel-heading"><div className="team-settings__panel-icon"><UserCog /></div><div><h2>Roles and permissions</h2><p>Predictable access levels make onboarding safer as your company grows.</p></div></div>
      <div className="team-settings__roles"><div><Crown /><strong>Owner</strong><p>Full workspace control, billing ownership, administrators, and integrations.</p></div>{state.roles.map((item) => <div key={item.id}><ShieldCheck /><strong>{item.name}</strong><p>{item.description}</p></div>)}</div>
    </article>
  </section>;
}
