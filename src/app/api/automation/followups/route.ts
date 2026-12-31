import { timingSafeEqual } from "node:crypto";
import { followUpState } from "@/lib/deal-rules";
import { normalizeStage } from "@/lib/model";
import { getRows } from "@/lib/sheets-db";
import { ensureWorkspace } from "@/lib/workspace";
import { NextRequest } from "next/server";

/**
 * Daily buyer follow-up digest (same bearer secret as the worksheet cron).
 * Read-only: lists lead follow-ups that are overdue or due today so a cron job
 * or the team can act on them. It sends nothing by itself.
 */
export async function POST(req: NextRequest) {
  const expected = process.env.CRM_CRON_SECRET ? `Bearer ${process.env.CRM_CRON_SECRET}` : "";
  const supplied = req.headers.get("authorization") || "";
  if (!expected || Buffer.byteLength(expected) !== Buffer.byteLength(supplied) || !timingSafeEqual(Buffer.from(expected), Buffer.from(supplied))) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  await ensureWorkspace();
  const now = new Date();
  const leads = await getRows("Leads");
  const due = leads
    .filter((l) => !["Deal Closed", "Deal Cancel"].includes(normalizeStage(l.stage)))
    .map((l) => ({ leadId: Number(l.id), name: l.name, stage: l.stage, ownerId: Number(l.owner_id) || null, nextFollowupAt: l.next_followup_at, state: followUpState(l.next_followup_at, now) }))
    .filter((l) => l.state === "overdue" || l.state === "today");
  return Response.json({ ok: true, overdue: due.filter((d) => d.state === "overdue").length, today: due.filter((d) => d.state === "today").length, items: due.slice(0, 200) });
}
