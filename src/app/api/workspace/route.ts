import {
  envManagedEmail,
  hashPassword,
  passwordProblem,
  resolveViewer,
} from "@/lib/access";
import {
  capture,
  followupLead,
  receiveReply,
  sendWhatsApp,
} from "@/lib/automation";
import {
  applyWhatsAppFromProfile,
  ASSIGNMENT_STRATEGIES,
  CLIENT_STATUS,
  CLIENT_TYPES,
  linkClientForLead,
} from "@/lib/business";
import { checkStageMove } from "@/lib/deal-rules";
import { openDealTask } from "@/lib/deal-task";
import { closeLeadUnit, moveLeadStage, scheduleLeadFollowup } from "@/lib/deal-store";
import { normalizeLoan, saveLoanProfile } from "@/lib/finance-service";
import {
  CATEGORY_TYPES,
  COLORS,
  FOLLOWUP_KINDS,
  money,
  normalizeStage,
  PROPERTY_CATEGORIES,
  SOURCES,
  STAGES,
} from "@/lib/model";
import { samePhone } from "@/lib/phone";
import {
  adminPermission,
  effectiveRolePermission,
  PERMISSION_KEYS,
  ROLES,
  type Permission,
} from "@/lib/permissions";
import {
  invalidateSheetCache,
  isSheetQuotaError,
  SHEET_QUOTA_ERROR_MESSAGE,
  withSheetLock,
  withSheetRequestCache,
} from "@/lib/sheets-db";
import {
  addAudit,
  bookUnitAtomic,
  createActivity,
  createClient,
  createFollowUp,
  createLead,
  createMember,
  createProperty,
  createStageChange,
  createVisit,
  deleteActivitiesByLeadId,
  deleteClient,
  deleteDealTasksByLeadId,
  deleteFinanceEventsByClientId,
  deleteFollowUpsByLeadId,
  deleteLead,
  deleteLoanApplicationsByClientId,
  deleteLoanProfilesByClientId,
  deleteMember,
  deleteProperty,
  deletePropertyPhotosByPropertyId,
  deleteQuotation,
  deleteStageChangesByLeadId,
  deleteTask,
  deleteVaultDocumentsByClientId,
  deleteVisit,
  deleteVisitsByLeadId,
  findClientById,
  findDealTaskByLeadId,
  findDeveloperById,
  findFollowUpById,
  findLeadById,
  findMemberById,
  findPropertyById,
  findUnitById,
  findVisitById,
  getPermissionsMatrix,
  getSettings,
  listClients,
  listDealTasks,
  listInvoices,
  listLeads,
  listMembersRaw,
  listQuotations,
  listTasks,
  listUnits,
  listVisits,
  savePermissionRole,
  saveSettings,
  syncOpenFollowUpsAssignee,
  updateClient,
  updateDealTask,
  updateFollowUp,
  updateInvoice,
  updateLead,
  updateMember,
  updateProperty,
  updateTask,
  updateVisit,
  UnitStoreError,
  type LeadRow,
  type MemberRow,
} from "@/lib/sheets-store";
import { ensureWorkspace, loadWorkspace } from "@/lib/workspace";
import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";

export const dynamic = "force-dynamic";

function sameOrigin(req: NextRequest): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return true;
  try {
    const originHost = new URL(origin).host;
    return (
      originHost === req.headers.get("host") ||
      originHost === req.headers.get("x-forwarded-host")
    );
  } catch {
    return false;
  }
}

const text = (v: unknown, max = 5000) =>
  String(v ?? "")
    .trim()
    .slice(0, max);

const num = (v: unknown, max = 2000000000) =>
  Math.min(max, Math.max(0, Math.round(Number(v) || 0)));

function demand(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const PROPERTY_PRESET_IMAGES = [
  "palm-grove",
  "skyline",
  "cedar",
  "parkside",
  "olive",
  "brookfield",
];

function resolvePropertyImage(
  raw: unknown,
  fallback = "/images/cedar.jpg",
): string {
  const s = text(raw, 300);
  if (!s) return fallback;
  if (PROPERTY_PRESET_IMAGES.includes(s)) return `/images/${s}.jpg`;
  if (s.startsWith("/images/") || s.startsWith("/api/photos")) return s;
  return fallback;
}

export async function GET(req: NextRequest) {
  return withSheetRequestCache(async () => {
    try {
      const id = await resolveViewer(req.cookies);
      if (id === null) {
        return NextResponse.json(
          { error: "Please sign in to your private workspace." },
          { status: 401 },
        );
      }
      return NextResponse.json(await loadWorkspace(id), {
        headers: { "Cache-Control": "no-store" },
      });
    } catch (error) {
      if (isSheetQuotaError(error)) {
        return NextResponse.json(
          { error: SHEET_QUOTA_ERROR_MESSAGE },
          { status: 429 },
        );
      }
      return NextResponse.json(
        { error: "Could not load workspace. Please try again." },
        { status: 500 },
      );
    }
  });
}

export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) {
    return NextResponse.json(
      { error: "Forbidden origin." },
      { status: 403 },
    );
  }

  return withSheetRequestCache(async () => {
    try {
    const viewer = await resolveViewer(req.cookies);
    if (viewer === null) {
      return NextResponse.json(
        { error: "Your session expired. Sign in again." },
        { status: 401 },
      );
    }

    const { action, payload: p = {} } = await req.json();

    if (action === "view.switch") {
      return NextResponse.json(
        { error: "Live workspace accounts cannot switch identities." },
        { status: 403 },
      );
    }

    await ensureWorkspace();
    const user = await findMemberById(viewer);
    if (!user || !user.active) {
      return NextResponse.json(
        { error: "Authentication required." },
        { status: 401 },
      );
    }
    const admin = user.role === "Admin";

    if (
      ["member.add", "member.edit", "member.update", "member.delete"].includes(
        action,
      ) &&
      !admin
    ) {
      return NextResponse.json(
        { error: "Only administrators can manage user accounts." },
        { status: 403 },
      );
    }

    let id: number | undefined;
    let message = "Changes saved";

    const stored = admin
      ? undefined
      : (await getPermissionsMatrix()).find((r) => r.role === user.role);
    const perms = effectiveRolePermission(user.role, stored);

    const allow = (key: keyof Permission, what: string = String(key)) =>
      demand(
        perms[key] === true,
        `Your ${user.role} access does not include: ${String(what)}. Ask an administrator.`,
      );

    const log = async (actionName: string, detail: string) => {
      await addAudit(user.id, user.name, actionName, detail);
    };

    const findClient = async (value: unknown) => {
      const client = await findClientById(num(value));
      demand(client, "Master client not found.");
      demand(
        perms.viewAllClients || client.ownerId === user.id,
        "This client is outside your assigned book.",
      );
      return client;
    };

    const findLead = async (value: unknown) => {
      const lead = await findLeadById(num(value));
      demand(
        lead && (admin || lead.memberId === user.id),
        "Lead not available in this workspace view.",
      );
      return lead;
    };

    if (action === "lead.add") {
      demand(text(p.name, 120), "Enter a lead name.");
      const phone = text(p.phone, 30).replace(/[^+\d]/g, "");
      const email = text(p.email, 250).toLowerCase();
      demand(phone || email, "Add a phone number or email address.");
      demand(
        !phone || /^\+?\d{7,16}$/.test(phone),
        "Enter a valid phone number including country code.",
      );
      demand(
        !email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),
        "Enter a valid email address.",
      );

      const memberId = admin && p.memberId ? num(p.memberId) : user.id;
      const duplicate = (await listLeads()).find(
        (l) =>
          !["Deal closed", "Cancelled"].includes(normalizeStage(l.stage)) &&
          (samePhone(l.phone, phone) || (!!email && l.email.toLowerCase() === email)),
      );
      demand(
        !duplicate,
        duplicate && (admin || duplicate.memberId === user.id)
          ? `An open lead for this contact already exists: ${duplicate.name}.`
          : "An open lead for this contact already exists with another team member. Ask the Master to reassign it.",
      );
      const lead = await createLead({
        name: text(p.name, 120),
        phone,
        email,
        source: [...SOURCES, "Referral", "Manual", "WhatsApp"].includes(p.source)
          ? p.source
          : "Manual",
        stage: "New",
        memberId,
        clientId: null,
        budget: num(p.budget),
        location: text(p.location, 100),
        beds: num(p.beds, 30),
        area: num(p.area, 1000000),
        unread: true,
        consent: p.consent === true,
        demo: false,
        externalId: null,
        lastInboundAt: null,
        lastContactAt: null,
        lastFollowupAt: null,
        color: COLORS[Math.floor(Math.random() * COLORS.length)],
      });

      await createActivity({
        leadId: lead.id,
        clientId: null,
        memberId: user.id,
        kind: "event",
        body: `Lead added by ${user.name}.`,
        status: "Recorded",
        externalId: null,
      });

      const prefs = await getSettings();
      if (lead.consent && prefs.qualify && lead.phone) {
        await sendWhatsApp(
          lead,
          `Hi ${lead.name.split(" ")[0]}, thank you for your enquiry! Tell us your preferred location, budget, and number of bedrooms to find your next home.`,
          "outbound",
          `welcome:${lead.id}`,
          process.env.WHATSAPP_WELCOME_TEMPLATE,
        );
      }

      const master = await linkClientForLead({
        name: lead.name,
        email: lead.email,
        phone: lead.phone,
        source: lead.source,
        consent: lead.consent,
        ownerId: lead.memberId,
        location: lead.location,
        budget: lead.budget,
        beds: lead.beds,
        area: lead.area,
        color: lead.color,
      });
      if (master) {
        await updateLead(lead.id, { clientId: master.id });
      }
      await log(
        "Lead added",
        `${lead.name} added from ${lead.source}; master client #${master?.id ?? "new"} linked.`,
      );
      await openDealTask(
        {
          id: lead.id,
          name: lead.name,
          clientId: master?.id ?? null,
          memberId: lead.memberId,
          stage: lead.stage,
        },
        user.id,
      );
      id = lead.id;
      message = "Lead added to your inbox and linked to master clients";
    } else if (action === "lead.read") {
      const l = await findLead(p.id);
      await updateLead(l.id, { unread: false });
    } else if (action === "lead.stage") {
      const l = await findLead(p.id);
      const targetStage = normalizeStage(p.stage);
      demand(
        (STAGES as readonly string[]).includes(targetStage),
        "Choose an available pipeline stage.",
      );
      if (targetStage === "Deal closed") allow("closeDeals", "Close deals");
      const unitId = p.unitId
        ? num(p.unitId)
        : (l.activeUnitId ?? l.unitId ?? null);
      if (targetStage === "Booked" && unitId) {
        demand(
          user.role !== "Channel Partner" &&
            (perms.closeDeals || perms.manageBilling),
          `Your ${user.role} access does not include: Close deals or Manage billing.`,
        );
      }
      const reason = text(p.reason, 600);
      demand(
        reason.length >= 3,
        "Add a short note explaining why this lead is moving stage.",
      );
      const lostReason = text(p.lostReason, 300);
      const stageCheck = checkStageMove(l.stage, targetStage, reason, {
        unitId: unitId ? String(unitId) : undefined,
        lostReason,
      });
      demand(stageCheck.ok, stageCheck.ok ? "" : stageCheck.error);
      if (targetStage === "Booked" && unitId) {
        const unit = await findUnitById(unitId);
        demand(unit, "Unit not found.");
        const alreadyBookedToSameLead =
          unit.status === "Booked" && unit.buyerLeadId === l.id;
        if (!alreadyBookedToSameLead) {
          await bookUnitAtomic({
            unitId: unit.id,
            leadId: l.id,
            clientId: l.clientId,
            actorId: user.id,
          });
        }
      } else if (p.unitId && unitId) {
        const unit = await findUnitById(unitId);
        demand(unit, "Unit not found.");
        demand(
          !unit.buyerLeadId ||
            unit.buyerLeadId === l.id ||
            unit.status === "Available" ||
            unit.status === "On hold",
          "That unit is already booked for another buyer.",
        );
      }
      await moveLeadStage({
        leadId: l.id,
        to: targetStage,
        reason,
        lostReason,
        actorId: user.id,
        unitId,
      });
      const nowIso = new Date().toISOString();
      const prevStageMs = Date.parse(l.stageUpdatedAt || l.createdAt);
      const durationHours = Number.isFinite(prevStageMs)
        ? Math.max(0, Math.round((Date.now() - prevStageMs) / 3600000))
        : null;
      const changed = normalizeStage(l.stage) !== targetStage;
      const leadPatch: Partial<LeadRow> = { stage: targetStage };
      if (changed) leadPatch.stageUpdatedAt = nowIso;
      if (unitId && targetStage !== "Cancelled") {
        leadPatch.activeUnitId = unitId;
        leadPatch.unitId = unitId;
      }
      await updateLead(l.id, leadPatch);
      if (changed) {
        const propertyId = p.propertyId ? num(p.propertyId) : null;
        const checklistJson =
          typeof p.checklistJson === "string"
            ? p.checklistJson.slice(0, 4000)
            : Array.isArray(p.checklist)
              ? JSON.stringify(p.checklist).slice(0, 4000)
              : "";
        await createStageChange({
          leadId: l.id,
          fromStage: l.stage,
          toStage: targetStage,
          reason,
          actorId: user.id,
          propertyId,
          unitId,
          checklistJson,
          durationHours,
          note: reason,
          nextFollowupAt: p.nextFollowupAt
            ? text(p.nextFollowupAt, 40)
            : null,
        });
        const dealTask = await findDealTaskByLeadId(l.id);
        if (dealTask) {
          await updateDealTask(dealTask.id, {
            stage: targetStage,
            status:
              targetStage === "Deal closed" || targetStage === "Cancelled"
                ? "Closed"
                : dealTask.status,
            updatedAt: nowIso,
          });
        }
      }
      await createActivity({
        leadId: l.id,
        clientId: l.clientId,
        memberId: user.id,
        kind: "event",
        body: changed
          ? `${user.name} moved this lead from ${l.stage} to ${targetStage}. Reason: ${reason}`
          : `Stage note updated: ${reason}`,
        status: "Recorded",
        externalId: null,
      });
      if (
        changed &&
        targetStage === "Deal closed" &&
        (l.activeUnitId || l.unitId || unitId)
      ) {
        await closeLeadUnit(l.id, user.id);
      }
      if (
        changed &&
        p.nextFollowupAt &&
        targetStage !== "Deal closed" &&
        targetStage !== "Cancelled" &&
        targetStage !== "On hold"
      ) {
        await scheduleLeadFollowup({
          leadId: l.id,
          clientId: l.clientId,
          dueAt: text(p.nextFollowupAt, 40),
          note: reason,
          assigneeId: l.memberId ?? user.id,
          actorId: user.id,
          stageAtCreation: targetStage,
        });
      }
      message = `Lead moved to ${targetStage}`;
    } else if (action === "lead.requirements") {
      const l = await findLead(p.id);
      await updateLead(l.id, {
        budget: num(p.budget),
        location: text(p.location, 100),
        beds: num(p.beds, 30),
        area: num(p.area, 1000000),
        consent: p.consent === true,
      });
      await createActivity({
        leadId: l.id,
        clientId: l.clientId,
        memberId: user.id,
        kind: "event",
        body: "Property requirements updated. Inventory matches recalculated.",
        status: "Recorded",
        externalId: null,
      });
      message = "Requirements and matches updated";
    } else if (action === "lead.note") {
      const l = await findLead(p.id);
      demand(text(p.body), "Write a note before saving.");
      await createActivity({
        leadId: l.id,
        clientId: l.clientId,
        memberId: user.id,
        kind: p.kind === "call" ? "call" : "note",
        body: text(p.body),
        status: "Recorded",
        externalId: null,
      });
      if (p.kind === "call") {
        await updateLead(l.id, { lastContactAt: new Date().toISOString() });
      }
      message =
        p.kind === "call"
          ? "Call note saved"
          : "Note saved to the lead profile";
    } else if (action === "lead.message" || action === "lead.share") {
      allow("messageClients", "Message clients");
      const l = await findLead(p.id);
      demand(l.phone, "Add a phone number to use WhatsApp.");
      let body = text(p.body);
      if (action === "lead.share") {
        const prop = await findPropertyById(num(p.propertyId));
        demand(prop?.available, "This property is not available.");
        const projectUnits = (await listUnits()).filter((u) => u.propertyId === prop.id);
        demand(
          !projectUnits.length || projectUnits.some((u) => u.status === "Available"),
          "Every unit in this property is held, booked or sold.",
        );
        body = `Hi ${l.name.split(" ")[0]}, take a look at ${prop.name}:\n${prop.beds} BHK · ${prop.area.toLocaleString()} sq ft · ${prop.location}, ${prop.city}\nPrice: ${money(prop.price)}\n\nWould you like to arrange a site visit?`;
      }
      demand(body, "Write a message before sending.");
      const status = await sendWhatsApp(l, body);
      message =
        status === "Sent"
          ? "WhatsApp message sent"
          : status === "Failed"
            ? "Provider rejected the message. See the activity log."
            : "WhatsApp draft saved to the lead profile";
    } else if (action === "lead.reply") {
      allow("messageClients", "Message clients");
      const l = await findLead(p.id);
      demand(l.demo, "Reply simulation is only available for sample leads.");
      demand(text(p.body), "Enter a sample reply.");
      await receiveReply(l, text(p.body), `test:${randomUUID()}`);
      message = "Sample reply processed and requirements updated";
    } else if (action === "lead.followup") {
      allow("messageClients", "Message clients");
      const l = await findLead(p.id);
      const status = await followupLead(l, true);
      message =
        status === "Draft"
          ? "Follow-up draft saved"
          : `Follow-up: ${status.toLowerCase()}`;
    } else if (action === "lead.delete") {
      demand(admin, "Only the Master can delete leads. Mark the lead as lost instead.");
      const l = await findLead(p.id);
      const hasActiveUnit = (await listUnits()).some(
        (u) => u.status !== "Available" && u.buyerLeadId === l.id,
      );
      demand(
        !hasActiveUnit,
        "Release or reassign active On hold / Booked / Sold units before deleting this buyer/lead.",
      );
      await deleteLead(l.id);
      await Promise.all([
        deleteActivitiesByLeadId(l.id),
        deleteVisitsByLeadId(l.id),
        deleteStageChangesByLeadId(l.id),
        deleteDealTasksByLeadId(l.id),
        deleteFollowUpsByLeadId(l.id),
      ]);
      const allTasks = await listTasks();
      for (const t of allTasks) {
        if (t.relatedType === "lead" && t.relatedId === l.id) {
          await deleteTask(t.id);
        }
      }
      await log(
        "Lead deleted",
        `${l.name} (#${l.id}) and associated activities/visits removed.`,
      );
      id = l.id;
      message = "Lead deleted";
    } else if (action === "followup.schedule") {
      const lead = await findLeadById(num(p.leadId));
      demand(
        lead &&
          (admin ||
            lead.memberId === user.id ||
            (perms.manageTasks && perms.viewAllClients)),
        "Lead not available in this workspace view.",
      );
      demand(
        perms.manageTasks || lead.memberId === user.id,
        "Your role cannot schedule follow-ups for this lead.",
      );
      const rawAt = text(p.scheduledAt ?? p.dueAt, 40);
      const dt = new Date(rawAt);
      demand(
        rawAt && Number.isFinite(+dt) && +dt > Date.now() - 60000,
        "Choose a valid future follow-up date and time.",
      );
      const kind = (FOLLOWUP_KINDS as readonly string[]).includes(p.kind)
        ? (p.kind as string)
        : "Call";
      const title = text(p.title, 180) || `${kind} — ${lead.name}`;
      const rawRemind = Number(p.remindBeforeMins);
      const remindBeforeMins = [0, 15, 60, 1440].includes(rawRemind)
        ? rawRemind
        : 15;
      const note = text(p.note, 1000);
      const assigneeId = p.assigneeId
        ? num(p.assigneeId)
        : (lead.memberId || user.id);
      if (p.assigneeId) {
        const assignee = await findMemberById(assigneeId);
        demand(assignee && assignee.active, "Choose an active assignee.");
      }
      const fu = await createFollowUp({
        leadId: lead.id,
        clientId: lead.clientId,
        assigneeId,
        kind,
        title,
        scheduledAt: dt.toISOString(),
        remindBeforeMins,
        status: "Scheduled",
        snoozedUntil: null,
        snoozeCount: 0,
        stageAtCreation: lead.stage,
        note,
        outcome: "",
        completedAt: null,
        createdById: user.id,
      });
      await createActivity({
        leadId: lead.id,
        clientId: lead.clientId,
        memberId: user.id,
        kind: "event",
        body: `Follow-up scheduled (${kind}): ${title} for ${dt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST.`,
        status: "Recorded",
        externalId: null,
      });
      id = fu.id;
      message = "Follow-up scheduled";
    } else if (action === "followup.complete") {
      const fu = await findFollowUpById(num(p.id));
      demand(fu, "Follow-up not found.");
      const lead = await findLeadById(fu.leadId);
      demand(
        lead &&
          (admin ||
            lead.memberId === user.id ||
            (perms.manageTasks && perms.viewAllClients)),
        "Lead not available in this workspace view.",
      );
      demand(
        perms.manageTasks ||
          lead.memberId === user.id ||
          fu.assigneeId === user.id,
        "Your role cannot complete this follow-up.",
      );
      demand(
        !["Completed", "Cancelled"].includes(fu.status),
        "Follow-up is already closed.",
      );
      const outcome = text(p.outcome, 1000);
      demand(
        outcome.length >= 3,
        "Add a short outcome (at least 3 characters) before completing.",
      );
      const nextRaw = text(p.nextScheduledAt ?? p.nextDueAt, 40);
      let nextDt: Date | null = null;
      if (nextRaw) {
        nextDt = new Date(nextRaw);
        demand(
          Number.isFinite(+nextDt) && +nextDt > Date.now() - 60000,
          "Next follow-up must be in the future.",
        );
      }
      const nowIso = new Date().toISOString();
      const prevTimestamps = new Set(
        [fu.scheduledAt, fu.snoozedUntil]
          .filter((v): v is string => !!v)
          .map((v) => Date.parse(v))
          .filter(Number.isFinite),
      );
      if (prevTimestamps.size > 0) {
        const openTasks = (await listTasks()).filter(
          (t) =>
            t.category === "Follow-up" &&
            t.relatedType === "lead" &&
            t.relatedId === fu.leadId &&
            ["Pending", "In progress"].includes(t.status) &&
            !!t.dueAt &&
            Number.isFinite(Date.parse(t.dueAt)) &&
            prevTimestamps.has(Date.parse(t.dueAt)),
        );
        const exactTitleTasks = openTasks.filter(
          (t) => !fu.title || !t.title || t.title === fu.title,
        );
        const matchedTasks = exactTitleTasks.length > 0 ? exactTitleTasks : openTasks;
        for (const t of matchedTasks) {
          await updateTask(t.id, { status: "Completed", completedAt: nowIso });
        }
      }
      await updateFollowUp(fu.id, {
        status: "Completed",
        outcome,
        completedAt: nowIso,
      });
      if (fu.kind === "Call" || fu.kind === "WhatsApp") {
        await updateLead(lead.id, { lastContactAt: nowIso });
      }
      await createActivity({
        leadId: lead.id,
        clientId: lead.clientId,
        memberId: user.id,
        kind: fu.kind === "Call" ? "call" : "event",
        body: `Completed ${fu.kind.toLowerCase()} follow-up "${fu.title}": ${outcome}`,
        status: "Recorded",
        externalId: null,
      });
      let nextFuId: number | null = null;
      if (nextDt) {
        const nextKind = (FOLLOWUP_KINDS as readonly string[]).includes(
          p.nextKind,
        )
          ? (p.nextKind as string)
          : fu.kind;
        const nextTitle =
          text(p.nextTitle, 180) || `${nextKind} — ${lead.name}`;
        const rawNextRemind = Number(p.nextRemindBeforeMins);
        const nextRemindBeforeMins = [0, 15, 60, 1440].includes(rawNextRemind)
          ? rawNextRemind
          : fu.remindBeforeMins;
        const nextFu = await createFollowUp({
          leadId: lead.id,
          clientId: lead.clientId,
          assigneeId: fu.assigneeId ?? lead.memberId ?? user.id,
          kind: nextKind,
          title: nextTitle,
          scheduledAt: nextDt.toISOString(),
          remindBeforeMins: nextRemindBeforeMins,
          status: "Scheduled",
          snoozedUntil: null,
          snoozeCount: 0,
          stageAtCreation: lead.stage,
          note: text(p.nextNote, 1000),
          outcome: "",
          completedAt: null,
          createdById: user.id,
        });
        nextFuId = nextFu.id;
      }
      id = nextFuId ?? fu.id;
      message = nextDt
        ? "Follow-up completed and next follow-up scheduled"
        : "Follow-up completed";
    } else if (action === "followup.snooze") {
      const fu = await findFollowUpById(num(p.id));
      demand(fu, "Follow-up not found.");
      const lead = await findLeadById(fu.leadId);
      demand(
        lead &&
          (admin ||
            lead.memberId === user.id ||
            (perms.manageTasks && perms.viewAllClients)),
        "Lead not available in this workspace view.",
      );
      demand(
        perms.manageTasks ||
          lead.memberId === user.id ||
          fu.assigneeId === user.id,
        "Your role cannot snooze this follow-up.",
      );
      demand(
        ["Scheduled", "Snoozed", "Missed"].includes(fu.status),
        "Only open or missed follow-ups can be snoozed.",
      );
      const rawUntil = text(p.snoozedUntil ?? p.dueAt ?? p.scheduledAt, 40);
      const dt = new Date(rawUntil);
      demand(
        rawUntil && Number.isFinite(+dt) && +dt > Date.now(),
        "Choose a future snooze date and time.",
      );
      const reason = text(p.reason ?? p.note, 500);
      const snoozedIso = dt.toISOString();
      const prevTimestamps = new Set(
        [fu.scheduledAt, fu.snoozedUntil]
          .filter((v): v is string => !!v)
          .map((v) => Date.parse(v))
          .filter(Number.isFinite),
      );
      if (prevTimestamps.size > 0) {
        const openTasks = (await listTasks()).filter(
          (t) =>
            t.category === "Follow-up" &&
            t.relatedType === "lead" &&
            t.relatedId === fu.leadId &&
            ["Pending", "In progress"].includes(t.status) &&
            !!t.dueAt &&
            Number.isFinite(Date.parse(t.dueAt)) &&
            prevTimestamps.has(Date.parse(t.dueAt)),
        );
        const exactTitleTasks = openTasks.filter(
          (t) => !fu.title || !t.title || t.title === fu.title,
        );
        const matchedTasks = exactTitleTasks.length > 0 ? exactTitleTasks : openTasks;
        for (const t of matchedTasks) {
          await updateTask(t.id, { dueAt: snoozedIso });
        }
      }
      await updateFollowUp(fu.id, {
        status: "Snoozed",
        snoozedUntil: snoozedIso,
        snoozeCount: (fu.snoozeCount || 0) + 1,
        ...(reason ? { note: reason } : {}),
      });
      await createActivity({
        leadId: lead.id,
        clientId: lead.clientId,
        memberId: user.id,
        kind: "event",
        body: `Follow-up "${fu.title}" snoozed to ${dt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST${reason ? ` (${reason})` : ""}.`,
        status: "Recorded",
        externalId: null,
      });
      id = fu.id;
      message = "Follow-up snoozed";
    } else if (action === "followup.cancel") {
      const fu = await findFollowUpById(num(p.id));
      demand(fu, "Follow-up not found.");
      const lead = await findLeadById(fu.leadId);
      demand(
        lead &&
          (admin ||
            lead.memberId === user.id ||
            (perms.manageTasks && perms.viewAllClients)),
        "Lead not available in this workspace view.",
      );
      demand(
        perms.manageTasks ||
          lead.memberId === user.id ||
          fu.assigneeId === user.id,
        "Your role cannot cancel this follow-up.",
      );
      demand(
        !["Completed", "Cancelled"].includes(fu.status),
        "Follow-up is already closed.",
      );
      const reason = text(p.reason ?? p.outcome, 500);
      const prevTimestamps = new Set(
        [fu.scheduledAt, fu.snoozedUntil]
          .filter((v): v is string => !!v)
          .map((v) => Date.parse(v))
          .filter(Number.isFinite),
      );
      if (prevTimestamps.size > 0) {
        const openTasks = (await listTasks()).filter(
          (t) =>
            t.category === "Follow-up" &&
            t.relatedType === "lead" &&
            t.relatedId === fu.leadId &&
            ["Pending", "In progress"].includes(t.status) &&
            !!t.dueAt &&
            Number.isFinite(Date.parse(t.dueAt)) &&
            prevTimestamps.has(Date.parse(t.dueAt)),
        );
        const exactTitleTasks = openTasks.filter(
          (t) => !fu.title || !t.title || t.title === fu.title,
        );
        const matchedTasks = exactTitleTasks.length > 0 ? exactTitleTasks : openTasks;
        for (const t of matchedTasks) {
          await updateTask(t.id, { status: "Cancelled" });
        }
      }
      await updateFollowUp(fu.id, {
        status: "Cancelled",
        ...(reason ? { outcome: reason } : {}),
      });
      await createActivity({
        leadId: lead.id,
        clientId: lead.clientId,
        memberId: user.id,
        kind: "event",
        body: `Follow-up "${fu.title}" cancelled${reason ? `: ${reason}` : ""}.`,
        status: "Recorded",
        externalId: null,
      });
      id = fu.id;
      message = "Follow-up cancelled";
    } else if (action === "visit.book") {
      allow("bookVisits", "Book site visits");
      const l = await findLead(p.leadId);
      const prop = await findPropertyById(num(p.propertyId));
      demand(prop?.available, "Choose an available property.");
      const date = new Date(p.scheduledAt);
      demand(
        Number.isFinite(+date) && +date > Date.now() - 60000,
        "Choose a visit time in the future.",
      );
      const visit = await withSheetLock("visit:book", async () => {
        invalidateSheetCache("Visits");
        const allVisits = await listVisits();
        const winStart = +date - 29 * 60000;
        const winEnd = +date + 30 * 60000;
        const conflict = allVisits.some((v) => {
          if (v.status !== "Scheduled" || v.propertyId !== prop.id) return false;
          const t = Date.parse(v.scheduledAt);
          return Number.isFinite(t) && t >= winStart && t < winEnd;
        });
        demand(
          !conflict,
          "This property already has a visit in that time slot. Please choose another time.",
        );
        return createVisit({
          leadId: l.id,
          clientId: l.clientId,
          memberId: l.memberId,
          propertyId: prop.id,
          scheduledAt: date.toISOString(),
          status: "Scheduled",
          note: text(p.note, 1500),
        });
      });
      id = visit.id;
      if (["New", "Contacted", "Interested"].includes(normalizeStage(l.stage))) {
        const nowIso = new Date().toISOString();
        const prevStageMs = Date.parse(l.stageUpdatedAt || l.createdAt);
        const durationHours = Number.isFinite(prevStageMs)
          ? Math.max(0, Math.round((Date.now() - prevStageMs) / 3600000))
          : null;
        await updateLead(l.id, {
          stage: "Site visit",
          stageUpdatedAt: nowIso,
        });
        await createStageChange({
          leadId: l.id,
          fromStage: l.stage,
          toStage: "Site visit",
          reason: "Site visit booked",
          actorId: user.id,
          propertyId: prop.id,
          durationHours,
        });
        const dealTask = await findDealTaskByLeadId(l.id);
        if (dealTask) {
          await updateDealTask(dealTask.id, {
            stage: "Site visit",
            updatedAt: nowIso,
          });
        }
      }
      await createActivity({
        leadId: l.id,
        clientId: l.clientId,
        memberId: user.id,
        kind: "event",
        body: `Site visit booked at ${prop.name} for ${date.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST.`,
        status: "Recorded",
        externalId: null,
      });
      message = "Site visit booked successfully";
    } else if (action === "visit.status") {
      allow("bookVisits", "Book site visits");
      const v = await findVisitById(num(p.id));
      demand(v, "Site visit not found.");
      await findLead(v.leadId);
      demand(
        ["Completed", "Cancelled"].includes(p.status),
        "Invalid visit status.",
      );
      await updateVisit(v.id, { status: p.status });
      await createActivity({
        leadId: v.leadId,
        clientId: null,
        memberId: user.id,
        kind: "event",
        body: `Site visit ${p.status.toLowerCase()} by ${user.name}.`,
        status: "Recorded",
        externalId: null,
      });
      message = `Visit ${p.status.toLowerCase()}`;
    } else if (action === "visit.delete") {
      allow("bookVisits", "Book site visits");
      const v = await findVisitById(num(p.id));
      demand(v, "Site visit not found.");
      await findLead(v.leadId);
      await deleteVisit(v.id);
      await log("Site visit deleted", `Visit #${v.id} removed.`);
      id = v.id;
      message = "Site visit deleted";
    } else if (action === "property.add") {
      allow("manageInventory", "Manage inventory");
      demand(
        text(p.name) && text(p.location) && num(p.price) && num(p.area),
        "Name, location, price, and area are required.",
      );
      const category = PROPERTY_CATEGORIES.includes(p.category as never)
        ? (p.category as string)
        : "Residential";
      const type = (CATEGORY_TYPES[category] as readonly string[]).includes(
        p.type,
      )
        ? text(p.type, 60)
        : CATEGORY_TYPES[category][0];
      demand(
        category !== "Residential" || num(p.beds, 30) >= 0,
        "Enter a valid bedroom count.",
      );
      const developerId = p.developerId ? num(p.developerId) : null;
      if (developerId) {
        const dev = await findDeveloperById(developerId);
        demand(dev, "Choose a valid developer partner.");
      }
      const created = await createProperty({
        name: text(p.name, 120),
        location: text(p.location, 100),
        city: text(p.city, 100) || "Bengaluru",
        category,
        type,
        price: num(p.price),
        beds: num(p.beds, 30),
        baths: num(p.baths, 30),
        area: num(p.area, 1000000),
        carpetArea: num(p.carpetArea, 1000000),
        possession: text(p.possession, 60),
        developerId,
        projectName: text(p.projectName, 160),
        phase: text(p.phase, 60),
        reraNumber: text(p.reraNumber, 60).toUpperCase(),
        image: resolvePropertyImage(p.image, "/images/cedar.jpg"),
        available: p.available === undefined ? true : p.available === true,
        description: text(p.description, 1500),
      });
      id = created.id;
      message = `${created.name} added to inventory`;
    } else if (action === "property.edit") {
      allow("manageInventory", "Manage inventory");
      const prop = await findPropertyById(num(p.id));
      demand(prop, "Property not found.");
      const category = PROPERTY_CATEGORIES.includes(p.category as never)
        ? (p.category as string)
        : prop.category;
      const type = (CATEGORY_TYPES[category] as readonly string[]).includes(
        p.type,
      )
        ? text(p.type, 60)
        : CATEGORY_TYPES[category][0];
      const developerId = p.developerId ? num(p.developerId) : null;
      if (developerId) {
        const dev = await findDeveloperById(developerId);
        demand(dev, "Choose a valid developer partner.");
      }
      const update = {
        name: text(p.name, 120) || prop.name,
        location: text(p.location, 100) || prop.location,
        city: text(p.city, 100) || prop.city,
        category,
        type,
        price: p.price !== undefined ? num(p.price) : prop.price,
        beds: p.beds !== undefined ? num(p.beds, 30) : prop.beds,
        baths: p.baths !== undefined ? num(p.baths, 30) : prop.baths,
        area: p.area !== undefined ? num(p.area, 1000000) : prop.area,
        carpetArea:
          p.carpetArea !== undefined
            ? num(p.carpetArea, 1000000)
            : prop.carpetArea,
        possession:
          p.possession !== undefined
            ? text(p.possession, 60)
            : prop.possession,
        developerId,
        projectName:
          p.projectName !== undefined
            ? text(p.projectName, 160)
            : prop.projectName,
        phase: p.phase !== undefined ? text(p.phase, 60) : prop.phase,
        reraNumber:
          p.reraNumber !== undefined
            ? text(p.reraNumber, 60).toUpperCase()
            : prop.reraNumber,
        image:
          p.image !== undefined
            ? resolvePropertyImage(p.image, prop.image)
            : prop.image,
        description:
          p.description !== undefined
            ? text(p.description, 1500)
            : prop.description,
        available:
          p.available === undefined ? prop.available : p.available === true,
      };
      await updateProperty(prop.id, update);
      id = prop.id;
      message = `${update.name} updated`;
    } else if (action === "property.delete") {
      allow("manageInventory", "Manage inventory");
      const prop = await findPropertyById(num(p.id));
      demand(prop, "Property not found.");
      demand(
        !(await listUnits()).some((u) => u.propertyId === prop.id) &&
          !(await listVisits()).some((v) => v.propertyId === prop.id && v.status === "Scheduled"),
        "This property still has units or scheduled visits. Remove them first, or untick Available to hide it.",
      );
      await deleteProperty(prop.id);
      await deletePropertyPhotosByPropertyId(prop.id);
      await log(
        "Property deleted",
        `${prop.name} (#${prop.id}) removed from inventory.`,
      );
      id = prop.id;
      message = `${prop.name} deleted`;
    } else if (action === "member.add" || action === "member.edit") {
      const editing = action === "member.edit";
      const name = text(p.name, 120);
      demand(name.length > 1, "Enter the user’s full name.");

      const phone = text(p.phone, 30).replace(/[^+\d ]/g, "");
      demand(
        !phone || /^\+?[\d ]{8,18}$/.test(phone),
        "Enter a valid phone number.",
      );

      const password = String(p.password ?? "");
      if (password) {
        const problem = passwordProblem(password);
        demand(!problem, `Password: ${problem}`);
      }
      const hashedPassword = password ? await hashPassword(password) : undefined;

      const auditEntry = await withSheetLock("member:add", async () => {
        invalidateSheetCache("Members");
        const allMembers = await listMembersRaw();
        const target = editing
          ? allMembers.find((m) => m.id === num(p.id))
          : undefined;
        if (editing) demand(target, "User not found.");

        const username =
          p.username !== undefined
            ? text(p.username, 50)
            : target?.username || "";
        demand(
          /^[a-zA-Z0-9._-]{3,50}$/.test(username),
          "Username must be 3–50 characters using letters, numbers, dots, underscores, or hyphens.",
        );

        const email =
          p.email !== undefined
            ? text(p.email, 250).toLowerCase()
            : editing && target
              ? target.email
              : "";
        demand(
          !email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),
          "Enter a valid email address.",
        );

        const role = text(p.role, 40) || target?.role || "Staff";
        demand(
          ["Admin", "Staff", "Channel Partner"].includes(role),
          "Choose a valid role.",
        );

        const active =
          p.active === undefined ? (target?.active ?? true) : p.active === true;

        const values: Partial<MemberRow> = {
          name,
          username,
          email,
          role,
          phone,
          title: text(p.title, 80) || target?.title || "Property advisor",
          serviceAreas: text(p.serviceAreas, 400),
          monthlyTarget: num(p.monthlyTarget, 1000000000),
          active,
        };
        if (hashedPassword) values.passwordHash = hashedPassword;

        const normUsername = username.toLowerCase();
        const others =
          editing && target
            ? allMembers.filter((m) => m.id !== target.id)
            : allMembers;

        demand(
          !others.some(
            (m) =>
              (m.username && m.username.toLowerCase() === normUsername) ||
              (m.email && m.email.toLowerCase() === normUsername),
          ),
          "Another user already signs in with that username.",
        );
        if (email) {
          demand(
            !others.some(
              (m) =>
                (m.email && m.email.toLowerCase() === email) ||
                (m.username && m.username.toLowerCase() === email),
            ),
            "Another user already signs in with that email.",
          );
        }

        if (editing && target) {
          if (
            (target.email && envManagedEmail(target.email)) ||
            (target.username && envManagedEmail(target.username))
          ) {
            demand(
              role === target.role,
              "This user’s role is managed by deployment configuration (CRM_AUTH_ACCOUNTS).",
            );
            demand(
              email === target.email &&
                (!target.username ||
                  normUsername === target.username.toLowerCase()),
              "This login ID is managed by CRM_AUTH_ACCOUNTS and cannot be changed here.",
            );
          }
          if (target.id === user.id) {
            demand(active, "You cannot deactivate your own account.");
            demand(role === target.role, "You cannot change your own role.");
          }
          if (
            target.role === "Admin" &&
            target.active &&
            (role !== "Admin" || !active)
          ) {
            const activeAdmins = allMembers.filter(
              (m) => m.role === "Admin" && m.active,
            );
            demand(
              activeAdmins.length > 1,
              "Keep at least one active administrator.",
            );
          }
          await updateMember(target.id, values);
          id = target.id;
          message = `${name} updated`;
          return {
            actionName: "User updated",
            detail: `${name} (${username}) · ${role}${active ? "" : " · deactivated"}${password ? " · password reset" : ""}.`,
          };
        } else {
          const created = await createMember({
            name,
            username,
            email,
            role,
            color: COLORS[Math.floor(Math.random() * COLORS.length)],
            title: values.title || "Property advisor",
            phone: phone || "",
            serviceAreas: values.serviceAreas || "",
            active,
            monthlyTarget: values.monthlyTarget || 0,
            personalWhatsapp: "",
            worksheetOptIn: false,
            passwordHash: values.passwordHash || "",
          });
          id = created.id;
          message = `${name} added as ${role}${password ? "" : " — set a password to enable private sign-in"}`;
          return {
            actionName: "User added",
            detail: `${name} (${username}${email ? `, ${email}` : ""}) added as ${role}${password ? " with sign-in password" : ""}.`,
          };
        }
      });
      await log(auditEntry.actionName, auditEntry.detail);
    } else if (action === "member.update") {
      const auditEntry = await withSheetLock("member:add", async () => {
        invalidateSheetCache("Members");
        const allMembers = await listMembersRaw();
        const member = allMembers.find((m) => m.id === num(p.id));
        demand(member, "Team member not found.");
        const update: Partial<MemberRow> = {};
        if (p.role !== undefined) {
          demand(ROLES.includes(p.role as never), "Choose a valid role.");
          if (member.id === user.id && p.role !== member.role) {
            demand(false, "You cannot change your own role.");
          }
          if (member.role === "Admin" && member.active && p.role !== "Admin") {
            const activeAdmins = allMembers.filter(
              (m) => m.role === "Admin" && m.active,
            );
            demand(
              activeAdmins.length > 1,
              "Keep at least one active administrator in the workspace.",
            );
          }
          update.role = p.role as string;
        }
        if (p.active !== undefined) {
          if (!p.active) {
            demand(
              member.id !== user.id,
              "You cannot deactivate your own account.",
            );
            if (member.role === "Admin" && member.active) {
              const activeAdmins = allMembers.filter(
                (m) => m.role === "Admin" && m.active,
              );
              demand(
                activeAdmins.length > 1,
                "Keep at least one active administrator in the workspace.",
              );
            }
          }
          update.active = p.active === true;
        }
        if (p.serviceAreas !== undefined) {
          update.serviceAreas = text(p.serviceAreas, 400);
        }
        if (p.phone !== undefined) update.phone = text(p.phone, 30);
        demand(Object.keys(update).length, "No team changes supplied.");
        await updateMember(member.id, update);
        message = `${member.name} updated`;
        return {
          actionName: "Team access updated",
          detail: `${member.name}: ${Object.entries(update)
            .map(([k, v]) => `${k}=${v}`)
            .join(", ")}.`,
        };
      });
      await log(auditEntry.actionName, auditEntry.detail);
    } else if (action === "member.delete") {
      const allMembers = await listMembersRaw();
      const target = allMembers.find((m) => m.id === num(p.id));
      demand(target, "User not found.");
      demand(target.id !== user.id, "You cannot delete your own account.");
      if (target.role === "Admin" && target.active) {
        const activeAdmins = allMembers.filter(
          (m) => m.role === "Admin" && m.active,
        );
        demand(
          activeAdmins.length > 1,
          "Keep at least one active administrator.",
        );
      }

      await deleteMember(target.id);

      const [allClients, allLeads, allTasks, allDealTasks] = await Promise.all([
        listClients(),
        listLeads(),
        listTasks(),
        listDealTasks(),
      ]);

      for (const c of allClients) {
        if (c.ownerId === target.id) {
          await updateClient(c.id, { ownerId: null });
        }
      }
      for (const l of allLeads) {
        if (l.memberId === target.id) {
          await updateLead(l.id, { memberId: user.id });
          await syncOpenFollowUpsAssignee(l.id, user.id);
        }
      }
      for (const t of allTasks) {
        if (t.assigneeId === target.id) {
          await updateTask(t.id, { assigneeId: null });
        }
      }
      for (const d of allDealTasks) {
        if (d.assigneeId === target.id) {
          await updateDealTask(d.id, { assigneeId: user.id });
        }
      }

      await log(
        "User deleted",
        `${target.name} (${target.username || target.email}) removed.`,
      );
      id = target.id;
      message = `${target.name} deleted`;
    } else if (action === "settings.save") {
      allow("manageSettings", "Manage settings");
      const update: Partial<Awaited<ReturnType<typeof getSettings>>> = {};
      if (p.name !== undefined) {
        demand(text(p.name), "Enter a workspace name.");
        update.name = text(p.name, 60);
      }
      for (const key of ["qualify", "matching", "followup"] as const) {
        if (typeof p[key] === "boolean") update[key] = p[key];
      }
      if (p.followupDays !== undefined) {
        update.followupDays = Math.max(1, Math.min(30, num(p.followupDays)));
      }
      if (p.followupText !== undefined) {
        demand(text(p.followupText), "Enter a follow-up message.");
        update.followupText = text(p.followupText, 1000);
      }
      demand(Object.keys(update).length, "No settings to update.");
      await saveSettings(update);
      message = "Workspace settings saved";
    } else if (action === "integration.test") {
      allow("manageBusiness", "Manage business integrations");
      demand(
        [...SOURCES, "WhatsApp"].includes(p.source),
        "Unknown integration.",
      );
      const lead = await capture({
        name: "Jamie Taylor",
        email: "jamie.test@example.com",
        phone: "+15550109999",
        source: p.source,
        externalId: `test:${randomUUID()}`,
        demo: true,
        consent: true,
      });
      id = lead?.id;
      message = `Sample ${p.source} lead added to the inbox`;
    } else if (action === "client.add") {
      if (p.homeLoan) {
        allow("viewLoans");
        allow("manageLoans");
        allow("viewFinancials");
      }
      const loanInput = p.homeLoan ? normalizeLoan(p.loan || {}) : null;
      const name = text(p.name, 120);
      const phone = text(p.phone, 30).replace(/[^+\d]/g, "");
      const email = text(p.email, 250).toLowerCase();
      demand(name, "Enter the client’s name.");
      demand(phone || email, "Add a phone number or email address.");
      demand(
        !phone || /^\+?\d{7,16}$/.test(phone),
        "Enter a valid phone number including country code.",
      );
      demand(
        !email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),
        "Enter a valid email address.",
      );

      let ownerId: number | null = user.id;
      if (p.ownerId !== undefined && p.ownerId !== null && p.ownerId !== "") {
        allow("assignClients", "Assign clients");
        ownerId = num(p.ownerId) || null;
      }

      const client = await withSheetLock("client:add", async () => {
        invalidateSheetCache("Clients");
        const allClients = await listClients();
        const duplicate = allClients.find(
          (c) =>
            samePhone(c.phone, phone) ||
            (email && c.email.toLowerCase() === email),
        );
        demand(
          !duplicate,
          "A master client already exists with that phone or email. Open their record instead.",
        );

        return createClient({
          name,
          phone,
          email,
          company: text(p.company, 120),
          clientType: CLIENT_TYPES.includes(p.clientType as never)
            ? (p.clientType as string)
            : "Buyer",
          vertical: text(p.vertical, 60) || "Real estate",
          homeLoan: p.homeLoan === true,
          status: "Active",
          source: text(p.source, 40) || "Manual",
          ownerId,
          createdById: user.id,
          budget: num(p.budget),
          location: text(p.location, 100),
          beds: num(p.beds, 30),
          area: num(p.area, 1000000),
          tags: text(p.tags, 400),
          notes: text(p.notes, 4000),
          consent: p.consent === true,
          score: Math.max(0, Math.min(100, num(p.score, 100))),
          color: COLORS[Math.floor(Math.random() * COLORS.length)],
          demo: false,
          lastContactAt: null,
        });
      });

      if (phone || email) {
        const allLeads = await listLeads();
        for (const l of allLeads) {
          if (
            (phone && l.phone === phone) ||
            (email && l.email.toLowerCase() === email)
          ) {
            await updateLead(l.id, { clientId: client.id });
          }
        }
      }

      if (loanInput) await saveLoanProfile(client.id, loanInput, user);
      await log(
        "Master client created",
        `${client.name} added to the client directory${loanInput ? " with automatic home-loan matching" : ""}.`,
      );
      id = client.id;
      message = "Master client added";
    } else if (action === "client.update") {
      const client = await findClient(p.id);
      const changingLoan = p.homeLoan !== undefined;
      if (changingLoan) {
        allow("viewLoans");
        allow("manageLoans");
        allow("viewFinancials");
      }
      const loanInput =
        changingLoan && p.homeLoan ? normalizeLoan(p.loan || {}) : null;
      const ownerChanged =
        p.ownerId !== undefined && num(p.ownerId) !== (client.ownerId ?? 0);
      if (ownerChanged) allow("assignClients", "Assign clients");
      const email = text(p.email, 250).toLowerCase();
      const phone = text(p.phone, 30).replace(/[^+\d]/g, "");
      demand(text(p.name, 120), "Enter the client’s name.");
      demand(
        !email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),
        "Enter a valid email address.",
      );

      await updateClient(client.id, {
        ...(changingLoan ? { homeLoan: p.homeLoan === true } : {}),
        name: text(p.name, 120),
        email,
        phone: phone || client.phone,
        company: text(p.company, 120),
        clientType: CLIENT_TYPES.includes(p.clientType as never)
          ? (p.clientType as string)
          : client.clientType,
        status: CLIENT_STATUS.includes(p.status as never)
          ? (p.status as string)
          : client.status,
        budget: num(p.budget),
        location: text(p.location, 100),
        beds: num(p.beds, 30),
        area: num(p.area, 1000000),
        tags: text(p.tags, 400),
        notes: text(p.notes, 4000),
        consent: p.consent === true,
        score: Math.max(0, Math.min(100, num(p.score, 100))),
        ownerId: ownerChanged ? num(p.ownerId) || null : client.ownerId,
        updatedAt: new Date().toISOString(),
      });

      if (ownerChanged) {
        const allLeads = await listLeads();
        const nextMemberId = num(p.ownerId) || user.id;
        for (const l of allLeads) {
          if (l.clientId === client.id) {
            await updateLead(l.id, { memberId: nextMemberId });
            await syncOpenFollowUpsAssignee(l.id, nextMemberId);
          }
        }
      }

      if (loanInput) await saveLoanProfile(client.id, loanInput, user);
      await log(
        "Master client updated",
        `${client.name}’s record and requirements were updated.`,
      );
      message = "Master client updated";
    } else if (action === "client.delete") {
      demand(admin, "Only the Master can delete clients. Set the client to Archived instead.");
      const client = await findClient(p.id);
      const [{ invoices }, { quotations }, allTasks, allDealTasks, allLeads, allUnits] =
        await Promise.all([
          listInvoices(),
          listQuotations(),
          listTasks(),
          listDealTasks(),
          listLeads(),
          listUnits(),
        ]);
      const clientLeadIds = new Set(
        allLeads.filter((l) => l.clientId === client.id).map((l) => l.id),
      );
      const hasActiveUnit = allUnits.some(
        (u) =>
          u.status !== "Available" &&
          (u.clientId === client.id ||
            (u.buyerLeadId !== null && clientLeadIds.has(u.buyerLeadId))),
      );
      demand(
        !hasActiveUnit,
        "Release or reassign active On hold / Booked / Sold units before deleting this buyer/lead.",
      );
      const hasActiveInvoice = invoices.some(
        (inv) => inv.clientId === client.id && inv.status !== "Cancelled",
      );
      const hasActiveQuotation = quotations.some(
        (q) =>
          q.clientId === client.id &&
          !["Cancelled", "Expired"].includes(q.status),
      );
      demand(
        !hasActiveInvoice && !hasActiveQuotation,
        "Cannot delete client with active quotations or invoices. Delete or cancel them first.",
      );
      await deleteClient(client.id);
      await Promise.all([
        deleteLoanProfilesByClientId(client.id),
        deleteLoanApplicationsByClientId(client.id),
        deleteVaultDocumentsByClientId(client.id),
        deleteFinanceEventsByClientId(client.id),
      ]);
      for (const inv of invoices) {
        if (inv.clientId === client.id) {
          await updateInvoice(inv.id, { clientId: null });
        }
      }
      for (const q of quotations) {
        if (q.clientId === client.id) {
          await deleteQuotation(q.id);
        }
      }
      for (const t of allTasks) {
        if (t.clientId === client.id) {
          await deleteTask(t.id);
        }
      }
      for (const d of allDealTasks) {
        if (d.clientId === client.id) {
          await updateDealTask(d.id, { clientId: null });
        }
      }
      for (const l of allLeads) {
        if (l.clientId === client.id) {
          await updateLead(l.id, { clientId: null });
        }
      }
      await log(
        "Master client deleted",
        `${client.name} (#${client.id}) and linked financing/vault records removed.`,
      );
      id = client.id;
      message = `${client.name} deleted`;
    } else if (action === "client.assign") {
      allow("assignClients", "Assign clients");
      const client = await findClient(p.id);
      const ownerId =
        p.ownerId === null || p.ownerId === 0 || p.ownerId === ""
          ? null
          : num(p.ownerId);
      let owner: MemberRow | null = null;
      if (ownerId) {
        owner = await findMemberById(ownerId);
        demand(owner && owner.active, "Choose an active team member.");
      }
      await updateClient(client.id, {
        ownerId,
        updatedAt: new Date().toISOString(),
      });
      if (ownerId) {
        const allLeads = await listLeads();
        for (const l of allLeads) {
          if (l.clientId === client.id) {
            await updateLead(l.id, { memberId: ownerId });
            await syncOpenFollowUpsAssignee(l.id, ownerId);
          }
        }
      }
      await log(
        "Client reassigned",
        `${client.name} assigned to ${owner?.name ?? "the unassigned queue"}.`,
      );
      message = owner
        ? `${client.name} assigned to ${owner.name}`
        : `${client.name} moved to the unassigned queue`;
    } else if (action === "client.bulkAssign") {
      allow("assignClients", "Assign clients");
      const ids: number[] = Array.isArray(p.ids)
        ? p.ids
            .slice(0, 100)
            .map((v: unknown) => num(v))
            .filter(Boolean)
        : [];
      demand(ids.length, "Select at least one client.");
      const ownerId =
        p.ownerId === null || p.ownerId === 0 || p.ownerId === ""
          ? null
          : num(p.ownerId);
      let owner: MemberRow | null = null;
      if (ownerId) {
        owner = await findMemberById(ownerId);
        demand(owner && owner.active, "Choose an active team member.");
      }

      const idSet = new Set(ids);
      const allClients = await listClients();
      const updatedClientIds = new Set<number>();
      for (const c of allClients) {
        if (!idSet.has(c.id)) continue;
        if (!perms.viewAllClients && c.ownerId !== user.id) continue;
        await updateClient(c.id, {
          ownerId,
          updatedAt: new Date().toISOString(),
        });
        updatedClientIds.add(c.id);
      }

      if (ownerId && updatedClientIds.size > 0) {
        const allLeads = await listLeads();
        for (const l of allLeads) {
          if (l.clientId !== null && updatedClientIds.has(l.clientId)) {
            await updateLead(l.id, { memberId: ownerId });
            await syncOpenFollowUpsAssignee(l.id, ownerId);
          }
        }
      }

      await log(
        "Clients bulk assigned",
        `${ids.length} client records assigned to ${owner?.name ?? "the unassigned queue"}.`,
      );
      message = `${ids.length} client${ids.length === 1 ? "" : "s"} ${owner ? `assigned to ${owner.name}` : "unassigned"}`;
    } else if (action === "client.lead") {
      const client = await findClient(p.id);
      demand(
        client.phone || client.email,
        "Add a phone number or email before creating an enquiry.",
      );
      const lead = await capture({
        name: client.name,
        email: client.email,
        phone: client.phone,
        source: client.source,
        externalId: `client:${client.id}:${randomUUID()}`,
        memberId: client.ownerId ?? user.id,
        consent: client.consent,
        location: client.location,
        budget: client.budget,
        beds: client.beds,
        area: client.area,
      });
      demand(lead, "Could not create an enquiry for this client.");
      await updateLead(lead.id, { clientId: client.id });
      await log(
        "Client enquiry created",
        `${client.name} moved into the lead pipeline.`,
      );
      id = lead.id;
      message = "A new enquiry was opened for this client";
    } else if (action === "permissions.save") {
      if (!admin) {
        return NextResponse.json(
          { error: "Only Admins can modify role permissions." },
          { status: 403 },
        );
      }
      allow("manageAccess", "Manage access");
      const matrix =
        p.matrix && typeof p.matrix === "object"
          ? (p.matrix as Record<string, Record<string, unknown>>)
          : {};
      demand(Object.keys(matrix).length, "No permissions supplied.");
      for (const role of ROLES) {
        const incoming = matrix[role];
        if (!incoming) continue;
        const values =
          role === "Admin"
            ? adminPermission(role)
            : ({
                role,
                ...Object.fromEntries(
                  PERMISSION_KEYS.map((k) => [k, incoming[k] === true]),
                ),
              } as Permission);
        await savePermissionRole(values);
      }
      await log(
        "Access policy updated",
        "Role permissions changed in the access control matrix.",
      );
      message = "Access permissions saved";
    } else if (action === "business.save") {
      allow("manageBusiness", "Manage business profile");
      const name = text(p.name, 80);
      const phone = text(p.phone, 30);
      const whatsapp = text(p.whatsapp, 30).replace(/[^+\d]/g, "");
      const email = text(p.email, 250).toLowerCase();
      demand(name.length > 1, "Enter your business name.");
      demand(
        /^\+?\d{8,16}$/.test(whatsapp),
        "Enter a WhatsApp number with country code.",
      );
      demand(
        !email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),
        "Enter a valid business email.",
      );
      demand(text(p.city, 80), "Enter your operating city.");
      demand(text(p.serviceAreas, 400), "Add at least one service area.");
      demand(
        ASSIGNMENT_STRATEGIES.includes(p.assignmentStrategy as never),
        "Choose a valid assignment strategy.",
      );
      const profile = {
        name,
        legalName: text(p.legalName, 120),
        businessType: text(p.businessType, 80) || "Real estate agency",
        rera: text(p.rera, 80),
        phone,
        whatsapp,
        email,
        website: text(p.website, 200),
        address: text(p.address, 300),
        city: text(p.city, 80),
        serviceAreas: text(p.serviceAreas, 400),
        primaryFocus: text(p.primaryFocus, 120) || "Residential homes",
        about: text(p.about, 800),
        hours: text(p.hours, 120),
        assignmentStrategy: p.assignmentStrategy as string,
        autoAssign: p.autoAssign !== false,
      };
      const applied = await applyWhatsAppFromProfile(profile, user.name);
      await log(
        "Business profile applied",
        `${name} saved. WhatsApp qualification, matching and follow-up auto-configured.`,
      );
      message = `Business profile saved — WhatsApp auto-configured${applied.credentialsReady ? " and connected" : ". Add Meta credentials to send live messages"}`;
    } else {
      throw new Error("Unknown workspace action.");
    }

    return NextResponse.json({
      ok: true,
      message,
      id,
      data: await loadWorkspace(user.id),
    });
  } catch (error) {
    if (isSheetQuotaError(error)) {
      return NextResponse.json(
        { error: SHEET_QUOTA_ERROR_MESSAGE },
        { status: 429 },
      );
    }
    if (error instanceof UnitStoreError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status },
      );
    }
    return NextResponse.json(
      {
        error:
          error instanceof Error &&
          !/query:|constraint|insert into|select |postgres|project_number/i.test(
            error.message,
          )
            ? error.message
            : "Could not save this change. Please check the details and try again.",
      },
      { status: 400 },
    );
  }
  });
}
