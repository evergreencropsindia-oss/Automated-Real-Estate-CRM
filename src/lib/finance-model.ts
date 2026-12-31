import { normalizeStage, type Lead, type Property } from "./model";
import type { UnitView } from "./units-model";

export interface Invoice {
  id: number;
  number: string;
  kind: string;
  clientId: number | null;
  developerId: number | null;
  quotationId: number | null;
  agreementId: number | null;
  billToName: string;
  billToAddress: string;
  billToGstin: string;
  billToEmail: string;
  issueDate: string;
  dueDate: string | null;
  status: string;
  subtotal: number;
  taxTotal: number;
  total: number;
  amountPaid: number;
  notes: string;
  template: string;
  discount: number;
  roundOff: number;
  poNumber: string;
  placeOfSupply: string;
  paymentTerms: string;
  bankDetails: string;
  customFields: string;
  currency: string;
  sentAt: string | null;
  demo: boolean;
  createdById: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface InvoiceItem {
  id: number;
  invoiceId: number;
  description: string;
  sac: string;
  quantity: number;
  rate: number;
  amount: number;
  gstBps: number;
  quotationId: number | null;
  sortOrder: number;
}

export interface Receipt {
  id: number;
  number: string;
  invoiceId: number;
  amount: number;
  tdsAmount: number;
  receivedAt: string;
  mode: string;
  reference: string;
  notes: string;
  demo: boolean;
  createdById: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface Developer {
  id: number;
  name: string;
  legalName: string;
  reraNumbers: string;
  contactName: string;
  phone: string;
  email: string;
  website: string;
  city: string;
  color: string;
  active: boolean;
  gstin: string;
  pan: string;
  address: string;
  billingEmail: string;
  notes: string;
  partnerSince: string | null;
  createdAt: string;
  district?: string;
  pincode?: string;
  dataSource?: string;
  updatedAt?: string;
}

export type CommissionSlab = { minUnits: number; maxUnits: number | null; rateBps: number };

export interface Agreement {
  id: number;
  memberId: number | null;
  developerId: number;
  developerProject: string;
  rateBps: number;
  feeBps: number;
  gstBps: number;
  status: string;
  effectiveFrom: string;
  validTo: string | null;
  basis: string;
  payoutTrigger: string;
  paymentTermsDays: number;
  terms: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
  mandateType?: string;
  commissionType?: string;
  flatAmount?: number;
  slabsJson?: string;
  tdsBps?: number;
  documentRef?: string;
  expiryAlertDays?: number;
}

export type Quote = {
  id: number;
  reference: string;
  clientId: number;
  propertyId: number | null;
  status: string;
  propertyValue: number;
  grandTotal: number;
  createdAt: string;
  updatedAt: string;
  invoiceId?: number | null;
  commissionInvoiceId?: number | null;
  unitId?: number | null;
  basePrice?: number;
};

export type LineInput = { description:string; sac?:string; quantity:number; rate:number; gstBps:number; quotationId?:number|null };
export function lineTotals(lines:LineInput[]) {
  const rows = lines.map((l, i) => {
    const amount = Math.round(Math.max(0, l.quantity) * Math.max(0, l.rate));
    return { ...l, amount, tax: Math.round(amount * l.gstBps / 10000), sortOrder: i };
  });
  const subtotal = rows.reduce((n, r) => n + r.amount, 0), taxTotal = rows.reduce((n, r) => n + r.tax, 0);
  return { rows, subtotal, taxTotal, total: subtotal + taxTotal };
}
export function statusFor(total:number, paid:number, current:string) {
  if (current === "Cancelled" || current === "Draft") return current;
  if (total > 0 && paid >= total) return "Paid";
  if (paid > 0) return "Partially paid";
  return "Issued";
}
export const outstanding = (inv:Pick<Invoice,"total"|"amountPaid"|"status">) => inv.status === "Cancelled" || inv.status === "Draft" ? 0 : Math.max(0, inv.total - inv.amountPaid);
export const daysOverdue = (inv:Pick<Invoice,"dueDate">, now = new Date()) => inv.dueDate ? Math.floor((+now - Date.parse(inv.dueDate)) / 86400000) : 0;
export const isOverdue = (inv:Invoice, now = new Date()) => outstanding(inv) > 0 && !!inv.dueDate && Date.parse(inv.dueDate) < +now;
export const displayStatus = (inv:Invoice, now = new Date()) => isOverdue(inv, now) ? "Overdue" : inv.status;
export const AGING_BUCKETS = ["Not due", "0–30 days", "31–60 days", "61–90 days", "90+ days"] as const;
export function agingBucket(inv:Invoice, now = new Date()) {
  const d = daysOverdue(inv, now);
  if (!inv.dueDate || d < 0) return "Not due";
  return d <= 30 ? "0–30 days" : d <= 60 ? "31–60 days" : d <= 90 ? "61–90 days" : "90+ days";
}
export function aging(list:Invoice[], now = new Date()) {
  return AGING_BUCKETS.map((bucket) => {
    const rows = list.filter((i) => outstanding(i) > 0 && agingBucket(i, now) === bucket);
    return { bucket, count: rows.length, amount: rows.reduce((n, i) => n + outstanding(i), 0) };
  });
}

export type AgreementHealth = "Expired" | "Expiring soon" | "Active" | "Inactive";

export function agreementHealth(agreement: Pick<Agreement, "status" | "validTo" | "expiryAlertDays">, now: Date | number = new Date()): AgreementHealth {
  if (agreement.status !== "Active") return "Inactive";
  if (!agreement.validTo) return "Active";
  const raw = agreement.validTo.trim();
  const toMs = raw.includes("T") ? Date.parse(raw) : Date.parse(raw) + 86399999;
  if (!Number.isFinite(toMs)) return "Active";
  const nowMs = now instanceof Date ? now.getTime() : Number(now);
  if (nowMs > toMs) return "Expired";
  const alertDays = agreement.expiryAlertDays ?? 30;
  if (toMs - nowMs <= Math.max(0, alertDays) * 86400000) return "Expiring soon";
  return "Active";
}

function parseSlabs(raw: string | undefined): CommissionSlab[] {
  if (!raw || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((s): s is CommissionSlab => s && typeof s.minUnits === "number" && typeof s.rateBps === "number")
      .sort((a, b) => a.minUnits - b.minUnits);
  } catch {
    return [];
  }
}

/** Choose the active agreement for a booking: project-specific terms win over developer-wide terms. */
export function agreementFor(list:Agreement[], developerId:number, projectName:string, atIso:string) {
  const at = Date.parse(atIso);
  const active = list.filter((a) => a.status === "Active" && a.developerId === developerId && Date.parse(a.effectiveFrom) <= at + 86400000 && (!a.validTo || Date.parse(a.validTo) >= at));
  return active.find((a) => a.developerProject && a.developerProject === projectName) || active.find((a) => !a.developerProject) || null;
}

export type CommissionLineStatus = "Received" | "Invoiced" | "Accrued" | "Pending milestone" | "Not eligible";
export type CommissionLine = {
  quote: Quote;
  property: Property;
  developerId: number;
  agreement: Agreement | null;
  saleValue: number;
  rateBps: number;
  commission: number;
  gst: number;
  total: number;
  tds: number;
  totalInvoiceable: number;
  netReceivable: number;
  unitId: number | null;
  unitNumber: string;
  status: CommissionLineStatus;
  invoiceId: number | null;
};

function isPayoutTriggerMet(trigger: string, unit?: UnitView, lead?: Lead): boolean {
  if (!unit) return true;
  if (trigger === "On booking") return unit.status === "Booked" || unit.status === "Sold";
  if (trigger === "On agreement registration" || trigger === "On registration") {
    if (unit.status === "Sold") return true;
    return !!lead && ["Under Home Loan Finance", "Deal Closed"].includes(normalizeStage(lead.stage));
  }
  if (trigger === "On 10% collection") {
    return unit.collectionMilestone === "10% collected" || unit.collectionMilestone === "Full payment";
  }
  if (trigger === "On full payment") {
    return unit.collectionMilestone === "Full payment";
  }
  return true;
}

export function commissionLines(input:{
  quotations: Quote[];
  properties: Property[];
  agreements: Agreement[];
  invoices: Invoice[];
  units?: UnitView[];
  leads?: Lead[];
}): CommissionLine[] {
  const propById = new Map(input.properties.map((p) => [p.id, p]));
  const unitById = new Map((input.units ?? []).map((u) => [u.id, u]));
  const leadById = new Map((input.leads ?? []).map((l) => [l.id, l]));
  const invoiceById = new Map(input.invoices.filter((i) => i.status !== "Cancelled").map((i) => [i.id, i]));

  type BookingEntry = {
    quote: Quote;
    property: Property;
    developerId: number;
    agreement: Agreement | null;
    unit: UnitView | undefined;
    invoice: Invoice | undefined;
    at: string;
  };

  const entries: BookingEntry[] = [];
  const invoiceQuoteCount = new Map<number, number>();
  for (const quote of input.quotations) {
    if (!["Accepted", "Invoiced"].includes(quote.status) || !quote.propertyId) continue;
    const property = propById.get(quote.propertyId);
    if (!property?.developerId) continue;
    const unit = quote.unitId ? unitById.get(quote.unitId) : undefined;
    const at = unit?.bookedAt || quote.createdAt || quote.updatedAt;
    const agreement = agreementFor(input.agreements, property.developerId, property.projectName || property.name, at);
    const invoice = quote.commissionInvoiceId ? invoiceById.get(quote.commissionInvoiceId) : undefined;
    if (invoice) {
      invoiceQuoteCount.set(invoice.id, (invoiceQuoteCount.get(invoice.id) ?? 0) + 1);
    }
    entries.push({ quote, property, developerId: property.developerId, agreement, unit, invoice, at });
  }

  // Compute ordinal rank per Slab agreement across matching bookings within [effectiveFrom, validTo]
  const slabRankByQuoteId = new Map<number, number>();
  const slabGroups = new Map<number, Array<{ id: number; at: string }>>();
  const seenQuoteUnits = new Set<number>();

  for (const e of entries) {
    if (e.unit) seenQuoteUnits.add(e.unit.id);
    if (e.agreement && e.agreement.commissionType === "Slab") {
      const list = slabGroups.get(e.agreement.id) ?? [];
      list.push({ id: e.quote.id, at: e.at });
      slabGroups.set(e.agreement.id, list);
    }
  }

  // Also include Booked/Sold units without a matching quotation in slab volume counts
  if (input.units?.length) {
    for (const u of input.units) {
      if (seenQuoteUnits.has(u.id)) continue;
      if (u.status !== "Booked" && u.status !== "Sold") continue;
      const property = propById.get(u.propertyId);
      if (!property?.developerId) continue;
      const at = u.bookedAt || u.soldAt || u.updatedAt || u.createdAt || "";
      if (!at) continue;
      const ag = agreementFor(input.agreements, property.developerId, property.projectName || property.name, at);
      if (ag && ag.commissionType === "Slab") {
        const list = slabGroups.get(ag.id) ?? [];
        list.push({ id: -u.id, at });
        slabGroups.set(ag.id, list);
      }
    }
  }

  for (const [, list] of slabGroups) {
    list.sort((a, b) => a.at.localeCompare(b.at) || a.id - b.id);
    list.forEach((item, index) => {
      if (item.id > 0) slabRankByQuoteId.set(item.id, index + 1);
    });
  }

  const out: CommissionLine[] = [];
  for (const { quote, property, developerId, agreement, unit, invoice } of entries) {
    const consideration = unit?.agreementValue || quote.propertyValue || property.price;
    const basis = agreement?.basis || "Agreement value";
    const saleValue =
      basis === "Basic sale price"
        ? (unit?.basePrice || quote.basePrice || unit?.listPrice || quote.propertyValue || property.price)
        : basis === "Net of taxes"
          ? Math.round(consideration / (1 + (agreement?.gstBps ?? 1800) / 10000))
          : consideration;

    let rateBps = agreement?.rateBps || 0;
    let commission = 0;

    if (agreement) {
      const cType = agreement.commissionType || "Percentage";
      if (cType === "Flat") {
        commission = Math.max(0, Math.round(agreement.flatAmount ?? 0));
      } else if (cType === "Slab") {
        const slabs = parseSlabs(agreement.slabsJson);
        const frozenCommission =
          invoice && unit && (unit.commissionStatus === "Invoiced" || unit.commissionStatus === "Received") && unit.commissionAmount > 0
            ? unit.commissionAmount
            : invoice && (invoiceQuoteCount.get(invoice.id) ?? 0) === 1 && invoice.subtotal > 0
              ? invoice.subtotal
              : null;
        if (frozenCommission !== null) {
          commission = frozenCommission;
          const exactSlab = slabs.find((s) => Math.round(saleValue * s.rateBps / 10000) === frozenCommission);
          if (exactSlab) {
            rateBps = exactSlab.rateBps;
          } else if (saleValue > 0) {
            rateBps = Math.round((frozenCommission * 10000) / saleValue);
          }
        } else {
          const rank = slabRankByQuoteId.get(quote.id) ?? 1;
          const matchedSlab = slabs.find((s) => rank >= s.minUnits && (s.maxUnits === null || rank <= s.maxUnits));
          if (matchedSlab) rateBps = matchedSlab.rateBps;
          commission = Math.round(saleValue * rateBps / 10000);
        }
      } else {
        commission = Math.round(saleValue * rateBps / 10000);
      }
    }

    const gst = Math.round(commission * (agreement?.gstBps ?? 1800) / 10000);
    const total = commission + gst;
    const tds = agreement ? Math.round(commission * (agreement.tdsBps ?? 0) / 10000) : 0;
    const totalInvoiceable = total;
    const netReceivable = Math.max(0, totalInvoiceable - tds);

    let status: CommissionLineStatus;
    if (!agreement) {
      status = "Not eligible";
    } else if (invoice) {
      status = invoice.status === "Paid" ? "Received" : "Invoiced";
    } else {
      const lead = unit?.buyerLeadId ? leadById.get(unit.buyerLeadId) : undefined;
      status = isPayoutTriggerMet(agreement.payoutTrigger, unit, lead) ? "Accrued" : "Pending milestone";
    }

    out.push({
      quote,
      property,
      developerId,
      agreement,
      saleValue,
      rateBps,
      commission,
      gst,
      total,
      tds,
      totalInvoiceable,
      netReceivable,
      unitId: unit?.id ?? quote.unitId ?? null,
      unitNumber: unit?.unitNo ?? "",
      status,
      invoiceId: invoice?.id ?? null,
    });
  }
  return out;
}

export function developerLedger(developerId:number, input:{ quotations:Quote[]; properties:Property[]; agreements:Agreement[]; invoices:Invoice[]; receipts:Receipt[]; units?:UnitView[]; leads?:Lead[] }) {
  const lines = commissionLines(input).filter((l) => l.developerId === developerId);
  const props = input.properties.filter((p) => p.developerId === developerId);
  const devInvoices = input.invoices.filter((i) => i.developerId === developerId && i.kind === "Developer commission" && i.status !== "Cancelled");
  const invoiced = devInvoices.reduce((n, i) => n + i.total, 0);
  const received = devInvoices.reduce((n, i) => n + i.amountPaid, 0);
  const soldIds = new Set(lines.map((l) => l.property.id));
  return {
    lines, projects: new Set(props.map((p) => p.projectName || p.name)).size, units: props.length,
    available: props.filter((p) => p.available).length, inventoryValue: props.reduce((n, p) => n + p.price, 0),
    soldUnits: soldIds.size, bookings: lines.length, saleValue: lines.reduce((n, l) => n + l.saleValue, 0),
    accrued: lines.filter((l) => l.agreement && l.status !== "Pending milestone").reduce((n, l) => n + l.total, 0),
    pendingMilestone: lines.filter((l) => l.status === "Pending milestone").reduce((n, l) => n + l.total, 0),
    uninvoiced: lines.filter((l) => l.status === "Accrued").reduce((n, l) => n + l.total, 0),
    invoiced, received, outstanding: Math.max(0, invoiced - received), invoices: devInvoices,
    sellThrough: props.length ? Math.round(soldIds.size / props.length * 100) : 0,
  };
}
export const inr = (n:number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
