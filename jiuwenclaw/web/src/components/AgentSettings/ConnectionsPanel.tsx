import { useEffect, useMemo, useState } from 'react';
import { Boxes, Clock3, Grid2X2, Layers3, Link2, MoreVertical, Network, Phone, Plus, Search, Settings2, ShieldCheck, Wrench, Zap } from 'lucide-react';
import { webRequest } from '../../services/webClient';

type GoogleAccount = { id: string; email: string; connectedAt?: number; updatedAt?: number };
type GoogleWorkspaceState = { configured: boolean; connected: boolean; email?: string; accounts?: GoogleAccount[]; emailComposeEnabled?: boolean };
type CommunicationsState = { ringcentralConfigured?: boolean; ringcentral?: { connected?: boolean; displayName?: string } };
type Status = 'connected' | 'configured' | 'not-connected' | 'not-configured';
type Category = 'Calling' | 'Google' | 'Automation' | 'CRM' | 'Other';
type Integration = { id: string; name: string; description: string; category: Category; status: Status; details: string; logo: string; logoClass: string };

type Props = {
  googleState: GoogleWorkspaceState;
  connectingGoogle: boolean;
  disconnectingGoogle: string;
  onConnectGoogle: () => void;
  onDisconnectGoogle: (account: GoogleAccount) => void;
  onMessage: (message: string) => void;
};

const CATEGORY_ICONS: Record<Category, typeof Phone> = { Calling: Phone, Google: Boxes, Automation: Network, CRM: Layers3, Other: Zap };
const statusLabel = (status: Status) => ({ connected: 'Connected', configured: 'Configured', 'not-connected': 'Not Connected', 'not-configured': 'Not Configured' }[status]);

export function ConnectionsPanel({ googleState, connectingGoogle, disconnectingGoogle, onConnectGoogle, onDisconnectGoogle, onMessage }: Props) {
  const [communications, setCommunications] = useState<CommunicationsState | null>(null);
  const [category, setCategory] = useState<'All' | Category>('All');
  const [search, setSearch] = useState('');
  const [googleOpen, setGoogleOpen] = useState(false);

  useEffect(() => {
    let active = true;
    void webRequest<CommunicationsState>('communications.state').then((state) => active && setCommunications(state)).catch(() => active && setCommunications(null));
    return () => { active = false; };
  }, []);

  const integrations = useMemo<Integration[]>(() => {
    const googleAccounts = googleState.accounts || [];
    const ringCentralConnected = Boolean(communications?.ringcentral?.connected);
    const ringCentralConfigured = Boolean(communications?.ringcentralConfigured);
    return [
      { id: 'ringcentral', name: 'RingCentral', description: 'Calling, call activity, and dialer workflows.', category: 'Calling', status: ringCentralConnected ? 'connected' : ringCentralConfigured ? 'configured' : 'not-connected', details: ringCentralConnected ? `Connected${communications?.ringcentral?.displayName ? ` as ${communications.ringcentral.displayName}` : ''}` : ringCentralConfigured ? 'Ready to connect in Call settings' : 'No connection configured', logo: 'R', logoClass: 'is-ringcentral' },
      { id: 'google', name: 'Google Workspace', description: 'Calendar, Sheets lead intake, and approved files.', category: 'Google', status: googleState.connected ? 'connected' : googleState.configured ? 'not-connected' : 'not-configured', details: googleAccounts.length ? `${googleAccounts.length} account${googleAccounts.length === 1 ? '' : 's'} connected` : googleState.configured ? 'Connect a Google account' : 'Server setup required', logo: 'G', logoClass: 'is-google' },
      { id: 'dialerbee', name: 'DialerBee', description: 'Optional dialer provider for selected teams.', category: 'Calling', status: 'not-connected', details: 'No connection configured', logo: 'B', logoClass: 'is-dialerbee' },
      { id: 'webhooks', name: 'Webhooks', description: 'Receive approved events from lead and business systems.', category: 'Automation', status: 'not-configured', details: 'Set up event endpoints', logo: '⌘', logoClass: 'is-webhooks' },
      { id: 'hubspot', name: 'HubSpot', description: 'Sync leads, contacts, and deals to HubSpot.', category: 'CRM', status: 'not-connected', details: 'Connect your HubSpot account', logo: 'H', logoClass: 'is-hubspot' },
      { id: 'salesforce', name: 'Salesforce', description: 'Enterprise CRM and lead management.', category: 'CRM', status: 'not-connected', details: 'Connect your Salesforce account', logo: '☁', logoClass: 'is-salesforce' },
      { id: 'pipedrive', name: 'Pipedrive', description: 'Sales pipeline and deal tracking.', category: 'CRM', status: 'not-connected', details: 'Connect your Pipedrive account', logo: 'p', logoClass: 'is-pipedrive' },
    ];
  }, [communications, googleState]);

  const filtered = integrations.filter((item) => {
    const needle = search.trim().toLowerCase();
    return (category === 'All' || item.category === category) && (!needle || `${item.name} ${item.description} ${item.category}`.toLowerCase().includes(needle));
  });
  const connected = integrations.filter((item) => item.status === 'connected').length;
  const configured = integrations.filter((item) => item.status === 'configured').length;
  const notConnected = integrations.length - connected - configured;
  const categoryCounts = integrations.reduce<Record<string, number>>((counts, item) => ({ ...counts, [item.category]: (counts[item.category] || 0) + 1 }), {});

  const manage = (integration: Integration) => {
    if (integration.id === 'google') return setGoogleOpen((open) => !open);
    if (integration.id === 'ringcentral') return onMessage('Use Call in the top navigation to manage your RingCentral connection.');
    onMessage(`${integration.name} is in the integration catalog but is not configured for this workspace yet.`);
  };

  return <div className="connections-page">
    <section className="connections-hero">
      <div className="connections-hero__title"><span className="connections-hero__icon"><Link2 /></span><div><h1>Connections</h1><p>Integrate and manage the business services for your workspace.</p></div></div>
      <div className="connections-stats">
        <div><Link2 className="is-green" /><strong>{connected}</strong><span>Connected</span></div>
        <div><Wrench /><strong>{configured}</strong><span>Configured</span></div>
        <div><Clock3 className="is-amber" /><strong>{notConnected}</strong><span>Not Connected</span></div>
        <div><Grid2X2 /><strong>{integrations.length}</strong><span>Total Integrations</span></div>
      </div>
    </section>

    <section className="connections-toolbar">
      <div className="connections-filters" role="tablist" aria-label="Integration categories">
        {(['All', 'Calling', 'Google', 'Automation', 'CRM', 'Other'] as const).map((item) => {
          const Icon = item === 'All' ? Grid2X2 : CATEGORY_ICONS[item];
          const count = item === 'All' ? integrations.length : (categoryCounts[item] || 0);
          return <button key={item} className={category === item ? 'is-active' : ''} onClick={() => setCategory(item)}><Icon /> {item === 'All' ? 'All Integrations' : item} ({count})</button>;
        })}
      </div>
      <div className="connections-toolbar__actions"><label><Search /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search integrations..." /></label><button className="connections-add" onClick={onConnectGoogle} disabled={!googleState.configured || connectingGoogle}><Plus /> {connectingGoogle ? 'Opening Google…' : 'Add Integrations'}</button></div>
    </section>

    <section className="connections-table" aria-label="Workspace integrations">
      <div className="connections-table__head"><span>Integration</span><span>Category</span><span>Status</span><span>Connection Details</span><span>Actions</span></div>
      {filtered.map((integration) => {
        const CategoryIcon = CATEGORY_ICONS[integration.category];
        const enabled = integration.status === 'connected' || integration.status === 'configured';
        return <div className="connections-row-wrap" key={integration.id}>
          <article className="connections-row">
            <div className="connections-integration"><span className={`connections-logo ${integration.logoClass}`}>{integration.logo}</span><div><strong>{integration.name}</strong><p>{integration.description}</p></div></div>
            <div><span className="connections-category"><CategoryIcon />{integration.category}</span></div>
            <div><span className={`connections-status is-${integration.status}`}><i />{statusLabel(integration.status)}</span></div>
            <div className="connections-details">{integration.details}</div>
            <div className="connections-actions"><button aria-label={`Manage ${integration.name}`} onClick={() => manage(integration)}><Settings2 /></button><button aria-label={`More ${integration.name} options`} onClick={() => manage(integration)}><MoreVertical /></button><button className={`connections-toggle ${enabled ? 'is-on' : ''}`} aria-label={`${integration.name} ${enabled ? 'enabled' : 'disabled'}`} aria-pressed={enabled} onClick={() => manage(integration)}><span /></button></div>
          </article>
          {integration.id === 'google' && googleOpen && <div className="connections-google-panel">
            <div className="connections-google-panel__heading"><div><strong>Connected Google accounts</strong><p>Calendar and Gmail permissions are managed separately for each signed-in user.</p></div><button className="connections-add is-small" onClick={onConnectGoogle} disabled={!googleState.configured || connectingGoogle}><Plus /> Add Google account</button></div>
            {(googleState.accounts || []).length ? (googleState.accounts || []).map((account) => <div className="connections-account" key={account.id}><div><span className="connections-logo is-google">G</span><div><strong>{account.email}</strong><p>Calendar and Gmail connected</p></div></div><button disabled={disconnectingGoogle === account.id} onClick={() => onDisconnectGoogle(account)}>{disconnectingGoogle === account.id ? 'Disconnecting…' : 'Disconnect'}</button></div>) : <p className="connections-google-panel__empty">No Google accounts connected.</p>}
          </div>}
        </div>;
      })}
      {!filtered.length && <div className="connections-empty"><Search /><strong>No integrations found</strong><span>Try a different search or category.</span></div>}
    </section>
    <footer className="connections-safe"><ShieldCheck /><strong>Tenant-Safe Connections</strong><i /><span>Each company authorizes its own services. Connection tokens are encrypted and never shared across tenants.</span></footer>
  </div>;
}
