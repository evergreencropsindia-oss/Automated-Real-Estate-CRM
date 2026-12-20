import { timingSafeEqual } from "node:crypto";
import { dispatchDailyWorksheet } from "@/lib/operations-store";
import { ensureWorkspace } from "@/lib/workspace";
import { NextRequest } from "next/server";

export async function POST(req: NextRequest) {
  const expected = process.env.CRM_CRON_SECRET
    ? `Bearer ${process.env.CRM_CRON_SECRET}`
    : "";
  const supplied = req.headers.get("authorization") || "";
  if (
    !expected ||
    Buffer.byteLength(expected) !== Buffer.byteLength(supplied) ||
    !timingSafeEqual(Buffer.from(expected), Buffer.from(supplied))
  ) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  await ensureWorkspace();
  const res = await dispatchDailyWorksheet(undefined, "dispatch");
  return Response.json({
    ok: true,
    ...res,
    message: `Daily worksheet dispatched: ${res.sent} sent, ${res.drafts} saved as drafts${res.failed ? `, ${res.failed} failed` : ""}`,
  });
}
