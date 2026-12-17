import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { JitsiMeeting } from '@jitsi/react-sdk';
import { CalendarDays, Camera, ChevronRight, Copy, ExternalLink, Link2, Mic, Monitor, MoreHorizontal, RefreshCw, Send, Settings2, User, Users, Video } from 'lucide-react';
import { buildVideoMeetingUrl, normalizeVideoMeetingDomain, normalizeVideoMeetingRoomName, useVideoMeetingStore } from '../../stores/videoMeetingStore';
import { useKanbanStore } from '../../stores/kanbanStore';
import './VideoMeetingWorkspace.css';

const COPY_RESET_MS = 1800;
const MEETING_BRAND = 'Deep Canvas Live';
const MEETING_NETWORK = 'Deep Canvas Network';
interface VideoMeetingWorkspaceProps { onExit: () => void; embedded?: boolean; }
type JitsiApi = { executeCommand: (command: string, ...args: unknown[]) => void; addListener: (event: string, listener: (payload?: Record<string, unknown>) => void) => void; };

function MeetingSpinner() {
  return <div className="video-meeting__spinner" role="status"><span className="video-meeting__spinner-mark" /><span>Connecting to Deep Canvas Live</span></div>;
}

function displayMeetingDate(date: string) {
  const value = new Date(`${date}T12:00:00`);
  return { month: value.toLocaleDateString(undefined, { month: 'short' }).toUpperCase(), day: value.getDate() };
}

export function VideoMeetingWorkspace({ onExit, embedded = false }: VideoMeetingWorkspaceProps) {
  const settings = useVideoMeetingStore((state) => state.settings);
  const activeMeeting = useVideoMeetingStore((state) => state.activeMeeting);
  const isLoaded = useVideoMeetingStore((state) => state.isLoaded);
  const isLoading = useVideoMeetingStore((state) => state.isLoading);
  const isSaving = useVideoMeetingStore((state) => state.isSaving);
  const error = useVideoMeetingStore((state) => state.error);
  const loadSettings = useVideoMeetingStore((state) => state.loadSettings);
  const updateSettings = useVideoMeetingStore((state) => state.updateSettings);
  const normalizeDraft = useVideoMeetingStore((state) => state.normalizeDraft);
  const createRoom = useVideoMeetingStore((state) => state.createRoom);
  const startMeeting = useVideoMeetingStore((state) => state.startMeeting);
  const closeMeeting = useVideoMeetingStore((state) => state.closeMeeting);
  const clearError = useVideoMeetingStore((state) => state.clearError);
  const calendarItems = useKanbanStore((state) => state.calendarItems);
  const addCalendarItem = useKanbanStore((state) => state.addCalendarItem);
  const hydrateKanban = useKanbanStore((state) => state.hydrate);
  const [copied, setCopied] = useState(false);
  const [dialog, setDialog] = useState<'join' | 'schedule' | null>(null);
  const [joinValue, setJoinValue] = useState('');
  const [scheduleTitle, setScheduleTitle] = useState('');
  const [scheduleDate, setScheduleDate] = useState('');
  const [scheduleTime, setScheduleTime] = useState('10:00');
  const [mediaStatus, setMediaStatus] = useState('Camera and microphone will be checked when the room starts.');
  const [cameraIssue, setCameraIssue] = useState('');
  const meetingApiRef = useRef<JitsiApi | null>(null);

  useEffect(() => { if (!isLoaded && !isLoading) void loadSettings(); }, [isLoaded, isLoading, loadSettings]);
  useEffect(() => { void hydrateKanban(); }, [hydrateKanban]);
  const previewSettings = useMemo(() => ({ ...settings, domain: normalizeVideoMeetingDomain(settings.domain), roomName: normalizeVideoMeetingRoomName(settings.roomName), displayName: settings.displayName.trim() || 'Guest', email: settings.email.trim() }), [settings]);
  const inviteUrl = useMemo(() => buildVideoMeetingUrl(activeMeeting ?? previewSettings), [activeMeeting, previewSettings]);
  const roomLabel = useMemo(() => normalizeVideoMeetingRoomName((activeMeeting ?? previewSettings).roomName), [activeMeeting, previewSettings]);
  const upcoming = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    return calendarItems.filter((item) => item.date >= today && item.kind === 'event').sort((a, b) => `${a.date}${a.startTime}`.localeCompare(`${b.date}${b.startTime}`)).slice(0, 3);
  }, [calendarItems]);

  useEffect(() => { if (!copied) return undefined; const timer = window.setTimeout(() => setCopied(false), COPY_RESET_MS); return () => window.clearTimeout(timer); }, [copied]);
  const launchMeeting = async () => { await startMeeting(); setCopied(false); };
  const handleStartMeeting = async (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); await launchMeeting(); };
  const handleCopyInvite = async () => { try { await window.navigator.clipboard.writeText(inviteUrl); setCopied(true); } catch { setCopied(false); } };
  const handleJoin = () => {
    const value = joinValue.trim();
    if (!value) return;
    if (/^https?:\/\//i.test(value)) { window.open(value, '_blank', 'noopener,noreferrer'); setDialog(null); return; }
    updateSettings('roomName', normalizeVideoMeetingRoomName(value));
    window.setTimeout(() => { void useVideoMeetingStore.getState().startMeeting(); }, 0);
    setDialog(null);
  };
  const handleSchedule = () => {
    if (!scheduleTitle.trim() || !scheduleDate) return;
    addCalendarItem({ title: scheduleTitle, kind: 'event', date: scheduleDate, startTime: scheduleTime, allDay: false, location: inviteUrl, notes: `Video meeting: ${inviteUrl}` });
    setScheduleTitle(''); setDialog(null);
  };
  const handleApiReady = (api: JitsiApi) => {
    if (!activeMeeting) return;
    meetingApiRef.current = api;
    api.executeCommand('subject', `${MEETING_BRAND} Room`); api.executeCommand('displayName', activeMeeting.displayName); api.executeCommand('setVideoQuality', 720);
    api.addListener('videoConferenceJoined', () => { setMediaStatus(activeMeeting.startWithVideoMuted ? 'Meeting connected · camera is off' : 'Meeting connected · camera is active'); setCameraIssue(''); });
    api.addListener('cameraError', (payload) => { setCameraIssue(String(payload?.message || payload?.type || 'The browser could not start the selected camera.')); setMediaStatus('Camera needs attention'); });
  };

  return <section className="video-meeting">
    {!embedded && <header className="video-meeting__topbar"><div><div className="feature-workspace__eyebrow">Live Collaboration</div><h2 className="feature-workspace__title">Video Meeting</h2></div><button className="feature-workspace__back" onClick={onExit}>Back</button></header>}
    <div className={`video-meeting__layout${activeMeeting ? ' is-live' : ''}`}>
      <aside className="video-meeting__panel">
        {error && <div className="video-meeting__error"><span>{error}</span><button onClick={clearError}>Dismiss</button></div>}
        <form className="video-meeting__room-card" onSubmit={handleStartMeeting}>
          <div className="video-meeting__section-title"><Link2 /><strong>Your Meeting Room</strong><span title="Your secure reusable meeting room">i</span></div>
          <div className="video-meeting__room-input"><input value={settings.roomName} onChange={(event) => updateSettings('roomName', event.target.value)} onBlur={normalizeDraft} /><button type="button" title="Copy room link" onClick={() => void handleCopyInvite()}><Copy /></button><button type="button" title="Generate new room" onClick={createRoom}><RefreshCw /></button></div>
          <div className="video-meeting__divider" />
          <label className="video-meeting__field"><span><Users /> Meeting Network</span><select aria-label="Meeting network"><option>{MEETING_NETWORK}</option></select><small>Every room launches inside the Deep Canvas meeting experience.</small></label>
          <div className="video-meeting__divider" />
          <label className="video-meeting__field"><span><User /> Display Name</span><input value={settings.displayName} onChange={(event) => updateSettings('displayName', event.target.value)} placeholder="Your name" /></label>
          <div className="video-meeting__switches"><label><Camera /><span>Camera {settings.startWithVideoMuted ? 'Off' : 'On'}</span><input type="checkbox" checked={!settings.startWithVideoMuted} onChange={(event) => updateSettings('startWithVideoMuted', !event.target.checked)} /><i /></label><label><Mic /><span>Start Muted</span><input type="checkbox" checked={settings.startWithAudioMuted} onChange={(event) => updateSettings('startWithAudioMuted', event.target.checked)} /><i /></label></div>
          <button type="submit" className="video-meeting__primary" disabled={isSaving}><Video />{isSaving ? 'Starting…' : activeMeeting ? 'Restart Meeting' : 'Start Meeting'}</button>
          {activeMeeting && <button type="button" className="video-meeting__secondary" onClick={closeMeeting}>Close Room</button>}
        </form>
        <div className="video-meeting__invite"><div className="video-meeting__section-title"><Send /><strong>Invite Others</strong></div><p>Share your meeting room with teammates or clients.</p><div className="video-meeting__invite-code"><span>{roomLabel}</span><button onClick={() => void handleCopyInvite()}><Copy /></button></div><div className="video-meeting__invite-actions"><button onClick={() => void handleCopyInvite()}><Link2 />{copied ? 'Copied' : 'Copy Invite Link'}</button><a href={inviteUrl} target="_blank" rel="noreferrer"><ExternalLink />Open Room</a></div></div>
      </aside>
      <main className={`video-meeting__stage ${activeMeeting ? 'is-live' : ''}`}>
        {activeMeeting ? <><JitsiMeeting key={`${activeMeeting.domain}/${activeMeeting.roomName}`} domain={activeMeeting.domain} roomName={activeMeeting.roomName} userInfo={{ displayName: activeMeeting.displayName, email: activeMeeting.email }} configOverwrite={{ disableDeepLinking: true, enableWelcomePage: false, prejoinConfig: { enabled: false }, startWithAudioMuted: activeMeeting.startWithAudioMuted, startWithVideoMuted: activeMeeting.startWithVideoMuted, resolution: 720 }} interfaceConfigOverwrite={{ APP_NAME: MEETING_BRAND, NATIVE_APP_NAME: MEETING_BRAND, PROVIDER_NAME: MEETING_NETWORK, SHOW_BRAND_WATERMARK: false, SHOW_JITSI_WATERMARK: false, SHOW_POWERED_BY: false }} spinner={MeetingSpinner} onApiReady={handleApiReady} onReadyToClose={closeMeeting} getIFrameRef={(node) => { node.style.height = '100%'; node.style.width = '100%'; }} /><div className={`video-meeting__media-health ${cameraIssue ? 'is-error' : ''}`}><span>{cameraIssue || mediaStatus}</span></div></> :
          <div className="video-meeting__dashboard">
            <section className="video-meeting__hero"><div className="video-meeting__hero-icon"><Video /></div><h3>Ready for a Live Meeting?</h3><p>Start an instant meeting, join with a link, or schedule for later.</p><div className="video-meeting__hero-actions"><button className="is-primary" onClick={() => void launchMeeting()}><Video /><span><strong>Start Instant Meeting</strong><small>Launch a new meeting room now</small></span><ChevronRight /></button><button onClick={() => setDialog('schedule')}><CalendarDays /><span><strong>Schedule Meeting</strong><small>Set a date and time</small></span><ChevronRight /></button><button onClick={() => setDialog('join')}><Users /><span><strong>Join Meeting</strong><small>Enter a meeting link or room ID</small></span><ChevronRight /></button></div></section>
            <div className="video-meeting__dashboard-grid"><section className="video-meeting__upcoming"><header><div><CalendarDays /><strong>Upcoming Meetings</strong></div><button onClick={() => setDialog('schedule')}>Schedule <ChevronRight /></button></header>{upcoming.length ? upcoming.map((item) => { const date = displayMeetingDate(item.date); return <div className="video-meeting__meeting-row" key={item.id}><time><b>{date.month}</b><strong>{date.day}</strong></time><div><strong>{item.title}</strong><span>{item.startTime ? `${item.startTime} · ` : ''}{item.location || 'Deep Canvas Live'}</span></div>{item.googleHtmlLink ? <a href={item.googleHtmlLink} target="_blank" rel="noreferrer"><ExternalLink /></a> : <MoreHorizontal />}</div>; }) : <div className="video-meeting__empty-list"><CalendarDays /><span>No meetings scheduled yet.</span><button onClick={() => setDialog('schedule')}>Schedule your first meeting</button></div>}</section><section className="video-meeting__quick"><header><Settings2 /><strong>Quick Actions</strong></header><div><button onClick={createRoom}><Users /><span><strong>Create Meeting Room</strong><small>New private room</small></span></button><button onClick={() => setDialog('schedule')}><CalendarDays /><span><strong>Schedule & Invite</strong><small>Add to calendar</small></span></button><button onClick={() => void launchMeeting()}><Monitor /><span><strong>Share Screen Guide</strong><small>Start a live room</small></span></button><button onClick={() => document.querySelector<HTMLInputElement>('.video-meeting__field input')?.focus()}><Settings2 /><span><strong>Meeting Settings</strong><small>Audio, video, and more</small></span></button></div></section></div>
          </div>}
      </main>
    </div>
    {dialog && <div className="video-meeting__modal-backdrop" onMouseDown={() => setDialog(null)}><div className="video-meeting__modal" role="dialog" aria-modal="true" onMouseDown={(event) => event.stopPropagation()}><header><div>{dialog === 'join' ? <Users /> : <CalendarDays />}<strong>{dialog === 'join' ? 'Join a Meeting' : 'Schedule a Meeting'}</strong></div><button onClick={() => setDialog(null)}>×</button></header>{dialog === 'join' ? <><label>Meeting link or room ID<input autoFocus value={joinValue} onChange={(event) => setJoinValue(event.target.value)} placeholder="Paste a link or enter a room ID" /></label><button className="video-meeting__primary" onClick={handleJoin}>Join Meeting</button></> : <><label>Meeting title<input autoFocus value={scheduleTitle} onChange={(event) => setScheduleTitle(event.target.value)} placeholder="Team strategy review" /></label><div className="video-meeting__modal-row"><label>Date<input type="date" value={scheduleDate} onChange={(event) => setScheduleDate(event.target.value)} /></label><label>Time<input type="time" value={scheduleTime} onChange={(event) => setScheduleTime(event.target.value)} /></label></div><button className="video-meeting__primary" onClick={handleSchedule}>Schedule Meeting</button></>}</div></div>}
  </section>;
}
