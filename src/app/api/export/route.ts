import { db } from "@/db";
import { clients, leads, members, permissions } from "@/db/schema";
import { resolveViewer } from "@/lib/access";
import { buildReport } from "@/lib/report-engine";
import { reportCsv } from "@/lib/report-export";
import { buildWorkbook, workbookResponse } from "@/lib/excel";
import { datasetSheets, EXPORT_DATASETS, REPORT_SHEET_MAP } from "@/lib/export-datasets";
import { REPORT_PERIODS } from "@/lib/report-model";
import type { ReportPeriod } from "@/lib/report-model";
import { loadWorkspace } from "@/lib/workspace";
import { money } from "@/lib/model";
import { adminPermission, defaultPermission } from "@/lib/permissions";
import { desc, eq } from "drizzle-orm";
import { NextRequest } from "next/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const csv = (rows: (string | number)[][]) =>
  rows
    .map((r) =>
      r.map((c) => `"${String(c ?? "").replaceAll('"', '""')}"`).join(","),
    )
    .join("\r\n");

export async function GET(req: NextRequest) {
  const viewer = await resolveViewer(req.cookies);
  if (viewer === null)
    return Response.json({ error: "Please sign in." }, { status: 401 });
  const [user] = await db
    .select()
    .from(members)
    .where(viewer ? eq(members.id, viewer) : undefined)
    .orderBy(members.id)
    .limit(1);
  if (!user)
    return Response.json({ error: "Account not found." }, { status: 403 });
  const perms =
    user.role === "Admin"
      ? adminPermission()
      : (
          await db
            .select()
            .from(permissions)
            .where(eq(permissions.role, user.role))
            .limit(1)
        )[0] || defaultPermission(user.role);
  if (!perms.exportData)
    return Response.json(
      { error: `Your ${user.role} access does not include data export.` },
      { status: 403 },
    );
  // Styled Excel workbook exports for every block and report section.
  if (req.nextUrl.searchParams.get("format") === "xlsx") {
    if (!perms.exportData)
      return Response.json({ error: `Your ${user.role} access does not include data export.` }, { status: 403 });
    const requested = req.nextUrl.searchParams.get("dataset") || "";
    const reportSection = Object.entries(REPORT_SHEET_MAP).find(([, v]) => v === requested)?.[0];
    const valid = [...EXPORT_DATASETS, ...Object.values(REPORT_SHEET_MAP)].includes(requested as never);
    if (!valid)
      return Response.json({ error: "Unknown export dataset." }, { status: 400 });
    const period = (REPORT_PERIODS as readonly string[]).includes(req.nextUrl.searchParams.get("period") || "") ? req.nextUrl.searchParams.get("period") as ReportPeriod : "This month";
    const ownerId = perms.viewAllClients ? Number(req.nextUrl.searchParams.get("ownerId") || 0) || undefined : user.id;
    const developerId = Number(req.nextUrl.searchParams.get("developerId") || 0) || undefined;
    const source = req.nextUrl.searchParams.get("source") || undefined;
    const q = (req.nextUrl.searchParams.get("q") || "").slice(0, 100);
    const data = await loadWorkspace(user.id);
    const scope = { period, ownerId, developerId, source, q };
    const { sheets, filename } = datasetSheets(requested, data, scope);
    const buffer = await buildWorkbook({ company: data.business.legalName || data.business.name || "EstateFlow", report: reportSection || requested, scope: `Period: ${period}`, generatedBy: user.name, financial: perms.viewFinancials }, sheets);
    return workbookResponse(buffer, `estateflow-${filename}-${new Date().toISOString().slice(0, 10)}`);
  }
  const rawType = req.nextUrl.searchParams.get("type") || "clients";
  if (rawType === "report") {
    if (!perms.viewReports)
      return Response.json({ error: "Your role does not have access to reports." }, { status: 403 });
    const section = req.nextUrl.searchParams.get("section") || "overview";
    const allowed = ["overview","sales","developers","projects","commission","collections","users","sources","inventory","loans","operations","rera"];
    if (!allowed.includes(section))
      return Response.json({ error: "Unknown report section." }, { status: 400 });
    const requestedPeriod = req.nextUrl.searchParams.get("period") || "This month";
    const period = (REPORT_PERIODS as readonly string[]).includes(requestedPeriod) ? requestedPeriod as ReportPeriod : "This month";
    const ownerId = perms.viewAllClients ? Number(req.nextUrl.searchParams.get("ownerId") || 0) || undefined : user.id;
    const developerId = Number(req.nextUrl.searchParams.get("developerId") || 0) || undefined;
    const source = req.nextUrl.searchParams.get("source") || undefined;
    const q = (req.nextUrl.searchParams.get("q") || "").slice(0,100);
    const data = await loadWorkspace(user.id);
    const payload = buildReport(data, { period, ownerId, developerId, source, q });
    const csv = "\ufeff" + reportCsv(section, payload, perms.viewFinancials);
    return new Response(csv, { headers: { "Content-Type":"text/csv; charset=utf-8", "Content-Disposition":`attachment; filename="estateflow-${section}-${new Date().toISOString().slice(0,10)}.csv"`, "Cache-Control":"no-store" } });
  }
  const type =
    req.nextUrl.searchParams.get("type") === "leads" ? "leads" : "clients";
  const stamp = new Date().toISOString().slice(0, 10);
  let rows: (string | number)[][];
  if (type === "leads") {
    const data = await db
      .select()
      .from(leads)
      .where(user.role === "Admin" ? undefined : eq(leads.memberId, user.id))
      .orderBy(desc(leads.createdAt));
    rows = [
      [
        "Lead",
        "Phone",
        "Email",
        "Source",
        "Stage",
        "Budget (INR)",
        "Location",
        "Beds",
        "Created",
      ],
      ...data.map((l) => [
        l.name,
        l.phone,
        l.email,
        l.source,
        l.stage,
        l.budget,
        l.location,
        l.beds,
        l.createdAt,
      ]),
    ];
  } else {
    const data = await db
      .select()
      .from(clients)
      .where(perms.viewAllClients ? undefined : eq(clients.ownerId, user.id))
      .orderBy(desc(clients.updatedAt));
    const roster = await db
      .select({ id: members.id, name: members.name })
      .from(members);
    rows = [
      [
        "Client",
        "Type",
        "Status",
        "Phone",
        "Email",
        "Company",
        "Owner",
        "Budget",
        "Location",
        "Beds",
        "Area (sqft)",
        "Tags",
        "Score",
        "Consent",
        "Updated",
      ],
      ...data.map((c) => [
        c.name,
        c.clientType,
        c.status,
        c.phone,
        c.email,
        c.company,
        roster.find((m) => m.id === c.ownerId)?.name || "Unassigned",
        money(c.budget),
        c.location,
        c.beds,
        c.area,
        c.tags,
        c.score,
        c.consent ? "Yes" : "No",
        c.updatedAt,
      ]),
    ];
  }
  return new Response("\ufeff" + csv(rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="estateflow-${type}-${stamp}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
