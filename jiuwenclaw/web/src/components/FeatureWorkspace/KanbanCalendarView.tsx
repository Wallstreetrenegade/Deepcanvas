import { useEffect, useMemo, useState } from 'react';
import { webClient, webRequest } from '../../services/webClient';
import {
  useKanbanStore,
  type CalendarItemKind,
  type KanbanCalendarItem,
} from '../../stores/kanbanStore';
import { authenticatedStorageKey } from '../../utils/authStorage';

interface GoogleCalendarState {
  configured: boolean;
  connected: boolean;
  calendarConnected?: boolean;
  calendarAccountCount?: number;
  email?: string;
  accounts?: Array<{ id: string; email: string; canDisconnect?: boolean }>;
  sharedCalendars?: Array<{ id: string; email: string; teamId: string; teamName: string; canDisconnect: false }>;
}

interface CalendarDraft {
  id: string;
  title: string;
  notes: string;
  kind: CalendarItemKind;
  date: string;
  startTime: string;
  endTime: string;
  allDay: boolean;
  location: string;
}

interface CalendarViewOption {
  key: string;
  label: string;
  detail: string;
  connectionId: string;
  kind: 'all' | 'deepcanvas' | 'team' | 'personal';
}

const CALENDAR_VIEW_STORAGE_KEY = 'deepcanvas_calendar_view';

function authToken(): string {
  try {
    const session = JSON.parse(window.localStorage.getItem('exclaw_auth_session') || '{}') as { token?: unknown };
    return typeof session.token === 'string' ? session.token : '';
  } catch {
    return '';
  }
}

async function calendarHttp<T>(path: string, method = 'GET'): Promise<T> {
  const response = await fetch(path, {
    method,
    headers: { Authorization: `Bearer ${authToken()}`, Accept: 'application/json' },
    cache: 'no-store',
  });
  const payload = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw new Error(payload.error || `Calendar request failed (${response.status}).`);
  return payload;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function dateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function emptyDraft(date = dateKey(new Date())): CalendarDraft {
  return { id: '', title: '', notes: '', kind: 'event', date, startTime: '09:00', endTime: '10:00', allDay: false, location: '' };
}

function formatTime(value: string): string {
  if (!value) return '';
  const [hour, minute] = value.split(':').map(Number);
  return new Date(2000, 0, 1, hour, minute).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

function draftFromItem(item: KanbanCalendarItem): CalendarDraft {
  return {
    id: item.id,
    title: item.title,
    notes: item.notes,
    kind: item.kind,
    date: item.date,
    startTime: item.startTime || '09:00',
    endTime: item.endTime || '10:00',
    allDay: item.allDay,
    location: item.location,
  };
}

export function KanbanCalendarView({ onExit }: { onExit: () => void }) {
  const items = useKanbanStore((state) => state.calendarItems);
  const addItem = useKanbanStore((state) => state.addCalendarItem);
  const updateItem = useKanbanStore((state) => state.updateCalendarItem);
  const deleteItem = useKanbanStore((state) => state.deleteCalendarItem);
  const mergeGoogleItems = useKanbanStore((state) => state.mergeGoogleCalendarItems);
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [draft, setDraft] = useState<CalendarDraft | null>(null);
  const [google, setGoogle] = useState<GoogleCalendarState>({ configured: false, connected: false });
  const [googleStateLoaded, setGoogleStateLoaded] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [disconnecting, setDisconnecting] = useState('');
  const [message, setMessage] = useState('');
  const [calendarView, setCalendarView] = useState(() => {
    try {
      return window.localStorage.getItem(authenticatedStorageKey(CALENDAR_VIEW_STORAGE_KEY)) || 'all';
    } catch {
      return 'all';
    }
  });
  const calendarConnected = google.calendarConnected ?? google.connected;
  const sharedCalendarEmails = useMemo(
    () => new Set((google.sharedCalendars || []).map((account) => account.email.toLowerCase())),
    [google.sharedCalendars],
  );
  const removableAccounts = useMemo(
    () => (google.accounts || []).filter((account) => !sharedCalendarEmails.has(account.email.toLowerCase())),
    [google.accounts, sharedCalendarEmails],
  );
  const calendarViewOptions = useMemo<CalendarViewOption[]>(() => {
    const options: CalendarViewOption[] = [
      { key: 'all', label: 'All calendars', detail: 'Deep Canvas and every connected Google calendar', connectionId: '', kind: 'all' },
      { key: 'deepcanvas', label: 'Deep Canvas', detail: 'Tasks and events created in this workspace', connectionId: '', kind: 'deepcanvas' },
    ];
    const googleOptions = new Map<string, CalendarViewOption>();
    for (const account of google.sharedCalendars || []) {
      googleOptions.set(account.id, {
        key: `google:${account.id}`,
        label: account.email || 'Google Calendar',
        detail: `${account.teamName} team calendar`,
        connectionId: account.id,
        kind: 'team',
      });
    }
    for (const account of google.accounts || []) {
      if (googleOptions.has(account.id)) continue;
      googleOptions.set(account.id, {
        key: `google:${account.id}`,
        label: account.email || 'Google Calendar',
        detail: account.canDisconnect === false ? 'Team-managed Google calendar' : 'Personal Google calendar',
        connectionId: account.id,
        kind: account.canDisconnect === false ? 'team' : 'personal',
      });
    }
    return [...options, ...googleOptions.values()];
  }, [google.accounts, google.sharedCalendars]);

  useEffect(() => {
    if (googleStateLoaded && !calendarViewOptions.some((option) => option.key === calendarView)) setCalendarView('all');
  }, [calendarView, calendarViewOptions, googleStateLoaded]);

  useEffect(() => {
    try {
      window.localStorage.setItem(authenticatedStorageKey(CALENDAR_VIEW_STORAGE_KEY), calendarView);
    } catch {
      // View persistence is optional; filtering still works for this session.
    }
  }, [calendarView]);

  const loadGoogleState = async () => {
    try {
      const state = await calendarHttp<GoogleCalendarState>('/api/integrations/google-calendar/state');
      setGoogle(state);
    } catch {
      setGoogle({ configured: false, connected: false });
    } finally {
      setGoogleStateLoaded(true);
    }
  };

  useEffect(() => {
    void loadGoogleState();
    const unsubscribe = webClient.onStateChange((state) => {
      if (state === 'ready') void loadGoogleState();
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    const handler = (event: MessageEvent) => {
      if (event.data?.type !== 'deepcanvas:google-calendar') return;
      setMessage(event.data.ok ? 'Google Calendar connected.' : (event.data.message || 'Google Calendar connection failed.'));
      void loadGoogleState();
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, []);

  const days = useMemo(() => {
    const start = new Date(month.getFullYear(), month.getMonth(), 1);
    start.setDate(start.getDate() - start.getDay());
    return Array.from({ length: 42 }, (_, index) => {
      const date = new Date(start);
      date.setDate(start.getDate() + index);
      return date;
    });
  }, [month]);

  const visibleItems = useMemo(() => {
    if (calendarView === 'all') return items;
    if (calendarView === 'deepcanvas') return items.filter((item) => !item.googleEventId);
    const selected = calendarViewOptions.find((option) => option.key === calendarView);
    if (!selected?.connectionId) return items;
    return items.filter((item) => (
      item.googleConnectionId === selected.connectionId
      || Boolean(item.googleEventId?.startsWith(`${selected.connectionId}:`))
    ));
  }, [calendarView, calendarViewOptions, items]);

  const itemsByDate = useMemo(() => visibleItems.reduce<Record<string, KanbanCalendarItem[]>>((map, item) => {
    (map[item.date] ||= []).push(item);
    return map;
  }, {}), [visibleItems]);

  const connectGoogle = async () => {
    setMessage('');
    // Open the window synchronously from the user's click. Browsers commonly
    // block popups created only after an awaited network request completes.
    const popup = window.open('', 'deepcanvas-google-calendar', 'popup=yes,width=640,height=760');
    if (!popup) {
      setMessage('Your browser blocked the Google sign-in window. Allow popups for deepcanvasai.dev and try again.');
      return;
    }
    popup.document.title = 'Connecting Google Calendar';
    popup.document.body.innerHTML = '<p style="font:16px system-ui;padding:24px">Preparing Google Calendar sign-in...</p>';
    try {
      const response = await calendarHttp<{ authorizationUrl: string }>('/api/integrations/google-calendar/connect', 'POST');
      popup.location.replace(response.authorizationUrl);
    } catch (error) {
      popup.close();
      setMessage(error instanceof Error ? error.message : 'Could not start Google Calendar connection.');
    }
  };

  const syncGoogle = async () => {
    setSyncing(true);
    setMessage('');
    try {
      const timeMin = new Date(month.getFullYear(), month.getMonth() - 1, 1).toISOString();
      const timeMax = new Date(month.getFullYear(), month.getMonth() + 2, 1).toISOString();
      const response = await webRequest<{ items: KanbanCalendarItem[] }>('calendar.google.events', { timeMin, timeMax }, { timeoutMs: 30000 });
      mergeGoogleItems(response.items || []);
      setMessage(`Synced ${(response.items || []).length} Google Calendar events.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Google Calendar sync failed.');
    } finally {
      setSyncing(false);
    }
  };

  const disconnectGoogle = async (account: { id: string; email: string }) => {
    if (!window.confirm(`Remove ${account.email} from Deep Canvas? Existing Google Calendar events will not be deleted.`)) return;
    setDisconnecting(account.id);
    setMessage('');
    try {
      await calendarHttp<{ ok: boolean }>(`/api/integrations/google-calendar/connections/${encodeURIComponent(account.id)}`, 'DELETE');
      await loadGoogleState();
      setMessage(`${account.email} removed. Existing Google Calendar events were not deleted.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Google Calendar could not be removed.');
    } finally {
      setDisconnecting('');
    }
  };

  const saveDraft = async () => {
    if (!draft?.title.trim() || !draft.date) return;
    if (!draft.allDay && (!draft.startTime || !draft.endTime || draft.endTime <= draft.startTime)) {
      setMessage('Choose a start time and an end time later than the start time.');
      return;
    }
    if (draft.id) {
      updateItem(draft.id, { ...draft, title: draft.title.trim() });
    } else {
      const created = addItem(draft);
      if (created && calendarConnected) {
        try {
          const googleEvent = await webRequest<Pick<KanbanCalendarItem, 'googleEventId' | 'googleHtmlLink' | 'googleConnectionId' | 'googleAccountEmail' | 'googleSharedCalendar'>>('calendar.google.create', { ...draft, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }, { timeoutMs: 30000 });
          updateItem(created.id, googleEvent);
          setMessage('Saved in Deep Canvas and Google Calendar.');
        } catch (error) {
          setMessage(error instanceof Error ? `Saved in Deep Canvas. Google sync failed: ${error.message}` : 'Saved in Deep Canvas, but Google sync failed.');
        }
      }
    }
    setDraft(null);
  };

  return (
    <section className="feature-kanban__calendar-shell">
      <div className="feature-kanban__calendar-toolbar">
        <div>
          <div className="feature-kanban__eyebrow">Calendar</div>
          <h2 className="feature-kanban__panel-title feature-kanban__panel-title--board">
            {month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
          </h2>
        </div>
        <div className="feature-kanban__calendar-actions">
          <button className="feature-kanban__ghost-button" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}>Previous</button>
          <button className="feature-kanban__ghost-button" onClick={() => setMonth(new Date(new Date().getFullYear(), new Date().getMonth(), 1))}>Today</button>
          <button className="feature-kanban__ghost-button" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}>Next</button>
          {calendarConnected ? (
            <>
              <button className="feature-kanban__primary-button" disabled={syncing} onClick={() => void syncGoogle()}>{syncing ? 'Syncing...' : `Sync ${google.calendarAccountCount || 1} Google calendar${(google.calendarAccountCount || 1) === 1 ? '' : 's'}`}</button>
              <button className="feature-kanban__ghost-button" disabled={!google.configured} onClick={() => void connectGoogle()}>Add Google account</button>
            </>
          ) : (
            <button className="feature-kanban__primary-button" disabled={!google.configured} onClick={() => void connectGoogle()}>{google.configured ? 'Connect Google Calendar' : 'Google setup required'}</button>
          )}
          <button className="feature-workspace__back feature-workspace__back--inline" onClick={onExit}>Back to chat</button>
        </div>
      </div>

      {message ? <div className="feature-kanban__calendar-message">{message}</div> : null}
      <div className="feature-kanban__calendar-view-panel" aria-label="Choose calendars to display">
        <div className="feature-kanban__calendar-view-heading">
          <span><strong>Calendar view</strong><small>Choose all calendars or show only one.</small></span>
          <b>{visibleItems.length} visible item{visibleItems.length === 1 ? '' : 's'}</b>
        </div>
        <div className="feature-kanban__calendar-view-options" role="radiogroup" aria-label="Calendar view">
          {calendarViewOptions.map((option) => (
            <button
              type="button"
              role="radio"
              aria-checked={calendarView === option.key}
              className={`feature-kanban__calendar-view-option is-${option.kind}${calendarView === option.key ? ' is-selected' : ''}`}
              key={option.key}
              onClick={() => setCalendarView(option.key)}
            >
              <span className="feature-kanban__calendar-view-check" aria-hidden="true">{calendarView === option.key ? '✓' : ''}</span>
              <span><strong>{option.label}</strong><small>{option.detail}</small></span>
              {option.kind === 'team' ? <b>Team</b> : option.kind === 'personal' ? <b>Personal</b> : null}
            </button>
          ))}
        </div>
      </div>
      {calendarConnected ? <div className="feature-kanban__connections" aria-label="Connected Google calendars">
        {(google.sharedCalendars || []).map((account) => <div className="feature-kanban__connection" key={`shared-${account.teamId}-${account.id}`}>
          <span><strong>{account.email}</strong><small>{account.teamName} team calendar · Available to every team member</small></span>
          <b>Team calendar</b>
        </div>)}
        {removableAccounts.map((account) => <div className="feature-kanban__connection" key={account.id}>
          <span><strong>{account.email}</strong><small>Your Google Calendar connection</small></span>
          <button type="button" disabled={disconnecting === account.id} onClick={() => void disconnectGoogle(account)}>{disconnecting === account.id ? 'Removing…' : 'Remove'}</button>
        </div>)}
      </div> : null}
      {!google.configured ? <div className="feature-kanban__calendar-message">Built-in calendar is ready. Google connection requires server credentials before the first connection.</div> : null}

      <div className="feature-kanban__calendar-weekdays">
        {WEEKDAYS.map((day) => <div key={day}>{day}</div>)}
      </div>
      <div className="feature-kanban__calendar-grid">
        {days.map((day) => {
          const key = dateKey(day);
          const dayItems = itemsByDate[key] || [];
          const outside = day.getMonth() !== month.getMonth();
          const today = key === dateKey(new Date());
          return (
            <div key={key} className={`feature-kanban__calendar-day${outside ? ' is-outside' : ''}${today ? ' is-today' : ''}`}>
              <button className="feature-kanban__calendar-date" onClick={() => setDraft(emptyDraft(key))} title="Add task or event">{day.getDate()} <span>+</span></button>
              <div className="feature-kanban__calendar-items">
                {dayItems.slice(0, 5).map((item) => (
                  <button key={item.id} className={`feature-kanban__calendar-item is-${item.kind}${item.googleEventId ? ' is-google' : ''}`} onClick={() => setDraft(draftFromItem(item))}>
                    {!item.allDay && item.startTime ? <span>{formatTime(item.startTime)}{item.endTime ? `–${formatTime(item.endTime)}` : ''}</span> : null}{item.title}
                  </button>
                ))}
                {dayItems.length > 5 ? <span className="feature-kanban__calendar-more">+{dayItems.length - 5} more</span> : null}
              </div>
            </div>
          );
        })}
      </div>

      {draft ? (
        <div className="feature-kanban__modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setDraft(null); }}>
          <div className="feature-kanban__modal">
            <div className="feature-kanban__modal-header"><div className="feature-kanban__modal-kicker">{draft.id ? 'Edit calendar item' : 'New calendar item'}</div><h2>{draft.title || 'Untitled'}</h2></div>
            <label className="feature-kanban__modal-field"><span>Type</span><select className="feature-kanban__input" value={draft.kind} onChange={(event) => setDraft({ ...draft, kind: event.target.value as CalendarItemKind })}><option value="task">Task</option><option value="event">Event</option></select></label>
            <label className="feature-kanban__modal-field"><span>Title</span><input autoFocus className="feature-kanban__input" value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} /></label>
            <label className="feature-kanban__modal-field"><span>Date</span><input type="date" className="feature-kanban__input" value={draft.date} onChange={(event) => setDraft({ ...draft, date: event.target.value })} /></label>
            <label className="feature-kanban__calendar-check"><input type="checkbox" checked={draft.allDay} onChange={(event) => setDraft({ ...draft, allDay: event.target.checked })} /> All-day item</label>
            {!draft.allDay ? <div className="feature-kanban__modal-row"><label className="feature-kanban__modal-field"><span>Start time</span><input type="time" className="feature-kanban__input" value={draft.startTime} onChange={(event) => setDraft({ ...draft, startTime: event.target.value })} /></label><label className="feature-kanban__modal-field"><span>End time</span><input type="time" min={draft.startTime || undefined} className="feature-kanban__input" value={draft.endTime} onChange={(event) => setDraft({ ...draft, endTime: event.target.value })} /></label></div> : null}
            <label className="feature-kanban__modal-field"><span>Location</span><input className="feature-kanban__input" value={draft.location} onChange={(event) => setDraft({ ...draft, location: event.target.value })} /></label>
            <label className="feature-kanban__modal-field"><span>Notes</span><textarea className="feature-kanban__textarea" rows={4} value={draft.notes} onChange={(event) => setDraft({ ...draft, notes: event.target.value })} /></label>
            <div className="feature-kanban__modal-actions">
              {draft.id ? <button className="feature-kanban__danger-button" onClick={() => { deleteItem(draft.id); setDraft(null); }}>Delete</button> : null}
              <button className="feature-kanban__ghost-button" onClick={() => setDraft(null)}>Cancel</button>
              <button className="feature-kanban__primary-button" onClick={() => void saveDraft()}>Save</button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}

