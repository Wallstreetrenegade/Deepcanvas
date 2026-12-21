import { useMemo, useRef, useState } from "react";
import {
  BookOpen, BrainCircuit, BriefcaseBusiness, CheckCircle2, Database,
  Download, Edit3, FolderKanban, Goal, Import, MoreHorizontal, Plus,
  Search, Settings2, Tag, Trash2, Upload, Users, Workflow, X,
} from "lucide-react";

export type MemoryRecord = {
  id: string;
  kind: string;
  content: string;
  confidence: number;
  created_at: number;
  updated_at: number;
};

type Props = {
  memories: MemoryRecord[];
  loading: boolean;
  onForget: (id: string) => Promise<void>;
  onAdd: (kind: string, content: string, confidence: number) => Promise<void>;
};

const FILTERS = [
  ["all", "All Memory", BrainCircuit], ["project", "Projects", FolderKanban],
  ["workflow", "Workflows", Workflow], ["people", "People", Users],
  ["preference", "Preferences", Settings2], ["knowledge", "Knowledge", BookOpen],
] as const;

const kindGroup = (kind: string) => {
  const clean = kind.toLowerCase();
  if (clean === "relationship" || clean === "profile") return "people";
  if (clean === "decision" || clean === "goal") return "knowledge";
  return clean;
};

const kindIcon = (kind: string) => {
  const group = kindGroup(kind);
  return group === "project" ? FolderKanban : group === "workflow" ? Workflow
    : group === "people" ? Users : group === "preference" ? Settings2
      : kind === "goal" ? Goal : BookOpen;
};

const titleFor = (item: MemoryRecord) => {
  const text = item.content.replace(/^[\s\-•]+/, "").trim();
  const first = text.split(/[.!?;:\n]/)[0].trim();
  return (first.length > 54 ? `${first.slice(0, 51)}…` : first) || "Saved memory";
};

export function MemoryPanel({ memories, loading, onForget, onAdd }: Props) {
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [enabled, setEnabled] = useState(() => localStorage.getItem("dc_memory_enabled") !== "false");
  const [retention, setRetention] = useState(() => localStorage.getItem("dc_memory_retention") || "Always");
  const [privacy, setPrivacy] = useState(() => localStorage.getItem("dc_memory_privacy") || "Private (My Account)");
  const [cleanup, setCleanup] = useState(() => localStorage.getItem("dc_memory_cleanup") || "After 365 Days");
  const [adding, setAdding] = useState(false);
  const [addKind, setAddKind] = useState("project");
  const [addContent, setAddContent] = useState("");
  const [busy, setBusy] = useState(false);
  const importRef = useRef<HTMLInputElement>(null);

  const filtered = useMemo(() => memories.filter((item) => {
    const matchesFilter = filter === "all" || kindGroup(item.kind) === filter;
    const needle = query.trim().toLowerCase();
    return matchesFilter && (!needle || item.content.toLowerCase().includes(needle) || item.kind.toLowerCase().includes(needle));
  }), [filter, memories, query]);
  const counts = useMemo(() => ({
    projects: memories.filter((item) => kindGroup(item.kind) === "project").length,
    workflows: memories.filter((item) => kindGroup(item.kind) === "workflow").length,
    people: memories.filter((item) => kindGroup(item.kind) === "people").length,
    preferences: memories.filter((item) => kindGroup(item.kind) === "preference").length,
    knowledge: memories.filter((item) => kindGroup(item.kind) === "knowledge").length,
  }), [memories]);
  const confidence = memories.length ? Math.round(memories.reduce((sum, item) => sum + item.confidence, 0) / memories.length) : 0;

  const saveSetting = (key: string, value: string) => {
    localStorage.setItem(key, value);
  };
  const exportMemory = () => {
    const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), memories }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url; anchor.download = `deep-canvas-memory-${new Date().toISOString().slice(0, 10)}.json`; anchor.click();
    URL.revokeObjectURL(url);
  };
  const importMemory = async (file?: File) => {
    if (!file) return;
    const data = JSON.parse(await file.text()) as { memories?: Array<Partial<MemoryRecord>> };
    const rows = Array.isArray(data.memories) ? data.memories : [];
    setBusy(true);
    try {
      for (const row of rows) {
        if (String(row.content || "").trim()) await onAdd(String(row.kind || "project"), String(row.content), Number(row.confidence || 80));
      }
    } finally { setBusy(false); if (importRef.current) importRef.current.value = ""; }
  };

  return <div className="memory-page">
    <header className="memory-hero">
      <div className="memory-hero__title"><span><BrainCircuit /></span><div><small>AGENT SETTINGS</small><h1>Memory</h1><p>Chappie&apos;s persistent knowledge, context, and learned preferences across your workspace.</p></div></div>
      <div className="memory-stats">
        <div><BrainCircuit /><strong>{memories.length}</strong><span>Total Memories</span></div>
        <div><Tag /><strong>{counts.projects}</strong><span>Projects</span></div>
        <div><Database /><strong>{counts.workflows}</strong><span>Workflows</span></div>
        <div><CheckCircle2 /><strong>{confidence}%</strong><span>Confidence</span></div>
      </div>
    </header>

    <div className="memory-toolbar">
      <nav>{FILTERS.map(([id, label, Icon]) => <button key={id} className={filter === id ? "is-active" : ""} onClick={() => setFilter(id)}><Icon />{label}</button>)}</nav>
      <div><label><Search /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search memory…" /></label><button className="memory-primary" onClick={() => setAdding(true)}><Plus />Add Memory</button></div>
    </div>

    <main className="memory-layout">
      <section className="memory-table">
        <div className="memory-table__head"><span></span><span>Memory</span><span>Type</span><span>Confidence</span><span>Updated</span><span></span></div>
        {loading ? <div className="memory-empty"><BrainCircuit />Loading memory…</div> : filtered.length === 0 ? <div className="memory-empty"><BrainCircuit />No memories found.</div> : filtered.map((item) => {
          const Icon = kindIcon(item.kind);
          return <article className="memory-row" key={item.id}>
            <input type="checkbox" aria-label={`Select ${titleFor(item)}`} />
            <div className="memory-row__copy"><span className={`memory-kind-icon is-${kindGroup(item.kind)}`}><Icon /></span><div><strong>{titleFor(item)}</strong><p>{item.content}</p></div></div>
            <span className={`memory-type is-${kindGroup(item.kind)}`}><Icon />{item.kind}</span>
            <div className="memory-confidence"><i><b style={{ width: `${item.confidence}%` }} /></i><strong>{item.confidence}%</strong></div>
            <time>{new Date(item.updated_at * 1000).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}<small>{new Date(item.updated_at * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</small></time>
            <div className="memory-actions"><button title="Edit memory" onClick={() => { setAddKind(item.kind); setAddContent(item.content); setAdding(true); }}><Edit3 /></button><button title="Forget memory" onClick={() => void onForget(item.id)}><Trash2 /></button><button title="More options"><MoreHorizontal /></button></div>
          </article>;
        })}
      </section>

      <aside className="memory-side">
        <section><header><BrainCircuit /><div><h2>Memory Controls</h2><p>Enable long-term memory and context retention.</p></div><button className={`memory-toggle ${enabled ? "is-on" : ""}`} onClick={() => { const next = !enabled; setEnabled(next); saveSetting("dc_memory_enabled", String(next)); }}><span /></button></header>
          <label><span><Database />Retention Period</span><select value={retention} onChange={(e) => { setRetention(e.target.value); saveSetting("dc_memory_retention", e.target.value); }}><option>Always</option><option>365 Days</option><option>90 Days</option></select></label>
          <label><span><BriefcaseBusiness />Privacy Level</span><select value={privacy} onChange={(e) => { setPrivacy(e.target.value); saveSetting("dc_memory_privacy", e.target.value); }}><option>Private (My Account)</option><option>Workspace Shared</option></select></label>
          <label><span><Trash2 />Auto-Cleanup</span><select value={cleanup} onChange={(e) => { setCleanup(e.target.value); saveSetting("dc_memory_cleanup", e.target.value); }}><option>After 365 Days</option><option>Never</option><option>After 90 Days</option></select></label>
        </section>
        <section><header><Database /><div><h2>Memory Insights</h2></div></header><div className="memory-insights"><span><FolderKanban />Projects <b>{counts.projects}</b></span><span><Workflow />Workflows <b>{counts.workflows}</b></span><span><Users />People &amp; Contacts <b>{counts.people}</b></span><span><Settings2 />Preferences <b>{counts.preferences}</b></span><span><BookOpen />Knowledge &amp; Notes <b>{counts.knowledge}</b></span></div></section>
        <section><header><Import /><div><h2>Import / Export</h2><p>Backup or move your memory data.</p></div></header><div className="memory-transfer"><button onClick={exportMemory}><Download />Export Memory</button><button disabled={busy} onClick={() => importRef.current?.click()}><Upload />Import Memory</button><input ref={importRef} hidden type="file" accept="application/json" onChange={(e) => void importMemory(e.target.files?.[0])} /></div></section>
      </aside>
    </main>

    {adding && <div className="memory-modal" role="dialog" aria-modal="true"><form onSubmit={(event) => { event.preventDefault(); if (!addContent.trim()) return; setBusy(true); void onAdd(addKind, addContent.trim(), 100).then(() => { setAdding(false); setAddContent(""); }).finally(() => setBusy(false)); }}><header><div><h2>Add Memory</h2><p>Save durable context Chappie should remember.</p></div><button type="button" onClick={() => setAdding(false)}><X /></button></header><label>Type<select value={addKind} onChange={(e) => setAddKind(e.target.value)}><option value="project">Project</option><option value="workflow">Workflow</option><option value="preference">Preference</option><option value="relationship">Person / Contact</option><option value="goal">Goal</option><option value="decision">Knowledge / Decision</option></select></label><label>Memory<textarea autoFocus rows={5} value={addContent} onChange={(e) => setAddContent(e.target.value)} placeholder="What should Chappie remember?" /></label><footer><button type="button" onClick={() => setAdding(false)}>Cancel</button><button className="memory-primary" disabled={busy || !addContent.trim()}><Plus />Save Memory</button></footer></form></div>}
  </div>;
}
