"use client";
import {
  CATEGORY_TYPES,
  DAY,
  PROPERTY_CATEGORIES,
  STAGES,
  dateLabel,
  due,
  followupAlertState,
  money,
  normalizeStage,
  periodStart,
  relativeDay,
  stageClass,
  stageLabel,
  timeLabel,
  type FollowUp,
} from "@/lib/model";
import {
  ArrowDownToLine,
  ArrowRight,
  ArrowUpRight,
  Bell,
  BedDouble,
  Building2,
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Columns3,
  FileSpreadsheet,
  Handshake,
  LayoutList,
  ListChecks,
  MapPin,
  Maximize,
  MessageCircle,
  Phone,
  Plus,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  X,
  Zap,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { useCRM } from "./context";
import {
  FollowupCancelModal,
  FollowupCompleteModal,
  FollowupScheduleModal,
  FollowupSnoozeModal,
  StageTransitionModal,
} from "./TimelineModals";
import { Avatar, Empty, Select, Source, Stage, PanelHead, downloadExcel } from "./ui";

export function Heading({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children?: ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {children && <div className="heading-actions">{children}</div>}
    </div>
  );
}
export function SearchBox({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
}) {
  return (
    <label className="search-box">
      <Search size={16} />
      <input
        aria-label={placeholder}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {value && (
        <button aria-label="Clear search" onClick={() => onChange("")}>
          <X size={13} />
        </button>
      )}
    </label>
  );
}
export function LeadInbox() {
  const { data, open, openLead, notify } = useCRM();
  const [q, setQ] = useState("");
  const [tab, setTab] = useState("All leads");
  const [source, setSource] = useState("All sources");
  const [stage, setStage] = useState("All stages");
  const [page, setPage] = useState(0);
  const unread = data.leads.filter((l) => l.unread).length;
  const qualified = data.leads.filter((l) => normalizeStage(l.stage) !== "New Leads").length;
  const rows = data.leads.filter(
    (l) =>
      (tab !== "Unread" || l.unread) &&
      (tab !== "Qualified" || normalizeStage(l.stage) !== "New Leads") &&
      (source === "All sources" || l.source === source) &&
      (stage === "All stages" || l.stage === stage) &&
      `${l.name} ${l.email} ${l.phone} ${l.location}`
        .toLowerCase()
        .includes(q.toLowerCase()),
  );
  const pageSize = 12,
    pages = Math.max(1, Math.ceil(rows.length / pageSize)),
    safePage = Math.min(page, pages - 1);
  const reset = (fn: (v: string) => void) => (v: string) => {
    fn(v);
    setPage(0);
  };
  return (
    <div className="page-enter">
      <Heading
        title="Lead inbox"
        description="Every enquiry, every channel, in one connected inbox."
      >
        <button
          className="btn secondary"
          onClick={() => {
            downloadExcel("estateflow-leads", "leads").then(
              () => notify("Lead inbox exported to Excel"),
              (e) => notify(e.message),
            );
          }}
        >
          <ArrowDownToLine size={15} />
          Export
        </button>
        <button
          className="btn primary"
          onClick={() => open({ kind: "addLead" })}
        >
          <Plus size={16} />
          Add lead
        </button>
      </Heading>
      <section className="panel">
        <div className="tabs">
          {[
            ["All leads", data.leads.length],
            ["Unread", unread],
            ["Qualified", qualified],
          ].map(([s, n]) => (
            <button
              key={s}
              className={tab === s ? "active" : ""}
              onClick={() => {
                setTab(String(s));
                setPage(0);
              }}
            >
              {s}
              <small>{Number(n).toLocaleString()}</small>
            </button>
          ))}
        </div>
        <div className="table-toolbar">
          <SearchBox
            value={q}
            onChange={reset(setQ)}
            placeholder="Search leads..."
          />
          <div className="filter-group">
            <Select
              label="Filter by source"
              value={source}
              onChange={reset(setSource)}
              values={[
                "All sources",
                ...new Set(data.leads.map((l) => l.source)),
              ]}
            />
            <Select
              label="Filter by stage"
              value={stage}
              onChange={reset(setStage)}
              values={["All stages", ...STAGES]}
            />
          </div>
        </div>
        <div className="table-scroll">
          <table className="data-table inbox-table">
            <thead>
              <tr>
                <th>Lead name</th>
                <th>Source</th>
                <th>Budget</th>
                <th>Assigned to</th>
                <th>Status</th>
                <th>Added</th>
              </tr>
            </thead>
            <tbody>
              {rows
                .slice(safePage * pageSize, (safePage + 1) * pageSize)
                .map((l) => {
                  const owner = data.members.find((m) => m.id === l.memberId);
                  return (
                    <tr
                      key={l.id}
                      className="clickable"
                      tabIndex={0}
                      onClick={() => openLead(l.id)}
                      onKeyDown={(e) => e.key === "Enter" && openLead(l.id)}
                    >
                      <td>
                        <div className="person-cell">
                          <Avatar name={l.name} color={l.color} />
                          <span>
                            <b>
                              {l.name}
                              {l.unread && <i className="unread-dot" />}
                            </b>
                            <small>{l.location || l.phone || l.email}</small>
                          </span>
                        </div>
                      </td>
                      <td>
                        <Source source={l.source} />
                      </td>
                      <td className="nowrap">
                        {data.permissions.viewFinancials
                          ? money(l.budget)
                          : "Restricted"}
                      </td>
                      <td>
                        <span className="owner-chip">
                          <Avatar
                            name={owner?.name || "Team"}
                            color={owner?.color}
                            size={22}
                          />
                          {owner?.name.split(" ")[0]}
                        </span>
                      </td>
                      <td>
                        <Stage stage={l.stage} />
                      </td>
                      <td className="muted nowrap">
                        {relativeDay(l.createdAt, new Date(data.now))}
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
        {!rows.length && (
          <Empty title="No matching leads">
            Try a different search or filter, or add your first lead.
          </Empty>
        )}
        <div className="pagination">
          <span>
            Showing{" "}
            <b>
              {rows.length ? safePage * pageSize + 1 : 0}–
              {Math.min((safePage + 1) * pageSize, rows.length)}
            </b>{" "}
            of {rows.length.toLocaleString()} leads
          </span>
          <div>
            <button
              className="icon-btn outlined"
              disabled={safePage === 0}
              aria-label="Previous page"
              onClick={() => setPage(safePage - 1)}
            >
              <ChevronLeft size={15} />
            </button>
            <span>
              {safePage + 1} / {pages}
            </span>
            <button
              className="icon-btn outlined"
              disabled={safePage >= pages - 1}
              aria-label="Next page"
              onClick={() => setPage(safePage + 1)}
            >
              <ChevronRight size={15} />
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
export function Inventory() {
  const { data, open } = useCRM();
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("All categories");
  const [type, setType] = useState("All types");
  const [location, setLocation] = useState("All locations");
  const [developer, setDeveloper] = useState("All developers");
  const canMoney = data.permissions.viewFinancials;
  const items = data.properties.filter(
    (p) =>
      (category === "All categories" || p.category === category) &&
      (type === "All types" || p.type === type) &&
      (location === "All locations" || p.location === location) &&
      (developer === "All developers" || String(p.developerId ?? "") === developer) &&
      `${p.name} ${p.location} ${p.city} ${p.projectName} ${p.reraNumber} ${p.category} ${p.type}`
        .toLowerCase()
        .includes(q.toLowerCase()),
  );
  const types =
    category === "All categories"
      ? [...new Set(data.properties.map((p) => p.type))]
      : (CATEGORY_TYPES[category] as readonly string[]).filter((t) =>
          data.properties.some((p) => p.type === t),
        );
  const soldIds = new Set(
    data.operations.quotations
      .filter((x) => ["Accepted", "Invoiced"].includes(x.status) && x.propertyId)
      .map((x) => x.propertyId),
  );
  const totalValue = items.reduce((n, p) => n + p.price, 0);
  const soldCount = items.filter((p) => soldIds.has(p.id)).length;
  return (
    <div className="page-enter">
      <Heading
        title="Property inventory"
        description="Residential, commercial, plots, industrial and retail stock — with developer, RERA and demand detail."
      >
        {data.permissions.exportData && (
          <button
            className="btn secondary"
            onClick={() => downloadExcel("estateflow-inventory", "inventory").catch(() => undefined)}
          >
            <FileSpreadsheet size={15} />
            Export Excel
          </button>
        )}
        {data.permissions.manageInventory && (
          <button className="btn primary" onClick={() => open({ kind: "addProperty" })}>
            <Plus size={16} />
            Add property
          </button>
        )}
      </Heading>
      <div className="inventory-kpis">
        {[
          { label: "Total units", value: String(items.length), hint: `${items.filter((p) => p.available).length} available now` },
          { label: "Inventory value", value: canMoney ? money(totalValue) : "—", hint: "Sum of listed prices" },
          { label: "Sold / booked", value: String(soldCount), hint: "Accepted or invoiced" },
          { label: "Sell-through", value: `${items.length ? Math.round((soldCount / items.length) * 100) : 0}%`, hint: "Of the filtered stock" },
          { label: "Categories", value: String(new Set(items.map((p) => p.category)).size), hint: "Residential, commercial & more" },
        ].map((k) => (
          <div className="panel finance-kpi inventory-kpi" key={k.label}>
            <div>
              <small>{k.label}</small>
              <b>{k.value}</b>
              <span>{k.hint}</span>
            </div>
          </div>
        ))}
      </div>
      <div className="category-filter" role="tablist" aria-label="Property category">
        {["All categories", ...PROPERTY_CATEGORIES].map((c) => {
          const n = c === "All categories" ? data.properties.length : data.properties.filter((p) => p.category === c).length;
          return (
            <button
              key={c}
              role="tab"
              aria-selected={category === c}
              className={category === c ? "active" : ""}
              onClick={() => {
                setCategory(c);
                setType("All types");
              }}
            >
              {c}
              <small>{n}</small>
            </button>
          );
        })}
      </div>
      <div className="inventory-toolbar">
        <SearchBox value={q} onChange={setQ} placeholder="Search project, RERA number, location or type..." />
        <div className="filter-group">
          <Select label="Property type" value={type} onChange={setType} values={["All types", ...types]} />
          <Select
            label="Property location"
            value={location}
            onChange={setLocation}
            values={["All locations", ...new Set(data.properties.map((p) => p.location))]}
          />
          <Select
            label="Developer partner"
            value={developer}
            onChange={setDeveloper}
            values={["All developers", ...data.operations.developers.map((d) => String(d.id))]}
          />
        </div>
      </div>
      <div className="list-caption">
        <b>{items.length} properties</b>
        <span>{category === "All categories" ? "Across all categories" : category}</span>
      </div>
      <div className="property-grid">
        {items.map((p) => {
          const dev = data.operations.developers.find((d) => d.id === p.developerId);
          const sold = soldIds.has(p.id);
          return (
            <button className="property-card panel" key={p.id} onClick={() => open({ kind: "property", id: p.id })}>
              <div className="property-cover">
                <img src={p.image} alt={p.name} />
                <span className={`photo-tag ${sold ? "sold" : p.available ? "" : "hold"}`}>
                  <i />
                  {sold ? "Sold / booked" : p.available ? "Available" : "On hold"}
                </span>
                <span className="property-type">{p.type}</span>
                <span className="property-category">{p.category}</span>
              </div>
              <div className="property-info">
                <div className="property-card-title">
                  <h3>{p.projectName || p.name}</h3>
                  <ArrowUpRight size={16} />
                </div>
                <div className="property-address">
                  <MapPin size={13} />
                  {p.location}, {p.city}
                </div>
                {dev && (
                  <div className="property-developer">
                    <Handshake size={12} />
                    {dev.name}
                    {p.phase ? ` · ${p.phase}` : ""}
                  </div>
                )}
                <div className="property-specs">
                  {p.category === "Residential" && (
                    <span>
                      <BedDouble size={15} />
                      {p.beds} BHK
                    </span>
                  )}
                  <span>
                    <Maximize size={14} />
                    {p.area.toLocaleString()} sq ft
                  </span>
                  {p.carpetArea > 0 && <span>Carpet {p.carpetArea.toLocaleString()}</span>}
                  {p.possession && (
                    <span>
                      <CalendarDays size={13} />
                      {p.possession}
                    </span>
                  )}
                </div>
                {p.reraNumber && (
                  <div className="property-rera">
                    <ShieldCheck size={12} />
                    RERA {p.reraNumber}
                  </div>
                )}
                <div className="property-price">
                  {canMoney ? money(p.price) : "Restricted"}
                  <span>
                    View details <ArrowRight size={13} />
                  </span>
                </div>
              </div>
            </button>
          );
        })}
      </div>
      {!items.length && (
        <Empty icon={Building2} title="No properties in this view">
          Try another category, location or developer filter.
        </Empty>
      )}
    </div>
  );
}

export function SiteVisits() {
  const { data, open } = useCRM();
  const [tab, setTab] = useState("Scheduled"),
    [layout, setLayout] = useState("List"),
    [selected, setSelected] = useState("");
  const [month, setMonth] = useState(
    () =>
      new Date(
        new Date(data.now).getFullYear(),
        new Date(data.now).getMonth(),
        1,
      ),
  );
  const active = data.visits.filter((v) => v.status === tab);
  const list = active
    .filter(
      (v) => !selected || new Date(v.scheduledAt).toDateString() === selected,
    )
    .sort((a, b) =>
      tab === "Scheduled"
        ? a.scheduledAt.localeCompare(b.scheduledAt)
        : b.scheduledAt.localeCompare(a.scheduledAt),
    );
  const cells = Array.from(
    { length: 42 },
    (_, i) =>
      new Date(
        month.getFullYear(),
        month.getMonth(),
        i - ((month.getDay() + 6) % 7) + 1,
      ),
  );
  return (
    <div className="page-enter">
      <Heading
        title="Site visits"
        description="Coordinate property walkthroughs and keep your team on schedule."
      >
        <button
          className="btn primary"
          onClick={() => open({ kind: "bookVisit" })}
        >
          <CalendarPlus size={16} />
          Book site visit
        </button>
      </Heading>
      <section className="panel">
        <div className="visits-top">
          <div className="tabs">
            {["Scheduled", "Completed", "Cancelled"].map((t) => (
              <button
                key={t}
                className={t === tab ? "active" : ""}
                onClick={() => {
                  setTab(t);
                  setSelected("");
                }}
              >
                {t}
                <small>
                  {data.visits.filter((v) => v.status === t).length}
                </small>
              </button>
            ))}
          </div>
          <div className="segmented compact">
            <button
              aria-label="List view"
              className={layout === "List" ? "active" : ""}
              onClick={() => {
                setLayout("List");
                setSelected("");
              }}
            >
              <LayoutList size={15} />
            </button>
            <button
              aria-label="Calendar view"
              className={layout === "Calendar" ? "active" : ""}
              onClick={() => setLayout("Calendar")}
            >
              <CalendarDays size={15} />
            </button>
          </div>
        </div>
        {layout === "Calendar" && (
          <div className="calendar">
            <div className="calendar-title">
              <h3>
                {month.toLocaleDateString("en-US", {
                  month: "long",
                  year: "numeric",
                })}
              </h3>
              <div>
                <button
                  className="icon-btn outlined"
                  aria-label="Previous month"
                  onClick={() =>
                    setMonth(
                      new Date(month.getFullYear(), month.getMonth() - 1, 1),
                    )
                  }
                >
                  <ChevronLeft size={15} />
                </button>
                <button
                  className="icon-btn outlined"
                  aria-label="Next month"
                  onClick={() =>
                    setMonth(
                      new Date(month.getFullYear(), month.getMonth() + 1, 1),
                    )
                  }
                >
                  <ChevronRight size={15} />
                </button>
              </div>
            </div>
            <div className="calendar-grid">
              {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((w) => (
                <b className="weekday" key={w}>
                  {w}
                </b>
              ))}
              {cells.map((d) => {
                const n = active.filter(
                  (v) =>
                    new Date(v.scheduledAt).toDateString() === d.toDateString(),
                ).length;
                return (
                  <button
                    key={+d}
                    className={`${d.getMonth() !== month.getMonth() ? "outside" : ""} ${selected === d.toDateString() ? "selected" : ""}`}
                    onClick={() =>
                      setSelected(
                        selected === d.toDateString() ? "" : d.toDateString(),
                      )
                    }
                  >
                    <b>{d.getDate()}</b>
                    {n > 0 && (
                      <span>
                        {n} visit{n > 1 ? "s" : ""}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {selected && (
          <div className="selected-day">
            {selected}
            <button className="text-action" onClick={() => setSelected("")}>
              Clear date <X size={12} />
            </button>
          </div>
        )}
        <div className="visit-list">
          {list.map((v) => {
            const p = data.properties.find((x) => x.id === v.propertyId),
              l = data.leads.find((x) => x.id === v.leadId);
            if (!p || !l) return null;
            return (
              <button
                className="visit-row"
                key={v.id}
                onClick={() => open({ kind: "visitDetail", id: v.id })}
              >
                <div className="date-tile">
                  <small>
                    {new Date(v.scheduledAt).toLocaleDateString("en-US", {
                      month: "short",
                    })}
                  </small>
                  <b>{new Date(v.scheduledAt).getDate()}</b>
                </div>
                <img src={p.image} alt={p.name} />
                <div className="visit-row-title">
                  <h3>{p.name}</h3>
                  <span>
                    <MapPin size={12} />
                    {p.location}, {p.city}
                  </span>
                </div>
                <div className="visit-row-person">
                  <Avatar name={l.name} color={l.color} size={27} />
                  {l.name}
                </div>
                <span className="time-pill">
                  <Clock3 size={13} />
                  {timeLabel(v.scheduledAt)}
                </span>
                <ChevronRight size={15} />
              </button>
            );
          })}
        </div>
        {!list.length && (
          <Empty
            icon={CalendarDays}
            title={`No ${tab.toLowerCase()} visits${selected ? " on this day" : ""}`}
          >
            Book a site visit to bring a buyer one step closer to their new
            home.
          </Empty>
        )}
      </section>
    </div>
  );
}
export function Pipeline() {
  const { data, open, openLead, act, busy } = useCRM();
  const [q, setQ] = useState(""),
    [period, setPeriod] = useState("This month"),
    [over, setOver] = useState(""),
    [limits, setLimits] = useState<Record<string, number>>({}),
    [pending, setPending] = useState<{ id: number; stage: string } | null>(null);
  const filtered = data.leads.filter(
    (l) =>
      Date.parse(l.createdAt) >= +periodStart(period, new Date(data.now)) &&
      `${l.name} ${l.location}`.toLowerCase().includes(q.toLowerCase()),
  );
  const pendingLead = pending ? data.leads.find((l) => l.id === pending.id) : undefined;
  return (
    <div className="page-enter">
      <Heading
        title="Sales pipeline"
        description="Drag a lead between columns — you’ll be asked why it’s moving, so every shift is on record."
      >
        <button
          className="btn secondary"
          onClick={() => downloadExcel("estateflow-pipeline", "pipeline")}
        >
          <FileSpreadsheet size={15} />
          Export Excel
        </button>
        <button className="btn primary" onClick={() => open({ kind: "addLead" })}>
          <Plus size={16} />
          Add lead
        </button>
      </Heading>
      <div className="inventory-toolbar">
        <SearchBox value={q} onChange={setQ} placeholder="Search your pipeline..." />
        <Select
          label="Pipeline reporting period"
          value={period}
          onChange={setPeriod}
          values={["This month", "This week", "All time"]}
        />
      </div>
      <p className="board-hint">
        <Columns3 size={14} />
        Drag a lead between columns to update its stage — the reason is saved
        with the lead.
      </p>
      <div className="kanban kanban-five">
        {STAGES.map((stage) => {
          const ls = filtered.filter((l) => normalizeStage(l.stage) === stage),
            limit = limits[stage] || 6;
          return (
            <section
              key={stage}
              className={`kanban-column ${stageClass(stage)} ${over === stage ? "drag-over" : ""}`}
              onDragOver={(e) => {
                e.preventDefault();
                setOver(stage);
              }}
              onDragLeave={() => setOver("")}
              onDrop={(e) => {
                e.preventDefault();
                setOver("");
                const id = Number(e.dataTransfer.getData("text/plain"));
                const lead = data.leads.find((l) => l.id === id);
                if (lead && normalizeStage(lead.stage) !== stage) {
                  setPending({ id, stage });
                }
              }}
            >
              <div className="kanban-title">
                <i />
                <h3>{stageLabel(stage)}</h3>
                <small>{ls.length}</small>
              </div>
              <div className="pipeline-value">
                {data.permissions.viewFinancials
                  ? money(ls.reduce((n, l) => n + l.budget, 0))
                  : "Restricted"}{" "}
                <span>
                  {stage === "Deal Cancel" ? "lost value" : "pipeline value"}
                </span>
              </div>
              {ls.slice(0, limit).map((l) => {
                const dueFollowUp =
                  stage === "Site Visited"
                    ? data.followUps.find(
                        (f) =>
                          f.leadId === l.id &&
                          ["missed", "overdue", "due_soon", "today"].includes(
                            followupAlertState(f),
                          ),
                      )
                    : undefined;
                return (
                  <button
                    draggable
                    key={l.id}
                    onDragStart={(e) => {
                      e.dataTransfer.setData("text/plain", String(l.id));
                      e.dataTransfer.effectAllowed = "move";
                    }}
                    onDragEnd={() => setOver("")}
                    className="kanban-card"
                    onClick={() => openLead(l.id)}
                  >
                    <div className="person-cell">
                      <Avatar name={l.name} color={l.color} size={28} />
                      <b>{l.name}</b>
                      {dueFollowUp && (
                        <Bell
                          size={13}
                          className="followup-bell"
                          aria-label="Follow-up due"
                        />
                      )}
                    </div>
                    <p>
                      <MapPin size={12} />
                      {l.location || "Not specified"}
                    </p>
                    <strong>
                      {data.permissions.viewFinancials ? money(l.budget) : "—"}
                    </strong>
                    <div className="kanban-foot">
                      <Source source={l.source} />
                      <ArrowUpRight size={13} />
                    </div>
                  </button>
                );
              })}
              {!ls.length && (
                <div className="drop-empty">
                  {stage === "Deal Cancel" ? "No cancelled leads" : "Drop a lead here"}
                </div>
              )}
              {ls.length > limit && (
                <button
                  className="load-more"
                  onClick={() => setLimits({ ...limits, [stage]: limit + 8 })}
                >
                  Show {Math.min(8, ls.length - limit)} more <ChevronDownSmall />
                </button>
              )}
            </section>
          );
        })}
      </div>
      <section className="panel recent-stage-changes">
        <PanelHead
          title="Recent stage changes"
          subtitle="Every move, with the reason it was made."
        />
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>Lead</th>
                <th>Moved</th>
                <th>Reason</th>
                <th>By</th>
                <th>When</th>
              </tr>
            </thead>
            <tbody>
              {data.stageChanges.slice(0, 10).map((c) => {
                const l = data.leads.find((x) => x.id === c.leadId);
                return (
                  <tr key={c.id}>
                    <td>
                      <div className="person-cell">
                        <Avatar name={l?.name || "Lead"} color={l?.color} size={26} />
                        <span>
                          <b>{l?.name || `Lead #${c.leadId}`}</b>
                          <small>{l?.location}</small>
                        </span>
                      </div>
                    </td>
                    <td className="nowrap">
                      <span className="stage-pill-chip">{stageLabel(c.fromStage)}</span>
                      <ArrowRight size={11} className="muted" />
                      <span className={`stage-pill-chip to ${stageClass(c.toStage)}`}>
                        {stageLabel(c.toStage)}
                      </span>
                    </td>
                    <td className="reason-cell">{c.reason}</td>
                    <td className="muted nowrap">
                      {data.members.find((m) => m.id === c.actorId)?.name || "—"}
                    </td>
                    <td className="muted nowrap">
                      {relativeDay(c.createdAt, new Date(data.now))}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!data.stageChanges.length && (
          <Empty title="No stage changes recorded yet">
            When you move a lead, the reason is kept here.
          </Empty>
        )}
      </section>
      {pending && pendingLead && (
        <StageTransitionModal
          lead={pendingLead}
          targetStage={pending.stage}
          properties={data.properties}
          units={data.operations.units}
          busy={busy}
          onClose={() => setPending(null)}
          onSubmit={async (payload) => {
            const r = await act("lead.stage", { id: pendingLead.id, ...payload });
            if (r.ok) setPending(null);
          }}
        />
      )}
    </div>
  );
}
function ChevronDownSmall(){return <span aria-hidden="true">↓</span>;}

const ALERT_RANK: Record<string, number> = {
  missed: 0,
  overdue: 1,
  due_soon: 2,
  today: 3,
  upcoming: 4,
  closed: 5,
};

const ALERT_BADGE_CLASS: Record<string, string> = {
  missed: "bg-[#fdece6] text-[#a54531]",
  overdue: "bg-[#fdece6] text-[#a54531]",
  due_soon: "bg-[#fbefdc] text-[#9b6520]",
  today: "bg-[#fbefdc] text-[#9b6520]",
  upcoming: "bg-[#e8f4ed] text-[#167a54]",
};

export function FollowUps() {
  const { data, openLead, act, busy, go } = useCRM();
  const [tab, setTab] = useState("Scheduled & Overdue");
  const [scheduling, setScheduling] = useState(false);
  const [completing, setCompleting] = useState<FollowUp | null>(null);
  const [snoozing, setSnoozing] = useState<FollowUp | null>(null);
  const [cancelling, setCancelling] = useState<FollowUp | null>(null);

  const nowDate = new Date(data.now);
  const now = +nowDate;
  const openScheduled = data.followUps
    .filter((f) => ["Scheduled", "Snoozed", "Missed"].includes(f.status))
    .map((f) => {
      const alert = followupAlertState(f, nowDate);
      const effectiveAt =
        f.status === "Snoozed" && f.snoozedUntil ? f.snoozedUntil : f.scheduledAt;
      return { f, alert, effectiveAt };
    })
    .sort(
      (a, b) =>
        (ALERT_RANK[a.alert] ?? 5) - (ALERT_RANK[b.alert] ?? 5) ||
        a.effectiveAt.localeCompare(b.effectiveAt),
    );

  const inactiveList = data.leads.filter((l) =>
    due(l, data.settings.followupDays, now),
  );

  const closedFollowUps = data.followUps.filter((f) =>
    ["Completed", "Cancelled"].includes(f.status),
  );
  const activityHistory = data.activities.filter((a) => a.kind === "followup");

  type HistoryRow = {
    key: string;
    leadId: number;
    title: string;
    body: string;
    at: string;
    status: string;
  };

  const historyItems: HistoryRow[] = [
    ...closedFollowUps.map((f) => ({
      key: `fu-${f.id}`,
      leadId: f.leadId,
      title: `${f.kind} · ${f.title}`,
      body: f.outcome || f.note || `Follow-up ${f.status.toLowerCase()}`,
      at: f.completedAt || f.updatedAt || f.scheduledAt,
      status: f.status,
    })),
    ...activityHistory.map((a) => ({
      key: `act-${a.id}`,
      leadId: a.leadId,
      title: "Auto-nudge follow-up",
      body: a.body,
      at: a.createdAt,
      status: a.status,
    })),
  ].sort((a, b) => b.at.localeCompare(a.at));

  return (
    <div className="page-enter">
      <Heading
        title="Follow-ups"
        description="Manage dated buyer reminders, overdue tasks, and automated inactivity nudges."
      >
        <button className="btn secondary" onClick={() => go("Automations")}>
          <SlidersHorizontal size={15} />
          Manage automation
        </button>
        <button
          className="btn primary"
          onClick={() => setScheduling(true)}
        >
          <Plus size={16} />
          Schedule follow-up
        </button>
      </Heading>
      <div className="info-banner">
        <span className="banner-icon">
          <Zap size={20} />
        </span>
        <div>
          <b>
            {data.settings.followup
              ? "Automatic follow-ups are enabled"
              : "Automatic follow-ups are paused"}
          </b>
          <p>
            Opted-in leads receive a reminder after {data.settings.followupDays}{" "}
            days without a reply. Scheduled reminders also trigger alerts before due time.
          </p>
        </div>
        <span
          className={`status-pill ${data.settings.followup ? "enabled" : ""}`}
        >
          {data.settings.followup ? "Active" : "Paused"}
        </span>
      </div>
      <section className="panel">
        <div className="tabs">
          {[
            ["Scheduled & Overdue", openScheduled.length],
            ["Inactive (Auto-nudge)", inactiveList.length],
            ["History", historyItems.length],
          ].map(([t, n]) => (
            <button
              key={t}
              className={tab === t ? "active" : ""}
              onClick={() => setTab(String(t))}
            >
              {t}
              <small>{n}</small>
            </button>
          ))}
        </div>
        {tab === "Scheduled & Overdue" ? (
          <>
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Lead</th>
                    <th>Follow-up</th>
                    <th>Due</th>
                    <th>Status</th>
                    <th>Assignee</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {openScheduled.map(({ f, alert, effectiveAt }) => {
                    const l = data.leads.find((x) => x.id === f.leadId);
                    const assignee = data.members.find((m) => m.id === f.assigneeId);
                    return (
                      <tr key={f.id}>
                        <td>
                          <button
                            className="person-cell left"
                            onClick={() => openLead(f.leadId)}
                          >
                            <Avatar name={l?.name || "Lead"} color={l?.color} />
                            <span>
                              <b>{l?.name || `Lead #${f.leadId}`}</b>
                              <small>{l?.location || l?.phone || "—"}</small>
                            </span>
                          </button>
                        </td>
                        <td>
                          <div className="followup-cell grid gap-0.5">
                            <div>
                              <span className="soft-badge">{f.kind}</span>{" "}
                              <b>{f.title}</b>
                            </div>
                            {f.note && <small className="muted">{f.note}</small>}
                          </div>
                        </td>
                        <td className="nowrap">
                          <span className="inline-icon">
                            <Clock3 size={13} />
                            {relativeDay(effectiveAt, nowDate)} · {timeLabel(effectiveAt)}
                          </span>
                        </td>
                        <td>
                          <span
                            className={`fu-alert-pill inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                              ALERT_BADGE_CLASS[alert] || "bg-[#f0f2ef] text-[#58675c]"
                            }`}
                          >
                            {({
                              missed: "Missed",
                              overdue: "Overdue",
                              due_soon: "Due soon",
                              today: "Due today",
                              upcoming: "Upcoming",
                            } as Record<string, string>)[alert] || f.status}
                          </span>
                        </td>
                        <td className="nowrap muted">
                          {assignee?.name || "Team"}
                        </td>
                        <td>
                          <div className="followup-row-actions flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              disabled={busy}
                              className="btn mini-btn primary"
                              onClick={() => setCompleting(f)}
                            >
                              <Check size={12} />
                              Complete
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              className="btn mini-btn secondary"
                              onClick={() => {
                                const baseMs = Math.max(Date.now(), now);
                                void act("followup.snooze", {
                                  id: f.id,
                                  snoozedUntil: new Date(baseMs + DAY).toISOString(),
                                  reason: "Snoozed +1 day",
                                });
                              }}
                            >
                              Snooze +1d
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              className="btn mini-btn secondary"
                              onClick={() => setSnoozing(f)}
                            >
                              Reschedule
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              className="btn mini-btn secondary"
                              onClick={() => setCancelling(f)}
                            >
                              Cancel
                            </button>
                            {l?.phone && (
                              <a
                                href={`tel:${l.phone}`}
                                className="btn mini-btn secondary"
                                title={`Call ${l.phone}`}
                              >
                                <Phone size={12} />
                                Call
                              </a>
                            )}
                            {l?.phone && (
                              <button
                                type="button"
                                disabled={busy}
                                className="btn mini-btn secondary"
                                onClick={() => act("lead.followup", { id: l.id })}
                                title="Send or draft WhatsApp follow-up"
                              >
                                <MessageCircle size={12} />
                                WhatsApp
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {!openScheduled.length && (
              <Empty icon={CalendarClock} title="No scheduled follow-ups">
                Schedule a follow-up to track calls, visits, and document checks on time.
              </Empty>
            )}
          </>
        ) : tab === "Inactive (Auto-nudge)" ? (
          <>
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Lead</th>
                    <th>Last conversation</th>
                    <th>Pipeline stage</th>
                    <th>Next action</th>
                  </tr>
                </thead>
                <tbody>
                  {inactiveList.map((l) => (
                    <tr key={l.id}>
                      <td>
                        <button
                          className="person-cell left"
                          onClick={() => openLead(l.id)}
                        >
                          <Avatar name={l.name} color={l.color} />
                          <span>
                            <b>{l.name}</b>
                            <small>{l.location}</small>
                          </span>
                        </button>
                      </td>
                      <td>
                        <span className="inline-icon">
                          <Clock3 size={13} />
                          {Math.floor(
                            (now -
                              Math.max(
                                Date.parse(l.lastInboundAt || l.createdAt),
                                Date.parse(l.lastContactAt || l.createdAt),
                              )) /
                              DAY,
                          )}{" "}
                          days ago
                        </span>
                      </td>
                      <td>
                        <Stage stage={normalizeStage(l.stage)} />
                      </td>
                      <td>
                        <button
                          disabled={busy}
                          className="btn mini-btn secondary"
                          onClick={() => act("lead.followup", { id: l.id })}
                        >
                          <MessageCircle size={13} />
                          {l.demo || !data.connections.WhatsApp
                            ? "Create draft"
                            : "Follow up"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!inactiveList.length && (
              <Empty icon={ListChecks} title="You’re all caught up">
                No inactive leads are waiting for an auto-nudge right now.
              </Empty>
            )}
          </>
        ) : (
          <div className="followup-history">
            {historyItems.map((h) => {
              const l = data.leads.find((x) => x.id === h.leadId);
              return (
                <button
                  key={h.key}
                  className="history-row"
                  onClick={() => openLead(h.leadId)}
                >
                  <span className="notice-icon mint">
                    <MessageCircle size={16} />
                  </span>
                  <span>
                    <b>
                      {l?.name || `Lead #${h.leadId}`} · {h.title}
                    </b>
                    <p>{h.body}</p>
                    <small>
                      {dateLabel(h.at)} · {timeLabel(h.at)}
                    </small>
                  </span>
                  <span className="status-pill">{h.status}</span>
                </button>
              );
            })}
            {!historyItems.length && (
              <Empty icon={MessageCircle} title="No follow-ups recorded yet">
                Completed reminders and saved drafts will appear here.
              </Empty>
            )}
          </div>
        )}
      </section>

      {scheduling && (
        <FollowupScheduleModal
          leads={data.leads}
          nowIso={data.now}
          busy={busy}
          onClose={() => setScheduling(false)}
          onSubmit={async (payload) => {
            const r = await act("followup.schedule", payload);
            if (r.ok) setScheduling(false);
          }}
        />
      )}
      {completing && (
        <FollowupCompleteModal
          followUp={completing}
          leadName={data.leads.find((l) => l.id === completing.leadId)?.name}
          busy={busy}
          onClose={() => setCompleting(null)}
          onSubmit={async (payload) => {
            const r = await act("followup.complete", payload);
            if (r.ok) setCompleting(null);
          }}
        />
      )}
      {snoozing && (
        <FollowupSnoozeModal
          followUp={snoozing}
          leadName={data.leads.find((l) => l.id === snoozing.leadId)?.name}
          nowIso={data.now}
          busy={busy}
          onClose={() => setSnoozing(null)}
          onSubmit={async (payload) => {
            const r = await act("followup.snooze", payload);
            if (r.ok) setSnoozing(null);
          }}
        />
      )}
      {cancelling && (
        <FollowupCancelModal
          followUp={cancelling}
          leadName={data.leads.find((l) => l.id === cancelling.leadId)?.name}
          busy={busy}
          onClose={() => setCancelling(null)}
          onSubmit={async (payload) => {
            const r = await act("followup.cancel", payload);
            if (r.ok) setCancelling(null);
          }}
        />
      )}
    </div>
  );
}
