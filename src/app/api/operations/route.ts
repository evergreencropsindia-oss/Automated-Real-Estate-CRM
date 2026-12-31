import { nextOwner } from "@/lib/business";
import { DEAL_CHECKLIST } from "@/lib/deal-task";
import { type CommissionSlab } from "@/lib/finance-model";
import {
  clean,
  financeContext,
  financeFailure,
  guardOrigin,
  numberInput,
  requireCondition,
} from "@/lib/finance-service";
import { COLORS } from "@/lib/model";
import {
  AGREEMENT_BASES,
  COMMISSION_TYPES,
  MAHARASHTRA_LOCATIONS,
  MANDATE_TYPES,
  PAYOUT_TRIGGERS,
  QUOTATION_STATUSES,
  TASK_CATEGORIES,
  TASK_STATUSES,
  VERTICALS,
} from "@/lib/operations-model";
import { bulkCreateUnits, createUnit, deleteUnit, moveUnit, refreshLeadFollowup, scheduleLeadFollowup, setCommissionStatus, updateUnitDetails } from "@/lib/deal-store";
import { mergePhones, normalizeName } from "@/lib/rera-import";
import { finishReraImport, importReraChunk, MAX_CHUNK_ROWS } from "@/lib/rera-import-store";
import { dispatchDailyWorksheet } from "@/lib/operations-store";
import { buildQuotation } from "@/lib/quotation";
import { fetchConfiguredFeed, sampleProjects, upsertProjects } from "@/lib/rera";
import {
  addAudit,
  createCommissionAgreement,
  createDeveloper,
  createQuotation,
  createTask,
  deleteCommissionAgreement,
  deleteCommissionAgreementsByDeveloperId,
  deleteDeveloper,
  deletePropertyPhoto,
  deleteQuotation,
  deleteTask,
  findCommissionAgreementById,
  findDealTaskById,
  findDeveloperById,
  findInvoiceById,
  findLenderById,
  findLoanProfileByClientId,
  findMemberById,
  findPropertyById,
  findPropertyPhotoById,
  findQuotationById,
  findTaskById,
  listCommissionAgreements,
  listInvoices,
  listProperties,
  listPropertyPhotos,
  listReraProjects,
  nextNumericId,
  updateCommissionAgreement,
  updateDealTask,
  updateDeveloper,
  updateMember,
  updateProperty,
  updatePropertyPhoto,
  updateQuotation,
  updateTask,
  upsertIntegration,
  upsertPartnerProfile,
} from "@/lib/sheets-store";
import {
  appendRows,
  batchUpdateRowsByKey,
  getRows,
  invalidateSheetCache,
  updateRowById,
  updateRowsByIds,
  isSheetQuotaError,
  SHEET_QUOTA_ERROR_MESSAGE,
  withSheetLock,
  withSheetRequestCache,
} from "@/lib/sheets-db";
import { nextDealCode, nextTaskCode } from "@/lib/task-code";
import { loadWorkspace } from "@/lib/workspace";
import { NextRequest } from "next/server";

/** Keep Leads.next_followup_at in step when a lead-linked task changes. */
async function refreshFollowupForTask(taskId: number) {
  const row = (await getRows("Tasks")).find((t) => Number(t.id) === taskId);
  const leadId = row && row.related_type === "lead" ? Number(row.related_id) : 0;
  if (leadId) await refreshLeadFollowup(leadId);
}

export async function POST(req: NextRequest) {
  return withSheetRequestCache(async () => {
    try {
    guardOrigin(req);
    const ctx = await financeContext(req);
    const { action, payload: p = {} } = await req.json();
    let id: number | undefined;
    let message = "Changes saved";
    const log = (actionName: string, detail: string) =>
      addAudit(ctx.user.id, ctx.user.name, actionName, detail);

    if (action === "developer.save") {
      requireCondition(
        ctx.p.managePartnerProfile ||
          ctx.p.manageCommission ||
          ctx.p.manageInventory,
        "Your role cannot manage developer partners.",
        403,
      );
      const name = clean(p.name, 120);
      requireCondition(name.length > 1, "Enter the developer’s name.");
      const email = clean(p.email, 200).toLowerCase();
      requireCondition(
        !email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),
        "Enter a valid contact email.",
      );
      const billingEmail = clean(p.billingEmail, 200).toLowerCase();
      requireCondition(
        !billingEmail || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(billingEmail),
        "Enter a valid billing email.",
      );
      const gstin = clean(p.gstin, 15).toUpperCase();
      requireCondition(
        !gstin || /^[0-9A-Z]{15}$/.test(gstin),
        "GSTIN must be 15 characters.",
      );
      const pan = clean(p.pan, 10).toUpperCase();
      requireCondition(
        !pan || /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan),
        "Enter a valid 10-character PAN.",
      );
      const pincode = clean(p.pincode, 6);
      requireCondition(
        !pincode || /^[1-9]\d{5}$/.test(pincode),
        "Pincode must be 6 digits.",
      );
      const values = {
        name,
        legalName: clean(p.legalName, 150),
        reraNumbers: clean(p.reraNumbers, 300),
        contactName: clean(p.contactName, 100),
        phone: clean(p.phone, 30),
        email,
        billingEmail,
        gstin,
        pan,
        address: clean(p.address, 400),
        website: clean(p.website, 200),
        city: clean(p.city, 100),
        district: clean(p.district, 100),
        pincode,
        notes: clean(p.notes, 1500),
        active: p.active !== false,
      };
      if (p.id) {
        const dev = await findDeveloperById(numberInput(p.id, "Developer", 1));
        requireCondition(dev, "Developer not found.", 404);
        await updateDeveloper(dev.id, values);
        id = dev.id;
      } else {
        const dev = await createDeveloper({
          ...values,
          color: clean(p.color, 20) || "sage",
          partnerSince: new Date().toISOString(),
        });
        id = dev.id;
      }
      await log("Developer partner saved", `${name} partner profile saved.`);
      message = p.id ? "Developer partner updated" : "Developer partner added";
    } else if (action === "developer.delete") {
      requireCondition(
        ctx.p.managePartnerProfile ||
          ctx.p.manageCommission ||
          ctx.p.manageInventory,
        "Your role cannot delete developer partners.",
        403,
      );
      const devId = numberInput(p.id, "Developer", 1);
      const dev = await findDeveloperById(devId);
      requireCondition(dev, "Developer not found.", 404);
      const linkedProps = (await listProperties()).filter(
        (pr) => pr.developerId === devId,
      );
      requireCondition(
        linkedProps.length === 0,
        `Cannot delete ${dev.name} because ${linkedProps.length} property listing(s) are linked to it. Unlink them first.`,
        400,
      );
      const activeInvoices = (await listInvoices()).invoices.filter(
        (inv) => inv.developerId === devId && inv.status !== "Cancelled",
      );
      requireCondition(
        activeInvoices.length === 0,
        `Cannot delete ${dev.name} because active commission invoice(s) exist for this developer.`,
        400,
      );
      await deleteCommissionAgreementsByDeveloperId(devId);
      await deleteDeveloper(devId);
      await log("Developer deleted", `Developer partner ${dev.name} deleted.`);
      id = devId;
      message = "Developer partner deleted";
    } else if (action === "agreement.save") {
      ctx.allow("manageCommission");
      const developerId = numberInput(p.developerId, "Developer", 1);
      const developer = await findDeveloperById(developerId);
      requireCondition(developer, "Choose a developer partner.");

      const mandateType =
        p.mandateType === undefined || p.mandateType === "" || p.mandateType === null
          ? "Open"
          : clean(p.mandateType, 40);
      requireCondition(
        (MANDATE_TYPES as readonly string[]).includes(mandateType),
        "Choose a valid mandate type.",
      );

      const commissionType =
        p.commissionType === undefined || p.commissionType === "" || p.commissionType === null
          ? "Percentage"
          : clean(p.commissionType, 40);
      requireCondition(
        (COMMISSION_TYPES as readonly string[]).includes(commissionType),
        "Choose a valid commission type.",
      );

      let rateBps = 0;
      let flatAmount = 0;
      let slabsJson = "";

      if (commissionType === "Percentage") {
        rateBps = numberInput(p.rateBps, "Commission rate", 1, 2000);
      } else if (commissionType === "Flat") {
        flatAmount = numberInput(
          p.flatAmount,
          "Flat commission amount",
          1,
          1_000_000_000,
        );
        rateBps =
          p.rateBps !== undefined && p.rateBps !== "" && p.rateBps !== null
            ? numberInput(p.rateBps, "Commission rate", 0, 2000)
            : 0;
      } else {
        const rawSlabsSource = p.slabsJson ?? p.slabs;
        let parsedSlabs: unknown;
        if (Array.isArray(rawSlabsSource)) {
          parsedSlabs = rawSlabsSource;
        } else {
          const rawStr = typeof rawSlabsSource === "string" ? rawSlabsSource.trim() : "";
          requireCondition(rawStr.length > 0, "Add at least one commission slab tier.");
          try {
            parsedSlabs = JSON.parse(rawStr);
          } catch {
            requireCondition(false, "Commission slabs must be a valid JSON array.");
          }
        }
        requireCondition(
          Array.isArray(parsedSlabs) && parsedSlabs.length > 0,
          "Add at least one commission slab tier.",
        );
        const normalizedSlabs: CommissionSlab[] = (
          parsedSlabs as Array<Record<string, unknown>>
        ).map((tier, idx) => {
          requireCondition(
            tier && typeof tier === "object",
            `Slab tier ${idx + 1} is invalid.`,
          );
          const minUnits = Number(tier.minUnits);
          requireCondition(
            Number.isInteger(minUnits) && minUnits >= 1,
            `Slab tier ${idx + 1}: minUnits must be an integer >= 1.`,
          );
          const rawMax = tier.maxUnits;
          let maxUnits: number | null = null;
          if (rawMax !== null && rawMax !== undefined && rawMax !== "") {
            const parsedMax = Number(rawMax);
            requireCondition(
              Number.isInteger(parsedMax) && parsedMax >= minUnits,
              `Slab tier ${idx + 1}: maxUnits must be null or >= minUnits.`,
            );
            maxUnits = parsedMax;
          }
          const tierRate = Number(tier.rateBps);
          requireCondition(
            Number.isInteger(tierRate) && tierRate >= 1 && tierRate <= 2000,
            `Slab tier ${idx + 1}: rateBps must be between 1 and 2000.`,
          );
          return { minUnits, maxUnits, rateBps: tierRate };
        });

        normalizedSlabs.sort((a, b) => a.minUnits - b.minUnits);
        for (let i = 1; i < normalizedSlabs.length; i++) {
          const prev = normalizedSlabs[i - 1];
          const next = normalizedSlabs[i];
          requireCondition(
            prev.maxUnits !== null && next.minUnits === prev.maxUnits + 1,
            `Slab tiers must be contiguous and non-overlapping (tier ${i + 1} must start at ${prev.maxUnits !== null ? prev.maxUnits + 1 : "after a bounded tier"}).`,
          );
        }
        slabsJson = JSON.stringify(normalizedSlabs);
        rateBps =
          p.rateBps !== undefined &&
          p.rateBps !== "" &&
          p.rateBps !== null &&
          Number(p.rateBps) > 0
            ? numberInput(p.rateBps, "Commission rate", 1, 2000)
            : normalizedSlabs[0].rateBps;
      }

      const gstBps = numberInput(p.gstBps ?? 1800, "GST rate", 0, 2800);
      const tdsBps = numberInput(p.tdsBps ?? 0, "TDS rate", 0, 2000);
      const expiryAlertDays =
        p.expiryAlertDays === undefined ||
        p.expiryAlertDays === "" ||
        p.expiryAlertDays === null
          ? 30
          : numberInput(p.expiryAlertDays, "Expiry alert days", 1, 365);
      const documentRef = clean(p.documentRef, 400);

      requireCondition(
        AGREEMENT_BASES.includes(p.basis),
        "Choose the commission basis.",
      );
      requireCondition(
        PAYOUT_TRIGGERS.includes(p.payoutTrigger),
        "Choose when commission becomes payable.",
      );
      const paymentTermsDays = numberInput(
        p.paymentTermsDays ?? 30,
        "Payment terms",
        0,
        180,
      );
      const effectiveFrom = new Date(
        `${clean(p.effectiveFrom, 10) || new Date().toISOString().slice(0, 10)}T00:00:00Z`,
      );
      requireCondition(
        Number.isFinite(+effectiveFrom),
        "Enter a valid start date.",
      );
      const validTo = clean(p.validTo, 10)
        ? new Date(`${clean(p.validTo, 10)}T23:59:59Z`)
        : null;
      requireCondition(
        !validTo || (Number.isFinite(+validTo) && +validTo > +effectiveFrom),
        "The end date must be after the start date.",
      );
      const developerProject = clean(p.developerProject, 160);
      const status = p.status === "Paused" ? "Paused" : "Active";
      const supersede = p.supersede === true;
      let clash: { id: number } | undefined;
      if (status === "Active") {
        const peers = (await listCommissionAgreements()).filter(
          (a) =>
            a.developerId === developerId &&
            a.status === "Active" &&
            a.developerProject === developerProject,
        );
        clash = peers.find(
          (a) =>
            a.id !== Number(p.id || 0) &&
            Date.parse(a.effectiveFrom) <= (validTo ? +validTo : Infinity) &&
            (!a.validTo || Date.parse(a.validTo) >= +effectiveFrom),
        );
        requireCondition(
          !clash || supersede,
          `An active agreement already covers ${developerProject || "all projects"} for these dates. Tick “replace the existing agreement”, pause it, or choose different validity dates.`,
        );
      }
      const values = {
        developerId,
        memberId: null,
        developerProject,
        rateBps,
        feeBps: 0,
        gstBps,
        basis: p.basis as string,
        payoutTrigger: p.payoutTrigger as string,
        paymentTermsDays,
        effectiveFrom: effectiveFrom.toISOString(),
        validTo: validTo ? validTo.toISOString() : null,
        terms: clean(p.terms, 3000),
        notes: clean(p.notes, 1000),
        status,
        mandateType,
        commissionType,
        flatAmount,
        slabsJson,
        tdsBps,
        documentRef,
        expiryAlertDays,
        updatedAt: new Date().toISOString(),
      };
      if (p.id) {
        const agreement = await findCommissionAgreementById(
          numberInput(p.id, "Agreement", 1),
        );
        requireCondition(agreement, "Agreement not found.", 404);
        await updateCommissionAgreement(agreement.id, values);
        id = agreement.id;
      } else {
        const agreement = await createCommissionAgreement(values);
        id = agreement.id;
      }
      if (clash && supersede) {
        await updateCommissionAgreement(clash.id, {
          status: "Paused",
          notes: "Superseded by a newer agreement.",
          updatedAt: new Date().toISOString(),
        });
      }
      const rateSummary =
        commissionType === "Flat"
          ? `Flat ₹${flatAmount.toLocaleString("en-IN")}`
          : commissionType === "Slab"
            ? `Slab (${(rateBps / 100).toFixed(2)}% base)`
            : `${(rateBps / 100).toFixed(2)}%`;
      await log(
        "Developer agreement saved",
        `${developer.name} · ${developerProject || "all projects"} · ${mandateType} · ${rateSummary} of ${values.basis.toLowerCase()} · ${values.payoutTrigger}.`,
      );
      await updateRowById("CommissionAgreements", String(id), {
        agreement_ref: clean(p.agreementRef, 80),
        renewal_notice_days: p.renewalNoticeDays === undefined || p.renewalNoticeDays === "" ? expiryAlertDays : numberInput(p.renewalNoticeDays, "Renewal notice", 0, 365),
        exclusive: p.exclusive === true ? "true" : "false",
        document_url: /^https:\/\//.test(clean(p.documentUrl, 300)) ? clean(p.documentUrl, 300) : "",
      });
      message = "Agreement terms saved";
    } else if (action === "agreement.status") {
      ctx.allow("manageCommission");
      const agreement = await findCommissionAgreementById(
        numberInput(p.id, "Agreement", 1),
      );
      requireCondition(agreement, "Agreement not found.", 404);
      const status = p.status === "Active" ? "Active" : "Paused";
      if (status === "Active") {
        const peers = (await listCommissionAgreements()).filter(
          (a) =>
            a.developerId === agreement.developerId &&
            a.status === "Active" &&
            a.developerProject === agreement.developerProject,
        );
        requireCondition(
          !peers.some(
            (a) =>
              a.id !== agreement.id &&
              (!a.validTo ||
                !agreement.validTo ||
                Date.parse(a.validTo) >= Date.parse(agreement.effectiveFrom)),
          ),
          "Another active agreement covers the same scope. Pause it first.",
        );
      }
      await updateCommissionAgreement(agreement.id, {
        status,
        updatedAt: new Date().toISOString(),
      });
      await log(
        "Developer agreement status",
        `Agreement #${agreement.id} is now ${status}.`,
      );
      message = `Agreement ${status.toLowerCase()}`;
    } else if (action === "agreement.delete") {
      ctx.allow("manageCommission");
      const agreement = await findCommissionAgreementById(
        numberInput(p.id, "Agreement", 1),
      );
      requireCondition(agreement, "Agreement not found.", 404);
      await deleteCommissionAgreement(agreement.id);
      await log(
        "Developer agreement deleted",
        `Agreement #${agreement.id} deleted.`,
      );
      id = agreement.id;
      message = "Agreement deleted";
    } else if (action === "property.link") {
      requireCondition(
        ctx.p.managePartnerProfile || ctx.p.manageInventory,
        "Your role cannot change project inventory.",
        403,
      );
      const property = await findPropertyById(
        numberInput(p.propertyId, "Property", 1),
      );
      requireCondition(property, "Property not found.", 404);
      const developerId = p.developerId
        ? numberInput(p.developerId, "Developer", 1)
        : null;
      if (developerId) {
        const dev = await findDeveloperById(developerId);
        requireCondition(dev, "Developer not found.", 404);
      }
      await updateProperty(property.id, {
        developerId,
        projectName:
          clean(p.projectName, 160) || property.projectName || property.name,
        phase: clean(p.phase, 60),
        reraNumber: clean(p.reraNumber, 60),
      });
      await log(
        "Inventory linked",
        `${property.name} ${developerId ? "linked to developer partner" : "unlinked from developer"}.`,
      );
      message = developerId
        ? "Inventory linked to developer"
        : "Inventory unlinked";
    } else if (action === "partner.save") {
      ctx.allow("managePartnerProfile");
      const memberId =
        p.id && ctx.p.viewAllClients
          ? numberInput(p.id, "Partner", 1)
          : ctx.user.id;
      const partner = await findMemberById(memberId);
      requireCondition(partner, "Partner account not found.", 404);
      const firmName = clean(p.firmName, 120);
      requireCondition(
        firmName.length > 1,
        "Enter your firm or partner name.",
      );
      const gstin = clean(p.gstin, 30).toUpperCase();
      requireCondition(
        !gstin || /^[0-9A-Z]{15}$/.test(gstin),
        "Enter a valid 15-character GSTIN or leave it blank.",
      );
      const values = {
        firmName,
        partnerType: clean(p.partnerType, 80) || "Channel Partner",
        gstin,
        region: clean(p.region, 100),
        districts: clean(p.districts, 300),
        verticals: clean(p.verticals, 200) || "Real estate",
        commissionBps: numberInput(
          p.commissionBps,
          "Commission basis points",
          0,
          5000,
        ),
        about: clean(p.about, 1200),
        status: "Active",
      };
      const saved = await upsertPartnerProfile(memberId, values);
      id = saved.id;
      await log(
        "Partner profile updated",
        `${firmName} profile saved; ${values.commissionBps / 100}% indicative commission.`,
      );
      message = "Partner profile saved";
    } else if (action === "member.whatsapp") {
      const targetId = p.id
        ? numberInput(p.id, "Team member", 1)
        : ctx.user.id;
      if (targetId !== ctx.user.id) {
        requireCondition(
          ctx.user.role === "Admin",
          "Only administrators can update another team member’s WhatsApp preferences.",
          403,
        );
      }
      const target = await findMemberById(targetId);
      requireCondition(target, "Team member not found.", 404);
      const phone = clean(p.personalWhatsapp, 30).replace(/[^+\d]/g, "");
      const optIn = p.worksheetOptIn === true;
      requireCondition(
        optIn ? /^\+?\d{8,16}$/.test(phone) : !phone || /^\+?\d{8,16}$/.test(phone),
        "Enter a valid WhatsApp number with country code.",
      );
      await updateMember(targetId, {
        personalWhatsapp: phone,
        worksheetOptIn: optIn,
      });
      await log(
        "Worksheet delivery preference saved",
        `${ctx.user.name} updated daily worksheet WhatsApp preferences for ${target.name}.`,
      );
      message = "Worksheet delivery preferences saved";
    } else if (action === "quotation.create") {
      ctx.allow("manageBilling");
      ctx.allow("viewFinancials");
      const client = await ctx.client(numberInput(p.clientId, "Client", 1));
      const vertical = VERTICALS.includes(p.vertical)
        ? p.vertical
        : "Real estate";
      const property = p.propertyId
        ? (await findPropertyById(numberInput(p.propertyId, "Property", 1))) ??
          undefined
        : undefined;
      const lender = p.lenderId
        ? (await findLenderById(numberInput(p.lenderId, "Lender", 1))) ??
          undefined
        : undefined;
      const profile =
        (await findLoanProfileByClientId(client.id)) ?? undefined;
      requireCondition(
        property || profile?.propertyValue,
        "Select a property or save a financing intake with a property value.",
      );
      const calc = buildQuotation({
        vertical,
        property,
        lender,
        profile,
        state: clean(p.state, 60) || "Maharashtra",
        loanAmount:
          Math.round(Number(p.loanAmount || 0) * 100000) ||
          profile?.requestedAmount,
        advisoryFeeBps: numberInput(
          p.advisoryFeeBps,
          "Advisory fee basis points",
          0,
          500,
        ),
        legalFee: numberInput(p.legalFee, "Legal fee", 0, 1000000),
        valuationFee: numberInput(p.valuationFee, "Valuation fee", 0, 1000000),
        includeBrokerage: p.includeBrokerage !== false,
      });
      const reference = `EST-Q-${Date.now().toString(36).toUpperCase().slice(-7)}`;
      const { quotation: quote } = await createQuotation(
        {
          reference,
          clientId: client.id,
          propertyId: property?.id ?? null,
          lenderId: lender?.id ?? null,
          vertical,
          status: "Draft",
          propertyValue: calc.propertyValue,
          loanAmount: calc.loanAmount,
          subtotal: calc.subtotal,
          taxTotal: calc.taxTotal,
          grandTotal: calc.grandTotal,
          cashRequirement: calc.cashRequirement,
          invoiceNumber: "",
          invoiceId: null,
          commissionInvoiceId: null,
          note: clean(p.note, 2000),
          validUntil: new Date(Date.now() + 14 * 86400000).toISOString(),
          createdById: ctx.user.id,
        },
        calc.lines,
      );
      id = quote.id;
      await log(
        "Quotation created",
        `${reference} for ${client.name} · ${calc.lines.length} estimated expense lines.`,
      );
      message = `Quotation created with ${calc.lines.length} cost lines`;
    } else if (action === "quotation.status") {
      ctx.allow("manageBilling");
      const found = await findQuotationById(
        numberInput(p.id, "Quotation", 1),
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
      await updateQuotation(quote.id, {
        status: p.status,
        invoiceNumber: quote.invoiceNumber,
        updatedAt: new Date().toISOString(),
      });
      await log(
        "Quotation status updated",
        `${quote.reference} changed from ${quote.status} to ${p.status}.`,
      );
      message = `Quotation ${p.status.toLowerCase()}`;
    } else if (action === "quotation.delete") {
      ctx.allow("manageBilling");
      const found = await findQuotationById(
        numberInput(p.id, "Quotation", 1),
      );
      requireCondition(found, "Quotation not found.", 404);
      const quote = found.quotation;
      await ctx.client(quote.clientId);
      if (quote.invoiceId) {
        const inv = await findInvoiceById(quote.invoiceId);
        requireCondition(
          !inv || inv.invoice.status === "Cancelled",
          `Cannot delete quotation ${quote.reference} because it is linked to active invoice ${inv?.invoice.number || quote.invoiceId}. Cancel or delete the invoice first.`,
        );
      }
      if (quote.commissionInvoiceId) {
        const cinv = await findInvoiceById(quote.commissionInvoiceId);
        requireCondition(
          !cinv || cinv.invoice.status === "Cancelled",
          `Cannot delete quotation ${quote.reference} because it is linked to commission invoice ${cinv?.invoice.number || quote.commissionInvoiceId}. Cancel or delete the invoice first.`,
        );
      }
      await deleteQuotation(quote.id);
      await log("Quotation deleted", `${quote.reference} deleted.`);
      id = quote.id;
      message = "Quotation deleted";
    } else if (action === "deal.status") {
      ctx.allow("manageTasks");
      const deal = await findDealTaskById(numberInput(p.id, "Deal task", 1));
      requireCondition(deal, "Deal task not found.", 404);
      if (deal.clientId) await ctx.client(deal.clientId);
      else
        requireCondition(
          ctx.p.viewAllClients || deal.assigneeId === ctx.user.id,
          "This deal is outside your scope.",
          403,
        );
      requireCondition(
        ["Open", "In progress", "Closed"].includes(p.status),
        "Choose a valid deal status.",
      );
      await updateDealTask(deal.id, {
        status: p.status as string,
        stage: p.stage ? clean(p.stage, 40) : deal.stage,
        updatedAt: new Date().toISOString(),
      });
      await log("Deal task updated", `${deal.code} → ${p.status}.`);
      message = `${deal.code} updated`;
    } else if (action === "photo.remove") {
      requireCondition(
        ctx.p.manageInventory || ctx.p.managePartnerProfile,
        "Your role cannot remove property photos.",
        403,
      );
      const photo = await findPropertyPhotoById(numberInput(p.id, "Photo", 1));
      requireCondition(photo, "Photo not found.", 404);
      await deletePropertyPhoto(photo.id);
      if (photo.isCover) {
        const remaining = (await listPropertyPhotos())
          .filter((x) => x.propertyId === photo.propertyId)
          .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
        const next = remaining[0];
        if (next) {
          await updatePropertyPhoto(next.id, { isCover: true });
          await updateProperty(photo.propertyId, {
            image: `/api/photos?id=${next.id}`,
          });
        }
      }
      await log(
        "Property photo removed",
        `${photo.name} removed from property #${photo.propertyId}.`,
      );
      message = "Photo removed";
    } else if (action === "photo.cover") {
      requireCondition(
        ctx.p.manageInventory || ctx.p.managePartnerProfile,
        "Your role cannot change property photos.",
        403,
      );
      const photo = await findPropertyPhotoById(numberInput(p.id, "Photo", 1));
      requireCondition(photo, "Photo not found.", 404);
      const siblings = (await listPropertyPhotos()).filter(
        (x) => x.propertyId === photo.propertyId,
      );
      for (const s of siblings) {
        if (s.isCover && s.id !== photo.id) {
          await updatePropertyPhoto(s.id, { isCover: false });
        }
      }
      await updatePropertyPhoto(photo.id, { isCover: true });
      await updateProperty(photo.propertyId, {
        image: `/api/photos?id=${photo.id}`,
      });
      await log(
        "Cover photo changed",
        `Photo #${photo.id} set as cover for property #${photo.propertyId}.`,
      );
      message = "Cover photo updated";
    } else if (action === "task.create") {
      ctx.allow("manageTasks");
      const title = clean(p.title, 180);
      requireCondition(title.length > 2, "Enter a task title.");
      requireCondition(
        TASK_CATEGORIES.includes(p.category),
        "Choose a task category.",
      );
      const assigneeId = p.assigneeId
        ? numberInput(p.assigneeId, "Assignee", 1)
        : ctx.user.id;
      const assignee = await findMemberById(assigneeId);
      requireCondition(assignee && assignee.active, "Choose an active assignee.");
      const clientId = p.clientId ? numberInput(p.clientId, "Client", 1) : null;
      if (clientId) await ctx.client(clientId);
      const dueAt = clean(p.dueAt, 40)
        ? new Date(clean(p.dueAt, 40)).toISOString()
        : null;
      const task = await withSheetLock("op:task.create", async () => {
        invalidateSheetCache("Tasks");
        const code = await nextTaskCode();
        return createTask({
          code,
          title,
          category: p.category,
          priority: ["High", "Normal", "Low"].includes(p.priority)
            ? p.priority
            : "Normal",
          status: "Pending",
          assigneeId,
          clientId,
          relatedType: "Manual",
          dueAt,
          note: clean(p.note, 2000),
          completedAt: null,
          createdById: ctx.user.id,
        });
      });
      id = task.id;
      await log("Task created", `${title} assigned to ${assignee.name}.`);
      message = "Pending task added";
    } else if (action === "task.status") {
      ctx.allow("manageTasks");
      const task = await findTaskById(numberInput(p.id, "Task", 1));
      requireCondition(task, "Task not found.", 404);
      if (task.clientId) await ctx.client(task.clientId);
      else
        requireCondition(
          ctx.p.viewAllClients || task.assigneeId === ctx.user.id,
          "This task is outside your scope.",
          403,
        );
      requireCondition(
        TASK_STATUSES.includes(p.status),
        "Choose a valid task status.",
      );
      await updateTask(task.id, {
        status: p.status,
        completedAt:
          p.status === "Completed" ? new Date().toISOString() : null,
      });
      if (task.relatedType === "lead" || task.relatedType === "Manual") await refreshFollowupForTask(task.id);
      message = `Task ${p.status.toLowerCase()}`;
    } else if (action === "task.snooze") {
      ctx.allow("manageTasks");
      const task = await findTaskById(numberInput(p.id, "Task", 1));
      requireCondition(task, "Task not found.", 404);
      if (task.clientId) await ctx.client(task.clientId);
      else
        requireCondition(
          ctx.p.viewAllClients || task.assigneeId === ctx.user.id,
          "This task is outside your scope.",
          403,
        );
      const date = new Date(clean(p.dueAt, 40));
      requireCondition(
        Number.isFinite(+date) && +date > Date.now(),
        "Choose a future date.",
      );
      await updateTask(task.id, { dueAt: date.toISOString() });
      await refreshFollowupForTask(task.id);
      message = "Task due date updated";
    } else if (action === "task.delete") {
      ctx.allow("manageTasks");
      const task = await findTaskById(numberInput(p.id, "Task", 1));
      requireCondition(task, "Task not found.", 404);
      if (task.clientId) await ctx.client(task.clientId);
      else
        requireCondition(
          ctx.p.viewAllClients || task.assigneeId === ctx.user.id,
          "This task is outside your scope.",
          403,
        );
      await deleteTask(task.id);
      await log("Task deleted", `${task.code} (${task.title}) deleted.`);
      id = task.id;
      message = "Task deleted";
    } else if (
      action === "worksheet.generate" ||
      action === "worksheet.dispatch"
    ) {
      ctx.allow(
        action === "worksheet.dispatch" ? "sendWorksheet" : "manageTasks",
      );
      const res = await dispatchDailyWorksheet(
        ctx.user,
        action === "worksheet.dispatch" ? "dispatch" : "generate",
      );
      id = res.id;
      message =
        action === "worksheet.dispatch"
          ? `Daily worksheet dispatched: ${res.sent} sent, ${res.drafts} saved as drafts${res.failed ? `, ${res.failed} failed` : ""}`
          : `${res.teamCount} personalized worksheets generated as drafts`;
    } else if (action === "rera.refresh") {
      ctx.allow("manageRera");
      const location = clean(p.location, 80) || "All Maharashtra";
      requireCondition(
        MAHARASHTRA_LOCATIONS.includes(location as never),
        "Choose a Maharashtra location.",
      );
      requireCondition(
        process.env.RERA_FEED_URL,
        "No RERA_FEED_URL is configured. Add a normalized registry feed in server environment, or use the illustrative sample feed.",
        400,
      );
      let records;
      try {
        records = await fetchConfiguredFeed(location);
      } catch (e) {
        requireCondition(
          false,
          e instanceof Error
            ? e.message
            : "Could not refresh the registry feed.",
          400,
        );
      }
      const result = await upsertProjects(records);
      await log(
        "RERA feed refreshed",
        `${location}: ${result.received} normalized project rows received.`,
      );
      message = `${result.received} registered projects received for ${location}`;
    } else if (action === "rera.sample") {
      ctx.allow("manageRera");
      const result = await upsertProjects(
        sampleProjects().map((r) => ({ ...r, dataSource: "Sample feed" })),
      );
      await upsertIntegration(
        "RERA Maharashtra",
        "Sample feed",
        "Illustrative Maharashtra project records. Configure RERA_FEED_URL for a real normalized registry feed.",
      );
      message = `${result.received} illustrative Maharashtra project records loaded`;
    } else if (action === "rera.generateLeads") {
      ctx.allow("manageRera");
      const location = clean(p.location, 80) || "All Maharashtra";
      const area = clean(p.area, 80);
      const pincode = clean(p.pincode, 6);
      requireCondition(
        !pincode || /^[1-9]\d{2,5}$/.test(pincode),
        "Pincode must be 3 to 6 digits.",
      );
      const limit = Math.min(
        50,
        Math.max(1, numberInput(p.limit || 10, "Lead count", 1, 50)),
      );
      const projectIds = Array.isArray(p.projectIds)
        ? p.projectIds
            .map((x: unknown) => Number(x))
            .filter((n: number) => Number.isInteger(n) && n > 0)
        : [];
      const projectIdSet = new Set(projectIds);

      const locLower = location.toLowerCase();
      const areaLower = area.toLowerCase();
      const projects = (await listReraProjects())
        .filter((r) => {
          if (r.leadId !== null) return false;
          if (projectIdSet.size > 0) return projectIdSet.has(r.id);
          if (locLower && locLower !== "all maharashtra") {
            const locMatch =
              r.district.toLowerCase() === locLower ||
              r.taluka.toLowerCase() === locLower ||
              r.area.toLowerCase().includes(locLower);
            if (!locMatch) return false;
          }
          if (areaLower) {
            const hay = [r.area, r.location, r.taluka, r.district].map((x) =>
              x.toLowerCase(),
            );
            if (!hay.some((x) => x.includes(areaLower))) return false;
          }
          if (pincode && !r.pincode.startsWith(pincode)) return false;
          return true;
        })
        .slice(0, limit);

      requireCondition(
        projects.length,
        "No unclaimed recently registered projects match this filter.",
      );

      const now = new Date().toISOString();
      const projectDevIds = new Map<number, number | null>();

      await withSheetLock("tab:Developers", async () => {
        const devRows = await getRows("Developers");
        let nextDevId = nextNumericId(devRows);
        const inserts: Record<string, unknown>[] = [];
        const updates = new Map<string, Record<string, unknown>>();

        const phoneTokens = (raw: string) =>
          raw
            .split(/[;,\s/|]+/)
            .map((s) => s.replace(/\D/g, ""))
            .filter((s) => s.length >= 7);

        for (const project of projects) {
          if (project.developerId) {
            projectDevIds.set(project.id, project.developerId);
            continue;
          }
          const regUpper = project.registrationNumber.trim().toUpperCase();
          const projPhones = phoneTokens(project.promoterPhone);
          const normPromoter = normalizeName(project.promoter);
          const distLower = project.district.trim().toLowerCase();

          let matched = devRows.find((d) =>
            String(d.rera_numbers || "")
              .split(/[;,\s]+/)
              .map((s) => s.trim().toUpperCase())
              .includes(regUpper),
          );

          if (!matched && projPhones.length > 0) {
            matched = devRows.find((d) => {
              const dPhones = new Set([
                ...phoneTokens(d.phone || ""),
                ...phoneTokens(d.phones || ""),
              ]);
              return projPhones.some((ph) => dPhones.has(ph));
            });
          }

          if (!matched && normPromoter) {
            const nameMatches = devRows.filter((d) => {
              const dk =
                normalizeName(d.name || "") ||
                normalizeName(d.legal_name || "");
              if (dk !== normPromoter) return false;
              const dd = (d.district || d.city || "").trim().toLowerCase();
              return !distLower || !dd || dd === distLower;
            });
            if (nameMatches.length === 1) matched = nameMatches[0];
          }

          if (matched) {
            const devId = Number(matched.id);
            projectDevIds.set(project.id, devId);
            const curRegs = String(matched.rera_numbers || "");
            const regList = curRegs
              .split(/[;,\s]+/)
              .map((s) => s.trim().toUpperCase())
              .filter(Boolean);
            const patch: Record<string, unknown> = {};
            if (regUpper && !regList.includes(regUpper)) {
              const nextRegs = [curRegs, project.registrationNumber]
                .filter(Boolean)
                .join("; ");
              patch.rera_numbers = nextRegs;
              matched.rera_numbers = nextRegs;
            }
            const nextPhones = mergePhones(
              matched.phones || matched.phone || "",
              project.promoterPhone,
            );
            if (nextPhones && nextPhones !== (matched.phones || "")) {
              patch.phones = nextPhones;
              matched.phones = nextPhones;
            }
            if (!matched.phone && project.promoterPhone) {
              const firstPhone =
                project.promoterPhone.split(/[;,]/)[0]?.trim() || "";
              if (firstPhone) {
                patch.phone = firstPhone;
                matched.phone = firstPhone;
              }
            }
            if (!matched.email && project.promoterEmail) {
              patch.email = project.promoterEmail;
              matched.email = project.promoterEmail;
            }
            if (Object.keys(patch).length > 0) {
              patch.updated_at = now;
              updates.set(String(matched.id), {
                ...(updates.get(String(matched.id)) || {}),
                ...patch,
              });
            }
          } else if (project.promoter.trim()) {
            const devId = nextDevId++;
            const firstPhone =
              project.promoterPhone.split(/[;,]/)[0]?.trim() || "";
            const rec: Record<string, unknown> = {
              id: devId,
              name: project.promoter.slice(0, 120),
              legal_name: project.promoter.slice(0, 150),
              rera_numbers: project.registrationNumber,
              contact_name: "",
              phone: firstPhone,
              email: project.promoterEmail,
              website: "",
              city: project.district,
              color: "sage",
              active: "true",
              gstin: "",
              pan: "",
              address: project.area,
              billing_email: "",
              notes: "Created from MahaRERA lead generation",
              partner_since: "",
              created_at: now,
              phones: project.promoterPhone,
              source: "MahaRERA import",
              last_imported_at: now,
              district: project.district,
              pincode: project.pincode,
              data_source: "MahaRERA lead generation",
              updated_at: now,
            };
            inserts.push(rec);
            devRows.push(
              Object.fromEntries(
                Object.entries(rec).map(([k, v]) => [k, String(v ?? "")]),
              ),
            );
            projectDevIds.set(project.id, devId);
          } else {
            projectDevIds.set(project.id, null);
          }
        }

        if (inserts.length) await appendRows("Developers", inserts);
        if (updates.size) await updateRowsByIds("Developers", updates);
      });

      const ownerCandidate = await nextOwner(
        location !== "All Maharashtra" ? location : area,
      );
      const defaultOwnerId = ownerCandidate?.id || ctx.user.id;

      const createdEntries: Array<{
        leadId: number;
        project: (typeof projects)[number];
        devId: number | null;
        ownerId: number;
      }> = [];
      const linkedExisting: Array<{
        leadId: number;
        projectId: number;
        devId: number | null;
      }> = [];

      await withSheetLock("tab:Leads", async () => {
        const leadRows = await getRows("Leads");
        let nextLeadId = nextNumericId(leadRows);
        const byExternal = new Map<string, number>();
        for (const lr of leadRows) {
          const ext = (lr.external_id || "").trim();
          const lid = Number(lr.id);
          if (ext && Number.isFinite(lid) && lid > 0) byExternal.set(ext, lid);
        }

        const leadsToInsert: Record<string, unknown>[] = [];
        for (const project of projects) {
          const extId = `rera:${project.registrationNumber}`;
          const devId = projectDevIds.get(project.id) ?? null;
          const existingLeadId = byExternal.get(extId);
          if (existingLeadId) {
            linkedExisting.push({
              leadId: existingLeadId,
              projectId: project.id,
              devId,
            });
            continue;
          }

          const leadId = nextLeadId++;
          byExternal.set(extId, leadId);
          const firstPhone =
            project.promoterPhone
              .split(/[;,]/)
              .map((s) => s.trim())
              .find(Boolean) || "";
          const leadLocation =
            project.area || project.taluka || project.district;
          const color = COLORS[leadId % COLORS.length];

          leadsToInsert.push({
            id: leadId,
            client_id: "",
            name: (project.promoter || project.projectName).slice(0, 120),
            phone: firstPhone,
            email: project.promoterEmail.trim(),
            source: "RERA Maharashtra",
            stage: "New Leads",
            owner_id: defaultOwnerId,
            property_interest: leadLocation,
            created_at: now,
            budget: 0,
            location: leadLocation,
            beds: 0,
            area: 0,
            color,
            unread: "true",
            consent: "false",
            demo: String(project.dataSource === "Sample feed"),
            external_id: extId,
            last_inbound_at: "",
            last_contact_at: "",
            last_followup_at: "",
            next_followup_at: "",
            lost_reason: "",
            unit_id: "",
            booking_date: "",
            closed_at: "",
            stage_updated_at: now,
            shortlisted_property_ids: "[]",
            active_unit_id: "",
          });

          createdEntries.push({
            leadId,
            project,
            devId,
            ownerId: defaultOwnerId,
          });
        }

        if (leadsToInsert.length) {
          await appendRows("Leads", leadsToInsert);
        }
      });

      if (createdEntries.length > 0) {
        const dealCodes: string[] = [];
        for (let i = 0; i < createdEntries.length; i++) {
          dealCodes.push(await nextDealCode());
        }

        await withSheetLock("tab:Activities", async () => {
          const actRows = await getRows("Activities");
          let nextActId = nextNumericId(actRows);
          await appendRows(
            "Activities",
            createdEntries.map(({ leadId, project, ownerId }) => ({
              id: nextActId++,
              client_id: "",
              lead_id: leadId,
              member_id: ownerId,
              type: "event",
              summary: `MahaRERA promoter lead created for ${project.projectName} (${project.registrationNumber}).`,
              created_at: now,
              status: "Recorded",
              external_id: "",
            })),
          );
        });

        await withSheetLock("tab:DealTasks", async () => {
          const dealRows = await getRows("DealTasks");
          let nextDealId = nextNumericId(dealRows);
          const dueAt = new Date(Date.now() + 14 * 86400000).toISOString();
          const checklist = DEAL_CHECKLIST.map(
            (t, idx) => `${idx + 1}. ${t}`,
          ).join("\n");
          await appendRows(
            "DealTasks",
            createdEntries.map(({ leadId, project, ownerId }, idx) => ({
              id: nextDealId++,
              code: dealCodes[idx],
              lead_id: leadId,
              client_id: "",
              assignee_id: ownerId,
              stage: "New Leads",
              title: `Deal file — ${project.promoter || project.projectName}`,
              status: "Open",
              priority: "Normal",
              due_at: dueAt,
              note: checklist,
              created_by_id: ctx.user.id,
              created_at: now,
              updated_at: now,
            })),
          );
        });
      }

      const reraUpdates = [
        ...createdEntries.map(({ leadId, project, devId }) => ({
          key: String(project.id),
          patch: {
            lead_id: leadId,
            ...(devId ? { developer_id: devId } : {}),
            updated_at: now,
          },
        })),
        ...linkedExisting.map(({ leadId, projectId, devId }) => ({
          key: String(projectId),
          patch: {
            lead_id: leadId,
            ...(devId ? { developer_id: devId } : {}),
            updated_at: now,
          },
        })),
      ];

      if (reraUpdates.length > 0) {
        await withSheetLock("tab:ReraProjects", async () => {
          await batchUpdateRowsByKey("ReraProjects", "id", reraUpdates);
        });
      }

      const created = createdEntries.length;
      await log(
        "RERA leads generated",
        `${location}: ${created} recently registered projects converted into advisor leads.`,
      );
      message = `${created} ${location} projects added to the lead inbox`;
      id = created;
    } else if (action === "rera.import") {
      ctx.allow("manageRera");
      requireCondition(Array.isArray(p.rows), "No rows supplied.");
      requireCondition(p.rows.length <= MAX_CHUNK_ROWS, `Send at most ${MAX_CHUNK_ROWS} rows per request.`);
      const batchId = clean(p.batchId, 60);
      requireCondition(/^[A-Za-z0-9_-]{6,60}$/.test(batchId), "Missing import batch id.");
      const area = clean(p.area, 80);
      const pincode = clean(p.pincode, 6);
      requireCondition(!pincode || /^[1-9]\d{2,5}$/.test(pincode), "Pincode must be 3 to 6 digits.");
      const importMode = p.importMode === "skip_existing" ? "skip_existing" : "merge";
      const syncDevelopers = p.syncDevelopers !== false;
      const ongoingOnly = p.ongoingOnly === true;
      const rows = p.rows.map((r: unknown) => {
        const out: Record<string, string> = {};
        if (r && typeof r === "object") for (const [k, v] of Object.entries(r as Record<string, unknown>)) out[k] = String(v ?? "").slice(0, 300);
        return out;
      });
      const summary = await importReraChunk({
        batchId,
        fileName: clean(p.fileName, 120) || "upload",
        userId: ctx.user.id,
        startRow: Math.max(1, Number(p.startRow) || 1),
        rows,
        filter: { area, pincode, ongoingOnly },
        importMode,
        syncDevelopers,
        fileType: clean(p.fileType, 20),
        actorName: ctx.user.name,
      });
      if (p.final === true) {
        await finishReraImport(batchId, summary.failed ? "Completed with errors" : "Completed");
        await log("MahaRERA file imported", `${clean(p.fileName, 120)}: last chunk ${summary.inserted} new, ${summary.merged} merged, ${summary.skipped} skipped, ${summary.failed} failed.`);
      }
      return Response.json({ ok: true, summary, message: `${summary.inserted} new, ${summary.merged} merged, ${summary.failed} failed`, data: await loadWorkspace(ctx.user.id) });
    } else if (action === "rera.import.abort") {
      ctx.allow("manageRera");
      await finishReraImport(clean(p.batchId, 60), "Aborted");
      message = "Import stopped";
    } else if (action === "unit.create") {
      ctx.allow("manageInventory");
      const u = await createUnit({ propertyId: numberInput(p.propertyId, "Project", 1), unitNo: clean(p.unitNo, 40), tower: clean(p.tower, 40), floor: clean(p.floor, 20), config: clean(p.config, 40), carpetSqft: p.carpetSqft ? numberInput(p.carpetSqft, "Carpet area", 0, 100000) : 0, listPrice: p.listPrice ? numberInput(p.listPrice, "Price", 0, 10_000_000_000) : 0, notes: clean(p.notes, 500) });
      id = u.id;
      await log("Unit added", `Unit ${u.unitNo} added.`);
      message = `Unit ${u.unitNo} added`;
    } else if (action === "unit.bulk") {
      ctx.allow("manageInventory");
      requireCondition(Array.isArray(p.units) && p.units.length > 0, "Add at least one unit.");
      const res = await bulkCreateUnits(numberInput(p.propertyId, "Project", 1), p.units.map((x: Record<string, unknown>) => ({ unitNo: clean(x.unitNo, 40), tower: clean(x.tower, 40), floor: clean(x.floor, 20), config: clean(x.config, 40), listPrice: Number(String(x.listPrice ?? "").replace(/,/g, "")) || 0 })));
      await log("Units imported", `${res.created} created, ${res.failed} failed.`);
      return Response.json({ ok: true, bulk: res, message: `${res.created} units added, ${res.failed} skipped`, data: await loadWorkspace(ctx.user.id) });
    } else if (action === "unit.update") {
      ctx.allow("manageInventory");
      const u = await updateUnitDetails(numberInput(p.id, "Unit", 1), { unitNo: p.unitNo === undefined ? undefined : clean(p.unitNo, 40), tower: p.tower === undefined ? undefined : clean(p.tower, 40), floor: p.floor === undefined ? undefined : clean(p.floor, 20), config: p.config === undefined ? undefined : clean(p.config, 40), notes: p.notes === undefined ? undefined : clean(p.notes, 500), listPrice: p.listPrice === undefined ? undefined : numberInput(p.listPrice, "Price", 0, 10_000_000_000), carpetSqft: p.carpetSqft === undefined ? undefined : numberInput(p.carpetSqft, "Carpet area", 0, 100000) });
      id = u.id;
      message = "Unit updated";
    } else if (action === "unit.move") {
      ctx.allow("manageInventory");
      requireCondition(["Available", "Booked", "Sold"].includes(p.to), "Choose a unit status.");
      if (p.to === "Booked" && p.buyerLeadId) { const lead = (await loadWorkspace(ctx.user.id)).leads.find((l) => l.id === Number(p.buyerLeadId)); requireCondition(lead, "That buyer lead is outside your scope.", 403); }
      const u = await moveUnit(numberInput(p.id, "Unit", 1), { to: p.to, buyerLeadId: p.buyerLeadId ? numberInput(p.buyerLeadId, "Buyer", 1) : null, agreementValue: p.agreementValue ? numberInput(p.agreementValue, "Agreement value", 1, 10_000_000_000) : undefined, reason: clean(p.reason, 300), actorId: ctx.user.id, canReverseSold: !!ctx.p.manageCommission });
      id = u.id;
      await log("Unit status changed", `Unit ${u.unitNo} → ${u.status}.`);
      message = `Unit ${u.unitNo} is now ${u.status}`;
    } else if (action === "unit.delete") {
      ctx.allow("manageInventory");
      await deleteUnit(numberInput(p.id, "Unit", 1));
      message = "Unit deleted";
    } else if (action === "unit.commission") {
      ctx.allow("manageCommission");
      const u = await setCommissionStatus(numberInput(p.id, "Unit", 1), clean(p.status, 20));
      id = u.id;
      await log("Unit commission updated", `Unit ${u.unitNo} → ${u.commissionStatus}.`);
      message = `Commission marked ${u.commissionStatus}`;
    } else if (action === "followup.schedule") {
      ctx.allow("manageTasks");
      const leadId = numberInput(p.leadId, "Lead", 1);
      const lead = (await loadWorkspace(ctx.user.id)).leads.find((l) => l.id === leadId);
      requireCondition(lead, "Lead not found or outside your scope.", 404);
      const assigneeId = p.assigneeId ? numberInput(p.assigneeId, "Assignee", 1) : ctx.user.id;
      const assignee = await findMemberById(assigneeId);
      requireCondition(assignee && assignee.active, "Choose an active assignee.");
      const t = await scheduleLeadFollowup({ leadId, clientId: lead.clientId, dueAt: clean(p.dueAt, 40), note: clean(p.note, 1000), assigneeId, actorId: ctx.user.id, title: clean(p.title, 180) || `Follow up with ${lead.name}` });
      id = t.id;
      message = "Follow-up scheduled";
    } else {
      throw new Error("Unknown operations action");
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
    return financeFailure(error);
  }
  });
}
