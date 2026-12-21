import {
  Bot,
  BriefcaseBusiness,
  Check,
  ClipboardList,
  Goal,
  Megaphone,
  Save,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Target,
  UserRound,
} from "lucide-react";

export type SoulSettings = {
  name: string;
  roleFunction: string;
  active: boolean;
  role: string;
  tone: string;
  instructions: string;
  boundaries: string;
  personality: {
    proactivity: number;
    detailFocus: number;
    creativity: number;
    formality: number;
  };
  capabilities: string[];
  template: string;
};

type Props = {
  value: SoulSettings;
  loading: boolean;
  saving: boolean;
  onChange: (value: SoulSettings) => void;
  onSave: () => void;
};

const CAPABILITIES = [
  ["crm", "Access CRM & Contacts"],
  ["tasks", "Manage Tasks & Projects"],
  ["email", "Read & Send Emails"],
  ["calendar", "Schedule & Manage Meetings"],
  ["files", "Work with Company Files"],
  ["integrations", "Use Connected Integrations"],
  ["documents", "Create & Edit Documents"],
  ["automation", "Run Automations & Workflows"],
] as const;

const TEMPLATES: Record<string, Partial<SoulSettings>> = {
  executive: {
    roleFunction: "Executive Assistant",
    role: "Help the team work accurately across CRM, tasks, projects, and meetings.",
    tone: "Direct, professional, concise, and honest.",
    instructions: "Explain uncertainty clearly and confirm important changes before acting.",
  },
  sales: {
    roleFunction: "Sales & Outreach",
    role: "Qualify leads, strengthen follow-up, and keep the sales pipeline moving.",
    tone: "Confident, helpful, persuasive, and respectful.",
    instructions: "Prioritize high-intent opportunities, personalize outreach, and record every material customer interaction.",
  },
  marketing: {
    roleFunction: "Marketing Manager",
    role: "Plan, create, and analyze campaigns that generate qualified demand.",
    tone: "Clear, creative, audience-aware, and evidence-led.",
    instructions: "Use brand-consistent messaging, validate claims, and connect recommendations to measurable outcomes.",
  },
  operations: {
    roleFunction: "Operations Lead",
    role: "Keep people, processes, data, and execution organized and reliable.",
    tone: "Structured, decisive, calm, and precise.",
    instructions: "Surface blockers early, document decisions, and favor repeatable processes with clear owners.",
  },
  project: {
    roleFunction: "Project Manager",
    role: "Coordinate projects, owners, deadlines, risks, and stakeholder updates.",
    tone: "Organized, collaborative, concise, and accountable.",
    instructions: "Confirm scope and dependencies, maintain clear next actions, and escalate schedule risks early.",
  },
  custom: { roleFunction: "Custom" },
};

const TEMPLATE_LABELS = [
  ["executive", "Executive Assistant", BriefcaseBusiness],
  ["sales", "Sales & Outreach", Target],
  ["marketing", "Marketing Manager", Megaphone],
  ["operations", "Operations Lead", ClipboardList],
  ["project", "Project Manager", Goal],
  ["custom", "Custom Template", SlidersHorizontal],
] as const;

export function SoulPanel({ value, loading, saving, onChange, onSave }: Props) {
  const update = <K extends keyof SoulSettings>(key: K, next: SoulSettings[K]) =>
    onChange({ ...value, [key]: next });

  const toggleCapability = (id: string) =>
    update(
      "capabilities",
      value.capabilities.includes(id)
        ? value.capabilities.filter((item) => item !== id)
        : [...value.capabilities, id],
    );

  const applyTemplate = (id: string) => {
    const template = TEMPLATES[id];
    onChange({ ...value, ...template, template: id });
  };

  return (
    <div className="soul-page">
      <header className="soul-hero">
        <div className="soul-hero__title">
          <span><Bot /></span>
          <div>
            <small>AGENT SETTINGS</small>
            <h1>Soul</h1>
            <p>Define your agent&apos;s identity, behavior, communication style, and operating boundaries.</p>
          </div>
        </div>
        <button onClick={onSave} disabled={loading || saving}>
          <Save /> {saving ? "Saving…" : "Save Changes"}
        </button>
      </header>

      <div className="soul-layout">
        <section className="soul-identity">
          <header>
            <span><Sparkles /></span>
            <div><h2>Agent Identity</h2><p>Set the core purpose, role, and focus for Chappie.</p></div>
            <div className="soul-status"><b>Status</b><i className={value.active ? "is-active" : ""}>{value.active ? "Active" : "Paused"}</i>
              <button className={`soul-switch ${value.active ? "is-on" : ""}`} onClick={() => update("active", !value.active)} aria-label="Toggle Soul"><span /></button>
            </div>
          </header>
          <div className="soul-fields-row">
            <label><b>Agent Name</b><span><Bot /><input value={value.name} maxLength={80} onChange={(e) => update("name", e.target.value)} /></span></label>
            <label><b>Role / Function</b><select value={value.roleFunction} onChange={(e) => update("roleFunction", e.target.value)}>
              {["Executive Assistant", "Sales & Outreach", "Marketing Manager", "Operations Lead", "Project Manager", "Custom"].map((item) => <option key={item}>{item}</option>)}
            </select></label>
          </div>
          <SoulText icon={<Target />} title="Primary Role" description="The main purpose and responsibilities for this agent." value={value.role} onChange={(next) => update("role", next)} />
          <SoulText icon={<UserRound />} title="Tone & Communication Style" description="How the agent should sound and interact." value={value.tone} onChange={(next) => update("tone", next)} />
          <SoulText icon={<ClipboardList />} title="Operating Instructions" description="Key guidelines, decision approach, and process rules." value={value.instructions} onChange={(next) => update("instructions", next)} />
          <SoulText icon={<ShieldCheck />} title="Non-Negotiable Boundaries" description="Limits, restrictions, and actions the agent must not take." value={value.boundaries} onChange={(next) => update("boundaries", next)} />
        </section>

        <aside className="soul-side">
          <section className="soul-card soul-personality">
            <header><span><UserRound /></span><div><h2>Personality & Behavior</h2><p>Fine-tune how Soul thinks, responds, and collaborates.</p></div></header>
            {([[
              "proactivity", "Proactivity"], ["detailFocus", "Detail Focus"], ["creativity", "Creativity"], ["formality", "Formality"]] as const).map(([key, label]) => (
              <label key={key}><b>{label}</b><input type="range" min="0" max="100" step="5" value={value.personality[key]} onChange={(e) => update("personality", { ...value.personality, [key]: Number(e.target.value) })} /><strong>{value.personality[key]}%</strong></label>
            ))}
          </section>
          <section className="soul-card soul-capabilities">
            <header><span><SlidersHorizontal /></span><div><h2>Capabilities</h2><p>What Soul is allowed to do.</p></div></header>
            <div>{CAPABILITIES.map(([id, label]) => <label key={id}><input type="checkbox" checked={value.capabilities.includes(id)} onChange={() => toggleCapability(id)} /><span>{label}</span></label>)}</div>
          </section>
          <section className="soul-card soul-templates">
            <header><span><Sparkles /></span><div><h2>Quick Setup Templates</h2><p>Apply a pre-built configuration and customize as needed.</p></div></header>
            <div>{TEMPLATE_LABELS.map(([id, label, Icon]) => <button key={id} className={value.template === id ? "is-active" : ""} onClick={() => applyTemplate(id)}><Icon /><span>{label}</span>{value.template === id && <Check />}</button>)}</div>
          </section>
        </aside>
      </div>
    </div>
  );
}

function SoulText({ icon, title, description, value, onChange }: { icon: React.ReactNode; title: string; description: string; value: string; onChange: (value: string) => void }) {
  return <label className="soul-text"><span className="soul-text__icon">{icon}</span><span className="soul-text__copy"><b>{title}</b><small>{description}</small><textarea rows={3} maxLength={4000} value={value} onChange={(e) => onChange(e.target.value)} /></span></label>;
}
