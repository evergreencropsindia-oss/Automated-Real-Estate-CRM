import type { commissionAgreements, developers, invoiceItems, invoices, receipts } from "@/db/schema";
import type { Property } from "./model";

export type Invoice = typeof invoices.$inferSelect;
export type InvoiceItem = typeof invoiceItems.$inferSelect;
export type Receipt = typeof receipts.$inferSelect;
export type Developer = typeof developers.$inferSelect;
export type Agreement = typeof commissionAgreements.$inferSelect;
export type Quote = { id:number; reference:string; clientId:number; propertyId:number|null; status:string; propertyValue:number; grandTotal:number; createdAt:string; updatedAt:string; invoiceId?:number|null; commissionInvoiceId?:number|null };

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

/** Choose the active agreement for a booking: project-specific terms win over developer-wide terms. */
export function agreementFor(list:Agreement[], developerId:number, projectName:string, atIso:string) {
  const at = Date.parse(atIso);
  const active = list.filter((a) => a.status === "Active" && a.developerId === developerId && Date.parse(a.effectiveFrom) <= at + 86400000 && (!a.validTo || Date.parse(a.validTo) >= at));
  return active.find((a) => a.developerProject && a.developerProject === projectName) || active.find((a) => !a.developerProject) || null;
}
export type CommissionLine = { quote:Quote; property:Property; developerId:number; agreement:Agreement|null; saleValue:number; rateBps:number; commission:number; gst:number; total:number; status:"Received"|"Invoiced"|"Accrued"|"Not eligible"; invoiceId:number|null };
export function commissionLines(input:{ quotations:Quote[]; properties:Property[]; agreements:Agreement[]; invoices:Invoice[] }) {
  const out:CommissionLine[] = [];
  for (const quote of input.quotations) {
    if (!["Accepted", "Invoiced"].includes(quote.status) || !quote.propertyId) continue;
    const property = input.properties.find((p) => p.id === quote.propertyId);
    if (!property?.developerId) continue;
    const agreement = agreementFor(input.agreements, property.developerId, property.projectName || property.name, quote.updatedAt || quote.createdAt);
    const saleValue = quote.propertyValue || property.price;
    const rateBps = agreement?.rateBps || 0;
    const commission = Math.round(saleValue * rateBps / 10000), gst = Math.round(commission * (agreement?.gstBps ?? 1800) / 10000);
    const invoice = quote.commissionInvoiceId ? input.invoices.find((i) => i.id === quote.commissionInvoiceId && i.status !== "Cancelled") : undefined;
    out.push({ quote, property, developerId: property.developerId, agreement, saleValue, rateBps, commission, gst, total: commission + gst,
      status: !agreement ? "Not eligible" : invoice ? (invoice.status === "Paid" ? "Received" : "Invoiced") : "Accrued", invoiceId: invoice?.id ?? null });
  }
  return out;
}
export function developerLedger(developerId:number, input:{ quotations:Quote[]; properties:Property[]; agreements:Agreement[]; invoices:Invoice[]; receipts:Receipt[] }) {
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
    accrued: lines.filter((l) => l.agreement).reduce((n, l) => n + l.total, 0),
    uninvoiced: lines.filter((l) => l.status === "Accrued").reduce((n, l) => n + l.total, 0),
    invoiced, received, outstanding: Math.max(0, invoiced - received), invoices: devInvoices,
    sellThrough: props.length ? Math.round(soldIds.size / props.length * 100) : 0,
  };
}
export const inr = (n:number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
