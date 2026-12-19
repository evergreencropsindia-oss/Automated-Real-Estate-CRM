"use client";
import { useMemo, useState } from "react";
import { BarChart3, Building2, ClipboardList, FileSpreadsheet, Gauge, HandCoins, Landmark, Lightbulb, MapPin, Target, TrendingUp, UsersRound, Wallet } from "lucide-react";
import { money } from "@/lib/model";
import { buildReport } from "@/lib/report-engine";
import type { ReportPeriod, ReportScope } from "@/lib/report-model";
import { useCRM } from "../context";
import { Avatar } from "../ui";
import { ComboTrend, FunnelChart, HBars } from "./Charts";
import { KpiCard, Meter, ReportCard, ReportNotice, ReportTable, ReportToolbar } from "./Chrome";

const TABS = [
  { id: "overview", label: "Executive overview", Icon: BarChart3 },
  { id: "sales", label: "Sales & forecast", Icon: TrendingUp },
  { id: "projects", label: "Developers & projects", Icon: Building2 },
  { id: "commission", label: "Developer commission", Icon: HandCoins },
  { id: "collections", label: "Finance & collections", Icon: Wallet },
  { id: "users", label: "Team performance", Icon: UsersRound },
  { id: "sources", label: "Lead sources", Icon: Target },
  { id: "inventory", label: "Inventory", Icon: MapPin },
  { id: "loans", label: "Home loans", Icon: Landmark },
  { id: "operations", label: "Operations", Icon: ClipboardList },
  { id: "rera", label: "RERA", Icon: FileSpreadsheet },
] as const;
type Tab = (typeof TABS)[number]["id"];
const EXPORT: Record<Tab, string> = { overview: "overview", sales: "sales", projects: "projects", commission: "commission", collections: "collections", users: "users", sources: "sources", inventory: "inventory", loans: "loans", operations: "operations", rera: "rera" };

export default function ReportsCenter() {
  const { data, go } = useCRM();
  const [tab, setTab] = useState<Tab>("overview");
  const [scope, setScope] = useState<ReportScope>({ period: "This quarter" as ReportPeriod, ...(!data.permissions.viewAllClients ? { ownerId: data.currentMember.id } : {}) });
  const r = useMemo(() => buildReport(data, scope), [data, scope]);
  const canMoney = data.permissions.viewFinancials;
  const m = (n: number) => (canMoney ? money(n) : "—");
  const inr = (n: number) => (canMoney ? `₹${Math.round(n).toLocaleString("en-IN")}` : "—");
  const kpi = (key: string) => r.kpis.find((k) => k.key === key)!;
  return <div className="page-enter reports-page">
    <ReportToolbar scope={scope} setScope={setScope} section={`report-${tab === "projects" ? (scope.developerId ? "projects" : "developers") : EXPORT[tab]}`} />
    <div className="report-nav" role="tablist" aria-label="Report sections">{TABS.map(({ id, label, Icon }) => <button role="tab" aria-selected={tab === id} key={id} className={tab === id ? "active" : ""} onClick={() => setTab(id)}><Icon size={14} />{label}</button>)}</div>
    <div className="report-section-title"><div><span className="small-eyebrow">{scope.period.toUpperCase()}{r.previousLabel ? " · COMPARED WITH PREVIOUS PERIOD" : ""}</span><h2>{TABS.find((t) => t.id === tab)?.label}</h2></div><span className="report-fresh"><i />Live · {new Date(data.now).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}</span></div>

    {tab === "overview" && <>
      <div className="report-kpi-grid">{r.kpis.map((k) => <KpiCard key={k.key} k={k} canMoney={canMoney} />)}</div>
      <div className="report-two-wide"><ComboTrend points={r.trend} mode="sales" canMoney={canMoney} />
        <ReportCard title="Key insights" subtitle="Automatically generated from this period’s data." className="insights-card">{r.insights.length ? <ul className="insight-list">{r.insights.map((t) => <li key={t}><Lightbulb size={13} />{t}</li>)}</ul> : <p className="empty-inline">Not enough activity in this period for insights.</p>}</ReportCard></div>
      <div className="report-two"><FunnelChart rows={r.funnel} />
        <ReportCard title="Weighted forecast" subtitle="Open pipeline × stage probability."><div className="forecast-hero"><span><small>Weighted pipeline</small><b>{m(r.forecast.reduce((n, f) => n + f.weighted, 0))}</b></span><span><small>Expected commission</small><b>{m(r.forecastCommission)}</b></span></div><HBars rows={r.forecast.map((f) => ({ label: f.stage, sub: `${f.count} leads · ${f.probability}%`, value: f.weighted }))} money={m} /></ReportCard></div>
    </>}

    {tab === "sales" && <>
      <div className="report-kpi-grid four">{["leads", "qualified", "bookings", "saleValue"].map((k) => <KpiCard key={k} k={kpi(k)} canMoney={canMoney} />)}</div>
      <div className="report-two"><FunnelChart rows={r.funnel} /><ReportCard title="Open lead aging" subtitle="How long open leads have been in the pipeline."><HBars rows={r.leadAging.map((a) => ({ label: a.bucket, sub: canMoney ? `${m(a.amount)} budget` : undefined, value: a.count, tone: a.bucket === "60+ days" ? "warn" : "" }))} /></ReportCard></div>
      <ReportCard title="Probability-weighted forecast" subtitle={`Stage probabilities: New 10%, Interested 30%, Site visit 60%. Expected commission uses the average active developer rate + GST: ${m(r.forecastCommission)}.`}><ReportTable headers={["Stage", "Open leads", "Declared budget", "Probability", "Weighted value"]} numeric={[1, 2, 3, 4]} rows={r.forecast.map((f) => [f.stage, f.count, m(f.value), `${f.probability}%`, <b key="w">{m(f.weighted)}</b>])} /></ReportCard>
      <ReportCard title="Stale leads — no contact for 14+ days" subtitle="Prioritise re-engagement before these go cold."><ReportTable headers={["Lead", "Owner", "Stage", "Source", "Days since contact", "Budget"]} numeric={[4, 5]} rows={r.staleLeads.map((s) => [<b key="n">{s.name}</b>, s.owner, s.stage, s.source, <span key="d" className={s.days > 30 ? "text-warn" : ""}>{s.days}</span>, m(s.budget)])} /></ReportCard>
    </>}

    {tab === "projects" && <>
      <ReportCard title="Developer partner performance" subtitle="Inventory, sell-through and commission position by developer." action={<button className="btn secondary mini-btn" onClick={() => go("Developer partners")}>Open developer partners</button>}><ReportTable headers={["Developer", "Projects", "Sold / units", "Sell-through", "Inventory value", "Sale value", "Commission earned", "Received", "Outstanding", "Active rates"]} numeric={[4, 5, 6, 7, 8]} rows={r.developers.map((d) => [<b key="n">{d.name}</b>, d.projects, `${d.sold} / ${d.units}`, <Meter key="s" value={d.sellThrough} />, m(d.inventoryValue), m(d.saleValue), m(d.commission), m(d.received), m(d.outstanding + d.uninvoiced), <small key="r">{d.activeRate}</small>])} /></ReportCard>
      <ReportCard title="Project-wise sales" subtitle="Demand, conversion and absorption for each project."><ReportTable headers={["Project", "Developer", "Units", "Sold", "Sell-through", "Price range", "Area leads", "Visits", "Quotes", "Bookings", "Sale value"]} numeric={[2, 3, 6, 7, 8, 9, 10]} rows={r.projects.map((p) => [<b key="p">{p.project}</b>, p.developer, p.units, p.sold, <Meter key="s" value={p.sellThrough} />, p.minPrice === p.maxPrice ? m(p.minPrice) : `${m(p.minPrice)} – ${m(p.maxPrice)}`, p.leads, p.visits, p.quotes, p.accepted, m(p.saleValue)])} /></ReportCard>
    </>}

    {tab === "commission" && <>
      <div className="report-kpi-grid four">{[{ l: "Commission earned", v: r.commission.reduce((n, c) => n + c.total, 0) }, { l: "Invoiced to developers", v: r.commission.reduce((n, c) => n + c.invoiced, 0) }, { l: "Received", v: r.commission.reduce((n, c) => n + c.received, 0) }, { l: "Earned, not invoiced", v: r.commission.reduce((n, c) => n + c.uninvoiced, 0) }].map((x) => <div className="panel report-kpi advanced" key={x.l}><small>{x.l}</small><b>{m(x.v)}</b><div className="kpi-foot"><span>Bookings in {scope.period.toLowerCase()}</span></div></div>)}</div>
      <ReportCard title="Commission by developer agreement" subtitle="Accepted sales valued at the agreement terms in force on the booking date." action={<button className="btn secondary mini-btn" onClick={() => go("Invoices")}>Raise invoices</button>}><ReportTable headers={["Developer", "Scope", "Rate", "Basis", "Payable when", "Bookings", "Sale value", "Commission", "GST", "Invoiced", "Received", "Not invoiced"]} numeric={[5, 6, 7, 8, 9, 10, 11]} rows={r.commission.map((c) => [<b key="d">{c.developer}</b>, c.scope, c.rate, c.basis, c.trigger, c.bookings, m(c.saleValue), m(c.commission), m(c.gst), m(c.invoiced), m(c.received), <b key="u" className={c.uninvoiced ? "text-warn" : ""}>{m(c.uninvoiced)}</b>])} /></ReportCard>
      <ReportNotice>Bookings with no active agreement for their date appear as “No active agreement” and earn nothing until terms are added under Developer partners. Commission is shown including GST.</ReportNotice>
    </>}

    {tab === "collections" && <>
      <div className="report-kpi-grid">{[["Invoiced (period)", inr(r.collections.invoiced)], ["Collected (period)", inr(r.collections.collected)], ["Outstanding", inr(r.collections.outstanding)], ["Overdue", inr(r.collections.overdue)], ["DSO", r.collections.dso ? `${r.collections.dso} days` : "—"], ["Collection rate", `${r.collections.collectionRate}%`]].map(([l, v]) => <div className="panel report-kpi advanced" key={l}><small>{l}</small><b>{v}</b></div>)}</div>
      <div className="report-two-wide"><ComboTrend points={r.trend} mode="cash" canMoney={canMoney} /><ReportCard title="Receivables aging"><HBars rows={r.collections.aging.map((a) => ({ label: a.bucket, sub: `${a.count} invoices`, value: a.amount, tone: a.bucket === "90+ days" ? "warn" : a.bucket === "Not due" ? "fresh" : "" }))} money={inr} /></ReportCard></div>
      <div className="report-two"><ReportCard title="Top debtors" subtitle="Highest outstanding balances."><ReportTable headers={["Party", "Type", "Outstanding", "Oldest overdue"]} numeric={[2, 3]} rows={r.collections.debtors.map((d) => [<b key="p">{d.party}</b>, d.kind, inr(d.amount), d.oldest > 0 ? `${d.oldest} days` : "Current"])} /></ReportCard>
        <ReportCard title="Collections by payment mode"><HBars rows={r.collections.byMode.map((x) => ({ label: x.mode, sub: `${x.count} receipts`, value: x.amount }))} money={inr} /></ReportCard></div>
    </>}

    {tab === "users" && <ReportCard title="Team leaderboard" subtitle="Bookings, target attainment, collections, task discipline and lead hygiene per user."><ReportTable headers={["User", "Leads", "Qualified", "Visits", "Closed", "Conv.", "Bookings", "Sale value", "Target attainment", "Collected", "Tasks done / open", "Overdue", "Stale leads"]} numeric={[1, 2, 3, 4, 6, 7, 9, 11, 12]} rows={r.users.map((u, i) => [<span className="report-user-cell" key="u"><span className="rank">{i + 1}</span><Avatar name={u.name} color={u.color} size={25} /><span><b>{u.name}</b><small>{u.role} · {u.clients} clients</small></span></span>, u.leads, u.qualified, u.visits, u.closed, `${u.conversion}%`, u.bookings, m(u.saleValue), u.attainment === null ? <small key="t" className="muted">No target set</small> : <Meter key="t" value={u.attainment} tone={u.attainment >= 100 ? "green" : u.attainment >= 50 ? "gold" : "red"} />, m(u.collected), `${u.tasksDone} / ${u.tasksOpen}`, u.overdue, u.stale])} /></ReportCard>}

    {tab === "sources" && <div className="report-two-wide"><ReportCard title="Source quality & ROI" subtitle="Which channels bring buyers who actually close."><ReportTable headers={["Source", "Leads", "Qualified", "Visit stage+", "Closed", "Conversion", "Bookings", "Sale value", "Share of sales"]} numeric={[1, 2, 3, 4, 6, 7]} rows={r.sources.map((s) => [<b key="s">{s.source}</b>, s.leads, s.qualified, s.visits, s.closed, <Meter key="c" value={s.conversion} />, s.bookings, m(s.saleValue), `${s.share}%`])} /></ReportCard><ReportCard title="Lead volume by source"><HBars rows={r.sources.map((s) => ({ label: s.source, sub: `${s.conversion}% close rate`, value: s.leads }))} /></ReportCard></div>}

    {tab === "inventory" && <ReportCard title="Inventory status & demand" subtitle="Every unit with its developer, availability and demand signals."><ReportTable headers={["Project / unit", "Developer", "Location", "Type", "Price", "Status", "Area leads", "Visits", "Quotes"]} numeric={[4, 6, 7, 8]} rows={r.inventory.map((i) => [<b key="p">{i.project}</b>, i.developer, i.location, i.type, m(i.price), <span key="s" className={`finance-status ${i.status === "Sold" ? "positive" : i.status === "Available" ? "neutral-status" : "warning"}`}><i />{i.status}</span>, i.leads, i.visits, i.quotes])} /></ReportCard>}

    {tab === "loans" && <><div className="report-kpi-grid four">{[["Loan cases", String(r.loans.cases)], ["Requested", m(r.loans.requested)], ["Sanction rate", `${r.loans.sanctionRate}%`], ["Disbursed", m(r.loans.disbursed)]].map(([l, v]) => <div className="panel report-kpi advanced" key={l}><small>{l}</small><b>{v}</b></div>)}</div><ReportCard title="Application pipeline" subtitle="Home-loan applications by stage."><HBars rows={r.loans.stages.map((s) => ({ label: s.stage, sub: canMoney ? m(s.amount) : undefined, value: s.count }))} /></ReportCard></>}

    {tab === "operations" && <div className="report-two"><ReportCard title="Task execution by user"><ReportTable headers={["Assignee", "Pending", "In progress", "Completed", "Overdue", "Completion"]} numeric={[1, 2, 3, 4]} rows={r.tasks.map((t) => [<b key="a">{t.assignee}</b>, t.pending, t.inProgress, t.completed, t.overdue, <Meter key="c" value={t.completion} />])} /></ReportCard><ReportCard title="Quotation pipeline" subtitle={`Quote-to-invoice conversion: ${r.quoteToInvoice}%`}><ReportTable headers={["Status", "Quotes", "Quote value", "Sale value"]} numeric={[1, 2, 3]} rows={r.quotations.map((q) => [q.status, q.count, m(q.value), m(q.saleValue)])} /></ReportCard></div>}

    {tab === "rera" && <ReportCard title="Maharashtra RERA lead generation" subtitle="Registered projects by district and conversion into leads." action={<button className="btn secondary mini-btn" onClick={() => go("RERA leads")}>Open RERA leads</button>}><ReportTable headers={["District", "Projects", "Registered in 30 days", "Leads generated", "Conversion"]} numeric={[1, 2, 3]} rows={r.rera.map((x) => [<b key="d">{x.district}</b>, x.projects, x.recent, x.leads, <Meter key="c" value={x.conversion} />])} /></ReportCard>}

    <ReportNotice><Gauge size={0} />Sale value is the agreement value of accepted or invoiced quotations. Collections include TDS credit. Deltas compare with the immediately preceding period of equal length. Financial figures follow your role permissions.</ReportNotice>
  </div>;
}
