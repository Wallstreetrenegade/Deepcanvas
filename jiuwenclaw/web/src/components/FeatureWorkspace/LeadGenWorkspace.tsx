import { useEffect, useMemo, useState } from "react";
import {
  Archive,
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Filter,
  History,
  List,
  MapPin,
  Play,
  Plus,
  RotateCcw,
  Search,
  Settings2,
  Sparkles,
  SlidersHorizontal,
  Tag,
  Target,
  UserPlus,
  Users,
} from "lucide-react";
import { useLeadGenStore } from "../../stores/leadGenStore";
import { useCrmStore } from "../../stores/crmStore";
import "./LeadGenWorkspace.css";

const SOURCES = [
  "Google Maps",
  "Yelp",
  "LinkedIn",
  "Google Search",
  "Bing",
  "Facebook",
  "Instagram",
  "YellowPages",
];
type LeadTab = "leads" | "saved" | "history" | "exports";
type ConfigTab = "scrape" | "enrich" | "filters" | "automation";

const SOURCE_MARKS: Record<string, { mark: string; className: string }> = {
  "Google Maps": { mark: "G", className: "google-maps" },
  Yelp: { mark: "✣", className: "yelp" },
  LinkedIn: { mark: "in", className: "linkedin" },
  "Google Search": { mark: "G", className: "google" },
  Bing: { mark: "b", className: "bing" },
  Facebook: { mark: "f", className: "facebook" },
  Instagram: { mark: "◎", className: "instagram" },
  YellowPages: { mark: "yp", className: "yellowpages" },
};

function SourceMark({ source }: { source: string }) {
  const meta = SOURCE_MARKS[source] || { mark: "•", className: "generic" };
  return (
    <span className={`leadgen-v2__source-mark is-${meta.className}`}>
      {meta.mark}
    </span>
  );
}

function csvCell(value: unknown) {
  const text = String(value ?? "");
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function LeadGenWorkspace({ onExit: _onExit }: { onExit: () => void }) {
  const hydrate = useLeadGenStore((state) => state.hydrate);
  const prospects = useLeadGenStore((state) => state.prospects);
  const campaigns = useLeadGenStore((state) => state.campaigns);
  const searchQuery = useLeadGenStore((state) => state.searchQuery);
  const setSearchQuery = useLeadGenStore((state) => state.setSearchQuery);
  const addProspect = useLeadGenStore((state) => state.addProspect);
  const addCampaign = useLeadGenStore((state) => state.addCampaign);
  const deleteCampaign = useLeadGenStore((state) => state.deleteCampaign);
  const deduplicateProspects = useLeadGenStore(
    (state) => state.deduplicateProspects,
  );
  const updateProspect = useLeadGenStore((state) => state.updateProspect);
  const addCrmLead = useCrmStore((state) => state.addLead);
  const flushCrmChanges = useCrmStore((state) => state.flushChanges);
  const [tab, setTab] = useState<LeadTab>("leads");
  const [selected, setSelected] = useState<string[]>([]);
  const [configTab, setConfigTab] = useState<ConfigTab>("scrape");
  const [configCollapsed, setConfigCollapsed] = useState(false);
  const [sources, setSources] = useState([
    "Google Maps",
    "Yelp",
    "LinkedIn",
    "Google Search",
  ]);
  const [keywords, setKeywords] = useState("");
  const [location, setLocation] = useState("");
  const [radius, setRadius] = useState("25 miles");
  const [industry, setIndustry] = useState("All Industries");
  const [businessSize, setBusinessSize] = useState("Any Size");
  const [rating, setRating] = useState("4.0+");
  const [maxLeads, setMaxLeads] = useState("500");
  const [searchSpeed, setSearchSpeed] = useState("Balanced");
  const [hasWebsite, setHasWebsite] = useState(true);
  const [hasPhone, setHasPhone] = useState(true);
  const [hasEmail, setHasEmail] = useState(true);
  const [openNow, setOpenNow] = useState(false);
  const [removeDuplicates, setRemoveDuplicates] = useState(true);
  const [enrichContactData, setEnrichContactData] = useState(true);
  const [autoVerifyEmail, setAutoVerifyEmail] = useState(false);
  const [pageSize, setPageSize] = useState(25);
  const [page, setPage] = useState(1);
  const [message, setMessage] = useState("");
  const [exportCount, setExportCount] = useState(0);
  const [manualOpen, setManualOpen] = useState(false);
  const [manual, setManual] = useState({
    name: "",
    company: "",
    phone: "",
    email: "",
    city: "",
    state: "",
    source: "Manual",
  });

  useEffect(() => {
    void hydrate();
  }, [hydrate]);
  const filtered = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return prospects;
    return prospects.filter((lead) =>
      [
        lead.name,
        lead.company,
        lead.phone,
        lead.email,
        lead.city,
        lead.state,
        lead.source,
      ]
        .join(" ")
        .toLowerCase()
        .includes(query),
    );
  }, [prospects, searchQuery]);
  const newToday = prospects.filter(
    (lead) =>
      lead.createdAt.slice(0, 10) === new Date().toISOString().slice(0, 10),
  ).length;
  const selectedLeads = prospects.filter((lead) => selected.includes(lead.id));
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const pagedLeads = filtered.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize,
  );

  useEffect(() => setPage(1), [searchQuery, pageSize]);

  const toggleSource = (source: string) =>
    setSources((current) =>
      current.includes(source)
        ? current.filter((item) => item !== source)
        : [...current, source],
    );
  const toggleAll = () =>
    setSelected(
      pagedLeads.length > 0 &&
        pagedLeads.every((lead) => selected.includes(lead.id))
        ? []
        : Array.from(
            new Set([...selected, ...pagedLeads.map((lead) => lead.id)]),
          ),
    );
  const exportLeads = () => {
    const rows = selectedLeads.length ? selectedLeads : filtered;
    if (!rows.length) {
      setMessage("There are no leads to export.");
      return;
    }
    const csv = [
      ["Name", "Company", "Phone", "Email", "City", "State", "Source", "Added"],
      ...rows.map((lead) => [
        lead.name,
        lead.company,
        lead.phone || "",
        lead.email,
        lead.city || "",
        lead.state || "",
        lead.source,
        lead.createdAt,
      ]),
    ]
      .map((row) => row.map(csvCell).join(","))
      .join("\n");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    link.download = `deep-canvas-leads-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
    setExportCount((count) => count + 1);
    setMessage(`Exported ${rows.length} lead${rows.length === 1 ? "" : "s"}.`);
  };
  const addToCrm = async () => {
    if (!selectedLeads.length) {
      setMessage("Select at least one lead first.");
      return;
    }
    let added = 0;
    selectedLeads.forEach((lead) => {
      if (
        addCrmLead({
          name: lead.name,
          leadName: lead.company || lead.role || "Lead Gen",
          company: lead.company,
          email: lead.email,
          phone: lead.phone || "",
          source: lead.source || "Lead Gen",
          stage: "new",
          status: "active",
          score: lead.score,
          address: [lead.city, lead.state].filter(Boolean).join(", "),
          website: lead.website || "",
          owner: "",
          nextAction: lead.nextAction,
          tags: lead.tags,
        })
      )
        added += 1;
    });
    if (added) await flushCrmChanges();
    setMessage(
      `Added ${added} lead${added === 1 ? "" : "s"} to CRM${added < selectedLeads.length ? `; ${selectedLeads.length - added} duplicate${selectedLeads.length - added === 1 ? "" : "s"} skipped` : ""}.`,
    );
  };
  const saveSearch = () => {
    if (!keywords.trim() || !location.trim()) {
      setMessage("Enter keywords and a location before starting a search.");
      return;
    }
    const campaign = addCampaign({
      name: `${keywords} · ${location}`,
      audience: `${industry}; ${businessSize}; ${rating}; ${radius}; sources: ${sources.join(", ") || "None"}; website: ${hasWebsite}; phone: ${hasPhone}; email: ${hasEmail}; open: ${openNow}`,
      offer: `Maximum ${maxLeads} leads; ${searchSpeed}; deduplicate: ${removeDuplicates}; enrich: ${enrichContactData}; verify email: ${autoVerifyEmail}`,
      channel: "Lead Scraper",
      status: "draft",
    });
    setMessage(
      campaign
        ? "Search configuration saved. Connect approved source APIs before collecting live results."
        : "Could not save this search.",
    );
  };
  const createManual = () => {
    const created = addProspect({
      ...manual,
      role: "",
      status: "new",
      score: 50,
      tags: [],
    });
    if (!created) {
      setMessage("A name is required.");
      return;
    }
    setManual({
      name: "",
      company: "",
      phone: "",
      email: "",
      city: "",
      state: "",
      source: "Manual",
    });
    setManualOpen(false);
    setMessage("Lead added.");
  };
  const resetConfiguration = () => {
    setIndustry("All Industries");
    setBusinessSize("Any Size");
    setRating("4.0+");
    setHasWebsite(true);
    setHasPhone(true);
    setHasEmail(true);
    setOpenNow(false);
    setRemoveDuplicates(true);
    setEnrichContactData(true);
    setAutoVerifyEmail(false);
  };

  return (
    <div className="leadgen-v2">
      <header className="leadgen-v2__header">
        <div className="leadgen-v2__title">
          <span>
            <Target />
          </span>
          <div>
            <small>Lead Generation</small>
            <h2>Lead Scraper & Generator</h2>
            <p>
              Find, organize, and build targeted lead lists from connected
              sources.
            </p>
          </div>
        </div>
        <div className="leadgen-v2__stats">
          <article>
            <Users />
            <span>
              Total Leads<strong>{prospects.length.toLocaleString()}</strong>
            </span>
          </article>
          <article>
            <CheckCircle2 />
            <span>
              New Today<strong>{newToday.toLocaleString()}</strong>
            </span>
          </article>
          <article>
            <Download />
            <span>
              Exports<strong>{exportCount}</strong>
            </span>
          </article>
        </div>
        <button
          className="leadgen-v2__new"
          onClick={() => {
            setKeywords("");
            setLocation("");
            resetConfiguration();
            setConfigTab("scrape");
          }}
        >
          <Plus />
          New Search
        </button>
      </header>
      {message && (
        <div className="leadgen-v2__message">
          {message}
          <button onClick={() => setMessage("")}>×</button>
        </div>
      )}
      <div
        className={`leadgen-v2__body${configCollapsed ? " is-config-collapsed" : ""}`}
      >
        <section className="leadgen-v2__results">
          <nav className="leadgen-v2__tabs">
            <button
              className={tab === "leads" ? "is-active" : ""}
              onClick={() => setTab("leads")}
            >
              <List />
              Leads ({prospects.length})
            </button>
            <button
              className={tab === "saved" ? "is-active" : ""}
              onClick={() => setTab("saved")}
            >
              <Archive />
              Saved Searches ({campaigns.length})
            </button>
            <button
              className={tab === "history" ? "is-active" : ""}
              onClick={() => setTab("history")}
            >
              <History />
              Search History
            </button>
            <button
              className={tab === "exports" ? "is-active" : ""}
              onClick={() => setTab("exports")}
            >
              <Download />
              Exports
            </button>
          </nav>
          {tab === "leads" ? (
            <>
              <div className="leadgen-v2__toolbar">
                <select
                  aria-label="Lead actions"
                  defaultValue=""
                  onChange={(event) => {
                    if (event.target.value === "manual") setManualOpen(true);
                    if (event.target.value === "crm") void addToCrm();
                    if (event.target.value === "export") exportLeads();
                    event.target.value = "";
                  }}
                >
                  <option value="" disabled>
                    Actions
                  </option>
                  <option value="manual">Add manual lead</option>
                  <option value="crm">Add selected to CRM</option>
                  <option value="export">Export selected</option>
                </select>
                <button onClick={() => void addToCrm()}>
                  <UserPlus />
                  Add to CRM
                </button>
                <button
                  onClick={() =>
                    setMessage(
                      selectedLeads.length
                        ? "Select a saved tag from the CRM after adding these leads."
                        : "Select at least one lead first.",
                    )
                  }
                >
                  <Tag />
                  Tag
                </button>
                <button onClick={exportLeads}>
                  <Download />
                  Export
                </button>
                <button
                  onClick={() =>
                    setMessage(
                      `Removed ${deduplicateProspects()} duplicate lead records.`,
                    )
                  }
                >
                  <RotateCcw />
                  Deduplicate
                </button>
                <button
                  onClick={() => {
                    selectedLeads.forEach((lead) =>
                      updateProspect(lead.id, { status: "researching" }),
                    );
                    setMessage(
                      `Queued ${selectedLeads.length} selected leads for verification.`,
                    );
                  }}
                >
                  <CheckCircle2 />
                  Verify Leads
                </button>
                <label>
                  <Search />
                  <input
                    value={searchQuery}
                    onChange={(event) => setSearchQuery(event.target.value)}
                    placeholder="Search leads..."
                  />
                </label>
              </div>
              <div className="leadgen-v2__table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>
                        <input
                          type="checkbox"
                          checked={
                            pagedLeads.length > 0 &&
                            pagedLeads.every((lead) =>
                              selected.includes(lead.id),
                            )
                          }
                          onChange={toggleAll}
                        />
                      </th>
                      <th>#</th>
                      <th>Name</th>
                      <th>Company</th>
                      <th>Phone</th>
                      <th>Email</th>
                      <th>City</th>
                      <th>State</th>
                      <th>Source</th>
                      <th>Added</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pagedLeads.map((lead, index) => (
                      <tr key={lead.id}>
                        <td>
                          <input
                            type="checkbox"
                            checked={selected.includes(lead.id)}
                            onChange={() =>
                              setSelected((current) =>
                                current.includes(lead.id)
                                  ? current.filter((id) => id !== lead.id)
                                  : [...current, lead.id],
                              )
                            }
                          />
                        </td>
                        <td>{(currentPage - 1) * pageSize + index + 1}</td>
                        <td>
                          <strong>{lead.name}</strong>
                        </td>
                        <td>{lead.company || "—"}</td>
                        <td>{lead.phone || "—"}</td>
                        <td>{lead.email || "—"}</td>
                        <td>{lead.city || "—"}</td>
                        <td>{lead.state || "—"}</td>
                        <td>
                          <span className="leadgen-v2__source">
                            <SourceMark source={lead.source} />
                            {lead.source}
                          </span>
                        </td>
                        <td>{new Date(lead.createdAt).toLocaleDateString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!filtered.length && (
                  <div className="leadgen-v2__empty">
                    <Users />
                    <strong>No leads yet</strong>
                    <span>
                      Add a lead or configure a connected source search.
                    </span>
                  </div>
                )}
              </div>
              <footer className="leadgen-v2__pagination">
                <label>
                  Show
                  <select
                    value={pageSize}
                    onChange={(event) =>
                      setPageSize(Number(event.target.value))
                    }
                  >
                    <option value={10}>10</option>
                    <option value={25}>25</option>
                    <option value={50}>50</option>
                    <option value={100}>100</option>
                  </select>
                </label>
                <span>
                  Showing{" "}
                  {filtered.length ? (currentPage - 1) * pageSize + 1 : 0}–
                  {Math.min(currentPage * pageSize, filtered.length)} of{" "}
                  {filtered.length.toLocaleString()} leads
                </span>
                <div>
                  <button
                    disabled={currentPage === 1}
                    onClick={() => setPage(currentPage - 1)}
                  >
                    <ChevronLeft />
                  </button>
                  {Array.from(
                    { length: Math.min(pageCount, 5) },
                    (_, index) => index + 1,
                  ).map((number) => (
                    <button
                      className={currentPage === number ? "is-active" : ""}
                      key={number}
                      onClick={() => setPage(number)}
                    >
                      {number}
                    </button>
                  ))}
                  {pageCount > 5 && <span>… {pageCount}</span>}
                  <button
                    disabled={currentPage === pageCount}
                    onClick={() => setPage(currentPage + 1)}
                  >
                    <ChevronRight />
                  </button>
                </div>
              </footer>
            </>
          ) : tab === "saved" || tab === "history" ? (
            <div className="leadgen-v2__saved">
              {campaigns.map((campaign) => (
                <article key={campaign.id}>
                  <div>
                    <strong>{campaign.name}</strong>
                    <span>{campaign.audience}</span>
                    <small>
                      {campaign.status} ·{" "}
                      {new Date(campaign.createdAt).toLocaleString()}
                    </small>
                  </div>
                  <button onClick={() => deleteCampaign(campaign.id)}>
                    Delete
                  </button>
                </article>
              ))}
              {!campaigns.length && (
                <div className="leadgen-v2__empty">
                  <History />
                  <strong>No saved searches</strong>
                  <span>Your real search configurations will appear here.</span>
                </div>
              )}
            </div>
          ) : (
            <div className="leadgen-v2__empty">
              <Download />
              <strong>{exportCount} exports this session</strong>
              <button onClick={exportLeads}>Export current leads</button>
            </div>
          )}
        </section>
        <aside
          className={`leadgen-v2__config${configCollapsed ? " is-collapsed" : ""}`}
        >
          <nav>
            <button
              className="leadgen-v2__panel-toggle"
              type="button"
              aria-label={
                configCollapsed
                  ? "Expand search configuration"
                  : "Collapse search configuration"
              }
              title={
                configCollapsed
                  ? "Expand search configuration"
                  : "Collapse search configuration"
              }
              onClick={() => setConfigCollapsed((collapsed) => !collapsed)}
            >
              {configCollapsed ? <ChevronLeft /> : <ChevronRight />}
              <span>{configCollapsed ? "Open" : "Collapse"}</span>
            </button>
            <button
              className={configTab === "scrape" ? "is-active" : ""}
              onClick={() => setConfigTab("scrape")}
            >
              <Target />
              Scrape & Generate
            </button>
            <button
              className={configTab === "enrich" ? "is-active" : ""}
              onClick={() => setConfigTab("enrich")}
            >
              <Sparkles />
              Enrich
            </button>
            <button
              className={configTab === "filters" ? "is-active" : ""}
              onClick={() => setConfigTab("filters")}
            >
              <Filter />
              Filters
            </button>
            <button
              className={configTab === "automation" ? "is-active" : ""}
              onClick={() => setConfigTab("automation")}
            >
              <Settings2 />
              Automation
            </button>
          </nav>
          <div className="leadgen-v2__config-body">
            <header>
              <div>
                <Search />
                <strong>Search Configuration</strong>
              </div>
              <select aria-label="Lead preset">
                <option>Lead Preset</option>
                <option>Local Businesses</option>
                <option>Decision Makers</option>
                <option>Home Services</option>
              </select>
            </header>
            <label className="leadgen-v2__label">
              Lead Source <small>(select one or more)</small>
            </label>
            <div className="leadgen-v2__sources">
              {SOURCES.map((source) => (
                <label
                  className={sources.includes(source) ? "is-active" : ""}
                  key={source}
                >
                  <input
                    type="checkbox"
                    checked={sources.includes(source)}
                    onChange={() => toggleSource(source)}
                  />
                  <SourceMark source={source} />
                  {source}
                  <CheckCircle2 />
                </label>
              ))}
            </div>
            <div className="leadgen-v2__form-grid">
              <label>
                Search Type
                <select>
                  <option>Business Leads</option>
                  <option>People</option>
                  <option>Local Services</option>
                </select>
              </label>
              <label>
                Keyword(s)
                <input
                  value={keywords}
                  onChange={(event) => setKeywords(event.target.value)}
                  placeholder="roofing, contractors, home repair"
                />
              </label>
              <label>
                Location
                <div className="leadgen-v2__location">
                  <MapPin />
                  <input
                    value={location}
                    onChange={(event) => setLocation(event.target.value)}
                    placeholder="Austin, TX"
                  />
                </div>
              </label>
              <label>
                Radius
                <select
                  value={radius}
                  onChange={(event) => setRadius(event.target.value)}
                >
                  <option>10 miles</option>
                  <option>25 miles</option>
                  <option>50 miles</option>
                  <option>100 miles</option>
                </select>
              </label>
            </div>
            <h3>
              <span>
                <SlidersHorizontal />
                Additional Filters
              </span>
              <button onClick={resetConfiguration}>Reset Filters</button>
            </h3>
            <div className="leadgen-v2__form-grid">
              <label>
                Industry
                <select
                  value={industry}
                  onChange={(event) => setIndustry(event.target.value)}
                >
                  <option>All Industries</option>
                  <option>Home Services</option>
                  <option>Real Estate</option>
                  <option>Professional Services</option>
                  <option>Healthcare</option>
                </select>
              </label>
              <label>
                Business Size
                <select
                  value={businessSize}
                  onChange={(event) => setBusinessSize(event.target.value)}
                >
                  <option>Any Size</option>
                  <option>1–10</option>
                  <option>11–50</option>
                  <option>51–200</option>
                </select>
              </label>
              <label>
                Rating (Min)
                <select
                  value={rating}
                  onChange={(event) => setRating(event.target.value)}
                >
                  <option>Any rating</option>
                  <option>3.0+</option>
                  <option>4.0+</option>
                  <option>4.5+</option>
                </select>
              </label>
            </div>
            <div className="leadgen-v2__toggles">
              <label>
                Has Website
                <input
                  type="checkbox"
                  checked={hasWebsite}
                  onChange={(event) => setHasWebsite(event.target.checked)}
                />
                <span />
              </label>
              <label>
                Has Phone
                <input
                  type="checkbox"
                  checked={hasPhone}
                  onChange={(event) => setHasPhone(event.target.checked)}
                />
                <span />
              </label>
              <label>
                Has Email
                <input
                  type="checkbox"
                  checked={hasEmail}
                  onChange={(event) => setHasEmail(event.target.checked)}
                />
                <span />
              </label>
              <label>
                Open Now
                <input
                  type="checkbox"
                  checked={openNow}
                  onChange={(event) => setOpenNow(event.target.checked)}
                />
                <span />
              </label>
            </div>
            <h3>
              <span>
                <Settings2 />
                Scraping Options
              </span>
            </h3>
            <div className="leadgen-v2__form-grid">
              <label>
                Max Leads
                <select
                  value={maxLeads}
                  onChange={(event) => setMaxLeads(event.target.value)}
                >
                  <option>100</option>
                  <option>500</option>
                  <option>1,000</option>
                  <option>5,000</option>
                </select>
              </label>
              <label>
                Scrape Speed
                <select
                  value={searchSpeed}
                  onChange={(event) => setSearchSpeed(event.target.value)}
                >
                  <option>Balanced</option>
                  <option>Conservative</option>
                  <option>Fast</option>
                </select>
              </label>
            </div>
            <div className="leadgen-v2__checks">
              <label>
                <input
                  type="checkbox"
                  checked={removeDuplicates}
                  onChange={(event) =>
                    setRemoveDuplicates(event.target.checked)
                  }
                />{" "}
                Remove Duplicates
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={enrichContactData}
                  onChange={(event) =>
                    setEnrichContactData(event.target.checked)
                  }
                />{" "}
                Enrich Contact Data
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={autoVerifyEmail}
                  onChange={(event) => setAutoVerifyEmail(event.target.checked)}
                />{" "}
                Auto-Verify Email (If Available)
              </label>
            </div>
            <div className="leadgen-v2__bottom-actions">
              <button className="leadgen-v2__start" onClick={saveSearch}>
                <Play />
                Start Scraping
              </button>
              <button
                onClick={() => {
                  saveSearch();
                  setConfigTab("automation");
                }}
              >
                <CalendarClock />
                Schedule
              </button>
            </div>
            <p className="leadgen-v2__notice">
              Live collection starts only after approved provider API
              connections are configured. Deep Canvas will not fabricate
              results.
            </p>
          </div>
        </aside>
      </div>
      {manualOpen && (
        <div
          className="leadgen-v2__modal-backdrop"
          onMouseDown={() => setManualOpen(false)}
        >
          <div
            className="leadgen-v2__modal"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <header>
              <strong>Add a Lead</strong>
              <button onClick={() => setManualOpen(false)}>×</button>
            </header>
            <div className="leadgen-v2__form-grid">
              <label>
                Name
                <input
                  autoFocus
                  value={manual.name}
                  onChange={(event) =>
                    setManual({ ...manual, name: event.target.value })
                  }
                />
              </label>
              <label>
                Company
                <input
                  value={manual.company}
                  onChange={(event) =>
                    setManual({ ...manual, company: event.target.value })
                  }
                />
              </label>
              <label>
                Phone
                <input
                  value={manual.phone}
                  onChange={(event) =>
                    setManual({ ...manual, phone: event.target.value })
                  }
                />
              </label>
              <label>
                Email
                <input
                  value={manual.email}
                  onChange={(event) =>
                    setManual({ ...manual, email: event.target.value })
                  }
                />
              </label>
              <label>
                City
                <input
                  value={manual.city}
                  onChange={(event) =>
                    setManual({ ...manual, city: event.target.value })
                  }
                />
              </label>
              <label>
                State
                <input
                  value={manual.state}
                  onChange={(event) =>
                    setManual({ ...manual, state: event.target.value })
                  }
                />
              </label>
            </div>
            <button className="leadgen-v2__start" onClick={createManual}>
              Save Lead
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
