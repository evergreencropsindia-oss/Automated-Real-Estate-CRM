import { db } from "@/db";
import { dealTasks } from "@/db/schema";
import { eq } from "drizzle-orm";
import { nextDealCode } from "./task-code";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0] | typeof db;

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
  tx: Tx,
  lead: { id: number; name: string; clientId?: number | null; memberId: number; stage?: string },
  actorId?: number | null,
) {
  const [existing] = await tx.select().from(dealTasks).where(eq(dealTasks.leadId, lead.id)).limit(1);
  if (existing) return existing;
  const code = await nextDealCode(tx);
  const [created] = await tx.insert(dealTasks).values({
    code,
    leadId: lead.id,
    clientId: lead.clientId ?? null,
    assigneeId: lead.memberId,
    stage: lead.stage || "New",
    title: `Deal file — ${lead.name}`,
    status: "Open",
    priority: "Normal",
    dueAt: new Date(Date.now() + 14 * 86400000).toISOString(),
    note: DEAL_CHECKLIST.map((t, i) => `${i + 1}. ${t}`).join("\n"),
    createdById: actorId ?? lead.memberId,
  }).returning();
  return created;
}
