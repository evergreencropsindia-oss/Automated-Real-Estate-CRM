import { capture } from "@/lib/automation";
import {
  clean,
  financeContext,
  financeFailure,
  guardOrigin,
  numberInput,
  requireCondition,
} from "@/lib/finance-service";
import {
  AGREEMENT_BASES,
  MAHARASHTRA_LOCATIONS,
  PAYOUT_TRIGGERS,
  QUOTATION_STATUSES,
  TASK_CATEGORIES,
  TASK_STATUSES,
  VERTICALS,
} from "@/lib/operations-model";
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
  updateClient,
  updateCommissionAgreement,
  updateDealTask,
  updateDeveloper,
  updateMember,
  updateProperty,
  updatePropertyPhoto,
  updateQuotation,
  updateReraProject,
  updateTask,
  upsertIntegration,
  upsertPartnerProfile,
} from "@/lib/sheets-store";
import { withSheetLock } from "@/lib/sheets-db";
import { nextTaskCode } from "@/lib/task-code";
import { loadWorkspace } from "@/lib/workspace";
import { NextRequest } from "next/server";

export async function POST(req: NextRequest) {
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
      const rateBps = numberInput(p.rateBps, "Commission rate", 1, 2000);
      const gstBps = numberInput(p.gstBps ?? 1800, "GST rate", 0, 2800);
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
      await log(
        "Developer agreement saved",
        `${developer.name} · ${developerProject || "all projects"} · ${(rateBps / 100).toFixed(2)}% of ${values.basis.toLowerCase()} · ${values.payoutTrigger}.`,
      );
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
      requireCondition(
        MAHARASHTRA_LOCATIONS.includes(location as never),
        "Choose a Maharashtra location.",
      );
      const limit = Math.min(
        20,
        Math.max(1, numberInput(p.limit || 10, "Lead count", 1, 20)),
      );
      const projects = (await listReraProjects())
        .filter((r) => {
          if (r.leadId !== null) return false;
          if (location === "All Maharashtra") return true;
          return r.district === location || r.taluka === location;
        })
        .slice(0, limit);
      requireCondition(
        projects.length,
        "No unclaimed recently registered projects match this location.",
      );
      let created = 0;
      for (const project of projects) {
        const lead = await capture({
          name: project.promoter || project.projectName,
          source: "RERA Maharashtra",
          externalId: `rera:${project.registrationNumber}`,
          location: project.taluka || project.district,
          demo: project.dataSource === "Sample feed",
        });
        if (lead) {
          await updateReraProject(project.id, { leadId: lead.id });
          if (lead.clientId) {
            await updateClient(lead.clientId, {
              company: project.promoter,
              vertical: "Real estate",
            });
          }
          created++;
        }
      }
      await log(
        "RERA leads generated",
        `${location}: ${created} recently registered projects converted into advisor leads.`,
      );
      message = `${created} ${location} projects added to the lead inbox`;
      id = created;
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
    return financeFailure(error);
  }
}
