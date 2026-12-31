import { roleLabel } from "./permissions";
import type { Workspace } from "./model";
import { buildReport } from "./report-engine";
import type { ReportScope } from "./report-model";
import { outstanding, commissionLines, daysOverdue, displayStatus, type Invoice } from "./finance-model";
import type { Sheet } from "./excel";
import { dateLabel, normalizeStage } from "./model";

const d = (iso: string | null | undefined) => (iso ? new Date(iso).toISOString().slice(0, 10) : "");
const date = d;
const party = (inv: Invoice, w: Workspace) => inv.kind === "Client" ? w.clients.find((c) => c.id === inv.clientId)?.name || inv.billToName : w.operations.developers.find((x) => x.id === inv.developerId)?.name || inv.billToName;
export const EXPORT_DATASETS = ["clients", "leads", "pipeline", "deals", "inventory", "units", "visits", "tasks", "followups", "quotations", "invoices", "receipts", "ledger", "developers", "agreements", "commission", "users", "worksheets", "rera", "stagechanges"] as const;
export const REPORT_SHEET_MAP: Record<string, string> = { overview: "report-overview", sales: "report-sales", developers: "report-developers", projects: "report-projects", commission: "report-commission", collections: "report-collections", users: "report-users", sources: "report-sources", inventory: "report-inventory", loans: "report-loans", operations: "report-operations", rera: "report-rera" };
const money = (n: number | null | undefined) => (typeof n === "number" ? Math.round(n) : null);

/** Build the sheets for a dataset (or report section) from the scoped workspace. */
export function datasetSheets(dataset: string, w: Workspace, scope: ReportScope): { sheets: Sheet[]; filename: string } {
  const owner = (id: number | null | undefined) => w.members.find((m) => m.id === id)?.name || "Unassigned";
  const F = w.permissions.viewFinancials;
    
  if (dataset === "deals") return { filename: "deal-task-ids", sheets: [{
    name: "Deal tasks", title: "Deal task IDs", subtitle: "Every deal gets a task ID automatically at initiation",
    columns: [
      { header: "Task ID", key: "code", width: 20 }, { header: "Deal / lead", key: "lead", width: 24 },
      { header: "Owner", key: "owner", width: 20 }, { header: "Stage", key: "stage", width: 14 },
      { header: "Status", key: "status", width: 12 }, { header: "Created", key: "created", width: 13, num: "date" },
      { header: "Due", key: "due", width: 13, num: "date" }, { header: "Checklist", key: "checklist", width: 60 },
    ],
    rows: w.operations.dealTasks.map((d) => { const l = w.leads.find((x) => x.id === d.leadId); return { code: d.code, lead: l?.name || d.title, owner: owner(d.assigneeId), stage: d.stage, status: d.status, created: date(d.createdAt), due: date(d.dueAt), checklist: d.note.replace(/\n/g, " | ") }; }),
  }] };

  if (dataset === "clients") return { filename: "clients", sheets: [{
    name: "Clients", title: "Master client directory", subtitle: "Client records with ownership and requirements", columns: [
      { header: "Client", key: "name", width: 24 }, { header: "Type", key: "type", width: 12 }, { header: "Status", key: "status", width: 12 },
      { header: "Phone", key: "phone", width: 16 }, { header: "Email", key: "email", width: 28 }, { header: "Company", key: "company", width: 22 },
      { header: "Owner", key: "owner", width: 18 }, { header: "Source", key: "source", width: 14 }, { header: "Budget (INR)", key: "budget", width: 16, num: "money" },
      { header: "Preferred area", key: "location", width: 16 }, { header: "Bedrooms", key: "beds", width: 10, num: "int" }, { header: "Min area (sqft)", key: "area", width: 13, num: "int" },
      { header: "WhatsApp consent", key: "consent", width: 14 }, { header: "Home loan", key: "homeLoan", width: 11 }, { header: "Tags", key: "tags", width: 22 }, { header: "Updated", key: "updated", width: 12, num: "date" },
    ], rows: w.clients.map((c) => ({ name: c.name, type: c.clientType, status: c.status, phone: c.phone, email: c.email, company: c.company, owner: owner(c.ownerId), source: c.source, budget: money(F ? c.budget : null), location: c.location, beds: c.beds, area: c.area, consent: c.consent ? "Yes" : "No", homeLoan: c.homeLoan ? "Yes" : "No", tags: c.tags, updated: d(c.updatedAt) })),
    totals: { budget: money(F ? w.clients.reduce((n, c) => n + c.budget, 0) : null) },
  }] };

  if (dataset === "leads" || dataset === "pipeline") return { filename: dataset, sheets: [{
    name: dataset === "pipeline" ? "Pipeline" : "Leads", title: dataset === "pipeline" ? "Sales pipeline" : "Lead inbox",
    subtitle: "Enquiries with stage, owner, source and declared budget", columns: [
      { header: "Lead", key: "name", width: 22 }, { header: "Phone", key: "phone", width: 16 }, { header: "Email", key: "email", width: 26 },
      { header: "Stage", key: "stage", width: 13 }, { header: "Source", key: "source", width: 15 }, { header: "Owner", key: "owner", width: 18 },
      { header: "Budget (INR)", key: "budget", width: 16, num: "money" }, { header: "Location", key: "location", width: 15 },
      { header: "Bedrooms", key: "beds", width: 10, num: "int" }, { header: "Created", key: "created", width: 12, num: "date" },
      { header: "Last contact", key: "lastContact", width: 13, num: "date" },
    ], rows: w.leads.map((l) => ({ name: l.name, phone: l.phone, email: l.email, stage: l.stage, source: l.source, owner: owner(l.memberId), budget: money(F ? l.budget : null), location: l.location, beds: l.beds, created: d(l.createdAt), lastContact: d(l.lastContactAt || l.createdAt) })),
    totals: { budget: money(F ? w.leads.reduce((n, l) => n + l.budget, 0) : null) },
  }] };

  if (dataset === "inventory") return { filename: "inventory", sheets: [{
    name: "Inventory", title: "Property inventory", subtitle: "Units with developer, project and demand signals", columns: [
      { header: "Project", key: "project", width: 24 }, { header: "Developer", key: "developer", width: 22 }, { header: "Phase", key: "phase", width: 12 },
      { header: "RERA no.", key: "rera", width: 16 }, { header: "Location", key: "location", width: 15 }, { header: "City", key: "city", width: 13 },
      { header: "Type", key: "type", width: 12 }, { header: "Bedrooms", key: "beds", width: 10, num: "int" }, { header: "Area (sqft)", key: "area", width: 12, num: "int" },
      { header: "Price (INR)", key: "price", width: 16, num: "money" }, { header: "Available", key: "available", width: 11 },
      { header: "Visits", key: "visits", width: 9, num: "int" }, { header: "Quotations", key: "quotes", width: 11, num: "int" },
    ], rows: w.properties.map((p) => ({ project: p.projectName || p.name, developer: w.operations.developers.find((x) => x.id === p.developerId)?.name || "Unassigned", phase: p.phase, rera: p.reraNumber, location: p.location, city: p.city, type: p.type, beds: p.beds, area: p.area, price: money(F ? p.price : null), available: p.available ? "Yes" : "No", visits: w.visits.filter((v) => v.propertyId === p.id).length, quotes: w.operations.quotations.filter((q) => q.propertyId === p.id).length })),
    totals: { price: money(F ? w.properties.reduce((n, p) => n + p.price, 0) : null) },
  }] };

  if (dataset === "units") return { filename: "units", sheets: [{
    name: "Units", title: "Unit inventory register", subtitle: "Tower/wing stacking inventory with pricing, lock status and collection milestones", columns: [
      { header: "Unit no.", key: "unitNo", width: 14 }, { header: "Project", key: "project", width: 24 }, { header: "Developer", key: "developer", width: 22 },
      { header: "Category", key: "category", width: 14 }, { header: "Type", key: "type", width: 16 },
      { header: "Tower", key: "tower", width: 12 }, { header: "Floor", key: "floor", width: 10 }, { header: "Config", key: "config", width: 14 },
      { header: "Carpet area", key: "carpetArea", width: 13, num: "int" }, { header: "Super built-up area", key: "superBuiltupArea", width: 16, num: "int" },
      { header: "Facing", key: "facing", width: 12 },
      { header: "Base price", key: "basePrice", width: 16, num: "money" },
      { header: "Agreement value", key: "agreementValue", width: 16, num: "money" }, { header: "Status", key: "status", width: 12 },
      { header: "Interested buyers", key: "interestedBuyers", width: 15, num: "int" },
      { header: "Buyer lead", key: "buyerLead", width: 22 }, { header: "Collection milestone", key: "collectionMilestone", width: 18 },
      { header: "Booked on", key: "bookedOn", width: 13, num: "date" }, { header: "Sold on", key: "soldOn", width: 13, num: "date" },
    ], rows: w.operations.units.map((u) => {
      const prop = w.properties.find((p) => p.id === u.propertyId);
      const devId = u.developerId ?? prop?.developerId;
      return {
        unitNo: u.unitNo,
        project: u.projectName || prop?.projectName || prop?.name || "",
        developer: w.operations.developers.find((x) => x.id === devId)?.name || "",
        category: u.category || prop?.category || "",
        type: u.type || prop?.type || "",
        tower: u.tower,
        floor: u.floor,
        config: u.config,
        carpetArea: u.carpetSqft,
        superBuiltupArea: u.superBuiltupArea,
        facing: u.facing,
        basePrice: money(F ? (u.basePrice || u.listPrice) : null),
        agreementValue: money(F ? u.agreementValue : null),
        status: u.status,
        interestedBuyers: u.interestedCount ?? 0,
        buyerLead: w.leads.find((l) => l.id === u.buyerLeadId)?.name || "",
        collectionMilestone: u.collectionMilestone,
        bookedOn: d(u.bookedAt),
        soldOn: d(u.soldAt),
      };
    }),
    totals: {
      basePrice: money(F ? w.operations.units.reduce((n, u) => n + (u.basePrice || u.listPrice), 0) : null),
      agreementValue: money(F ? w.operations.units.reduce((n, u) => n + u.agreementValue, 0) : null),
    },
  }] };

  if (dataset === "visits") return { filename: "site-visits", sheets: [{
    name: "Site visits", title: "Site visit schedule", subtitle: "Booked walkthroughs by property, client and date", columns: [
      { header: "Date", key: "date", width: 12, num: "date" }, { header: "Time", key: "time", width: 10 }, { header: "Property", key: "property", width: 24 },
      { header: "Location", key: "location", width: 16 }, { header: "Client", key: "client", width: 20 }, { header: "Owner", key: "owner", width: 18 },
      { header: "Status", key: "status", width: 12 }, { header: "Note", key: "note", width: 34 },
    ], rows: w.visits.map((v) => { const p = w.properties.find((x) => x.id === v.propertyId); const l = w.leads.find((x) => x.id === v.leadId); return { date: d(v.scheduledAt), time: new Date(v.scheduledAt).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }), property: p?.name || "—", location: p ? `${p.location}, ${p.city}` : "", client: l?.name || "—", owner: owner(l?.memberId), status: v.status, note: v.note }; }),
  }] };

  if (dataset === "tasks") return { filename: "tasks", sheets: [{
    name: "Tasks", title: "Pending task register", subtitle: "Assigned work with due dates and completion", columns: [
      { header: "Task", key: "title", width: 34 }, { header: "Assignee", key: "assignee", width: 18 }, { header: "Category", key: "category", width: 13 },
      { header: "Priority", key: "priority", width: 10 }, { header: "Status", key: "status", width: 12 }, { header: "Client", key: "client", width: 20 },
      { header: "Due", key: "due", width: 12, num: "date" }, { header: "Overdue", key: "overdue", width: 10 }, { header: "Note", key: "note", width: 32 },
    ], rows: w.operations.tasks.map((t) => ({ title: t.title, assignee: owner(t.assigneeId), category: t.category, priority: t.priority, status: t.status, client: w.clients.find((c) => c.id === t.clientId)?.name || "", due: d(t.dueAt), overdue: t.dueAt && Date.parse(t.dueAt) < Date.now() && t.status !== "Completed" ? "Yes" : "No", note: t.note })),
  }] };

  if (dataset === "followups") return { filename: "followups", sheets: [{
    name: "Follow-ups", title: "Scheduled buyer follow-ups", subtitle: "Calls, WhatsApp nudges, visits and payment reminders", columns: [
      { header: "Lead", key: "lead", width: 22 }, { header: "Kind", key: "kind", width: 16 }, { header: "Title", key: "title", width: 28 },
      { header: "Assignee", key: "assignee", width: 18 }, { header: "Scheduled at", key: "scheduledAt", width: 14, num: "date" },
      { header: "Status", key: "status", width: 12 }, { header: "Snooze count", key: "snoozeCount", width: 13, num: "int" },
      { header: "Outcome", key: "outcome", width: 26 }, { header: "Completed at", key: "completedAt", width: 14, num: "date" },
      { header: "Note", key: "note", width: 34 },
    ], rows: (w.followUps ?? []).map((f) => ({
      lead: w.leads.find((l) => l.id === f.leadId)?.name || (f.leadId ? `Lead #${f.leadId}` : ""),
      kind: f.kind,
      title: f.title,
      assignee: owner(f.assigneeId),
      scheduledAt: d(f.status === "Snoozed" && f.snoozedUntil ? f.snoozedUntil : f.scheduledAt),
      status: f.status,
      snoozeCount: f.snoozeCount,
      outcome: f.outcome,
      completedAt: d(f.completedAt),
      note: f.note,
    })),
  }] };

  if (dataset === "quotations") return { filename: "quotations", sheets: [{
    name: "Quotations", title: "Quotation register", subtitle: "Property cost sheets with statutory charges and cash requirement", columns: [
      { header: "Reference", key: "ref", width: 15 }, { header: "Client", key: "client", width: 22 }, { header: "Property", key: "property", width: 24 },
      { header: "Developer", key: "developer", width: 20 }, { header: "Status", key: "status", width: 12 }, { header: "Property value (INR)", key: "propertyValue", width: 18, num: "money" },
      { header: "Charges before GST (INR)", key: "subtotal", width: 20, num: "money" }, { header: "GST (INR)", key: "tax", width: 14, num: "money" },
      { header: "Total (INR)", key: "total", width: 16, num: "money" }, { header: "Loan (INR)", key: "loan", width: 16, num: "money" },
      { header: "Cash required (INR)", key: "cash", width: 18, num: "money" }, { header: "Invoice", key: "invoice", width: 15 }, { header: "Created", key: "created", width: 12, num: "date" },
    ], rows: w.operations.quotations.map((q) => { const p = w.properties.find((x) => x.id === q.propertyId); return { ref: q.reference, client: w.clients.find((c) => c.id === q.clientId)?.name || "", property: p?.name || "", developer: w.operations.developers.find((x) => x.id === p?.developerId)?.name || "", status: q.status, propertyValue: money(F ? q.propertyValue : null), subtotal: money(F ? q.subtotal - q.propertyValue : null), tax: money(F ? q.taxTotal : null), total: money(F ? q.grandTotal : null), loan: money(F ? q.loanAmount : null), cash: money(F ? q.cashRequirement : null), invoice: q.invoiceNumber || "", created: d(q.createdAt) }; }),
    totals: { total: money(F ? w.operations.quotations.reduce((n, q) => n + q.grandTotal, 0) : null), cash: money(F ? w.operations.quotations.reduce((n, q) => n + q.cashRequirement, 0) : null) },
  }] };

  if (dataset === "invoices") return { filename: "invoices", sheets: [{
    name: "Invoices", title: "Invoice register", subtitle: "Client service and developer commission invoices", columns: [
      { header: "Invoice no.", key: "number", width: 15 }, { header: "Type", key: "kind", width: 20 }, { header: "Party", key: "party", width: 24 },
      { header: "Bill to", key: "billTo", width: 24 }, { header: "GSTIN", key: "gstin", width: 17 }, { header: "Issued", key: "issued", width: 12, num: "date" },
      { header: "Due", key: "due", width: 12, num: "date" }, { header: "Taxable (INR)", key: "subtotal", width: 15, num: "money" },
      { header: "GST (INR)", key: "tax", width: 13, num: "money" }, { header: "Total (INR)", key: "total", width: 15, num: "money" },
      { header: "Received (INR)", key: "received", width: 15, num: "money" }, { header: "Balance (INR)", key: "balance", width: 15, num: "money" },
      { header: "Status", key: "status", width: 14 }, { header: "Overdue (days)", key: "overdue", width: 14, num: "int" },
    ], rows: w.operations.invoices.map((i) => ({ number: i.number, kind: i.kind === "Client" ? "Client services" : "Developer commission", party: party(i, w), billTo: i.billToName, gstin: i.billToGstin, issued: d(i.issueDate), due: d(i.dueDate), subtotal: money(F ? i.subtotal : null), tax: money(F ? i.taxTotal : null), total: money(F ? i.total : null), received: money(F ? i.amountPaid : null), balance: money(F ? outstanding(i) : null), status: displayStatus(i), overdue: daysOverdue(i) > 0 ? daysOverdue(i) : 0 })),
    totals: { total: money(F ? w.operations.invoices.filter((i) => i.status !== "Cancelled").reduce((n, i) => n + i.total, 0) : null), received: money(F ? w.operations.invoices.reduce((n, i) => n + i.amountPaid, 0) : null), balance: money(F ? w.operations.invoices.filter((i) => i.status !== "Cancelled").reduce((n, i) => n + outstanding(i), 0) : null) },
    notes: ["Statutory charges and property consideration are excluded from client invoices — only professional and advisory services are billed."],
  }] };

  if (dataset === "receipts") return { filename: "receipts", sheets: [{
    name: "Receipts", title: "Receipt register", subtitle: "Payments received against invoices, including TDS", columns: [
      { header: "Receipt no.", key: "number", width: 15 }, { header: "Invoice", key: "invoice", width: 15 }, { header: "Party", key: "party", width: 24 },
      { header: "Type", key: "kind", width: 19 }, { header: "Received on", key: "received", width: 13, num: "date" }, { header: "Mode", key: "mode", width: 14 },
      { header: "Reference", key: "reference", width: 16 }, { header: "Amount (INR)", key: "amount", width: 15, num: "money" },
      { header: "TDS (INR)", key: "tds", width: 13, num: "money" }, { header: "Total credited (INR)", key: "credited", width: 18, num: "money" }, { header: "Note", key: "note", width: 30 },
    ], rows: w.operations.receipts.map((r) => { const i = w.operations.invoices.find((x) => x.id === r.invoiceId); return { number: r.number, invoice: i?.number || "", party: i ? party(i, w) : "", kind: i?.kind || "", received: d(r.receivedAt), mode: r.mode, reference: r.reference, amount: money(F ? r.amount : null), tds: money(F ? r.tdsAmount : null), credited: money(F ? r.amount + r.tdsAmount : null), note: r.notes }; }),
    totals: { amount: money(F ? w.operations.receipts.reduce((n, r) => n + r.amount, 0) : null), tds: money(F ? w.operations.receipts.reduce((n, r) => n + r.tdsAmount, 0) : null), credited: money(F ? w.operations.receipts.reduce((n, r) => n + r.amount + r.tdsAmount, 0) : null) },
  }] };

  if (dataset === "ledger") { const invs = w.operations.invoices.filter((i) => i.status !== "Cancelled" && i.status !== "Draft"); const entries = [...invs.map((i) => ({ date: i.issueDate, entry: `Invoice ${i.number}`, type: "Invoice", party: party(i, w), kind: i.kind, debit: i.total, credit: 0, invoiceId: i.id })), ...w.operations.receipts.filter((r) => invs.some((i) => i.id === r.invoiceId)).map((r) => { const i = invs.find((x) => x.id === r.invoiceId)!; return { date: r.receivedAt, entry: `Receipt ${r.number}`, type: r.tdsAmount ? "Receipt + TDS" : "Receipt", party: party(i, w), kind: i.kind, debit: 0, credit: r.amount + r.tdsAmount, invoiceId: i.id }; })].sort((a, b) => a.date.localeCompare(b.date)); let bal = 0; return { filename: "finance-ledger", sheets: [{
    name: "Ledger", title: "General ledger — invoices and receipts", subtitle: "Invoices debit the party; receipts and TDS credit it", columns: [
      { header: "Date", key: "date", width: 12, num: "date" }, { header: "Entry", key: "entry", width: 18 }, { header: "Type", key: "type", width: 13 },
      { header: "Party", key: "party", width: 24 }, { header: "Party type", key: "kind", width: 19 }, { header: "Debit (INR)", key: "debit", width: 15, num: "money" },
      { header: "Credit (INR)", key: "credit", width: 15, num: "money" }, { header: "Running balance (INR)", key: "balance", width: 20, num: "money" },
    ], rows: entries.map((e) => ({ date: d(e.date), entry: e.entry, type: e.type, party: e.party, kind: e.kind === "Client" ? "Client services" : "Developer commission", debit: money(F ? e.debit : null), credit: money(F ? e.credit : null), balance: money(F ? (bal += e.debit - e.credit) : null) })),
    totals: { debit: money(F ? entries.reduce((n, e) => n + e.debit, 0) : null), credit: money(F ? entries.reduce((n, e) => n + e.credit, 0) : null) },
  }] }; }

  if (dataset === "developers") return { filename: "developer-partners", sheets: [{
    name: "Developers", title: "Developer partners", subtitle: "Inventory, sell-through and commission position", columns: [
      { header: "Developer", key: "name", width: 26 }, { header: "Legal entity", key: "legal", width: 30 }, { header: "GSTIN", key: "gstin", width: 17 },
      { header: "PAN", key: "pan", width: 12 }, { header: "RERA numbers", key: "rera", width: 22 }, { header: "City", key: "city", width: 13 },
      { header: "Contact", key: "contact", width: 18 }, { header: "Billing email", key: "billing", width: 26 }, { header: "Partner since", key: "since", width: 13, num: "date" },
      { header: "Projects", key: "projects", width: 10, num: "int" }, { header: "Units", key: "units", width: 9, num: "int" }, { header: "Sold", key: "sold", width: 9, num: "int" },
      { header: "Sell-through", key: "sellThrough", width: 12, num: "pct" }, { header: "Inventory value (INR)", key: "inventory", width: 18, num: "money" },
      { header: "Commission earned (INR)", key: "commission", width: 20, num: "money" }, { header: "Received (INR)", key: "received", width: 15, num: "money" },
      { header: "Outstanding (INR)", key: "outstanding", width: 15, num: "money" }, { header: "Active", key: "active", width: 9 },
    ], rows: w.operations.developers.map((dev) => { const props = w.properties.filter((p) => p.developerId === dev.id); const lines = commissionLines({ quotations: w.operations.quotations, properties: w.properties, agreements: w.operations.commissionAgreements, invoices: w.operations.invoices, units: w.operations.units, leads: w.leads }).filter((l) => l.developerId === dev.id); const inv = w.operations.invoices.filter((i) => i.developerId === dev.id && i.kind === "Developer commission" && !["Cancelled", "Draft"].includes(i.status)); const sold = new Set(lines.map((l) => l.property.id)).size; return { name: dev.name, legal: dev.legalName, gstin: dev.gstin, pan: dev.pan, rera: dev.reraNumbers, city: dev.city, contact: dev.contactName || dev.phone, billing: dev.billingEmail || dev.email, since: d(dev.partnerSince), projects: new Set(props.map((p) => p.projectName || p.name)).size, units: props.length, sold, sellThrough: props.length ? Math.round(sold / props.length * 100) : 0, inventory: money(F ? props.reduce((n, p) => n + p.price, 0) : null), commission: money(F ? lines.reduce((n, l) => n + l.total, 0) : null), received: money(F ? inv.reduce((n, i) => n + i.amountPaid, 0) : null), outstanding: money(F ? inv.reduce((n, i) => n + outstanding(i), 0) + lines.filter((l) => l.status === "Accrued").reduce((n, l) => n + l.total, 0) : null), active: dev.active ? "Yes" : "No" }; }),
  }] };

  if (dataset === "agreements") return { filename: "developer-agreements", sheets: [{
    name: "Agreements", title: "Developer commission agreements", subtitle: "Agreed rates, basis, payout trigger and terms", columns: [
      { header: "Developer", key: "developer", width: 26 }, { header: "Project scope", key: "scope", width: 22 }, { header: "Rate", key: "rate", width: 10 },
      { header: "Basis", key: "basis", width: 18 }, { header: "Payable when", key: "trigger", width: 24 }, { header: "Payment terms (days)", key: "terms", width: 16, num: "int" },
      { header: "GST", key: "gst", width: 9 }, { header: "Valid from", key: "from", width: 12, num: "date" }, { header: "Valid until", key: "to", width: 12, num: "date" },
      { header: "Status", key: "status", width: 10 }, { header: "Agreement terms", key: "notes", width: 50 },
    ], rows: w.operations.commissionAgreements.map((a) => ({ developer: w.operations.developers.find((d) => d.id === a.developerId)?.name || "", scope: a.developerProject || "All projects", rate: `${(a.rateBps / 100).toFixed(2)}%`, basis: a.basis, trigger: a.payoutTrigger, terms: a.paymentTermsDays, gst: `${a.gstBps / 100}%`, from: d(a.effectiveFrom), to: d(a.validTo), status: a.status, notes: a.terms || a.notes })),
  }] };

  if (dataset === "commission") { const lines = commissionLines({ quotations: w.operations.quotations, properties: w.properties, agreements: w.operations.commissionAgreements, invoices: w.operations.invoices, units: w.operations.units, leads: w.leads }); return { filename: "commission-ledger", sheets: [{
    name: "Commission", title: "Commission ledger by booking", subtitle: "Accepted sales valued at the agreement in force on the booking date", columns: [
      { header: "Developer", key: "developer", width: 24 }, { header: "Project", key: "project", width: 22 }, { header: "Booking", key: "booking", width: 15 },
      { header: "Client", key: "client", width: 20 }, { header: "Sale value (INR)", key: "sale", width: 16, num: "money" }, { header: "Rate", key: "rate", width: 10 },
      { header: "Commission (INR)", key: "commission", width: 16, num: "money" }, { header: "GST (INR)", key: "gst", width: 13, num: "money" },
      { header: "Total (INR)", key: "total", width: 14, num: "money" }, { header: "Status", key: "status", width: 13 }, { header: "Invoice", key: "invoice", width: 15 },
    ], rows: lines.map((l) => ({ developer: w.operations.developers.find((d) => d.id === l.developerId)?.name || "", project: l.property.projectName || l.property.name, booking: l.quote.reference, client: w.clients.find((c) => c.id === l.quote.clientId)?.name || "", sale: money(F ? l.saleValue : null), rate: l.agreement ? `${(l.rateBps / 100).toFixed(2)}%` : "No agreement", commission: money(F ? l.commission : null), gst: money(F ? l.gst : null), total: money(F ? l.total : null), status: l.status, invoice: w.operations.invoices.find((i) => i.id === l.invoiceId)?.number || "" })),
    totals: { commission: money(F ? lines.reduce((n, l) => n + l.commission, 0) : null), gst: money(F ? lines.reduce((n, l) => n + l.gst, 0) : null), total: money(F ? lines.reduce((n, l) => n + l.total, 0) : null) },
    notes: ["'No agreement' bookings earn no commission until terms are added under Developer partners."],
  }] }; }

  if (dataset === "users") return { filename: "users", sheets: [{
    name: "Users", title: "Users and access", subtitle: "Team roles, targets and login state", columns: [
      { header: "User", key: "name", width: 22 }, { header: "Username", key: "username", width: 20 }, { header: "Email (login ID)", key: "email", width: 28 }, { header: "Role", key: "role", width: 15 },
      { header: "Title", key: "title", width: 18 }, { header: "Phone", key: "phone", width: 15 }, { header: "Service areas", key: "areas", width: 26 },
      { header: "Clients", key: "clients", width: 9, num: "int" }, { header: "Open leads", key: "leads", width: 10, num: "int" },
      { header: "Monthly target (INR)", key: "target", width: 17, num: "money" }, { header: "Password set", key: "password", width: 12 }, { header: "Status", key: "active", width: 10 },
    ], rows: w.members.map((m) => ({ name: m.name, username: m.username || m.email, email: m.email, role: roleLabel(m.role), title: m.title, phone: m.phone, areas: m.serviceAreas, clients: w.clients.filter((c) => c.ownerId === m.id).length, leads: w.leads.filter((l) => l.memberId === m.id && l.stage !== "Deal Closed").length, target: money(F ? m.monthlyTarget : null), password: m.passwordHash ? "Yes" : "No", active: m.active ? "Active" : "Inactive" })),
  }] };

  if (dataset === "worksheets") { const team = w.members; return { filename: "daily-worksheet", sheets: [{
    name: "Daily work", title: "Daily worksheet — all users", subtitle: `Each member's tasks, visits, leads and finance files for ${dateLabel(new Date(w.now).toISOString())}`, columns: [
      { header: "Member", key: "name", width: 20 }, { header: "Role", key: "role", width: 15 }, { header: "Pending tasks", key: "pending", width: 13, num: "int" },
      { header: "Overdue tasks", key: "overdue", width: 13, num: "int" }, { header: "Site visits today", key: "visits", width: 14, num: "int" },
      { header: "Unread leads", key: "unread", width: 11, num: "int" }, { header: "Open leads", key: "open", width: 10, num: "int" },
      { header: "Loan files", key: "loans", width: 10, num: "int" }, { header: "Quotations", key: "quotes", width: 11, num: "int" },
      { header: "Invoices", key: "invoices", width: 10, num: "int" }, { header: "WhatsApp status", key: "whatsapp", width: 16 },
    ], rows: team.map((m) => { const today = new Date(w.now).toISOString().slice(0, 10); const own = w.leads.filter((l) => l.memberId === m.id); return { name: m.name, role: roleLabel(m.role), pending: w.operations.tasks.filter((t) => t.assigneeId === m.id && (t.status === "Pending" || t.status === "In progress")).length, overdue: w.operations.tasks.filter((t) => t.assigneeId === m.id && t.status !== "Completed" && t.status !== "Cancelled" && t.dueAt && Date.parse(t.dueAt) < Date.now()).length, visits: w.visits.filter((v) => v.status === "Scheduled" && v.scheduledAt.slice(0, 10) === today && own.some((l) => l.id === v.leadId)).length, unread: own.filter((l) => l.unread).length, open: own.filter((l) => !["Deal Closed", "Deal Cancel"].includes(normalizeStage(l.stage))).length, loans: w.finance.profiles.filter((p) => w.clients.some((c) => c.id === p.clientId && c.ownerId === m.id)).length, quotes: w.operations.quotations.filter((q) => w.clients.some((c) => c.id === q.clientId && c.ownerId === m.id)).length, invoices: w.operations.invoices.filter((i) => i.clientId && w.clients.some((c) => c.id === i.clientId && c.ownerId === m.id)).length, whatsapp: m.worksheetOptIn && m.personalWhatsapp ? "Opted in" : "Draft only" }; }),
    totals: { pending: team.reduce((n, m) => n + w.operations.tasks.filter((t) => t.assigneeId === m.id && (t.status === "Pending" || t.status === "In progress")).length, 0), visits: team.reduce((n, m) => n + w.visits.filter((v) => v.status === "Scheduled" && v.scheduledAt.slice(0, 10) === new Date(w.now).toISOString().slice(0, 10) && w.leads.some((l) => l.id === v.leadId && l.memberId === m.id)).length, 0) },
  }] }; }

  if (dataset === "rera") return { filename: "rera-projects", sheets: [{
    name: "RERA", title: "Maharashtra RERA registered projects", subtitle: "Registry projects, source attribution and lead conversion", columns: [
      { header: "Registration no.", key: "reg", width: 18 }, { header: "Project", key: "project", width: 30 }, { header: "Promoter", key: "promoter", width: 26 },
      { header: "District", key: "district", width: 15 }, { header: "Taluka / location", key: "taluka", width: 16 }, { header: "Area", key: "area", width: 16 },
      { header: "Pincode", key: "pincode", width: 10 }, { header: "Promoter phone", key: "promoterPhone", width: 16 },
      { header: "Type", key: "type", width: 14 }, { header: "Registered", key: "registered", width: 13, num: "date" },
      { header: "Status", key: "status", width: 18 }, { header: "Project status", key: "projectStatus", width: 18 },
      { header: "Data source", key: "source", width: 15 }, { header: "Lead created", key: "lead", width: 12 },
    ], rows: w.operations.reraProjects.map((r) => ({ reg: r.registrationNumber, project: r.projectName, promoter: r.promoter, district: r.district, taluka: r.taluka || r.location, area: r.area, pincode: r.pincode, promoterPhone: r.promoterPhone, type: r.projectType, registered: d(r.registrationDate), status: r.status, projectStatus: r.projectStatus || r.status, source: r.dataSource, lead: r.leadId ? "Yes" : "No" })),
  }] };

  if (dataset === "stagechanges") return { filename: "stage-changes", sheets: [{
    name: "Stage changes", title: "Pipeline stage change log", subtitle: "Every stage move with the reason recorded", columns: [
      { header: "Lead", key: "lead", width: 22 }, { header: "From", key: "from", width: 13 }, { header: "To", key: "to", width: 13 },
      { header: "Reason", key: "reason", width: 52 }, { header: "By", key: "actor", width: 18 }, { header: "When", key: "when", width: 16, num: "date" },
    ], rows: w.stageChanges.map((c) => ({ lead: w.leads.find((l) => l.id === c.leadId)?.name || `Lead #${c.leadId}`, from: c.fromStage, to: c.toStage, reason: c.reason, actor: owner(c.actorId), when: d(c.createdAt) })),
  }] };

  // ---- Report sections ----
  const r = buildReport(w, scope);
  const K = (label: string, value: string | number, prev: string | number | null = null) => ({ metric: label, value, previous: prev === null ? "" : prev });
  if (dataset === "report-overview") return { filename: "report-overview", sheets: [
    { name: "KPIs", title: "Executive overview — KPIs", subtitle: `${scope.period} · compared with the previous period`, columns: [{ header: "Metric", key: "metric", width: 26 }, { header: "Current period", key: "value", width: 16 }, { header: "Previous period", key: "previous", width: 16 }], rows: r.kpis.map((k) => K(k.label, k.format === "money" ? (F ? Math.round(k.value) : "Restricted") : k.value, k.prev === null ? null : k.format === "money" ? (F ? Math.round(k.prev) : "Restricted") : k.prev)) },
    { name: "Trend", title: "Monthly trend", subtitle: "Leads, bookings, sale value, invoiced and collected", columns: [{ header: "Month", key: "label", width: 12 }, { header: "Leads", key: "leads", width: 10, num: "int" }, { header: "Bookings", key: "bookings", width: 11, num: "int" }, { header: "Sale value (INR)", key: "saleValue", width: 16, num: "money" }, { header: "Invoiced (INR)", key: "invoiced", width: 15, num: "money" }, { header: "Collected (INR)", key: "collected", width: 15, num: "money" }], rows: r.trend.map((t) => ({ label: t.label, leads: t.leads, bookings: t.bookings, saleValue: money(F ? t.saleValue : null), invoiced: money(F ? t.invoiced : null), collected: money(F ? t.collected : null) })), totals: { leads: r.trend.reduce((n, t) => n + t.leads, 0), bookings: r.trend.reduce((n, t) => n + t.bookings, 0), saleValue: money(F ? r.trend.reduce((n, t) => n + t.saleValue, 0) : null) } },
    { name: "Insights", title: "Automated insights", subtitle: "Generated from the selected period", columns: [{ header: "#", key: "n", width: 5, num: "int" }, { header: "Insight", key: "text", width: 90 }], rows: r.insights.map((t, i) => ({ n: i + 1, text: t })) },
  ] };
  if (dataset === "report-sales") return { filename: "report-sales", sheets: [
    { name: "Funnel", title: "Conversion funnel", subtitle: "Leads reaching each stage with step conversion", columns: [{ header: "Stage", key: "stage", width: 14 }, { header: "Leads", key: "count", width: 10, num: "int" }, { header: "Share of leads", key: "share", width: 14, num: "pct" }, { header: "Step conversion", key: "step", width: 14, num: "pct" }], rows: r.funnel.map((f) => ({ stage: f.stage, count: f.count, share: f.share, step: f.stepConversion })) },
    { name: "Forecast", title: "Probability-weighted forecast", subtitle: `Expected commission: ${F ? Math.round(r.forecastCommission).toLocaleString("en-IN") : "restricted"} (incl. GST)`, columns: [{ header: "Stage", key: "stage", width: 14 }, { header: "Open leads", key: "count", width: 11, num: "int" }, { header: "Declared budget (INR)", key: "value", width: 19, num: "money" }, { header: "Probability", key: "probability", width: 12, num: "pct" }, { header: "Weighted (INR)", key: "weighted", width: 15, num: "money" }], rows: r.forecast.map((f) => ({ stage: f.stage, count: f.count, value: money(F ? f.value : null), probability: f.probability, weighted: money(F ? f.weighted : null) })), totals: { weighted: money(F ? r.forecast.reduce((n, f) => n + f.weighted, 0) : null) } },
    { name: "Lead aging", title: "Open lead aging", subtitle: "How long open leads have been in the pipeline", columns: [{ header: "Age", key: "bucket", width: 14 }, { header: "Open leads", key: "count", width: 11, num: "int" }, { header: "Budget (INR)", key: "amount", width: 16, num: "money" }], rows: r.leadAging.map((a) => ({ bucket: a.bucket, count: a.count, amount: money(F ? a.amount : null) })) },
    { name: "Stale leads", title: "Stale leads — no contact for 14+ days", subtitle: "Re-engage before they go cold", columns: [{ header: "Lead", key: "name", width: 22 }, { header: "Owner", key: "owner", width: 18 }, { header: "Stage", key: "stage", width: 12 }, { header: "Source", key: "source", width: 15 }, { header: "Days since contact", key: "days", width: 16, num: "int" }, { header: "Budget (INR)", key: "budget", width: 15, num: "money" }], rows: r.staleLeads.map((s) => ({ name: s.name, owner: s.owner, stage: s.stage, source: s.source, days: s.days, budget: money(F ? s.budget : null) })) },
  ] };
  if (dataset === "report-developers" || dataset === "report-projects") {
    const devSheet: Sheet = { name: "Developers", title: "Developer partner performance", subtitle: `${scope.period} · inventory, sell-through and commission`, columns: [{ header: "Developer", key: "name", width: 26 }, { header: "Projects", key: "projects", width: 10, num: "int" }, { header: "Units", key: "units", width: 9, num: "int" }, { header: "Sold", key: "sold", width: 9, num: "int" }, { header: "Sell-through", key: "sellThrough", width: 12, num: "pct" }, { header: "Inventory value (INR)", key: "inventory", width: 18, num: "money" }, { header: "Sale value (INR)", key: "sale", width: 16, num: "money" }, { header: "Commission earned (INR)", key: "commission", width: 20, num: "money" }, { header: "Received (INR)", key: "received", width: 15, num: "money" }, { header: "Outstanding (INR)", key: "outstanding", width: 15, num: "money" }, { header: "Active rates", key: "rates", width: 34 }], rows: r.developers.map((x) => ({ name: x.name, projects: x.projects, units: x.units, sold: x.sold, sellThrough: x.sellThrough, inventory: money(F ? x.inventoryValue : null), sale: money(F ? x.saleValue : null), commission: money(F ? x.commission : null), received: money(F ? x.received : null), outstanding: money(F ? x.outstanding + x.uninvoiced : null), rates: x.activeRate })) };
    const projSheet: Sheet = { name: "Projects", title: "Project-wise sales", subtitle: `${scope.period} · demand, conversion and absorption`, columns: [{ header: "Project", key: "project", width: 26 }, { header: "Developer", key: "developer", width: 24 }, { header: "Units", key: "units", width: 9, num: "int" }, { header: "Sold", key: "sold", width: 9, num: "int" }, { header: "Available", key: "available", width: 10, num: "int" }, { header: "Sell-through", key: "sellThrough", width: 12, num: "pct" }, { header: "Min price (INR)", key: "min", width: 15, num: "money" }, { header: "Max price (INR)", key: "max", width: 15, num: "money" }, { header: "Area leads", key: "leads", width: 10, num: "int" }, { header: "Visits", key: "visits", width: 9, num: "int" }, { header: "Quotes", key: "quotes", width: 9, num: "int" }, { header: "Bookings", key: "accepted", width: 10, num: "int" }, { header: "Sale value (INR)", key: "saleValue", width: 16, num: "money" }], rows: r.projects.map((x) => ({ project: x.project, developer: x.developer, units: x.units, sold: x.sold, available: x.available, sellThrough: x.sellThrough, min: money(F ? x.minPrice : null), max: money(F ? x.maxPrice : null), leads: x.leads, visits: x.visits, quotes: x.quotes, accepted: x.accepted, saleValue: money(F ? x.saleValue : null) })) };
    return { filename: dataset === "report-developers" ? "report-developers" : "report-projects", sheets: dataset === "report-developers" ? [devSheet, projSheet] : [projSheet, devSheet] };
  }
  if (dataset === "report-commission") return { filename: "report-commission", sheets: [{ name: "Commission", title: "Developer commission report", subtitle: `${scope.period} · by agreement terms`, columns: [{ header: "Developer", key: "developer", width: 26 }, { header: "Scope", key: "scope", width: 20 }, { header: "Rate", key: "rate", width: 10 }, { header: "Basis", key: "basis", width: 18 }, { header: "Payable when", key: "trigger", width: 24 }, { header: "Bookings", key: "bookings", width: 10, num: "int" }, { header: "Sale value (INR)", key: "sale", width: 16, num: "money" }, { header: "Commission (INR)", key: "commission", width: 16, num: "money" }, { header: "GST (INR)", key: "gst", width: 13, num: "money" }, { header: "Total (INR)", key: "total", width: 14, num: "money" }, { header: "Invoiced (INR)", key: "invoiced", width: 15, num: "money" }, { header: "Received (INR)", key: "received", width: 15, num: "money" }, { header: "Not invoiced (INR)", key: "uninvoiced", width: 16, num: "money" }], rows: r.commission.map((c) => ({ developer: c.developer, scope: c.scope, rate: c.rate, basis: c.basis, trigger: c.trigger, bookings: c.bookings, sale: money(F ? c.saleValue : null), commission: money(F ? c.commission : null), gst: money(F ? c.gst : null), total: money(F ? c.total : null), invoiced: money(F ? c.invoiced : null), received: money(F ? c.received : null), uninvoiced: money(F ? c.uninvoiced : null) })), totals: { commission: money(F ? r.commission.reduce((n, c) => n + c.commission, 0) : null), total: money(F ? r.commission.reduce((n, c) => n + c.total, 0) : null) }, notes: ["Commission is shown including GST and is an accrued estimate, not a payout record."] }] };
  if (dataset === "report-collections") return { filename: "report-collections", sheets: [
    { name: "Summary", title: "Collections summary", subtitle: `${scope.period}`, columns: [{ header: "Metric", key: "metric", width: 26 }, { header: "Value", key: "value", width: 20 }], rows: [["Invoiced (period)", F ? Math.round(r.collections.invoiced) : "Restricted"], ["Collected (period)", F ? Math.round(r.collections.collected) : "Restricted"], ["Outstanding", F ? Math.round(r.collections.outstanding) : "Restricted"], ["Overdue", F ? Math.round(r.collections.overdue) : "Restricted"], ["DSO (days)", r.collections.dso], ["Collection rate", `${r.collections.collectionRate}%`]].map(([metric, value]) => ({ metric, value })) },
    { name: "Aging", title: "Receivables aging", subtitle: "Outstanding balances by days past due", columns: [{ header: "Bucket", key: "bucket", width: 14 }, { header: "Invoices", key: "count", width: 10, num: "int" }, { header: "Amount (INR)", key: "amount", width: 16, num: "money" }], rows: r.collections.aging.map((a) => ({ bucket: a.bucket, count: a.count, amount: money(F ? a.amount : null) })), totals: { amount: money(F ? r.collections.outstanding : null) } },
    { name: "Debtors", title: "Top debtors", subtitle: "Highest outstanding balances", columns: [{ header: "Party", key: "party", width: 26 }, { header: "Type", key: "kind", width: 19 }, { header: "Outstanding (INR)", key: "amount", width: 17, num: "money" }, { header: "Oldest overdue (days)", key: "oldest", width: 19, num: "int" }], rows: r.collections.debtors.map((x) => ({ party: x.party, kind: x.kind === "Client" ? "Client services" : "Developer commission", amount: money(F ? x.amount : null), oldest: x.oldest })) },
    { name: "Modes", title: "Collections by payment mode", subtitle: `${scope.period}`, columns: [{ header: "Mode", key: "mode", width: 16 }, { header: "Receipts", key: "count", width: 10, num: "int" }, { header: "Amount (INR)", key: "amount", width: 16, num: "money" }], rows: r.collections.byMode.map((x) => ({ mode: x.mode, count: x.count, amount: money(F ? x.amount : null) })) },
  ] };
  if (dataset === "report-users") return { filename: "report-team-performance", sheets: [{ name: "Team", title: "Team performance", subtitle: `${scope.period} · bookings, target attainment and discipline`, columns: [{ header: "Rank", key: "rank", width: 7, num: "int" }, { header: "User", key: "name", width: 22 }, { header: "Role", key: "role", width: 15 }, { header: "Clients", key: "clients", width: 9, num: "int" }, { header: "Leads", key: "leads", width: 9, num: "int" }, { header: "Qualified", key: "qualified", width: 10, num: "int" }, { header: "Visits", key: "visits", width: 9, num: "int" }, { header: "Closed", key: "closed", width: 9, num: "int" }, { header: "Conversion", key: "conversion", width: 11, num: "pct" }, { header: "Bookings", key: "bookings", width: 10, num: "int" }, { header: "Sale value (INR)", key: "sale", width: 16, num: "money" }, { header: "Target (INR)", key: "target", width: 15, num: "money" }, { header: "Attainment", key: "attainment", width: 11, num: "pct" }, { header: "Collected (INR)", key: "collected", width: 15, num: "money" }, { header: "Tasks done / open", key: "tasks", width: 15 }, { header: "Overdue", key: "overdue", width: 9, num: "int" }, { header: "Stale leads", key: "stale", width: 11, num: "int" }], rows: r.users.map((u, i) => ({ rank: i + 1, name: u.name, role: u.role, clients: u.clients, leads: u.leads, qualified: u.qualified, visits: u.visits, closed: u.closed, conversion: u.conversion, bookings: u.bookings, sale: money(F ? u.saleValue : null), target: money(F ? u.target : null), attainment: u.attainment ?? 0, collected: money(F ? u.collected : null), tasks: `${u.tasksDone} / ${u.tasksOpen}`, overdue: u.overdue, stale: u.stale })), totals: { sale: money(F ? r.users.reduce((n, u) => n + u.saleValue, 0) : null), collected: money(F ? r.users.reduce((n, u) => n + u.collected, 0) : null) } }] };
  if (dataset === "report-sources") return { filename: "report-lead-sources", sheets: [{ name: "Sources", title: "Lead source quality", subtitle: `${scope.period} · which channels bring buyers who close`, columns: [{ header: "Source", key: "source", width: 18 }, { header: "Leads", key: "leads", width: 9, num: "int" }, { header: "Qualified", key: "qualified", width: 10, num: "int" }, { header: "Visit stage+", key: "visits", width: 11, num: "int" }, { header: "Closed", key: "closed", width: 9, num: "int" }, { header: "Conversion", key: "conversion", width: 11, num: "pct" }, { header: "Bookings", key: "bookings", width: 10, num: "int" }, { header: "Sale value (INR)", key: "sale", width: 16, num: "money" }, { header: "Share of sales", key: "share", width: 13, num: "pct" }], rows: r.sources.map((s) => ({ source: s.source, leads: s.leads, qualified: s.qualified, visits: s.visits, closed: s.closed, conversion: s.conversion, bookings: s.bookings, sale: money(F ? s.saleValue : null), share: s.share })), totals: { leads: r.sources.reduce((n, s) => n + s.leads, 0), sale: money(F ? r.sources.reduce((n, s) => n + s.saleValue, 0) : null) } }] };
  if (dataset === "report-inventory") return { filename: "report-inventory", sheets: [{ name: "Inventory", title: "Inventory status and demand", subtitle: `${scope.period}`, columns: [{ header: "Project / unit", key: "project", width: 26 }, { header: "Developer", key: "developer", width: 22 }, { header: "Location", key: "location", width: 15 }, { header: "Type", key: "type", width: 12 }, { header: "Price (INR)", key: "price", width: 15, num: "money" }, { header: "Status", key: "status", width: 11 }, { header: "Area leads", key: "leads", width: 10, num: "int" }, { header: "Visits", key: "visits", width: 9, num: "int" }, { header: "Quotes", key: "quotes", width: 9, num: "int" }], rows: r.inventory.map((i) => ({ project: i.project, developer: i.developer, location: i.location, type: i.type, price: money(F ? i.price : null), status: i.status, leads: i.leads, visits: i.visits, quotes: i.quotes })) }] };
  if (dataset === "report-loans") return { filename: "report-home-loans", sheets: [{ name: "Loans", title: "Home loan report", subtitle: `${scope.period}`, columns: [{ header: "Metric", key: "metric", width: 26 }, { header: "Value", key: "value", width: 20 }], rows: [["Loan cases", r.loans.cases], ["Requested (INR)", F ? Math.round(r.loans.requested) : "Restricted"], ["Sanction rate", `${r.loans.sanctionRate}%`], ["Disbursed (INR)", F ? Math.round(r.loans.disbursed) : "Restricted"]].map(([metric, value]) => ({ metric, value })) }, { name: "Stages", title: "Application pipeline", subtitle: "Home-loan applications by stage", columns: [{ header: "Stage", key: "stage", width: 22 }, { header: "Count", key: "count", width: 10, num: "int" }, { header: "Amount (INR)", key: "amount", width: 16, num: "money" }], rows: r.loans.stages.map((s) => ({ stage: s.stage, count: s.count, amount: money(F ? s.amount : null) })) }] };
  if (dataset === "report-operations") return { filename: "report-operations", sheets: [{ name: "Tasks", title: "Task execution by user", subtitle: `${scope.period}`, columns: [{ header: "Assignee", key: "assignee", width: 22 }, { header: "Pending", key: "pending", width: 10, num: "int" }, { header: "In progress", key: "inProgress", width: 12, num: "int" }, { header: "Completed", key: "completed", width: 11, num: "int" }, { header: "Overdue", key: "overdue", width: 10, num: "int" }, { header: "Completion", key: "completion", width: 11, num: "pct" }], rows: r.tasks.map((t) => ({ assignee: t.assignee, pending: t.pending, inProgress: t.inProgress, completed: t.completed, overdue: t.overdue, completion: t.completion })) }, { name: "Quotations", title: "Quotation pipeline", subtitle: `Quote-to-invoice conversion: ${r.quoteToInvoice}%`, columns: [{ header: "Status", key: "status", width: 13 }, { header: "Quotes", key: "count", width: 10, num: "int" }, { header: "Quote value (INR)", key: "value", width: 17, num: "money" }, { header: "Sale value (INR)", key: "sale", width: 16, num: "money" }], rows: r.quotations.map((q) => ({ status: q.status, count: q.count, value: money(F ? q.value : null), sale: money(F ? q.saleValue : null) })) }] };
  if (dataset === "report-rera") return { filename: "report-rera", sheets: [{ name: "RERA", title: "Maharashtra RERA lead generation", subtitle: `${scope.period}`, columns: [{ header: "District", key: "district", width: 18 }, { header: "Projects", key: "projects", width: 10, num: "int" }, { header: "Registered in 30 days", key: "recent", width: 19, num: "int" }, { header: "Leads generated", key: "leads", width: 15, num: "int" }, { header: "Conversion", key: "conversion", width: 11, num: "pct" }], rows: r.rera.map((x) => ({ district: x.district, projects: x.projects, recent: x.recent, leads: x.leads, conversion: x.conversion })) }] };

  // Fallback: full workbook of core blocks
  const multi: Sheet[] = [];
  for (const key of ["leads", "clients", "quotations", "invoices", "receipts", "tasks"]) multi.push(...datasetSheets(key, w, scope).sheets);
  return { filename: "estateflow-workbook", sheets: multi };
}
