import { resolveViewer } from "@/lib/access";
import { buildWorkbook, workbookResponse } from "@/lib/excel";
import {
  datasetSheets,
  EXPORT_DATASETS,
  REPORT_SHEET_MAP,
} from "@/lib/export-datasets";
import { money } from "@/lib/model";
import { buildReport } from "@/lib/report-engine";
import { reportCsv } from "@/lib/report-export";
import { REPORT_PERIODS, type ReportPeriod } from "@/lib/report-model";
import { findMemberById } from "@/lib/sheets-store";
import { loadWorkspaceFromSheets } from "@/lib/sheets-workspace";
import { loadWorkspace } from "@/lib/workspace";
import { NextRequest } from "next/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Stops spreadsheet apps running text from public forms as a formula. */
const safeCell = (c: string | number | null | undefined) =>
  typeof c === "string" && /^[=+\-@\t\r]/.test(c) ? `'${c}` : String(c ?? "");

const csv = (rows: (string | number)[][]) =>
  rows
    .map((r) =>
      r.map((c) => `"${safeCell(c).replaceAll('"', '""')}"`).join(","),
    )
    .join("\r\n");

export async function GET(req: NextRequest) {
  const viewer = await resolveViewer(req.cookies);
  if (viewer === null) {
    return Response.json({ error: "Please sign in." }, { status: 401 });
  }
  const user = await findMemberById(viewer);
  if (!user || !user.active) {
    return Response.json({ error: "Account not found." }, { status: 403 });
  }

  const format = req.nextUrl.searchParams.get("format");
  const requested = req.nextUrl.searchParams.get("dataset") || "";
  const rawType = req.nextUrl.searchParams.get("type") || "clients";
  const section = req.nextUrl.searchParams.get("section") || "overview";
  const includeAllRera =
    requested === "rera" ||
    requested === "report-rera" ||
    requested === "report-overview" ||
    (rawType === "report" && ["rera", "overview"].includes(section));

  const data = includeAllRera
    ? await loadWorkspaceFromSheets(user.id, { includeAllRera: true })
    : await loadWorkspace(user.id);
  const perms = data.permissions;
  if (!perms.exportData) {
    return Response.json(
      { error: `Your ${user.role} access does not include data export.` },
      { status: 403 },
    );
  }

  // Styled Excel workbook exports for every block and report section.
  if (format === "xlsx") {
    const reportSection = Object.entries(REPORT_SHEET_MAP).find(
      ([, v]) => v === requested,
    )?.[0];
    const valid = [
      ...EXPORT_DATASETS,
      ...Object.values(REPORT_SHEET_MAP),
    ].includes(requested as never);
    if (!valid) {
      return Response.json(
        { error: "Unknown export dataset." },
        { status: 400 },
      );
    }
    if (requested === "users" && user.role !== "Admin") {
      return Response.json(
        { error: "User directory export is restricted to administrators." },
        { status: 403 },
      );
    }
    const period = (REPORT_PERIODS as readonly string[]).includes(
      req.nextUrl.searchParams.get("period") || "",
    )
      ? (req.nextUrl.searchParams.get("period") as ReportPeriod)
      : "This month";
    const ownerId = perms.viewAllClients
      ? Number(req.nextUrl.searchParams.get("ownerId") || 0) || undefined
      : user.id;
    const developerId =
      Number(req.nextUrl.searchParams.get("developerId") || 0) || undefined;
    const source = req.nextUrl.searchParams.get("source") || undefined;
    const q = (req.nextUrl.searchParams.get("q") || "").slice(0, 100);
    const scope = { period, ownerId, developerId, source, q };
    const { sheets, filename } = datasetSheets(requested, data, scope);
    const buffer = await buildWorkbook(
      {
        company:
          data.business.legalName || data.business.name || "EstateFlow",
        report: reportSection || requested,
        scope: `Period: ${period}`,
        generatedBy: user.name,
        financial: perms.viewFinancials,
      },
      sheets,
    );
    return workbookResponse(
      buffer,
      `estateflow-${filename}-${new Date().toISOString().slice(0, 10)}`,
    );
  }

  if (rawType === "report") {
    if (!perms.viewReports) {
      return Response.json(
        { error: "Your role does not have access to reports." },
        { status: 403 },
      );
    }
    const allowed = [
      "overview",
      "sales",
      "developers",
      "projects",
      "commission",
      "collections",
      "users",
      "sources",
      "inventory",
      "loans",
      "operations",
      "rera",
    ];
    if (!allowed.includes(section)) {
      return Response.json(
        { error: "Unknown report section." },
        { status: 400 },
      );
    }
    const requestedPeriod =
      req.nextUrl.searchParams.get("period") || "This month";
    const period = (REPORT_PERIODS as readonly string[]).includes(
      requestedPeriod,
    )
      ? (requestedPeriod as ReportPeriod)
      : "This month";
    const ownerId = perms.viewAllClients
      ? Number(req.nextUrl.searchParams.get("ownerId") || 0) || undefined
      : user.id;
    const developerId =
      Number(req.nextUrl.searchParams.get("developerId") || 0) || undefined;
    const source = req.nextUrl.searchParams.get("source") || undefined;
    const q = (req.nextUrl.searchParams.get("q") || "").slice(0, 100);
    const payload = buildReport(data, {
      period,
      ownerId,
      developerId,
      source,
      q,
    });
    const out = "\ufeff" + reportCsv(section, payload, perms.viewFinancials);
    return new Response(out, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="estateflow-${section}-${new Date().toISOString().slice(0, 10)}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  }

  const type =
    req.nextUrl.searchParams.get("type") === "leads" ? "leads" : "clients";
  const stamp = new Date().toISOString().slice(0, 10);
  let rows: (string | number)[][];
  if (type === "leads") {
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
      ...data.leads.map((l) => [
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
      ...data.clients.map((c) => [
        c.name,
        c.clientType,
        c.status,
        c.phone,
        c.email,
        c.company,
        data.members.find((m) => m.id === c.ownerId)?.name || "Unassigned",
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
