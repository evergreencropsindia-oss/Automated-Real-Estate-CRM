import { db } from "@/db";
import { audit, commissionAgreements, developers, invoiceSettings as invoiceSettingsSchema, invoices, properties, quotationItems, quotations, receipts } from "@/db/schema";
import { and, eq, inArray, ne, or, sql } from "drizzle-orm";
import { NextRequest } from "next/server";
import { clean, financeContext, financeFailure, guardOrigin, numberInput, requireCondition } from "@/lib/finance-service";
import { commissionLines, lineTotals, type LineInput } from "@/lib/finance-model";
import { nextNumber, recalcInvoice, writeItems } from "@/lib/finance-ledger";
import { allocateInvoiceNumber, getInvoiceSettings, previewNumbers, validateSettings } from "@/lib/invoice-numbering";
import { RECEIPT_MODES } from "@/lib/operations-model";
import { loadWorkspace } from "@/lib/workspace";

export const dynamic = "force-dynamic";
const dateInput = (v: unknown, label: string, fallback?: string) => {
  const raw = clean(v, 40);
  if (!raw) { requireCondition(fallback !== undefined, `${label} is required.`); return fallback!; }
  const d = new Date(raw.length === 10 ? `${raw}T12:00:00Z` : raw);
  requireCondition(Number.isFinite(+d), `${label} is not a valid date.`);
  return d.toISOString();
};
function parseLines(raw: unknown): LineInput[] {
  requireCondition(Array.isArray(raw) && raw.length > 0, "Add at least one invoice line.");
  requireCondition((raw as unknown[]).length <= 50, "An invoice can have up to 50 lines.");
  return (raw as Record<string, unknown>[]).map((l, i) => {
    const description = clean(l.description, 300);
    requireCondition(description.length > 1, `Line ${i + 1}: enter a description.`);
    return { description, sac: clean(l.sac, 12) || "997221", quantity: numberInput(l.quantity ?? 1, `Line ${i + 1} quantity`, 1, 10000), rate: numberInput(l.rate, `Line ${i + 1} rate`, 0, 1000000000), gstBps: numberInput(l.gstBps ?? 1800, `Line ${i + 1} GST`, 0, 2800), quotationId: l.quotationId ? numberInput(l.quotationId, "Quotation", 1) : null };
  });
}

export async function POST(req: NextRequest) {
  try {
    guardOrigin(req);
    const ctx = await financeContext(req);
    const { action, payload: p = {} } = await req.json();
    let id: number | undefined, message = "Saved";
    const log = (a: string, d: string) => db.insert(audit).values({ actorId: ctx.user.id, actorName: ctx.user.name, action: a, detail: d });
    const finance = () => { ctx.allow("manageBilling"); ctx.allow("viewFinancials"); };
    const settingsWrite = () => { ctx.allow("manageBilling"); ctx.allow("manageSettings"); };
    const loadInvoice = async (value: unknown) => {
      const [inv] = await db.select().from(invoices).where(eq(invoices.id, numberInput(value, "Invoice", 1))).limit(1);
      requireCondition(inv, "Invoice not found.", 404);
      if (inv.clientId) await ctx.client(inv.clientId);
      else requireCondition(ctx.p.viewAllClients, "Developer invoices are restricted to workspace administrators.", 403);
      return inv;
    };
    const unlinkQuotes = async (invoiceId: number) => {
      await db.update(quotations).set({ invoiceId: null, invoiceNumber: "", status: "Accepted", updatedAt: new Date().toISOString() }).where(and(eq(quotations.invoiceId, invoiceId), eq(quotations.status, "Invoiced")));
      await db.update(quotations).set({ invoiceId: null, invoiceNumber: "" }).where(eq(quotations.invoiceId, invoiceId));
      await db.update(quotations).set({ commissionInvoiceId: null }).where(eq(quotations.commissionInvoiceId, invoiceId));
    };

    if (action === "invoice.settings") {
      settingsWrite();
      const cfg = await getInvoiceSettings();
      if (p.preview === true) {
        const proposed = validateSettings({ ...cfg, ...(p as Record<string, unknown>) });
        const sample = { ...cfg, ...proposed } as never;
        return Response.json({ ok: true, message: "Number preview", preview: previewNumbers(sample), data: await loadWorkspace(ctx.user.id) });
      }
      const v = validateSettings({ ...cfg, ...(p as Record<string, unknown>) });
      await db.insert(invoiceSettingsSchema).values({ id: 1, ...v, updatedAt: new Date().toISOString() })
        .onConflictDoUpdate({ target: invoiceSettingsSchema.id, set: { ...v, updatedAt: new Date().toISOString() } });
      await log("Invoice settings saved", `Numbering ${v.prefix}${v.separator}year${v.separator}${"0".repeat(v.padding)}, next ${v.nextNumber}, template ${v.template}.`);
      message = "Invoice numbering and template saved";
      id = 1;
    } else if (action === "invoice.save") {
      finance();
      const kind = p.kind === "Developer commission" ? "Developer commission" : "Client";
      const lines = parseLines(p.lines);
      const calc = lineTotals(lines);
      requireCondition(calc.total > 0, "The invoice total must be greater than zero.");
      let clientId: number | null = null, developerId: number | null = null;
      if (kind === "Client") { clientId = numberInput(p.clientId, "Client", 1); await ctx.client(clientId); }
      else {
        requireCondition(ctx.p.viewAllClients, "Developer invoices are restricted to workspace administrators.", 403);
        developerId = numberInput(p.developerId, "Developer", 1);
        const [dev] = await db.select().from(developers).where(eq(developers.id, developerId)); requireCondition(dev, "Choose a developer partner.");
      }
      const issueDate = dateInput(p.issueDate, "Issue date", new Date().toISOString());
      const dueDate = clean(p.dueDate, 40) ? dateInput(p.dueDate, "Due date") : null;
      requireCondition(!dueDate || Date.parse(dueDate) >= Date.parse(issueDate) - 86400000, "The due date cannot be before the issue date.");
      const email = clean(p.billToEmail, 200).toLowerCase();
      requireCondition(!email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), "Enter a valid billing email.");
      const gstin = clean(p.billToGstin, 15).toUpperCase();
      requireCondition(!gstin || /^[0-9A-Z]{15}$/.test(gstin), "GSTIN must be 15 characters.");
      const billToName = clean(p.billToName, 160);
      requireCondition(billToName.length > 1, "Enter the bill-to name.");
      const status = p.status === "Draft" ? "Draft" : "Issued";
      const settings = await getInvoiceSettings();
      const values = {
        kind, clientId, developerId, billToName,
        billToAddress: clean(p.billToAddress, 400), billToGstin: gstin, billToEmail: email,
        issueDate, dueDate, notes: clean(p.notes, 2000),
        template: String(p.template || settings.template).slice(0, 30),
        discount: numberInput(p.discount ?? 0, "Discount", 0, 1000000000),
        roundOff: Math.max(-100, Math.min(100, Math.round(Number(p.roundOff) || 0))),
        poNumber: clean(p.poNumber, 60), placeOfSupply: clean(p.placeOfSupply, 80) || "",
        paymentTerms: clean(p.paymentTerms, 600), bankDetails: clean(p.bankDetails, 600),
        customFields: clean(p.customFields, 600), currency: clean(p.currency, 8) || "INR",
        sentAt: p.sentAt === true ? new Date().toISOString() : undefined,
        updatedAt: new Date().toISOString(),
      };
      const discount = values.discount, roundOff = values.roundOff;
      requireCondition(discount <= calc.subtotal, "Discount cannot exceed the taxable value.");
      const grandTotal = Math.max(0, calc.subtotal - discount + calc.taxTotal + roundOff);
      requireCondition(grandTotal > 0, "The invoice total must be greater than zero.");
      if (p.number) {
        requireCondition(/^[A-Z0-9\-\/_]{3,40}$/.test(clean(p.number, 40).toUpperCase()), "Use letters, numbers, - / _ only (3–40 characters).");
        const [taken] = await db.select({ id: invoices.id }).from(invoices).where(eq(invoices.number, clean(p.number, 40).toUpperCase()));
        requireCondition(!taken, "That invoice number is already in use.");
      }
      if (p.id) {
        const inv = await loadInvoice(p.id);
        requireCondition(inv.status !== "Cancelled", "Cancelled invoices cannot be edited.");
        requireCondition(grandTotal >= inv.amountPaid, `The new total cannot be lower than the ${inv.amountPaid.toLocaleString("en-IN")} already received.`);
        requireCondition(status !== "Draft" || inv.amountPaid === 0, "An invoice with receipts cannot be moved back to draft.");
        await db.transaction(async (tx) => {
          await tx.update(invoices).set({ ...values, status: status === "Draft" ? "Draft" : inv.status === "Draft" ? "Issued" : inv.status, subtotal: calc.subtotal, taxTotal: calc.taxTotal, total: grandTotal }).where(eq(invoices.id, inv.id));
          await writeItems(tx, inv.id, lines);
          await recalcInvoice(tx, inv.id);
        });
        id = inv.id; message = `Invoice ${inv.number} updated`;
        await log("Invoice edited", `${inv.number} updated · total ${calc.total}.`);
      } else {
        const created = await db.transaction(async (tx) => {
          const number = p.number ? clean(p.number, 40).toUpperCase() : await allocateInvoiceNumber(tx, new Date(issueDate));
          const [inv] = await tx.insert(invoices).values({ ...values, number, status, subtotal: calc.subtotal, taxTotal: calc.taxTotal, total: grandTotal, createdById: ctx.user.id }).returning();
          await writeItems(tx, inv.id, lines);
          return inv;
        });
        id = created.id; message = `Invoice ${created.number} created`;
        await log("Invoice created", `${created.number} for ${billToName}.`);
      }
    } else if (action === "invoice.fromQuotation") {
      finance();
      const [q] = await db.select().from(quotations).where(eq(quotations.id, numberInput(p.quotationId, "Quotation", 1)));
      requireCondition(q, "Quotation not found.", 404);
      const client = await ctx.client(q.clientId);
      requireCondition(["Shared", "Accepted"].includes(q.status), "Only shared or accepted quotations can be invoiced.");
      if (q.invoiceId) { const [prev] = await db.select().from(invoices).where(eq(invoices.id, q.invoiceId)); requireCondition(!prev || prev.status === "Cancelled", `Already invoiced as ${prev?.number}.`); }
      const items = await db.select().from(quotationItems).where(eq(quotationItems.quotationId, q.id));
      let billable = items.filter((i) => ["Advisory", "Professional"].includes(i.category));
      if (!billable.length) billable = items.filter((i) => !["Property", "Statutory", "Lender", "Facility"].includes(i.category));
      requireCondition(billable.length, "This quotation has no billable service lines (advisory or professional fees).");
      const created = await db.transaction(async (tx) => {
        const number = await allocateInvoiceNumber(tx, new Date());
        const [inv] = await tx.insert(invoices).values({ number, kind: "Client", clientId: client.id, quotationId: q.id, billToName: client.name, billToEmail: client.email, issueDate: new Date().toISOString(), dueDate: new Date(Date.now() + 15 * 86400000).toISOString(), status: "Issued", notes: `Professional services as per quotation ${q.reference}. Statutory charges and property consideration are payable directly and are not part of this invoice.`, createdById: ctx.user.id }).returning();
        const calc = await writeItems(tx, inv.id, billable.map((i) => ({ description: i.label, quantity: 1, rate: i.amount, gstBps: i.gstBps, quotationId: q.id })));
        await tx.update(invoices).set({ subtotal: calc.subtotal, taxTotal: calc.taxTotal, total: calc.total }).where(eq(invoices.id, inv.id));
        await tx.update(quotations).set({ status: "Invoiced", invoiceId: inv.id, invoiceNumber: number, updatedAt: new Date().toISOString() }).where(eq(quotations.id, q.id));
        return inv;
      });
      id = created.id; message = `Invoice ${created.number} raised from ${q.reference}`;
      await log("Quotation invoiced", `${q.reference} → ${created.number}.`);
    } else if (action === "invoice.commission") {
      finance(); requireCondition(ctx.p.viewAllClients, "Commission invoices are restricted to workspace administrators.", 403);
      const developerId = numberInput(p.developerId, "Developer", 1);
      const [dev] = await db.select().from(developers).where(eq(developers.id, developerId)); requireCondition(dev, "Developer not found.", 404);
      const ids = Array.isArray(p.quotationIds) ? p.quotationIds.slice(0, 50).map((v: unknown) => numberInput(v, "Booking", 1)) : [];
      requireCondition(ids.length, "Select at least one booking to invoice.");
      const [quoteRows, propertyRows, agreementRows] = await Promise.all([db.select().from(quotations).where(inArray(quotations.id, ids)), db.select().from(properties), db.select().from(commissionAgreements)]);
      const lines = commissionLines({ quotations: quoteRows, properties: propertyRows, agreements: agreementRows, invoices: [] });
      requireCondition(lines.length === ids.length, "Every selected booking must be an accepted sale of this developer’s inventory.");
      for (const l of lines) {
        requireCondition(l.developerId === developerId, `${l.quote.reference} belongs to a different developer.`);
        requireCondition(l.agreement, `${l.quote.reference} has no active agreement covering its booking date.`);
        requireCondition(!l.quote.commissionInvoiceId, `${l.quote.reference} is already on a commission invoice.`);
      }
      const terms = Math.max(...lines.map((l) => l.agreement!.paymentTermsDays));
      const created = await db.transaction(async (tx) => {
        const number = await nextNumber(tx, "invoice");
        const [inv] = await tx.insert(invoices).values({ number, kind: "Developer commission", developerId, agreementId: lines[0].agreement!.id, billToName: dev.legalName || dev.name, billToAddress: dev.address, billToGstin: dev.gstin, billToEmail: dev.billingEmail || dev.email, issueDate: new Date().toISOString(), dueDate: new Date(Date.now() + terms * 86400000).toISOString(), status: "Issued", notes: `Commission for ${lines.length} unit${lines.length === 1 ? "" : "s"} sold under the developer partner agreement (${lines[0].agreement!.payoutTrigger.toLowerCase()}).`, createdById: ctx.user.id }).returning();
        const calc = await writeItems(tx, inv.id, lines.map((l) => ({ description: `Commission ${(l.rateBps / 100).toFixed(2)}% of ${l.agreement!.basis.toLowerCase()} — ${l.property.projectName || l.property.name} (${l.quote.reference})`, quantity: 1, rate: l.commission, gstBps: l.agreement!.gstBps, quotationId: l.quote.id })));
        await tx.update(invoices).set({ subtotal: calc.subtotal, taxTotal: calc.taxTotal, total: calc.total }).where(eq(invoices.id, inv.id));
        await tx.update(quotations).set({ commissionInvoiceId: inv.id }).where(inArray(quotations.id, ids));
        return inv;
      });
      id = created.id; message = `Commission invoice ${created.number} raised to ${dev.name}`;
      await log("Commission invoiced", `${created.number} · ${dev.name} · ${lines.length} bookings.`);
    } else if (action === "invoice.cancel") {
      finance();
      const inv = await loadInvoice(p.id);
      requireCondition(inv.amountPaid === 0, "Delete or reverse the receipts on this invoice before cancelling it.");
      await db.update(invoices).set({ status: "Cancelled", updatedAt: new Date().toISOString() }).where(eq(invoices.id, inv.id));
      await unlinkQuotes(inv.id);
      id = inv.id; message = `Invoice ${inv.number} cancelled`;
      await log("Invoice cancelled", `${inv.number} cancelled; linked bookings released for re-invoicing.`);
    } else if (action === "invoice.delete") {
      finance(); ctx.allow("deleteFinance");
      const inv = await loadInvoice(p.id);
      const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(receipts).where(eq(receipts.invoiceId, inv.id));
      requireCondition(!Number(r?.n), "This invoice has receipts. Delete those receipts first, then delete the invoice.");
      await unlinkQuotes(inv.id);
      await db.delete(invoices).where(eq(invoices.id, inv.id));
      message = `Invoice ${inv.number} deleted`;
      await log("Invoice deleted", `${inv.number} (${inv.billToName}, total ${inv.total}) permanently deleted.`);
    } else if (action === "receipt.save") {
      finance();
      const inv = await loadInvoice(p.invoiceId);
      requireCondition(!["Cancelled", "Draft"].includes(inv.status), "Receipts can only be recorded against issued invoices.");
      const amount = numberInput(p.amount, "Amount received", 1, 2000000000);
      const tdsAmount = numberInput(p.tdsAmount ?? 0, "TDS", 0, 2000000000);
      requireCondition(RECEIPT_MODES.includes(p.mode), "Choose a payment mode.");
      const receivedAt = dateInput(p.receivedAt, "Received date", new Date().toISOString());
      requireCondition(Date.parse(receivedAt) <= Date.now() + 86400000, "The received date cannot be in the future.");
      const others = await db.select({ amount: receipts.amount, tds: receipts.tdsAmount }).from(receipts).where(and(eq(receipts.invoiceId, inv.id), p.id ? ne(receipts.id, numberInput(p.id, "Receipt", 1)) : undefined));
      const applied = others.reduce((n, r) => n + r.amount + r.tds, 0) + amount + tdsAmount;
      requireCondition(applied <= inv.total, `This would exceed the invoice total. Outstanding balance is ₹${(inv.total - others.reduce((n, r) => n + r.amount + r.tds, 0)).toLocaleString("en-IN")}.`);
      const values = { invoiceId: inv.id, amount, tdsAmount, receivedAt, mode: p.mode as string, reference: clean(p.reference, 120), notes: clean(p.notes, 1000), updatedAt: new Date().toISOString() };
      const saved = await db.transaction(async (tx) => {
        let rec;
        if (p.id) {
          const [existing] = await tx.select().from(receipts).where(eq(receipts.id, numberInput(p.id, "Receipt", 1)));
          requireCondition(existing, "Receipt not found.", 404);
          [rec] = await tx.update(receipts).set(values).where(eq(receipts.id, existing.id)).returning();
          if (existing.invoiceId !== inv.id) await recalcInvoice(tx, existing.invoiceId);
        } else {
          const number = await nextNumber(tx, "receipt", new Date(receivedAt));
          [rec] = await tx.insert(receipts).values({ ...values, number, createdById: ctx.user.id }).returning();
        }
        await recalcInvoice(tx, inv.id);
        return rec;
      });
      id = saved.id; message = p.id ? `Receipt ${saved.number} updated` : `Receipt ${saved.number} recorded against ${inv.number}`;
      await log(p.id ? "Receipt edited" : "Receipt recorded", `${saved.number} · ${amount} (+TDS ${tdsAmount}) on ${inv.number}.`);
    } else if (action === "receipt.delete") {
      finance(); ctx.allow("deleteFinance");
      const [rec] = await db.select().from(receipts).where(eq(receipts.id, numberInput(p.id, "Receipt", 1)));
      requireCondition(rec, "Receipt not found.", 404);
      await loadInvoice(rec.invoiceId);
      await db.transaction(async (tx) => { await tx.delete(receipts).where(eq(receipts.id, rec.id)); await recalcInvoice(tx, rec.invoiceId); });
      message = `Receipt ${rec.number} deleted`;
      await log("Receipt deleted", `${rec.number} (${rec.amount}) removed; invoice balance recalculated.`);
    } else throw new Error("Unknown finance action");
    void or;
    return Response.json({ ok: true, id, message, data: await loadWorkspace(ctx.user.id) });
  } catch (error) { return financeFailure(error); }
}
