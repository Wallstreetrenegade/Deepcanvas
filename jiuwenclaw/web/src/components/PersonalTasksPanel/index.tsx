import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bell, CalendarDays, Check, File, NotebookPen, Paperclip, Plus, Trash2 } from 'lucide-react';
import { webRequest } from '../../services/webClient';
import { useKanbanStore } from '../../stores/kanbanStore';
import './PersonalTasksPanel.css';

type Kind = 'task' | 'note';
type StoredFile = { id: string; name: string; mimeType: string; sizeBytes: number; notes?: string; createdAt?: string };
type StorageState = { files?: StoredFile[] };
type LegacyItem = { kind: Kind; title: string; body?: string; dueAt?: string };
type TeamMember = { id: string; email: string; displayName: string };
type TeamState = { teams?: Array<{ features?: string[]; members?: TeamMember[] }> };
const LEGACY_KEY = 'personal_workspace_v1';
const MAX_FILE_BYTES = 25 * 1024 * 1024;

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('Could not read file.'));
    reader.readAsDataURL(file);
  });
}

function noteData(file: StoredFile): { title: string; body: string } | null {
  try {
    const value = JSON.parse(file.notes || '{}');
    return value?.type === 'personal-note' ? { title: String(value.title || file.name.replace(/\.txt$/i, '')), body: String(value.body || '') } : null;
  } catch { return null; }
}

function currentUser(): TeamMember {
  try {
    const user = JSON.parse(localStorage.getItem('exclaw_auth_session') || '{}').user || {};
    return { id: String(user.id || ''), email: String(user.email || ''), displayName: String(user.displayName || user.email || 'Me') };
  } catch { return { id: '', email: '', displayName: 'Me' }; }
}

function isTransientConnectionError(reason: unknown): boolean {
  const message = reason instanceof Error ? reason.message : String(reason || '');
  return /connection unavailable|websocket|ws[_ -]?(?:not ready|disconnected)/i.test(message);
}

export function PersonalTasksPanel({ scope = 'mine' }: { scope?: 'all' | 'mine' }) {
  const me = useMemo(currentUser, []);
  const [kind, setKind] = useState<Kind>('task');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [dueAt, setDueAt] = useState('');
  const [addToCalendar, setAddToCalendar] = useState(false);
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [storageFiles, setStorageFiles] = useState<StoredFile[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [members, setMembers] = useState<TeamMember[]>([me]);
  const [assigneeId, setAssigneeId] = useState(me.id);
  const [priority, setPriority] = useState<'low' | 'normal' | 'high' | 'urgent'>('normal');
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const migrationStarted = useRef(false);
  const entries = useKanbanStore((state) => state.entries);
  const cards = useKanbanStore((state) => state.cards);
  const columns = useKanbanStore((state) => state.columns);
  const hydrate = useKanbanStore((state) => state.hydrate);
  const addEntry = useKanbanStore((state) => state.addEntry);
  const updateEntry = useKanbanStore((state) => state.updateEntry);
  const deleteEntry = useKanbanStore((state) => state.deleteEntry);
  const moveCard = useKanbanStore((state) => state.moveCard);
  const deleteCard = useKanbanStore((state) => state.deleteCard);
  const addCalendarItem = useKanbanStore((state) => state.addCalendarItem);

  const loadStorage = useCallback(async () => {
    const response = await webRequest<{ state?: StorageState }>('storage.get_state');
    setStorageFiles(Array.isArray(response.state?.files) ? response.state!.files! : []);
  }, []);

  const loadMembers = useCallback(async () => {
    const response = await webRequest<TeamState>('team_up.state', {}, { timeoutMs: 15000 });
    const team = (response.teams || []).find((item) => item.features?.includes('kanban'));
    const unique = new Map<string, TeamMember>();
    [me, ...(team?.members || [])].forEach((member) => { if (member.id) unique.set(member.id, member); });
    setMembers([...unique.values()]);
  }, [me]);

  const upload = useCallback(async (file: File, notes = '') => {
    const response = await webRequest<{ fileId?: string; state?: StorageState }>('storage.upload_file', { file: {
      name: file.name, mimeType: file.type || 'application/octet-stream', sizeBytes: file.size,
      dataUrl: await readAsDataUrl(file), folderId: 'root', notes,
    } }, { timeoutMs: 120000 });
    if (!response.fileId) throw new Error(`Could not store ${file.name}.`);
    if (response.state?.files) setStorageFiles(response.state.files);
    return response.fileId;
  }, []);

  useEffect(() => {
    // Tasks are canonical in Kanban and must remain usable even when an
    // optional legacy WebSocket service (Storage/team lookup) is reconnecting.
    void Promise.all([hydrate(), loadStorage().catch(() => undefined), loadMembers().catch(() => undefined)])
      .then(() => setError(''))
      .catch((reason) => {
        if (!isTransientConnectionError(reason)) {
          setError(reason instanceof Error ? reason.message : 'Workspace could not be loaded.');
        }
      })
      .finally(() => setLoading(false));
  }, [hydrate, loadMembers, loadStorage]);

  useEffect(() => {
    const timer = window.setInterval(() => void hydrate(), 10_000);
    return () => window.clearInterval(timer);
  }, [hydrate]);

  useEffect(() => {
    if (loading || migrationStarted.current) return;
    migrationStarted.current = true;
    void webRequest<{ settings?: Record<string, unknown> }>('user.settings.get', {}, { timeoutMs: 15000 }).then(async (response) => {
      const legacy = Array.isArray(response.settings?.[LEGACY_KEY]) ? response.settings![LEGACY_KEY] as LegacyItem[] : [];
      for (const item of legacy) {
        if (item.kind === 'task') {
          const [dueDate = '', dueTime = ''] = String(item.dueAt || '').split('T');
          addEntry({ title: item.title || 'Task', notes: item.body || '', dueDate, dueTime, color: '#22c7bd' });
        } else {
          const content = item.body || item.title || 'Note';
          await upload(new window.File([content], `${item.title || 'Note'}.txt`, { type: 'text/plain' }), JSON.stringify({ type: 'personal-note', title: item.title || 'Note', body: content }));
        }
      }
      if (legacy.length) await webRequest('user.settings.set', { settings: { [LEGACY_KEY]: [] } }, { timeoutMs: 20000 });
    }).catch((reason) => {
      if (!isTransientConnectionError(reason)) {
        setError(reason instanceof Error ? reason.message : 'Older tasks could not be migrated.');
      }
    });
  }, [addEntry, loading, upload]);

  const notes = useMemo(() => storageFiles.map((file) => ({ file, data: noteData(file) })).filter((item): item is { file: StoredFile; data: { title: string; body: string } } => Boolean(item.data)), [storageFiles]);
  const doneColumnId = columns.find((column) => column.title.toLowerCase() === 'done')?.id || '';
  const visibleEntries = entries.filter((item) => scope === 'all' || !item.assigneeId || item.assigneeId === me.id);
  const standaloneCards = cards.filter((item) => !item.sourceEntryId && (scope === 'all' || !item.assigneeId || item.assigneeId === me.id));
  const taskCount = visibleEntries.length + standaloneCards.length;

  const queueFiles = (incoming: File[]) => {
    const accepted = incoming.filter((file) => file.size <= MAX_FILE_BYTES).slice(0, 6 - pendingFiles.length);
    if (accepted.length !== incoming.length) setError('Files must be 25 MB or smaller; up to six can be attached at once.');
    setPendingFiles((current) => [...current, ...accepted].slice(0, 6));
  };

  const addItem = async () => {
    if (!title.trim() && !body.trim() && !pendingFiles.length) return;
    setSaving(true); setError('');
    try {
      const attachmentNames: string[] = [];
      for (const file of pendingFiles) { await upload(file); attachmentNames.push(file.name); }
      const cleanTitle = title.trim() || (kind === 'note' ? 'Untitled note' : 'New task');
      if (kind === 'task') {
        const [dueDate = '', dueTime = ''] = dueAt.split('T');
        const details = [body.trim(), attachmentNames.length ? `Storage attachments: ${attachmentNames.join(', ')}` : ''].filter(Boolean).join('\n\n');
        const assignee = members.find((member) => member.id === assigneeId) || me;
        addEntry({ title: cleanTitle, notes: details, dueDate, dueTime, assigneeId: assignee.id, assigneeName: assignee.displayName || assignee.email, priority, color: '#22c7bd' });
        if (dueDate && addToCalendar) addCalendarItem({ title: cleanTitle, notes: details, kind: 'task', date: dueDate, startTime: dueTime, allDay: !dueTime });
      } else {
        const content = body.trim() || cleanTitle;
        await upload(new window.File([content], `${cleanTitle}.txt`, { type: 'text/plain' }), JSON.stringify({ type: 'personal-note', title: cleanTitle, body: content }));
      }
      setTitle(''); setBody(''); setDueAt(''); setAddToCalendar(false); setPendingFiles([]); setPriority('normal');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Your item could not be saved.'); }
    finally { setSaving(false); }
  };

  const deleteNote = async (file: StoredFile) => {
    if (!window.confirm(`Delete “${noteData(file)?.title || file.name}” from Storage?`)) return;
    const response = await webRequest<{ state?: StorageState }>('storage.delete_file', { fileId: file.id });
    setStorageFiles(response.state?.files || storageFiles.filter((item) => item.id !== file.id));
  };

  return <div className="personal-tasks">
    <div className="personal-tasks__composer">
      <div className="personal-tasks__kind"><button className={kind === 'task' ? 'is-active' : ''} onClick={() => setKind('task')}><Check size={13} />To-do</button><button className={kind === 'note' ? 'is-active' : ''} onClick={() => setKind('note')}><NotebookPen size={13} />Note</button></div>
      <input value={title} onChange={(event) => setTitle(event.target.value)} placeholder={kind === 'task' ? 'What needs to be done?' : 'Note title'} maxLength={180} />
      <textarea value={body} onChange={(event) => setBody(event.target.value)} placeholder="Add details, paste text, or paste a screenshot…" rows={3} />
      {kind === 'task' ? <><label className="personal-tasks__reminder"><Bell size={13} /><span>Date & time</span><input type="datetime-local" value={dueAt} onChange={(event) => setDueAt(event.target.value)} /></label><label className={`personal-tasks__calendar-choice${!dueAt ? ' is-disabled' : ''}`}><input type="checkbox" checked={addToCalendar} disabled={!dueAt} onChange={(event) => setAddToCalendar(event.target.checked)} /><CalendarDays size={13} /><span>Add to calendar</span></label></> : null}
      {kind === 'task' ? <div className="personal-tasks__assignment"><label><span>Assigned to</span><select value={assigneeId} onChange={(event) => setAssigneeId(event.target.value)}>{members.map((member) => <option key={member.id} value={member.id}>{member.displayName || member.email}</option>)}</select></label><label><span>Priority</span><select value={priority} onChange={(event) => setPriority(event.target.value as typeof priority)}><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></select></label></div> : null}
      {pendingFiles.length ? <div className="personal-tasks__pending">{pendingFiles.map((file, index) => <span key={`${file.name}-${index}`}><Paperclip size={11} />{file.name}<button onClick={() => setPendingFiles((current) => current.filter((_, i) => i !== index))}>×</button></span>)}</div> : null}
      <div className="personal-tasks__actions"><input ref={fileInputRef} hidden type="file" multiple onChange={(event) => { queueFiles(Array.from(event.target.files || [])); event.target.value = ''; }} /><button className="is-secondary" onClick={() => fileInputRef.current?.click()}><Paperclip size={14} />Attach</button><button className="is-primary" disabled={saving || (!title.trim() && !body.trim() && !pendingFiles.length)} onClick={() => void addItem()}><Plus size={14} />{saving ? 'Saving…' : `Add ${kind}`}</button></div>
    </div>
    {error ? <div className="personal-tasks__error">{error}</div> : null}
    <div className="personal-tasks__heading"><span>{scope === 'all' ? 'Team tasks' : 'My tasks'} & Storage notes</span><span>{taskCount + notes.length}</span></div>
    <div className="personal-tasks__list">
      {loading ? <div className="personal-tasks__empty">Loading…</div> : taskCount + notes.length === 0 ? <div className="personal-tasks__empty">Tasks added here appear in Kanban. Notes are saved in Storage.</div> : null}
      {visibleEntries.map((item) => <article key={item.id} className={item.completed ? 'is-completed' : ''}><div className="personal-tasks__item-top"><button className="personal-tasks__check" onClick={() => updateEntry(item.id, { completed: !item.completed })}>{item.completed ? <Check size={13} /> : null}</button><strong>{item.title}</strong><button className="personal-tasks__delete" onClick={() => deleteEntry(item.id)}><Trash2 size={13} /></button></div><div className="personal-tasks__meta"><span>{item.assigneeName || 'Unassigned'}</span><span className={`is-${item.priority}`}>{item.priority}</span></div>{item.notes ? <p>{item.notes}</p> : null}{item.dueDate ? <div className="personal-tasks__due"><Bell size={11} />{item.dueDate}{item.dueTime ? ` ${item.dueTime}${item.endTime ? `–${item.endTime}` : ''}` : ''}</div> : null}</article>)}
      {standaloneCards.map((item) => <article key={item.id} className={doneColumnId && item.columnId === doneColumnId ? 'is-completed' : ''}><div className="personal-tasks__item-top"><button className="personal-tasks__check" onClick={() => doneColumnId && moveCard(item.id, doneColumnId)}>{doneColumnId && item.columnId === doneColumnId ? <Check size={13} /> : null}</button><strong>{item.title}</strong><button className="personal-tasks__delete" onClick={() => deleteCard(item.id)}><Trash2 size={13} /></button></div><div className="personal-tasks__meta"><span>{item.assigneeName || 'Unassigned'}</span><span className={`is-${item.priority}`}>{item.priority}</span></div>{item.notes ? <p>{item.notes}</p> : null}</article>)}
      {notes.map(({ file, data }) => <article key={file.id}><div className="personal-tasks__item-top"><span className="personal-tasks__note-icon"><NotebookPen size={13} /></span><strong>{data.title}</strong><button className="personal-tasks__delete" onClick={() => void deleteNote(file)}><Trash2 size={13} /></button></div><p>{data.body}</p><div className="personal-tasks__calendar-status"><File size={11} />Saved in Storage</div></article>)}
    </div>
  </div>;
}
