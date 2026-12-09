import { create } from 'zustand';
import { mirrorFeatureState } from '../services/piMirror';
import { webRequest } from '../services/webClient';
import { authenticatedStorageKey } from '../utils/authStorage';

const STORAGE_KEY = 'deep_canvas_notifications_v1';
const MAX_ITEMS = 250;

export type NotificationKind = 'assignment' | 'reminder' | 'overdue' | 'appointment' | 'crm' | 'briefing';

export interface WorkspaceNotification {
  id: string;
  fingerprint: string;
  kind: NotificationKind;
  title: string;
  body: string;
  sourceId: string;
  eventAt: string;
  createdAt: string;
  readAt: string | null;
  dismissedAt: string | null;
}

export interface NotificationPreferences {
  inApp: boolean;
  browser: boolean;
  taskAssignments: boolean;
  taskReminders: boolean;
  overdueTasks: boolean;
  appointments: boolean;
  crmFollowUps: boolean;
  dailyBriefing: boolean;
  emailDigest: boolean;
}

interface NotificationSnapshot {
  items: WorkspaceNotification[];
  preferences: NotificationPreferences;
}

interface NotificationState extends NotificationSnapshot {
  hydrated: boolean;
  hydrate: () => Promise<void>;
  addGenerated: (item: Omit<WorkspaceNotification, 'id' | 'createdAt' | 'readAt' | 'dismissedAt'>) => boolean;
  markRead: (id: string) => void;
  markAllRead: () => void;
  dismiss: (id: string) => void;
  updatePreferences: (updates: Partial<NotificationPreferences>) => void;
}

const DEFAULT_PREFERENCES: NotificationPreferences = {
  inApp: true,
  browser: false,
  taskAssignments: true,
  taskReminders: true,
  overdueTasks: true,
  appointments: true,
  crmFollowUps: true,
  dailyBriefing: true,
  emailDigest: false,
};

function now(): string { return new Date().toISOString(); }
function makeId(): string { return `notice_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`; }

function normalize(value: unknown): NotificationSnapshot {
  const raw = value && typeof value === 'object' ? value as Partial<NotificationSnapshot> : {};
  return {
    items: Array.isArray(raw.items) ? raw.items.filter((item): item is WorkspaceNotification => Boolean(item?.id && item?.fingerprint)) : [],
    preferences: { ...DEFAULT_PREFERENCES, ...(raw.preferences || {}) },
  };
}

function loadLocal(): NotificationSnapshot {
  try { return normalize(JSON.parse(localStorage.getItem(authenticatedStorageKey(STORAGE_KEY)) || '{}')); }
  catch { return normalize({}); }
}

function persist(snapshot: NotificationSnapshot): void {
  try { localStorage.setItem(authenticatedStorageKey(STORAGE_KEY), JSON.stringify(snapshot)); } catch { /* optional cache */ }
  mirrorFeatureState('notifications', snapshot);
}

const initial = loadLocal();

export const useNotificationStore = create<NotificationState>((set, get) => ({
  ...initial,
  hydrated: false,
  hydrate: async () => {
    try {
      const response = await webRequest<{ data?: unknown }>('pi.state.get', { feature: 'notifications' });
      const remote = normalize(response?.data);
      const local = get();
      const mergedByFingerprint = new Map<string, WorkspaceNotification>();
      [...remote.items, ...local.items].forEach((item) => {
        const existing = mergedByFingerprint.get(item.fingerprint);
        if (!existing || item.createdAt > existing.createdAt) mergedByFingerprint.set(item.fingerprint, item);
      });
      const snapshot = { items: [...mergedByFingerprint.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, MAX_ITEMS), preferences: remote.items.length || response?.data ? remote.preferences : local.preferences };
      persist(snapshot);
      set({ ...snapshot, hydrated: true });
    } catch {
      set({ hydrated: true });
    }
  },
  addGenerated: (input) => {
    const state = get();
    if (state.items.some((item) => item.fingerprint === input.fingerprint)) return false;
    const item: WorkspaceNotification = { ...input, id: makeId(), createdAt: now(), readAt: null, dismissedAt: null };
    const snapshot = { items: [item, ...state.items].slice(0, MAX_ITEMS), preferences: state.preferences };
    persist(snapshot);
    set(snapshot);
    return true;
  },
  markRead: (id) => set((state) => {
    const snapshot = { items: state.items.map((item) => item.id === id && !item.readAt ? { ...item, readAt: now() } : item), preferences: state.preferences };
    persist(snapshot); return snapshot;
  }),
  markAllRead: () => set((state) => {
    const readAt = now();
    const snapshot = { items: state.items.map((item) => item.readAt ? item : { ...item, readAt }), preferences: state.preferences };
    persist(snapshot); return snapshot;
  }),
  dismiss: (id) => set((state) => {
    const snapshot = { items: state.items.map((item) => item.id === id ? { ...item, dismissedAt: now(), readAt: item.readAt || now() } : item), preferences: state.preferences };
    persist(snapshot); return snapshot;
  }),
  updatePreferences: (updates) => set((state) => {
    const snapshot = { items: state.items, preferences: { ...state.preferences, ...updates } };
    persist(snapshot); return snapshot;
  }),
}));
