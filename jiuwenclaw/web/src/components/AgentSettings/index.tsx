import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  Bot,
  Brain,
  CalendarDays,
  Check,
  FileText,
  Globe2,
  KeyRound,
  Link2,
  Mail,
  MonitorCog,
  Save,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { getApiBase } from "../../utils/env";
import { TeamSettings } from "../TeamSettings";
import { ConnectionsPanel } from "./ConnectionsPanel";
import { SkillsLibrary } from "./SkillsLibrary";
import { ModelsApiPanel } from "./ModelsApiPanel";
import "./AgentSettings.css";

export type AgentSettingsSection =
  "skills" | "connections" | "models" | "soul" | "memory" | "activity" | "team";

type AgentPreferences = {
  enabledSkills: string[];
  customSkills: CustomSkill[];
  soul: {
    role: string;
    tone: string;
    instructions: string;
    boundaries: string;
  };
};
type CustomSkill = {
  id: string;
  name: string;
  description: string;
  instructions: string;
  enabled: boolean;
};

const DEFAULT_PREFERENCES: AgentPreferences = {
  enabledSkills: ["crm-assistant", "task-planner"],
  customSkills: [],
  soul: {
    role: "Help the team work accurately across CRM, tasks, projects, and meetings.",
    tone: "Direct, professional, concise, and honest.",
    instructions:
      "Confirm important changes before taking action. Explain uncertainty clearly. Keep company and tenant data separate.",
    boundaries:
      "Never expose credentials, cross tenant boundaries, invent customer facts, or make irreversible changes without confirmation.",
  },
};

const SKILLS = [
  {
    id: "controlled-browser",
    name: "Controlled Browser",
    description:
      "Operate public websites in an isolated session; consequential actions require your confirmation.",
    icon: MonitorCog,
  },
  {
    id: "internet-research",
    name: "Internet Research",
    description: "Search current public information and cite the sources used.",
    icon: Globe2,
  },
  {
    id: "calendar",
    name: "Google Calendar",
    description:
      "Read connected events and create events only when explicitly requested.",
    icon: CalendarDays,
  },
  {
    id: "email",
    name: "Connected Email",
    description:
      "Search and work with the signed-in user’s authorized mailbox. Google authorization is required.",
    icon: Mail,
  },
  {
    id: "documents",
    name: "PDF & Documents",
    description: "Create downloadable PDFs and other business-ready documents.",
    icon: FileText,
  },
  {
    id: "crm-assistant",
    name: "CRM Assistant",
    description:
      "Find and summarize tenant-isolated leads and customer records.",
    icon: Sparkles,
  },
  {
    id: "task-planner",
    name: "Tasks & Planning",
    description: "Work with Kanban tasks, dates, reminders, and planning.",
    icon: Sparkles,
  },
];

const CONNECTIONS = [
  {
    name: "RingCentral",
    description: "Calling, call activity, and dialer workflows.",
    status: "Configured in CRM",
  },
  {
    name: "Google Workspace",
    description: "Calendar, Sheets lead intake, and approved files.",
    status: "Connection required",
  },
  {
    name: "DialerBee",
    description: "Optional dialer provider for selected teams.",
    status: "Not connected",
  },
  {
    name: "Webhooks",
    description: "Receive approved events from lead and business systems.",
    status: "Not configured",
  },
];

const MODELS = [
  { name: "OpenAI", detail: "GPT models and compatible agent tools" },
  { name: "Anthropic", detail: "Claude models" },
  { name: "Google", detail: "Gemini models" },
  { name: "OpenAI-compatible", detail: "Approved private or hosted endpoints" },
];

type ModelCredential = {
  configured: boolean;
  managedDefault?: boolean;
  provider?: string;
  model?: string;
  apiBase?: string;
  keyHint?: string;
  lastTestOk?: boolean | null;
  lastTestedAt?: string;
};

type GoogleAccount = {
  id: string;
  email: string;
  connectedAt?: number;
  updatedAt?: number;
};
type GoogleWorkspaceState = {
  configured: boolean;
  connected: boolean;
  email?: string;
  accounts?: GoogleAccount[];
  emailComposeEnabled?: boolean;
};
type AgentActivity = {
  tenantId: string;
  role: string;
  tool: string;
  capability: string;
  outcome: string;
  durationMs: number;
  createdAt: number;
};
type AgentMemory = {
  id: string;
  kind: string;
  content: string;
  confidence: number;
  created_at: number;
  updated_at: number;
};

function authToken(): string {
  try {
    return (
      JSON.parse(localStorage.getItem("exclaw_auth_session") || "{}").token ||
      ""
    );
  } catch {
    return "";
  }
}

async function agentApi<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const response = await fetch(`${getApiBase()}/api/v1/agent${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${authToken()}`,
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });
  const isJson = response.headers
    .get("content-type")
    ?.includes("application/json");
  if (!isJson) throw new Error("Agent service returned an invalid response.");
  const body = isJson ? await response.json().catch(() => ({})) : {};
  if (!response.ok)
    throw new Error(
      body.detail || body.error || "Agent service request failed.",
    );
  return body as T;
}

function normalizePreferences(value: unknown): AgentPreferences {
  if (!value || typeof value !== "object") return DEFAULT_PREFERENCES;
  const raw = value as Partial<AgentPreferences>;
  const soul =
    raw.soul && typeof raw.soul === "object"
      ? raw.soul
      : DEFAULT_PREFERENCES.soul;
  return {
    enabledSkills: Array.isArray(raw.enabledSkills)
      ? raw.enabledSkills.filter(
          (item): item is string => typeof item === "string",
        )
      : DEFAULT_PREFERENCES.enabledSkills,
    customSkills: Array.isArray(raw.customSkills)
      ? raw.customSkills.filter((item): item is CustomSkill =>
          Boolean(
            item &&
            typeof item === "object" &&
            typeof (item as CustomSkill).id === "string",
          ),
        )
      : [],
    soul: { ...DEFAULT_PREFERENCES.soul, ...soul },
  };
}

export function AgentSettings({ section }: { section: AgentSettingsSection }) {
  const [preferences, setPreferences] =
    useState<AgentPreferences>(DEFAULT_PREFERENCES);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [credential, setCredential] = useState<ModelCredential>({
    configured: false,
  });
  const [provider, setProvider] = useState("openai");
  const [model, setModel] = useState("gpt-4.1-mini");
  const [apiBase, setApiBase] = useState("https://api.openai.com/v1");
  const [apiKey, setApiKey] = useState("");
  const [testing, setTesting] = useState(false);
  const [googleState, setGoogleState] = useState<GoogleWorkspaceState>({
    configured: false,
    connected: false,
  });
  const [connectingGoogle, setConnectingGoogle] = useState(false);
  const [disconnectingGoogle, setDisconnectingGoogle] = useState("");
  const [activity, setActivity] = useState<AgentActivity[]>([]);
  const [memories, setMemories] = useState<AgentMemory[]>([]);

  useEffect(() => {
    if (section !== "skills") {
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    void agentApi<Pick<AgentPreferences, "enabledSkills" | "customSkills">>(
      "/preferences",
    )
      .then((response) => {
        if (active)
          setPreferences((current) =>
            normalizePreferences({ ...current, ...response }),
          );
      })
      .catch(
        (reason) =>
          active &&
          setError(
            reason instanceof Error
              ? reason.message
              : "Agent settings could not be loaded.",
          ),
      )
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [section]);

  useEffect(() => {
    if (section !== "activity") return;
    let active = true;
    setLoading(true);
    void agentApi<{ activity: AgentActivity[] }>("/activity?limit=150")
      .then(
        (value) =>
          active &&
          setActivity(Array.isArray(value.activity) ? value.activity : []),
      )
      .catch(
        (reason) =>
          active &&
          setError(
            reason instanceof Error
              ? reason.message
              : "Agent activity could not be loaded.",
          ),
      )
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [section]);

  useEffect(() => {
    if (section !== "memory") return;
    let active = true;
    setLoading(true);
    void agentApi<{ memories: AgentMemory[] }>("/memory")
      .then(
        (value) =>
          active &&
          setMemories(Array.isArray(value.memories) ? value.memories : []),
      )
      .catch(
        (reason) =>
          active &&
          setError(
            reason instanceof Error
              ? reason.message
              : "Memory could not be loaded.",
          ),
      )
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [section]);

  const loadGoogleState = async () => {
    const response = await fetch(
      `${getApiBase()}/api/integrations/google-calendar/state`,
      {
        headers: { Authorization: `Bearer ${authToken()}` },
        cache: "no-store",
      },
    );
    const body = await response.json().catch(() => ({}));
    if (!response.ok)
      throw new Error(
        body.error || "Google connection status could not be loaded.",
      );
    setGoogleState(body);
  };

  useEffect(() => {
    if (section !== "connections") return;
    let active = true;
    void loadGoogleState().catch(
      (reason) =>
        active &&
        setError(
          reason instanceof Error
            ? reason.message
            : "Google connection status could not be loaded.",
        ),
    );
    const listener = (event: MessageEvent) => {
      if (
        event.origin !== window.location.origin ||
        event.data?.type !== "deepcanvas:google-calendar"
      )
        return;
      setConnectingGoogle(false);
      if (event.data.ok) {
        void loadGoogleState();
        setMessage(event.data.message || "Google account connected.");
      } else
        setError(event.data.message || "Google Workspace connection failed.");
    };
    window.addEventListener("message", listener);
    return () => {
      active = false;
      window.removeEventListener("message", listener);
    };
  }, [section]);

  const connectGoogle = async () => {
    setConnectingGoogle(true);
    setError("");
    setMessage("");
    const popup = window.open(
      "",
      "deepcanvas-google-calendar",
      "popup=yes,width=640,height=760",
    );
    try {
      const response = await fetch(
        `${getApiBase()}/api/integrations/google-calendar/connect`,
        { method: "POST", headers: { Authorization: `Bearer ${authToken()}` } },
      );
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body.authorizationUrl)
        throw new Error(
          body.error || "Google connection could not be started.",
        );
      if (popup) popup.location.href = body.authorizationUrl;
      else window.location.href = body.authorizationUrl;
    } catch (reason) {
      popup?.close();
      setConnectingGoogle(false);
      setError(
        reason instanceof Error
          ? reason.message
          : "Google connection could not be started.",
      );
    }
  };

  const disconnectGoogle = async (account: GoogleAccount) => {
    if (
      !window.confirm(
        `Disconnect ${account.email}? This removes Deep Canvas access but does not delete any Google Calendar events.`,
      )
    )
      return;
    setDisconnectingGoogle(account.id);
    setError("");
    setMessage("");
    try {
      const response = await fetch(
        `${getApiBase()}/api/integrations/google-calendar/connections/${encodeURIComponent(account.id)}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${authToken()}` },
        },
      );
      const body = await response.json().catch(() => ({}));
      if (!response.ok)
        throw new Error(
          body.error || "Google account could not be disconnected.",
        );
      await loadGoogleState();
      setMessage(
        `${account.email} disconnected. No calendar events were deleted.`,
      );
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Google account could not be disconnected.",
      );
    } finally {
      setDisconnectingGoogle("");
    }
  };

  useEffect(() => {
    if (section !== "models") return;
    let active = true;
    void agentApi<ModelCredential>("/model-credential")
      .then((value) => {
        if (!active) return;
        setCredential(value);
        if (value.provider) setProvider(value.provider);
        if (value.model) setModel(value.model);
        if (value.apiBase) setApiBase(value.apiBase);
      })
      .catch(
        (reason) =>
          active &&
          setError(
            reason instanceof Error
              ? reason.message
              : "Model settings could not be loaded.",
          ),
      );
    return () => {
      active = false;
    };
  }, [section]);

  useEffect(() => {
    if (section !== "soul") return;
    let active = true;
    setLoading(true);
    void agentApi<AgentPreferences["soul"]>("/soul")
      .then(
        (soul) =>
          active &&
          setPreferences((current) => ({
            ...current,
            soul: { ...current.soul, ...soul },
          })),
      )
      .catch(
        (reason) =>
          active &&
          setError(
            reason instanceof Error
              ? reason.message
              : "Soul settings could not be loaded.",
          ),
      )
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [section]);

  const savePreferences = async () => {
    setSaving(true);
    setError("");
    setMessage("");
    try {
      if (section === "soul") {
        const soul = await agentApi<AgentPreferences["soul"]>("/soul", {
          method: "PUT",
          body: JSON.stringify(preferences.soul),
        });
        setPreferences((current) => ({ ...current, soul }));
        setMessage("Chappie’s Soul settings are saved and active in chat.");
      } else {
        const saved = await agentApi<
          Pick<AgentPreferences, "enabledSkills" | "customSkills">
        >("/preferences", {
          method: "PUT",
          body: JSON.stringify({
            enabledSkills: preferences.enabledSkills,
            customSkills: preferences.customSkills,
          }),
        });
        setPreferences((current) => ({
          ...current,
          enabledSkills: saved.enabledSkills,
          customSkills: saved.customSkills || [],
        }));
        setMessage("Agent settings saved.");
      }
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Agent settings could not be saved.",
      );
    } finally {
      setSaving(false);
    }
  };

  const toggleSkill = async (skillId: string, enabled: boolean) => {
    const previous = preferences.enabledSkills;
    const next = enabled
      ? Array.from(new Set([...previous, skillId]))
      : previous.filter((id) => id !== skillId);
    setPreferences((current) => ({ ...current, enabledSkills: next }));
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const saved = await agentApi<
        Pick<AgentPreferences, "enabledSkills" | "customSkills">
      >("/preferences", {
        method: "PUT",
        body: JSON.stringify({
          enabledSkills: next,
          customSkills: preferences.customSkills,
        }),
      });
      setPreferences((current) => ({
        ...current,
        enabledSkills: saved.enabledSkills,
      }));
      setMessage(
        `${enabled ? "Enabled" : "Disabled"} ${skillId.replace(/-/g, " ")}.`,
      );
    } catch (reason) {
      setPreferences((current) => ({ ...current, enabledSkills: previous }));
      setError(
        reason instanceof Error
          ? reason.message
          : "Skill permissions could not be saved.",
      );
    } finally {
      setSaving(false);
    }
  };

  const createCustomSkill = async (
    skill: Omit<CustomSkill, "id" | "enabled">,
  ) => {
    const nextSkill: CustomSkill = {
      ...skill,
      id: `custom-${crypto.randomUUID()}`,
      enabled: true,
    };
    const next = [...preferences.customSkills, nextSkill];
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const saved = await agentApi<
        Pick<AgentPreferences, "enabledSkills" | "customSkills">
      >("/preferences", {
        method: "PUT",
        body: JSON.stringify({
          enabledSkills: preferences.enabledSkills,
          customSkills: next,
        }),
      });
      setPreferences((current) => ({
        ...current,
        customSkills: saved.customSkills || [],
      }));
      setMessage(`${skill.name} is enabled and available to Chappie.`);
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Custom skill could not be created.",
      );
    } finally {
      setSaving(false);
    }
  };

  const deleteCustomSkill = async (skillId: string) => {
    const next = preferences.customSkills.filter(
      (skill) => skill.id !== skillId,
    );
    setSaving(true);
    setError("");
    try {
      const saved = await agentApi<
        Pick<AgentPreferences, "enabledSkills" | "customSkills">
      >("/preferences", {
        method: "PUT",
        body: JSON.stringify({
          enabledSkills: preferences.enabledSkills,
          customSkills: next,
        }),
      });
      setPreferences((current) => ({
        ...current,
        customSkills: saved.customSkills || [],
      }));
      setMessage("Custom skill removed.");
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Custom skill could not be removed.",
      );
    } finally {
      setSaving(false);
    }
  };

  const heading = useMemo(
    () =>
      ({
        skills: [
          "Skills",
          "Foundational Chappie capabilities included for every user.",
        ],
        connections: [
          "Connections",
          "Manage the business services available to the agent.",
        ],
        models: [
          "Models & API Keys",
          "Choose model providers and manage credentials securely.",
        ],
        soul: [
          "Soul",
          "Define how the agent communicates, reasons, and stays within company boundaries.",
        ],
        memory: [
          "Memory",
          "Review the durable context Chappie carries across your conversations.",
        ],
        activity: [
          "Activity",
          "Review Chappie’s tenant-scoped tool actions and permission outcomes.",
        ],
        team: [
          "Team",
          "Manage workspace members, roles, permissions, and invitations.",
        ],
      })[section],
    [section],
  );

  const saveCredential = async () => {
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const value = await agentApi<ModelCredential>("/model-credential", {
        method: "PUT",
        body: JSON.stringify({ provider, model, apiBase, apiKey }),
      });
      setCredential(value);
      setApiKey("");
      setMessage("Model credential encrypted and saved.");
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Credential could not be saved.",
      );
    } finally {
      setSaving(false);
    }
  };

  const testCredential = async () => {
    setTesting(true);
    setError("");
    setMessage("");
    try {
      const value = await agentApi<ModelCredential>("/model-credential/test", {
        method: "POST",
      });
      setCredential(value);
      setMessage("Connection succeeded. Chat can use this model.");
    } catch (reason) {
      setCredential((current) => ({ ...current, lastTestOk: false }));
      setError(
        reason instanceof Error ? reason.message : "Connection test failed.",
      );
    } finally {
      setTesting(false);
    }
  };

  const removeCredential = async () => {
    setSaving(true);
    setError("");
    setMessage("");
    try {
      await agentApi("/model-credential", { method: "DELETE" });
      setCredential({ configured: false });
      setApiKey("");
      setMessage("Model credential removed.");
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Credential could not be removed.",
      );
    } finally {
      setSaving(false);
    }
  };

  if (section === "team") return <TeamSettings />;

  return (
    <section className="agent-settings">
      <header className="agent-settings__header">
        <div>
          <span className="agent-settings__eyebrow">AGENT SETTINGS</span>
          <h1>{heading[0]}</h1>
          <p>{heading[1]}</p>
        </div>
        {section === "soul" && (
          <button
            className="btn primary agent-settings__save"
            onClick={savePreferences}
            disabled={loading || saving}
          >
            <Save size={16} /> {saving ? "Saving…" : "Save changes"}
          </button>
        )}
      </header>

      {error && (
        <div className="agent-settings__notice agent-settings__notice--error">
          {error}
        </div>
      )}
      {message && (
        <div className="agent-settings__notice">
          <Check size={16} /> {message}
        </div>
      )}

      {section === "skills" && (
        <SkillsLibrary
          enabledSkills={preferences.enabledSkills}
          customSkills={preferences.customSkills}
          saving={saving}
          onToggle={(skillId, enabled) => void toggleSkill(skillId, enabled)}
          onCreate={(skill) => void createCustomSkill(skill)}
          onDeleteCustom={(skillId) => void deleteCustomSkill(skillId)}
        />
      )}

      {false && (
        <div className="agent-settings__grid">
          {SKILLS.map((skill) => {
            const Icon = skill.icon;
            return (
              <article className="agent-settings__card" key={skill.id}>
                <div className="agent-settings__card-icon">
                  <Icon size={20} />
                </div>
                <div className="agent-settings__card-copy">
                  <h2>{skill.name}</h2>
                  <p>{skill.description}</p>
                </div>
                <span className="agent-settings__status">
                  <Check size={14} /> Built in
                </span>
              </article>
            );
          })}
          <div className="agent-settings__info">
            <ShieldCheck size={20} />
            <div>
              <strong>Included, with private authorization</strong>
              <p>
                These tools are available to every user automatically. Email and
                calendar data remain unavailable until that individual connects
                Google, and are never shared across tenants.
              </p>
            </div>
          </div>
        </div>
      )}

      {section === "connections" && (
        <ConnectionsPanel
          googleState={googleState}
          connectingGoogle={connectingGoogle}
          disconnectingGoogle={disconnectingGoogle}
          onConnectGoogle={() => void connectGoogle()}
          onDisconnectGoogle={(account) => void disconnectGoogle(account)}
          onMessage={(value) => {
            setError("");
            setMessage(value);
          }}
        />
      )}

      {false && (
        <div className="agent-settings__grid">
          {CONNECTIONS.map((connection) => {
            const isGoogle = connection.name === "Google Workspace";
            const googleStatus = !googleState.configured
              ? "Server setup required"
              : googleState.connected && googleState.emailComposeEnabled
                ? "Connected"
                : googleState.connected
                  ? "Reconnect for email actions"
                  : "Connection required";
            return (
              <article
                className="agent-settings__card agent-settings__card--stack"
                key={connection.name}
              >
                <div className="agent-settings__card-top">
                  <div className="agent-settings__card-icon">
                    <Link2 size={20} />
                  </div>
                  <span className="agent-settings__status">
                    {isGoogle ? googleStatus : connection.status}
                  </span>
                </div>
                <div className="agent-settings__card-copy">
                  <h2>{connection.name}</h2>
                  <p>{connection.description}</p>
                </div>
                {isGoogle && (googleState.accounts || []).length > 0 && (
                  <div className="agent-settings__accounts">
                    {(googleState.accounts || []).map((account) => (
                      <div className="agent-settings__account" key={account.id}>
                        <div>
                          <strong>{account.email}</strong>
                          <span>Calendar and Gmail connected</span>
                        </div>
                        <button
                          className="btn agent-settings__danger"
                          type="button"
                          disabled={disconnectingGoogle === account.id}
                          onClick={() => void disconnectGoogle(account)}
                        >
                          {disconnectingGoogle === account.id
                            ? "Disconnecting..."
                            : "Disconnect"}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                <button
                  className="btn"
                  type="button"
                  disabled={
                    !isGoogle || !googleState.configured || connectingGoogle
                  }
                  onClick={isGoogle ? connectGoogle : undefined}
                >
                  {isGoogle
                    ? connectingGoogle
                      ? "Opening Google…"
                      : googleState.connected
                        ? "Add another Google account"
                        : "Connect Google account"
                    : "Manage connection"}
                </button>
              </article>
            );
          })}
          <div className="agent-settings__info">
            <ShieldCheck size={20} />
            <div>
              <strong>Tenant-safe connections</strong>
              <p>
                Each company will authorize its own services. Connection tokens
                will never be shared across tenants.
              </p>
            </div>
          </div>
        </div>
      )}

      {section === "models" && (
        <ModelsApiPanel
          credential={credential}
          provider={provider}
          model={model}
          apiBase={apiBase}
          apiKey={apiKey}
          saving={saving}
          testing={testing}
          onProvider={setProvider}
          onModel={setModel}
          onApiBase={setApiBase}
          onApiKey={setApiKey}
          onSave={() => void saveCredential()}
          onTest={() => void testCredential()}
          onRemove={() => void removeCredential()}
          onMessage={(value) => {
            setError("");
            setMessage(value);
          }}
        />
      )}

      {false && (
        <>
          <div className="agent-settings__security">
            <KeyRound size={22} />
            <div>
              <strong>Encrypted credential vault</strong>
              <p>
                Your API key is encrypted on the server, scoped to your account,
                excluded from API responses, and never stored in this browser
                after submission.
              </p>
            </div>
          </div>
          <div className="agent-settings__form agent-settings__credential-form">
            <label>
              <span>Provider</span>
              <select
                value={provider}
                onChange={(event) => {
                  const next = event.target.value;
                  setProvider(next);
                  if (next === "openai")
                    setApiBase("https://api.openai.com/v1");
                }}
              >
                <option value="openai">OpenAI</option>
                <option value="openai-compatible">
                  OpenAI-compatible / local
                </option>
                <option value="anthropic" disabled>
                  Anthropic (next connector)
                </option>
                <option value="google" disabled>
                  Google Gemini (next connector)
                </option>
              </select>
            </label>
            <label>
              <span>Model</span>
              <input
                value={model}
                onChange={(event) => setModel(event.target.value)}
                placeholder="gpt-4.1-mini"
              />
            </label>
            <label>
              <span>API base URL</span>
              <input
                value={apiBase}
                onChange={(event) => setApiBase(event.target.value)}
                placeholder="https://api.openai.com/v1"
              />
            </label>
            <label>
              <span>
                API key{" "}
                {credential.configured && credential.keyHint
                  ? `(saved as ${credential.keyHint})`
                  : ""}
              </span>
              <input
                type="password"
                autoComplete="new-password"
                value={apiKey}
                onChange={(event) => setApiKey(event.target.value)}
                placeholder={
                  credential.configured
                    ? "Enter a new key only to replace the saved key"
                    : "Enter API key"
                }
              />
            </label>
            <div className="agent-settings__actions">
              <button
                type="button"
                className="btn primary"
                disabled={
                  saving || !apiKey.trim() || !model.trim() || !apiBase.trim()
                }
                onClick={saveCredential}
              >
                <Save size={16} />{" "}
                {saving
                  ? "Saving…"
                  : credential.configured
                    ? "Replace credential"
                    : "Save credential"}
              </button>
              <button
                type="button"
                className="btn"
                disabled={!credential.configured || testing}
                onClick={testCredential}
              >
                {testing ? "Testing…" : "Test connection"}
              </button>
              {credential.configured && (
                <button
                  type="button"
                  className="btn agent-settings__danger"
                  disabled={saving}
                  onClick={removeCredential}
                >
                  Remove
                </button>
              )}
            </div>
            {credential.configured && (
              <div className="agent-settings__connection-summary">
                <ShieldCheck size={18} />
                <span>
                  {credential.provider} · {credential.model} ·{" "}
                  {credential.lastTestOk === true
                    ? "Tested successfully"
                    : credential.lastTestOk === false
                      ? "Last test failed"
                      : "Not tested yet"}
                </span>
              </div>
            )}
          </div>
          <h2 className="agent-settings__subheading">Available connectors</h2>
          <div className="agent-settings__grid">
            {MODELS.map((model) => (
              <article className="agent-settings__card" key={model.name}>
                <div className="agent-settings__card-icon">
                  <Brain size={20} />
                </div>
                <div className="agent-settings__card-copy">
                  <h2>{model.name}</h2>
                  <p>{model.detail}</p>
                </div>
                <span className="agent-settings__status">
                  {model.name === "OpenAI" && credential.provider === "openai"
                    ? "Configured"
                    : "Available soon"}
                </span>
              </article>
            ))}
          </div>
        </>
      )}

      {section === "soul" && (
        <div className="agent-settings__form">
          <div className="agent-settings__info">
            <Bot size={20} />
            <div>
              <strong>Chappie’s behavior</strong>
              <p>
                Chappie is the permanent agent identity. Soul guides
                communication and judgment; server permissions and tenant
                boundaries cannot be overridden here.
              </p>
            </div>
          </div>
          <label>
            <span>Primary role</span>
            <textarea
              rows={3}
              value={preferences.soul.role}
              onChange={(event) =>
                setPreferences((current) => ({
                  ...current,
                  soul: { ...current.soul, role: event.target.value },
                }))
              }
            />
          </label>
          <label>
            <span>Tone and communication style</span>
            <textarea
              rows={3}
              value={preferences.soul.tone}
              onChange={(event) =>
                setPreferences((current) => ({
                  ...current,
                  soul: { ...current.soul, tone: event.target.value },
                }))
              }
            />
          </label>
          <label>
            <span>Operating instructions</span>
            <textarea
              rows={5}
              value={preferences.soul.instructions}
              onChange={(event) =>
                setPreferences((current) => ({
                  ...current,
                  soul: { ...current.soul, instructions: event.target.value },
                }))
              }
            />
          </label>
          <label>
            <span>Non-negotiable boundaries</span>
            <textarea
              rows={4}
              value={preferences.soul.boundaries}
              onChange={(event) =>
                setPreferences((current) => ({
                  ...current,
                  soul: { ...current.soul, boundaries: event.target.value },
                }))
              }
            />
          </label>
        </div>
      )}

      {section === "activity" && (
        <div className="agent-settings__activity">
          <div className="agent-settings__info">
            <ShieldCheck size={20} />
            <div>
              <strong>Permission-enforced audit trail</strong>
              <p>
                Normal work is available to company members. Destructive actions
                are owner-only. Prompts, file contents, API keys, and email
                contents are never stored in this log.
              </p>
            </div>
          </div>
          {loading ? (
            <p>Loading activity…</p>
          ) : activity.length === 0 ? (
            <div className="agent-settings__empty">
              <Activity size={22} />
              <p>No Chappie tool activity recorded yet.</p>
            </div>
          ) : (
            <div className="agent-settings__activity-list">
              {activity.map((item, index) => (
                <article
                  className="agent-settings__activity-row"
                  key={`${item.createdAt}-${item.tool}-${index}`}
                >
                  <div>
                    <strong>{item.tool.replace(/_/g, " ")}</strong>
                    <span>
                      {item.capability} · {item.role}
                    </span>
                  </div>
                  <div>
                    <span
                      className={`agent-settings__outcome agent-settings__outcome--${item.outcome}`}
                    >
                      {item.outcome}
                    </span>
                    <time>
                      {new Date(item.createdAt * 1000).toLocaleString()}
                    </time>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {section === "memory" && (
        <div className="agent-settings__activity">
          <div className="agent-settings__info">
            <Brain size={20} />
            <div>
              <strong>Evolving, private memory</strong>
              <p>
                Chappie combines relevant historical chats, evolving
                conversation summaries, and durable facts. Secrets and
                authentication data are excluded. Memory is isolated to your
                account.
              </p>
            </div>
          </div>
          {loading ? (
            <p>Loading memory…</p>
          ) : memories.length === 0 ? (
            <div className="agent-settings__empty">
              <Brain size={22} />
              <p>Memory will grow as you work with Chappie.</p>
            </div>
          ) : (
            <div className="agent-settings__activity-list">
              {memories.map((item) => (
                <article className="agent-settings__memory-row" key={item.id}>
                  <div>
                    <span className="agent-settings__memory-kind">
                      {item.kind}
                    </span>
                    <p>{item.content}</p>
                    <small>
                      {item.confidence}% confidence · Updated{" "}
                      {new Date(item.updated_at * 1000).toLocaleString()}
                    </small>
                  </div>
                  <button
                    type="button"
                    className="btn agent-settings__danger"
                    onClick={() =>
                      void agentApi(`/memory/${encodeURIComponent(item.id)}`, {
                        method: "DELETE",
                      })
                        .then(() =>
                          setMemories((current) =>
                            current.filter((memory) => memory.id !== item.id),
                          ),
                        )
                        .catch((reason) =>
                          setError(
                            reason instanceof Error
                              ? reason.message
                              : "Memory could not be removed.",
                          ),
                        )
                    }
                  >
                    Forget
                  </button>
                </article>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
