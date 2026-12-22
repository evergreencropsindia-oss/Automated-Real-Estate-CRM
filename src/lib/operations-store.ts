import { sendWorksheetToMember } from "./member-whatsapp";
import type { Permission } from "./permissions";
import { fetchConfiguredFeed, upsertProjects } from "./rera";
import type { UnitView } from "./units-model";
import type { listReraImports } from "./rera-import-store";
import {
  addAudit,
  ensureDefaultSettings,
  getInvoiceSettingsFromSheet,
  getPartnerProfiles,
  getWorksheetDeliveries,
  getWorksheets,
  listCommissionAgreements,
  listDealTasks,
  listDevelopers,
  listInvoices,
  listLeads,
  listLoanApplications,
  listMembers,
  listMembersRaw,
  listPropertyPhotos,
  listQuotations,
  listReceipts,
  listReraProjects,
  listTasks,
  listVisits,
  upsertWorksheet,
  upsertWorksheetDelivery,
  type InvoiceSettingsRow,
} from "./sheets-store";
import { buildWorksheet } from "./worksheet";

export type LeadExtra = { nextFollowupAt: string; lostReason: string; unitId: number | null; bookingDate: string; closedAt: string };
export type OperationsData = Awaited<ReturnType<typeof loadOperations>> & {
  units: UnitView[];
  reraImports: Awaited<ReturnType<typeof listReraImports>>;
  leadExtras: Record<number, LeadExtra>;
};

export async function ensureOperations() {
  await ensureDefaultSettings();
}

export async function ensurePartnersV2() {
  await ensureDefaultSettings();
}

export async function ensureCategorySamples() {
  // No demo seeding into the live Google Sheet.
}

export async function ensureDeveloperBookings() {
  // No demo seeding into the live Google Sheet.
}

export async function ensureDealTasks() {
  // Deal tasks are created when leads are captured or added.
}

export async function ensureReportSeed() {
  await ensureDefaultSettings();
}

export async function loadOperations(
  clientIds: number[],
  memberId: number,
  p: Permission,
  leadIds: number[] = [],
  options?: { includeAllRera?: boolean },
) {
  const clientIdSet = new Set(clientIds);
  const leadIdSet = new Set(leadIds);
  const finance = p.manageBilling || p.viewFinancials;
  const quoteAccess = finance || p.viewReports;

  const [
    parsedQuotes,
    allTasks,
    allSheets,
    allDeliveries,
    allRera,
    allPartners,
    team,
    developerRows,
    agreements,
    parsedInvoices,
    allDealTasks,
    photoRows,
    invoiceCfg,
  ] = await Promise.all([
    quoteAccess
      ? listQuotations()
      : Promise.resolve({ quotations: [], quotationItems: [] }),
    p.manageTasks ? listTasks() : Promise.resolve([]),
    p.sendWorksheet || p.manageTasks ? getWorksheets() : Promise.resolve([]),
    p.sendWorksheet || p.manageTasks
      ? getWorksheetDeliveries()
      : Promise.resolve([]),
    p.manageRera ? listReraProjects() : Promise.resolve([]),
    p.managePartnerProfile || p.manageAccess
      ? getPartnerProfiles()
      : Promise.resolve([]),
    p.sendWorksheet || p.manageTasks ? listMembers() : Promise.resolve([]),
    p.viewReports ||
    p.manageInventory ||
    p.managePartnerProfile ||
    p.manageCommission ||
    finance
      ? listDevelopers()
      : Promise.resolve([]),
    p.manageCommission ||
    p.managePartnerProfile ||
    p.viewReports ||
    finance
      ? listCommissionAgreements()
      : Promise.resolve([]),
    finance || p.viewReports
      ? listInvoices()
      : Promise.resolve({ invoices: [], invoiceItems: [] }),
    listDealTasks(),
    listPropertyPhotos(),
    getInvoiceSettingsFromSheet(),
  ]);

  const quotes = parsedQuotes.quotations.filter((q) =>
    clientIdSet.has(q.clientId),
  );
  const quoteIds = new Set(quotes.map((q) => q.id));
  const items = parsedQuotes.quotationItems.filter((i) =>
    quoteIds.has(i.quotationId),
  );

  const taskList = allTasks.filter((t) =>
    p.viewAllClients
      ? (t.clientId !== null && clientIdSet.has(t.clientId)) ||
        t.assigneeId === memberId ||
        t.assigneeId === null
      : t.assigneeId === memberId ||
        (t.clientId !== null && clientIdSet.has(t.clientId)),
  );

  const invoiceRows = parsedInvoices.invoices.filter((inv) =>
    p.viewAllClients
      ? true
      : (inv.clientId !== null && clientIdSet.has(inv.clientId)) ||
        inv.createdById === memberId,
  );
  const invoiceIds = new Set(invoiceRows.map((i) => i.id));
  const lineRows = invoiceIds.size
    ? parsedInvoices.invoiceItems.filter((i) => invoiceIds.has(i.invoiceId))
    : [];
  const receiptRows = invoiceIds.size
    ? (await listReceipts()).filter((r) => invoiceIds.has(r.invoiceId))
    : [];

  const dealRows = allDealTasks.filter((d) =>
    p.viewAllClients
      ? leadIdSet.size > 0
        ? leadIdSet.has(d.leadId)
        : true
      : d.assigneeId === memberId,
  );

  return {
    quotations: quotes,
    quotationItems: items,
    tasks: taskList,
    dealTasks: dealRows,
    propertyPhotos: photoRows,
    invoiceSettings: invoiceCfg as InvoiceSettingsRow | null,
    worksheets: [...allSheets]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 30),
    worksheetDeliveries: [...allDeliveries]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 120),
    reraProjects: options?.includeAllRera ? allRera : allRera.slice(0, 200),
    partnerProfiles: allPartners,
    team,
    developers: developerRows,
    commissionAgreements: agreements,
    invoices: invoiceRows,
    invoiceItems: lineRows,
    receipts: receiptRows,
    reraFeedConfigured: !!process.env.RERA_FEED_URL,
    worksheetTemplate: !!process.env.WHATSAPP_WORKSHEET_TEMPLATE,
  };
}

export async function refreshRera(location: string) {
  return upsertProjects(await fetchConfiguredFeed(location));
}

export async function dispatchDailyWorksheet(
  actor?: { id: number; name: string },
  mode: "generate" | "dispatch" = "dispatch",
) {
  const date = new Date().toISOString().slice(0, 10);
  const [
    taskRows,
    visitRows,
    leadRows,
    appRows,
    quoteData,
    allMembers,
  ] = await Promise.all([
    listTasks(),
    listVisits(),
    listLeads(),
    listLoanApplications(),
    listQuotations(),
    listMembersRaw(),
  ]);
  const team = allMembers.filter((m) => m.active);
  const input = {
    date,
    tasks: taskRows,
    visits: visitRows,
    leads: leadRows.map((l) => ({
      id: l.id,
      name: l.name,
      memberId: l.memberId,
      unread: l.unread,
    })),
    applications: appRows.map((a) => ({
      status: a.status,
      clientId: a.clientId,
    })),
    quotations: quoteData.quotations.map((q) => ({
      status: q.status,
      clientId: q.clientId,
    })),
  };
  const summaries = team.map((m) => buildWorksheet(m, input));
  const summaryText = `${summaries.length} member work sheets · ${summaries.reduce((n, s) => n + s.stats.tasks, 0)} pending tasks.`;
  const sheet = await upsertWorksheet(date, summaryText, actor?.id ?? null);

  let sent = 0,
    drafts = 0,
    failed = 0;
  for (const summary of summaries) {
    const member = team.find((m) => m.id === summary.memberId)!;
    const status =
      mode === "dispatch"
        ? await sendWorksheetToMember(member, summary)
        : "Draft";
    if (status === "Sent") sent++;
    else if (status === "Failed") failed++;
    else drafts++;
    await upsertWorksheetDelivery(sheet.id, member.id, status, summary.text);
  }

  await addAudit(
    actor?.id ?? null,
    actor?.name || "System",
    "Daily worksheet generated",
    `${date}: ${team.length} personal work sheets · ${sent} sent, ${drafts} drafts, ${failed} failed.`,
  );

  return {
    id: sheet.id,
    date,
    teamCount: team.length,
    sent,
    drafts,
    failed,
  };
}
