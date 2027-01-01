import { create } from 'zustand';
import { mirrorFeatureState, syncFeatureState } from '../services/piMirror';
import { webRequest } from '../services/webClient';
import { authenticatedStorageKey } from '../utils/authStorage';
import { useCrmStore } from './crmStore';

const STORAGE_KEY = 'deep_canvas_kanban_v1';
let localMutationRevision = 0;

export interface KanbanSubtask {
  id: string;
  title: string;
}

export interface KanbanEntry {
  id: string;
  title: string;
  notes: string;
  subtasks: KanbanSubtask[];
  dueDate: string;
  dueTime: string;
  endTime: string;
  assigneeId: string;
  assigneeName: string;
  priority: 'low' | 'normal' | 'high' | 'urgent';
  crmLeadId: string | null;
  crmLeadName: string;
  reminderMinutes: number | null;
  color: string;
  completed: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface KanbanColumn {
  id: string;
  title: string;
}

export interface KanbanCard {
  id: string;
  title: string;
  notes: string;
  columnId: string;
  subtasks: KanbanSubtask[];
  parentTitle: string | null;
  sourceEntryId: string | null;
  dueDate: string;
  dueTime: string;
  endTime: string;
  assigneeId: string;
  assigneeName: string;
  priority: 'low' | 'normal' | 'high' | 'urgent';
  crmLeadId: string | null;
  crmLeadName: string;
  reminderMinutes: number | null;
  color: string;
  calendarItemId: string | null;
  createdAt: string;
  updatedAt: string;
}

export type CalendarItemKind = 'task' | 'event';

export interface KanbanCalendarItem {
  id: string;
  title: string;
  notes: string;
  kind: CalendarItemKind;
  date: string;
  startTime: string;
  endTime: string;
  allDay: boolean;
  location: string;
  googleEventId: string | null;
  googleHtmlLink: string | null;
  googleConnectionId?: string | null;
  googleAccountEmail?: string;
  googleSharedCalendar?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface KanbanBoard {
  id: string;
  name: string;
  entries: KanbanEntry[];
  columns: KanbanColumn[];
  cards: KanbanCard[];
  createdAt: string;
  updatedAt: string;
}

interface KanbanSnapshot {
  activeBoardId: string;
  boards: KanbanBoard[];
  entries: KanbanEntry[];
  columns: KanbanColumn[];
  cards: KanbanCard[];
  calendarItems: KanbanCalendarItem[];
  deletedEntryIds: Record<string, string>;
  deletedCardIds: Record<string, string>;
  deletedCalendarItemIds: Record<string, string>;
}

export interface CreateCalendarItemInput {
  title: string;
  notes?: string;
  kind?: CalendarItemKind;
  date: string;
  startTime?: string;
  endTime?: string;
  allDay?: boolean;
  location?: string;
  googleEventId?: string | null;
  googleHtmlLink?: string | null;
  googleConnectionId?: string | null;
  googleAccountEmail?: string;
  googleSharedCalendar?: boolean;
}

interface CreateEntryInput {
  title: string;
  notes?: string;
  subtasks?: string[];
  dueDate?: string;
  dueTime?: string;
  endTime?: string;
  assigneeId?: string;
  assigneeName?: string;
  priority?: KanbanEntry['priority'];
  crmLeadId?: string | null;
  crmLeadName?: string;
  reminderMinutes?: number | null;
  color?: string;
}

interface KanbanState extends KanbanSnapshot {
  hydrate: () => Promise<void>;
  createBoard: (name: string) => void;
  selectBoard: (boardId: string) => void;
  saveBoard: (name?: string) => void;
  duplicateBoard: (boardId: string) => void;
  deleteBoard: (boardId: string) => void;
  addEntry: (input: CreateEntryInput) => void;
  updateEntry: (entryId: string, updates: Partial<Pick<KanbanEntry, 'title' | 'notes' | 'dueDate' | 'dueTime' | 'endTime' | 'assigneeId' | 'assigneeName' | 'priority' | 'reminderMinutes' | 'color' | 'completed'>>) => void;
  deleteEntry: (entryId: string) => void;
  addEntrySubtask: (entryId: string, title: string) => void;
  updateEntrySubtask: (entryId: string, subtaskId: string, title: string) => void;
  deleteEntrySubtask: (entryId: string, subtaskId: string) => void;
  addColumn: (title: string) => void;
  updateColumn: (columnId: string, title: string) => void;
  deleteColumn: (columnId: string) => void;
  addManualCard: (columnId?: string) => void;
  addCardFromEntry: (entryId: string, columnId?: string) => void;
  addCardFromSubtask: (entryId: string, subtaskId: string, columnId?: string) => void;
  updateCard: (cardId: string, updates: Partial<Pick<KanbanCard, 'title' | 'notes' | 'dueDate' | 'dueTime' | 'endTime' | 'assigneeId' | 'assigneeName' | 'priority' | 'reminderMinutes' | 'color' | 'calendarItemId'>>) => void;
  updateCardSubtask: (cardId: string, subtaskId: string, title: string) => void;
  addCardSubtask: (cardId: string, title: string) => void;
  deleteCardSubtask: (cardId: string, subtaskId: string) => void;
  moveCard: (cardId: string, columnId: string) => void;
  deleteCard: (cardId: string) => void;
  addCalendarItem: (input: CreateCalendarItemInput) => KanbanCalendarItem | null;
  updateCalendarItem: (itemId: string, updates: Partial<Omit<KanbanCalendarItem, 'id' | 'createdAt'>>) => void;
  deleteCalendarItem: (itemId: string) => void;
  mergeGoogleCalendarItems: (items: KanbanCalendarItem[]) => void;
  resetBoard: () => void;
}

interface PiStateResponse {
  feature?: string;
  data?: unknown;
}

const DEFAULT_COLUMNS: KanbanColumn[] = [
  { id: 'todo', title: 'To Do' },
  { id: 'in-progress', title: 'In Progress' },
  { id: 'review', title: 'Review' },
  { id: 'done', title: 'Done' },
];

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function timestamp(): string {
  return new Date().toISOString();
}

function normalizeTaskColor(value: unknown): string {
  const color = String(value || '').trim();
  return /^#[0-9a-f]{6}$/i.test(color) ? color : '#22c7bd';
}

function normalizeReminder(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const minutes = Number(value);
  return Number.isFinite(minutes) && minutes >= 0 ? Math.round(minutes) : null;
}

function normalizePriority(value: unknown): KanbanEntry['priority'] {
  return value === 'low' || value === 'high' || value === 'urgent' ? value : 'normal';
}

function currentUserIdentity(): { id: string; name: string } {
  try {
    const session = JSON.parse(window.localStorage.getItem('exclaw_auth_session') || '{}') as {
      user?: { id?: unknown; displayName?: unknown; email?: unknown };
    };
    return {
      id: typeof session.user?.id === 'string' ? session.user.id : '',
      name: String(session.user?.displayName || session.user?.email || ''),
    };
  } catch {
    return { id: '', name: '' };
  }
}

function normalizeEntry(value: unknown): KanbanEntry {
  const raw = (value && typeof value === 'object' ? value : {}) as Partial<KanbanEntry>;
  const now = timestamp();
  return {
    id: String(raw.id || makeId('entry')),
    title: String(raw.title || ''),
    notes: String(raw.notes || ''),
    subtasks: Array.isArray(raw.subtasks) ? raw.subtasks : [],
    dueDate: String(raw.dueDate || ''),
    dueTime: String(raw.dueTime || ''),
    endTime: String(raw.endTime || ''),
    assigneeId: String(raw.assigneeId || ''),
    assigneeName: String(raw.assigneeName || ''),
    priority: normalizePriority(raw.priority),
    crmLeadId: raw.crmLeadId ? String(raw.crmLeadId) : null,
    crmLeadName: String(raw.crmLeadName || ''),
    reminderMinutes: normalizeReminder(raw.reminderMinutes),
    color: normalizeTaskColor(raw.color),
    completed: Boolean(raw.completed),
    createdAt: String(raw.createdAt || now),
    updatedAt: String(raw.updatedAt || now),
  };
}

function normalizeCard(value: unknown): KanbanCard {
  const raw = (value && typeof value === 'object' ? value : {}) as Partial<KanbanCard>;
  const now = timestamp();
  return {
    id: String(raw.id || makeId('card')),
    title: String(raw.title || ''),
    notes: String(raw.notes || ''),
    columnId: String(raw.columnId || 'todo'),
    subtasks: Array.isArray(raw.subtasks) ? raw.subtasks : [],
    parentTitle: raw.parentTitle ? String(raw.parentTitle) : null,
    sourceEntryId: raw.sourceEntryId ? String(raw.sourceEntryId) : null,
    dueDate: String(raw.dueDate || ''),
    dueTime: String(raw.dueTime || ''),
    endTime: String(raw.endTime || ''),
    assigneeId: String(raw.assigneeId || ''),
    assigneeName: String(raw.assigneeName || ''),
    priority: normalizePriority(raw.priority),
    crmLeadId: raw.crmLeadId ? String(raw.crmLeadId) : null,
    crmLeadName: String(raw.crmLeadName || ''),
    reminderMinutes: normalizeReminder(raw.reminderMinutes),
    color: normalizeTaskColor(raw.color),
    calendarItemId: raw.calendarItemId ? String(raw.calendarItemId) : null,
    createdAt: String(raw.createdAt || now),
    updatedAt: String(raw.updatedAt || now),
  };
}

function createDefaultSnapshot(): KanbanSnapshot {
  const now = timestamp();
  const board: KanbanBoard = {
    id: makeId('board'),
    name: 'Delivery Flow',
    entries: [],
    columns: DEFAULT_COLUMNS.map((column) => ({ ...column })),
    cards: [],
    createdAt: now,
    updatedAt: now,
  };
  return {
    activeBoardId: board.id,
    boards: [board],
    entries: board.entries,
    columns: board.columns,
    cards: board.cards,
    calendarItems: [],
    deletedEntryIds: {},
    deletedCardIds: {},
    deletedCalendarItemIds: {},
  };
}

function normalizeSnapshot(value: unknown): KanbanSnapshot {
  const fallback = createDefaultSnapshot();
  if (!value || typeof value !== 'object') return fallback;
  const parsed = value as Partial<KanbanSnapshot>;
  const legacyEntries = Array.isArray(parsed.entries) ? parsed.entries : [];
  const legacyColumns = Array.isArray(parsed.columns) && parsed.columns.length > 0 ? parsed.columns : DEFAULT_COLUMNS;
  const legacyCards = Array.isArray(parsed.cards) ? parsed.cards : [];
  const now = timestamp();
  const parsedBoards = Array.isArray(parsed.boards) ? parsed.boards : [];
  const deletedEntryIds = parsed.deletedEntryIds && typeof parsed.deletedEntryIds === 'object' ? parsed.deletedEntryIds : {};
  const deletedCardIds = parsed.deletedCardIds && typeof parsed.deletedCardIds === 'object' ? parsed.deletedCardIds : {};
  const deletedCalendarItemIds = parsed.deletedCalendarItemIds && typeof parsed.deletedCalendarItemIds === 'object' ? parsed.deletedCalendarItemIds : {};
  const isDeleted = (item: { id: string; updatedAt: string }, tombstones: Record<string, string>) =>
    String(tombstones[item.id] || '') >= String(item.updatedAt || '');
  const boards: KanbanBoard[] = parsedBoards.length > 0
    ? parsedBoards.map((raw, index) => {
        const board = (raw && typeof raw === 'object' ? raw : {}) as Partial<KanbanBoard>;
        return {
          id: String(board.id || makeId('board')),
          name: String(board.name || `Board ${index + 1}`),
          entries: Array.isArray(board.entries) ? board.entries.map(normalizeEntry).filter((item) => !isDeleted(item, deletedEntryIds)) : [],
          columns: Array.isArray(board.columns) && board.columns.length > 0 ? board.columns : DEFAULT_COLUMNS.map((column) => ({ ...column })),
          cards: Array.isArray(board.cards) ? board.cards.map(normalizeCard).filter((item) => !isDeleted(item, deletedCardIds)) : [],
          createdAt: String(board.createdAt || now),
          updatedAt: String(board.updatedAt || now),
        };
      })
    : [{
        id: makeId('board'),
        name: 'Delivery Flow',
        entries: legacyEntries.map(normalizeEntry).filter((item) => !isDeleted(item, deletedEntryIds)),
        columns: legacyColumns,
        cards: legacyCards.map(normalizeCard).filter((item) => !isDeleted(item, deletedCardIds)),
        createdAt: now,
        updatedAt: now,
      }];
  const activeBoardId = boards.some((board) => board.id === parsed.activeBoardId)
    ? String(parsed.activeBoardId)
    : boards[0].id;
  const activeBoard = boards.find((board) => board.id === activeBoardId) ?? boards[0];
  return {
    activeBoardId,
    boards,
    entries: activeBoard.entries,
    columns: activeBoard.columns,
    cards: activeBoard.cards,
    calendarItems: Array.isArray(parsed.calendarItems)
      ? parsed.calendarItems.filter((item) => !isDeleted(item, deletedCalendarItemIds))
      : fallback.calendarItems,
    deletedEntryIds,
    deletedCardIds,
    deletedCalendarItemIds,
  };
}

function syncCurrentSnapshot(): void {
  const state = useKanbanStore.getState();
  void syncFeatureState('kanban', {
    activeBoardId: state.activeBoardId,
    boards: state.boards,
    columns: state.columns,
    cards: state.cards,
    entries: state.entries,
    calendarItems: state.calendarItems,
    deletedEntryIds: state.deletedEntryIds,
    deletedCardIds: state.deletedCardIds,
    deletedCalendarItemIds: state.deletedCalendarItemIds,
  }).catch((error) => console.error('[kanban] deletion sync failed', error));
}

function loadSnapshot(): KanbanSnapshot {
  try {
    const raw = localStorage.getItem(authenticatedStorageKey(STORAGE_KEY));
    if (!raw) return createDefaultSnapshot();
    return normalizeSnapshot(JSON.parse(raw));
  } catch {
    return createDefaultSnapshot();
  }
}

function persistSnapshot(snapshot: KanbanSnapshot): void {
  try {
    localStorage.setItem(authenticatedStorageKey(STORAGE_KEY), JSON.stringify(snapshot));
  } catch {
    // ignore storage failures
  }
}

function commitSnapshot(
  set: (partial: KanbanSnapshot | Partial<KanbanState> | ((state: KanbanState) => KanbanSnapshot)) => void,
  snapshotOrUpdater: Partial<KanbanSnapshot> | ((state: KanbanState) => Partial<KanbanSnapshot>)
) {
  localMutationRevision += 1;
  set((state) => {
    const patch =
      typeof snapshotOrUpdater === 'function'
        ? snapshotOrUpdater(state)
        : snapshotOrUpdater;
    const nextSnapshot: KanbanSnapshot = {
      activeBoardId: state.activeBoardId,
      boards: state.boards,
      entries: patch.entries ?? state.entries,
      columns: patch.columns ?? state.columns,
      cards: patch.cards ?? state.cards,
      calendarItems: patch.calendarItems ?? state.calendarItems,
      deletedEntryIds: patch.deletedEntryIds ?? state.deletedEntryIds,
      deletedCardIds: patch.deletedCardIds ?? state.deletedCardIds,
      deletedCalendarItemIds: patch.deletedCalendarItemIds ?? state.deletedCalendarItemIds,
    };
    nextSnapshot.boards = state.boards.map((board) => board.id === state.activeBoardId
      ? {
          ...board,
          entries: nextSnapshot.entries,
          columns: nextSnapshot.columns,
          cards: nextSnapshot.cards,
          updatedAt: timestamp(),
        }
      : board);

    persistSnapshot(nextSnapshot);
    return nextSnapshot;
  });
}

function getPrimaryColumnId(columns: KanbanColumn[]): string {
  return columns[0]?.id ?? 'todo';
}

const initialSnapshot = loadSnapshot();

export const useKanbanStore = create<KanbanState>((set) => ({
  ...initialSnapshot,

  hydrate: async () => {
    const revisionAtStart = localMutationRevision;
    try {
      const response = await webRequest<PiStateResponse>('pi.state.get', { feature: 'kanban' });
      const remote = response?.data;
      if (!remote || typeof remote !== 'object' || Array.isArray(remote)) return;
      const snapshot = normalizeSnapshot(remote);

      // A user can create a task while the startup request is in flight. Never
      // replace that newer local change with the older response that comes back.
      if (localMutationRevision !== revisionAtStart) return;

      persistSnapshot(snapshot);
      set(snapshot);
    } catch {
      // Local browser state remains usable if the backend mirror is unavailable.
    }
  },

  addEntry: (input) => {
    const now = timestamp();
    const currentUser = currentUserIdentity();
    const title = input.title.trim();
    if (!title) return;

    const nextEntry: KanbanEntry = {
      id: makeId('entry'),
      title,
      notes: input.notes?.trim() ?? '',
      subtasks: (input.subtasks ?? [])
        .map((subtask) => subtask.trim())
        .filter(Boolean)
        .map((subtaskTitle) => ({ id: makeId('subtask'), title: subtaskTitle })),
      dueDate: input.dueDate?.trim() ?? '',
      dueTime: input.dueTime?.trim() ?? '',
      endTime: input.endTime?.trim() ?? '',
      assigneeId: input.assigneeId?.trim() ?? currentUser.id,
      assigneeName: input.assigneeName?.trim() ?? currentUser.name,
      priority: normalizePriority(input.priority),
      crmLeadId: input.crmLeadId ? String(input.crmLeadId) : null,
      crmLeadName: String(input.crmLeadName || ''),
      reminderMinutes: normalizeReminder(input.reminderMinutes),
      color: normalizeTaskColor(input.color),
      completed: false,
      createdAt: now,
      updatedAt: now,
    };

    commitSnapshot(set, (state) => ({
      entries: [nextEntry, ...state.entries],
      columns: state.columns,
      cards: state.cards,
    }));
  },

  updateEntry: (entryId, updates) => {
    commitSnapshot(set, (state) => ({
      entries: state.entries.map((entry) =>
        entry.id === entryId
          ? {
              ...entry,
              ...updates,
              title: updates.title !== undefined ? updates.title : entry.title,
              notes: updates.notes !== undefined ? updates.notes : entry.notes,
              updatedAt: timestamp(),
            }
          : entry
      ),
      columns: state.columns,
      cards: state.cards.map((card) => card.sourceEntryId === entryId ? {
        ...card,
        ...updates,
        updatedAt: timestamp(),
      } : card),
    }));
  },

  deleteEntry: (entryId) => {
    commitSnapshot(set, (state) => {
      const deletedAt = timestamp();
      const linkedCardIds = state.cards.filter((card) => card.sourceEntryId === entryId).map((card) => card.id);
      return {
        entries: state.entries.filter((entry) => entry.id !== entryId),
        columns: state.columns,
        cards: state.cards.filter((card) => card.sourceEntryId !== entryId),
        deletedEntryIds: { ...state.deletedEntryIds, [entryId]: deletedAt },
        deletedCardIds: linkedCardIds.reduce((result, cardId) => ({ ...result, [cardId]: deletedAt }), state.deletedCardIds),
      };
    });
    syncCurrentSnapshot();
  },

  addEntrySubtask: (entryId, title) => {
    const cleanTitle = title.trim();
    if (!cleanTitle) return;

    commitSnapshot(set, (state) => ({
      entries: state.entries.map((entry) =>
        entry.id === entryId
          ? {
              ...entry,
              subtasks: [...entry.subtasks, { id: makeId('subtask'), title: cleanTitle }],
              updatedAt: timestamp(),
            }
          : entry
      ),
      columns: state.columns,
      cards: state.cards,
    }));
  },

  updateEntrySubtask: (entryId, subtaskId, title) => {
    commitSnapshot(set, (state) => ({
      entries: state.entries.map((entry) =>
        entry.id === entryId
          ? {
              ...entry,
              subtasks: entry.subtasks.map((subtask) =>
                subtask.id === subtaskId ? { ...subtask, title } : subtask
              ),
              updatedAt: timestamp(),
            }
          : entry
      ),
      columns: state.columns,
      cards: state.cards,
    }));
  },

  deleteEntrySubtask: (entryId, subtaskId) => {
    commitSnapshot(set, (state) => ({
      entries: state.entries.map((entry) =>
        entry.id === entryId
          ? {
              ...entry,
              subtasks: entry.subtasks.filter((subtask) => subtask.id !== subtaskId),
              updatedAt: timestamp(),
            }
          : entry
      ),
      columns: state.columns,
      cards: state.cards,
    }));
  },

  addColumn: (title) => {
    const cleanTitle = title.trim();
    if (!cleanTitle) return;

    commitSnapshot(set, (state) => ({
      entries: state.entries,
      columns: [...state.columns, { id: makeId('column'), title: cleanTitle }],
      cards: state.cards,
    }));
  },

  updateColumn: (columnId, title) => {
    commitSnapshot(set, (state) => ({
      entries: state.entries,
      columns: state.columns.map((column) =>
        column.id === columnId ? { ...column, title } : column
      ),
      cards: state.cards,
    }));
  },

  deleteColumn: (columnId) => {
    commitSnapshot(set, (state) => {
      if (state.columns.length <= 1) {
        return state;
      }

      const nextColumns = state.columns.filter((column) => column.id !== columnId);
      const fallbackColumnId = getPrimaryColumnId(nextColumns);

      return {
        entries: state.entries,
        columns: nextColumns,
        cards: state.cards.map((card) =>
          card.columnId === columnId ? { ...card, columnId: fallbackColumnId, updatedAt: timestamp() } : card
        ),
      };
    });
  },

  addManualCard: (columnId) => {
    commitSnapshot(set, (state) => {
      const targetColumnId = columnId ?? getPrimaryColumnId(state.columns);
      const now = timestamp();
      const currentUser = currentUserIdentity();
      return {
        entries: state.entries,
        columns: state.columns,
        cards: [
          ...state.cards,
          {
            id: makeId('card'),
            title: 'New Task',
            notes: '',
            columnId: targetColumnId,
            subtasks: [],
            parentTitle: null,
            sourceEntryId: null,
            dueDate: '',
            dueTime: '',
            endTime: '',
            assigneeId: currentUser.id,
            assigneeName: currentUser.name,
            priority: 'normal',
            crmLeadId: null,
            crmLeadName: '',
            reminderMinutes: null,
            color: '#22c7bd',
            calendarItemId: null,
            createdAt: now,
            updatedAt: now,
          },
        ],
      };
    });
  },

  addCardFromEntry: (entryId, columnId) => {
    commitSnapshot(set, (state) => {
      const entry = state.entries.find((item) => item.id === entryId);
      if (!entry) return state;
      const existing = state.cards.find((item) => item.sourceEntryId === entryId);
      if (existing) {
        return {
          entries: state.entries,
          columns: state.columns,
          cards: state.cards.map((card) => card.id === existing.id
            ? { ...card, columnId: columnId ?? card.columnId, updatedAt: timestamp() }
            : card),
        };
      }

      const now = timestamp();

      return {
        entries: state.entries,
        columns: state.columns,
        cards: [
          ...state.cards,
          {
            id: makeId('card'),
            title: entry.title,
            notes: entry.notes,
            columnId: columnId ?? getPrimaryColumnId(state.columns),
            subtasks: entry.subtasks.map((subtask) => ({ ...subtask })),
            parentTitle: null,
            sourceEntryId: entry.id,
            dueDate: entry.dueDate,
            dueTime: entry.dueTime,
            endTime: entry.endTime,
            assigneeId: entry.assigneeId,
            assigneeName: entry.assigneeName,
            priority: entry.priority,
            crmLeadId: entry.crmLeadId,
            crmLeadName: entry.crmLeadName,
            reminderMinutes: entry.reminderMinutes,
            color: entry.color,
            calendarItemId: null,
            createdAt: now,
            updatedAt: now,
          },
        ],
      };
    });
  },

  addCardFromSubtask: (entryId, subtaskId, columnId) => {
    commitSnapshot(set, (state) => {
      const entry = state.entries.find((item) => item.id === entryId);
      const subtask = entry?.subtasks.find((item) => item.id === subtaskId);
      if (!entry || !subtask) return state;

      const now = timestamp();
      return {
        entries: state.entries,
        columns: state.columns,
        cards: [
          ...state.cards,
          {
            id: makeId('card'),
            title: subtask.title,
            notes: '',
            columnId: columnId ?? getPrimaryColumnId(state.columns),
            subtasks: [],
            parentTitle: entry.title,
            sourceEntryId: null,
            dueDate: entry.dueDate,
            dueTime: entry.dueTime,
            endTime: entry.endTime,
            assigneeId: entry.assigneeId,
            assigneeName: entry.assigneeName,
            priority: entry.priority,
            crmLeadId: entry.crmLeadId,
            crmLeadName: entry.crmLeadName,
            reminderMinutes: entry.reminderMinutes,
            color: entry.color,
            calendarItemId: null,
            createdAt: now,
            updatedAt: now,
          },
        ],
      };
    });
  },

  updateCard: (cardId, updates) => {
    commitSnapshot(set, (state) => {
      const target = state.cards.find((card) => card.id === cardId);
      const now = timestamp();
      return {
        entries: target?.sourceEntryId ? state.entries.map((entry) => entry.id === target.sourceEntryId
          ? { ...entry, ...updates, updatedAt: now }
          : entry) : state.entries,
        columns: state.columns,
        cards: state.cards.map((card) => card.id === cardId
          ? { ...card, ...updates, updatedAt: now }
          : card),
      };
    });
  },

  updateCardSubtask: (cardId, subtaskId, title) => {
    commitSnapshot(set, (state) => ({
      entries: state.entries,
      columns: state.columns,
      cards: state.cards.map((card) =>
        card.id === cardId
          ? {
              ...card,
              subtasks: card.subtasks.map((subtask) =>
                subtask.id === subtaskId ? { ...subtask, title } : subtask
              ),
              updatedAt: timestamp(),
            }
          : card
      ),
    }));
  },

  addCardSubtask: (cardId, title) => {
    const cleanTitle = title.trim();
    if (!cleanTitle) return;

    commitSnapshot(set, (state) => ({
      entries: state.entries,
      columns: state.columns,
      cards: state.cards.map((card) =>
        card.id === cardId
          ? {
              ...card,
              subtasks: [...card.subtasks, { id: makeId('subtask'), title: cleanTitle }],
              updatedAt: timestamp(),
            }
          : card
      ),
    }));
  },

  deleteCardSubtask: (cardId, subtaskId) => {
    commitSnapshot(set, (state) => ({
      entries: state.entries,
      columns: state.columns,
      cards: state.cards.map((card) =>
        card.id === cardId
          ? {
              ...card,
              subtasks: card.subtasks.filter((subtask) => subtask.id !== subtaskId),
              updatedAt: timestamp(),
            }
          : card
      ),
    }));
  },

  moveCard: (cardId, columnId) => {
    commitSnapshot(set, (state) => {
      const target = state.cards.find((card) => card.id === cardId);
      const done = state.columns.find((column) => column.id === columnId)?.title.toLowerCase() === 'done';
      const crmLeadId = target?.sourceEntryId
        ? state.entries.find((entry) => entry.id === target.sourceEntryId)?.crmLeadId
        : target?.crmLeadId;
      if (done && crmLeadId) {
        useCrmStore.getState().updateLead(crmLeadId, { nextAction: '', stage: 'contacted' });
      }
      return {
        entries: target?.sourceEntryId ? state.entries.map((entry) => entry.id === target.sourceEntryId
          ? { ...entry, completed: done, updatedAt: timestamp() }
          : entry) : state.entries,
        columns: state.columns,
        cards: state.cards.map((card) => card.id === cardId
          ? { ...card, columnId, updatedAt: timestamp() }
          : card),
      };
    });
  },

  deleteCard: (cardId) => {
    commitSnapshot(set, (state) => ({
      entries: state.entries,
      columns: state.columns,
      cards: state.cards.filter((card) => card.id !== cardId),
      deletedCardIds: { ...state.deletedCardIds, [cardId]: timestamp() },
    }));
    syncCurrentSnapshot();
  },

  createBoard: (name) => {
    const cleanName = name.trim();
    if (!cleanName) return;
    const now = timestamp();
    const board: KanbanBoard = {
      id: makeId('board'),
      name: cleanName,
      entries: [],
      columns: DEFAULT_COLUMNS.map((column) => ({ ...column })),
      cards: [],
      createdAt: now,
      updatedAt: now,
    };
    const state = useKanbanStore.getState();
    const next = normalizeSnapshot({
      activeBoardId: board.id,
      boards: [...state.boards, board],
      calendarItems: state.calendarItems,
    });
    localMutationRevision += 1;
    persistSnapshot(next);
    set(next);
  },

  selectBoard: (boardId) => {
    const state = useKanbanStore.getState();
    const board = state.boards.find((candidate) => candidate.id === boardId);
    if (!board || board.id === state.activeBoardId) return;
    const next = { ...state, activeBoardId: board.id, entries: board.entries, columns: board.columns, cards: board.cards };
    localMutationRevision += 1;
    persistSnapshot(next);
    set(next);
  },

  saveBoard: (name) => {
    const state = useKanbanStore.getState();
    const cleanName = name?.trim();
    const now = timestamp();
    const boards = state.boards.map((board) => board.id === state.activeBoardId
      ? { ...board, name: cleanName || board.name, entries: state.entries, columns: state.columns, cards: state.cards, updatedAt: now }
      : board);
    const next = { ...state, boards };
    localMutationRevision += 1;
    persistSnapshot(next);
    set(next);
  },

  duplicateBoard: (boardId) => {
    const state = useKanbanStore.getState();
    const source = state.boards.find((board) => board.id === boardId);
    if (!source) return;
    const now = timestamp();
    const board: KanbanBoard = {
      ...source,
      id: makeId('board'),
      name: `${source.name} Copy`,
      entries: source.entries.map((entry) => ({ ...entry, subtasks: entry.subtasks.map((subtask) => ({ ...subtask })) })),
      columns: source.columns.map((column) => ({ ...column })),
      cards: source.cards.map((card) => ({ ...card, subtasks: card.subtasks.map((subtask) => ({ ...subtask })) })),
      createdAt: now,
      updatedAt: now,
    };
    const next = { ...state, activeBoardId: board.id, boards: [...state.boards, board], entries: board.entries, columns: board.columns, cards: board.cards };
    localMutationRevision += 1;
    persistSnapshot(next);
    set(next);
  },

  deleteBoard: (boardId) => {
    const state = useKanbanStore.getState();
    if (state.boards.length <= 1) return;
    const boards = state.boards.filter((board) => board.id !== boardId);
    const activeBoard = boardId === state.activeBoardId
      ? boards[0]
      : boards.find((board) => board.id === state.activeBoardId) ?? boards[0];
    const next = { ...state, boards, activeBoardId: activeBoard.id, entries: activeBoard.entries, columns: activeBoard.columns, cards: activeBoard.cards };
    localMutationRevision += 1;
    persistSnapshot(next);
    set(next);
  },

  addCalendarItem: (input) => {
    const title = input.title.trim();
    const date = input.date.trim();
    if (!title || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    const now = timestamp();
    const item: KanbanCalendarItem = {
      id: makeId('calendar'),
      title,
      notes: input.notes?.trim() ?? '',
      kind: input.kind === 'event' ? 'event' : 'task',
      date,
      startTime: input.startTime?.trim() ?? '',
      endTime: input.endTime?.trim() ?? '',
      allDay: input.allDay ?? true,
      location: input.location?.trim() ?? '',
      googleEventId: input.googleEventId ?? null,
      googleHtmlLink: input.googleHtmlLink ?? null,
      googleConnectionId: input.googleConnectionId ?? null,
      googleAccountEmail: input.googleAccountEmail ?? '',
      googleSharedCalendar: input.googleSharedCalendar ?? false,
      createdAt: now,
      updatedAt: now,
    };
    commitSnapshot(set, (state) => ({ calendarItems: [...state.calendarItems, item] }));
    return item;
  },

  updateCalendarItem: (itemId, updates) => {
    commitSnapshot(set, (state) => ({
      calendarItems: state.calendarItems.map((item) => item.id === itemId
        ? { ...item, ...updates, title: updates.title?.trim() ?? item.title, updatedAt: timestamp() }
        : item),
    }));
  },

  deleteCalendarItem: (itemId) => {
    commitSnapshot(set, (state) => ({
      calendarItems: state.calendarItems.filter((item) => item.id !== itemId),
      deletedCalendarItemIds: { ...state.deletedCalendarItemIds, [itemId]: timestamp() },
    }));
    syncCurrentSnapshot();
  },

  mergeGoogleCalendarItems: (items) => {
    commitSnapshot(set, (state) => {
      const incomingIds = new Set(items.map((item) => item.googleEventId).filter(Boolean));
      return {
        calendarItems: [
          ...state.calendarItems.filter((item) => !item.googleEventId || !incomingIds.has(item.googleEventId)),
          ...items,
        ],
      };
    });
  },

  resetBoard: () => {
    commitSnapshot(set, { entries: [], columns: DEFAULT_COLUMNS.map((column) => ({ ...column })), cards: [] });
  },
}));

// Silent PI-agent mirror: pushes the Kanban snapshot to the backend so
// the main chat agent stays aware of the board. No UI, no buttons.
useKanbanStore.subscribe((state) => {
  mirrorFeatureState('kanban', {
    activeBoardId: state.activeBoardId,
    boards: state.boards,
    columns: state.columns,
    cards: state.cards,
    entries: state.entries,
    calendarItems: state.calendarItems,
    deletedEntryIds: state.deletedEntryIds,
    deletedCardIds: state.deletedCardIds,
    deletedCalendarItemIds: state.deletedCalendarItemIds,
  });
});

