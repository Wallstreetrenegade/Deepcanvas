import { useMemo, useState } from 'react';
import { Boxes, BrainCircuit, CalendarDays, CheckCircle2, Edit3, KeyRound, Layers3, Link2, MoreHorizontal, Plus, RotateCcw, Save, Search, ShieldCheck, Wrench } from 'lucide-react';

type Credential = { configured: boolean; provider?: string; model?: string; apiBase?: string; keyHint?: string; lastTestOk?: boolean | null };
type Props = {
  credential: Credential; provider: string; model: string; apiBase: string; apiKey: string; saving: boolean; testing: boolean;
  onProvider: (value: string) => void; onModel: (value: string) => void; onApiBase: (value: string) => void; onApiKey: (value: string) => void;
  onSave: () => void; onTest: () => void; onRemove: () => void; onMessage: (value: string) => void;
};
type Tab = 'providers' | 'models' | 'keys';
const PROVIDERS = [
  { id: 'openai', name: 'OpenAI', detail: 'GPT, o-series, and compatible agent tools', logo: '◎', className: 'is-openai', available: true, base: 'https://api.openai.com/v1', model: 'gpt-4.1-mini' },
  { id: 'anthropic', name: 'Anthropic', detail: 'Claude models', logo: 'AI', className: 'is-anthropic', available: false },
  { id: 'google', name: 'Google', detail: 'Gemini models', logo: 'G', className: 'is-google', available: false },
  { id: 'openai-compatible', name: 'Private Endpoint', detail: 'Approved OpenAI-compatible endpoints', logo: 'API', className: 'is-private', available: true, base: '', model: '' },
  { id: 'azure', name: 'Azure OpenAI', detail: 'Enterprise-hosted OpenAI models', logo: 'A', className: 'is-azure', available: false },
  { id: 'groq', name: 'Groq', detail: 'Ultra-fast inference', logo: 'g', className: 'is-groq', available: false },
];

export function ModelsApiPanel(props: Props) {
  const [tab, setTab] = useState<Tab>('providers');
  const [search, setSearch] = useState('');
  const configuredProvider = props.credential.provider || props.provider;
  const selected = PROVIDERS.find((entry) => entry.id === props.provider) || PROVIDERS[0];
  const visibleProviders = PROVIDERS.filter((entry) => !search.trim() || `${entry.name} ${entry.detail}`.toLowerCase().includes(search.trim().toLowerCase()));
  const activeCount = props.credential.configured && props.credential.lastTestOk !== false ? 1 : 0;
  const modelRows = useMemo(() => props.credential.configured ? [{ name: props.credential.model || props.model, use: 'Primary agent model', active: props.credential.lastTestOk !== false }] : [], [props.credential, props.model]);
  const chooseProvider = (id: string) => {
    const entry = PROVIDERS.find((value) => value.id === id)!;
    if (!entry.available) return props.onMessage(`${entry.name} is available in the provider catalog but its credential adapter is not enabled yet.`);
    props.onProvider(id);
    if (entry.base !== undefined) props.onApiBase(entry.base);
    if (entry.model) props.onModel(entry.model);
  };
  const resetForm = () => { props.onProvider(props.credential.provider || 'openai'); props.onModel(props.credential.model || 'gpt-4.1-mini'); props.onApiBase(props.credential.apiBase || 'https://api.openai.com/v1'); props.onApiKey(''); };

  return <div className="models-api-page">
    <section className="models-api-hero"><div className="models-api-hero__title"><span><Layers3 /></span><div><small>AGENT SETTINGS</small><h1>Models & API Keys</h1><p>Manage AI model providers, API credentials, and access for your agents.</p></div></div><div className="models-api-stats"><div><Boxes /><strong>{PROVIDERS.length}</strong><span>Providers</span></div><div><Layers3 /><strong>{modelRows.length}</strong><span>Models</span></div><div><KeyRound /><strong>{props.credential.configured ? 1 : 0}</strong><span>API Keys</span></div><div><CheckCircle2 /><strong>{activeCount}</strong><span>Active</span></div></div></section>
    <section className="models-api-tabs"><div><button className={tab === 'providers' ? 'is-active' : ''} onClick={() => setTab('providers')}><Layers3 />Providers</button><button className={tab === 'models' ? 'is-active' : ''} onClick={() => setTab('models')}><BrainCircuit />Models</button><button className={tab === 'keys' ? 'is-active' : ''} onClick={() => setTab('keys')}><KeyRound />API Keys</button></div><button onClick={() => { setTab('providers'); props.onApiKey(''); }}><Plus />Add Provider</button></section>
    <section className="models-api-main">
      <div className="models-api-config"><h2>Configure Provider</h2><div className="models-api-form">
        <label><span>Provider</span><select value={props.provider} onChange={(event) => chooseProvider(event.target.value)}>{PROVIDERS.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}{entry.available ? '' : ' (coming soon)'}</option>)}</select></label>
        <label><span>Model</span><input value={props.model} onChange={(event) => props.onModel(event.target.value)} placeholder="gpt-4.1-mini" /></label>
        <label><span>API Base URL</span><div><Link2 /><input value={props.apiBase} onChange={(event) => props.onApiBase(event.target.value)} placeholder="https://api.openai.com/v1" /></div></label>
        <label><span>API Key {props.credential.configured && props.credential.keyHint ? `(saved as ${props.credential.keyHint})` : ''}</span><div><KeyRound /><input type="password" autoComplete="new-password" value={props.apiKey} onChange={(event) => props.onApiKey(event.target.value)} placeholder={props.credential.configured ? 'Enter a new key to replace the saved key' : 'Enter API key'} /></div></label>
        <div className="models-api-actions"><button onClick={props.onSave} disabled={props.saving || !props.apiKey.trim() || !props.model.trim() || !props.apiBase.trim()}><Save />{props.saving ? 'Saving…' : props.credential.configured ? 'Replace Key' : 'Save Changes'}</button><button onClick={props.onTest} disabled={!props.credential.configured || props.testing}><Wrench />{props.testing ? 'Testing…' : 'Test Connection'}</button><button onClick={resetForm}><RotateCcw />Reset</button>{props.credential.configured && <button className="is-danger" onClick={props.onRemove} disabled={props.saving}>Remove Key</button>}</div>
      </div></div>
      <div className="models-api-overview"><section><header><h2>Provider Status</h2><span className={`models-api-live ${props.credential.configured ? 'is-connected' : ''}`}><i />{props.credential.configured ? 'Connected' : 'Not Configured'}</span><button><MoreHorizontal /></button></header><div className="models-api-provider"><span className={`models-provider-logo ${selected.className}`}>{selected.logo}</span><div><strong>{props.credential.configured ? PROVIDERS.find((entry) => entry.id === configuredProvider)?.name || configuredProvider : selected.name}</strong><p>{selected.detail}</p></div></div><div className="models-api-metrics"><div><Layers3 /><span>Models<strong>{modelRows.length}</strong></span></div><div><KeyRound /><span>API Key<strong>{props.credential.configured ? 'Configured' : 'Missing'}</strong></span></div><div><ShieldCheck /><span>Status<strong>{props.credential.lastTestOk === false ? 'Test failed' : props.credential.configured ? 'Active' : 'Inactive'}</strong></span></div><div><CalendarDays /><span>Last Tested<strong>{props.credential.lastTestOk === true ? 'Successful' : props.credential.lastTestOk === false ? 'Failed' : 'Not tested'}</strong></span></div></div></section>
        <section className="models-api-models"><h2>Model Settings</h2><div className="models-api-table"><div><span>Model</span><span>Use Case</span><span>Status</span><span>Actions</span></div>{modelRows.length ? modelRows.map((row) => <div key={row.name}><strong>{row.name}</strong><span>{row.use}</span><span className={`models-api-live ${row.active ? 'is-connected' : ''}`}><i />{row.active ? 'Active' : 'Needs test'}</span><span><button><Edit3 /></button><button><MoreHorizontal /></button></span></div>) : <p>No model configured yet. Add a provider credential to activate a model.</p>}</div></section>
      </div>
    </section>
    <section className="models-provider-catalog"><header><h2>Available Providers</h2><label><Search /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search providers..." /></label></header><div>{visibleProviders.map((entry) => { const configured = props.credential.configured && configuredProvider === entry.id; return <button key={entry.id} className={props.provider === entry.id ? 'is-selected' : ''} onClick={() => chooseProvider(entry.id)}><span className={`models-provider-logo ${entry.className}`}>{entry.logo}</span><span><strong>{entry.name}</strong><small>{entry.detail}</small></span><MoreHorizontal /><i className={configured ? 'is-configured' : ''}>{configured ? 'Configured' : entry.available ? 'Available' : 'Coming soon'}</i></button>; })}</div></section>
  </div>;
}
