import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import {
  Archive, Bell, BellOff, Download, Expand, FileText, Filter, Image, LockKeyhole,
  MessageSquareText, Minimize, MoreHorizontal, Paperclip, Phone, Pin, Plus, Search,
  Send, Smile, Trash2, UserPlus, Users, Video, X,
} from 'lucide-react';
import { webRequest } from '../../services/webClient';
import { requestDial } from '../../services/communications';
import { useFeatureStore } from '../../stores/featureStore';
import './style.css';

const FEATURE_LABELS: Record<string, string> = {
  crm: 'CRM', kanban: 'Kanban', lead_gen: 'Lead Gen', project_flow: 'Project Flow',
  storage: 'Storage', video_meeting: 'Video Meeting',
};

interface TeamMember { id: string; email: string; displayName: string; role: string }
interface Team { id: string; name: string; features: string[]; members: TeamMember[]; isOwner: boolean }
interface Invite { id: string; teamId: string; teamName: string; inviterName: string; inviterEmail: string; features: string[] }
interface DirectContact { id: string; email: string; displayName: string }
interface TeamState {
  teams: Team[]; invites: Invite[]; shareableFeatures: string[]; directContacts: DirectContact[];
  conversationPreferences?: Array<ConversationPreferences & { conversationType: 'team' | 'direct'; conversationId: string }>;
}
interface ChatAttachment { id: string; name: string; mimeType: string; sizeBytes: number }
interface PendingAttachment { name: string; mimeType: string; sizeBytes: number; dataUrl: string }
interface ConversationPreferences {
  notificationsEnabled: boolean; pinned: boolean; archived: boolean;
  lastReadMessageId: number; clearedThroughId: number;
}
interface TeamMessage {
  id: number; body: string; createdAt: number; senderUserId: string; senderName: string;
  attachments?: ChatAttachment[];
}
interface ConversationSummary {
  conversationType: 'team' | 'direct'; conversationId: string; unreadCount: number;
  lastMessage: (TeamMessage & { hasAttachments: boolean }) | null;
}
interface MessageAlert { summary: ConversationSummary; message: NonNullable<ConversationSummary['lastMessage']> }

const DEFAULT_PREFERENCES: ConversationPreferences = {
  notificationsEnabled: true,
  pinned: false,
  archived: false,
  lastReadMessageId: 0,
  clearedThroughId: 0,
};

const initials = (value: string) => value.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() || '').join('') || 'DC';
const formatBytes = (size: number) => size >= 1024 * 1024
  ? `${(size / (1024 * 1024)).toFixed(1)} MB`
  : `${Math.max(1, Math.round(size / 1024))} KB`;
const preferenceKey = (kind: 'team' | 'direct', id: string) => `${kind}:${id}`;
const formatConversationTime = (timestamp?: number) => {
  if (!timestamp) return '';
  const value = new Date(timestamp * 1000);
  return value.toDateString() === new Date().toDateString()
    ? value.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : value.toLocaleDateString([], { month: 'short', day: 'numeric' });
};

const fileToDataUrl = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result || ''));
  reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
  reader.readAsDataURL(file);
});
const EMOJI = ['👍', '🎉', '✅', '❤️', '😂', '👏', '🔥', '👀', '🙏', '💡'];

interface TeamUpProps { currentUserId: string; disabled?: boolean }

export function TeamUp({ currentUserId, disabled = false }: TeamUpProps) {
  const [panel, setPanel] = useState<'team' | 'chat' | null>(null);
  const [state, setState] = useState<TeamState>({ teams: [], invites: [], shareableFeatures: [], directContacts: [] });
  const [email, setEmail] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [selectedFeatures, setSelectedFeatures] = useState<string[]>(['crm']);
  const [activeTeamId, setActiveTeamId] = useState('');
  const [chatMode, setChatMode] = useState<'team' | 'direct'>('team');
  const [activeDirectUserId, setActiveDirectUserId] = useState('');
  const [messages, setMessages] = useState<TeamMessage[]>([]);
  const [messageDraft, setMessageDraft] = useState('');
  const [messageMenuId, setMessageMenuId] = useState<number | null>(null);
  const [editingMessageId, setEditingMessageId] = useState<number | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [unreadByTeam, setUnreadByTeam] = useState<Record<string, number>>({});
  const [unreadByDirect, setUnreadByDirect] = useState<Record<string, number>>({});
  const [conversationSummaries, setConversationSummaries] = useState<Record<string, ConversationSummary>>({});
  const [messageAlert, setMessageAlert] = useState<MessageAlert | null>(null);
  const [chatPosition, setChatPosition] = useState<{ left: number; top: number } | null>(null);
  const [dragOffset, setDragOffset] = useState<{ x: number; y: number } | null>(null);
  const [conversationSearch, setConversationSearch] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [chatFullscreen, setChatFullscreen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(true);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [preferences, setPreferences] = useState<ConversationPreferences>(DEFAULT_PREFERENCES);
  const [preferenceByConversation, setPreferenceByConversation] = useState<Record<string, ConversationPreferences>>({});
  const [pendingAttachments, setPendingAttachments] = useState<PendingAttachment[]>([]);
  const chatPopoverRef = useRef<HTMLElement | null>(null);
  const messagesScrollRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const forceLatestMessageRef = useRef(false);
  const userScrolledUpRef = useRef(false);
  const lastReadRef = useRef<Record<string, number>>({});
  const lastPolledRef = useRef<Record<string, number>>({});
  const summaryCursorRef = useRef<Record<string, number>>({});
  const pollBusyRef = useRef(false);
  const readStorageKey = `dc-team-chat-read:${currentUserId}`;
  const openFeature = useFeatureStore((featureState) => featureState.openFeature);

  const persistReadState = (next: Record<string, number>) => {
    lastReadRef.current = next;
    localStorage.setItem(readStorageKey, JSON.stringify(next));
  };

  const markTeamRead = (teamId: string, messageId = 0) => {
    if (!teamId) return;
    const latest = Math.max(messageId, lastPolledRef.current[teamId] || 0);
    persistReadState({ ...lastReadRef.current, [teamId]: latest });
    setUnreadByTeam((current) => ({ ...current, [teamId]: 0 }));
  };

  const startChatDrag = (event: ReactPointerEvent<HTMLElement>) => {
    if ((event.target as HTMLElement).closest('button, input, select, textarea')) return;
    const rect = chatPopoverRef.current?.getBoundingClientRect();
    if (!rect) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setChatPosition({ left: rect.left, top: rect.top });
    setDragOffset({ x: event.clientX - rect.left, y: event.clientY - rect.top });
  };

  const moveChat = (event: ReactPointerEvent<HTMLElement>) => {
    if (!dragOffset || !chatPopoverRef.current) return;
    const rect = chatPopoverRef.current.getBoundingClientRect();
    const left = Math.min(Math.max(8, event.clientX - dragOffset.x), Math.max(8, window.innerWidth - rect.width - 8));
    const top = Math.min(Math.max(8, event.clientY - dragOffset.y), Math.max(8, window.innerHeight - 56));
    setChatPosition({ left, top });
  };

  const stopChatDrag = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    setDragOffset(null);
  };

  const refreshState = useCallback(async () => {
    try {
      const next = await webRequest<TeamState>('team_up.state', {}, { timeoutMs: 12000 });
      setState(next);
      setPreferenceByConversation(Object.fromEntries((next.conversationPreferences || []).map((item) => [
        preferenceKey(item.conversationType, item.conversationId),
        {
          notificationsEnabled: item.notificationsEnabled,
          pinned: item.pinned,
          archived: item.archived,
          lastReadMessageId: item.lastReadMessageId,
          clearedThroughId: item.clearedThroughId,
        },
      ])));
      setActiveTeamId((current) => current && next.teams.some((team) => team.id === current) ? current : next.teams[0]?.id || '');
      setActiveDirectUserId((current) => current && next.directContacts.some((contact) => contact.id === current) ? current : next.directContacts[0]?.id || '');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not load Team Up.');
    }
  }, []);

  const activeTeam = useMemo(() => state.teams.find((team) => team.id === activeTeamId) ?? null, [activeTeamId, state.teams]);
  const ownedTeams = useMemo(() => state.teams.filter((team) => team.isOwner), [state.teams]);
  const activeDirectContact = useMemo(() => state.directContacts.find((contact) => contact.id === activeDirectUserId) ?? null, [activeDirectUserId, state.directContacts]);
  const activeConversationId = chatMode === 'team' ? activeTeamId : activeDirectUserId;
  const activeConversationLabel = chatMode === 'team' ? activeTeam?.name || 'Team conversation' : activeDirectContact?.displayName || activeDirectContact?.email || 'Private conversation';
  const activeConversationSubtitle = chatMode === 'team'
    ? `${activeTeam?.members.length || 0} members · Team channel`
    : activeDirectContact?.email || 'Private message';
  const activeConversationMembers = chatMode === 'team' ? activeTeam?.members || [] : [];
  const totalUnread = [...Object.values(unreadByTeam), ...Object.values(unreadByDirect)].reduce((total, count) => total + count, 0);
  const normalizedConversationSearch = conversationSearch.trim().toLowerCase();
  const visibleTeams = useMemo(() => state.teams.filter((team) => {
    if (chatMode !== 'team') return false;
    if (preferenceByConversation[preferenceKey('team', team.id)]?.archived && !showArchived) return false;
    return !normalizedConversationSearch || team.name.toLowerCase().includes(normalizedConversationSearch);
  }).sort((left, right) => {
    if (preferenceByConversation[preferenceKey('team', left.id)]?.pinned) return -1;
    if (preferenceByConversation[preferenceKey('team', right.id)]?.pinned) return 1;
    return left.name.localeCompare(right.name);
  }), [chatMode, normalizedConversationSearch, preferenceByConversation, showArchived, state.teams]);
  const visibleDirectContacts = useMemo(() => state.directContacts.filter((contact) => {
    if (chatMode !== 'direct') return false;
    if (preferenceByConversation[preferenceKey('direct', contact.id)]?.archived && !showArchived) return false;
    const searchValue = `${contact.displayName} ${contact.email}`.toLowerCase();
    return !normalizedConversationSearch || searchValue.includes(normalizedConversationSearch);
  }).sort((left, right) => {
    if (preferenceByConversation[preferenceKey('direct', left.id)]?.pinned) return -1;
    if (preferenceByConversation[preferenceKey('direct', right.id)]?.pinned) return 1;
    return (left.displayName || left.email).localeCompare(right.displayName || right.email);
  }), [chatMode, normalizedConversationSearch, preferenceByConversation, showArchived, state.directContacts]);

  const refreshMessages = useCallback(async () => {
    if (chatMode === 'team' ? !activeTeamId : !activeDirectUserId) return;
    try {
      const response = chatMode === 'team'
        ? await webRequest<{ messages: TeamMessage[]; preferences?: ConversationPreferences }>('team_up.messages', { teamId: activeTeamId }, { timeoutMs: 12000 })
        : await webRequest<{ messages: TeamMessage[]; preferences?: ConversationPreferences }>('team_up.direct_messages', { userId: activeDirectUserId }, { timeoutMs: 12000 });
      setMessages(response.messages);
      const nextPreferences = response.preferences ?? DEFAULT_PREFERENCES;
      setPreferences(nextPreferences);
      setPreferenceByConversation((current) => ({
        ...current,
        [preferenceKey(chatMode, chatMode === 'team' ? activeTeamId : activeDirectUserId)]: nextPreferences,
      }));
      const latest = response.messages[response.messages.length - 1]?.id || 0;
      const latestMessage = response.messages[response.messages.length - 1];
      const conversationId = chatMode === 'team' ? activeTeamId : activeDirectUserId;
      if (latestMessage) {
        const summary: ConversationSummary = {
          conversationType: chatMode,
          conversationId,
          unreadCount: 0,
          lastMessage: { ...latestMessage, hasAttachments: Boolean(latestMessage.attachments?.length) },
        };
        setConversationSummaries((current) => ({ ...current, [preferenceKey(chatMode, conversationId)]: summary }));
        summaryCursorRef.current[preferenceKey(chatMode, conversationId)] = latestMessage.id;
      }
      if (chatMode === 'team') {
        lastPolledRef.current[activeTeamId] = Math.max(lastPolledRef.current[activeTeamId] || 0, latest);
        if (panel === 'chat') markTeamRead(activeTeamId, latest);
      } else if (panel === 'chat') {
        setUnreadByDirect((current) => ({ ...current, [activeDirectUserId]: 0 }));
      }
      if (panel === 'chat') {
        await webRequest('team_up.conversation_read', {
          conversationType: chatMode,
          conversationId: chatMode === 'team' ? activeTeamId : activeDirectUserId,
          messageId: latest,
        }, { timeoutMs: 12000 });
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not load messages.');
    }
  }, [activeDirectUserId, activeTeamId, chatMode, panel]);

  useEffect(() => {
    try {
      const stored = JSON.parse(localStorage.getItem(readStorageKey) || '{}');
      if (stored && typeof stored === 'object') lastReadRef.current = stored;
    } catch { lastReadRef.current = {}; }
    lastPolledRef.current = { ...lastReadRef.current };
  }, [readStorageKey]);

  useEffect(() => {
    if (disabled) return;
    void refreshState();
    const timer = window.setInterval(() => void refreshState(), 15000);
    return () => window.clearInterval(timer);
  }, [disabled, refreshState]);

  useEffect(() => {
    if (panel !== 'chat' || (chatMode === 'team' ? !activeTeamId : !activeDirectUserId)) return;
    void refreshMessages();
    const timer = window.setInterval(() => void refreshMessages(), 4000);
    return () => window.clearInterval(timer);
  }, [activeDirectUserId, activeTeamId, chatMode, panel, refreshMessages]);

  useEffect(() => {
    if (panel !== 'chat') return;
    const previousOverflow = document.body.style.overflow;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPanel(null);
    };
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', closeOnEscape);
    };
  }, [panel]);

  useLayoutEffect(() => {
    if (panel !== 'chat' || messages.length === 0) return;
    if (!forceLatestMessageRef.current && userScrolledUpRef.current) return;

    const scrollToLatest = () => {
      const container = messagesScrollRef.current;
      if (!container) return;
      container.scrollTop = container.scrollHeight;
      userScrolledUpRef.current = false;
    };

    scrollToLatest();
    const frame = window.requestAnimationFrame(scrollToLatest);
    forceLatestMessageRef.current = false;
    return () => window.cancelAnimationFrame(frame);
  }, [activeDirectUserId, activeTeamId, messages, panel]);

  useEffect(() => {
    if (disabled || state.teams.length === 0) return;
    const poll = async () => {
      if (pollBusyRef.current) return;
      pollBusyRef.current = true;
      try {
        const response = await webRequest<{ summaries: ConversationSummary[] }>('team_up.conversation_summaries', {}, { timeoutMs: 12000 });
        const nextSummaries: Record<string, ConversationSummary> = {};
        const nextTeamUnread: Record<string, number> = {};
        const nextDirectUnread: Record<string, number> = {};
        for (const summary of response.summaries) {
          const key = preferenceKey(summary.conversationType, summary.conversationId);
          nextSummaries[key] = summary;
          const isActive = panel === 'chat'
            && summary.conversationType === chatMode
            && summary.conversationId === (chatMode === 'team' ? activeTeamId : activeDirectUserId);
          if (summary.conversationType === 'team') nextTeamUnread[summary.conversationId] = isActive ? 0 : summary.unreadCount;
          else nextDirectUnread[summary.conversationId] = isActive ? 0 : summary.unreadCount;

          const message = summary.lastMessage;
          const previousId = summaryCursorRef.current[key];
          summaryCursorRef.current[key] = Math.max(previousId || 0, message?.id || 0);
          if (previousId === undefined || !message || message.id <= previousId || message.senderUserId === currentUserId || isActive) continue;
          const notificationsEnabled = preferenceByConversation[key]?.notificationsEnabled ?? true;
          if (notificationsEnabled) {
            const alert = { summary, message };
            setMessageAlert(alert);
            window.setTimeout(() => setMessageAlert((current) => current?.message.id === message.id ? null : current), 6000);
          }
          if (notificationsEnabled && 'Notification' in window && Notification.permission === 'granted') {
            new Notification(`${message.senderName} sent a message`, {
              body: message.body || (message.hasAttachments ? 'Sent an attachment' : 'New message'),
              tag: `deepcanvas-${summary.conversationType}-${summary.conversationId}`,
            });
          }
        }
        setConversationSummaries(nextSummaries);
        setUnreadByTeam(nextTeamUnread);
        setUnreadByDirect(nextDirectUnread);
      } catch {
        // Keep the last known summaries during transient connectivity failures.
      } finally { pollBusyRef.current = false; }
    };
    void poll();
    const timer = window.setInterval(() => void poll(), 5000);
    return () => window.clearInterval(timer);
  }, [activeDirectUserId, activeTeamId, chatMode, currentUserId, disabled, panel, preferenceByConversation, state.teams.length]);

  const openChat = () => {
    const opening = panel !== 'chat';
    if (opening) {
      forceLatestMessageRef.current = true;
      userScrolledUpRef.current = false;
      setMessages([]);
      setChatPosition(null);
      setEmojiOpen(false);
      setNotice('');
    }
    setPanel(opening ? 'chat' : null);
    if (opening) {
      if (chatMode === 'team') markTeamRead(activeTeamId);
      else setUnreadByDirect((current) => ({ ...current, [activeDirectUserId]: 0 }));
      setMessageAlert(null);
      if ('Notification' in window && Notification.permission === 'default') void Notification.requestPermission();
    }
  };

  const openMessageAlert = () => {
    if (!messageAlert) return;
    const { summary } = messageAlert;
    setChatMode(summary.conversationType);
    if (summary.conversationType === 'team') {
      setActiveTeamId(summary.conversationId);
      markTeamRead(summary.conversationId);
    } else {
      setActiveDirectUserId(summary.conversationId);
      setUnreadByDirect((current) => ({ ...current, [summary.conversationId]: 0 }));
    }
    setMessages([]);
    setPreferences(preferenceByConversation[preferenceKey(summary.conversationType, summary.conversationId)] || DEFAULT_PREFERENCES);
    forceLatestMessageRef.current = true;
    userScrolledUpRef.current = false;
    setMessageAlert(null);
    setPanel('chat');
  };

  const toggleFeature = (feature: string) => {
    setSelectedFeatures((current) => current.includes(feature) ? current.filter((item) => item !== feature) : [...current, feature]);
  };

  const sendInvite = async () => {
    setBusy(true); setNotice('');
    try {
      if (!activeTeam?.isOwner) throw new Error('Select a company you own before inviting members.');
      await webRequest('team_up.invite', { teamId: activeTeam.id, email }, { timeoutMs: 15000 });
      setEmail('');
      setNotice(`Invitation sent to join ${activeTeam.name}.`);
      await refreshState();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not send invitation.');
    } finally { setBusy(false); }
  };

  const createCompany = async () => {
    setBusy(true); setNotice('');
    try {
      const response = await webRequest<{ teamId: string }>('team_up.create_team', {
        name: companyName, features: selectedFeatures,
      }, { timeoutMs: 15000 });
      setCompanyName('');
      setActiveTeamId(response.teamId);
      setNotice('Company workspace created with isolated data.');
      window.location.reload();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not create company workspace.');
    } finally { setBusy(false); }
  };

  const renameCompany = async (team: Team) => {
    const name = window.prompt('Company name', team.name)?.trim();
    if (!name || name === team.name) return;
    setBusy(true); setNotice('');
    try {
      await webRequest('team_up.rename_team', { teamId: team.id, name }, { timeoutMs: 12000 });
      await refreshState();
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Could not rename company.'); }
    finally { setBusy(false); }
  };

  const removeMember = async (team: Team, member: TeamMember) => {
    if (!window.confirm(`Remove ${member.displayName || member.email} from ${team.name}?`)) return;
    setBusy(true); setNotice('');
    try {
      await webRequest('team_up.remove_member', { teamId: team.id, userId: member.id }, { timeoutMs: 12000 });
      await refreshState();
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Could not remove member.'); }
    finally { setBusy(false); }
  };

  const respond = async (inviteId: string, accept: boolean) => {
    setBusy(true); setNotice('');
    try {
      await webRequest('team_up.respond', { inviteId, accept }, { timeoutMs: 15000 });
      if (accept) {
        window.location.reload();
        return;
      }
      await refreshState();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not answer invitation.');
    } finally { setBusy(false); }
  };

  const sendMessage = async () => {
    const body = messageDraft.trim();
    if ((chatMode === 'team' ? !activeTeamId : !activeDirectUserId) || (!body && pendingAttachments.length === 0)) return;
    setBusy(true);
    try {
      forceLatestMessageRef.current = true;
      const attachments = pendingAttachments.map(({ name, mimeType, dataUrl }) => ({ name, mimeType, dataUrl }));
      if (chatMode === 'team') await webRequest('team_up.send', { teamId: activeTeamId, body, attachments }, { timeoutMs: 30000 });
      else await webRequest('team_up.direct_send', { userId: activeDirectUserId, body, attachments }, { timeoutMs: 30000 });
      setMessageDraft('');
      setPendingAttachments([]);
      setEmojiOpen(false);
      await refreshMessages();
      if (chatMode === 'team') markTeamRead(activeTeamId);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not send message.');
    } finally { setBusy(false); }
  };

  const selectAttachments = async (files: FileList | null) => {
    if (!files?.length) return;
    setNotice('');
    const selected = Array.from(files);
    if (pendingAttachments.length + selected.length > 5) {
      setNotice('You can attach up to five files to one message.');
      return;
    }
    const totalBytes = pendingAttachments.reduce((sum, file) => sum + file.sizeBytes, 0)
      + selected.reduce((sum, file) => sum + file.size, 0);
    if (totalBytes > 32 * 1024 * 1024) {
      setNotice('Attachments cannot exceed 32 MB per message.');
      return;
    }
    const tooLarge = selected.find((file) => file.size === 0 || file.size > 10 * 1024 * 1024);
    if (tooLarge) {
      setNotice(`${tooLarge.name} must be between 1 byte and 10 MB.`);
      return;
    }
    try {
      const converted = await Promise.all(selected.map(async (file) => ({
        name: file.name,
        mimeType: file.type || 'application/octet-stream',
        sizeBytes: file.size,
        dataUrl: await fileToDataUrl(file),
      })));
      setPendingAttachments((current) => [...current, ...converted]);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not prepare the selected files.');
    }
  };

  const updateConversationPreference = async (update: Partial<Pick<ConversationPreferences, 'notificationsEnabled' | 'pinned' | 'archived'>>) => {
    if (!activeConversationId) return;
    const previous = preferences;
    const optimistic = { ...previous, ...update };
    setPreferences(optimistic);
    setPreferenceByConversation((current) => ({ ...current, [preferenceKey(chatMode, activeConversationId)]: optimistic }));
    setNotice('');
    try {
      const response = await webRequest<ConversationPreferences>('team_up.conversation_preferences_update', {
        conversationType: chatMode,
        conversationId: activeConversationId,
        ...update,
      }, { timeoutMs: 12000 });
      setPreferences(response);
      setPreferenceByConversation((current) => ({ ...current, [preferenceKey(chatMode, activeConversationId)]: response }));
      if (update.notificationsEnabled && 'Notification' in window && Notification.permission === 'default') {
        void Notification.requestPermission();
      }
    } catch (error) {
      setPreferences(previous);
      setPreferenceByConversation((current) => ({ ...current, [preferenceKey(chatMode, activeConversationId)]: previous }));
      setNotice(error instanceof Error ? error.message : 'Could not update conversation settings.');
    }
  };

  const downloadAttachment = async (attachment: ChatAttachment) => {
    if (!activeConversationId) return;
    setNotice('');
    try {
      const response = await webRequest<{ file: ChatAttachment & { dataUrl: string } }>('team_up.chat_attachment', {
        conversationType: chatMode,
        conversationId: activeConversationId,
        attachmentId: attachment.id,
      }, { timeoutMs: 30000 });
      const anchor = document.createElement('a');
      anchor.href = response.file.dataUrl;
      anchor.download = response.file.name;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not download the attachment.');
    }
  };

  const openVideoMeeting = () => {
    setPanel(null);
    openFeature('videoMeeting');
  };

  const openDialer = () => {
    const label = chatMode === 'team' ? activeTeam?.name : activeDirectContact?.displayName;
    setPanel(null);
    requestDial({ phone: '', leadName: label || 'Team conversation' });
  };

  const beginEditMessage = (message: TeamMessage) => {
    setEditingMessageId(message.id);
    setEditDraft(message.body);
    setMessageMenuId(null);
  };

  const saveEditedMessage = async () => {
    const body = editDraft.trim();
    if (!editingMessageId || !body) return;
    setBusy(true); setNotice('');
    try {
      if (chatMode === 'team') await webRequest('team_up.message_update', { teamId: activeTeamId, messageId: editingMessageId, body }, { timeoutMs: 12000 });
      else await webRequest('team_up.direct_message_update', { userId: activeDirectUserId, messageId: editingMessageId, body }, { timeoutMs: 12000 });
      setEditingMessageId(null); setEditDraft('');
      await refreshMessages();
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Could not edit message.'); }
    finally { setBusy(false); }
  };

  const deleteChatMessage = async (messageId: number) => {
    if (!window.confirm('Delete this message?')) return;
    setBusy(true); setNotice(''); setMessageMenuId(null);
    try {
      if (chatMode === 'team') await webRequest('team_up.message_delete', { teamId: activeTeamId, messageId }, { timeoutMs: 12000 });
      else await webRequest('team_up.direct_message_delete', { userId: activeDirectUserId, messageId }, { timeoutMs: 12000 });
      if (editingMessageId === messageId) { setEditingMessageId(null); setEditDraft(''); }
      await refreshMessages();
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Could not delete message.'); }
    finally { setBusy(false); }
  };

  const clearChat = async () => {
    const label = chatMode === 'team' ? activeTeam?.name : activeDirectContact?.displayName;
    if (!label || !window.confirm(`Clear ${label} from your chat history? Other members will keep their copy.`)) return;
    setBusy(true); setNotice(''); setMessageMenuId(null);
    try {
      const response = await webRequest<{ clearedThroughId: number }>('team_up.conversation_clear', {
        conversationType: chatMode,
        conversationId: activeConversationId,
      }, { timeoutMs: 12000 });
      const nextPreferences = { ...preferences, clearedThroughId: response.clearedThroughId };
      setPreferences(nextPreferences);
      setPreferenceByConversation((current) => ({ ...current, [preferenceKey(chatMode, activeConversationId)]: nextPreferences }));
      setMessages([]); setEditingMessageId(null); setEditDraft(''); setNotice('Conversation cleared for your account.');
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Could not clear chat.'); }
    finally { setBusy(false); }
  };

  return (
    <div className="team-up">
      <button type="button" className={`team-up__header-button ${panel === 'team' ? 'is-active' : ''}`} disabled={disabled} onClick={() => setPanel(panel === 'team' ? null : 'team')}>
        Team Up {state.invites.length > 0 ? <span className="team-up__count">{state.invites.length}</span> : null}
      </button>
      <button type="button" className={`team-up__header-button ${panel === 'chat' ? 'is-active' : ''}`} disabled={disabled || state.teams.length === 0} onClick={openChat}>
        Chat {totalUnread > 0 ? <span className="team-up__count">{totalUnread > 99 ? '99+' : totalUnread}</span> : null}
      </button>

      {messageAlert ? <button type="button" className="team-up__message-alert" onClick={openMessageAlert}><strong>{messageAlert.message.senderName}</strong><span>{messageAlert.message.body || (messageAlert.message.hasAttachments ? 'Sent an attachment' : 'New message')}</span></button> : null}

      {panel === 'team' ? <button type="button" className="team-up__backdrop" aria-label="Close Team Up" onClick={() => setPanel(null)} /> : null}

      {panel === 'team' ? (
        <aside className="team-up__popover" aria-label="Team Up">
          <header><div><span className="team-up__eyebrow">Shared workspace</span><h3>Team Up</h3></div><button type="button" onClick={() => setPanel(null)}>×</button></header>
          {state.invites.length > 0 ? <section className="team-up__section"><h4>Invitations</h4>{state.invites.map((invite) => (
            <article className="team-up__invite" key={invite.id}>
              <strong>{invite.inviterName}</strong><span>{invite.inviterEmail}</span>
              <p>{invite.features.map((feature) => FEATURE_LABELS[feature] || feature).join(', ')}</p>
              <div><button disabled={busy} onClick={() => void respond(invite.id, true)}>Accept</button><button disabled={busy} onClick={() => void respond(invite.id, false)}>Decline</button></div>
            </article>
          ))}</section> : null}
          {state.teams.length === 0 ? <section className="team-up__section">
            <h4>Create your company</h4>
            <label><span>Company name</span><input value={companyName} onChange={(event) => setCompanyName(event.target.value)} placeholder="Company name" maxLength={120} /></label>
            <div className="team-up__features">{state.shareableFeatures.map((feature) => (
              <label key={feature}><input type="checkbox" checked={selectedFeatures.includes(feature)} onChange={() => toggleFeature(feature)} /><span>{FEATURE_LABELS[feature] || feature}</span></label>
            ))}</div>
            <button className="team-up__primary" disabled={busy || !companyName.trim() || selectedFeatures.length === 0} onClick={() => void createCompany()}>Create isolated company</button>
          </section> : null}
          {ownedTeams.length > 0 ? <section className="team-up__section">
            <h4>Invite a company member</h4>
            {ownedTeams.length > 1 ? <label><span>Company</span><select value={activeTeam?.isOwner ? activeTeamId : ownedTeams[0].id} onChange={(event) => setActiveTeamId(event.target.value)}>{ownedTeams.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}</select></label> : null}
            <label><span>Their Deep Canvas email</span><input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="teammate@company.com" /></label>
            <p className="team-up__privacy-note">Members join only this company. Other companies cannot see its workspace, messages, or phone connection.</p>
            <button className="team-up__primary" disabled={busy || !email.trim()} onClick={() => void sendInvite()}>Send company invitation</button>
          </section> : null}
          {state.teams.length > 0 ? <section className="team-up__section"><h4>Your teams</h4>{state.teams.map((team) => (
            <article className="team-up__team" key={team.id}>
              <div className="team-up__team-title"><strong>{team.name}</strong>{team.isOwner ? <button disabled={busy} onClick={() => void renameCompany(team)}>Rename</button> : null}</div>
              <p>{team.features.map((feature) => FEATURE_LABELS[feature] || feature).join(', ')}</p>
              <div className="team-up__member-list">{team.members.map((member) => <div key={member.id}><span>{member.displayName || member.email} · {member.role}</span>{team.isOwner && member.role !== 'owner' ? <button disabled={busy} onClick={() => void removeMember(team, member)}>Remove</button> : null}</div>)}</div>
            </article>
          ))}</section> : null}
          {notice ? <p className="team-up__notice">{notice}</p> : null}
        </aside>
      ) : null}

      {panel === 'chat' ? (
        <>
          <button type="button" className="team-chat__backdrop" aria-label="Close team messages" onClick={() => setPanel(null)} />
          <aside
            ref={chatPopoverRef}
            className={'team-chat' + (chatFullscreen ? ' is-fullscreen' : '') + (chatPosition && !chatFullscreen ? ' is-positioned' : '') + (detailsOpen ? '' : ' details-closed')}
            role="dialog"
            aria-modal="true"
            aria-label="Team Messages"
            style={!chatFullscreen && chatPosition ? { left: chatPosition.left, top: chatPosition.top, right: 'auto' } : undefined}
          >
            <header
              className={'team-chat__topbar ' + (dragOffset ? 'is-dragging' : '')}
              onPointerDown={chatFullscreen ? undefined : startChatDrag}
              onPointerMove={chatFullscreen ? undefined : moveChat}
              onPointerUp={chatFullscreen ? undefined : stopChatDrag}
              onPointerCancel={chatFullscreen ? undefined : stopChatDrag}
            >
              <div className="team-chat__brand-icon"><MessageSquareText size={25} aria-hidden="true" /></div>
              <div className="team-chat__title">
                <h2>Team Messages</h2>
                <p>Collaborate with your team or send private messages.</p>
              </div>
              <div className="team-chat__window-actions">
                <button type="button" title={chatFullscreen ? 'Exit full screen' : 'Full screen'} aria-label={chatFullscreen ? 'Exit full screen' : 'Full screen'} onClick={() => { setChatFullscreen((value) => !value); setChatPosition(null); }}>
                  {chatFullscreen ? <Minimize size={20} /> : <Expand size={20} />}
                </button>
                <button type="button" title="Close chat" aria-label="Close chat" onClick={() => setPanel(null)}><X size={22} /></button>
              </div>
            </header>

            <div className="team-chat__layout">
              <section className="team-chat__conversations" aria-label="Conversations">
                <div className="team-chat__tabs" role="tablist" aria-label="Conversation type">
                  <button type="button" role="tab" aria-selected={chatMode === 'team'} className={chatMode === 'team' ? 'is-active' : ''} onClick={() => {
                    setChatMode('team'); setMessages([]); setPendingAttachments([]); setPreferences(preferenceByConversation[preferenceKey('team', activeTeamId)] || DEFAULT_PREFERENCES); forceLatestMessageRef.current = true;
                  }}><Users size={18} /> Team</button>
                  <button type="button" role="tab" aria-selected={chatMode === 'direct'} className={chatMode === 'direct' ? 'is-active' : ''} disabled={!state.directContacts.length} onClick={() => {
                    setChatMode('direct'); setMessages([]); setPendingAttachments([]); setPreferences(preferenceByConversation[preferenceKey('direct', activeDirectUserId)] || DEFAULT_PREFERENCES); forceLatestMessageRef.current = true;
                  }}><LockKeyhole size={18} /> Private</button>
                </div>
                <div className="team-chat__search">
                  <Search size={19} aria-hidden="true" />
                  <input value={conversationSearch} onChange={(event) => setConversationSearch(event.target.value)} placeholder="Search conversations..." aria-label="Search conversations" />
                  <button type="button" className={showArchived ? 'is-active' : ''} title="Show archived conversations" aria-label="Show archived conversations" aria-pressed={showArchived} onClick={() => setShowArchived((value) => !value)}><Filter size={18} /></button>
                </div>
                <div className="team-chat__conversation-list">
                  {visibleTeams.map((team) => {
                    const conversationPreferences = preferenceByConversation[preferenceKey('team', team.id)];
                    const summary = conversationSummaries[preferenceKey('team', team.id)];
                    const unread = unreadByTeam[team.id] || 0;
                    return <button type="button" key={team.id} className={'team-chat__conversation ' + (chatMode === 'team' && team.id === activeTeamId ? 'is-active' : '')} onClick={() => {
                      setChatMode('team'); setActiveTeamId(team.id); setMessages([]); setPendingAttachments([]); setPreferences(conversationPreferences || DEFAULT_PREFERENCES); forceLatestMessageRef.current = true; userScrolledUpRef.current = false; markTeamRead(team.id);
                    }}>
                      <span className="team-chat__avatar is-team"><Users size={20} /></span>
                      <span className="team-chat__conversation-copy"><strong>{team.name}</strong><small>{summary?.lastMessage ? `${summary.lastMessage.senderUserId === currentUserId ? 'You' : summary.lastMessage.senderName}: ${summary.lastMessage.body || 'Attachment'}` : `${team.members.length} members · ${team.features.map((feature) => FEATURE_LABELS[feature] || feature).join(', ')}`}</small></span>
                      <span className="team-chat__conversation-meta"><time>{formatConversationTime(summary?.lastMessage?.createdAt)}</time>{conversationPreferences?.pinned ? <Pin size={13} aria-label="Pinned" /> : null}{unread > 0 ? <b>{unread > 99 ? '99+' : unread}</b> : null}</span>
                    </button>;
                  })}
                  {visibleDirectContacts.map((contact) => {
                    const conversationPreferences = preferenceByConversation[preferenceKey('direct', contact.id)];
                    const summary = conversationSummaries[preferenceKey('direct', contact.id)];
                    const unread = unreadByDirect[contact.id] || 0;
                    return <button type="button" key={contact.id} className={'team-chat__conversation ' + (chatMode === 'direct' && contact.id === activeDirectUserId ? 'is-active' : '')} onClick={() => {
                      setChatMode('direct'); setActiveDirectUserId(contact.id); setMessages([]); setPendingAttachments([]); setPreferences(conversationPreferences || DEFAULT_PREFERENCES); forceLatestMessageRef.current = true; userScrolledUpRef.current = false;
                    }}>
                      <span className="team-chat__avatar">{initials(contact.displayName || contact.email)}</span>
                      <span className="team-chat__conversation-copy"><strong>{contact.displayName || contact.email}</strong><small>{summary?.lastMessage ? `${summary.lastMessage.senderUserId === currentUserId ? 'You' : summary.lastMessage.senderName}: ${summary.lastMessage.body || 'Attachment'}` : contact.email}</small></span>
                      <span className="team-chat__conversation-meta"><time>{formatConversationTime(summary?.lastMessage?.createdAt)}</time>{conversationPreferences?.pinned ? <Pin size={13} aria-label="Pinned" /> : null}{unread > 0 ? <b>{unread > 99 ? '99+' : unread}</b> : null}</span>
                    </button>;
                  })}
                  {(chatMode === 'team' ? visibleTeams.length === 0 : visibleDirectContacts.length === 0) ? <div className="team-chat__list-empty">{showArchived ? 'No matching conversations.' : 'No active conversations match your search.'}</div> : null}
                </div>
              </section>

              <section className="team-chat__thread" aria-label={activeConversationLabel}>
                <header className="team-chat__thread-header">
                  <span className="team-chat__avatar is-team">{chatMode === 'team' ? <Users size={20} /> : initials(activeConversationLabel)}</span>
                  <div><h3>{activeConversationLabel}</h3><p>{activeConversationSubtitle}</p></div>
                  <div className="team-chat__thread-actions">
                    <button type="button" title="Open video meeting" aria-label="Open video meeting" onClick={openVideoMeeting}><Video size={19} /></button>
                    <button type="button" title="Open phone dialer" aria-label="Open phone dialer" onClick={openDialer}><Phone size={19} /></button>
                    <button type="button" title="Manage team members" aria-label="Manage team members" onClick={() => setPanel('team')}><UserPlus size={19} /></button>
                    <button type="button" className={detailsOpen ? 'is-active' : ''} title="Conversation details" aria-label="Conversation details" aria-pressed={detailsOpen} onClick={() => setDetailsOpen((value) => !value)}><MoreHorizontal size={21} /></button>
                  </div>
                </header>

                <div
                  className="team-chat__messages"
                  ref={messagesScrollRef}
                  onScroll={(event) => {
                    const container = event.currentTarget;
                    userScrolledUpRef.current = container.scrollHeight - container.scrollTop - container.clientHeight > 24;
                  }}
                >
                  {messages.map((message, index) => {
                    const mine = message.senderUserId === currentUserId;
                    const messageDate = new Date(message.createdAt * 1000);
                    const previousDate = index > 0 ? new Date(messages[index - 1].createdAt * 1000) : null;
                    const beginsDay = !previousDate || messageDate.toDateString() !== previousDate.toDateString();
                    const today = new Date();
                    const yesterday = new Date(today); yesterday.setDate(today.getDate() - 1);
                    const dateLabel = messageDate.toDateString() === today.toDateString() ? 'Today'
                      : messageDate.toDateString() === yesterday.toDateString() ? 'Yesterday'
                        : messageDate.toLocaleDateString([], { month: 'short', day: 'numeric', year: messageDate.getFullYear() === today.getFullYear() ? undefined : 'numeric' });
                    return <Fragment key={message.id}>
                      {beginsDay ? <div className="team-chat__date-divider"><span>{dateLabel}</span></div> : null}
                      <div className={'team-chat__message-row ' + (mine ? 'is-mine' : '')}>
                      {!mine ? <span className="team-chat__avatar team-chat__message-avatar">{initials(message.senderName)}</span> : null}
                      <article className="team-chat__message">
                        <div className="team-chat__message-heading">
                          <strong>{mine ? 'You' : message.senderName}</strong>
                          {mine ? <div className="team-up__message-actions"><button type="button" aria-label="Message options" aria-expanded={messageMenuId === message.id} onClick={() => setMessageMenuId((current) => current === message.id ? null : message.id)}><MoreHorizontal size={15} /></button>{messageMenuId === message.id ? <div className="team-up__message-menu"><button type="button" onClick={() => beginEditMessage(message)}>Edit</button><button type="button" className="is-danger" onClick={() => void deleteChatMessage(message.id)}>Delete</button></div> : null}</div> : null}
                        </div>
                        {editingMessageId === message.id ? <div className="team-up__message-editor"><textarea value={editDraft} autoFocus onChange={(event) => setEditDraft(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void saveEditedMessage(); } }} /><div><button type="button" disabled={busy || !editDraft.trim()} onClick={() => void saveEditedMessage()}>Save</button><button type="button" onClick={() => { setEditingMessageId(null); setEditDraft(''); }}>Cancel</button></div></div> : message.body ? <p>{message.body}</p> : null}
                        {message.attachments?.length ? <div className="team-chat__attachments">{message.attachments.map((attachment) => <button type="button" key={attachment.id} className="team-chat__attachment" onClick={() => void downloadAttachment(attachment)}>
                          <span>{attachment.mimeType.startsWith('image/') ? <Image size={20} /> : <FileText size={20} />}</span>
                          <span><strong>{attachment.name}</strong><small>{formatBytes(attachment.sizeBytes)}</small></span>
                          <Download size={18} aria-label="Download" />
                        </button>)}</div> : null}
                        <time>{new Date(message.createdAt * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}{mine ? ' ✓' : ''}</time>
                      </article>
                      </div>
                    </Fragment>;
                  })}
                  {messages.length === 0 ? <div className="team-chat__empty"><MessageSquareText size={34} /><strong>No messages yet</strong><span>Start the conversation with {activeConversationLabel}.</span></div> : null}
                </div>

                <div className="team-chat__compose-area">
                  {pendingAttachments.length ? <div className="team-chat__pending-files">{pendingAttachments.map((attachment, index) => <span key={attachment.name + index}><FileText size={14} /><b>{attachment.name}</b><small>{formatBytes(attachment.sizeBytes)}</small><button type="button" aria-label={'Remove ' + attachment.name} onClick={() => setPendingAttachments((current) => current.filter((_, itemIndex) => itemIndex !== index))}><X size={13} /></button></span>)}</div> : null}
                  {emojiOpen ? <div className="team-chat__emoji-picker" role="dialog" aria-label="Choose an emoji">{EMOJI.map((emoji) => <button type="button" key={emoji} onClick={() => { setMessageDraft((value) => value + emoji); setEmojiOpen(false); }}>{emoji}</button>)}</div> : null}
                  <div className="team-chat__composer">
                    <input ref={fileInputRef} type="file" multiple hidden onChange={(event) => { void selectAttachments(event.target.files); event.currentTarget.value = ''; }} />
                    <input ref={imageInputRef} type="file" multiple accept="image/*" hidden onChange={(event) => { void selectAttachments(event.target.files); event.currentTarget.value = ''; }} />
                    <button type="button" title="Attach files" aria-label="Attach files" onClick={() => fileInputRef.current?.click()}><Plus size={21} /></button>
                    <button type="button" title="Attach images" aria-label="Attach images" onClick={() => imageInputRef.current?.click()}><Image size={20} /></button>
                    <button type="button" title="Attach files" aria-label="Attach files" onClick={() => fileInputRef.current?.click()}><Paperclip size={20} /></button>
                    <button type="button" className={emojiOpen ? 'is-active' : ''} title="Add emoji" aria-label="Add emoji" aria-expanded={emojiOpen} onClick={() => setEmojiOpen((value) => !value)}><Smile size={20} /></button>
                    <textarea value={messageDraft} onChange={(event) => setMessageDraft(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void sendMessage(); } }} placeholder={'Message ' + activeConversationLabel + '...'} aria-label={'Message ' + activeConversationLabel} />
                    <button type="button" className="team-chat__send" disabled={busy || (!messageDraft.trim() && pendingAttachments.length === 0)} onClick={() => void sendMessage()}><Send size={18} /> <span>Send</span></button>
                  </div>
                  {notice ? <p className="team-chat__notice" role="status">{notice}</p> : null}
                </div>
              </section>

              {detailsOpen ? <aside className="team-chat__details" aria-label="Conversation details">
                <div className="team-chat__details-heading">
                  <span className="team-chat__avatar is-team">{chatMode === 'team' ? <Users size={20} /> : initials(activeConversationLabel)}</span>
                  <div><h3>{activeConversationLabel}</h3><p>{chatMode === 'team' ? 'Team collaboration across your shared workspace.' : 'Private conversation between authorized teammates.'}</p></div>
                </div>
                <div className="team-chat__members-heading"><strong>{chatMode === 'team' ? 'Members (' + activeConversationMembers.length + ')' : 'Participant'}</strong><button type="button" onClick={() => setPanel('team')}><Plus size={16} /> Add</button></div>
                <div className="team-chat__members">
                  {chatMode === 'team' ? activeConversationMembers.map((member) => <div key={member.id}><span className="team-chat__avatar">{initials(member.displayName || member.email)}</span><span><strong>{member.id === currentUserId ? (member.displayName || member.email) + ' (You)' : member.displayName || member.email}</strong><small>{member.role}</small></span></div>) : activeDirectContact ? <div><span className="team-chat__avatar">{initials(activeDirectContact.displayName || activeDirectContact.email)}</span><span><strong>{activeDirectContact.displayName || activeDirectContact.email}</strong><small>{activeDirectContact.email}</small></span></div> : null}
                </div>
                <div className="team-chat__settings">
                  <button type="button" onClick={() => void updateConversationPreference({ notificationsEnabled: !preferences.notificationsEnabled })}>
                    {preferences.notificationsEnabled ? <Bell size={19} /> : <BellOff size={19} />}<span>Notifications</span><i className={preferences.notificationsEnabled ? 'is-on' : ''} aria-label={preferences.notificationsEnabled ? 'On' : 'Off'} />
                  </button>
                  <button type="button" onClick={() => void updateConversationPreference({ pinned: !preferences.pinned })}>
                    <Pin size={19} /><span>Pin conversation</span><i className={preferences.pinned ? 'is-on' : ''} aria-label={preferences.pinned ? 'On' : 'Off'} />
                  </button>
                  <button type="button" onClick={() => void updateConversationPreference({ archived: !preferences.archived })}><Archive size={19} /><span>{preferences.archived ? 'Restore conversation' : 'Archive conversation'}</span></button>
                  <button type="button" className="is-danger" disabled={busy || messages.length === 0} onClick={() => void clearChat()}><Trash2 size={19} /><span>Clear messages for me</span></button>
                </div>
              </aside> : null}
            </div>
          </aside>
        </>
      ) : null}
    </div>
  );
}

