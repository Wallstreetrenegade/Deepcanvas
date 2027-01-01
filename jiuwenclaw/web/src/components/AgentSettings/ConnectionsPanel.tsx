import { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  ChevronRight,
  Clock3,
  Code2,
  CreditCard,
  FolderKanban,
  Grid2X2,
  Link2,
  Megaphone,
  MessageCircle,
  Search,
  ShieldCheck,
  ShoppingCart,
  Star,
  Store,
  Users,
  Workflow,
  Wrench,
} from "lucide-react";
import { webRequest } from "../../services/webClient";

type GoogleAccount = { id: string; email: string; canDisconnect?: boolean };
type GoogleState = {
  configured: boolean;
  connected: boolean;
  accounts?: GoogleAccount[];
};
type CommState = {
  ringcentralConfigured?: boolean;
  ringcentral?: { connected?: boolean; displayName?: string };
};
type Status = "connected" | "configured" | "not-connected" | "not-configured";
type View = "all" | "connected" | "recommended" | "marketplace";
type Category =
  | "communication"
  | "crm"
  | "marketing"
  | "finance"
  | "ecommerce"
  | "automation"
  | "productivity"
  | "development";
type Integration = {
  id: string;
  name: string;
  description: string;
  category: Category;
  logo: string;
  logoClass: string;
  recommended?: boolean;
  popular?: boolean;
  status: Status;
  details: string;
};
type CatalogItem = Omit<Integration, "status" | "details">;
type Props = {
  googleState: GoogleState;
  connectingGoogle: boolean;
  disconnectingGoogle: string;
  onConnectGoogle: () => void;
  onDisconnectGoogle: (account: GoogleAccount) => void;
  onMessage: (message: string) => void;
};

const CATEGORIES: Array<{
  id: Category;
  name: string;
  description: string;
  icon: typeof MessageCircle;
  tone: string;
}> = [
  {
    id: "communication",
    name: "Communication & Calling",
    description: "Phone, SMS, video, and team messaging",
    icon: MessageCircle,
    tone: "blue",
  },
  {
    id: "crm",
    name: "CRM & Sales",
    description: "Leads, pipelines, and customer management",
    icon: Users,
    tone: "purple",
  },
  {
    id: "marketing",
    name: "Marketing & Advertising",
    description: "Ads, campaigns, email, and lead intake",
    icon: Megaphone,
    tone: "pink",
  },
  {
    id: "finance",
    name: "Payments & Finance",
    description: "Payments, invoicing, and accounting",
    icon: CreditCard,
    tone: "green",
  },
  {
    id: "ecommerce",
    name: "E-commerce",
    description: "Stores, orders, products, and fulfillment",
    icon: ShoppingCart,
    tone: "orange",
  },
  {
    id: "automation",
    name: "Automation & Workflows",
    description: "Connect apps and automate processes",
    icon: Workflow,
    tone: "violet",
  },
  {
    id: "productivity",
    name: "Storage & Productivity",
    description: "Files, calendars, documents, and workspaces",
    icon: FolderKanban,
    tone: "cyan",
  },
  {
    id: "development",
    name: "Development & Data",
    description: "Code, databases, and custom applications",
    icon: Code2,
    tone: "indigo",
  },
];

const item = (
  id: string,
  name: string,
  description: string,
  category: Category,
  logo: string,
  logoClass: string,
  popular = false,
  recommended = false,
): CatalogItem => ({
  id,
  name,
  description,
  category,
  logo,
  logoClass,
  popular,
  recommended,
});
const CATALOG: CatalogItem[] = [
  item(
    "ringcentral",
    "RingCentral",
    "Calling, SMS, call activity, and dialer workflows.",
    "communication",
    "R",
    "is-ringcentral",
    true,
  ),
  item(
    "twilio",
    "Twilio",
    "SMS automation, phone calls, and customer follow-ups.",
    "communication",
    "Tw",
    "is-twilio",
    false,
    true,
  ),
  item(
    "slack",
    "Slack",
    "Team communication, notifications, and AI-assisted messaging.",
    "communication",
    "S",
    "is-slack",
    true,
    true,
  ),
  item(
    "teams",
    "Microsoft Teams",
    "Meetings, messaging, and team collaboration.",
    "communication",
    "T",
    "is-microsoft",
    false,
    true,
  ),
  item(
    "zoom",
    "Zoom",
    "Meeting scheduling, recordings, and transcripts.",
    "communication",
    "Z",
    "is-zoom",
  ),
  item(
    "hubspot",
    "HubSpot",
    "Contacts, sales pipelines, and marketing data.",
    "crm",
    "H",
    "is-hubspot",
    true,
    true,
  ),
  item(
    "salesforce",
    "Salesforce",
    "Enterprise CRM and lead management.",
    "crm",
    "☁",
    "is-salesforce",
    true,
  ),
  item(
    "gohighlevel",
    "GoHighLevel",
    "CRM synchronization, funnels, and marketing automation.",
    "crm",
    "GHL",
    "is-gohighlevel",
    false,
    true,
  ),
  item(
    "pipedrive",
    "Pipedrive",
    "Sales pipeline and deal tracking.",
    "crm",
    "p",
    "is-pipedrive",
  ),
  item(
    "meta",
    "Meta Ads",
    "Campaign performance, ad expenses, and lead intake.",
    "marketing",
    "M",
    "is-meta",
    true,
    true,
  ),
  item(
    "googleads",
    "Google Ads",
    "Advertising analytics and campaign management.",
    "marketing",
    "A",
    "is-google-ads",
    false,
    true,
  ),
  item(
    "tiktok",
    "TikTok Ads",
    "Lead generation and advertising performance.",
    "marketing",
    "♪",
    "is-tiktok",
    true,
  ),
  item(
    "mailchimp",
    "Mailchimp",
    "Email marketing, audiences, and campaign automation.",
    "marketing",
    "M",
    "is-mailchimp",
  ),
  item(
    "stripe",
    "Stripe",
    "Payments, subscriptions, invoices, and revenue tracking.",
    "finance",
    "S",
    "is-stripe",
    true,
    true,
  ),
  item(
    "quickbooks",
    "QuickBooks",
    "Accounting, expenses, invoices, and financial reporting.",
    "finance",
    "qb",
    "is-quickbooks",
    false,
    true,
  ),
  item(
    "square",
    "Square",
    "Payments, point of sale, customers, and invoices.",
    "finance",
    "□",
    "is-square",
  ),
  item(
    "paypal",
    "PayPal",
    "Payments, transactions, disputes, and merchant reporting.",
    "finance",
    "P",
    "is-paypal",
  ),
  item(
    "shopify",
    "Shopify",
    "Orders, customers, products, and store analytics.",
    "ecommerce",
    "S",
    "is-shopify",
    true,
    true,
  ),
  item(
    "woocommerce",
    "WooCommerce",
    "Store products, customers, orders, and fulfillment.",
    "ecommerce",
    "Woo",
    "is-woocommerce",
  ),
  item(
    "amazon",
    "Amazon Seller",
    "Marketplace orders, inventory, and seller analytics.",
    "ecommerce",
    "a",
    "is-amazon",
  ),
  item(
    "n8n",
    "n8n",
    "Advanced workflows and AI-powered business automation.",
    "automation",
    "n8n",
    "is-n8n",
    true,
    true,
  ),
  item(
    "zapier",
    "Zapier",
    "Connect additional applications through automation.",
    "automation",
    "✦",
    "is-zapier",
    true,
    true,
  ),
  item(
    "make",
    "Make",
    "Visual business workflows and application automation.",
    "automation",
    "M",
    "is-make",
  ),
  item(
    "webhooks",
    "Webhooks",
    "Receive approved events from lead and business systems.",
    "automation",
    "⌘",
    "is-webhooks",
  ),
  item(
    "google",
    "Google Workspace",
    "Calendar, Gmail, Sheets lead intake, and approved files.",
    "productivity",
    "G",
    "is-google",
    true,
    true,
  ),
  item(
    "microsoft365",
    "Microsoft 365",
    "Outlook, calendars, Excel, OneDrive, and business email.",
    "productivity",
    "▦",
    "is-microsoft",
    true,
    true,
  ),
  item(
    "notion",
    "Notion",
    "Company knowledge bases, documentation, and SOPs.",
    "productivity",
    "N",
    "is-notion",
  ),
  item(
    "dropbox",
    "Dropbox",
    "File storage and document retrieval.",
    "productivity",
    "D",
    "is-dropbox",
  ),
  item(
    "docusign",
    "DocuSign",
    "Send contracts and track electronic signatures.",
    "productivity",
    "D",
    "is-docusign",
    false,
    true,
  ),
  item(
    "github",
    "GitHub",
    "Development projects, repositories, and issue tracking.",
    "development",
    "GH",
    "is-github",
    true,
  ),
  item(
    "vercel",
    "Vercel",
    "Deployments, domains, projects, and application analytics.",
    "development",
    "▲",
    "is-vercel",
  ),
  item(
    "supabase",
    "Supabase",
    "Database access and custom application integrations.",
    "development",
    "S",
    "is-supabase",
    false,
    true,
  ),
  item(
    "linea",
    "Linea",
    "Blockchain data and custom application connectivity.",
    "development",
    "L",
    "is-linea",
  ),
];
const statusLabel = (status: Status) =>
  ({
    connected: "Connected",
    configured: "Configured",
    "not-connected": "Not Connected",
    "not-configured": "Not Configured",
  })[status];

export function ConnectionsPanel({
  googleState,
  connectingGoogle,
  disconnectingGoogle,
  onConnectGoogle,
  onDisconnectGoogle,
  onMessage,
}: Props) {
  const [communications, setCommunications] = useState<CommState | null>(null);
  const [view, setView] = useState<View>("all");
  const [category, setCategory] = useState<Category | null>(null);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [ringCentralBusy, setRingCentralBusy] = useState(false);
  useEffect(() => {
    let active = true;
    void webRequest<CommState>("communications.state")
      .then((value) => active && setCommunications(value))
      .catch(() => active && setCommunications(null));
    return () => {
      active = false;
    };
  }, []);
  const refreshCommunications = async () => {
    const value = await webRequest<CommState>("communications.state");
    setCommunications(value);
    return value;
  };
  const connectRingCentral = async () => {
    const popup = window.open(
      "about:blank",
      "deepcanvas-ringcentral",
      "popup,width=560,height=760",
    );
    if (!popup)
      return onMessage("Allow popups, then click Connect RingCentral again.");
    popup.document.body.textContent = "Loading RingCentral authorization…";
    setRingCentralBusy(true);
    try {
      const result = await webRequest<{ authorizationUrl: string }>(
        "communications.ringcentral.connect",
        {},
        { timeoutMs: 12000 },
      );
      popup.location.replace(result.authorizationUrl);
      const started = Date.now();
      const timer = window.setInterval(() => {
        if (!popup.closed && Date.now() - started < 120000) return;
        window.clearInterval(timer);
        setRingCentralBusy(false);
        void refreshCommunications().then((state) =>
          onMessage(
            state.ringcentral?.connected
              ? "RingCentral connected."
              : "RingCentral authorization was not completed.",
          ),
        );
      }, 750);
    } catch (reason) {
      popup.close();
      setRingCentralBusy(false);
      onMessage(
        reason instanceof Error
          ? reason.message
          : "RingCentral connection could not be started.",
      );
    }
  };
  const disconnectRingCentral = async () => {
    if (
      !window.confirm("Disconnect this RingCentral account from Deep Canvas?")
    )
      return;
    setRingCentralBusy(true);
    try {
      await webRequest(
        "communications.ringcentral.disconnect",
        {},
        { timeoutMs: 12000 },
      );
      await refreshCommunications();
      onMessage("RingCentral disconnected.");
    } catch (reason) {
      onMessage(
        reason instanceof Error
          ? reason.message
          : "RingCentral could not be disconnected.",
      );
    } finally {
      setRingCentralBusy(false);
    }
  };

  const integrations = useMemo<Integration[]>(
    () =>
      CATALOG.map((entry) => {
        if (entry.id === "google") {
          const count = (googleState.accounts || []).length;
          return {
            ...entry,
            status: googleState.connected
              ? "connected"
              : googleState.configured
                ? "not-connected"
                : "not-configured",
            details: count
              ? `${count} account${count === 1 ? "" : "s"} connected`
              : googleState.configured
                ? "Ready to connect"
                : "Server setup required",
          };
        }
        if (entry.id === "ringcentral") {
          const connected = Boolean(communications?.ringcentral?.connected),
            configured = Boolean(communications?.ringcentralConfigured);
          return {
            ...entry,
            status: connected
              ? "connected"
              : configured
                ? "configured"
                : "not-connected",
            details: connected
              ? `Connected${communications?.ringcentral?.displayName ? ` as ${communications.ringcentral.displayName}` : ""}`
              : configured
                ? "Ready in Call settings"
                : "Not connected",
          };
        }
        return {
          ...entry,
          status: "not-connected",
          details: "Available to configure",
        };
      }),
    [communications, googleState],
  );

  const connected = integrations.filter(
    (entry) => entry.status === "connected",
  ).length;
  const configured = integrations.filter(
    (entry) => entry.status === "configured",
  ).length;
  const needle = search.trim().toLowerCase();
  const results = integrations.filter(
    (entry) =>
      (view !== "connected" || entry.status === "connected") &&
      (view !== "recommended" || entry.recommended) &&
      (!category || entry.category === category) &&
      (!needle ||
        `${entry.name} ${entry.description} ${CATEGORIES.find((value) => value.id === entry.category)?.name}`
          .toLowerCase()
          .includes(needle)),
  );
  const showResults = view !== "all" || Boolean(category) || Boolean(needle);
  const open = (entry: Integration) => {
    setView("marketplace");
    setSelected((current) => (current === entry.id ? null : entry.id));
  };

  return (
    <div className="connections-page connections-marketplace">
      <section className="connections-hero">
        <div className="connections-hero__title">
          <span className="connections-hero__icon">
            <Link2 />
          </span>
          <div>
            <h1>Connections</h1>
            <p>
              Integrate and manage the business services for your workspace.
            </p>
          </div>
        </div>
        <div className="connections-stats">
          <div>
            <CheckCircle2 className="is-green" />
            <strong>{connected}</strong>
            <span>Connected</span>
          </div>
          <div>
            <Wrench />
            <strong>{configured}</strong>
            <span>Configured</span>
          </div>
          <div>
            <Clock3 className="is-amber" />
            <strong>{integrations.length - connected - configured}</strong>
            <span>Not Connected</span>
          </div>
          <div>
            <Grid2X2 />
            <strong>{integrations.length}</strong>
            <span>Available</span>
          </div>
        </div>
      </section>
      <section className="marketplace-toolbar">
        <div className="marketplace-tabs">
          <button
            className={view === "all" ? "is-active" : ""}
            onClick={() => {
              setView("all");
              setCategory(null);
            }}
          >
            <Grid2X2 />
            All Integrations
          </button>
          <button
            className={view === "connected" ? "is-active" : ""}
            onClick={() => {
              setView("connected");
              setCategory(null);
            }}
          >
            <CheckCircle2 />
            Connected ({connected})
          </button>
          <button
            className={view === "recommended" ? "is-active" : ""}
            onClick={() => {
              setView("recommended");
              setCategory(null);
            }}
          >
            <Star />
            Recommended
          </button>
          <button
            className={view === "marketplace" ? "is-active" : ""}
            onClick={() => {
              setView("marketplace");
              setCategory(null);
            }}
          >
            <Store />
            Marketplace
          </button>
        </div>
        <label className="marketplace-search">
          <Search />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search integrations, apps, or categories..."
          />
        </label>
      </section>
      {!showResults ? (
        <>
          <section className="marketplace-categories">
            {CATEGORIES.map((entry) => {
              const Icon = entry.icon,
                count = integrations.filter(
                  (value) => value.category === entry.id,
                ).length;
              return (
                <button
                  key={entry.id}
                  onClick={() => {
                    setCategory(entry.id);
                    setView("marketplace");
                  }}
                >
                  <span
                    className={`marketplace-category-icon is-${entry.tone}`}
                  >
                    <Icon />
                  </span>
                  <span>
                    <strong>{entry.name}</strong>
                    <small>{entry.description}</small>
                    <i>{count} integrations</i>
                  </span>
                  <ChevronRight />
                </button>
              );
            })}
          </section>
          <section className="popular-integrations">
            <header>
              <h2>Popular Integrations</h2>
              <button onClick={() => setView("marketplace")}>
                View Marketplace <ChevronRight />
              </button>
            </header>
            <div>
              {integrations
                .filter((entry) => entry.popular)
                .slice(0, 10)
                .map((entry) => (
                  <button key={entry.id} onClick={() => open(entry)}>
                    <span className={`marketplace-logo ${entry.logoClass}`}>
                      {entry.logo}
                    </span>
                    <strong>{entry.name}</strong>
                    <span className={`marketplace-status is-${entry.status}`}>
                      <i />
                      {statusLabel(entry.status)}
                    </span>
                  </button>
                ))}
            </div>
          </section>
        </>
      ) : (
        <section className="marketplace-results">
          <header>
            <div>
              <h2>
                {category
                  ? CATEGORIES.find((entry) => entry.id === category)?.name
                  : view === "connected"
                    ? "Connected Integrations"
                    : view === "recommended"
                      ? "Recommended Integrations"
                      : "Integration Marketplace"}
              </h2>
              <p>
                {results.length} integration{results.length === 1 ? "" : "s"}{" "}
                available
              </p>
            </div>
            {category && (
              <button onClick={() => setCategory(null)}>
                View all categories
              </button>
            )}
          </header>
          <div className="marketplace-grid">
            {results.map((entry) => (
              <article
                key={entry.id}
                className={selected === entry.id ? "is-open" : ""}
              >
                <button
                  className="marketplace-card-main"
                  onClick={() => open(entry)}
                >
                  <span className={`marketplace-logo ${entry.logoClass}`}>
                    {entry.logo}
                  </span>
                  <span>
                    <strong>{entry.name}</strong>
                    <small>{entry.description}</small>
                  </span>
                  <ChevronRight />
                </button>
                <div className="marketplace-card-footer">
                  <span className={`marketplace-status is-${entry.status}`}>
                    <i />
                    {statusLabel(entry.status)}
                  </span>
                  <span>{entry.details}</span>
                </div>
                {selected === entry.id && entry.id === "google" && (
                  <div className="marketplace-account-panel">
                    <div>
                      <strong>Google Workspace accounts</strong>
                      <button
                        onClick={onConnectGoogle}
                        disabled={!googleState.configured || connectingGoogle}
                      >
                        {connectingGoogle
                          ? "Opening Google…"
                          : "Add Google account"}
                      </button>
                    </div>
                    {(googleState.accounts || []).length ? (
                      (googleState.accounts || []).map((account) => (
                        <div className="marketplace-account" key={account.id}>
                          <span>
                            <strong>{account.email}</strong>
                            <small>Calendar and Gmail connected</small>
                          </span>
                          <button
                            disabled={disconnectingGoogle === account.id || account.canDisconnect === false}
                            onClick={() => onDisconnectGoogle(account)}
                          >
                            {disconnectingGoogle === account.id
                              ? "Disconnecting…"
                              : account.canDisconnect === false ? "Team managed" : "Remove"}
                          </button>
                        </div>
                      ))
                    ) : (
                      <p>No Google accounts connected.</p>
                    )}
                  </div>
                )}
                {selected === entry.id && entry.id === "ringcentral" && (
                  <div className="marketplace-account-panel">
                    <div>
                      <strong>RingCentral calling and messaging</strong>
                      {communications?.ringcentral?.connected ? (
                        <button onClick={() => void disconnectRingCentral()} disabled={ringCentralBusy}>
                          {ringCentralBusy ? "Working…" : "Disconnect"}
                        </button>
                      ) : (
                        <button onClick={() => void connectRingCentral()} disabled={!communications?.ringcentralConfigured || ringCentralBusy}>
                          {ringCentralBusy ? "Opening RingCentral…" : "Connect RingCentral"}
                        </button>
                      )}
                    </div>
                    <p>
                      {communications?.ringcentralConfigured
                        ? "Authorize this user’s RingCentral extension. Credentials remain isolated to this account."
                        : "RingCentral application credentials must be configured on the server first."}
                    </p>
                  </div>
                )}
                {selected === entry.id && !["google", "ringcentral"].includes(entry.id) && (
                  <div className="marketplace-account-panel">
                    <p><strong>{entry.name}</strong> is listed in the marketplace, but its secure authorization adapter is not installed. It cannot be marked connected until that backend adapter is added.</p>
                  </div>
                )}
              </article>
            ))}
          </div>
          {!results.length && (
            <div className="connections-empty">
              <Search />
              <strong>No integrations found</strong>
              <span>Try a different search or view.</span>
            </div>
          )}
        </section>
      )}
      <footer className="connections-safe">
        <ShieldCheck />
        <strong>Tenant-Safe Connections</strong>
        <i />
        <span>
          Each company authorizes its own services. Connection tokens are
          encrypted and never shared across tenants.
        </span>
      </footer>
    </div>
  );
}
