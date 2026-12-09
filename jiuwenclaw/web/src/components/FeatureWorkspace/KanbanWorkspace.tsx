import { type DragEvent, type ReactNode, useEffect, useMemo, useState } from 'react';
import {
  useKanbanStore,
  type KanbanCard,
  type KanbanEntry,
} from '../../stores/kanbanStore';
import './KanbanWorkspace.css';
import { KanbanCalendarView } from './KanbanCalendarView';
import { webRequest } from '../../services/webClient';

type TeamMember = { id: string; email: string; displayName: string };
type TeamState = { teams?: Array<{ features?: string[]; members?: TeamMember[] }> };

function currentTeamUser(): TeamMember {
  try {
    const user = JSON.parse(localStorage.getItem('exclaw_auth_session') || '{}').user || {};
    return { id: String(user.id || ''), email: String(user.email || ''), displayName: String(user.displayName || user.email || 'Me') };
  } catch { return { id: '', email: '', displayName: 'Me' }; }
}

type DragPayload =
  | { type: 'entry'; entryId: string }
  | { type: 'subtask'; entryId: string; subtaskId: string }
  | { type: 'card'; cardId: string };

type DetailSelection =
  | { kind: 'entry'; entryId: string }
  | { kind: 'entrySubtask'; entryId: string; subtaskId: string }
  | { kind: 'card'; cardId: string }
  | { kind: 'cardSubtask'; cardId: string; subtaskId: string };

function setDragPayload(event: DragEvent<HTMLElement>, payload: DragPayload) {
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData('application/deep-canvas-feature', JSON.stringify(payload));
}

function getDragPayload(event: DragEvent<HTMLElement>): DragPayload | null {
  const raw = event.dataTransfer.getData('application/deep-canvas-feature');
  if (!raw) return null;

  try {
    return JSON.parse(raw) as DragPayload;
  } catch {
    return null;
  }
}

function formatCountLabel(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

const TASK_COLORS = ['#22c7bd', '#3b82f6', '#8b5cf6', '#ec4899', '#f97316', '#eab308', '#22c55e', '#ef4444'];

function formatTaskDue(date: string, time: string, endTime = ''): string {
  if (!date) return '';
  const parsed = new Date(`${date}T${time || '12:00'}:00`);
  if (Number.isNaN(parsed.getTime())) return date;
  const formatted = parsed.toLocaleString(undefined, time
    ? { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }
    : { month: 'short', day: 'numeric' });
  if (!time || !endTime) return formatted;
  const end = new Date(`${date}T${endTime}:00`);
  return `${formatted}–${end.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;
}

function calendarEndTime(startTime: string): string {
  if (!startTime) return '';
  const [hours, minutes] = startTime.split(':').map(Number);
  return `${String((hours + 1) % 24).padStart(2, '0')}:${String(minutes || 0).padStart(2, '0')}`;
}

const INTAKE_COLLAPSED_STORAGE_KEY = 'deepcanvas_kanban_intake_collapsed';

function getInitialIntakeCollapsed(): boolean {
  try {
    return localStorage.getItem(INTAKE_COLLAPSED_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function KanbanWorkspace({ onExit }: { onExit: () => void }) {
  const entries = useKanbanStore((state) => state.entries);
  const columns = useKanbanStore((state) => state.columns);
  const cards = useKanbanStore((state) => state.cards);
  const boards = useKanbanStore((state) => state.boards);
  const activeBoardId = useKanbanStore((state) => state.activeBoardId);
  const hydrate = useKanbanStore((state) => state.hydrate);
  const createBoard = useKanbanStore((state) => state.createBoard);
  const selectBoard = useKanbanStore((state) => state.selectBoard);
  const saveBoard = useKanbanStore((state) => state.saveBoard);
  const duplicateBoard = useKanbanStore((state) => state.duplicateBoard);
  const deleteBoard = useKanbanStore((state) => state.deleteBoard);
  const addEntry = useKanbanStore((state) => state.addEntry);
  const updateEntry = useKanbanStore((state) => state.updateEntry);
  const deleteEntry = useKanbanStore((state) => state.deleteEntry);
  const addEntrySubtask = useKanbanStore((state) => state.addEntrySubtask);
  const updateEntrySubtask = useKanbanStore((state) => state.updateEntrySubtask);
  const deleteEntrySubtask = useKanbanStore((state) => state.deleteEntrySubtask);
  const addColumn = useKanbanStore((state) => state.addColumn);
  const updateColumn = useKanbanStore((state) => state.updateColumn);
  const deleteColumn = useKanbanStore((state) => state.deleteColumn);
  const addManualCard = useKanbanStore((state) => state.addManualCard);
  const addCardFromEntry = useKanbanStore((state) => state.addCardFromEntry);
  const addCardFromSubtask = useKanbanStore((state) => state.addCardFromSubtask);
  const updateCard = useKanbanStore((state) => state.updateCard);
  const updateCardSubtask = useKanbanStore((state) => state.updateCardSubtask);
  const addCardSubtask = useKanbanStore((state) => state.addCardSubtask);
  const deleteCardSubtask = useKanbanStore((state) => state.deleteCardSubtask);
  const moveCard = useKanbanStore((state) => state.moveCard);
  const deleteCard = useKanbanStore((state) => state.deleteCard);
  const addCalendarItem = useKanbanStore((state) => state.addCalendarItem);

  const [entryTitle, setEntryTitle] = useState('');
  const [entryNotes, setEntryNotes] = useState('');
  const [entryDueDate, setEntryDueDate] = useState('');
  const [entryDueTime, setEntryDueTime] = useState('');
  const [entryEndTime, setEntryEndTime] = useState('');
  const [entryReminderMinutes, setEntryReminderMinutes] = useState<number | null>(null);
  const [entryColor, setEntryColor] = useState('#22c7bd');
  const me = useMemo(currentTeamUser, []);
  const [members, setMembers] = useState<TeamMember[]>([me]);
  const [entryAssigneeId, setEntryAssigneeId] = useState(me.id);
  const [entryPriority, setEntryPriority] = useState<KanbanEntry['priority']>('normal');
  const [subtaskDraft, setSubtaskDraft] = useState('');
  const [draftSubtasks, setDraftSubtasks] = useState<string[]>([]);
  const [columnDraft, setColumnDraft] = useState('');
  const [quickSubtaskDrafts, setQuickSubtaskDrafts] = useState<Record<string, string>>({});
  const [dropColumnId, setDropColumnId] = useState<string | null>(null);
  const [composerOpen, setComposerOpen] = useState(false);
  const [intakeCollapsed, setIntakeCollapsed] = useState(getInitialIntakeCollapsed);
  const [detailSelection, setDetailSelection] = useState<DetailSelection | null>(null);
  const [workspaceView, setWorkspaceView] = useState<'board' | 'calendar'>('calendar');
  const activeBoard = boards.find((board) => board.id === activeBoardId) ?? boards[0];
  const [boardNameDraft, setBoardNameDraft] = useState(activeBoard?.name ?? 'Delivery Flow');
  const [boardSaveStatus, setBoardSaveStatus] = useState('');
  const [reminderToast, setReminderToast] = useState('');

  useEffect(() => {
    void hydrate();
    void webRequest<TeamState>('team_up.state', {}, { timeoutMs: 15000 }).then((response) => {
      const team = (response.teams || []).find((item) => item.features?.includes('kanban'));
      const unique = new Map<string, TeamMember>();
      [me, ...(team?.members || [])].forEach((member) => { if (member.id) unique.set(member.id, member); });
      setMembers([...unique.values()]);
    }).catch(() => undefined);
  }, [hydrate, me]);

  useEffect(() => {
    setBoardNameDraft(activeBoard?.name ?? 'Delivery Flow');
    setBoardSaveStatus('');
  }, [activeBoardId, activeBoard?.name]);

  useEffect(() => {
    try {
      localStorage.setItem(INTAKE_COLLAPSED_STORAGE_KEY, String(intakeCollapsed));
    } catch {
      // The panel still collapses when browser storage is unavailable.
    }
  }, [intakeCollapsed]);

  useEffect(() => {
    const checkReminders = () => {
      const now = Date.now();
      const tasks = [...entries, ...cards.filter((card) => !card.sourceEntryId)];
      for (const task of tasks) {
        if (!task.dueDate || !task.dueTime || task.reminderMinutes === null) continue;
        const due = new Date(`${task.dueDate}T${task.dueTime}:00`).getTime();
        if (!Number.isFinite(due)) continue;
        const reminderAt = due - task.reminderMinutes * 60_000;
        const reminderKey = `deepcanvas_kanban_reminder_${task.id}_${task.dueDate}_${task.dueTime}_${task.reminderMinutes}`;
        if (now < reminderAt || now > due + 60_000 || localStorage.getItem(reminderKey)) continue;
        localStorage.setItem(reminderKey, new Date().toISOString());
        const message = `${task.title} is due ${formatTaskDue(task.dueDate, task.dueTime)}.`;
        setReminderToast(message);
        window.setTimeout(() => setReminderToast(''), 10000);
        if ('Notification' in window && Notification.permission === 'granted') {
          new Notification('Deep Canvas task reminder', { body: message, tag: reminderKey });
        }
      }
    };
    checkReminders();
    const timer = window.setInterval(checkReminders, 30_000);
    return () => window.clearInterval(timer);
  }, [cards, entries]);

  const columnCards = useMemo(() => {
    return columns.reduce<Record<string, KanbanCard[]>>((accumulator, column) => {
      accumulator[column.id] = cards.filter((card) => card.columnId === column.id);
      return accumulator;
    }, {});
  }, [cards, columns]);

  const boardCardCount = cards.length;
  const intakeCount = entries.length;
  const totalSubentryCount = entries.reduce((total, entry) => total + entry.subtasks.length, 0);

  const handleCreateEntry = () => {
    if (!entryTitle.trim()) return;
    addEntry({
      title: entryTitle,
      notes: entryNotes,
      subtasks: draftSubtasks,
      dueDate: entryDueDate,
      dueTime: entryDueTime,
      endTime: entryEndTime,
      reminderMinutes: entryReminderMinutes,
      color: entryColor,
      assigneeId: entryAssigneeId,
      assigneeName: members.find((member) => member.id === entryAssigneeId)?.displayName || me.displayName,
      priority: entryPriority,
    });
    setEntryTitle('');
    setEntryNotes('');
    setSubtaskDraft('');
    setDraftSubtasks([]);
    setEntryDueDate('');
    setEntryDueTime('');
    setEntryEndTime('');
    setEntryReminderMinutes(null);
    setEntryColor('#22c7bd');
    setEntryAssigneeId(me.id);
    setEntryPriority('normal');
    setComposerOpen(false);
  };

  const addCardToCalendar = (card: KanbanCard) => {
    if (!card.dueDate) {
      setDetailSelection({ kind: 'card', cardId: card.id });
      return;
    }
    if (card.calendarItemId) {
      setWorkspaceView('calendar');
      return;
    }
    const item = addCalendarItem({
      title: card.title || 'Untitled task',
      notes: card.notes,
      kind: 'task',
      date: card.dueDate,
      startTime: card.dueTime,
      endTime: card.endTime || calendarEndTime(card.dueTime),
      allDay: !card.dueTime,
    });
    if (item) updateCard(card.id, { calendarItemId: item.id });
  };

  const handleAddDraftSubtask = () => {
    const clean = subtaskDraft.trim();
    if (!clean) return;
    setDraftSubtasks((current) => [...current, clean]);
    setSubtaskDraft('');
  };

  const handleAddQuickSubtask = (entryId: string) => {
    const draft = quickSubtaskDrafts[entryId] ?? '';
    addEntrySubtask(entryId, draft);
    setQuickSubtaskDrafts((current) => ({ ...current, [entryId]: '' }));
  };

  const handleColumnDrop = (columnId: string, event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    setDropColumnId(null);
    const payload = getDragPayload(event);
    if (!payload) return;

    if (payload.type === 'card') {
      moveCard(payload.cardId, columnId);
      return;
    }

    if (payload.type === 'entry') {
      addCardFromEntry(payload.entryId, columnId);
      return;
    }

    addCardFromSubtask(payload.entryId, payload.subtaskId, columnId);
  };

  return (
    <div className="feature-kanban__workspace animate-rise">
      <div className="feature-kanban__saved-boards" aria-label="Saved Kanban boards">
        <label className="feature-kanban__board-picker-label">
          <span>Saved boards</span>
          <select value={activeBoardId} onChange={(event) => selectBoard(event.target.value)}>
            {boards.map((board) => <option key={board.id} value={board.id}>{board.name}</option>)}
          </select>
        </label>
        <input
          className="feature-kanban__input feature-kanban__input--board-name"
          value={boardNameDraft}
          onChange={(event) => setBoardNameDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && boardNameDraft.trim()) {
              saveBoard(boardNameDraft);
              setBoardSaveStatus('Saved');
            }
          }}
          aria-label="Board name"
          placeholder="Board name"
        />
        <button type="button" className="feature-kanban__primary-button" onClick={() => {
          if (!boardNameDraft.trim()) return;
          saveBoard(boardNameDraft);
          setBoardSaveStatus('Saved');
        }}>Save board</button>
        <button type="button" className="feature-kanban__ghost-button" onClick={() => {
          const name = window.prompt('Name your new board', `Board ${boards.length + 1}`)?.trim();
          if (name) createBoard(name);
        }}>New board</button>
        <button type="button" className="feature-kanban__ghost-button" onClick={() => duplicateBoard(activeBoardId)}>Duplicate</button>
        <button type="button" className="feature-kanban__danger-button" disabled={boards.length <= 1} onClick={() => {
          if (boards.length > 1 && window.confirm(`Delete “${activeBoard?.name ?? 'this board'}”?`)) deleteBoard(activeBoardId);
        }}>Delete</button>
        {boardSaveStatus ? <span className="feature-kanban__save-status">{boardSaveStatus}</span> : null}
      </div>
      <div className="feature-kanban__view-tabs" role="tablist" aria-label="Kanban views">
        <button type="button" role="tab" aria-selected={workspaceView === 'board'} className={workspaceView === 'board' ? 'is-active' : ''} onClick={() => setWorkspaceView('board')}>Kanban</button>
        <button type="button" role="tab" aria-selected={workspaceView === 'calendar'} className={workspaceView === 'calendar' ? 'is-active' : ''} onClick={() => setWorkspaceView('calendar')}>Calendar</button>
      </div>
      {workspaceView === 'calendar' ? <KanbanCalendarView onExit={onExit} /> : (
      <div className={`feature-kanban ${intakeCollapsed ? 'feature-kanban--intake-collapsed' : ''}`}>
      {reminderToast ? <div className="feature-kanban__reminder-toast" role="status">{reminderToast}</div> : null}
      {!intakeCollapsed ? <section className="feature-kanban__intake" aria-label="Task intake">
        <div className="feature-kanban__panel feature-kanban__panel--composer">
          <div className="feature-kanban__panel-header">
            <div>
              <div className="feature-kanban__eyebrow">Task Intake</div>
              <h2 className="feature-kanban__panel-title">Build Tasks</h2>
            </div>
            <div className="feature-kanban__panel-actions">
              <div className="feature-kanban__stat-pill">{formatCountLabel(intakeCount, 'task', 'tasks')}</div>
              <button
                type="button"
                className="feature-kanban__collapse-button"
                onClick={() => setIntakeCollapsed(true)}
                aria-label="Collapse task intake"
                title="Collapse task intake"
              >
                ‹
              </button>
            </div>
          </div>

          <button
            type="button"
            className="feature-kanban__primary-button feature-kanban__primary-button--full"
            onClick={() => setComposerOpen((current) => !current)}
          >
            {composerOpen ? 'Close task form' : 'Create task'}
          </button>

          {composerOpen ? (
            <div className="feature-kanban__composer">
              <input
                value={entryTitle}
                onChange={(event) => setEntryTitle(event.target.value)}
                className="feature-kanban__input feature-kanban__input--title"
                placeholder="Main task title"
              />
              <textarea
                value={entryNotes}
                onChange={(event) => setEntryNotes(event.target.value)}
                className="feature-kanban__textarea"
                placeholder="Notes, context, owner, due date, or acceptance details"
                rows={3}
              />

              <div className="feature-kanban__schedule-grid">
                <label className="feature-kanban__compact-field"><span>Due date</span><input type="date" className="feature-kanban__input" value={entryDueDate} onChange={(event) => setEntryDueDate(event.target.value)} /></label>
                <label className="feature-kanban__compact-field"><span>Time</span><input type="time" className="feature-kanban__input" value={entryDueTime} onChange={(event) => setEntryDueTime(event.target.value)} /></label>
                <label className="feature-kanban__compact-field"><span>End time</span><input type="time" className="feature-kanban__input" value={entryEndTime} min={entryDueTime || undefined} onChange={(event) => setEntryEndTime(event.target.value)} /></label>
                <label className="feature-kanban__compact-field"><span>Reminder</span><select className="feature-kanban__input" value={entryReminderMinutes ?? ''} onChange={(event) => {
                  const value = event.target.value === '' ? null : Number(event.target.value);
                  setEntryReminderMinutes(value);
                  if (value !== null && 'Notification' in window && Notification.permission === 'default') void Notification.requestPermission();
                }}><option value="">None</option><option value="0">At due time</option><option value="15">15 minutes before</option><option value="60">1 hour before</option><option value="1440">1 day before</option></select></label>
                <label className="feature-kanban__compact-field"><span>Assigned to</span><select className="feature-kanban__input" value={entryAssigneeId} onChange={(event) => setEntryAssigneeId(event.target.value)}>{members.map((member) => <option key={member.id} value={member.id}>{member.displayName || member.email}</option>)}</select></label>
                <label className="feature-kanban__compact-field"><span>Priority</span><select className="feature-kanban__input" value={entryPriority} onChange={(event) => setEntryPriority(event.target.value as KanbanEntry['priority'])}><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></select></label>
              </div>
              <TaskColorPicker value={entryColor} onChange={setEntryColor} />

              <div className="feature-kanban__inline-form">
                <input
                  value={subtaskDraft}
                  onChange={(event) => setSubtaskDraft(event.target.value)}
                  className="feature-kanban__input"
                  placeholder="Subtask"
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      handleAddDraftSubtask();
                    }
                  }}
                />
                <button type="button" className="feature-kanban__ghost-button" onClick={handleAddDraftSubtask}>
                  Add
                </button>
              </div>

              {draftSubtasks.length > 0 ? (
                <div className="feature-kanban__draft-list">
                  {draftSubtasks.map((item, index) => (
                    <button
                      key={`${item}-${index}`}
                      type="button"
                      className="feature-kanban__draft-row"
                      onClick={() => setDraftSubtasks((current) => current.filter((_, currentIndex) => currentIndex !== index))}
                      title="Remove subtask"
                    >
                      <span>{item}</span>
                      <span aria-hidden="true">x</span>
                    </button>
                  ))}
                </div>
              ) : null}

              <button type="button" className="feature-kanban__primary-button feature-kanban__primary-button--full" onClick={handleCreateEntry}>
                Save task
              </button>
            </div>
          ) : null}
        </div>

        <div className="feature-kanban__panel feature-kanban__panel--queue">
          <div className="feature-kanban__panel-header">
            <div>
              <div className="feature-kanban__eyebrow">Queue</div>
              <h3 className="feature-kanban__panel-title">Ready for Board</h3>
            </div>
            <div className="feature-kanban__stat-pill">{formatCountLabel(totalSubentryCount, 'subtask', 'subtasks')}</div>
          </div>

          <div className="feature-kanban__task-list">
            {entries.length === 0 ? (
              <div className="feature-kanban__empty-state">Create a task, then use + or drag it into a column.</div>
            ) : (
              entries.map((entry) => (
                <div key={entry.id} className="feature-kanban__task-group">
                  <div
                    className="feature-kanban__task-row feature-kanban__task-row--main"
                    style={{ borderLeftColor: entry.color }}
                    draggable
                    onDragStart={(event) => setDragPayload(event, { type: 'entry', entryId: entry.id })}
                  >
                    <button
                      type="button"
                      className="feature-kanban__task-text feature-kanban__task-text--main"
                      onClick={() => setDetailSelection({ kind: 'entry', entryId: entry.id })}
                      title="Open task details"
                    >
                      {entry.title || 'Untitled task'}
                    </button>
                    {entry.dueDate ? <span className="feature-kanban__due-chip">{formatTaskDue(entry.dueDate, entry.dueTime, entry.endTime)}</span> : null}
                    <span className="feature-kanban__muted-count">{entry.subtasks.length}</span>
                    <button type="button" className="feature-kanban__icon-button" onClick={() => addCardFromEntry(entry.id)} title="Add task to board">
                      +
                    </button>
                    <button type="button" className="feature-kanban__icon-button feature-kanban__icon-button--danger" onClick={() => deleteEntry(entry.id)} title="Delete task">
                      x
                    </button>
                  </div>

                  {entry.subtasks.map((subtask) => (
                    <div
                      key={subtask.id}
                      className="feature-kanban__task-row feature-kanban__task-row--subtask"
                      draggable
                      onDragStart={(event) => setDragPayload(event, { type: 'subtask', entryId: entry.id, subtaskId: subtask.id })}
                    >
                      <button
                        type="button"
                        className="feature-kanban__task-text feature-kanban__task-text--subtask"
                        onClick={() => setDetailSelection({ kind: 'entrySubtask', entryId: entry.id, subtaskId: subtask.id })}
                        title="Open subtask details"
                      >
                        {subtask.title || 'Untitled subtask'}
                      </button>
                      <button type="button" className="feature-kanban__icon-button" onClick={() => addCardFromSubtask(entry.id, subtask.id)} title="Add subtask to board">
                        +
                      </button>
                      <button type="button" className="feature-kanban__icon-button feature-kanban__icon-button--danger" onClick={() => deleteEntrySubtask(entry.id, subtask.id)} title="Delete subtask">
                        x
                      </button>
                    </div>
                  ))}

                  <div className="feature-kanban__quick-subtask">
                    <input
                      value={quickSubtaskDrafts[entry.id] ?? ''}
                      onChange={(event) => setQuickSubtaskDrafts((current) => ({ ...current, [entry.id]: event.target.value }))}
                      className="feature-kanban__input feature-kanban__input--quick"
                      placeholder="Add subtask"
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault();
                          handleAddQuickSubtask(entry.id);
                        }
                      }}
                    />
                    <button type="button" className="feature-kanban__ghost-button feature-kanban__ghost-button--tight" onClick={() => handleAddQuickSubtask(entry.id)}>
                      Add
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </section> : null}

      <section className="feature-kanban__board-shell" aria-label="Kanban board">
        <div className="feature-kanban__board-toolbar">
          <div className="feature-kanban__board-heading">
            {intakeCollapsed ? (
              <button
                type="button"
                className="feature-kanban__restore-intake"
                onClick={() => setIntakeCollapsed(false)}
                aria-label="Expand task intake"
              >
                <span aria-hidden="true">›</span> Task intake
              </button>
            ) : null}
            <div className="feature-kanban__eyebrow">Kanban Board</div>
            <h2 className="feature-kanban__panel-title feature-kanban__panel-title--board">{activeBoard?.name ?? 'Delivery Flow'}</h2>
          </div>
          <div className="feature-kanban__board-stats">
            <div className="feature-kanban__stat-pill">{formatCountLabel(boardCardCount, 'card', 'cards')}</div>
            <input
              value={columnDraft}
              onChange={(event) => setColumnDraft(event.target.value)}
              className="feature-kanban__input feature-kanban__input--toolbar"
              placeholder="New column"
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  addColumn(columnDraft);
                  setColumnDraft('');
                }
              }}
            />
            <button
              type="button"
              className="feature-kanban__primary-button feature-kanban__primary-button--toolbar"
              onClick={() => {
                addColumn(columnDraft);
                setColumnDraft('');
              }}
            >
              Add column
            </button>
            <button type="button" className="feature-workspace__back feature-workspace__back--inline" onClick={onExit}>
              Back to chat
            </button>
          </div>
        </div>

        <div className="feature-kanban__board-grid">
          {columns.map((column) => (
            <section
              key={column.id}
              className={`feature-kanban__column ${dropColumnId === column.id ? 'is-drop-target' : ''}`}
              onDragOver={(event) => {
                event.preventDefault();
                setDropColumnId(column.id);
              }}
              onDragLeave={() => {
                setDropColumnId((current) => (current === column.id ? null : current));
              }}
              onDrop={(event) => handleColumnDrop(column.id, event)}
            >
              <div className="feature-kanban__column-header">
                <input
                  value={column.title}
                  onChange={(event) => updateColumn(column.id, event.target.value)}
                  className="feature-kanban__column-title"
                  aria-label="Column title"
                  title="Column title"
                  placeholder="Column title"
                />
                <span className="feature-kanban__column-count">{columnCards[column.id]?.length ?? 0}</span>
                <button type="button" className="feature-kanban__icon-button" onClick={() => addManualCard(column.id)} title="Add card">
                  +
                </button>
                <button
                  type="button"
                  className="feature-kanban__icon-button feature-kanban__icon-button--danger"
                  onClick={() => deleteColumn(column.id)}
                  disabled={columns.length <= 1}
                  title={columns.length <= 1 ? 'Keep at least one column' : 'Delete column'}
                >
                  x
                </button>
              </div>

              <div className="feature-kanban__card-list">
                {(columnCards[column.id] ?? []).map((card) => (
                  <article
                    key={card.id}
                    className="feature-kanban__board-card"
                    style={{ borderColor: card.color }}
                    draggable
                    onDragStart={(event) => setDragPayload(event, { type: 'card', cardId: card.id })}
                  >
                    <button
                      type="button"
                      className="feature-kanban__card-main"
                      onClick={() => setDetailSelection({ kind: 'card', cardId: card.id })}
                      title="Open card details"
                    >
                      <span className="feature-kanban__card-title">{card.title || 'Untitled card'}</span>
                      {card.parentTitle ? <span className="feature-kanban__card-parent">From {card.parentTitle}</span> : null}
                      {card.dueDate ? <span className="feature-kanban__card-due">{formatTaskDue(card.dueDate, card.dueTime, card.endTime)}</span> : null}
                    </button>
                    <div className="feature-kanban__card-actions">
                      {card.subtasks.length > 0 ? <span className="feature-kanban__muted-count">{card.subtasks.length}</span> : null}
                      <button type="button" className="feature-kanban__icon-button feature-kanban__icon-button--danger" onClick={() => deleteCard(card.id)} title="Delete card">
                        x
                      </button>
                    </div>

                    <button
                      type="button"
                      className={`feature-kanban__calendar-button${card.calendarItemId ? ' is-added' : ''}`}
                      onClick={() => addCardToCalendar(card)}
                    >
                      {card.calendarItemId ? 'View calendar' : card.dueDate ? 'Add to calendar' : 'Set date + calendar'}
                    </button>

                    {card.subtasks.length > 0 ? (
                      <div className="feature-kanban__card-subtasks">
                        {card.subtasks.slice(0, 3).map((subtask) => (
                          <button
                            key={subtask.id}
                            type="button"
                            className="feature-kanban__card-subtask"
                            onClick={() => setDetailSelection({ kind: 'cardSubtask', cardId: card.id, subtaskId: subtask.id })}
                          >
                            {subtask.title || 'Untitled checklist item'}
                          </button>
                        ))}
                        {card.subtasks.length > 3 ? <span className="feature-kanban__more-count">+{card.subtasks.length - 3} more</span> : null}
                      </div>
                    ) : null}
                  </article>
                ))}

                {(columnCards[column.id] ?? []).length === 0 ? (
                  <div className="feature-kanban__drop-zone">Drop tasks here or use + to create a card.</div>
                ) : null}
              </div>
            </section>
          ))}
        </div>
      </section>

      {detailSelection ? (
        <KanbanDetailModal
          selection={detailSelection}
          entries={entries}
          cards={cards}
          onClose={() => setDetailSelection(null)}
          updateEntry={updateEntry}
          deleteEntry={deleteEntry}
          addEntrySubtask={addEntrySubtask}
          updateEntrySubtask={updateEntrySubtask}
          deleteEntrySubtask={deleteEntrySubtask}
          addCardFromEntry={addCardFromEntry}
          addCardFromSubtask={addCardFromSubtask}
          updateCard={updateCard}
          deleteCard={deleteCard}
          addCardSubtask={addCardSubtask}
          updateCardSubtask={updateCardSubtask}
          deleteCardSubtask={deleteCardSubtask}
          addCardToCalendar={addCardToCalendar}
          members={members}
        />
      ) : null}
      </div>
      )}
    </div>
  );
}

interface KanbanDetailModalProps {
  selection: DetailSelection;
  entries: KanbanEntry[];
  cards: KanbanCard[];
  onClose: () => void;
  updateEntry: (entryId: string, updates: Partial<Pick<KanbanEntry, 'title' | 'notes' | 'dueDate' | 'dueTime' | 'endTime' | 'assigneeId' | 'assigneeName' | 'priority' | 'reminderMinutes' | 'color'>>) => void;
  deleteEntry: (entryId: string) => void;
  addEntrySubtask: (entryId: string, title: string) => void;
  updateEntrySubtask: (entryId: string, subtaskId: string, title: string) => void;
  deleteEntrySubtask: (entryId: string, subtaskId: string) => void;
  addCardFromEntry: (entryId: string, columnId?: string) => void;
  addCardFromSubtask: (entryId: string, subtaskId: string, columnId?: string) => void;
  updateCard: (cardId: string, updates: Partial<Pick<KanbanCard, 'title' | 'notes' | 'dueDate' | 'dueTime' | 'endTime' | 'assigneeId' | 'assigneeName' | 'priority' | 'reminderMinutes' | 'color' | 'calendarItemId'>>) => void;
  deleteCard: (cardId: string) => void;
  addCardSubtask: (cardId: string, title: string) => void;
  updateCardSubtask: (cardId: string, subtaskId: string, title: string) => void;
  deleteCardSubtask: (cardId: string, subtaskId: string) => void;
  addCardToCalendar: (card: KanbanCard) => void;
  members: TeamMember[];
}

function KanbanDetailModal(props: KanbanDetailModalProps) {
  const [newSubtaskTitle, setNewSubtaskTitle] = useState('');
  const {
    selection,
    entries,
    cards,
    onClose,
    updateEntry,
    deleteEntry,
    addEntrySubtask,
    updateEntrySubtask,
    deleteEntrySubtask,
    addCardFromEntry,
    addCardFromSubtask,
    updateCard,
    deleteCard,
    addCardSubtask,
    updateCardSubtask,
    deleteCardSubtask,
    addCardToCalendar,
    members,
  } = props;

  if (selection.kind === 'entry') {
    const entry = entries.find((item) => item.id === selection.entryId);
    if (!entry) return null;

    return (
      <ModalShell title="Task details" onClose={onClose}>
        <label className="feature-kanban__modal-field">
          <span>Task</span>
          <input value={entry.title} onChange={(event) => updateEntry(entry.id, { title: event.target.value })} className="feature-kanban__input feature-kanban__input--title" />
        </label>
        <TaskScheduleFields item={entry} members={members} onChange={(updates) => updateEntry(entry.id, updates)} />
        <label className="feature-kanban__modal-field">
          <span>Notes</span>
          <textarea value={entry.notes} onChange={(event) => updateEntry(entry.id, { notes: event.target.value })} className="feature-kanban__textarea" rows={5} />
        </label>
        <div className="feature-kanban__modal-section">
          <div className="feature-kanban__modal-section-head">
            <span>Subtasks</span>
            <button type="button" className="feature-kanban__ghost-button feature-kanban__ghost-button--tight" onClick={() => addCardFromEntry(entry.id)}>
              Add task to board
            </button>
          </div>
          {entry.subtasks.map((subtask) => (
            <div key={subtask.id} className="feature-kanban__modal-row">
              <input value={subtask.title} onChange={(event) => updateEntrySubtask(entry.id, subtask.id, event.target.value)} className="feature-kanban__input feature-kanban__input--quick" aria-label="Subtask title" title="Subtask title" placeholder="Subtask title" />
              <button type="button" className="feature-kanban__icon-button" onClick={() => addCardFromSubtask(entry.id, subtask.id)} title="Add subtask to board">+</button>
              <button type="button" className="feature-kanban__icon-button feature-kanban__icon-button--danger" onClick={() => deleteEntrySubtask(entry.id, subtask.id)} title="Delete subtask">x</button>
            </div>
          ))}
          <AddItemForm value={newSubtaskTitle} onChange={setNewSubtaskTitle} onAdd={() => {
            addEntrySubtask(entry.id, newSubtaskTitle);
            setNewSubtaskTitle('');
          }} placeholder="New subtask" />
        </div>
        <div className="feature-kanban__modal-actions">
          <button type="button" className="feature-kanban__danger-button" onClick={() => { deleteEntry(entry.id); onClose(); }}>Delete task</button>
        </div>
      </ModalShell>
    );
  }

  if (selection.kind === 'entrySubtask') {
    const entry = entries.find((item) => item.id === selection.entryId);
    const subtask = entry?.subtasks.find((item) => item.id === selection.subtaskId);
    if (!entry || !subtask) return null;

    return (
      <ModalShell title="Subtask details" onClose={onClose}>
        <div className="feature-kanban__modal-kicker">Parent task: {entry.title}</div>
        <label className="feature-kanban__modal-field">
          <span>Subtask</span>
          <input value={subtask.title} onChange={(event) => updateEntrySubtask(entry.id, subtask.id, event.target.value)} className="feature-kanban__input feature-kanban__input--title" />
        </label>
        <label className="feature-kanban__modal-field">
          <span>Parent notes</span>
          <textarea value={entry.notes} onChange={(event) => updateEntry(entry.id, { notes: event.target.value })} className="feature-kanban__textarea" rows={5} />
        </label>
        <div className="feature-kanban__modal-actions">
          <button type="button" className="feature-kanban__primary-button" onClick={() => addCardFromSubtask(entry.id, subtask.id)}>Add to board</button>
          <button type="button" className="feature-kanban__danger-button" onClick={() => { deleteEntrySubtask(entry.id, subtask.id); onClose(); }}>Delete subtask</button>
        </div>
      </ModalShell>
    );
  }

  if (selection.kind === 'card') {
    const card = cards.find((item) => item.id === selection.cardId);
    if (!card) return null;

    return (
      <ModalShell title="Card details" onClose={onClose}>
        {card.parentTitle ? <div className="feature-kanban__modal-kicker">From {card.parentTitle}</div> : null}
        <label className="feature-kanban__modal-field">
          <span>Card</span>
          <input value={card.title} onChange={(event) => updateCard(card.id, { title: event.target.value })} className="feature-kanban__input feature-kanban__input--title" />
        </label>
        <label className="feature-kanban__modal-field">
          <span>Notes</span>
          <textarea value={card.notes} onChange={(event) => updateCard(card.id, { notes: event.target.value })} className="feature-kanban__textarea" rows={5} />
        </label>
        <TaskScheduleFields item={card} members={members} onChange={(updates) => updateCard(card.id, {
          ...updates,
          ...(('dueDate' in updates || 'dueTime' in updates || 'endTime' in updates) ? { calendarItemId: null } : {}),
        })} />
        <div className="feature-kanban__modal-section">
          <div className="feature-kanban__modal-section-head"><span>Checklist</span></div>
          {card.subtasks.map((subtask) => (
            <div key={subtask.id} className="feature-kanban__modal-row">
              <input value={subtask.title} onChange={(event) => updateCardSubtask(card.id, subtask.id, event.target.value)} className="feature-kanban__input feature-kanban__input--quick" aria-label="Checklist item" title="Checklist item" placeholder="Checklist item" />
              <button type="button" className="feature-kanban__icon-button feature-kanban__icon-button--danger" onClick={() => deleteCardSubtask(card.id, subtask.id)} title="Delete checklist item">x</button>
            </div>
          ))}
          <AddItemForm value={newSubtaskTitle} onChange={setNewSubtaskTitle} onAdd={() => {
            addCardSubtask(card.id, newSubtaskTitle);
            setNewSubtaskTitle('');
          }} placeholder="New checklist item" />
        </div>
        <div className="feature-kanban__modal-actions">
          <button type="button" className="feature-kanban__primary-button" onClick={() => { addCardToCalendar(card); if (card.dueDate) onClose(); }}>
            {card.calendarItemId ? 'View calendar' : card.dueDate ? 'Add to calendar' : 'Choose a date first'}
          </button>
          <button type="button" className="feature-kanban__danger-button" onClick={() => { deleteCard(card.id); onClose(); }}>Delete card</button>
        </div>
      </ModalShell>
    );
  }

  const card = cards.find((item) => item.id === selection.cardId);
  const subtask = card?.subtasks.find((item) => item.id === selection.subtaskId);
  if (!card || !subtask) return null;

  return (
    <ModalShell title="Checklist item" onClose={onClose}>
      <div className="feature-kanban__modal-kicker">Card: {card.title}</div>
      <label className="feature-kanban__modal-field">
        <span>Item</span>
        <input value={subtask.title} onChange={(event) => updateCardSubtask(card.id, subtask.id, event.target.value)} className="feature-kanban__input feature-kanban__input--title" />
      </label>
      <label className="feature-kanban__modal-field">
        <span>Card notes</span>
        <textarea value={card.notes} onChange={(event) => updateCard(card.id, { notes: event.target.value })} className="feature-kanban__textarea" rows={5} />
      </label>
      <div className="feature-kanban__modal-actions">
        <button type="button" className="feature-kanban__danger-button" onClick={() => { deleteCardSubtask(card.id, subtask.id); onClose(); }}>Delete item</button>
      </div>
    </ModalShell>
  );
}

interface ScheduledTaskFields {
  dueDate: string;
  dueTime: string;
  endTime: string;
  reminderMinutes: number | null;
  color: string;
  assigneeId: string;
  assigneeName: string;
  priority: KanbanEntry['priority'];
}

function TaskScheduleFields({ item, members, onChange }: {
  item: ScheduledTaskFields;
  members: TeamMember[];
  onChange: (updates: Partial<ScheduledTaskFields>) => void;
}) {
  return (
    <div className="feature-kanban__schedule-editor">
      <div className="feature-kanban__schedule-grid">
        <label className="feature-kanban__compact-field"><span>Due date</span><input type="date" className="feature-kanban__input" value={item.dueDate} onChange={(event) => onChange({ dueDate: event.target.value })} /></label>
        <label className="feature-kanban__compact-field"><span>Start time</span><input type="time" className="feature-kanban__input" value={item.dueTime} onChange={(event) => onChange({ dueTime: event.target.value })} /></label>
        <label className="feature-kanban__compact-field"><span>End time</span><input type="time" className="feature-kanban__input" value={item.endTime} min={item.dueTime || undefined} onChange={(event) => onChange({ endTime: event.target.value })} /></label>
        <label className="feature-kanban__compact-field"><span>Reminder</span><select className="feature-kanban__input" value={item.reminderMinutes ?? ''} onChange={(event) => {
          const reminderMinutes = event.target.value === '' ? null : Number(event.target.value);
          onChange({ reminderMinutes });
          if (reminderMinutes !== null && 'Notification' in window && Notification.permission === 'default') void Notification.requestPermission();
        }}><option value="">None</option><option value="0">At due time</option><option value="15">15 minutes before</option><option value="60">1 hour before</option><option value="1440">1 day before</option></select></label>
        <label className="feature-kanban__compact-field"><span>Assigned to</span><select className="feature-kanban__input" value={item.assigneeId} onChange={(event) => { const member = members.find((candidate) => candidate.id === event.target.value); onChange({ assigneeId: event.target.value, assigneeName: member?.displayName || member?.email || '' }); }}><option value="">Unassigned</option>{members.map((member) => <option key={member.id} value={member.id}>{member.displayName || member.email}</option>)}</select></label>
        <label className="feature-kanban__compact-field"><span>Priority</span><select className="feature-kanban__input" value={item.priority} onChange={(event) => onChange({ priority: event.target.value as KanbanEntry['priority'] })}><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></select></label>
      </div>
      <TaskColorPicker value={item.color} onChange={(color) => onChange({ color })} />
    </div>
  );
}

function TaskColorPicker({ value, onChange }: { value: string; onChange: (color: string) => void }) {
  return (
    <div className="feature-kanban__color-field">
      <span>Border color</span>
      <div className="feature-kanban__color-options">
        {TASK_COLORS.map((color) => (
          <button key={color} type="button" className={value === color ? 'is-selected' : ''} style={{ backgroundColor: color }} onClick={() => onChange(color)} aria-label={`Use ${color} border`} />
        ))}
        <input type="color" value={value} onChange={(event) => onChange(event.target.value)} aria-label="Custom border color" title="Custom border color" />
      </div>
    </div>
  );
}

function ModalShell({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  return (
    <div className="feature-kanban__modal-backdrop" role="presentation" onMouseDown={onClose}>
      <section className="feature-kanban__modal" role="dialog" aria-modal="true" aria-label={title} onMouseDown={(event) => event.stopPropagation()}>
        <header className="feature-kanban__modal-header">
          <h2>{title}</h2>
          <button type="button" className="feature-kanban__icon-button" onClick={onClose} title="Close">x</button>
        </header>
        {children}
      </section>
    </div>
  );
}

function AddItemForm({ value, onChange, onAdd, placeholder }: { value: string; onChange: (value: string) => void; onAdd: () => void; placeholder: string }) {
  return (
    <div className="feature-kanban__modal-row">
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="feature-kanban__input feature-kanban__input--quick"
        placeholder={placeholder}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            onAdd();
          }
        }}
      />
      <button type="button" className="feature-kanban__ghost-button feature-kanban__ghost-button--tight" onClick={onAdd}>Add</button>
    </div>
  );
}

