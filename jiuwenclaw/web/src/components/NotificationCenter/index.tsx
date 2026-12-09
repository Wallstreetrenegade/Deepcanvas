import { useEffect, useMemo, useState } from 'react';
import { Bell, CheckCheck, Settings, X } from 'lucide-react';
import { useKanbanStore } from '../../stores/kanbanStore';
import { useNotificationStore, type NotificationKind } from '../../stores/notificationStore';
import './style.css';

function currentUserId(): string {
  try { return String(JSON.parse(localStorage.getItem('exclaw_auth_session') || '{}').user?.id || ''); }
  catch { return ''; }
}

function eventTime(date: string, time: string): number {
  if (!date) return Number.NaN;
  return new Date(`${date}T${time || '09:00'}:00`).getTime();
}

function labelFor(kind: NotificationKind): string {
  return { assignment: 'Assignment', reminder: 'Reminder', overdue: 'Overdue', appointment: 'Appointment', crm: 'CRM follow-up', briefing: 'Daily briefing' }[kind];
}

export function NotificationCenter() {
  const [open, setOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const entries = useKanbanStore((state) => state.entries);
  const cards = useKanbanStore((state) => state.cards);
  const columns = useKanbanStore((state) => state.columns);
  const calendarItems = useKanbanStore((state) => state.calendarItems);
  const hydrateKanban = useKanbanStore((state) => state.hydrate);
  const { items, preferences, hydrated, hydrate, addGenerated, markRead, markAllRead, dismiss, updatePreferences } = useNotificationStore();
  const visibleItems = useMemo(() => preferences.inApp ? items.filter((item) => !item.dismissedAt) : [], [items, preferences.inApp]);
  const unreadCount = visibleItems.filter((item) => !item.readAt).length;

  useEffect(() => { void Promise.all([hydrate(), hydrateKanban()]); }, [hydrate, hydrateKanban]);

  useEffect(() => {
    if (!hydrated) return;
    const scan = () => {
      const current = Date.now();
      const me = currentUserId();
      const canonicalTasks = [...entries, ...cards.filter((card) => !card.sourceEntryId)];
      const taskCompleted = (task: typeof canonicalTasks[number]) => 'completed' in task
        ? task.completed
        : columns.find((column) => column.id === task.columnId)?.title.toLowerCase() === 'done';
      const notify = (input: Parameters<typeof addGenerated>[0]) => {
        const created = addGenerated(input);
        if (created && preferences.browser && 'Notification' in window && Notification.permission === 'granted') {
          new Notification(input.title, { body: input.body, tag: input.fingerprint });
        }
      };

      for (const task of canonicalTasks) {
        const due = eventTime(task.dueDate, task.dueTime);
        const recent = current - new Date(task.createdAt).getTime() < 7 * 86_400_000;
        if (preferences.taskAssignments && me && task.assigneeId === me && recent) {
          notify({ fingerprint: `assignment:${task.id}:${me}`, kind: 'assignment', title: 'Task assigned to you', body: task.title, sourceId: task.id, eventAt: task.updatedAt });
        }
        if (Number.isFinite(due) && !taskCompleted(task) && preferences.overdueTasks && due < current && current - due < 30 * 86_400_000) {
          notify({ fingerprint: `overdue:${task.id}:${task.dueDate}:${task.dueTime}`, kind: 'overdue', title: 'Task overdue', body: task.title, sourceId: task.id, eventAt: new Date(due).toISOString() });
        }
        if (Number.isFinite(due) && !taskCompleted(task) && task.reminderMinutes !== null) {
          const reminderAt = due - task.reminderMinutes * 60_000;
          if (current >= reminderAt && current <= due + 60_000) {
            const crm = Boolean(task.crmLeadId);
            if ((crm && preferences.crmFollowUps) || (!crm && preferences.taskReminders)) {
              notify({ fingerprint: `${crm ? 'crm' : 'reminder'}:${task.id}:${task.dueDate}:${task.dueTime}:${task.reminderMinutes}`, kind: crm ? 'crm' : 'reminder', title: crm ? 'CRM follow-up due' : 'Task reminder', body: task.title, sourceId: task.id, eventAt: new Date(due).toISOString() });
            }
          }
        }
      }

      if (preferences.appointments) for (const item of calendarItems) {
        const starts = eventTime(item.date, item.startTime);
        if (Number.isFinite(starts) && current >= starts - 15 * 60_000 && current <= starts + 60_000) {
          notify({ fingerprint: `appointment:${item.id}:${item.date}:${item.startTime}`, kind: 'appointment', title: 'Appointment starting soon', body: item.title, sourceId: item.id, eventAt: new Date(starts).toISOString() });
        }
      }

      if (preferences.dailyBriefing) {
        const today = new Date().toLocaleDateString('en-CA');
        const dueToday = canonicalTasks.filter((task) => !taskCompleted(task) && task.dueDate === today).length;
        const overdue = canonicalTasks.filter((task) => !taskCompleted(task) && Number.isFinite(eventTime(task.dueDate, task.dueTime)) && eventTime(task.dueDate, task.dueTime) < current).length;
        const appointments = calendarItems.filter((item) => item.date === today).length;
        if (dueToday || overdue || appointments) notify({ fingerprint: `briefing:${today}`, kind: 'briefing', title: 'Today at a glance', body: `${dueToday} tasks due · ${appointments} appointments · ${overdue} overdue`, sourceId: today, eventAt: new Date().toISOString() });
      }
    };
    scan();
    const timer = window.setInterval(scan, 30_000);
    return () => window.clearInterval(timer);
  }, [addGenerated, calendarItems, cards, columns, entries, hydrated, preferences]);

  const toggleBrowser = async (enabled: boolean) => {
    if (enabled && 'Notification' in window && Notification.permission === 'default') await Notification.requestPermission();
    updatePreferences({ browser: enabled && 'Notification' in window && Notification.permission === 'granted' });
  };

  return (
    <div className="notification-center">
      <button type="button" className={`notification-center__trigger${open ? ' is-active' : ''}`} onClick={() => setOpen((value) => !value)} aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ''}`}>
        <Bell size={18} />{unreadCount ? <span>{unreadCount > 99 ? '99+' : unreadCount}</span> : null}
      </button>
      {open ? <div className="notification-center__panel">
        <header><div><strong>Notifications</strong><small>{unreadCount} unread</small></div><div><button type="button" onClick={markAllRead} title="Mark all read"><CheckCheck size={17} /></button><button type="button" onClick={() => setSettingsOpen((value) => !value)} title="Notification settings"><Settings size={17} /></button></div></header>
        {settingsOpen ? <section className="notification-center__settings">
          <Preference label="In-app notifications" checked={preferences.inApp} onChange={(inApp) => updatePreferences({ inApp })} />
          <Preference label="Browser notifications" checked={preferences.browser} onChange={(value) => void toggleBrowser(value)} />
          <Preference label="Task assignments" checked={preferences.taskAssignments} onChange={(taskAssignments) => updatePreferences({ taskAssignments })} />
          <Preference label="Task reminders" checked={preferences.taskReminders} onChange={(taskReminders) => updatePreferences({ taskReminders })} />
          <Preference label="Overdue tasks" checked={preferences.overdueTasks} onChange={(overdueTasks) => updatePreferences({ overdueTasks })} />
          <Preference label="Appointments" checked={preferences.appointments} onChange={(appointments) => updatePreferences({ appointments })} />
          <Preference label="CRM follow-ups" checked={preferences.crmFollowUps} onChange={(crmFollowUps) => updatePreferences({ crmFollowUps })} />
          <Preference label="Daily briefing" checked={preferences.dailyBriefing} onChange={(dailyBriefing) => updatePreferences({ dailyBriefing })} />
          <label className="notification-center__disabled"><span>Email digest<small>Available after an email connection is configured</small></span><input type="checkbox" disabled checked={preferences.emailDigest} readOnly /></label>
        </section> : null}
        <div className="notification-center__list">
          {visibleItems.length ? visibleItems.map((item) => <article key={item.id} className={item.readAt ? '' : 'is-unread'} onClick={() => markRead(item.id)}>
            <div><span>{labelFor(item.kind)}</span><time>{new Date(item.createdAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</time></div>
            <strong>{item.title}</strong><p>{item.body}</p>
            <button type="button" onClick={(event) => { event.stopPropagation(); dismiss(item.id); }} title="Dismiss"><X size={14} /></button>
          </article>) : <div className="notification-center__empty"><Bell size={24} /><span>You’re all caught up</span></div>}
        </div>
      </div> : null}
    </div>
  );
}

function Preference({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
  return <label><span>{label}</span><input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} /></label>;
}
