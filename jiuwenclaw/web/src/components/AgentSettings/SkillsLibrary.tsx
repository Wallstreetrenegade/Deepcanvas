import { useMemo, useState } from "react";
import {
  BarChart3,
  Bot,
  BrainCircuit,
  BriefcaseBusiness,
  CalendarDays,
  CheckCircle2,
  Code2,
  FileText,
  Grid2X2,
  Image,
  Mail,
  Megaphone,
  MessageCircle,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Workflow,
  Wrench,
  X,
} from "lucide-react";

type Category =
  | "research"
  | "documents"
  | "sales"
  | "marketing"
  | "communication"
  | "productivity"
  | "finance"
  | "development"
  | "automation"
  | "creative";
type Skill = {
  id: string;
  name: string;
  description: string;
  category: Category;
  icon: typeof Search;
  builtIn?: boolean;
  tags: string[];
};
type CustomSkill = {
  id: string;
  name: string;
  description: string;
  instructions: string;
  enabled: boolean;
};
type Props = {
  enabledSkills: string[];
  customSkills: CustomSkill[];
  saving: boolean;
  onToggle: (skillId: string, enabled: boolean) => void;
  onCreate: (skill: Omit<CustomSkill, "id" | "enabled">) => void;
  onDeleteCustom: (skillId: string) => void;
};

const CATEGORIES: Array<{ id: Category; name: string; icon: typeof Search }> = [
  { id: "research", name: "Research & Intelligence", icon: Search },
  { id: "documents", name: "Documents & Files", icon: FileText },
  { id: "sales", name: "Sales & CRM", icon: BriefcaseBusiness },
  { id: "marketing", name: "Marketing", icon: Megaphone },
  { id: "communication", name: "Communication", icon: MessageCircle },
  { id: "productivity", name: "Productivity", icon: CalendarDays },
  { id: "finance", name: "Finance & Analytics", icon: BarChart3 },
  { id: "development", name: "Development", icon: Code2 },
  { id: "automation", name: "Automation", icon: Workflow },
  { id: "creative", name: "Creative Studio", icon: Image },
];
const skill = (
  id: string,
  name: string,
  description: string,
  category: Category,
  icon: typeof Search,
  tags: string[],
  builtIn = false,
): Skill => ({ id, name, description, category, icon, tags, builtIn });
const SKILLS: Skill[] = [
  skill(
    "deep-research",
    "Deep Research",
    "Investigate complex topics and produce source-backed findings.",
    "research",
    Search,
    ["Research", "Web"],
    true,
  ),
  skill(
    "competitor-analysis",
    "Competitor Analysis",
    "Compare competitors, positioning, offers, and market presence.",
    "research",
    BriefcaseBusiness,
    ["Research", "Strategy"],
  ),
  skill(
    "market-research",
    "Market Research",
    "Analyze audiences, trends, demand, and market opportunities.",
    "research",
    BarChart3,
    ["Research", "Data"],
  ),
  skill(
    "website-analysis",
    "Website Analysis",
    "Review websites for structure, messaging, conversion, and risk.",
    "research",
    Search,
    ["Research", "Web"],
  ),
  skill(
    "pdf-creation",
    "PDF Creation",
    "Create polished proposals, reports, guides, and downloadable PDFs.",
    "documents",
    FileText,
    ["Documents", "PDF"],
    true,
  ),
  skill(
    "spreadsheets",
    "Spreadsheets",
    "Create, organize, analyze, and update spreadsheet data.",
    "documents",
    Grid2X2,
    ["Documents", "Data"],
  ),
  skill(
    "presentations",
    "Presentations",
    "Build structured slide decks and executive presentations.",
    "documents",
    FileText,
    ["Documents", "Creative"],
  ),
  skill(
    "document-analysis",
    "Document Analysis",
    "Extract, compare, summarize, and validate business documents.",
    "documents",
    FileText,
    ["Documents", "Research"],
    true,
  ),
  skill(
    "ocr",
    "OCR",
    "Read scanned documents and convert images into usable text.",
    "documents",
    Search,
    ["Documents", "Vision"],
  ),
  skill(
    "lead-qualification",
    "Lead Qualification",
    "Evaluate lead fit, intent, urgency, and next-best action.",
    "sales",
    BriefcaseBusiness,
    ["Sales", "CRM"],
    true,
  ),
  skill(
    "sales-coaching",
    "Sales Coaching",
    "Review conversations and provide practical coaching guidance.",
    "sales",
    Bot,
    ["Sales", "Coaching"],
  ),
  skill(
    "pipeline-analysis",
    "Pipeline Analysis",
    "Identify pipeline risks, bottlenecks, and revenue opportunities.",
    "sales",
    BarChart3,
    ["Sales", "Data"],
  ),
  skill(
    "follow-up-drafting",
    "Follow-Up Drafting",
    "Create personalized email, SMS, and call follow-ups.",
    "sales",
    Mail,
    ["Sales", "Communication"],
  ),
  skill(
    "ad-copywriting",
    "Ad Copywriting",
    "Write focused advertising copy for multiple platforms.",
    "marketing",
    Megaphone,
    ["Marketing", "Creative"],
  ),
  skill(
    "campaign-analysis",
    "Campaign Analysis",
    "Analyze campaign performance and recommend improvements.",
    "marketing",
    BarChart3,
    ["Marketing", "Data"],
  ),
  skill(
    "seo-analysis",
    "SEO Analysis",
    "Review keywords, content, technical signals, and search opportunity.",
    "marketing",
    Search,
    ["Marketing", "Web"],
  ),
  skill(
    "content-creation",
    "Content Creation",
    "Create articles, posts, emails, landing pages, and scripts.",
    "marketing",
    Sparkles,
    ["Marketing", "Creative"],
  ),
  skill(
    "email-drafting",
    "Email Drafting",
    "Draft clear, professional emails in the user’s voice.",
    "communication",
    Mail,
    ["Communication", "Email"],
    true,
  ),
  skill(
    "inbox-management",
    "Inbox Management",
    "Search, prioritize, summarize, and organize connected email.",
    "communication",
    Mail,
    ["Communication", "Email"],
  ),
  skill(
    "meeting-summaries",
    "Meeting Summaries",
    "Turn meeting content into decisions, notes, and action items.",
    "communication",
    MessageCircle,
    ["Communication", "Meetings"],
  ),
  skill(
    "call-transcription",
    "Call Transcription",
    "Transcribe calls and extract outcomes, risks, and follow-ups.",
    "communication",
    MessageCircle,
    ["Communication", "Calls"],
  ),
  skill(
    "task-management",
    "Task Management",
    "Create, organize, assign, and track tasks and projects.",
    "productivity",
    CheckCircle2,
    ["Productivity", "Tasks"],
    true,
  ),
  skill(
    "calendar-scheduling",
    "Calendar Scheduling",
    "Read availability and safely create or update calendar events.",
    "productivity",
    CalendarDays,
    ["Productivity", "Calendar"],
    true,
  ),
  skill(
    "daily-briefings",
    "Daily Briefings",
    "Prepare focused daily priorities, schedules, and business updates.",
    "productivity",
    CalendarDays,
    ["Productivity", "Planning"],
  ),
  skill(
    "reminders",
    "Reminders",
    "Create timely reminders for tasks, leads, meetings, and deadlines.",
    "productivity",
    CheckCircle2,
    ["Productivity", "Tasks"],
  ),
  skill(
    "revenue-reporting",
    "Revenue Reporting",
    "Summarize revenue, sales movement, and performance trends.",
    "finance",
    BarChart3,
    ["Finance", "Reporting"],
  ),
  skill(
    "expense-analysis",
    "Expense Analysis",
    "Categorize spending and identify cost patterns and anomalies.",
    "finance",
    BarChart3,
    ["Finance", "Data"],
  ),
  skill(
    "forecasting",
    "Forecasting",
    "Build projections from historical and pipeline data.",
    "finance",
    BrainCircuit,
    ["Finance", "Forecasting"],
  ),
  skill(
    "kpi-monitoring",
    "KPI Monitoring",
    "Track core metrics and highlight changes requiring attention.",
    "finance",
    BarChart3,
    ["Finance", "Monitoring"],
  ),
  skill(
    "code-generation",
    "Code Generation",
    "Create maintainable application code from clear requirements.",
    "development",
    Code2,
    ["Development", "Code"],
  ),
  skill(
    "debugging",
    "Debugging",
    "Diagnose failures, isolate root causes, and propose verified fixes.",
    "development",
    Wrench,
    ["Development", "Code"],
  ),
  skill(
    "api-integration",
    "API Integration",
    "Connect approved services with secure, tested API workflows.",
    "development",
    Code2,
    ["Development", "API"],
  ),
  skill(
    "sql-queries",
    "SQL Queries",
    "Write and review safe queries for business data analysis.",
    "development",
    Grid2X2,
    ["Development", "Data"],
  ),
  skill(
    "workflow-builder",
    "Workflow Builder",
    "Design repeatable multi-application business workflows.",
    "automation",
    Workflow,
    ["Automation", "Workflow"],
  ),
  skill(
    "scheduled-tasks",
    "Scheduled Tasks",
    "Run approved work automatically at defined times.",
    "automation",
    CalendarDays,
    ["Automation", "Schedule"],
  ),
  skill(
    "event-triggers",
    "Event Triggers",
    "Start workflows from approved application and data events.",
    "automation",
    Sparkles,
    ["Automation", "Events"],
  ),
  skill(
    "multi-step-execution",
    "Multi-Step Execution",
    "Coordinate complex work with checks between each step.",
    "automation",
    Workflow,
    ["Automation", "Agent"],
  ),
  skill(
    "image-generation",
    "Image Generation",
    "Create original images and campaign-ready visual concepts.",
    "creative",
    Image,
    ["Creative", "Images"],
  ),
  skill(
    "graphic-design",
    "Graphic Design",
    "Prepare visual layouts, brand concepts, and design direction.",
    "creative",
    Image,
    ["Creative", "Design"],
  ),
  skill(
    "video-scripting",
    "Video Scripting",
    "Write structured short-form and long-form video scripts.",
    "creative",
    FileText,
    ["Creative", "Video"],
  ),
  skill(
    "voice-generation",
    "Voice Generation",
    "Create approved voice content for business media.",
    "creative",
    MessageCircle,
    ["Creative", "Audio"],
  ),
];

export function SkillsLibrary({
  enabledSkills,
  customSkills,
  saving,
  onToggle,
  onCreate,
  onDeleteCustom,
}: Props) {
  const [category, setCategory] = useState<Category | "all">("all");
  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState({
    name: "",
    description: "",
    instructions: "",
  });
  const enabled = useMemo(() => new Set(enabledSkills), [enabledSkills]);
  const isEnabled = (entry: Skill) => entry.builtIn || enabled.has(entry.id);
  const filtered = SKILLS.filter(
    (entry) =>
      (category === "all" || entry.category === category) &&
      (!search.trim() ||
        `${entry.name} ${entry.description} ${entry.tags.join(" ")}`
          .toLowerCase()
          .includes(search.trim().toLowerCase())),
  );
  const visibleCustom = customSkills.filter(
    (entry) =>
      category === "all" &&
      (!search.trim() ||
        `${entry.name} ${entry.description} ${entry.instructions}`
          .toLowerCase()
          .includes(search.trim().toLowerCase())),
  );
  const enabledCount =
    SKILLS.filter(isEnabled).length +
    customSkills.filter((entry) => entry.enabled).length;
  const builtInCount = SKILLS.filter((entry) => entry.builtIn).length;

  return (
    <div className="skills-library">
      <section className="skills-hero">
        <div className="skills-hero__title">
          <span>
            <Sparkles />
          </span>
          <div>
            <small>AGENT SETTINGS</small>
            <h1>Skills</h1>
            <p>
              Configure the capabilities, automations, and tools Chappie can
              use.
            </p>
          </div>
        </div>
        <div className="skills-stats">
          <div>
            <Sparkles />
            <strong>{SKILLS.length + customSkills.length}</strong>
            <span>Total Skills</span>
          </div>
          <div>
            <CheckCircle2 />
            <strong>{enabledCount}</strong>
            <span>Enabled</span>
          </div>
          <div>
            <ShieldCheck />
            <strong>{builtInCount}</strong>
            <span>Built-in</span>
          </div>
          <div>
            <Grid2X2 />
            <strong>{customSkills.length}</strong>
            <span>Custom</span>
          </div>
        </div>
      </section>
      <section className="skills-toolbar">
        <div className="skills-filters">
          <button
            className={category === "all" ? "is-active" : ""}
            onClick={() => setCategory("all")}
          >
            <Grid2X2 />
            All Skills ({SKILLS.length + customSkills.length})
          </button>
          {CATEGORIES.map((entry) => {
            const Icon = entry.icon;
            return (
              <button
                key={entry.id}
                className={category === entry.id ? "is-active" : ""}
                onClick={() => setCategory(entry.id)}
              >
                <Icon />
                {entry.name} (
                {SKILLS.filter((value) => value.category === entry.id).length})
              </button>
            );
          })}
        </div>
        <div className="skills-toolbar__actions">
          <label>
            <Search />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search skills..."
            />
          </label>
          <button onClick={() => setCreating(true)}>
            <Plus />
            Create Skill
          </button>
        </div>
      </section>
      <section className="skills-grid">
        {filtered.map((entry) => {
          const Icon = entry.icon,
            active = isEnabled(entry);
          return (
            <article key={entry.id}>
              <span className={`skills-tile-icon is-${entry.category}`}>
                <Icon />
              </span>
              <div className="skills-tile-copy">
                <strong>{entry.name}</strong>
                <p>{entry.description}</p>
                <div>
                  {entry.tags.map((tag) => (
                    <span key={tag}>{tag}</span>
                  ))}
                </div>
              </div>
              <button
                className={`skills-switch ${active ? "is-on" : ""}`}
                disabled={entry.builtIn || saving}
                aria-pressed={active}
                aria-label={`${active ? "Disable" : "Enable"} ${entry.name}`}
                onClick={() => onToggle(entry.id, !active)}
              >
                <span />
              </button>
              <small>
                {entry.builtIn ? "Built-in" : active ? "Enabled" : "Optional"}
              </small>
            </article>
          );
        })}
        {visibleCustom.map((entry) => (
          <article key={entry.id}>
            <span className="skills-tile-icon is-automation">
              <Sparkles />
            </span>
            <div className="skills-tile-copy">
              <strong>{entry.name}</strong>
              <p>{entry.description || entry.instructions}</p>
              <div>
                <span>Custom</span>
                <span>Agent</span>
              </div>
            </div>
            <button
              className="skills-custom-delete"
              disabled={saving}
              onClick={() => onDeleteCustom(entry.id)}
              aria-label={`Delete ${entry.name}`}
            >
              <Trash2 />
            </button>
            <small>Custom</small>
          </article>
        ))}
      </section>
      {!filtered.length && (
        <div className="skills-empty">
          <Search />
          <strong>No skills found</strong>
          <span>Try another search or category.</span>
        </div>
      )}
      <footer className="skills-permission">
        <ShieldCheck />
        <div>
          <strong>Permission-controlled capabilities</strong>
          <p>
            Built-in safety skills remain available. Optional skills are scoped
            to this account and still require authorized connections and
            confirmation for consequential actions.
          </p>
        </div>
      </footer>
      {creating && (
        <div
          className="skills-modal"
          role="dialog"
          aria-modal="true"
          aria-label="Create custom skill"
        >
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (!draft.name.trim() || !draft.instructions.trim()) return;
              onCreate({
                name: draft.name.trim(),
                description: draft.description.trim(),
                instructions: draft.instructions.trim(),
              });
              setDraft({ name: "", description: "", instructions: "" });
              setCreating(false);
            }}
          >
            <header>
              <div>
                <h2>Create Custom Skill</h2>
                <p>
                  Give Chappie reusable workspace-specific operating
                  instructions.
                </p>
              </div>
              <button type="button" onClick={() => setCreating(false)}>
                <X />
              </button>
            </header>
            <label>
              Name
              <input
                value={draft.name}
                maxLength={80}
                onChange={(event) =>
                  setDraft((value) => ({ ...value, name: event.target.value }))
                }
                placeholder="Example: Customer renewal review"
                required
              />
            </label>
            <label>
              Description
              <input
                value={draft.description}
                maxLength={300}
                onChange={(event) =>
                  setDraft((value) => ({
                    ...value,
                    description: event.target.value,
                  }))
                }
                placeholder="What this skill helps accomplish"
              />
            </label>
            <label>
              Instructions
              <textarea
                value={draft.instructions}
                maxLength={2000}
                onChange={(event) =>
                  setDraft((value) => ({
                    ...value,
                    instructions: event.target.value,
                  }))
                }
                placeholder="Explain the process, standards, and expected output…"
                required
              />
            </label>
            <footer>
              <button type="button" onClick={() => setCreating(false)}>
                Cancel
              </button>
              <button
                type="submit"
                disabled={
                  saving || !draft.name.trim() || !draft.instructions.trim()
                }
              >
                <Plus />
                Create & Enable
              </button>
            </footer>
          </form>
        </div>
      )}
    </div>
  );
}
