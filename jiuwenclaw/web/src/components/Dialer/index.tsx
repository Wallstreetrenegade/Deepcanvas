import { useEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import {
  ArrowRightLeft,
  Check,
  Clock3,
  Contact,
  Delete,
  FileAudio,
  Grid3X3,
  Headphones,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  MoreHorizontal,
  Pause,
  Play,
  Phone,
  PhoneCall,
  PhoneIncoming,
  PhoneMissed,
  PhoneOff,
  PhoneOutgoing,
  Search,
  Settings,
  UserPlus,
  Voicemail,
  X,
} from "lucide-react";
import {
  SignalWire,
  StaticCredentialProvider,
  type Call,
  type CallStatus,
} from "@signalwire/js";
import WebPhone from "ringcentral-web-phone";
import AircallWorkspace, { type AircallEventPayload } from "aircall-everywhere";
import { webRequest } from "../../services/webClient";
import {
  DIAL_REQUEST_EVENT,
  POWER_DIALER_STOP_EVENT,
  reportPowerDialerResult,
  type DialLeadSummary,
  type DialRequestDetail,
} from "../../services/communications";
import { useCrmStore, type CrmLead } from "../../stores/crmStore";
import "./style.css";

interface CallRecord {
  id: string;
  direction: "inbound" | "outbound" | string;
  fromNumber: string;
  toNumber: string;
  leadName?: string | null;
  status: string;
  disposition?: string | null;
  startedAt: number;
  durationSeconds: number;
}
type DialerView = "keypad" | "contacts" | "recent" | "voicemails" | "recordings";
type CallFilter = "all" | "inbound" | "outbound" | "missed" | "voicemail";
interface CommunicationsState {
  enabled: boolean;
  callerId: string;
  allowedRegion: string;
  calls: CallRecord[];
  ringcentralConfigured: boolean;
  ringcentral: {
    connected: boolean;
    managed?: boolean;
    personalConnected?: boolean;
    extensionId?: string;
    displayName?: string;
    phoneNumber?: string;
  };
  aircall: {
    connected: boolean;
    userId?: string;
    userName?: string;
    numberId?: string;
    numberName?: string;
    phoneNumber?: string;
  };
}
interface BrowserToken {
  token: string;
}
interface StartedCall {
  callId: string;
  toNumber: string;
  callerId: string;
  provider?: string;
  mode?: "browser" | "ringcentral-browser" | "aircall-browser";
}
type PhoneProvider = "aircall" | "ringcentral" | "signalwire";
interface RingCentralCredentials {
  sipInfo: ConstructorParameters<typeof WebPhone>[0]["sipInfo"];
  callerId: string;
}
interface RingCentralCallerId {
  phoneNumber: string;
  label: string;
  usageType: string;
}
interface RingCentralSession {
  callId: string;
  state: string;
  on(event: string, listener: (detail?: string) => void): void;
  hangup(): Promise<void>;
  mute(): void;
  unmute(): void;
  sendDtmf(value: string): void;
  transfer(target: string): Promise<void>;
  warmTransfer(target: string, options?: { callerId?: string; timeout?: number }): Promise<{
    complete(): Promise<void>;
    cancel(): Promise<void>;
    newSession: RingCentralSession;
  }>;
  hold(): Promise<void>;
  unhold(): Promise<void>;
  changeInputDevice(id: string): Promise<void>;
  changeOutputDevice(id: string): Promise<void>;
}
interface Teammate {
  id: string;
  email: string;
  displayName: string;
  destination: string;
  ringCentralDestination: string;
  callPresence: {
    status: "available" | "ringing" | "on-call";
    callId?: string | null;
  };
}
const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "0", "#"];
const KEY_LETTERS: Record<string, string> = {
  "2": "ABC",
  "3": "DEF",
  "4": "GHI",
  "5": "JKL",
  "6": "MNO",
  "7": "PQRS",
  "8": "TUV",
  "9": "WXYZ",
  "0": "+",
};
const TERMINAL: CallStatus[] = ["disconnected", "failed", "destroyed"];
const normalizePhone = (value: string) => {
  const clean = value.trim().replace(/[^\d+]/g, "");
  if (clean.startsWith("+")) return clean;
  if (clean.length === 10) return `+1${clean}`;
  if (clean.length === 11 && clean.startsWith("1")) return `+${clean}`;
  return clean;
};
const formatPhone = (value: string) => {
  const digits = value.replace(/\D/g, "");
  const number =
    digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
  return number.length === 10
    ? `(${number.slice(0, 3)}) ${number.slice(3, 6)}-${number.slice(6)}`
    : value;
};
const formatDuration = (seconds: number) =>
  `${Math.floor(Math.max(0, seconds) / 60)}:${String(Math.max(0, seconds) % 60).padStart(2, "0")}`;
const phoneDigits = (value: string) => value.replace(/\D/g, "").slice(-10);
const initials = (value: string) =>
  value
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("") || "?";
const formatCallTime = (startedAt: number) => {
  const date = new Date(startedAt * 1000);
  if (Number.isNaN(date.getTime())) return "";
  const now = new Date();
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const sameDay = (left: Date, right: Date) =>
    left.getFullYear() === right.getFullYear() &&
    left.getMonth() === right.getMonth() &&
    left.getDate() === right.getDate();
  const time = date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (sameDay(date, now)) return `Today, ${time}`;
  if (sameDay(date, yesterday)) return `Yesterday, ${time}`;
  return date.toLocaleDateString([], { month: "short", day: "numeric" });
};

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error(message)), timeoutMs);
    promise.then(
      (value) => {
        window.clearTimeout(timer);
        resolve(value);
      },
      (reason) => {
        window.clearTimeout(timer);
        reject(reason);
      },
    );
  });
}

function currentAuthUserId(): string {
  try {
    return String(JSON.parse(window.localStorage.getItem("exclaw_auth_session") || "{}").user?.id || "");
  } catch {
    return "";
  }
}

const providerCanCall = (
  provider: PhoneProvider,
  state: CommunicationsState | null,
) => {
  if (!state) return false;
  if (provider === "ringcentral") return state.ringcentral.connected;
  if (provider === "aircall") return state.aircall.connected;
  return state.enabled;
};

export function Dialer({ disabled = false }: { disabled?: boolean }) {
  const [open, setOpen] = useState(false),
    [number, setNumber] = useState(""),
    [status, setStatus] = useState("Ready"),
    [error, setError] = useState("");
  const [activeView, setActiveView] = useState<DialerView>("keypad"),
    [callFilter, setCallFilter] = useState<CallFilter>("all"),
    [fullscreen, setFullscreen] = useState(false),
    [settingsOpen, setSettingsOpen] = useState(false),
    [contactSearch, setContactSearch] = useState("");
  const [phonePosition, setPhonePosition] = useState<{ left: number; top: number } | null>(null),
    [phoneDragOffset, setPhoneDragOffset] = useState<{ x: number; y: number } | null>(null);
  const [addContactOpen, setAddContactOpen] = useState(false),
    [newContactName, setNewContactName] = useState(""),
    [newContactEmail, setNewContactEmail] = useState("");
  const [micLevel, setMicLevel] = useState(0);
  const [state, setState] = useState<CommunicationsState | null>(null),
    [lead, setLead] = useState<DialLeadSummary>({});
  const [busy, setBusy] = useState(false),
    [muted, setMuted] = useState(false),
    [held, setHeld] = useState(false),
    [elapsed, setElapsed] = useState(0);
  const [recordId, setRecordId] = useState(""),
    [showDisposition, setShowDisposition] = useState(false),
    [disposition, setDisposition] = useState("answered"),
    [notes, setNotes] = useState("");
  const [teammates, setTeammates] = useState<Teammate[]>([]),
    [transferOpen, setTransferOpen] = useState(false),
    [transferring, setTransferring] = useState("");
  const [transferDestination, setTransferDestination] = useState("");
  const [warmTransferState, setWarmTransferState] = useState<"idle" | "calling" | "connected">("idle");
  const [incomingCall, setIncomingCall] = useState<Call | null>(null),
    [audioInputs, setAudioInputs] = useState<MediaDeviceInfo[]>([]),
    [audioOutputs, setAudioOutputs] = useState<MediaDeviceInfo[]>([]);
  const [inputId, setInputId] = useState(
      localStorage.getItem("dc-call-input") || "",
    ),
    [outputId, setOutputId] = useState(
      localStorage.getItem("dc-call-output") || "",
    ),
    [audioSettingsOpen, setAudioSettingsOpen] = useState(false);
  const [ringCentralCallerIds, setRingCentralCallerIds] = useState<
    RingCentralCallerId[]
  >([]);
  // RingCentral identity is account-bound. Do not persist this in a shared
  // browser key because a second Deep Canvas user may use this same browser.
  const [ringCentralCallerId, setRingCentralCallerId] = useState("");
  const [phoneProvider, setPhoneProvider] = useState<PhoneProvider>(() =>
    (localStorage.getItem("dc-phone-provider") as PhoneProvider) || "aircall",
  );
  const [aircallConnectOpen, setAircallConnectOpen] = useState(false);
  const [aircallCredentials, setAircallCredentials] = useState({ apiId: "", apiToken: "" });
  const [aircallPhoneLoggedIn, setAircallPhoneLoggedIn] = useState(false);
  const [aircallPhoneAuthOpen, setAircallPhoneAuthOpen] = useState(false);
  const [aircallCallActive, setAircallCallActive] = useState(false);
  const [autoStartRequest, setAutoStartRequest] = useState(0);
  const crmLeads = useCrmStore((crm) => crm.leads);
  const crmHydrationStatus = useCrmStore((crm) => crm.hydrationStatus);
  const hydrateCrm = useCrmStore((crm) => crm.hydrate);
  const addCrmLead = useCrmStore((crm) => crm.addLead);
  const flushCrmChanges = useCrmStore((crm) => crm.flushChanges);
  const clientRef = useRef<SignalWire | null>(null),
    callRef = useRef<Call | null>(null),
    ringCentralPhoneRef = useRef<WebPhone | null>(null),
    ringCentralPhoneCallerIdRef = useRef(""),
    ringCentralCallRef = useRef<RingCentralSession | null>(null),
    warmTransferRef = useRef<{ complete(): Promise<void>; cancel(): Promise<void>; newSession: RingCentralSession } | null>(null),
    recordIdRef = useRef(""),
    connectedAtRef = useRef(0),
    audioRef = useRef<HTMLAudioElement>(null),
    terminalHandledRef = useRef(false),
    oauthPopupRef = useRef<Window | null>(null),
    aircallRef = useRef<AircallWorkspace | null>(null),
    powerDialerSessionRef = useRef(""),
    powerDialerResultReportedRef = useRef(false),
    ringbackRef = useRef<{ context: AudioContext; timer: number } | null>(null),
    stateRequestRef = useRef<Promise<CommunicationsState> | null>(null),
    activeAuthUserRef = useRef(currentAuthUserId()),
    phonePanelRef = useRef<HTMLElement | null>(null),
    phoneDragRef = useRef<{ pointerId: number; x: number; y: number } | null>(null);

  const clampPhonePosition = (left: number, top: number) => {
    const rect = phonePanelRef.current?.getBoundingClientRect();
    if (!rect) return { left, top };
    const edge = 8;
    return {
      left: Math.min(Math.max(edge, left), Math.max(edge, window.innerWidth - rect.width - edge)),
      // Keep the draggable header reachable instead of requiring the entire
      // tall phone workspace to remain visible. When the phone is nearly as
      // tall as the viewport, whole-panel clamping makes vertical drag appear
      // completely stuck.
      top: Math.min(Math.max(edge, top), Math.max(edge, window.innerHeight - 56)),
    };
  };

  const startPhoneDrag = (event: ReactPointerEvent<HTMLElement>) => {
    if (fullscreen || event.button !== 0 || (event.target as HTMLElement).closest("button, input, select, textarea, a")) return;
    const rect = phonePanelRef.current?.getBoundingClientRect();
    if (!rect) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    phoneDragRef.current = { pointerId: event.pointerId, x: event.clientX - rect.left, y: event.clientY - rect.top };
    setPhonePosition({ left: rect.left, top: rect.top });
    setPhoneDragOffset({ x: event.clientX - rect.left, y: event.clientY - rect.top });
  };

  const contactsByPhone = useMemo(() => {
    const result = new Map<string, CrmLead>();
    crmLeads.forEach((item) => {
      const digits = phoneDigits(item.phone);
      if (digits && !result.has(digits)) result.set(digits, item);
    });
    return result;
  }, [crmLeads]);
  const visibleContacts = useMemo(() => {
    const query = contactSearch.trim().toLowerCase();
    return crmLeads
      .filter((item) => item.phone.trim())
      .filter((item) =>
        !query || [item.name, item.company, item.email, item.phone]
          .some((value) => value.toLowerCase().includes(query)),
      )
      .slice(0, 100);
  }, [contactSearch, crmLeads]);
  const filteredCalls = useMemo(() => {
    const calls = state?.calls || [];
    if (callFilter === "all") return calls;
    if (callFilter === "missed") {
      return calls.filter((item) => ["failed", "no-answer"].includes(item.status));
    }
    if (callFilter === "voicemail") {
      return calls.filter((item) => item.disposition === "voicemail");
    }
    return calls.filter((item) => item.direction === callFilter);
  }, [callFilter, state?.calls]);

  const stopRingback = () => {
    const active = ringbackRef.current;
    if (!active) return;
    window.clearInterval(active.timer);
    void active.context.close();
    ringbackRef.current = null;
  };
  const startRingback = () => {
    stopRingback();
    const context = new AudioContext();
    const playPulse = () => {
      if (context.state === "suspended") void context.resume();
      const gain = context.createGain();
      gain.gain.value = 0.035;
      gain.connect(context.destination);
      [440, 480].forEach((frequency) => {
        const oscillator = context.createOscillator();
        oscillator.frequency.value = frequency;
        oscillator.connect(gain);
        oscillator.start();
        oscillator.stop(context.currentTime + 1.8);
      });
    };
    playPulse();
    ringbackRef.current = { context, timer: window.setInterval(playPulse, 6000) };
  };

  const refreshState = async () => {
    if (stateRequestRef.current) return stateRequestRef.current;
    const request = webRequest<CommunicationsState>(
      "communications.state",
      {},
      { timeoutMs: 12000 },
    ).then((next) => {
      setState(next);
      return next;
    }).finally(() => {
      stateRequestRef.current = null;
    });
    stateRequestRef.current = request;
    return request;
  };
  const connectRingCentral = async () => {
    setError("");
    // Open the OAuth window directly from the click event. Waiting for the
    // websocket request first causes browsers to classify window.open as an
    // unsolicited popup, which leaves users stuck on the loading placeholder.
    const popup = window.open(
      "about:blank",
      "deepcanvas-ringcentral",
      "popup,width=560,height=760",
    );
    if (!popup) {
      setError("Allow popups, then click Connect RingCentral again.");
      return;
    }
    popup.document.title = "Connecting RingCentral";
    popup.document.body.textContent = "Loading RingCentral authorization…";
    try {
      const result = await webRequest<{ authorizationUrl: string }>(
        "communications.ringcentral.connect",
        {},
        { timeoutMs: 12000 },
      );
      popup.location.replace(result.authorizationUrl);
      oauthPopupRef.current = popup;
      const started = Date.now();
      const timer = window.setInterval(() => {
        if (!popup.closed && Date.now() - started < 120000) return;
        window.clearInterval(timer);
        oauthPopupRef.current = null;
        void refreshState().then((next) => {
          if (next.ringcentral.connected) setStatus("RingCentral connected");
          else if (!error)
            setError(
              "RingCentral authorization did not complete. Please try again.",
            );
        });
      }, 750);
    } catch (e) {
      popup.close();
      setError(
        e instanceof Error
          ? e.message
          : "Could not start RingCentral connection.",
      );
    }
  };
  const disconnectRingCentral = async () => {
    if (
      !window.confirm("Disconnect this RingCentral account from Deep Canvas?")
    )
      return;
    await webRequest(
      "communications.ringcentral.disconnect",
      {},
      { timeoutMs: 12000 },
    );
    await refreshState();
  };
  const connectAircall = async () => {
    setBusy(true);
    setError("");
    try {
      await webRequest("communications.aircall.connect", aircallCredentials, { timeoutMs: 30000 });
      setAircallCredentials({ apiId: "", apiToken: "" });
      setAircallConnectOpen(false);
      setStatus("Aircall connected");
      await refreshState();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Aircall could not be connected.");
    } finally {
      setBusy(false);
    }
  };
  const disconnectAircall = async () => {
    if (!window.confirm("Disconnect this Aircall account from Deep Canvas?")) return;
    await webRequest("communications.aircall.disconnect", {}, { timeoutMs: 12000 });
    await refreshState();
  };
  const refreshTeammates = async () =>
    setTeammates(
      (
        await webRequest<{ teammates: Teammate[] }>(
          "communications.teammates",
          {},
          { timeoutMs: 12000 },
        )
      ).teammates,
    );
  const setPresence = (
    next: "available" | "ringing" | "on-call",
    callId = "",
  ) =>
    webRequest(
      "communications.presence",
      { status: next, callId },
      { timeoutMs: 12000 },
    );
  const loadDevices = async () => {
    const items = await navigator.mediaDevices?.enumerateDevices();
    if (items) {
      const inputs = items.filter((x) => x.kind === "audioinput");
      const outputs = items.filter((x) => x.kind === "audiooutput");
      setAudioInputs(inputs);
      setAudioOutputs(outputs);
      if (inputId && !inputs.some((item) => item.deviceId === inputId)) {
        setInputId("");
        localStorage.removeItem("dc-call-input");
      }
      if (outputId && !outputs.some((item) => item.deviceId === outputId)) {
        setOutputId("");
        localStorage.removeItem("dc-call-output");
      }
    }
  };
  const attachRemote = (call: Call) =>
    call.remoteStream$.subscribe((stream) => {
      if (!audioRef.current) return;
      audioRef.current.srcObject = stream;
      if (outputId && "setSinkId" in audioRef.current)
        void (
          audioRef.current as HTMLAudioElement & {
            setSinkId(id: string): Promise<void>;
          }
        ).setSinkId(outputId);
      void audioRef.current.play();
    });
  const reportPowerResult = (status: "answered" | "no-answer" | "failed") => {
    if (!powerDialerSessionRef.current || powerDialerResultReportedRef.current) return;
    powerDialerResultReportedRef.current = true;
    reportPowerDialerResult({
      sessionId: powerDialerSessionRef.current,
      leadId: lead.id,
      status,
    });
  };
  const handleTerminal = async (next: string) => {
    if (terminalHandledRef.current) return;
    terminalHandledRef.current = true;
    stopRingback();
    const mapped =
      next === "failed"
        ? "failed"
        : connectedAtRef.current
          ? "completed"
          : "no-answer";
    setStatus(
      mapped === "completed"
        ? "Call ended"
        : mapped === "no-answer"
          ? "No answer"
          : "Call failed",
    );
    callRef.current = null;
    ringCentralCallRef.current = null;
    setBusy(false);
    setMuted(false);
    setHeld(false);
    setTransferOpen(false);
    setTransferDestination("");
    setWarmTransferState("idle");
    warmTransferRef.current = null;
    void setPresence("available");
    if (recordIdRef.current)
      await webRequest(
        "communications.call.update",
        { callId: recordIdRef.current, status: mapped },
        { timeoutMs: 12000 },
      ).catch(() => undefined);
    setShowDisposition(Boolean(recordIdRef.current));
    reportPowerResult(mapped === "completed" ? "answered" : mapped);
    void refreshState();
  };
  const monitorCall = (call: Call) => {
    call.status$.subscribe((next) => {
      if (next === "connected") {
        if (powerDialerSessionRef.current) {
          stopRingback();
          setStatus("Answered — keep this call or skip to the next lead");
          setBusy(false);
          void setPresence("on-call", call.id);
          return;
        }
        connectedAtRef.current = Date.now();
        setStatus("Connected");
        void setPresence("on-call", call.id);
      } else if (
        next === "ringing" ||
        next === "trying" ||
        next === "connecting"
      ) {
        setStatus(next === "ringing" ? "Ringing…" : "Connecting…");
        void setPresence("ringing", call.id);
      } else if (TERMINAL.includes(next)) void handleTerminal(next);
    });
    call.errors$.subscribe((item) =>
      setError(item.error.message || "A call error occurred."),
    );
    attachRemote(call);
  };
  const ensureClient = async () => {
    if (clientRef.current) return clientRef.current;
    const credential = await webRequest<BrowserToken>(
      "communications.browser_token",
      {},
      { timeoutMs: 20000 },
    );
    const client = new SignalWire(
      new StaticCredentialProvider({ token: credential.token }),
      { persistSession: true, savePreferences: true },
    );
    clientRef.current = client;
    await client.connect();
    await client.register();
    client.session.incomingCalls$.subscribe((calls: Call[]) => {
      const next = calls.find((item: Call) => !TERMINAL.includes(item.status));
      if (next && next !== callRef.current) {
        setIncomingCall(next);
        setOpen(true);
        setStatus("Incoming teammate transfer");
        void setPresence("ringing", next.id);
      }
    });
    await loadDevices();
    return client;
  };
  const ensureRingCentralPhone = async (callerId: string) => {
    if (ringCentralPhoneRef.current && ringCentralPhoneCallerIdRef.current === callerId) {
      return ringCentralPhoneRef.current;
    }
    if (ringCentralPhoneRef.current) {
      await ringCentralPhoneRef.current.dispose();
      ringCentralPhoneRef.current = null;
      ringCentralPhoneCallerIdRef.current = "";
    }
    // Ask the browser for its current default microphone before creating the
    // SIP phone. This clears stale device selections and produces a useful
    // error when a browser has no usable input device.
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((track) => track.stop());
      await loadDevices();
    } catch (deviceError) {
      const name =
        deviceError instanceof DOMException ? deviceError.name : "";
      if (name === "NotFoundError" || name === "DevicesNotFoundError") {
        throw new Error(
          "No microphone was found. Connect or enable a microphone, then reopen Audio devices and try again.",
        );
      }
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        throw new Error(
          "Microphone access is blocked. Allow microphone access for Deep Canvas in the browser address bar, then try again.",
        );
      }
      throw deviceError;
    }
    const credential = await webRequest<RingCentralCredentials>(
      "communications.ringcentral.webphone",
      { callerId },
      { timeoutMs: 20000 },
    );
    const phone = new WebPhone({ sipInfo: credential.sipInfo });
    try {
      await withTimeout(
        phone.start(),
        15000,
        "RingCentral phone registration timed out. Check your internet connection and try again.",
      );
    } catch (startError) {
      void phone.dispose();
      throw startError;
    }
    ringCentralPhoneRef.current = phone;
    ringCentralPhoneCallerIdRef.current = callerId;
    await loadDevices();
    return phone;
  };
  const refreshRingCentralCallerIds = async () => {
    const result = await webRequest<{
      callerIds: RingCentralCallerId[];
      defaultCallerId: string;
    }>("communications.ringcentral.caller_ids", {}, { timeoutMs: 12000 });
    setRingCentralCallerIds(result.callerIds || []);
    const selected = result.callerIds?.some(
      (item) => item.phoneNumber === ringCentralCallerId,
    )
      ? ringCentralCallerId
      : result.defaultCallerId || result.callerIds?.[0]?.phoneNumber || "";
    setRingCentralCallerId(selected);
    return selected;
  };
  const monitorRingCentralCall = (call: RingCentralSession) => {
    if (powerDialerSessionRef.current) startRingback();
    call.on("ringing", () => {
      setStatus("Ringing…");
      setBusy(false);
      void setPresence("ringing", call.callId);
      if (recordIdRef.current)
        void webRequest(
          "communications.call.update",
          {
            callId: recordIdRef.current,
            status: "ringing",
            providerCallId: call.callId,
          },
          { timeoutMs: 12000 },
        );
    });
    call.on("answered", () => {
      if (powerDialerSessionRef.current) {
        stopRingback();
        setStatus("Answered — keep this call or skip to the next lead");
        setBusy(false);
        void setPresence("on-call", call.callId);
        return;
      }
      connectedAtRef.current = Date.now();
      setStatus("Connected");
      setBusy(false);
      void setPresence("on-call", call.callId);
      if (recordIdRef.current)
        void webRequest(
          "communications.call.update",
          {
            callId: recordIdRef.current,
            status: "connected",
            providerCallId: call.callId,
          },
          { timeoutMs: 12000 },
        );
    });
    call.on("failed", (reason) => {
      setError(reason || "RingCentral rejected the call.");
      void handleTerminal("failed");
    });
    call.on("disposed", () => void handleTerminal("disconnected"));
  };

  useEffect(() => {
    const movePhone = (event: PointerEvent) => {
      const drag = phoneDragRef.current;
      if (!drag || event.pointerId !== drag.pointerId || fullscreen) return;
      event.preventDefault();
      setPhonePosition(clampPhonePosition(event.clientX - drag.x, event.clientY - drag.y));
    };
    const cancelPhoneDrag = () => {
      phoneDragRef.current = null;
      setPhoneDragOffset(null);
    };
    const stopPhoneDrag = (event: PointerEvent) => {
      const drag = phoneDragRef.current;
      if (drag && event.pointerId !== drag.pointerId) return;
      cancelPhoneDrag();
    };
    window.addEventListener("pointermove", movePhone, { passive: false });
    window.addEventListener("pointerup", stopPhoneDrag);
    window.addEventListener("pointercancel", stopPhoneDrag);
    window.addEventListener("blur", cancelPhoneDrag);
    return () => {
      window.removeEventListener("pointermove", movePhone);
      window.removeEventListener("pointerup", stopPhoneDrag);
      window.removeEventListener("pointercancel", stopPhoneDrag);
      window.removeEventListener("blur", cancelPhoneDrag);
    };
  }, [fullscreen]);

  useEffect(() => {
    if (!open || fullscreen || !phonePosition) return;
    const keepPhoneInViewport = () => {
      const rect = phonePanelRef.current?.getBoundingClientRect();
      if (!rect) return;
      const edge = 8;
      setPhonePosition((current) => current ? {
        left: Math.min(Math.max(edge, current.left), Math.max(edge, window.innerWidth - rect.width - edge)),
        top: Math.min(Math.max(edge, current.top), Math.max(edge, window.innerHeight - 56)),
      } : current);
    };
    window.addEventListener("resize", keepPhoneInViewport);
    return () => window.removeEventListener("resize", keepPhoneInViewport);
  }, [fullscreen, open, phonePosition]);

  useEffect(() => {
    const handle = (event: Event) => {
      const d = (event as CustomEvent<DialRequestDetail>).detail;
      setNumber(normalizePhone(d.phone));
      setLead(d.lead ?? { id: d.leadId, name: d.leadName });
      powerDialerSessionRef.current = d.powerDialerSessionId || "";
      powerDialerResultReportedRef.current = false;
      setOpen(true);
      if (d.autoStart) {
        setAutoStartRequest((request) => request + 1);
      } else {
        // A regular CRM Call click only prepares the dialer. The user must
        // press Call inside the phone panel before any outbound call starts.
        setAutoStartRequest(0);
        setStatus("Ready to call");
        setBusy(false);
      }
    };
    window.addEventListener(DIAL_REQUEST_EVENT, handle);
    return () => window.removeEventListener(DIAL_REQUEST_EVENT, handle);
  }, []);
  useEffect(() => {
    const handleStop = (event: Event) => {
      const sessionId = (event as CustomEvent<{ sessionId?: string }>).detail?.sessionId || "";
      if (!sessionId || sessionId !== powerDialerSessionRef.current) return;
      powerDialerSessionRef.current = "";
      powerDialerResultReportedRef.current = true;
      stopRingback();
      setStatus(callRef.current || ringCentralCallRef.current || aircallCallActive
        ? "Queue stopped — current call remains connected"
        : "Queue stopped");
    };
    window.addEventListener(POWER_DIALER_STOP_EVENT, handleStop);
    return () => window.removeEventListener(POWER_DIALER_STOP_EVENT, handleStop);
  }, [aircallCallActive]);
  useEffect(() => {
    const handle = (event: MessageEvent) => {
      if (
        event.data?.type !== "deepcanvas:ringcentral" ||
        event.source !== oauthPopupRef.current
      )
        return;
      if (event.data.ok) {
        setStatus("RingCentral connected");
        setError("");
        void refreshState();
      } else
        setError(
          String(
            event.data.message || "RingCentral connection was not completed.",
          ),
        );
    };
    window.addEventListener("message", handle);
    return () => window.removeEventListener("message", handle);
  }, []);
  useEffect(() => {
    if (state || disabled) return;
    let cancelled = false;
    let retryTimer = 0;
    const load = async () => {
      try {
        await refreshState();
        if (!cancelled) {
          setError((current) => current === "Calling service is reconnecting. Retrying automatically…" ? "" : current);
          void refreshTeammates();
        }
      } catch {
        if (!cancelled) {
          setError("Calling service is reconnecting. Retrying automatically…");
          retryTimer = window.setTimeout(load, 3000);
        }
      }
    };
    void load();
    return () => {
      cancelled = true;
      window.clearTimeout(retryTimer);
    };
  }, [disabled, state]);
  useEffect(() => {
    if (!open || crmHydrationStatus !== "idle") return;
    void hydrateCrm();
  }, [crmHydrationStatus, hydrateCrm, open]);
  useEffect(() => {
    if (!open || !navigator.mediaDevices?.getUserMedia) {
      setMicLevel(0);
      return;
    }
    let cancelled = false;
    let frame = 0;
    let stream: MediaStream | null = null;
    let context: AudioContext | null = null;
    void navigator.mediaDevices.getUserMedia({
      audio: {
        ...(inputId ? { deviceId: { exact: inputId } } : {}),
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    }).then((nextStream) => {
      if (cancelled) {
        nextStream.getTracks().forEach((track) => track.stop());
        return;
      }
      stream = nextStream;
      context = new AudioContext();
      const analyser = context.createAnalyser();
      analyser.fftSize = 256;
      context.createMediaStreamSource(nextStream).connect(analyser);
      const samples = new Uint8Array(analyser.frequencyBinCount);
      const measure = () => {
        analyser.getByteFrequencyData(samples);
        const average = samples.reduce((total, value) => total + value, 0) / samples.length;
        setMicLevel(Math.min(8, Math.round(average / 12)));
        frame = window.requestAnimationFrame(measure);
      };
      measure();
      void loadDevices();
    }).catch(() => {
      setMicLevel(0);
      void loadDevices();
    });
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(frame);
      stream?.getTracks().forEach((track) => track.stop());
      void context?.close();
      setMicLevel(0);
    };
  }, [inputId, open]);
  useEffect(() => {
    localStorage.setItem("dc-phone-provider", phoneProvider);
  }, [phoneProvider]);
  useEffect(() => {
    if (!state) return;

    // The provider preference is stored by the browser, but provider
    // connections belong to the signed-in Deep Canvas user. A shared browser
    // can therefore carry another user's Aircall/RingCentral choice across a
    // logout. When exactly one external provider is connected for the current
    // user, select that provider instead of presenting a false disconnected
    // state.
    if (
      state.ringcentral.connected &&
      !state.aircall.connected &&
      phoneProvider === "aircall"
    ) {
      setPhoneProvider("ringcentral");
    } else if (
      state.aircall.connected &&
      !state.ringcentral.connected &&
      phoneProvider === "ringcentral"
    ) {
      setPhoneProvider("aircall");
    }
  }, [phoneProvider, state]);
  useEffect(() => {
    if (aircallRef.current) return;
    const workspace = new AircallWorkspace({
      domToLoadWorkspace: "#deepcanvas-aircall-runtime",
      size: "auto",
      debug: false,
      onLogin: () => {
        setAircallPhoneLoggedIn(true);
        setAircallPhoneAuthOpen(false);
        setStatus("Aircall ready");
      },
      onLogout: () => {
        setAircallPhoneLoggedIn(false);
        setStatus("Authorize Aircall Phone");
      },
    });
    workspace.on("outgoing_call", (payload: AircallEventPayload) => {
      setAircallCallActive(true);
      setBusy(false);
      setStatus("Ringing…");
      void setPresence("ringing", String(payload.call_id || ""));
      if (recordIdRef.current) void webRequest("communications.call.update", {
        callId: recordIdRef.current, status: "ringing", providerCallId: String(payload.call_id || ""),
      });
    });
    workspace.on("outgoing_answered", (payload: AircallEventPayload) => {
      if (powerDialerSessionRef.current) {
        stopRingback();
        setStatus("Answered — keep this call or skip to the next lead");
        setBusy(false);
        void setPresence("on-call", String(payload.call_id || recordIdRef.current || ""));
        return;
      }
      connectedAtRef.current = Date.now();
      setStatus("Connected");
      if (recordIdRef.current) void webRequest("communications.call.update", { callId: recordIdRef.current, status: "connected" });
    });
    workspace.on("call_ended", () => {
      setAircallCallActive(false);
      void handleTerminal("disconnected");
    });
    workspace.isLoggedIn(setAircallPhoneLoggedIn);
    aircallRef.current = workspace;
  }, []);
  useEffect(() => {
    // Connection metadata refreshes during normal operation. Never tear down
    // an active SIP call for those refreshes; cleanup is only valid when the
    // authenticated Deep Canvas account actually changes.
    const authUserId = currentAuthUserId();
    if (activeAuthUserRef.current !== authUserId) {
      void warmTransferRef.current?.cancel().catch(() => undefined);
      warmTransferRef.current = null;
      void ringCentralCallRef.current?.hangup();
      void ringCentralPhoneRef.current?.dispose();
      ringCentralCallRef.current = null;
      ringCentralPhoneRef.current = null;
      ringCentralPhoneCallerIdRef.current = "";
      setRingCentralCallerIds([]);
      setRingCentralCallerId("");
      activeAuthUserRef.current = authUserId;
    }
    if (!state?.ringcentral?.connected) return;
    void refreshRingCentralCallerIds().catch((e) =>
      setError(
        e instanceof Error
          ? e.message
          : "Could not load RingCentral caller IDs.",
      ),
    );
  }, [
    state?.ringcentral?.connected,
    state?.ringcentral?.extensionId,
  ]);
  useEffect(() => {
    const timer = window.setInterval(() => {
      void refreshTeammates();
      const c = callRef.current,
        r = ringCentralCallRef.current;
      void setPresence(
        c
          ? c.status === "connected"
            ? "on-call"
            : "ringing"
          : r
            ? r.state === "answered"
              ? "on-call"
              : "ringing"
            : "available",
        c?.id || r?.callId || "",
      );
    }, 15000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    if (status !== "Connected") return;
    const timer = window.setInterval(
      () =>
        setElapsed(Math.floor((Date.now() - connectedAtRef.current) / 1000)),
      1000,
    );
    return () => window.clearInterval(timer);
  }, [status]);
  useEffect(
    () => () => {
      stopRingback();
      void callRef.current?.hangup();
      void ringCentralCallRef.current?.hangup();
      void ringCentralPhoneRef.current?.dispose();
      void setPresence("available");
      clientRef.current?.destroy();
    },
    [],
  );

  const placeCall = async () => {
    setError("");
    if (callRef.current || ringCentralCallRef.current || aircallCallActive) {
      setStatus("Current call is still active");
      setError("End the current call before starting another.");
      return;
    }
    setBusy(true);
    setShowDisposition(false);
    setElapsed(0);
    connectedAtRef.current = 0;
    terminalHandledRef.current = false;
    try {
      const provider = phoneProvider === "ringcentral" && !state?.ringcentral.connected
        ? "ringcentral"
        : phoneProvider;
      if (provider === "aircall" && !aircallPhoneLoggedIn) {
        setAircallPhoneAuthOpen(true);
        throw new Error("Authorize Aircall Phone, then press Call again.");
      }
      const callerId =
        provider === "ringcentral" && !ringCentralCallerId
          ? await refreshRingCentralCallerIds()
          : ringCentralCallerId;
      const started = await webRequest<StartedCall>(
        "communications.call.start",
        {
          toNumber: normalizePhone(number),
          leadId: lead.id || "",
          leadName: lead.name || "",
          provider,
          callerId: provider === "ringcentral" ? callerId : "",
        },
        { timeoutMs: 20000 },
      );
      // The server has now accepted and recorded the call attempt. Update the
      // open CRM immediately; the same rule is enforced durably server-side.
      window.dispatchEvent(new CustomEvent("deepcanvas:crm-lead-called", {
        detail: { leadId: lead.id || "", contactedAt: new Date().toISOString() },
      }));
      setRecordId(started.callId);
      recordIdRef.current = started.callId;
      setNumber(started.toNumber);
      if (started.mode === "aircall-browser") {
        const workspace = aircallRef.current;
        if (!workspace || !aircallPhoneLoggedIn) {
          setAircallPhoneAuthOpen(true);
          throw new Error("Authorize Aircall Phone, then press Call again.");
        }
        setStatus("Starting Aircall…");
        await new Promise<void>((resolve, reject) => workspace.send(
          "dial_number", { phone_number: started.toNumber },
          (success, detail) => success ? resolve() : reject(new Error(`Aircall could not start the call${detail ? `: ${JSON.stringify(detail)}` : "."}`)),
        ));
        return;
      }
      if (started.mode === "ringcentral-browser") {
        setStatus("Connecting securely…");
        const phone = await ensureRingCentralPhone(started.callerId);
        const outboundTimer = window.setTimeout(() => {
          if (ringCentralCallRef.current) return;
          setError("RingCentral did not start the call. Please try again.");
          setStatus("Call failed");
          setBusy(false);
          if (recordIdRef.current) {
            void webRequest("communications.call.update", {
              callId: recordIdRef.current,
              status: "failed",
            });
          }
        }, 15000);
        phone.once("outboundCall", (rawSession) => {
          window.clearTimeout(outboundTimer);
          const session = rawSession as RingCentralSession;
          ringCentralCallRef.current = session;
          monitorRingCentralCall(session);
        });
        void phone
          .call(
            started.toNumber.replace(/\D/g, ""),
            started.callerId.replace(/\D/g, ""),
          )
          .catch((callError: unknown) => {
            window.clearTimeout(outboundTimer);
            setError(
              callError instanceof Error
                ? callError.message
                : "RingCentral rejected the call.",
            );
            void handleTerminal("failed");
          });
        return;
      }
      if (false) {
        setStatus("RingCentral is connecting your phone to this lead…");
        setBusy(false);
        setShowDisposition(true);
        void refreshState();
        return;
      }
      setStatus("Connecting securely…");
      const client = await ensureClient();
      const call = await client.dial(started.toNumber, {
        audio: true,
        video: false,
        receiveAudio: true,
        stereo: false,
        inputAudioDeviceConstraints: {
          ...(inputId ? { deviceId: { exact: inputId } } : {}),
          echoCancellation: { ideal: true },
          noiseSuppression: { ideal: true },
          autoGainControl: { ideal: true },
          channelCount: { ideal: 1 },
          sampleRate: { ideal: 48000 },
        },
      });
      callRef.current = call;
      await webRequest(
        "communications.call.update",
        { callId: started.callId, status: "ringing", providerCallId: call.id },
        { timeoutMs: 12000 },
      );
      monitorCall(call);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "The call could not be started.",
      );
      setStatus("Call failed");
      setBusy(false);
      if (recordIdRef.current)
        void webRequest("communications.call.update", {
          callId: recordIdRef.current,
          status: "failed",
        });
      setShowDisposition(Boolean(recordIdRef.current));
      reportPowerResult("failed");
    }
  };
  useEffect(() => {
    if (!autoStartRequest) return;
    // Consume this request once. It must never leak into a later normal Call
    // click or replay after the panel/component is refreshed.
    setAutoStartRequest(0);
    void placeCall();
  }, [autoStartRequest]);
  const answerIncoming = () => {
    if (!incomingCall) return;
    const call = incomingCall;
    setIncomingCall(null);
    callRef.current = call;
    terminalHandledRef.current = false;
    call.answer({
      audio: true,
      video: false,
      receiveAudio: true,
      inputAudioDeviceConstraints: {
        ...(inputId ? { deviceId: { exact: inputId } } : {}),
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
      },
    });
    monitorCall(call);
  };
  const rejectIncoming = () => {
    incomingCall?.reject();
    setIncomingCall(null);
    setStatus("Ready");
    void setPresence("available");
  };
  const hangup = async () => {
    setStatus("Ending call…");
    stopRingback();
    const call = callRef.current;
    const ringCentralCall = ringCentralCallRef.current;
    if (warmTransferRef.current) {
      await warmTransferRef.current.cancel().catch(() => undefined);
      warmTransferRef.current = null;
      setWarmTransferState("idle");
    }
    if (ringCentralCall) await ringCentralCall.hangup();
    else await call?.hangup();
    // Give the provider time to release its media/session before CRM is told
    // to advance. This prevents the next call from overlapping the old one.
    await new Promise((resolve) => window.setTimeout(resolve, 600));
    if ((call || ringCentralCall) && !terminalHandledRef.current) await handleTerminal("disconnected");
  };
  const toggleMute = async () => {
    const ringCentralCall = ringCentralCallRef.current;
    if (ringCentralCall) {
      if (muted) ringCentralCall.unmute();
      else ringCentralCall.mute();
      setMuted(!muted);
      return;
    }
    const self = callRef.current?.self;
    if (!self) return;
    if (muted) await self.unmute();
    else await self.mute();
    setMuted(!muted);
  };
  const confirmPowerDialerAnswer = () => {
    stopRingback();
    connectedAtRef.current = Date.now();
    setStatus("Connected");
    const activeCallId = ringCentralCallRef.current?.callId || callRef.current?.id || recordIdRef.current;
    if (activeCallId) void setPresence("on-call", activeCallId);
    reportPowerResult("answered");
  };
  const skipPowerDialerCall = async () => {
    setError("");
    if (aircallCallActive && !callRef.current && !ringCentralCallRef.current) {
      const workspace = aircallRef.current;
      if (!workspace) return;
      setStatus("Ending call before next lead…");
      await new Promise<void>((resolve, reject) => workspace.send(
        "hangup",
        {},
        (success, detail) => success ? resolve() : reject(new Error(
          `Aircall could not end the call${detail ? `: ${JSON.stringify(detail)}` : "."}`,
        )),
      )).catch((error) => {
        setError(error instanceof Error ? error.message : "End the Aircall call before continuing.");
      });
      return;
    }
    await hangup();
  };
  const toggleHold = async () => {
    const ringCentralCall = ringCentralCallRef.current;
    if (!ringCentralCall) return;
    setError("");
    try {
      if (held) await ringCentralCall.unhold();
      else await ringCentralCall.hold();
      setHeld(!held);
      setStatus(held ? "Connected" : "On hold");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not change hold status.");
    }
  };
  const pressKey = async (key: string) =>
    ringCentralCallRef.current
      ? ringCentralCallRef.current.sendDtmf(key)
      : callRef.current
        ? callRef.current
            .sendDigits(key)
            .catch(() => setError("Could not send keypad tone."))
        : setNumber((x) => `${x}${key}`);
  const transferCall = async (person: Teammate) => {
    const call = callRef.current;
    const ringCentralCall = ringCentralCallRef.current;
    const destination = ringCentralCall ? person.ringCentralDestination : person.destination;
    if ((!call && !ringCentralCall) || !destination || person.callPresence.status !== "available") return;
    setTransferring(person.id);
    setError("");
    try {
      if (ringCentralCall) await ringCentralCall.transfer(destination);
      else await call?.transfer({ destination });
      setStatus(`Transferred to ${person.displayName}`);
      setTransferOpen(false);
      await handleTerminal("disconnected");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Call transfer failed.");
    } finally {
      setTransferring("");
    }
  };
  const normalizedTransferDestination = () => {
    const raw = transferDestination.trim();
    if (/^\d{2,6}$/.test(raw)) return raw;
    const phone = normalizePhone(raw);
    return /^\+1[2-9]\d{9}$/.test(phone) ? phone : "";
  };
  const blindTransfer = async () => {
    const call = ringCentralCallRef.current;
    const destination = normalizedTransferDestination();
    if (!call || !destination) {
      setError("Enter a valid RingCentral extension or US/Canadian phone number.");
      return;
    }
    setTransferring("custom");
    setError("");
    try {
      await call.transfer(destination);
      setStatus(`Transferred to ${formatPhone(destination)}`);
      setTransferOpen(false);
      await handleTerminal("disconnected");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Call transfer failed.");
    } finally {
      setTransferring("");
    }
  };
  const startWarmTransfer = async () => {
    const call = ringCentralCallRef.current;
    const destination = normalizedTransferDestination();
    if (!call || !destination) {
      setError("Enter a valid RingCentral extension or US/Canadian phone number.");
      return;
    }
    setTransferring("warm");
    setWarmTransferState("calling");
    setError("");
    try {
      const consultation = await call.warmTransfer(destination, { callerId: ringCentralCallerId, timeout: 15000 });
      warmTransferRef.current = consultation;
      setHeld(true);
      setStatus(`Calling ${formatPhone(destination)} for a warm transfer…`);
      consultation.newSession.on("answered", () => {
        setWarmTransferState("connected");
        setStatus(`Consulting with ${formatPhone(destination)} — complete or cancel transfer`);
      });
      consultation.newSession.on("failed", (reason) => {
        setError(reason || "The transfer destination did not answer.");
        void consultation.cancel().catch(() => undefined);
        warmTransferRef.current = null;
        setHeld(false);
        setWarmTransferState("idle");
        setStatus("Connected");
      });
    } catch (e) {
      setWarmTransferState("idle");
      setHeld(false);
      setError(e instanceof Error ? e.message : "Warm transfer could not be started.");
    } finally {
      setTransferring("");
    }
  };
  const completeWarmTransfer = async () => {
    if (!warmTransferRef.current || warmTransferState !== "connected") return;
    setTransferring("complete");
    try {
      await warmTransferRef.current.complete();
      warmTransferRef.current = null;
      setStatus(`Warm transfer completed to ${formatPhone(transferDestination)}`);
      setTransferOpen(false);
      await handleTerminal("disconnected");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Warm transfer could not be completed.");
    } finally {
      setTransferring("");
    }
  };
  const cancelWarmTransfer = async () => {
    if (!warmTransferRef.current) return;
    setTransferring("cancel");
    try {
      await warmTransferRef.current.cancel();
      warmTransferRef.current = null;
      setWarmTransferState("idle");
      setHeld(false);
      setStatus("Connected");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Warm transfer could not be canceled.");
    } finally {
      setTransferring("");
    }
  };
  const changeInput = (id: string) => {
    setInputId(id);
    localStorage.setItem("dc-call-input", id);
    clientRef.current?.selectAudioInputDevice(
      audioInputs.find((x) => x.deviceId === id) || null,
    );
  };
  const changeOutput = async (id: string) => {
    setOutputId(id);
    localStorage.setItem("dc-call-output", id);
    clientRef.current?.selectAudioOutputDevice(
      audioOutputs.find((x) => x.deviceId === id) || null,
    );
    if (audioRef.current && id && "setSinkId" in audioRef.current)
      await (
        audioRef.current as HTMLAudioElement & {
          setSinkId(value: string): Promise<void>;
        }
      ).setSinkId(id);
  };
  const saveDisposition = async () => {
    if (!recordId) return;
    setBusy(true);
    try {
      await webRequest(
        "communications.call.disposition",
        { callId: recordId, disposition, notes },
        { timeoutMs: 12000 },
      );
      setShowDisposition(false);
      setNotes("");
      setRecordId("");
      recordIdRef.current = "";
      setStatus("Ready");
      await refreshState();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save call outcome.");
    } finally {
      setBusy(false);
    }
  };
  const selectContact = (item: CrmLead) => {
    setNumber(normalizePhone(item.phone));
    setLead({
      id: item.id,
      name: item.name,
      leadName: item.leadName,
      company: item.company,
      email: item.email,
      phone: item.phone,
      source: item.source,
      stage: item.stage,
    });
    setActiveView("keypad");
    setStatus("Ready to call");
    setError("");
  };
  const saveNewContact = async () => {
    const name = newContactName.trim();
    const phone = normalizePhone(number);
    if (!name || phone.length < 12) return;
    setBusy(true);
    setError("");
    try {
      const created = addCrmLead({ name, phone, email: newContactEmail.trim() });
      if (!created) {
        throw new Error("This contact already exists in the CRM or could not be created.");
      }
      const saved = await flushCrmChanges();
      if (!saved) throw new Error("The contact could not be saved to the shared CRM.");
      selectContact(created);
      setAddContactOpen(false);
      setNewContactName("");
      setNewContactEmail("");
      setStatus("Contact saved to CRM");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "The contact could not be saved.");
    } finally {
      setBusy(false);
    }
  };
  const callDisplay = (item: CallRecord) => {
    const callNumber = item.direction === "inbound" ? item.fromNumber : item.toNumber;
    const contact = contactsByPhone.get(phoneDigits(callNumber));
    return {
      name: item.leadName || contact?.name || formatPhone(callNumber),
      number: callNumber,
    };
  };
  const isMissedCall = (item: CallRecord) => ["failed", "no-answer"].includes(item.status);
  const callRows = (items: CallRecord[]) => (
    <div className="dc-phone__call-list">
      {items.map((item) => {
        const display = callDisplay(item);
        const missed = isMissedCall(item);
        const DirectionIcon = missed
          ? PhoneMissed
          : item.direction === "inbound"
            ? PhoneIncoming
            : PhoneOutgoing;
        return (
          <div className="dc-phone__call-row" key={item.id}>
            <button
              type="button"
              className="dc-phone__call-main"
              onClick={() => {
                const contact = contactsByPhone.get(phoneDigits(display.number));
                if (contact) selectContact(contact);
                else {
                  setNumber(display.number);
                  setLead({ name: item.leadName || undefined });
                  setActiveView("keypad");
                }
              }}
            >
              <span className="dc-phone__avatar">{initials(display.name)}</span>
              <span className="dc-phone__call-copy">
                <strong>{display.name}</strong>
                <small className={missed ? "is-missed" : ""}>
                  <DirectionIcon size={15} />
                  {missed ? "Missed" : item.direction === "inbound" ? "Inbound" : "Outbound"}
                  <span>·</span>
                  {formatPhone(display.number)}
                </small>
              </span>
              <span className="dc-phone__call-time">{formatCallTime(item.startedAt)}</span>
              {item.durationSeconds > 0 ? (
                <span className="dc-phone__duration">{formatDuration(item.durationSeconds)}</span>
              ) : null}
            </button>
            <button
              type="button"
              className="dc-phone__more"
              aria-label={`Copy phone number for ${display.name}`}
              title="Copy phone number"
              onClick={() => {
                void navigator.clipboard.writeText(display.number).then(
                  () => setStatus("Phone number copied"),
                  () => setError("The phone number could not be copied."),
                );
              }}
            >
              <MoreHorizontal size={19} />
            </button>
          </div>
        );
      })}
    </div>
  );
  const close = () => {
    if (callRef.current || ringCentralCallRef.current || incomingCall || aircallCallActive) return;
    setOpen(false);
    setLead({});
    setError("");
    setFullscreen(false);
    setPhonePosition(null);
    setPhoneDragOffset(null);
    phoneDragRef.current = null;
    setSettingsOpen(false);
    setAddContactOpen(false);
  };

  const phonePanel = open ? (
    <div className="dc-phone__backdrop" role="presentation">
      <aside
        ref={phonePanelRef}
        className={`dc-phone ${fullscreen ? "is-fullscreen" : ""} ${phonePosition && !fullscreen ? "is-positioned" : ""} ${phoneDragOffset ? "is-dragging" : ""}`}
        role="dialog"
        aria-label="Deep Canvas Phone"
        style={phonePosition && !fullscreen ? { left: phonePosition.left, top: phonePosition.top } : undefined}
      >
        <header
          className="dc-phone__header"
          title={fullscreen ? undefined : "Drag to move phone"}
          onPointerDown={fullscreen ? undefined : startPhoneDrag}
        >
          <span className="dc-phone__brand-icon"><Phone size={30} /></span>
          <div><strong>Deep Canvas Phone</strong><span>Place a call, manage lines, and view recent activity.</span></div>
          <button type="button" onClick={() => { setFullscreen((value) => !value); setPhonePosition(null); setPhoneDragOffset(null); phoneDragRef.current = null; }} aria-label={fullscreen ? "Exit full screen" : "Full screen"}>{fullscreen ? <Minimize2 /> : <Maximize2 />}</button>
          <button type="button" onClick={close} disabled={Boolean(callRef.current || ringCentralCallRef.current || incomingCall || aircallCallActive)} aria-label="Close phone"><X /></button>
        </header>
        <audio ref={audioRef} autoPlay playsInline />

        <section className="dc-phone__connection-bar">
          <span className={`dc-phone__connected ${providerCanCall(phoneProvider, state) ? "is-connected" : ""}`}><i /> {providerCanCall(phoneProvider, state) ? "Connected" : "Not connected"}</span>
          <strong>{phoneProvider === "ringcentral" ? "RingCentral" : phoneProvider === "aircall" ? "Aircall" : "Deep Canvas Phone"}</strong>
          <span className="dc-phone__divider" />
          <b>{phoneProvider === "ringcentral" ? "Company Line: " : "Calling line: "}{formatPhone(ringCentralCallerId || state?.ringcentral?.phoneNumber || state?.aircall?.phoneNumber || state?.callerId || "Loading…")}</b>
          <button type="button" className="dc-phone__settings-link" onClick={() => setSettingsOpen((value) => !value)}><Settings size={20} /> Settings</button>
        </section>

        {incomingCall ? (
          <section className="dc-dialer__incoming dc-phone__incoming"><PhoneCall /><div><strong>Incoming transfer</strong><span>{incomingCall.fromName || "A teammate is transferring a call"}</span></div><button type="button" onClick={answerIncoming}><Check /> Accept</button><button type="button" className="is-reject" onClick={rejectIncoming}><X /> Decline</button></section>
        ) : null}

        <section className="dc-phone__configuration">
          <label><span>Phone provider</span><select value={phoneProvider} onChange={(event) => setPhoneProvider(event.target.value as PhoneProvider)} disabled={busy}><option value="ringcentral">RingCentral</option><option value="aircall">Aircall</option><option value="signalwire">Deep Canvas Phone</option></select></label>
          <div className={`dc-phone__provider-status ${providerCanCall(phoneProvider, state) ? "is-connected" : ""}`}><Check size={24} /><span>{providerCanCall(phoneProvider, state) ? "Connected" : "Setup required"}</span></div>
          <label><span>Calling from</span>{phoneProvider === "ringcentral" && state?.ringcentral?.connected && ringCentralCallerIds.length ? <select aria-label="Outbound caller ID" value={ringCentralCallerId} onChange={(event) => setRingCentralCallerId(event.target.value)}>{ringCentralCallerIds.map((item) => <option key={item.phoneNumber} value={item.phoneNumber}>{item.label} · {formatPhone(item.phoneNumber)}</option>)}</select> : <div className="dc-phone__line-static"><Phone size={18} /> {formatPhone(state?.aircall?.phoneNumber || state?.callerId || "No line selected")}</div>}</label>
        </section>

        {settingsOpen ? (
          <section className="dc-phone__settings-panel">
            <div><strong>Connection settings</strong><small>Provider authorizations are personal; managed company lines remain controlled by the workspace.</small></div>
            {phoneProvider === "aircall" && state?.aircall?.connected && !aircallPhoneLoggedIn ? <button type="button" onClick={() => setAircallPhoneAuthOpen(true)}>Authorize phone</button> : phoneProvider === "aircall" && state?.aircall?.connected ? <button type="button" onClick={() => void disconnectAircall()}>Disconnect Aircall</button> : phoneProvider === "aircall" ? <button type="button" onClick={() => setAircallConnectOpen(true)}>Connect Aircall</button> : phoneProvider === "ringcentral" && state?.ringcentral?.managed ? <button type="button" disabled={!state.ringcentralConfigured} onClick={() => void connectRingCentral()}>{state.ringcentral.personalConnected ? "Reconnect my line" : "Connect my line"}</button> : phoneProvider === "ringcentral" && state?.ringcentral?.connected ? <button type="button" onClick={() => void disconnectRingCentral()}>Disconnect RingCentral</button> : phoneProvider === "ringcentral" ? <button type="button" disabled={!state?.ringcentralConfigured} onClick={() => void connectRingCentral()}>Connect RingCentral</button> : null}
          </section>
        ) : null}
        {aircallConnectOpen ? <section className="dc-dialer__aircall-connect dc-phone__aircall-connect"><strong>Connect Aircall</strong><small>In Aircall Dashboard, open Integrations &amp; API → API keys and create an API ID and token.</small><input value={aircallCredentials.apiId} onChange={(event) => setAircallCredentials((current) => ({ ...current, apiId: event.target.value }))} placeholder="Aircall API ID" autoComplete="off" /><input type="password" value={aircallCredentials.apiToken} onChange={(event) => setAircallCredentials((current) => ({ ...current, apiToken: event.target.value }))} placeholder="Aircall API token" autoComplete="new-password" /><div><button type="button" onClick={() => setAircallConnectOpen(false)}>Cancel</button><button type="button" disabled={busy || !aircallCredentials.apiId || !aircallCredentials.apiToken} onClick={() => void connectAircall()}>Connect</button></div></section> : null}

        <div className="dc-phone__body">
          <main className="dc-phone__workspace">
            {activeView === "keypad" ? (
              <>
                <div className="dc-phone__number"><input value={number} onChange={(event) => { setNumber(event.target.value); setLead({}); }} disabled={Boolean(callRef.current || ringCentralCallRef.current)} placeholder="Enter phone number" aria-label="Phone number" /><button type="button" onClick={() => setAddContactOpen((value) => !value)} disabled={!number || crmHydrationStatus === "loading"} aria-label="Add number to CRM"><UserPlus /></button>{number ? <button type="button" className="dc-phone__delete" onClick={() => setNumber((value) => value.slice(0, -1))} disabled={Boolean(callRef.current || ringCentralCallRef.current)} aria-label="Delete digit"><Delete /></button> : null}</div>
                {addContactOpen ? <div className="dc-phone__add-contact"><input value={newContactName} onChange={(event) => setNewContactName(event.target.value)} placeholder="Contact name" /><input value={newContactEmail} onChange={(event) => setNewContactEmail(event.target.value)} placeholder="Email (optional)" /><button type="button" onClick={() => void saveNewContact()} disabled={busy || !newContactName.trim() || normalizePhone(number).length < 12}>Save to CRM</button></div> : null}
                <div className={`dc-dialer__status ${error ? "is-error" : ""}`}><span>{error || status}</span>{connectedAtRef.current ? <strong>{formatDuration(elapsed)}</strong> : null}</div>
                {powerDialerSessionRef.current && (callRef.current || ringCentralCallRef.current || aircallCallActive) && !powerDialerResultReportedRef.current ? <div className="dc-dialer__power-actions"><button type="button" className="is-answered" onClick={confirmPowerDialerAnswer}><Check size={16} /> Keep call / stop queue</button><button type="button" onClick={() => void skipPowerDialerCall()}><PhoneOff size={16} /> Skip / end and next</button></div> : null}
                <div className="dc-phone__keypad">{KEYS.map((key) => <button type="button" key={key} onClick={() => void pressKey(key)}><strong>{key}</strong>{KEY_LETTERS[key] ? <small>{KEY_LETTERS[key]}</small> : null}</button>)}</div>
                <div className={`dc-phone__controls ${callRef.current || ringCentralCallRef.current ? "is-active-call" : ""}`}>{callRef.current || ringCentralCallRef.current ? <><button type="button" className={muted ? "is-active" : ""} onClick={() => void toggleMute()}>{muted ? <MicOff /> : <Mic />}<span>{muted ? "Unmute" : "Mute"}</span></button>{ringCentralCallRef.current ? <button type="button" className={held ? "is-active" : ""} onClick={() => void toggleHold()}>{held ? <Play /> : <Pause />}<span>{held ? "Resume" : "Hold"}</span></button> : null}<button type="button" onClick={() => setTransferOpen((value) => !value)}><ArrowRightLeft /><span>Transfer</span></button><button type="button" className="is-danger" onClick={() => void hangup()}><PhoneOff /><span>End</span></button></> : <button type="button" className="is-call" disabled={busy || !providerCanCall(phoneProvider, state) || normalizePhone(number).length < 12} onClick={() => void placeCall()}><PhoneCall /><span>{busy ? "Starting…" : "Call"}</span></button>}</div>
              </>
            ) : activeView === "contacts" ? (
              <section className="dc-phone__view"><div className="dc-phone__view-title"><div><Contact /><span><strong>CRM Contacts</strong><small>Tenant-authorized leads with a phone number</small></span></div><span>{visibleContacts.length}</span></div><label className="dc-phone__search"><Search size={18} /><input value={contactSearch} onChange={(event) => setContactSearch(event.target.value)} placeholder="Search contacts…" /></label><div className="dc-phone__contacts">{visibleContacts.map((item) => <button type="button" key={item.id} onClick={() => selectContact(item)}><span className="dc-phone__avatar">{initials(item.name)}</span><span><strong>{item.name}</strong><small>{item.company || item.email || formatPhone(item.phone)}</small></span><PhoneCall size={18} /></button>)}{!visibleContacts.length ? <div className="dc-phone__empty"><Contact /><strong>No matching CRM contacts</strong><span>{crmHydrationStatus === "loading" ? "Loading the shared CRM…" : "Contacts appear here when an authorized CRM lead has a phone number."}</span></div> : null}</div></section>
            ) : activeView === "recent" ? (
              <section className="dc-phone__view"><div className="dc-phone__view-title"><div><Clock3 /><span><strong>Recent Calls</strong><small>Your persisted Deep Canvas call activity</small></span></div></div>{callRows(filteredCalls)}{!filteredCalls.length ? <div className="dc-phone__empty"><Clock3 /><strong>No calls in this view</strong><span>Completed calls appear here after they are placed through Deep Canvas.</span></div> : null}</section>
            ) : activeView === "voicemails" ? (
              <section className="dc-phone__view dc-phone__unavailable"><Voicemail /><strong>Voicemail inbox</strong><p>RingCentral voicemail access is not enabled for this connection yet. No voicemail count or message data is being simulated.</p><button type="button" onClick={() => setSettingsOpen(true)}>Review connection settings</button></section>
            ) : (
              <section className="dc-phone__view dc-phone__unavailable"><FileAudio /><strong>Call recordings</strong><p>Recording retrieval needs an approved RingCentral call-log and recording grant. Calls are not presented as recorded unless RingCentral supplies a real recording.</p><button type="button" onClick={() => setSettingsOpen(true)}>Review connection settings</button></section>
            )}

            {transferOpen ? <section className="dc-dialer__transfer dc-phone__transfer"><strong>Transfer call</strong>{ringCentralCallRef.current ? <div className="dc-dialer__transfer-destination"><label><span>Extension or phone number</span><input value={transferDestination} onChange={(event) => setTransferDestination(event.target.value)} placeholder="Extension 102 or (512) 555-0123" disabled={warmTransferState !== "idle"} /></label>{warmTransferState === "idle" ? <div><button type="button" disabled={!transferDestination.trim() || Boolean(transferring)} onClick={() => void startWarmTransfer()}>Warm transfer</button><button type="button" className="is-primary" disabled={!transferDestination.trim() || Boolean(transferring)} onClick={() => void blindTransfer()}>Transfer now</button></div> : <div><button type="button" disabled={Boolean(transferring)} onClick={() => void cancelWarmTransfer()}>Cancel transfer</button><button type="button" className="is-primary" disabled={warmTransferState !== "connected" || Boolean(transferring)} onClick={() => void completeWarmTransfer()}>{warmTransferState === "connected" ? "Complete transfer" : "Calling…"}</button></div>}<small>{warmTransferState === "connected" ? "The original caller is on hold while you speak with the recipient." : "Warm transfer lets you speak to the recipient first."}</small></div> : null}<strong className="dc-dialer__transfer-subhead">Available teammates</strong>{teammates.length ? teammates.map((item) => <button type="button" key={item.id} disabled={item.callPresence.status !== "available" || (Boolean(ringCentralCallRef.current) && !item.ringCentralDestination) || Boolean(transferring)} onClick={() => void transferCall(item)}><span><i className={`is-${item.callPresence.status}`} />{item.displayName}</span><small>{transferring === item.id ? "Transferring…" : item.callPresence.status === "available" ? "Available" : item.callPresence.status === "ringing" ? "Ringing" : "On a call"}</small></button>) : <p>No accepted teammates are available.</p>}</section> : null}
            {showDisposition ? <section className="dc-dialer__disposition dc-phone__disposition"><strong>Call outcome</strong><select value={disposition} onChange={(event) => setDisposition(event.target.value)}><option value="answered">Answered</option><option value="no-answer">No answer</option><option value="voicemail">Left voicemail</option><option value="follow-up">Follow up</option><option value="bad-number">Bad number</option></select><textarea value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Optional call notes" rows={2} /><button type="button" disabled={busy} onClick={() => void saveDisposition()}>Save outcome</button></section> : null}
          </main>

          <aside className="dc-phone__side">
            <nav><button type="button" className={activeView === "keypad" ? "is-active" : ""} onClick={() => setActiveView("keypad")}><Grid3X3 /> Keypad</button><button type="button" className={activeView === "contacts" ? "is-active" : ""} onClick={() => setActiveView("contacts")}><Contact /> Contacts</button><button type="button" className={activeView === "recent" ? "is-active" : ""} onClick={() => setActiveView("recent")}><Clock3 /> Recent Calls</button><button type="button" className={activeView === "voicemails" ? "is-active" : ""} onClick={() => setActiveView("voicemails")}><Voicemail /> Voicemails</button><button type="button" className={activeView === "recordings" ? "is-active" : ""} onClick={() => setActiveView("recordings")}><FileAudio /> Call Recordings</button></nav>
            <div className="dc-phone__audio"><strong><Headphones /> Audio Devices</strong><select value={outputId} onChange={(event) => void changeOutput(event.target.value)} aria-label="Speaker output"><option value="">System default</option>{audioOutputs.map((item) => <option key={item.deviceId} value={item.deviceId}>{item.label || "Speaker"}</option>)}</select><button type="button" className="dc-phone__meter-row" onClick={() => setAudioSettingsOpen((value) => !value)}><Mic /><span>Mic</span><i>{Array.from({ length: 8 }, (_, index) => <b key={index} className={index < micLevel ? "is-on" : ""} />)}</i></button><div className="dc-phone__meter-row"><Headphones /><span>Speaker</span><i>{Array.from({ length: 8 }, (_, index) => <b key={index} className={index < (audioOutputs.length ? 5 : 0) ? "is-ready" : ""} />)}</i></div>{audioSettingsOpen ? <div className="dc-phone__audio-detail"><label>Microphone<select value={inputId} onChange={(event) => void changeInput(event.target.value)}><option value="">System default</option>{audioInputs.map((item) => <option key={item.deviceId} value={item.deviceId}>{item.label || "Microphone"}</option>)}</select></label><small>Mic bars use the live browser input. Speaker bars indicate an available output device.</small></div> : null}</div>
          </aside>
        </div>

        {activeView === "keypad" ? <section className="dc-phone__recent"><header><strong>Recent Calls</strong><button type="button" onClick={() => setActiveView("recent")}>View All →</button></header><div className="dc-phone__filters">{(["all", "inbound", "outbound", "missed", "voicemail"] as CallFilter[]).map((filter) => <button type="button" key={filter} className={callFilter === filter ? "is-active" : ""} onClick={() => setCallFilter(filter)}>{filter === "all" ? "All" : filter[0].toUpperCase() + filter.slice(1)}</button>)}</div>{callRows(filteredCalls.slice(0, 3))}{!filteredCalls.length ? <div className="dc-phone__recent-empty">No {callFilter === "all" ? "recent" : callFilter} calls yet.</div> : null}</section> : null}
      </aside>
    </div>
  ) : null;

  return (
    <div className="dc-dialer">
      <button
        type="button"
        className={`dc-dialer__header-button ${open ? "is-active" : ""}`}
        disabled={disabled}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <Phone size={16} />
        <span>Call</span>
      </button>
      <section className={`dc-aircall-phone-auth ${aircallPhoneAuthOpen ? "is-open" : ""}`}>
        {aircallPhoneAuthOpen ? <header><div><span>Aircall authorization</span><strong>Sign in once to enable browser calling</strong></div><button onClick={() => setAircallPhoneAuthOpen(false)}><X size={17} /></button></header> : null}
        <div id="deepcanvas-aircall-runtime" />
      </section>
      {phonePanel}
      {false ? (
        <aside className="dc-dialer__panel">
          <header>
            <div>
              <span>Deep Canvas Phone</span>
              <strong>
                {lead.name ||
                  (callRef.current ? formatPhone(number) : "Place a call")}
              </strong>
              {lead.leadName ? <small className="dc-dialer__lead-category">{lead.leadName}</small> : null}
            </div>
            <button
              onClick={close}
              disabled={Boolean(callRef.current || incomingCall)}
            >
              <X size={17} />
            </button>
          </header>
          <audio ref={audioRef} autoPlay playsInline />
          {incomingCall ? (
            <section className="dc-dialer__incoming">
              <PhoneCall />
              <div>
                <strong>Incoming transfer</strong>
                <span>
                  {incomingCall?.fromName || "A teammate is transferring a call"}
                </span>
              </div>
              <button onClick={answerIncoming}>
                <Check />
                Accept
              </button>
              <button className="is-reject" onClick={rejectIncoming}>
                <X />
                Decline
              </button>
            </section>
          ) : null}
          <section className="dc-dialer__provider">
            <div>
              <span>Phone provider</span>
              <select value={phoneProvider} onChange={(event) => setPhoneProvider(event.target.value as PhoneProvider)} disabled={busy}>
                <option value="aircall">Aircall</option>
                <option value="ringcentral">RingCentral</option>
                <option value="signalwire">Deep Canvas Phone</option>
              </select>
              <small>{phoneProvider === "aircall" ? (state?.aircall?.connected ? `${state?.aircall?.userName || "Aircall"} connected` : "Connect your Aircall account") : phoneProvider === "ringcentral" ? (state?.ringcentral?.connected ? `${state?.ringcentral?.displayName || "RingCentral"} connected` : "Optional user connection") : "SignalWire browser calling"}</small>
            </div>
            {phoneProvider === "aircall" && state?.aircall?.connected && !aircallPhoneLoggedIn ? (
              <button onClick={() => setAircallPhoneAuthOpen(true)}>Authorize Phone</button>
            ) : phoneProvider === "aircall" && state?.aircall?.connected ? (
              <button onClick={() => void disconnectAircall()}>Disconnect</button>
            ) : phoneProvider === "aircall" ? (
              <button onClick={() => setAircallConnectOpen(true)}>Connect Aircall</button>
            ) : phoneProvider === "ringcentral" && state?.ringcentral?.managed ? (
              <button
                disabled={!state?.ringcentralConfigured}
                onClick={() => void connectRingCentral()}
              >
                {state?.ringcentral?.personalConnected ? "Reconnect my line" : "Connect my line"}
              </button>
            ) : phoneProvider === "ringcentral" && state?.ringcentral?.connected ? (
              <button onClick={() => void disconnectRingCentral()}>
                Disconnect
              </button>
            ) : phoneProvider === "ringcentral" ? (
              <button
                disabled={!state?.ringcentralConfigured}
                onClick={() => void connectRingCentral()}
              >
                Connect RingCentral
              </button>
            ) : null}
          </section>
          {aircallConnectOpen ? <section className="dc-dialer__aircall-connect">
            <strong>Connect Aircall</strong>
            <small>In Aircall Dashboard, open Integrations & API → API keys and create an API ID and token.</small>
            <input value={aircallCredentials.apiId} onChange={(event) => setAircallCredentials((current) => ({ ...current, apiId: event.target.value }))} placeholder="Aircall API ID" autoComplete="off" />
            <input type="password" value={aircallCredentials.apiToken} onChange={(event) => setAircallCredentials((current) => ({ ...current, apiToken: event.target.value }))} placeholder="Aircall API token" autoComplete="new-password" />
            <div><button onClick={() => setAircallConnectOpen(false)}>Cancel</button><button disabled={busy || !aircallCredentials.apiId || !aircallCredentials.apiToken} onClick={() => void connectAircall()}>Connect</button></div>
          </section> : null}
          <div className="dc-dialer__identity">
            <span>Calling from</span>
            {phoneProvider === "ringcentral" && state?.ringcentral?.connected && ringCentralCallerIds.length ? (
              <select
                aria-label="Outbound caller ID"
                value={ringCentralCallerId}
                onChange={(event) =>
                  setRingCentralCallerId(event.target.value)
                }
              >
                {ringCentralCallerIds.map((item) => (
                  <option key={item.phoneNumber} value={item.phoneNumber}>
                    {item.label} · {formatPhone(item.phoneNumber)}
                  </option>
                ))}
              </select>
            ) : (
              <strong>
                {phoneProvider === "aircall"
                  ? state?.aircall?.phoneNumber ? formatPhone(state?.aircall?.phoneNumber || "") : "Connect Aircall"
                  : phoneProvider === "ringcentral" && state?.ringcentral?.connected
                  ? state?.ringcentral?.phoneNumber
                    ? formatPhone(state?.ringcentral?.phoneNumber || "")
                    : "RingCentral"
                  : state?.callerId
                    ? formatPhone(state?.callerId || "")
                    : "Loading…"}
              </strong>
            )}
            <small>{state?.allowedRegion || "US/Canada"} outbound</small>
          </div>
          <div className="dc-dialer__number">
            <input
              value={number}
              onChange={(e) => {
                setNumber(e.target.value);
                setLead({});
              }}
              disabled={Boolean(callRef.current)}
              placeholder="Enter phone number"
            />
            <button
              disabled={Boolean(callRef.current) || !number}
              onClick={() => setNumber((x) => x.slice(0, -1))}
            >
              <Delete size={18} />
            </button>
          </div>
          <div className={`dc-dialer__status ${error ? "is-error" : ""}`}>
            <span>{error || status}</span>
            {connectedAtRef.current ? (
              <strong>{formatDuration(elapsed)}</strong>
            ) : null}
          </div>
          {powerDialerSessionRef.current && (callRef.current || ringCentralCallRef.current || aircallCallActive) && !powerDialerResultReportedRef.current ? (
            <div className="dc-dialer__power-actions">
              <button type="button" className="is-answered" onClick={confirmPowerDialerAnswer}>
                <Check size={16} /> Keep call / stop queue
              </button>
              <button type="button" onClick={() => void skipPowerDialerCall()}>
                <PhoneOff size={16} /> Skip / end and next
              </button>
            </div>
          ) : null}
          <div className="dc-dialer__keypad">
            {KEYS.map((key) => (
              <button key={key} onClick={() => void pressKey(key)}>
                {key}
              </button>
            ))}
          </div>
          <div className={`dc-dialer__controls ${callRef.current || ringCentralCallRef.current ? "is-active-call" : ""}`}>
            {callRef.current || ringCentralCallRef.current ? (
              <>
                <button
                  className={muted ? "is-active" : ""}
                  onClick={() => void toggleMute()}
                >
                  {muted ? <MicOff /> : <Mic />}
                  <span>{muted ? "Unmute" : "Mute"}</span>
                </button>
                {ringCentralCallRef.current ? (
                  <button className={held ? "is-active" : ""} onClick={() => void toggleHold()}>
                    {held ? <Play /> : <Pause />}
                    <span>{held ? "Resume" : "Hold"}</span>
                  </button>
                ) : null}
                <button onClick={() => setTransferOpen((x) => !x)}>
                  <ArrowRightLeft />
                  <span>Transfer</span>
                </button>
                <button className="is-danger" onClick={() => void hangup()}>
                  <PhoneOff />
                  <span>End</span>
                </button>
              </>
            ) : (
              <button
                className="is-call"
                disabled={
                  busy ||
                  !providerCanCall(phoneProvider, state) ||
                  normalizePhone(number).length < 12
                }
                onClick={() => void placeCall()}
              >
                <PhoneCall />
                <span>{busy ? "Starting…" : "Call"}</span>
              </button>
            )}
          </div>
          {transferOpen ? (
            <section className="dc-dialer__transfer">
              <strong>Transfer call</strong>
              {ringCentralCallRef.current ? (
                <div className="dc-dialer__transfer-destination">
                  <label>
                    <span>Extension or phone number</span>
                    <input
                      value={transferDestination}
                      onChange={(event) => setTransferDestination(event.target.value)}
                      placeholder="Extension 102 or (512) 555-0123"
                      disabled={warmTransferState !== "idle"}
                    />
                  </label>
                  {warmTransferState === "idle" ? (
                    <div>
                      <button type="button" disabled={!transferDestination.trim() || Boolean(transferring)} onClick={() => void startWarmTransfer()}>Warm transfer</button>
                      <button type="button" className="is-primary" disabled={!transferDestination.trim() || Boolean(transferring)} onClick={() => void blindTransfer()}>Transfer now</button>
                    </div>
                  ) : (
                    <div>
                      <button type="button" disabled={Boolean(transferring)} onClick={() => void cancelWarmTransfer()}>Cancel transfer</button>
                      <button type="button" className="is-primary" disabled={warmTransferState !== "connected" || Boolean(transferring)} onClick={() => void completeWarmTransfer()}>{warmTransferState === "connected" ? "Complete transfer" : "Calling…"}</button>
                    </div>
                  )}
                  <small>{warmTransferState === "connected" ? "The original caller is on hold while you speak with the recipient." : "Warm transfer lets you speak to the recipient first. Transfer now sends the caller immediately."}</small>
                </div>
              ) : null}
              <strong className="dc-dialer__transfer-subhead">Available teammates</strong>
              {teammates.length ? (
                teammates.map((item) => (
                  <button
                    key={item.id}
                    disabled={
                      item.callPresence.status !== "available" ||
                      (Boolean(ringCentralCallRef.current) && !item.ringCentralDestination) ||
                      Boolean(transferring)
                    }
                    onClick={() => void transferCall(item)}
                  >
                    <span>
                      <i className={`is-${item.callPresence.status}`} />
                      {item.displayName}
                    </span>
                    <small>
                      {transferring === item.id
                        ? "Transferring…"
                        : ringCentralCallRef.current && !item.ringCentralDestination
                          ? "Connect RingCentral"
                          : item.callPresence.status === "on-call"
                          ? "On a call"
                          : item.callPresence.status === "ringing"
                            ? "Ringing"
                            : "Available"}
                    </small>
                  </button>
                ))
              ) : (
                <p>No accepted Team Up teammates yet.</p>
              )}
            </section>
          ) : null}
          <button
            className="dc-dialer__audio-toggle"
            onClick={() => {
              setAudioSettingsOpen((x) => !x);
              void loadDevices();
            }}
          >
            <Headphones size={15} />
            Audio devices
          </button>
          {audioSettingsOpen ? (
            <section className="dc-dialer__audio-settings">
              <label>
                Microphone
                <select
                  value={inputId}
                  onChange={(e) => void changeInput(e.target.value)}
                >
                  <option value="">System default</option>
                  {audioInputs.map((x) => (
                    <option key={x.deviceId} value={x.deviceId}>
                      {x.label || "Microphone"}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Speaker
                <select
                  value={outputId}
                  onChange={(e) => void changeOutput(e.target.value)}
                >
                  <option value="">System default</option>
                  {audioOutputs.map((x) => (
                    <option key={x.deviceId} value={x.deviceId}>
                      {x.label || "Speaker"}
                    </option>
                  ))}
                </select>
              </label>
              <small>
                Echo cancellation, noise suppression, and automatic gain control
                are enabled. A headset gives the cleanest sound.
              </small>
            </section>
          ) : null}
          {showDisposition ? (
            <section className="dc-dialer__disposition">
              <strong>Call outcome</strong>
              <select
                value={disposition}
                onChange={(e) => setDisposition(e.target.value)}
              >
                <option value="answered">Answered</option>
                <option value="no-answer">No answer</option>
                <option value="voicemail">Left voicemail</option>
                <option value="follow-up">Follow up</option>
                <option value="bad-number">Bad number</option>
              </select>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Optional call notes"
                rows={2}
              />
              <button disabled={busy} onClick={() => void saveDisposition()}>
                Save outcome
              </button>
            </section>
          ) : null}
          {!showDisposition && !callRef.current && state?.calls.length ? (
            <section className="dc-dialer__recent">
              <strong>Recent</strong>
              {(state?.calls || []).slice(0, 3).map((item) => (
                <button
                  key={item.id}
                  onClick={() => {
                    setNumber(item.toNumber);
                    setLead({ name: item.leadName || undefined });
                  }}
                >
                  <span>{item.leadName || formatPhone(item.toNumber)}</span>
                  <small>
                    {item.disposition || item.status} ·{" "}
                    {formatDuration(item.durationSeconds)}
                  </small>
                </button>
              ))}
            </section>
          ) : null}
        </aside>
      ) : null}
    </div>
  );
}

