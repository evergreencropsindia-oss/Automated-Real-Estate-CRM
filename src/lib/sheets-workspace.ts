import type { Workspace } from "./model";
import { effectiveRolePermission } from "./permissions";
import {
  ALL_SHEET_TABS,
  batchGetRows,
  getRows,
  sheetsConfigured,
} from "./sheets-db";
import {
  computeBusinessCompletion,
  defaultBusinessProfile,
  defaultIntegrations,
  defaultInvoiceSettings,
  defaultPermissionsMatrix,
  defaultWorkspaceSettings,
  ensureBootstrapAdmin,
  ensureDefaultSettings,
  extractBusinessProfile,
  extractIntegrations,
  extractInvoiceSettings,
  extractPermissionsMatrix,
  extractWorkspaceSettings,
  maskMember,
  needsDefaultSettings,
  needsAdminBootstrap,
  parseJson,
  parseSettingsMap,
  rowToActivity,
  rowToAudit,
  rowToClient,
  rowToCommissionAgreement,
  rowToDealTask,
  rowToDeveloper,
  rowToFollowUp,
  rowToInvoice,
  rowToLead,
  rowToLender,
  rowToLoanApplication,
  rowToLoanProfile,
  rowToMember,
  rowToProperty,
  rowToPropertyPhoto,
  rowToQuotation,
  rowToReceipt,
  rowToReraProject,

  rowToStageChange,
  rowToTask,
  rowToUnitDetail,
  rowToUnitInterest,
  rowToVaultDocument,
  rowToVisit,
  type FinanceEventRow,
  type PartnerProfileRow,
  type UnitDetailRow,
  type WorksheetDeliveryRow,
  type WorksheetRow,
} from "./sheets-store";
import { vaultConfigured } from "./vault";
import { rowToUnit, type UnitInterest } from "./units-model";
import type { LeadExtra } from "./operations-store";

// Read all relational tabs in 1 batchGet call, intentionally excluding BlobChunks
// so binary payloads are only fetched on-demand during file downloads.
const WORKSPACE_TABS = ALL_SHEET_TABS.filter((tab) => tab !== "BlobChunks");

export async function loadWorkspaceFromSheets(
  viewerId?: number | null,
  options?: { includeAllRera?: boolean },
): Promise<Workspace> {
  const configured = sheetsConfigured();

  const raw: Record<string, Record<string, string>[]> = configured
    ? await batchGetRows(WORKSPACE_TABS)
    : Object.fromEntries(WORKSPACE_TABS.map((t) => [t, []]));

  if (configured) {
    if (needsAdminBootstrap(raw.Members ?? [])) {
      await ensureBootstrapAdmin(raw.Members);
      raw.Members = await getRows("Members");
    }
    if (needsDefaultSettings(raw.Settings ?? [], raw.Lenders ?? [])) {
      await ensureDefaultSettings(raw.Settings, raw.Lenders);
      const refreshed = await batchGetRows(["Settings", "Lenders"]);
      raw.Settings = refreshed.Settings ?? raw.Settings;
      raw.Lenders = refreshed.Lenders ?? raw.Lenders;
    }
  }

  const rawMembers = (raw.Members ?? [])
    .map((r, i) => rowToMember(r, i))
    .sort((a, b) => a.id - b.id);

  const fallbackMember = {
    id: 1,
    name: "Administrator",
    username: "",
    email: "",
    role: "Admin",
    color: "sage",
    title: "Workspace administrator",
    phone: "",
    serviceAreas: "",
    active: true,
    monthlyTarget: 0,
    personalWhatsapp: "",
    worksheetOptIn: false,
    passwordHash: "",
    createdAt: new Date().toISOString(),
  };

  const team = (rawMembers.length > 0 ? rawMembers : [fallbackMember]).map(
    maskMember,
  );
  let currentMember: (typeof team)[number];
  if (viewerId !== undefined && viewerId !== null) {
    const found = team.find((m) => m.id === viewerId);
    if (!found || !found.active) {
      throw new Error("Unauthorized viewer");
    }
    currentMember = found;
  } else {
    currentMember =
      team.find((m) => m.role === "Admin" && m.active) || team[0];
  }

  const settingsMap = parseSettingsMap(raw.Settings ?? []);
  const workspaceSettings = configured
    ? extractWorkspaceSettings(settingsMap)
    : defaultWorkspaceSettings();
  const baseBusiness = configured
    ? extractBusinessProfile(settingsMap)
    : defaultBusinessProfile();
  const permissionsByRole = configured
    ? extractPermissionsMatrix(settingsMap)
    : defaultPermissionsMatrix();
  const integrationRows = configured
    ? extractIntegrations(settingsMap)
    : defaultIntegrations();
  const invoiceSettingsRow = configured
    ? extractInvoiceSettings(settingsMap)
    : defaultInvoiceSettings();

  const partnerProfiles = parseJson<PartnerProfileRow[]>(
    settingsMap.get("partner_profiles")?.value,
    [],
  );
  const allFinanceEvents = parseJson<FinanceEventRow[]>(
    settingsMap.get("finance_events")?.value,
    [],
  );
  const worksheetRows = parseJson<WorksheetRow[]>(
    settingsMap.get("worksheets")?.value,
    [],
  );
  const worksheetDeliveryRows = parseJson<WorksheetDeliveryRow[]>(
    settingsMap.get("worksheet_deliveries")?.value,
    [],
  );

  const perms = effectiveRolePermission(
    currentMember.role,
    permissionsByRole.find((r) => r.role === currentMember.role),
  );

  const scoped = currentMember.role !== "Admin";
  const effectiveViewAllClients =
    perms.viewAllClients && currentMember.role !== "Channel Partner";

  const allLeads = (raw.Leads ?? [])
    .map((r, i) => rowToLead(r, i, currentMember.id))
    .sort(
      (a, b) =>
        b.createdAt.localeCompare(a.createdAt) || b.id - a.id,
    );

  const leads = scoped
    ? allLeads.filter((l) => l.memberId === currentMember.id)
    : allLeads;
  const leadIds = new Set(leads.map((l) => l.id));

  // Build clientId -> leadId fallback map for legacy rows without lead_id
  const clientToLeadMap = new Map<number, number>();
  for (const l of allLeads) {
    if (l.clientId && !clientToLeadMap.has(l.clientId)) {
      clientToLeadMap.set(l.clientId, l.id);
    }
  }

  const allClients = (raw.Clients ?? [])
    .map((r, i) => rowToClient(r, i))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const clients = effectiveViewAllClients
    ? allClients
    : allClients.filter((c) => c.ownerId === currentMember.id);
  const clientIds = new Set(clients.map((c) => c.id));

  const properties = (raw.Properties ?? [])
    .map((r, i) => rowToProperty(r, i))
    .sort((a, b) => a.id - b.id);

  const allVisits = (raw.Visits ?? [])
    .map((r, i) => rowToVisit(r, i, clientToLeadMap))
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
  const visits = scoped
    ? allVisits.filter((v) => leadIds.has(v.leadId))
    : allVisits;

  const allActivities = (raw.Activities ?? [])
    .map((r, i) => rowToActivity(r, i, clientToLeadMap))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const activities = (
    scoped
      ? allActivities.filter((a) => leadIds.has(a.leadId))
      : allActivities
  ).slice(0, 3000);

  const allStageChanges = (raw.StageChanges ?? [])
    .map((r, i) => rowToStageChange(r, i))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const stageChanges = (
    scoped
      ? allStageChanges.filter((s) => leadIds.has(s.leadId))
      : allStageChanges
  ).slice(0, 400);

  const allFollowUps = (raw.FollowUps ?? [])
    .map((r, i) => rowToFollowUp(r, i))
    .sort((a, b) =>
      (a.snoozedUntil || a.scheduledAt).localeCompare(
        b.snoozedUntil || b.scheduledAt,
      ),
    );
  const followUps = scoped
    ? allFollowUps.filter((f) => leadIds.has(f.leadId))
    : allFollowUps;

  const auditLog = perms.manageAccess
    ? (raw.Audit ?? [])
        .map((r, i) => rowToAudit(r, i))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 120)
    : [];

  // Finance module
  const canLoans = perms.viewLoans && perms.viewFinancials;

  const loanProfiles = canLoans
    ? (raw.LoanProfiles ?? [])
        .map((r, i) => rowToLoanProfile(r, i))
        .filter((p) => clientIds.has(p.clientId))
    : [];

  const lenderRows =
    canLoans || perms.manageLenders
      ? (raw.Lenders ?? [])
          .map((r, i) => rowToLender(r, i))
          .sort((a, b) => a.id - b.id)
      : [];

  const loanApplications = canLoans
    ? (raw.LoanApplications ?? [])
        .map((r, i) => rowToLoanApplication(r, i))
        .filter((a) => clientIds.has(a.clientId))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    : [];

  const vaultDocuments = perms.viewVault
    ? (raw.VaultDocuments ?? [])
        .map((r, i) => rowToVaultDocument(r, i))
        .filter((d) => clientIds.has(d.clientId))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map(({ checksum: _c, chunkCount: _cc, ...safe }) => safe)
    : [];

  const financeEvents =
    canLoans || perms.viewVault
      ? allFinanceEvents
          .filter((e) => e.clientId !== null && clientIds.has(e.clientId))
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .slice(0, 180)
      : [];

  // Operations module
  const financeAccess = perms.manageBilling || perms.viewFinancials;
  const quoteAccess = financeAccess || perms.viewReports;

  const parsedQuotations = (raw.Quotations ?? []).map((r, i) =>
    rowToQuotation(r, i),
  );
  const quotations = quoteAccess
    ? parsedQuotations
        .map((x) => x.quotation)
        .filter((q) => clientIds.has(q.clientId))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    : [];
  const quotationIds = new Set(quotations.map((q) => q.id));
  const quotationItems = quoteAccess
    ? parsedQuotations
        .flatMap((x) => x.items)
        .filter((item) => quotationIds.has(item.quotationId))
        .sort((a, b) => a.sortOrder - b.sortOrder)
    : [];

  const tasks = perms.manageTasks
    ? (raw.Tasks ?? [])
        .map((r, i) => rowToTask(r, i))
        .filter((t) =>
          effectiveViewAllClients
            ? (t.clientId !== null && clientIds.has(t.clientId)) ||
              t.assigneeId === currentMember.id ||
              t.assigneeId === null
            : t.assigneeId === currentMember.id ||
              (t.clientId !== null && clientIds.has(t.clientId)),
        )
        .sort((a, b) => (a.dueAt || "").localeCompare(b.dueAt || ""))
    : [];

  const worksheets =
    perms.sendWorksheet || perms.manageTasks
      ? [...worksheetRows]
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .slice(0, 30)
      : [];

  const worksheetDeliveries =
    perms.sendWorksheet || perms.manageTasks
      ? [...worksheetDeliveryRows]
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .slice(0, 120)
      : [];

  const allReraProjects = perms.manageRera
    ? (raw.ReraProjects ?? [])
        .map((r, i) => rowToReraProject(r, i))
        .sort((a, b) =>
          (b.registrationDate || "").localeCompare(a.registrationDate || ""),
        )
    : [];
  const reraProjects = options?.includeAllRera
    ? allReraProjects
    : allReraProjects.slice(0, 200);

  const hasUnitAccess =
    perms.manageInventory ||
    perms.manageCommission ||
    effectiveViewAllClients ||
    perms.bookVisits ||
    perms.closeDeals;

  const propertyById = new Map(properties.map((p) => [p.id, p]));
  const unitDetailsByUnitId = new Map<number, UnitDetailRow>();
  if (hasUnitAccess) {
    (raw.UnitDetails ?? []).forEach((r, i) => {
      const det = rowToUnitDetail(r, i);
      if (det.unitId > 0) unitDetailsByUnitId.set(det.unitId, det);
    });
  }

  const clientById = new Map(allClients.map((c) => [c.id, c]));
  const leadById = new Map(allLeads.map((l) => [l.id, l]));
  const activeInterestsByUnitId = new Map<number, UnitInterest[]>();
  if (hasUnitAccess) {
    (raw.UnitInterests ?? []).forEach((r, i) => {
      const entry = rowToUnitInterest(r, i);
      if (entry.unitId <= 0 || entry.status !== "Interested") return;
      const client = entry.clientId ? clientById.get(entry.clientId) : undefined;
      const lead = entry.leadId ? leadById.get(entry.leadId) : undefined;
      const enriched: UnitInterest = {
        ...entry,
        buyerName: client?.name || lead?.name || "Buyer",
        buyerPhone: client?.phone || lead?.phone || "",
      };
      const list = activeInterestsByUnitId.get(entry.unitId);
      if (list) list.push(enriched);
      else activeInterestsByUnitId.set(entry.unitId, [enriched]);
    });
  }

  const units = hasUnitAccess
    ? (raw.Units ?? []).map((r, i) => rowToUnit(r, i)).map((u) => {
        const canSeeFinancial =
          (perms.manageCommission || perms.viewFinancials) &&
          currentMember.role !== "Channel Partner";
        const canSeeBuyer =
          canSeeFinancial ||
          effectiveViewAllClients ||
          (u.buyerLeadId !== null && leadIds.has(u.buyerLeadId)) ||
          (u.clientId !== null && clientIds.has(u.clientId));
        const scopedUnit = canSeeFinancial
          ? u
          : {
              ...u,
              commissionAmount: 0,
              commissionStatus: "",
              ...(canSeeBuyer
                ? {}
                : {
                    buyerLeadId: null,
                    clientId: null,
                    quotationId: null,
                    agreementValue: 0,
                    notes: "",
                  }),
            };

        const prop = propertyById.get(scopedUnit.propertyId);
        const det = unitDetailsByUnitId.get(scopedUnit.id);
        const unitInterests = activeInterestsByUnitId.get(scopedUnit.id) ?? [];
        const scopedInterests = effectiveViewAllClients
          ? unitInterests
          : unitInterests.filter((entry) => {
              if (entry.clientId !== null || entry.leadId !== null) {
                return (
                  (entry.clientId !== null && clientIds.has(entry.clientId)) ||
                  (entry.leadId !== null && leadIds.has(entry.leadId))
                );
              }
              return entry.memberId === currentMember.id;
            });

        return {
          ...scopedUnit,
          category: det?.category || prop?.category || "Residential",
          type: det?.type || prop?.type || "Apartment",
          description:
            det?.description || scopedUnit.notes || prop?.description || "",
          amenities: det?.amenities?.length
            ? det.amenities
            : (prop?.amenities ?? []),
          paymentMilestones: det?.paymentMilestones?.length
            ? det.paymentMilestones
            : (prop?.paymentMilestones ?? []),
          interestedCount: unitInterests.length,
          interestedBuyers: scopedInterests,
        };
      })
    : [];
  const reraImports = perms.manageRera
    ? (raw.ReraImports ?? [])
        .map((r) => ({
          id: Number(r.id), batchId: r.batch_id || "", fileName: r.file_name || "", startedAt: r.started_at || "",
          total: Number(r.rows_total || 0), inserted: Number(r.inserted || 0), merged: Number(r.merged || 0),
          skipped: Number(r.skipped || 0), failed: Number(r.failed || 0), status: r.status || "",
          fileType: r.file_type || "",
          actorName: r.actor_name || "",
          errors: (() => { try { return JSON.parse(r.error_log_json || "[]"); } catch { return []; } })(),
        }))
        .sort((a, b) => b.id - a.id)
        .slice(0, 20)
    : [];
  const leadExtras: Record<number, LeadExtra> = {};
  for (const r of raw.Leads ?? []) {
    const id = Number(r.id);
    if (!leadIds.has(id)) continue;
    leadExtras[id] = { nextFollowupAt: r.next_followup_at || "", lostReason: r.lost_reason || "", unitId: Number(r.unit_id) > 0 ? Number(r.unit_id) : null, bookingDate: r.booking_date || "", closedAt: r.closed_at || "" };
  }

  const scopedPartners =
    perms.managePartnerProfile || perms.manageAccess ? partnerProfiles : [];

  const opsTeam =
    perms.sendWorksheet || perms.manageTasks ? team : [];

  const developers =
    perms.viewReports ||
    perms.manageInventory ||
    perms.managePartnerProfile ||
    perms.manageCommission ||
    financeAccess
      ? (raw.Developers ?? [])
          .map((r, i) => rowToDeveloper(r, i))
          .map((d) =>
            perms.manageCommission || perms.managePartnerProfile || perms.viewFinancials
              ? d
              : { ...d, gstin: "", pan: "", billingEmail: "", address: "", notes: "" },
          )
          .sort((a, b) => a.id - b.id)
      : [];

  const commissionAgreements =
    perms.manageCommission ||
    perms.managePartnerProfile ||
    financeAccess
      ? (raw.CommissionAgreements ?? [])
          .map((r, i) => rowToCommissionAgreement(r, i))
          .sort((a, b) => a.developerId - b.developerId || a.id - b.id)
      : [];

  const parsedInvoices = (raw.Invoices ?? []).map((r, i) =>
    rowToInvoice(r, i),
  );
  const invoices =
    financeAccess || perms.viewReports
      ? parsedInvoices
          .map((x) => x.invoice)
          .filter((inv) =>
            effectiveViewAllClients
              ? true
              : (inv.clientId !== null && clientIds.has(inv.clientId)) ||
                inv.createdById === currentMember.id,
          )
          .sort(
            (a, b) =>
              b.issueDate.localeCompare(a.issueDate) || b.id - a.id,
          )
      : [];
  const invoiceIds = new Set(invoices.map((i) => i.id));
  const invoiceItems = invoiceIds.size
    ? parsedInvoices
        .flatMap((x) => x.items)
        .filter((item) => invoiceIds.has(item.invoiceId))
        .sort((a, b) => a.sortOrder - b.sortOrder)
    : [];

  const receipts = invoiceIds.size
    ? (raw.Receipts ?? [])
        .map((r, i) => rowToReceipt(r, i))
        .filter((r) => invoiceIds.has(r.invoiceId))
        .sort(
          (a, b) =>
            b.receivedAt.localeCompare(a.receivedAt) || b.id - a.id,
        )
    : [];

  const dealTasks = (raw.DealTasks ?? [])
    .map((r, i) => rowToDealTask(r, i))
    .filter((d) =>
      effectiveViewAllClients
        ? leadIds.size > 0
          ? leadIds.has(d.leadId)
          : true
        : d.assigneeId === currentMember.id,
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const propertyPhotos = (raw.PropertyPhotos ?? [])
    .map((r, i) => {
      const m = rowToPropertyPhoto(r, i);
      return {
        id: m.id,
        propertyId: m.propertyId,
        name: m.name,
        mimeType: m.mimeType,
        size: m.size,
        caption: m.caption,
        sortOrder: m.sortOrder,
        isCover: m.isCover,
        createdAt: m.createdAt,
      };
    })
    .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);

  return {
    finance: {
      profiles: loanProfiles,
      lenders: lenderRows,
      applications: loanApplications,
      documents: vaultDocuments,
      events: financeEvents,
      vaultReady: vaultConfigured(),
      privateWorkspace: true,
    },
    operations: {
      quotations,
      quotationItems,
      tasks,
      dealTasks,
      propertyPhotos,
      invoiceSettings: invoiceSettingsRow,
      worksheets,
      worksheetDeliveries,
      reraProjects,
      partnerProfiles: scopedPartners,
      team: opsTeam,
      developers,
      commissionAgreements,
      invoices,
      invoiceItems,
      receipts,
      units,
      reraImports,
      leadExtras,
      reraFeedConfigured: !!process.env.RERA_FEED_URL,
      worksheetTemplate: !!process.env.WHATSAPP_WORKSHEET_TEMPLATE,
    },
    privateAccess: true,
    leads,
    clients,
    properties,
    visits,
    activities,
    stageChanges,
    followUps,
    members: team,
    currentMember,
    settings: workspaceSettings,
    permissions: perms,
    permissionsByRole,
    business: {
      ...baseBusiness,
      completion: computeBusinessCompletion(baseBusiness),
    },
    integrations: integrationRows,
    audit: auditLog,
    now: new Date().toISOString(),
    connections: {
      "Meta Ads": !!(
        process.env.META_ACCESS_TOKEN &&
        process.env.META_APP_SECRET &&
        process.env.META_VERIFY_TOKEN
      ),
      "Google Ads": !!process.env.GOOGLE_LEAD_KEY,
      Website: !!process.env.LEAD_WEBHOOK_SECRET,
      "Property portal": !!process.env.LEAD_WEBHOOK_SECRET,
      WhatsApp: !!(
        process.env.WHATSAPP_TOKEN &&
        process.env.WHATSAPP_PHONE_ID &&
        process.env.META_APP_SECRET &&
        process.env.META_VERIFY_TOKEN
      ),
    },
  };
}
