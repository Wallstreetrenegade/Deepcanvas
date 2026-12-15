import { useEffect, useState, type ReactNode } from 'react';
import { Activity, Brain, BrainCircuit, CalendarRange, Check, FolderKanban, KeyRound, Link2, MessageSquare, Pencil, Plus, Sparkles, Star, Target, Trash2, Users, Video, X } from 'lucide-react';
import { FEATURE_ORDER, useFeatureStore, type FeatureKey } from '../../stores/featureStore';
import './SessionSidebar.css';

type MainNavKey = 'chat' | 'settings-skills' | 'settings-connections' | 'settings-models' | 'settings-soul' | 'settings-memory' | 'settings-activity' | 'settings-team';
type SidebarTabKey = 'settings' | 'features' | 'history';

type ChatSession = { id: string; title: string; created_at: number; updated_at: number; favorite: number | boolean };

interface SessionSidebarProps {
  activeNav: MainNavKey;
  onNavigate: (nav: MainNavKey) => void;
  authToken: string;
  currentSessionId: string;
  onNewChat: () => Promise<void>;
  onOpenChat: (sessionId: string) => void;
  footerControls?: ReactNode;
}

const FEATURE_ICONS: Record<FeatureKey, ReactNode> = {
  storage: <CalendarRange size={18} />,
  kanban: <FolderKanban size={18} />,
  crm: <Users size={18} />,
  leadGen: <Target size={18} />,
  videoMeeting: <Video size={18} />,
  projectFlow: <Link2 size={18} />,
};

const FEATURE_NAMES: Record<FeatureKey, string> = {
  storage: 'Storage', kanban: 'Kanban', crm: 'CRM', leadGen: 'Lead Gen', videoMeeting: 'Video Meeting', projectFlow: 'Project Flow',
};

const SETTINGS: Array<{ key: MainNavKey; title: string; description: string; icon: ReactNode }> = [
  { key: 'settings-skills', title: 'Skills', description: 'Approved agent abilities', icon: <Sparkles size={18} /> },
  { key: 'settings-connections', title: 'Connections', description: 'Business services', icon: <Link2 size={18} /> },
  { key: 'settings-models', title: 'Models & API Keys', description: 'LLM providers and secrets', icon: <KeyRound size={18} /> },
  { key: 'settings-soul', title: 'Soul', description: 'Behavior and boundaries', icon: <Brain size={18} /> },
  { key: 'settings-memory', title: 'Memory', description: 'Long-term user context', icon: <BrainCircuit size={18} /> },
  { key: 'settings-activity', title: 'Activity', description: 'Permissions and audit log', icon: <Activity size={18} /> },
  { key: 'settings-team', title: 'Team', description: 'Members, roles and invitations', icon: <Users size={18} /> },
];

export function SessionSidebar({ activeNav, onNavigate, authToken, currentSessionId, onNewChat, onOpenChat, footerControls }: SessionSidebarProps) {
  const [activeTab, setActiveTab] = useState<SidebarTabKey>(() => activeNav === 'chat' ? 'features' : 'settings');
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [historyVersion, setHistoryVersion] = useState(0);
  const openFeature = useFeatureStore((state) => state.openFeature);
  const closeFeature = useFeatureStore((state) => state.closeFeature);
  const activeFeature = useFeatureStore((state) => state.activeFeature);

  useEffect(() => {
    if (activeTab !== 'history') return;
    let active = true;
    setHistoryLoading(true);
    setHistoryError('');
    void fetch('/api/v1/chat/sessions', { headers: { Authorization: `Bearer ${authToken}` } })
      .then(async (response) => {
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.error || 'Chat history could not be loaded.');
        if (active) setSessions(Array.isArray(body.sessions) ? body.sessions : []);
      })
      .catch((reason) => active && setHistoryError(reason instanceof Error ? reason.message : 'Chat history could not be loaded.'))
      .finally(() => active && setHistoryLoading(false));
    return () => { active = false; };
  }, [activeTab, authToken, historyVersion]);

  const updateSession = async (session: ChatSession, updates: { title?: string; favorite?: boolean }) => {
    setHistoryError('');
    const response = await fetch(`/api/v1/chat/sessions/${encodeURIComponent(session.id)}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${authToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || 'Conversation could not be updated.');
    setEditingId(null);
    setHistoryVersion((value) => value + 1);
  };

  const deleteSession = async (session: ChatSession) => {
    if (!window.confirm(`Delete “${session.title}” permanently?`)) return;
    const response = await fetch(`/api/v1/chat/sessions/${encodeURIComponent(session.id)}/permanent`, {
      method: 'DELETE', headers: { Authorization: `Bearer ${authToken}` },
    });
    if (!response.ok) throw new Error('Conversation could not be deleted.');
    setHistoryVersion((value) => value + 1);
    if (session.id === currentSessionId) await onNewChat();
  };

  return (
    <aside className="nav session-sidebar flex flex-col">
      <div className="session-sidebar-tabs">
        <button type="button" className={`session-sidebar-tab ${activeTab === 'settings' ? 'is-active' : ''}`} onClick={() => setActiveTab('settings')}>Settings</button>
        <button type="button" className={`session-sidebar-tab ${activeTab === 'features' ? 'is-active' : ''}`} onClick={() => setActiveTab('features')}>Features</button>
        <button type="button" className={`session-sidebar-tab ${activeTab === 'history' ? 'is-active' : ''}`} onClick={() => setActiveTab('history')}>History</button>
      </div>
      <div className="session-sidebar-panel flex-1">
        {activeTab === 'settings' ? (
          <div className="session-sidebar-features">
            <div className="session-sidebar-group-title session-sidebar-group-title--uppercase">Agent</div>
            <div className="session-sidebar-feature-grid">
              {SETTINGS.map((item) => (
                <button key={item.key} type="button" className={`session-sidebar-feature-card session-sidebar-setting-card ${activeNav === item.key ? 'is-active' : ''}`} onClick={() => onNavigate(item.key)}>
                  <span className="session-sidebar-feature-card__icon">{item.icon}</span>
                  <span className="session-sidebar-setting-card__copy"><strong>{item.title}</strong><small>{item.description}</small></span>
                </button>
              ))}
            </div>
          </div>
        ) : activeTab === 'features' ? (
          <div className="session-sidebar-features">
            <div className="session-sidebar-feature-grid">
              <button type="button" className={`session-sidebar-feature-card session-sidebar-feature-card--chat ${activeNav === 'chat' && activeFeature === null ? 'is-active' : ''}`} onClick={() => { closeFeature(); onNavigate('chat'); }}>
                <span className="session-sidebar-feature-card__icon"><MessageSquare size={18} /></span><h4 className="session-sidebar-feature-card__title">Chat</h4>
              </button>
              {FEATURE_ORDER.map((featureKey) => (
                <button key={featureKey} type="button" className={`session-sidebar-feature-card ${activeFeature === featureKey ? 'is-active' : ''}`} onClick={() => { openFeature(featureKey); onNavigate('chat'); }}>
                  <span className="session-sidebar-feature-card__icon">{FEATURE_ICONS[featureKey]}</span><h4 className="session-sidebar-feature-card__title">{FEATURE_NAMES[featureKey]}</h4>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="session-history">
            <button type="button" className="session-history__new" onClick={() => void onNewChat().then(() => setHistoryVersion((value) => value + 1))}><Plus size={16} />New chat</button>
            {historyError ? <div className="session-history__error">{historyError}</div> : null}
            {historyLoading ? <div className="session-history__empty">Loading history…</div> : sessions.length === 0 ? <div className="session-history__empty">No saved conversations yet.</div> : (
              <div className="session-history__list">
                {sessions.map((session) => <article key={session.id} className={`session-history__item ${session.id === currentSessionId ? 'is-current' : ''}`}>
                  {editingId === session.id ? <div className="session-history__editor"><input autoFocus value={editingTitle} maxLength={120} onChange={(event) => setEditingTitle(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') void updateSession(session, { title: editingTitle }); if (event.key === 'Escape') setEditingId(null); }} /><button title="Save name" onClick={() => void updateSession(session, { title: editingTitle })}><Check size={14} /></button><button title="Cancel" onClick={() => setEditingId(null)}><X size={14} /></button></div> : <button className="session-history__open" onClick={() => { closeFeature(); onNavigate('chat'); onOpenChat(session.id); }}><strong>{session.title || 'New conversation'}</strong><small>{new Date(session.updated_at * 1000).toLocaleString()}</small></button>}
                  <div className="session-history__actions">
                    <button className={session.favorite ? 'is-favorite' : ''} title={session.favorite ? 'Remove favorite' : 'Favorite'} onClick={() => void updateSession(session, { favorite: !session.favorite }).catch((reason) => setHistoryError(reason.message))}><Star size={14} fill={session.favorite ? 'currentColor' : 'none'} /></button>
                    <button title="Rename" onClick={() => { setEditingId(session.id); setEditingTitle(session.title); }}><Pencil size={14} /></button>
                    <button title="Delete" onClick={() => void deleteSession(session).catch((reason) => setHistoryError(reason.message))}><Trash2 size={14} /></button>
                  </div>
                </article>)}
              </div>
            )}
          </div>
        )}
      </div>
      {footerControls && <div className="session-sidebar-footer">{footerControls}</div>}
    </aside>
  );
}
