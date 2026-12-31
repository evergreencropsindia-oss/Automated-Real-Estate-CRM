import type { Workspace } from "./model";
import { ACTIVE_BUYER_STAGES, isVisitOrBeyond, normalizeStage, STAGE_PROBABILITY } from "./model";
import { periodEndForKey, periodStartForKey, previousPeriodRange } from "./operations-model";
import { agingBucket, AGING_BUCKETS, commissionLines, daysOverdue, outstanding, type Invoice } from "./finance-model";
import type { Kpi, ReportPayload, ReportScope } from "./report-model";

const DAY = 86400000;
const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0);
const PROBABILITY = STAGE_PROBABILITY;
type Range = { start: Date; end: Date };
const inR = (iso: string | null | undefined, r: Range) => { if (!iso) return false; const t = Date.parse(iso); return t >= +r.start && t < +r.end; };

export function buildReport(data: Workspace, scope: ReportScope): ReportPayload {
  const now = new Date(data.now);
  const range: Range = { start: periodStartForKey(scope.period, now), end: periodEndForKey(scope.period, now) };
  const prev = previousPeriodRange(scope.period, now);
  const q = (scope.q || "").trim().toLowerCase();
  const match = (...v: (string | number | null | undefined)[]) => !q || v.some((x) => String(x ?? "").toLowerCase().includes(q));

  // ---- Scoped universes -------------------------------------------------
  const clients = data.clients.filter((c) => (!scope.ownerId || c.ownerId === scope.ownerId) && (!scope.source || c.source === scope.source));
  const clientIds = new Set(clients.map((c) => c.id));
  const leads = data.leads.filter((l) => (!scope.ownerId || l.memberId === scope.ownerId) && (!scope.source || l.source === scope.source));
  const properties = data.properties.filter((p) => !scope.developerId || p.developerId === scope.developerId);
  const propIds = new Set(properties.map((p) => p.id));
  const quotes = data.operations.quotations.filter((x) => clientIds.has(x.clientId) && (!scope.developerId || (x.propertyId != null && propIds.has(x.propertyId))));
  const isBooking = (x: { status: string }) => x.status === "Accepted" || x.status === "Invoiced";
  const lines = commissionLines({ quotations: quotes, properties: data.properties, agreements: data.operations.commissionAgreements, invoices: data.operations.invoices, units: data.operations.units, leads: data.leads }).filter((l) => !scope.developerId || l.developerId === scope.developerId);
  const invoices = data.operations.invoices.filter((i) => i.status !== "Cancelled" && i.status !== "Draft" && (i.kind === "Client" ? i.clientId != null && clientIds.has(i.clientId) && !scope.developerId : !scope.ownerId && !scope.source && (!scope.developerId || i.developerId === scope.developerId)));
  const invoiceIds = new Set(invoices.map((i) => i.id));
  const receipts = data.operations.receipts.filter((r) => invoiceIds.has(r.invoiceId));
  const visits = data.visits.filter((v) => leads.some((l) => l.id === v.leadId) && (!scope.developerId || propIds.has(v.propertyId)));

  // ---- KPI calculator (reused for previous period) -----------------------
  const metrics = (r: Range) => {
    const L = leads.filter((l) => inR(l.createdAt, r));
    const B = quotes.filter((x) => isBooking(x) && inR(x.updatedAt, r));
    const C = lines.filter((l) => l.agreement && inR(l.quote.updatedAt, r));
    const I = invoices.filter((i) => inR(i.issueDate, r));
    const R = receipts.filter((x) => inR(x.receivedAt, r));
    return {
      leads: L.length, qualified: pct(L.filter((l) => normalizeStage(l.stage) !== "New Leads").length, L.length), visits: visits.filter((v) => inR(v.scheduledAt, r)).length,
      bookings: B.length, saleValue: B.reduce((n, x) => n + x.propertyValue, 0), conversion: pct(L.filter((l) => l.stage === "Deal Closed").length, L.length),
      commission: C.reduce((n, l) => n + l.total, 0), invoiced: I.reduce((n, i) => n + i.total, 0), collected: R.reduce((n, x) => n + x.amount + x.tdsAmount, 0),
      avgBooking: B.length ? Math.round(B.reduce((n, x) => n + x.propertyValue, 0) / B.length) : 0,
    };
  };
  const cur = metrics(range), old = prev ? metrics(prev) : null;
  const totalOutstanding = invoices.reduce((n, i) => n + outstanding(i), 0);
  const k = (key: keyof typeof cur, label: string, format: Kpi["format"], hint: string, goodWhenUp = true): Kpi => ({ key, label, value: cur[key], prev: old ? old[key] : null, format, hint, goodWhenUp });
  const kpis: Kpi[] = [
    k("leads", "Leads acquired", "count", "New enquiries in period"),
    k("qualified", "Qualification rate", "percent", "Leads beyond New"),
    k("visits", "Site visits", "count", "Scheduled walkthroughs"),
    k("bookings", "Bookings", "count", "Accepted + invoiced sales"),
    k("saleValue", "Sale value", "money", "Agreement value of bookings"),
    k("commission", "Commission earned", "money", "Incl. GST at agreed rates"),
    k("collected", "Collections", "money", "Receipts incl. TDS"),
    { key: "outstanding", label: "Receivables", value: totalOutstanding, prev: null, format: "money", hint: "Open balance today", goodWhenUp: false },
  ];

  // ---- Trend (calendar months) -------------------------------------------
  const months = scope.period === "This year" || scope.period === "All time" ? 12 : 6;
  const trend = Array.from({ length: months }, (_, i) => {
    const s = new Date(now.getFullYear(), now.getMonth() - (months - 1 - i), 1), e = new Date(s.getFullYear(), s.getMonth() + 1, 1);
    const m = metrics({ start: s, end: e });
    return { label: s.toLocaleDateString("en-US", { month: "short" }), leads: m.leads, bookings: m.bookings, saleValue: m.saleValue, invoiced: m.invoiced, collected: m.collected };
  });

  // ---- Funnel, forecast & lead health ------------------------------------
  const periodLeads = leads.filter((l) => inR(l.createdAt, range));
  const reached = (stage: string) => {
    const ti = ACTIVE_BUYER_STAGES.indexOf(stage as (typeof ACTIVE_BUYER_STAGES)[number]);
    if (ti === -1) return 0;
    return periodLeads.filter((l) => {
      const li = ACTIVE_BUYER_STAGES.indexOf(normalizeStage(l.stage) as (typeof ACTIVE_BUYER_STAGES)[number]);
      return li !== -1 && li >= ti;
    }).length;
  };
  const funnel = ACTIVE_BUYER_STAGES.map((stage, i) => ({ stage, count: reached(stage), share: pct(reached(stage), periodLeads.length), stepConversion: i === 0 ? 100 : pct(reached(stage), reached(ACTIVE_BUYER_STAGES[i - 1])) }));
  // Cancelled and On hold leads are excluded: they are neither open pipeline nor forecastable.
  const openLeads = leads.filter((l) => !["Deal Closed", "Deal Cancel"].includes(normalizeStage(l.stage)));
  const forecast = ACTIVE_BUYER_STAGES.filter((s) => s !== "Deal Closed").map((stage) => { const rows = openLeads.filter((l) => normalizeStage(l.stage) === stage); const value = rows.reduce((n, l) => n + l.budget, 0); const probability = PROBABILITY[stage] ?? 0;
    return { stage, count: rows.length, value, probability, weighted: Math.round((value * probability) / 100) }; });
  const activeRates = data.operations.commissionAgreements.filter((a) => a.status === "Active" && (!scope.developerId || a.developerId === scope.developerId));
  const avgRate = activeRates.length ? activeRates.reduce((n, a) => n + a.rateBps, 0) / activeRates.length : 0;
  const forecastCommission = Math.round(forecast.reduce((n, f) => n + f.weighted, 0) * avgRate / 10000 * 1.18);
  const age = (l: { createdAt: string }) => Math.floor((+now - Date.parse(l.createdAt)) / DAY);
  const leadAging = [["0–7 days", 0, 7], ["8–14 days", 8, 14], ["15–30 days", 15, 30], ["31–60 days", 31, 60], ["60+ days", 61, 1e9]].map(([bucket, a, b]) => { const rows = openLeads.filter((l) => age(l) >= (a as number) && age(l) <= (b as number)); return { bucket: bucket as string, count: rows.length, amount: rows.reduce((n, l) => n + l.budget, 0) }; });
  const lastTouch = (l: (typeof leads)[number]) => Math.max(Date.parse(l.lastContactAt || l.createdAt), Date.parse(l.lastInboundAt || l.createdAt));
  const stale = openLeads.filter((l) => +now - lastTouch(l) > 14 * DAY);
  const staleLeads = stale.sort((a, b) => lastTouch(a) - lastTouch(b)).slice(0, 12).map((l) => ({ id: l.id, name: l.name, owner: data.members.find((m) => m.id === l.memberId)?.name || "Unassigned", stage: l.stage, days: Math.floor((+now - lastTouch(l)) / DAY), source: l.source, budget: l.budget })).filter((l) => match(l.name, l.owner, l.source));

  // ---- Sources ------------------------------------------------------------
  const periodBookings = quotes.filter((x) => isBooking(x) && inR(x.updatedAt, range));
  const totalSale = periodBookings.reduce((n, x) => n + x.propertyValue, 0);
  const sources = [...new Set(periodLeads.map((l) => l.source))].map((source) => {
    const rows = periodLeads.filter((l) => l.source === source);
    const srcClients = new Set(clients.filter((c) => c.source === source).map((c) => c.id));
    const b = periodBookings.filter((x) => srcClients.has(x.clientId));
    const sv = b.reduce((n, x) => n + x.propertyValue, 0);
    return { source, leads: rows.length, qualified: rows.filter((l) => normalizeStage(l.stage) !== "New Leads").length, visits: rows.filter((l) => isVisitOrBeyond(l.stage)).length, closed: rows.filter((l) => normalizeStage(l.stage) === "Deal Closed").length, conversion: pct(rows.filter((l) => normalizeStage(l.stage) === "Deal Closed").length, rows.length), bookings: b.length, saleValue: sv, share: pct(sv, totalSale) };
  }).sort((a, b) => b.leads - a.leads).filter((s) => match(s.source));

  // ---- Developers, projects & commission ---------------------------------
  const periodLines = lines.filter((l) => inR(l.quote.updatedAt, range));
  const developers = data.operations.developers.filter((d) => !scope.developerId || d.id === scope.developerId).map((d) => {
    const props = data.properties.filter((p) => p.developerId === d.id);
    const allLines = lines.filter((l) => l.developerId === d.id), pl = periodLines.filter((l) => l.developerId === d.id);
    const devInv = data.operations.invoices.filter((i) => i.developerId === d.id && i.kind === "Developer commission" && i.status !== "Cancelled" && i.status !== "Draft");
    const sold = new Set(allLines.map((l) => l.property.id)).size;
    const invoiced = devInv.reduce((n, i) => n + i.total, 0), received = devInv.reduce((n, i) => n + i.amountPaid, 0);
    const rates = data.operations.commissionAgreements.filter((a) => a.developerId === d.id && a.status === "Active");
    return { id: d.id, name: d.name, projects: new Set(props.map((p) => p.projectName || p.name)).size, units: props.length, sold, sellThrough: pct(sold, props.length), inventoryValue: props.reduce((n, p) => n + p.price, 0), saleValue: pl.reduce((n, l) => n + l.saleValue, 0), commission: pl.filter((l) => l.agreement).reduce((n, l) => n + l.total, 0), invoiced, received, outstanding: Math.max(0, invoiced - received), uninvoiced: allLines.filter((l) => l.status === "Accrued").reduce((n, l) => n + l.total, 0), activeRate: rates.length ? rates.map((a) => `${(a.rateBps / 100).toFixed(2)}%${a.developerProject ? ` (${a.developerProject})` : ""}`).join(", ") : "No agreement" };
  }).filter((d) => match(d.name));
  const projectKeys = [...new Set(properties.map((p) => p.projectName || p.name))];
  const projects = projectKeys.map((key) => {
    const ps = properties.filter((p) => (p.projectName || p.name) === key), ids = new Set(ps.map((p) => p.id));
    const sold = new Set(lines.filter((l) => ids.has(l.property.id)).map((l) => l.property.id)).size;
    const qs = quotes.filter((x) => x.propertyId != null && ids.has(x.propertyId));
    const locs = new Set(ps.map((p) => p.location));
    return { key, project: key, developer: data.operations.developers.find((d) => d.id === ps[0]?.developerId)?.name || "Unassigned", units: ps.length, sold, available: ps.filter((p) => p.available).length, minPrice: Math.min(...ps.map((p) => p.price)), maxPrice: Math.max(...ps.map((p) => p.price)), visits: visits.filter((v) => ids.has(v.propertyId) && inR(v.scheduledAt, range)).length, quotes: qs.filter((x) => inR(x.createdAt, range)).length, accepted: qs.filter((x) => isBooking(x) && inR(x.updatedAt, range)).length, sellThrough: pct(sold, ps.length), saleValue: qs.filter((x) => isBooking(x) && inR(x.updatedAt, range)).reduce((n, x) => n + x.propertyValue, 0), leads: periodLeads.filter((l) => locs.has(l.location)).length };
  }).filter((p) => match(p.project, p.developer)).sort((a, b) => b.saleValue - a.saleValue || b.leads - a.leads);
  const commissionMap = new Map<string, ReportPayload["commission"][number]>();
  for (const l of periodLines) {
    const dev = data.operations.developers.find((d) => d.id === l.developerId);
    const keyId = l.agreement ? `a${l.agreement.id}` : `d${l.developerId}-none`;
    const row = commissionMap.get(keyId) || { key: keyId, developer: dev?.name || "—", scope: l.agreement ? (l.agreement.developerProject || "All projects") : "No active agreement", rate: l.agreement ? `${(l.rateBps / 100).toFixed(2)}%` : "—", basis: l.agreement?.basis || "—", trigger: l.agreement?.payoutTrigger || "—", bookings: 0, saleValue: 0, commission: 0, gst: 0, total: 0, invoiced: 0, received: 0, uninvoiced: 0 };
    row.bookings++; row.saleValue += l.saleValue; row.commission += l.commission; row.gst += l.gst; row.total += l.total;
    if (l.invoiceId) { row.invoiced += l.total; if (l.status === "Received") row.received += l.total; } else if (l.agreement) row.uninvoiced += l.total;
    commissionMap.set(keyId, row);
  }
  const commission = [...commissionMap.values()].filter((c) => match(c.developer, c.scope));

  // ---- Collections --------------------------------------------------------
  const agingRows = AGING_BUCKETS.map((bucket) => { const rows = invoices.filter((i) => outstanding(i) > 0 && agingBucket(i, now) === bucket); return { bucket, count: rows.length, amount: rows.reduce((n, i) => n + outstanding(i), 0) }; });
  const periodReceipts = receipts.filter((r) => inR(r.receivedAt, range));
  const byMode = [...new Set(periodReceipts.map((r) => r.mode))].map((mode) => ({ mode, amount: periodReceipts.filter((r) => r.mode === mode).reduce((n, r) => n + r.amount, 0), count: periodReceipts.filter((r) => r.mode === mode).length })).sort((a, b) => b.amount - a.amount);
  const party = (i: Invoice) => i.kind === "Client" ? data.clients.find((c) => c.id === i.clientId)?.name || i.billToName : data.operations.developers.find((d) => d.id === i.developerId)?.name || i.billToName;
  const debtorMap = new Map<string, { party: string; kind: string; amount: number; oldest: number }>();
  for (const i of invoices.filter((x) => outstanding(x) > 0)) { const key = `${i.kind}:${party(i)}`; const d = debtorMap.get(key) || { party: party(i), kind: i.kind, amount: 0, oldest: 0 }; d.amount += outstanding(i); d.oldest = Math.max(d.oldest, daysOverdue(i, now)); debtorMap.set(key, d); }
  const last90 = invoices.filter((i) => Date.parse(i.issueDate) > +now - 90 * DAY).reduce((n, i) => n + i.total, 0);
  const allInvoiced = invoices.reduce((n, i) => n + i.total, 0), allPaid = invoices.reduce((n, i) => n + i.amountPaid, 0);
  const collections = { invoiced: cur.invoiced, collected: cur.collected, outstanding: totalOutstanding, overdue: agingRows.filter((a) => a.bucket !== "Not due").reduce((n, a) => n + a.amount, 0), dso: last90 ? Math.round(totalOutstanding / (last90 / 90)) : 0, collectionRate: pct(allPaid, allInvoiced), aging: agingRows, byMode, debtors: [...debtorMap.values()].sort((a, b) => b.amount - a.amount).slice(0, 10) };

  // ---- Users --------------------------------------------------------------
  const monthsInPeriod = Math.max(1, Math.round((+range.end - Math.max(+range.start, +new Date(now.getFullYear() - 1, now.getMonth(), 1))) / (30.4 * DAY)));
  const users = data.members.filter((m) => !scope.ownerId || m.id === scope.ownerId).map((m) => {
    const L = periodLeads.filter((l) => l.memberId === m.id), C = clients.filter((c) => c.ownerId === m.id), cids = new Set(C.map((c) => c.id));
    const B = periodBookings.filter((x) => cids.has(x.clientId)), sv = B.reduce((n, x) => n + x.propertyValue, 0);
    const T = data.operations.tasks.filter((t) => t.assigneeId === m.id);
    const collected = periodReceipts.filter((r) => { const i = invoices.find((x) => x.id === r.invoiceId); return i?.clientId != null && cids.has(i.clientId); }).reduce((n, r) => n + r.amount + r.tdsAmount, 0);
    const target = m.monthlyTarget * monthsInPeriod;
    return { id: m.id, name: m.name, role: m.role, color: m.color, clients: C.length, leads: L.length, qualified: L.filter((l) => normalizeStage(l.stage) !== "New Leads").length, visits: visits.filter((v) => L.some((l) => l.id === v.leadId) && inR(v.scheduledAt, range)).length, closed: L.filter((l) => normalizeStage(l.stage) === "Deal Closed").length, conversion: pct(L.filter((l) => normalizeStage(l.stage) === "Deal Closed").length, L.length), bookings: B.length, saleValue: sv, target, attainment: target ? pct(sv, target) : null, collected, tasksDone: T.filter((t) => t.status === "Completed").length, tasksOpen: T.filter((t) => t.status === "Pending" || t.status === "In progress").length, overdue: T.filter((t) => t.status !== "Completed" && t.status !== "Cancelled" && t.dueAt && Date.parse(t.dueAt) < +now).length, stale: stale.filter((l) => l.memberId === m.id).length };
  }).filter((u) => match(u.name, u.role)).sort((a, b) => b.saleValue - a.saleValue || b.closed - a.closed);

  // ---- Inventory, loans, tasks, RERA, quotations -------------------------
  const inventory = properties.map((p) => { const sold = lines.some((l) => l.property.id === p.id); return { id: p.id, project: p.projectName || p.name, developer: data.operations.developers.find((d) => d.id === p.developerId)?.name || "Unassigned", location: p.location, type: p.type, price: p.price, status: sold ? "Sold" : p.available ? "Available" : "On hold", leads: periodLeads.filter((l) => l.location === p.location).length, visits: visits.filter((v) => v.propertyId === p.id && inR(v.scheduledAt, range)).length, quotes: quotes.filter((x) => x.propertyId === p.id).length, daysListed: 0 }; }).filter((p) => match(p.project, p.developer, p.location));
  const profiles = data.finance.profiles.filter((p) => clientIds.has(p.clientId));
  const apps = data.finance.applications.filter((a) => clientIds.has(a.clientId));
  const stages = ["Draft", "Documents pending", "Ready for submission", "Submitted", "Under review", "Sanctioned", "Disbursed", "Declined"].map((stage) => ({ stage, count: apps.filter((a) => a.status === stage).length, amount: apps.filter((a) => a.status === stage).reduce((n, a) => n + (a.sanctionedAmount || a.requestedAmount), 0) }));
  const decided = apps.filter((a) => ["Sanctioned", "Disbursed", "Declined"].includes(a.status));
  const loans = { cases: profiles.length, requested: profiles.reduce((n, p) => n + p.requestedAmount, 0), sanctionRate: pct(decided.filter((a) => a.status !== "Declined").length, decided.length), disbursed: apps.filter((a) => a.status === "Disbursed").reduce((n, a) => n + (a.sanctionedAmount || a.requestedAmount), 0), stages };
  const tasks = data.members.filter((m) => !scope.ownerId || m.id === scope.ownerId).map((m) => { const T = data.operations.tasks.filter((t) => t.assigneeId === m.id); const done = T.filter((t) => t.status === "Completed").length; return { assignee: m.name, pending: T.filter((t) => t.status === "Pending").length, inProgress: T.filter((t) => t.status === "In progress").length, completed: done, overdue: T.filter((t) => t.status !== "Completed" && t.status !== "Cancelled" && t.dueAt && Date.parse(t.dueAt) < +now).length, completion: pct(done, T.filter((t) => t.status !== "Cancelled").length) }; }).filter((t) => t.pending + t.inProgress + t.completed > 0);
  const rera = [...new Set(data.operations.reraProjects.map((r) => r.district || "Unknown"))].map((district) => { const rows = data.operations.reraProjects.filter((r) => (r.district || "Unknown") === district); const linked = rows.filter((r) => r.leadId).length; return { district, projects: rows.length, recent: rows.filter((r) => r.registrationDate && +now - Date.parse(r.registrationDate) <= 30 * DAY).length, leads: linked, conversion: pct(linked, rows.length) }; }).sort((a, b) => b.projects - a.projects);
  const periodQuotes = quotes.filter((x) => inR(x.createdAt, range));
  const quotations = ["Draft", "Shared", "Accepted", "Invoiced", "Expired", "Cancelled"].map((status) => { const rows = periodQuotes.filter((x) => x.status === status); return { status, count: rows.length, value: rows.reduce((n, x) => n + x.grandTotal, 0), saleValue: rows.reduce((n, x) => n + x.propertyValue, 0) }; });
  const quoteToInvoice = pct(periodQuotes.filter((x) => x.status === "Invoiced").length, periodQuotes.filter((x) => ["Shared", "Accepted", "Invoiced"].includes(x.status)).length);

  // ---- Narrative insights -------------------------------------------------
  const insights: string[] = [];
  const delta = (a: number, b: number | null | undefined) => (b ? Math.round(((a - b) / b) * 100) : null);
  const dl = delta(cur.leads, old?.leads);
  if (dl !== null) insights.push(`Lead intake is ${dl >= 0 ? "up" : "down"} ${Math.abs(dl)}% versus the previous period.`);
  const topSource = sources[0]; if (topSource) insights.push(`${topSource.source} is the largest source with ${topSource.leads} leads (${topSource.conversion}% close rate).`);
  const topProject = projects.find((p) => p.saleValue > 0); if (topProject) insights.push(`${topProject.project} leads project sales with ${topProject.accepted} booking${topProject.accepted === 1 ? "" : "s"} and ${topProject.sellThrough}% sell-through.`);
  if (collections.overdue > 0) insights.push(`₹${Math.round(collections.overdue).toLocaleString("en-IN")} is overdue; the 90+ day bucket holds ₹${Math.round(agingRows[4].amount).toLocaleString("en-IN")}.`);
  const unbilled = developers.reduce((n, d) => n + d.uninvoiced, 0); if (unbilled > 0) insights.push(`₹${Math.round(unbilled).toLocaleString("en-IN")} of earned developer commission has not been invoiced yet.`);
  if (stale.length) insights.push(`${stale.length} open lead${stale.length === 1 ? " has" : "s have"} had no contact for over 14 days.`);
  const behind = users.filter((u) => u.attainment !== null && u.attainment < 50); if (behind.length) insights.push(`${behind.map((u) => u.name).join(", ")} ${behind.length === 1 ? "is" : "are"} below 50% of target.`);

  return { generatedAt: now.toISOString(), scope, previousLabel: prev ? "previous period" : null, kpis, trend, funnel, forecast, forecastCommission, leadAging, staleLeads, sources, developers, projects, commission, collections, users, inventory, loans, tasks, rera, quotations, quoteToInvoice, insights };
}
