import { nextNumber, recalcInvoice, writeItems } from "@/lib/finance-ledger";
import {
  commissionLines,
  lineTotals,
  type LineInput,
} from "@/lib/finance-model";
import {
  clean,
  financeContext,
  financeFailure,
  guardOrigin,
  numberInput,
  requireCondition,
} from "@/lib/finance-service";
import {
  allocateInvoiceNumber,
  getInvoiceSettings,
  previewNumbers,
  validateSettings,
} from "@/lib/invoice-numbering";
import { QUOTATION_STATUSES, RECEIPT_MODES } from "@/lib/operations-model";
import {
  invalidateSheetCache,
  isSheetQuotaError,
  SHEET_QUOTA_ERROR_MESSAGE,
  updateRowById,
  withSheetLock,
  withSheetRequestCache,
} from "@/lib/sheets-db";
import {
  addAudit,
  bookUnitAtomic,
  createInvoice,
  createReceipt,
  deleteInvoice,
  deleteReceipt,
  findClientById,
  findDeveloperById,
  findInvoiceById,
  findInvoiceByNumber,
  findQuotationById,
  findReceiptById,
  findUnitById,
  listCommissionAgreements,
  listInvoices,
  listLeads,
  listProperties,
  listQuotations,
  listReceiptsByInvoiceId,
  listUnits,
  rowToReceipt,
  saveInvoiceSettingsToSheet,
  UnitConflictError,
  UnitStoreError,
  updateInvoice,
  updateQuotation,
} from "@/lib/sheets-store";
import { loadWorkspace } from "@/lib/workspace";
import { NextRequest } from "next/server";

export const dynamic = "force-dynamic";

const dateInput = (v: unknown, label: string, fallback?: string) => {
  const raw = clean(v, 40);
  if (!raw) {
    requireCondition(fallback !== undefined, `${label} is required.`);
    return fallback!;
  }
  const d = new Date(raw.length === 10 ? `${raw}T12:00:00Z` : raw);
  requireCondition(Number.isFinite(+d), `${label} is not a valid date.`);
  return d.toISOString();
};

function parseLines(raw: unknown): LineInput[] {
  requireCondition(
    Array.isArray(raw) && raw.length > 0,
    "Add at least one invoice line.",
  );
  requireCondition(
    (raw as unknown[]).length <= 50,
    "An invoice can have up to 50 lines.",
  );
  return (raw as Record<string, unknown>[]).map((l, i) => {
    const description = clean(l.description, 300);
    requireCondition(
      description.length > 1,
      `Line ${i + 1}: enter a description.`,
    );
    return {
      description,
      sac: clean(l.sac, 12) || "997221",
      quantity: numberInput(l.quantity ?? 1, `Line ${i + 1} quantity`, 1, 10000),
      rate: numberInput(l.rate, `Line ${i + 1} rate`, 0, 1000000000),
      gstBps: numberInput(l.gstBps ?? 1800, `Line ${i + 1} GST`, 0, 2800),
      quotationId: l.quotationId
        ? numberInput(l.quotationId, "Quotation", 1)
        : null,
    };
  });
}

export async function POST(req: NextRequest) {
  return withSheetRequestCache(async () => {
    try {
    guardOrigin(req);
    const ctx = await financeContext(req);
    const { action, payload: p = {} } = await req.json();
    let id: number | undefined;
    let message = "Saved";

    const log = (a: string, d: string) =>
      addAudit(ctx.user.id, ctx.user.name, a, d);
    const finance = () => {
      ctx.allow("manageBilling");
      ctx.allow("viewFinancials");
    };
    const settingsWrite = () => {
      ctx.allow("manageBilling");
      ctx.allow("manageSettings");
    };

    const loadInvoice = async (
      value: unknown,
      options: { allowOrphaned?: boolean; forDelete?: boolean } = {},
    ) => {
      const found = await findInvoiceById(numberInput(value, "Invoice", 1));
      requireCondition(found, "Invoice not found.", 404);
      const inv = found.invoice;
      if (inv.clientId) {
        const clientRecord = await findClientById(inv.clientId);
        if (clientRecord) {
          requireCondition(
            ctx.p.viewAllClients || clientRecord.ownerId === ctx.user.id,
            "This client is outside your assigned book.",
            403,
          );
        } else {
          const canCleanOrphan =
            options.allowOrphaned === true &&
            (ctx.user.role === "Admin" ||
              ctx.p.manageBilling ||
              (options.forDelete === true && ctx.p.deleteFinance));
          requireCondition(canCleanOrphan, "Client not found.", 404);
        }
      } else if (
        inv.kind !== "Developer commission" &&
        !inv.developerId &&
        options.allowOrphaned === true &&
        (ctx.user.role === "Admin" ||
          ctx.p.manageBilling ||
          (options.forDelete === true && ctx.p.deleteFinance))
      ) {
        // Unlinked/orphaned client invoice (client deleted -> clientId: null): allow cleanup
      } else {
        requireCondition(
          ctx.p.viewAllClients,
          "Developer invoices are restricted to workspace administrators.",
          403,
        );
      }
      return inv;
    };

    const unlinkQuotes = async (invoiceId: number) => {
      const { quotations } = await listQuotations();
      const now = new Date().toISOString();
      for (const q of quotations) {
        if (q.invoiceId === invoiceId) {
          await updateQuotation(q.id, {
            invoiceId: null,
            invoiceNumber: "",
            status: q.status === "Invoiced" ? "Accepted" : q.status,
            updatedAt: now,
          });
        }
        if (q.commissionInvoiceId === invoiceId) {
          await updateQuotation(q.id, {
            commissionInvoiceId: null,
            updatedAt: now,
          });
          if (q.unitId) {
            await withSheetLock("tab:Units", async () => {
              const u = await findUnitById(q.unitId!);
              if (u && u.commissionStatus === "Invoiced") {
                await updateRowById("Units", String(u.id), {
                  commission_status: "Accrued",
                  updated_at: now,
                });
              }
            });
          }
        }
      }
    };

    if (action === "invoice.settings") {
      settingsWrite();
      const cfg = await getInvoiceSettings();
      if (p.preview === true) {
        const proposed = validateSettings({
          ...cfg,
          ...(p as Record<string, unknown>),
        });
        const sample = { ...cfg, ...proposed };
        return Response.json({
          ok: true,
          message: "Number preview",
          preview: previewNumbers(sample),
          data: await loadWorkspace(ctx.user.id),
        });
      }
      const v = validateSettings({ ...cfg, ...(p as Record<string, unknown>) });
      await saveInvoiceSettingsToSheet(v);
      await log(
        "Invoice settings saved",
        `Numbering ${v.prefix}${v.separator}year${v.separator}${"0".repeat(v.padding)}, next ${v.nextNumber}, template ${v.template}.`,
      );
      message = "Invoice numbering and template saved";
      id = 1;
    } else if (action === "invoice.save") {
      finance();
      const kind =
        p.kind === "Developer commission" ? "Developer commission" : "Client";
      const lines = parseLines(p.lines);
      const calc = lineTotals(lines);
      requireCondition(
        calc.total > 0,
        "The invoice total must be greater than zero.",
      );
      let clientId: number | null = null;
      let developerId: number | null = null;
      if (kind === "Client") {
        clientId = numberInput(p.clientId, "Client", 1);
        await ctx.client(clientId);
      } else {
        requireCondition(
          ctx.p.viewAllClients,
          "Developer invoices are restricted to workspace administrators.",
          403,
        );
        developerId = numberInput(p.developerId, "Developer", 1);
        const dev = await findDeveloperById(developerId);
        requireCondition(dev, "Choose a developer partner.");
      }
      const issueDate = dateInput(
        p.issueDate,
        "Issue date",
        new Date().toISOString(),
      );
      const dueDate = clean(p.dueDate, 40)
        ? dateInput(p.dueDate, "Due date")
        : null;
      requireCondition(
        !dueDate || Date.parse(dueDate) >= Date.parse(issueDate) - 86400000,
        "The due date cannot be before the issue date.",
      );
      const email = clean(p.billToEmail, 200).toLowerCase();
      requireCondition(
        !email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),
        "Enter a valid billing email.",
      );
      const gstin = clean(p.billToGstin, 15).toUpperCase();
      requireCondition(
        !gstin || /^[0-9A-Z]{15}$/.test(gstin),
        "GSTIN must be 15 characters.",
      );
      const billToName = clean(p.billToName, 160);
      requireCondition(billToName.length > 1, "Enter the bill-to name.");
      const status = p.status === "Draft" ? "Draft" : "Issued";
      const settings = await getInvoiceSettings();
      const now = new Date().toISOString();
      const values = {
        kind,
        clientId,
        developerId,
        billToName,
        billToAddress: clean(p.billToAddress, 400),
        billToGstin: gstin,
        billToEmail: email,
        issueDate,
        dueDate,
        notes: clean(p.notes, 2000),
        template: String(p.template || settings.template).slice(0, 30),
        discount: numberInput(p.discount ?? 0, "Discount", 0, 1000000000),
        roundOff: Math.max(
          -100,
          Math.min(100, Math.round(Number(p.roundOff) || 0)),
        ),
        poNumber: clean(p.poNumber, 60),
        placeOfSupply: clean(p.placeOfSupply, 80) || "",
        paymentTerms: clean(p.paymentTerms, 600),
        bankDetails: clean(p.bankDetails, 600),
        customFields: clean(p.customFields, 600),
        currency: clean(p.currency, 8) || "INR",
        sentAt: p.sentAt === true ? now : null,
        updatedAt: now,
      };
      const discount = values.discount;
      const roundOff = values.roundOff;
      requireCondition(
        discount <= calc.subtotal,
        "Discount cannot exceed the taxable value.",
      );
      const grandTotal = Math.max(
        0,
        calc.subtotal - discount + calc.taxTotal + roundOff,
      );
      requireCondition(
        grandTotal > 0,
        "The invoice total must be greater than zero.",
      );

      await withSheetLock("billing", async () => {
        invalidateSheetCache();
        if (p.number) {
          const requestedNumber = clean(p.number, 40).toUpperCase();
          requireCondition(
            /^[A-Z0-9\-\/_]{3,40}$/.test(requestedNumber),
            "Use letters, numbers, - / _ only (3–40 characters).",
          );
          const taken = await findInvoiceByNumber(requestedNumber);
          requireCondition(
            !taken || (p.id && taken.id === numberInput(p.id, "Invoice", 1)),
            "That invoice number is already in use.",
          );
        }

        if (p.id) {
          const inv = await loadInvoice(p.id);
          requireCondition(
            inv.status !== "Cancelled",
            "Cancelled invoices cannot be edited.",
          );
          requireCondition(
            grandTotal >= inv.amountPaid,
            `The new total cannot be lower than the ${inv.amountPaid.toLocaleString("en-IN")} already received.`,
          );
          requireCondition(
            status !== "Draft" || inv.amountPaid === 0,
            "An invoice with receipts cannot be moved back to draft.",
          );
          await updateInvoice(inv.id, {
            ...values,
            sentAt: p.sentAt === true ? now : inv.sentAt,
            status:
              status === "Draft"
                ? "Draft"
                : inv.status === "Draft"
                  ? "Issued"
                  : inv.status,
            subtotal: calc.subtotal,
            taxTotal: calc.taxTotal,
            total: grandTotal,
          });
          await writeItems(inv.id, lines);
          await recalcInvoice(inv.id);
          id = inv.id;
          message = `Invoice ${inv.number} updated`;
          await log("Invoice edited", `${inv.number} updated · total ${calc.total}.`);
        } else {
          const number = p.number
            ? clean(p.number, 40).toUpperCase()
            : await allocateInvoiceNumber(new Date(issueDate));
          const { invoice: created } = await createInvoice(
            {
              ...values,
              number,
              quotationId: null,
              agreementId: null,
              status,
              subtotal: calc.subtotal,
              taxTotal: calc.taxTotal,
              total: grandTotal,
              amountPaid: 0,
              demo: false,
              createdById: ctx.user.id,
            },
            [],
          );
          await writeItems(created.id, lines);
          id = created.id;
          message = `Invoice ${created.number} created`;
          await log("Invoice created", `${created.number} for ${billToName}.`);
        }
      });
    } else if (action === "invoice.fromQuotation") {
      finance();
      await withSheetLock("billing", async () => {
        invalidateSheetCache();
        const found = await findQuotationById(
          numberInput(p.quotationId, "Quotation", 1),
        );
        requireCondition(found, "Quotation not found.", 404);
        const q = found.quotation;
        const client = await ctx.client(q.clientId);
        requireCondition(
          ["Shared", "Accepted"].includes(q.status),
          "Only shared or accepted quotations can be invoiced.",
        );
        if (q.invoiceId) {
          const prev = await findInvoiceById(q.invoiceId);
          requireCondition(
            !prev || prev.invoice.status === "Cancelled",
            `Already invoiced as ${prev?.invoice.number}.`,
          );
        }
        const items = found.items;
        let billable = items.filter((i) =>
          ["Advisory", "Professional"].includes(i.category),
        );
        if (!billable.length) {
          billable = items.filter(
            (i) =>
              !["Property", "Statutory", "Lender", "Facility"].includes(
                i.category,
              ),
          );
        }
        requireCondition(
          billable.length,
          "This quotation has no billable service lines (advisory or professional fees).",
        );
        const number = await allocateInvoiceNumber(new Date());
        const now = new Date().toISOString();
        const { invoice: created } = await createInvoice(
          {
            number,
            kind: "Client",
            clientId: client.id,
            developerId: null,
            quotationId: q.id,
            agreementId: null,
            billToName: client.name,
            billToAddress: "",
            billToGstin: "",
            billToEmail: client.email,
            issueDate: now,
            dueDate: new Date(Date.now() + 15 * 86400000).toISOString(),
            status: "Issued",
            subtotal: 0,
            taxTotal: 0,
            total: 0,
            amountPaid: 0,
            notes: `Professional services as per quotation ${q.reference}. Statutory charges and property consideration are payable directly and are not part of this invoice.`,
            template: (await getInvoiceSettings()).template,
            discount: 0,
            roundOff: 0,
            poNumber: "",
            placeOfSupply: "",
            paymentTerms: "",
            bankDetails: "",
            customFields: "",
            currency: "INR",
            sentAt: null,
            demo: false,
            createdById: ctx.user.id,
          },
          [],
        );
        const calc = await writeItems(
          created.id,
          billable.map((i) => ({
            description: i.label,
            quantity: 1,
            rate: i.amount,
            gstBps: i.gstBps,
            quotationId: q.id,
          })),
        );
        await updateInvoice(created.id, {
          subtotal: calc.subtotal,
          taxTotal: calc.taxTotal,
          total: calc.total,
        });
        await updateQuotation(q.id, {
          status: "Invoiced",
          invoiceId: created.id,
          invoiceNumber: number,
          updatedAt: now,
        });
        id = created.id;
        message = `Invoice ${created.number} raised from ${q.reference}`;
        await log("Quotation invoiced", `${q.reference} → ${created.number}.`);
      });
    } else if (action === "invoice.commission") {
      finance();
      requireCondition(
        ctx.p.viewAllClients,
        "Commission invoices are restricted to workspace administrators.",
        403,
      );
      const developerId = numberInput(p.developerId, "Developer", 1);
      const dev = await findDeveloperById(developerId);
      requireCondition(dev, "Developer not found.", 404);
      const ids = Array.isArray(p.quotationIds)
        ? p.quotationIds
            .slice(0, 50)
            .map((v: unknown) => numberInput(v, "Booking", 1))
        : [];
      requireCondition(ids.length, "Select at least one booking to invoice.");

      await withSheetLock("billing", async () => {
        invalidateSheetCache();
        const [
          { quotations: allQuotes },
          propertyRows,
          agreementRows,
          unitRows,
          leadRows,
          { invoices: allInvoices },
        ] = await Promise.all([
          listQuotations(),
          listProperties(),
          listCommissionAgreements(),
          listUnits(),
          listLeads(),
          listInvoices(),
        ]);
        const idSet = new Set(ids);
        const lines = commissionLines({
          quotations: allQuotes,
          properties: propertyRows,
          agreements: agreementRows,
          invoices: allInvoices,
          units: unitRows,
          leads: leadRows,
        }).filter((l) => idSet.has(l.quote.id));
        requireCondition(
          lines.length === ids.length,
          "Every selected booking must be an accepted sale of this developer’s inventory.",
        );
        for (const l of lines) {
          requireCondition(
            l.developerId === developerId,
            `${l.quote.reference} belongs to a different developer.`,
          );
          requireCondition(
            l.agreement && l.status !== "Not eligible",
            `${l.quote.reference} is not eligible for commission (no active agreement covering its booking date).`,
          );
          requireCondition(
            l.status !== "Pending milestone",
            `${l.quote.reference} payout trigger (${l.agreement.payoutTrigger}) is not yet met (Pending milestone).`,
            409,
          );
          requireCondition(
            !l.quote.commissionInvoiceId &&
              !l.invoiceId &&
              l.status !== "Invoiced" &&
              l.status !== "Received",
            `${l.quote.reference} is already on a commission invoice.`,
            409,
          );
        }
        const terms = Math.max(
          ...lines.map((l) => l.agreement!.paymentTermsDays),
        );
        const totalTds = lines.reduce((n, l) => n + l.tds, 0);
        const totalNetReceivable = lines.reduce(
          (n, l) => n + l.netReceivable,
          0,
        );
        const tdsNote =
          totalTds > 0
            ? ` TDS u/s 194H: ₹${totalTds.toLocaleString("en-IN")} (Net receivable: ₹${totalNetReceivable.toLocaleString("en-IN")}).`
            : "";
        const number = await nextNumber("invoice");
        const now = new Date().toISOString();
        const { invoice: created } = await createInvoice(
          {
            number,
            kind: "Developer commission",
            clientId: null,
            developerId,
            quotationId: null,
            agreementId: lines[0].agreement!.id,
            billToName: dev.legalName || dev.name,
            billToAddress: dev.address,
            billToGstin: dev.gstin,
            billToEmail: dev.billingEmail || dev.email,
            issueDate: now,
            dueDate: new Date(Date.now() + terms * 86400000).toISOString(),
            status: "Issued",
            subtotal: 0,
            taxTotal: 0,
            total: 0,
            amountPaid: 0,
            notes: `Commission for ${lines.length} unit${lines.length === 1 ? "" : "s"} sold under the developer partner agreement (${lines[0].agreement!.payoutTrigger.toLowerCase()}).${tdsNote}`,
            template: (await getInvoiceSettings()).template,
            discount: 0,
            roundOff: 0,
            poNumber: "",
            placeOfSupply: "",
            paymentTerms: "",
            bankDetails: "",
            customFields: "",
            currency: "INR",
            sentAt: null,
            demo: false,
            createdById: ctx.user.id,
          },
          [],
        );
        const calc = await writeItems(
          created.id,
          lines.map((l) => {
            const ag = l.agreement!;
            const unitSuffix = l.unitNumber ? ` · Unit ${l.unitNumber}` : "";
            const tdsSuffix =
              l.tds > 0
                ? ` · TDS u/s 194H: ₹${l.tds.toLocaleString("en-IN")}`
                : "";
            const rateLabel =
              ag.commissionType === "Flat"
                ? `Flat commission`
                : `Commission ${(l.rateBps / 100).toFixed(2)}% of ${ag.basis.toLowerCase()}`;
            return {
              description: `${rateLabel} — ${l.property.projectName || l.property.name}${unitSuffix} (${l.quote.reference})${tdsSuffix}`,
              quantity: 1,
              rate: l.commission,
              gstBps: ag.gstBps,
              quotationId: l.quote.id,
            };
          }),
        );
        await updateInvoice(created.id, {
          subtotal: calc.subtotal,
          taxTotal: calc.taxTotal,
          total: calc.total,
        });
        for (const l of lines) {
          await updateQuotation(l.quote.id, {
            commissionInvoiceId: created.id,
            updatedAt: now,
          });
          if (l.unitId) {
            await withSheetLock("tab:Units", async () => {
              await updateRowById("Units", String(l.unitId), {
                commission_status: "Invoiced",
                commission_amount: l.commission,
                agreement_id: l.agreement!.id,
                updated_at: now,
              });
            });
          }
        }
        id = created.id;
        message = `Commission invoice ${created.number} raised to ${dev.name}`;
        await log(
          "Commission invoiced",
          `${created.number} · ${dev.name} · ${lines.length} bookings.`,
        );
      });
    } else if (action === "quotation.status") {
      ctx.allow("manageBilling");
      await withSheetLock("billing", async () => {
        invalidateSheetCache();
        const found = await findQuotationById(
          numberInput(p.id ?? p.quotationId, "Quotation", 1),
        );
        requireCondition(found, "Quotation not found.", 404);
        const quote = found.quotation;
        await ctx.client(quote.clientId);
        requireCondition(
          QUOTATION_STATUSES.includes(p.status),
          "Choose a valid quotation stage.",
        );
        const allowed: Record<string, string[]> = {
          Draft: ["Shared", "Accepted", "Expired", "Cancelled"],
          Shared: ["Accepted", "Expired", "Cancelled"],
          Accepted: ["Cancelled"],
          Invoiced: [],
          Expired: ["Draft"],
          Cancelled: ["Draft"],
        };
        requireCondition(
          p.status !== "Invoiced",
          "Use “Convert to invoice” to invoice a quotation.",
        );
        requireCondition(
          p.status === quote.status || allowed[quote.status]?.includes(p.status),
          "That quotation stage change is not available.",
        );

        const targetUnitId =
          quote.unitId ??
          (p.unitId !== undefined && p.unitId !== null && p.unitId !== ""
            ? numberInput(p.unitId, "Unit", 1)
            : null);

        if (p.status === "Accepted" && quote.status !== "Accepted" && targetUnitId) {
          const unit = await findUnitById(targetUnitId);
          requireCondition(unit, "Unit not found.", 404);
          const expectedLockVersion =
            p.expectedLockVersion !== undefined &&
            p.expectedLockVersion !== null &&
            p.expectedLockVersion !== ""
              ? numberInput(p.expectedLockVersion, "Lock version", 1)
              : undefined;

          if (unit.status === "Booked" && unit.quotationId === quote.id) {
            if (
              expectedLockVersion !== undefined &&
              unit.lockVersion !== expectedLockVersion
            ) {
              throw new UnitConflictError(
                `Unit lock version mismatch (expected ${expectedLockVersion}, found ${unit.lockVersion}).`,
              );
            }
          } else {
            const explicitLeadId =
              p.leadId !== undefined && p.leadId !== null && p.leadId !== ""
                ? numberInput(p.leadId, "Lead", 1)
                : undefined;
            const leadId =
              explicitLeadId ??
              (await listLeads()).find((l) => l.clientId === quote.clientId)
                ?.id;
            requireCondition(
              leadId,
              "Link a buyer lead to this client before accepting a unit-linked quotation.",
            );
            await bookUnitAtomic({
              unitId: targetUnitId,
              leadId,
              clientId: quote.clientId,
              quotationId: quote.id,
              agreementValue: quote.propertyValue || undefined,
              expectedLockVersion,
              actorId: ctx.user.id,
            });
          }
        }

        await updateQuotation(quote.id, {
          status: p.status,
          ...(targetUnitId && !quote.unitId ? { unitId: targetUnitId } : {}),
          invoiceNumber: quote.invoiceNumber,
          updatedAt: new Date().toISOString(),
        });
        id = quote.id;
        await log(
          "Quotation status updated",
          `${quote.reference} changed from ${quote.status} to ${p.status}.`,
        );
        message = `Quotation ${String(p.status).toLowerCase()}`;
      });
    } else if (action === "invoice.cancel") {
      finance();
      await withSheetLock("billing", async () => {
        invalidateSheetCache();
        const inv = await loadInvoice(p.id, { allowOrphaned: true });
        requireCondition(
          inv.amountPaid === 0,
          "Delete or reverse the receipts on this invoice before cancelling it.",
        );
        await updateInvoice(inv.id, {
          status: "Cancelled",
          updatedAt: new Date().toISOString(),
        });
        await unlinkQuotes(inv.id);
        id = inv.id;
        message = `Invoice ${inv.number} cancelled`;
        await log(
          "Invoice cancelled",
          `${inv.number} cancelled; linked bookings released for re-invoicing.`,
        );
      });
    } else if (action === "invoice.delete") {
      finance();
      ctx.allow("deleteFinance");
      await withSheetLock("billing", async () => {
        invalidateSheetCache();
        const inv = await loadInvoice(p.id, {
          allowOrphaned: true,
          forDelete: true,
        });
        const recs = await listReceiptsByInvoiceId(inv.id);
        requireCondition(
          recs.length === 0,
          "This invoice has receipts. Delete those receipts first, then delete the invoice.",
        );
        await unlinkQuotes(inv.id);
        await deleteInvoice(inv.id);
        message = `Invoice ${inv.number} deleted`;
        await log(
          "Invoice deleted",
          `${inv.number} (${inv.billToName}, total ${inv.total}) permanently deleted.`,
        );
      });
    } else if (action === "receipt.save") {
      finance();
      await withSheetLock("billing", async () => {
        invalidateSheetCache();
        const inv = await loadInvoice(p.invoiceId);
        requireCondition(
          !["Cancelled", "Draft"].includes(inv.status),
          "Receipts can only be recorded against issued invoices.",
        );
        const amount = numberInput(p.amount, "Amount received", 1, 2000000000);
        const tdsAmount = numberInput(p.tdsAmount ?? 0, "TDS", 0, 2000000000);
        requireCondition(
          RECEIPT_MODES.includes(p.mode),
          "Choose a payment mode.",
        );
        const receivedAt = dateInput(
          p.receivedAt,
          "Received date",
          new Date().toISOString(),
        );
        requireCondition(
          Date.parse(receivedAt) <= Date.now() + 86400000,
          "The received date cannot be in the future.",
        );
        const existingId = p.id ? numberInput(p.id, "Receipt", 1) : null;
        const others = (await listReceiptsByInvoiceId(inv.id)).filter(
          (r) => !existingId || r.id !== existingId,
        );
        const otherTotal = others.reduce(
          (n, r) => n + r.amount + r.tdsAmount,
          0,
        );
        const applied = otherTotal + amount + tdsAmount;
        requireCondition(
          applied <= inv.total,
          `This would exceed the invoice total. Outstanding balance is ₹${(inv.total - otherTotal).toLocaleString("en-IN")}.`,
        );

        const now = new Date().toISOString();
        let saved;
        if (existingId) {
          const existing = await findReceiptById(existingId);
          requireCondition(existing, "Receipt not found.", 404);
          const updatedRow = await withSheetLock("tab:Receipts", () =>
            updateRowById("Receipts", String(existing.id), {
              invoice_id: inv.id,
              amount,
              tds_amount: tdsAmount,
              received_at: receivedAt,
              mode: p.mode as string,
              reference: clean(p.reference, 120),
              notes: clean(p.notes, 1000),
              updated_at: now,
            }),
          );
          saved = updatedRow
            ? rowToReceipt(updatedRow)
            : {
                ...existing,
                invoiceId: inv.id,
                amount,
                tdsAmount,
                receivedAt,
                mode: p.mode as string,
                reference: clean(p.reference, 120),
                notes: clean(p.notes, 1000),
                updatedAt: now,
              };
          if (existing.invoiceId !== inv.id) {
            await recalcInvoice(existing.invoiceId);
          }
        } else {
          const number = await nextNumber("receipt", new Date(receivedAt));
          saved = await createReceipt({
            number,
            invoiceId: inv.id,
            amount,
            tdsAmount,
            receivedAt,
            mode: p.mode as string,
            reference: clean(p.reference, 120),
            notes: clean(p.notes, 1000),
            demo: false,
            createdById: ctx.user.id,
          });
        }
        await recalcInvoice(inv.id);
        id = saved.id;
        message = p.id
          ? `Receipt ${saved.number} updated`
          : `Receipt ${saved.number} recorded against ${inv.number}`;
        await log(
          p.id ? "Receipt edited" : "Receipt recorded",
          `${saved.number} · ${amount} (+TDS ${tdsAmount}) on ${inv.number}.`,
        );
      });
    } else if (action === "receipt.delete") {
      finance();
      ctx.allow("deleteFinance");
      await withSheetLock("billing", async () => {
        invalidateSheetCache();
        const rec = await findReceiptById(numberInput(p.id, "Receipt", 1));
        requireCondition(rec, "Receipt not found.", 404);
        await loadInvoice(rec.invoiceId);
        await deleteReceipt(rec.id);
        await recalcInvoice(rec.invoiceId);
        message = `Receipt ${rec.number} deleted`;
        await log(
          "Receipt deleted",
          `${rec.number} (${rec.amount}) removed; invoice balance recalculated.`,
        );
      });
    } else {
      throw new Error("Unknown finance action");
    }

    return Response.json({
      ok: true,
      id,
      message,
      data: await loadWorkspace(ctx.user.id),
    });
  } catch (error) {
    if (isSheetQuotaError(error)) {
      return Response.json(
        { error: SHEET_QUOTA_ERROR_MESSAGE },
        { status: 429 },
      );
    }
    if (error instanceof UnitStoreError) {
      return Response.json({ error: error.message }, { status: error.status });
    }
    return financeFailure(error);
  }
  });
}
