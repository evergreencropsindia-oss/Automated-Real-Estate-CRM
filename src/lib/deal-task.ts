import {
  createDealTask,
  findDealTaskByLeadId,
  type DealTaskRow,
} from "./sheets-store";
import { nextDealCode } from "./task-code";

export const DEAL_CHECKLIST = [
  "Verify client identity and contact details",
  "Confirm budget, preferred location and configuration",
  "Share shortlisted inventory and record feedback",
  "Schedule and complete a site visit",
  "Prepare cost sheet / quotation and obtain approval",
  "Collect booking amount and share receipt",
  "Complete agreement, registration and handover",
];

/** Every deal gets a unique, human-readable task ID the moment the lead is created. */
export async function openDealTask(
  lead: {
    id: number;
    name: string;
    clientId?: number | null;
    memberId: number;
    stage?: string;
  },
  actorId?: number | null,
): Promise<DealTaskRow> {
  const existing = await findDealTaskByLeadId(lead.id);
  if (existing) return existing;

  const code = await nextDealCode();
  return createDealTask({
    code,
    leadId: lead.id,
    clientId: lead.clientId ?? null,
    assigneeId: lead.memberId,
    stage: lead.stage || "New Leads",
    title: `Deal file — ${lead.name}`,
    status: "Open",
    priority: "Normal",
    dueAt: new Date(Date.now() + 14 * 86400000).toISOString(),
    note: DEAL_CHECKLIST.map((t, i) => `${i + 1}. ${t}`).join("\n"),
    createdById: actorId ?? lead.memberId,
  });
}
