"use client";
import { useMemo } from "react";
import {
  AlertTriangle, ArrowRight, ArrowUpRight, BadgeCheck, Building2, CircleDollarSign,
  Clock3, HandCoins, Handshake, Layers3, PauseCircle, ReceiptIndianRupee, Store, TrendingUp, Wallet,
} from "lucide-react";
import {
  ACTIVE_BUYER_STAGES,
  STAGE_PROBABILITY,
  isVisitOrBeyond,
  money,
  normalizeStage,
  periodStart,
  stageLabel,
} from "@/lib/model";
import { aging, commissionLines, daysOverdue, outstanding } from "@/lib/finance-model";
import { useCRM } from "./context";
import { Avatar, Empty } from "./ui";

const DAY = 86400000;
const short = (n: number) => (n >= 1e7 ? `${(n / 1e7).toFixed(2)} Cr` : n >= 1e5 ? `${(n / 1e5).toFixed(1)} L` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(Math.round(n)));

function Row({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: "warn" | "good" }) {
  return (
    <div className="dash-fin-row">
      <span>{label}</span>
      <b className={tone === "warn" ? "warn" : tone === "good" ? "good" : ""}>{value}</b>
      {hint && <small>{hint}</small>}
    </div>
  );
}

/** Finance block: collections, receivables aging, commission and quotation pipeline. */
export function FinancePanels() {
  const { data, go } = useCRM();
  const canMoney = data.permissions.viewFinancials;
  const m = (n: number) => (canMoney ? money(n) : "—");
  const now = new Date(data.now);
  const monthStart = +periodStart("This month", now);
  const invoices = data.operations.invoices.filter((i) => i.status !== "Cancelled" && i.status !== "Draft");
  const receipts = data.operations.receipts;
  const invoicedMonth = invoices.filter((i) => Date.parse(i.issueDate) >= monthStart).reduce((n, i) => n + i.total, 0);
  const collectedMonth = receipts.filter((r) => Date.parse(r.receivedAt) >= monthStart).reduce((n, r) => n + r.amount + r.tdsAmount, 0);
  const open = invoices.filter((i) => outstanding(i) > 0);
  const overdue = open.filter((i) => daysOverdue(i, now) > 0);
  const outstandingTotal = invoices.reduce((n, i) => n + outstanding(i), 0);
  const buckets = aging(invoices, now);
  const lines = commissionLines({
    quotations: data.operations.quotations,
    properties: data.properties,
    agreements: data.operations.commissionAgreements,
    invoices: data.operations.invoices,
    units: data.operations.units,
    leads: data.leads,
  });
  const earned = lines.filter((l) => l.agreement).reduce((n, l) => n + l.total, 0);
  const receivedComm = lines.filter((l) => l.status === "Received").reduce((n, l) => n + l.total, 0);
  const unbilled = lines.filter((l) => l.status === "Accrued").reduce((n, l) => n + l.total, 0);
  const quotes = data.operations.quotations;
  const quoteTotals = ["Draft", "Shared", "Accepted", "Invoiced"].map((s) => ({ s, n: quotes.filter((q) => q.status === s).length, v: quotes.filter((q) => q.status === s).reduce((a, q) => a + q.grandTotal, 0) }));
  const maxBucket = Math.max(1, ...buckets.map((b) => b.amount));
  return (
    <div className="dash-finance-row">
      <section className="panel dash-fin-card">
        <div className="panel-head">
          <div><h2>Collections</h2><p>This month vs outstanding</p></div>
          <button className="icon-btn outlined mini" aria-label="Open finance records" onClick={() => go("Finance records")}><ArrowUpRight size={15} /></button>
        </div>
        <div className="dash-fin-hero">
          <div><small>Invoiced this month</small><b>{m(invoicedMonth)}</b></div>
          <div><small>Collected this month</small><b className="good">{m(collectedMonth)}</b></div>
          <div><small>Outstanding</small><b className={overdue.length ? "warn" : ""}>{m(outstandingTotal)}</b></div>
        </div>
        <div className="dash-aging">
          {buckets.map((b) => (
            <div className="dash-aging-col" key={b.bucket} title={`${b.bucket}: ${b.count} invoices · ${m(b.amount)}`}>
              <i className={b.bucket === "90+ days" ? "crit" : b.bucket === "Not due" ? "fresh" : ""} style={{ height: `${Math.max(4, (b.amount / maxBucket) * 100)}%` }} />
              <small>{b.bucket.replace(" days", "d")}</small>
            </div>
          ))}
        </div>
        <Row label="Overdue invoices" value={`${overdue.length} · ${m(overdue.reduce((n, i) => n + outstanding(i), 0))}`} tone={overdue.length ? "warn" : "good"} />
        <Row label="Collection rate" value={`${invoices.reduce((n, i) => n + i.total, 0) ? Math.round((invoices.reduce((n, i) => n + i.amountPaid, 0) / invoices.reduce((n, i) => n + i.total, 0)) * 100) : 0}%`} hint="Received ÷ invoiced" />
        <button className="dash-fin-link" onClick={() => go("Receipts")}><ReceiptIndianRupee size={13} />Record a receipt<ArrowRight size={12} /></button>
      </section>

      <section className="panel dash-fin-card">
        <div className="panel-head">
          <div><h2>Developer commission</h2><p>Earned on accepted sales</p></div>
          <button className="icon-btn outlined mini" aria-label="Open developer partners" onClick={() => go("Developer partners")}><ArrowUpRight size={15} /></button>
        </div>
        <div className="dash-fin-hero">
          <div><small>Earned (incl. GST)</small><b>{m(earned)}</b></div>
          <div><small>Received</small><b className="good">{m(receivedComm)}</b></div>
          <div><small>Not invoiced</small><b className={unbilled ? "warn" : ""}>{m(unbilled)}</b></div>
        </div>
        <div className="dash-comm-list">
          {data.operations.developers.slice(0, 4).map((d) => {
            const dl = lines.filter((l) => l.developerId === d.id);
            const total = dl.reduce((n, l) => n + l.total, 0);
            const rate = data.operations.commissionAgreements.find((a) => a.developerId === d.id && a.status === "Active");
            const max = Math.max(1, ...data.operations.developers.map((x) => lines.filter((l) => l.developerId === x.id).reduce((n, l) => n + l.total, 0)));
            return (
              <div className="dash-comm-row" key={d.id}>
                <span className={`lender-mark ${d.color}`}>{d.name.slice(0, 2).toUpperCase()}</span>
                <span><b>{d.name}</b><small>{dl.length} bookings · {rate ? `${(rate.rateBps / 100).toFixed(2)}%` : "No agreement"}</small></span>
                <div className="dash-comm-bar"><i style={{ width: `${(total / max) * 100}%` }} /></div>
                <strong>{m(total)}</strong>
              </div>
            );
          })}
        </div>
        <button className="dash-fin-link" onClick={() => go("Developer partners")}><HandCoins size={13} />Raise a commission invoice<ArrowRight size={12} /></button>
      </section>

      <section className="panel dash-fin-card">
        <div className="panel-head">
          <div><h2>Quotation pipeline</h2><p>Cost sheets by stage</p></div>
          <button className="icon-btn outlined mini" aria-label="Open quotations" onClick={() => go("Quotations")}><ArrowUpRight size={15} /></button>
        </div>
        {quoteTotals.map((q) => (
          <Row key={q.s} label={q.s} value={`${q.n} · ${m(q.v)}`} tone={q.s === "Accepted" || q.s === "Invoiced" ? "good" : undefined} />
        ))}
        <div className="dash-quote-bar">
          {quoteTotals.map((q) => {
            const total = quoteTotals.reduce((n, x) => n + x.n, 0) || 1;
            return <i key={q.s} className={`qs-${q.s.toLowerCase()}`} style={{ width: `${(q.n / total) * 100}%` }} title={`${q.s}: ${q.n}`} />;
          })}
        </div>
        <Row label="Quote → invoice" value={`${quotes.filter((q) => ["Shared", "Accepted", "Invoiced"].includes(q.status)).length ? Math.round((quotes.filter((q) => q.status === "Invoiced").length / quotes.filter((q) => ["Shared", "Accepted", "Invoiced"].includes(q.status)).length) * 100) : 0}%`} hint="Of quotes that reached the client" />
        <Row label="Avg. quote value" value={m(quotes.length ? quotes.reduce((n, q) => n + q.grandTotal, 0) / quotes.length : 0)} />
        <button className="dash-fin-link" onClick={() => go("Quotations")}><CircleDollarSign size={13} />Create a quotation<ArrowRight size={12} /></button>
      </section>
    </div>
  );
}

/** Sales block: funnel, velocity, bookings and loan finance. */
export function SalesPanels() {
  const { data, go, openLead } = useCRM();
  const canMoney = data.permissions.viewFinancials;
  const m = (n: number) => (canMoney ? money(n) : "—");
  const now = new Date(data.now);
  const monthStart = +periodStart("This month", now);
  const leads = data.leads;
  const open = leads.filter((l) => !["Deal closed", "Cancelled", "On hold"].includes(normalizeStage(l.stage)));
  const onHold = leads.filter((l) => normalizeStage(l.stage) === "On hold");
  const closed = leads.filter((l) => normalizeStage(l.stage) === "Deal closed");
  const cancelled = leads.filter((l) => normalizeStage(l.stage) === "Cancelled");
  const bookings = data.operations.quotations.filter((q) => ["Accepted", "Invoiced"].includes(q.status));
  const monthBookings = bookings.filter((q) => Date.parse(q.updatedAt || q.createdAt) >= monthStart);
  const saleValue = bookings.reduce((n, q) => n + q.propertyValue, 0);
  const weighted = open.reduce(
    (n, l) => n + Math.round((l.budget * (STAGE_PROBABILITY[normalizeStage(l.stage)] || 0)) / 100),
    0,
  );
  const maxStage = Math.max(1, ...ACTIVE_BUYER_STAGES.map((s) => leads.filter((l) => normalizeStage(l.stage) === s).length));
  const visits = data.visits.filter((v) => v.status !== "Cancelled");
  const visitsDone = visits.filter((v) => v.status === "Completed").length;
  const visitReached = leads.filter((l) => isVisitOrBeyond(l.stage)).length;
  const conv = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
  const recentBookings = [...bookings].sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt)).slice(0, 4);
  return (
    <div className="dash-sales-row">
      <section className="panel dash-sales-card">
        <div className="panel-head">
          <div><h2>Sales performance</h2><p>Month to date and all-time</p></div>
          <span className="live-badge"><i />Live</span>
        </div>
        <div className="dash-sales-hero">
          <div><small>Bookings (month)</small><b>{monthBookings.length}</b><span>{m(monthBookings.reduce((n, q) => n + q.propertyValue, 0))} sale value</span></div>
          <div><small>Sale value (all)</small><b>{m(saleValue)}</b><span>{bookings.length} accepted / invoiced</span></div>
          <div><small>Lead → close</small><b>{conv(closed.length, leads.length)}%</b><span>{closed.length} closed of {leads.length}</span></div>
        </div>
        <div className="dash-funnel">
          {ACTIVE_BUYER_STAGES.map((s) => {
            const n = leads.filter((l) => normalizeStage(l.stage) === s).length;
            return (
              <div className="dash-funnel-row" key={s}>
                <span>{stageLabel(s)}</span>
                <div><i style={{ width: `${(n / maxStage) * 100}%` }} /></div>
                <b>{n}</b>
              </div>
            );
          })}
        </div>
        <div className="dash-sales-foot">
          <span><TrendingUp size={13} />Weighted pipeline <b>{m(weighted)}</b></span>
          <span><Clock3 size={13} />Visit → close <b>{conv(closed.length, visitReached || visitsDone || closed.length)}%</b></span>
          <span><PauseCircle size={13} />On hold <b>{onHold.length}</b></span>
          <span className={cancelled.length ? "warn" : ""}><AlertTriangle size={13} />{stageLabel("Cancelled")} <b>{cancelled.length}</b></span>
        </div>
        <button className="dash-fin-link" onClick={() => go("Sales pipeline")}><Layers3 size={13} />Open the pipeline<ArrowRight size={12} /></button>
      </section>

      <section className="panel dash-sales-card">
        <div className="panel-head">
          <div><h2>Recent bookings</h2><p>Latest accepted and invoiced sales</p></div>
          <button className="icon-btn outlined mini" aria-label="Open quotations" onClick={() => go("Quotations")}><ArrowUpRight size={15} /></button>
        </div>
        {recentBookings.length ? recentBookings.map((q) => {
          const c = data.clients.find((x) => x.id === q.clientId);
          const p = data.properties.find((x) => x.id === q.propertyId);
          const d = data.operations.developers.find((x) => x.id === p?.developerId);
          return (
            <button className="dash-booking" key={q.id} onClick={() => c && openLead(data.leads.find((l) => l.clientId === c.id)?.id ?? 0)}>
              <Avatar name={c?.name || "Client"} color={c?.color} size={30} />
              <span>
                <b>{p?.projectName || p?.name || q.reference}</b>
                <small>{c?.name}{d ? ` · ${d.name}` : ""}</small>
              </span>
              <span className="dash-booking-right">
                <strong>{m(q.propertyValue)}</strong>
                <small className={q.status === "Invoiced" ? "good" : ""}>{q.status}</small>
              </span>
            </button>
          );
        }) : <Empty title="No bookings yet">Convert an accepted quotation to see it here.</Empty>}
        <div className="dash-loan-strip">
          <span className="large-icon lilac"><Handshake size={18} /></span>
          <div>
            <b>{data.finance.profiles.length} home-loan cases</b>
            <small>{canMoney ? `${m(data.finance.profiles.reduce((n, p) => n + p.requestedAmount, 0))} requested` : "Financials restricted"} · {data.finance.applications.filter((a) => ["Sanctioned", "Disbursed"].includes(a.status)).length} sanctioned</small>
          </div>
          <button className="text-action" onClick={() => go("Home loans")}>Open<ArrowRight size={12} /></button>
        </div>
      </section>
    </div>
  );
}

/** Inventory block: category split, availability, sell-through, attention list. */
export function InventoryPanels() {
  const { data, go, open } = useCRM();
  const canMoney = data.permissions.viewFinancials;
  const m = (n: number) => (canMoney ? money(n) : "—");
  const now = new Date(data.now);
  const soldIds = useMemo(() => new Set(data.operations.quotations.filter((q) => ["Accepted", "Invoiced"].includes(q.status) && q.propertyId).map((q) => q.propertyId)), [data.operations.quotations]);
  const cats = useMemo(() => {
    const map = new Map<string, { units: number; value: number; sold: number; visits: number }>();
    for (const p of data.properties) {
      const row = map.get(p.category) || { units: 0, value: 0, sold: 0, visits: 0 };
      row.units++; row.value += p.price; if (soldIds.has(p.id)) row.sold++;
      row.visits += data.visits.filter((v) => v.propertyId === p.id).length;
      map.set(p.category, row);
    }
    return [...map.entries()].map(([category, v]) => ({ category, ...v })).sort((a, b) => b.value - a.value);
  }, [data.properties, data.visits, soldIds]);
  const totalUnits = data.properties.length;
  const available = data.properties.filter((p) => p.available && !soldIds.has(p.id)).length;
  const totalValue = data.properties.reduce((n, p) => n + p.price, 0);
  const sellThrough = totalUnits ? Math.round((soldIds.size / totalUnits) * 100) : 0;
  const maxCat = Math.max(1, ...cats.map((c) => c.value));
  const stale = data.properties.filter((p) => p.available && !soldIds.has(p.id)).map((p) => {
    const lastVisit = data.visits.filter((v) => v.propertyId === p.id).sort((a, b) => b.scheduledAt.localeCompare(a.scheduledAt))[0];
    const last = lastVisit ? Date.parse(lastVisit.scheduledAt) : 0;
    return { p, days: last ? Math.floor((+now - last) / DAY) : null };
  }).sort((a, b) => (b.days ?? 9999) - (a.days ?? 9999)).slice(0, 4);
  return (
    <div className="dash-inventory-row">
      <section className="panel dash-inv-card">
        <div className="panel-head">
          <div><h2>Inventory by category</h2><p>Residential, commercial, plots and more</p></div>
          <button className="icon-btn outlined mini" aria-label="Open inventory" onClick={() => go("Property inventory")}><ArrowUpRight size={15} /></button>
        </div>
        <div className="dash-inv-hero">
          <div><small>Units</small><b>{totalUnits}</b><span>{available} available</span></div>
          <div><small>Inventory value</small><b>{m(totalValue)}</b><span>{cats.length} categories</span></div>
          <div><small>Sell-through</small><b>{sellThrough}%</b><span>{soldIds.size} sold</span></div>
        </div>
        <div className="dash-cat-bars">
          {cats.map((c) => (
            <div className="dash-cat-row" key={c.category}>
              <span><Store size={13} />{c.category}</span>
              <div><i style={{ width: `${(c.value / maxCat) * 100}%` }} /></div>
              <b>{c.units}<small>{m(c.value)}</small></b>
            </div>
          ))}
        </div>
        <div className="dash-cat-legend">
          {cats.map((c) => <span key={c.category}><i />{c.category} · {c.units} units · {c.sold} sold</span>)}
        </div>
      </section>

      <section className="panel dash-inv-card">
        <div className="panel-head">
          <div><h2>Project sell-through</h2><p>Developer stock and absorption</p></div>
          <button className="icon-btn outlined mini" aria-label="Open developer partners" onClick={() => go("Developer partners")}><ArrowUpRight size={15} /></button>
        </div>
        {data.operations.developers.slice(0, 4).map((d) => {
          const ps = data.properties.filter((p) => p.developerId === d.id);
          const sold = ps.filter((p) => soldIds.has(p.id)).length;
          const rate = ps.length ? Math.round((sold / ps.length) * 100) : 0;
          return (
            <div className="dash-sell-row" key={d.id}>
              <span className={`lender-mark ${d.color}`}>{d.name.slice(0, 2).toUpperCase()}</span>
              <span><b>{d.name}</b><small>{new Set(ps.map((p) => p.projectName || p.name)).size} projects · {sold}/{ps.length} units sold</small></span>
              <div className="dash-sell-bar"><i style={{ width: `${rate}%` }} /></div>
              <strong>{rate}%</strong>
            </div>
          );
        })}
        <div className="dash-attention">
          <div className="dash-attention-head"><BadgeCheck size={14} /><b>Needs attention</b><small>Available stock with no recent visit</small></div>
          {stale.map(({ p, days }) => (
            <button className="dash-attention-row" key={p.id} onClick={() => open({ kind: "property", id: p.id })}>
              <Building2 size={14} />
              <span><b>{p.projectName || p.name}</b><small>{p.category} · {p.location}</small></span>
              <span className={days === null || days > 45 ? "warn" : ""}>{days === null ? "No visits" : `${days}d since visit`}</span>
            </button>
          ))}
          {!stale.length && <p className="empty-inline">Every available unit has recent activity.</p>}
        </div>
        <button className="dash-fin-link" onClick={() => go("Property inventory")}><Layers3 size={13} />Manage inventory<ArrowRight size={12} /></button>
      </section>
    </div>
  );
}

export function WalletRow() {
  const { data } = useCRM();
  const canMoney = data.permissions.viewFinancials;
  if (!canMoney) return null;
  const invoices = data.operations.invoices.filter((i) => i.status !== "Cancelled" && i.status !== "Draft");
  const outstanding = invoices.reduce((n, i) => n + Math.max(0, i.total - i.amountPaid), 0);
  return (
    <div className="dash-wallet-strip">
      <span className="large-icon mint"><Wallet size={19} /></span>
      <div><b>{money(outstanding)} receivable</b><small>{invoices.filter((i) => i.total - i.amountPaid > 0).length} open invoices across clients and developers</small></div>
      <span className="dash-wallet-chip"><Clock3 size={12} />Oldest {Math.max(0, ...invoices.filter((i) => i.total > i.amountPaid).map((i) => daysOverdue(i, new Date(data.now))))} days past due</span>
    </div>
  );
}
