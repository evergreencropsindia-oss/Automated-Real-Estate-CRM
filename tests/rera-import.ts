import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { NextRequest } from "next/server";
import { installMockGoogleSheets } from "./_mock-sheets";
import { issueSession } from "@/lib/access";
import { batchUpdateRowsByKey, getRows } from "@/lib/sheets-db";
import { ensureWorkspace } from "@/lib/workspace";
import { POST as reraImportPost } from "@/app/api/rera/import/route";
import { GET as reraProjectsGet } from "@/app/api/rera/projects/route";
import { POST as operationsPost } from "@/app/api/operations/route";
import { GET as exportGet } from "@/app/api/export/route";

function makeReq(
  urlPath: string,
  options: {
    method?: string;
    cookie?: string;
    json?: unknown;
    formData?: FormData;
  } = {},
): NextRequest {
  const headers = new Headers({
    host: "crm.test",
    origin: "https://crm.test",
  });
  if (options.cookie) headers.set("cookie", options.cookie);

  const init: RequestInit = {
    method: options.method ?? "GET",
    headers,
  };
  if (options.json !== undefined) {
    headers.set("content-type", "application/json");
    init.body = JSON.stringify(options.json);
  } else if (options.formData !== undefined) {
    init.body = options.formData;
  }
  return new NextRequest(`https://crm.test${urlPath}`, init as never);
}

function makeForm(
  fileContent: Buffer | string,
  fileName: string,
  mimeType: string,
  fields: Record<string, string> = {},
): FormData {
  const form = new FormData();
  const bytes =
    typeof fileContent === "string"
      ? Buffer.from(fileContent, "utf8")
      : fileContent;
  const blob = new Blob([new Uint8Array(bytes)], { type: mimeType });
  form.set("file", blob, fileName);
  for (const [k, v] of Object.entries(fields)) {
    form.set(k, v);
  }
  return form;
}

async function postUpload(
  cookie: string,
  urlPath: string,
  fileContent: Buffer | string,
  fileName: string,
  mimeType: string,
  fields: Record<string, string> = {},
) {
  const formData = makeForm(fileContent, fileName, mimeType, fields);
  const res = await reraImportPost(
    makeReq(urlPath, { method: "POST", cookie, formData }),
  );
  const body = await res.json();
  return { status: res.status, body };
}

async function postOps(
  cookie: string,
  action: string,
  payload: Record<string, unknown>,
) {
  const res = await operationsPost(
    makeReq("/api/operations", {
      method: "POST",
      cookie,
      json: { action, payload },
    }),
  );
  const body = await res.json();
  return { status: res.status, body };
}

async function run() {
  const mock = installMockGoogleSheets();
  try {
    assert.equal(process.env.DATABASE_URL, undefined);
    await ensureWorkspace();
    const shahidCookie = `estateflow-session=${issueSession("Shahid")}`;

    // -----------------------------------------------------------------------
    // 1. Rejection checks: .xls (400), malformed .xlsx ZIP (400), >3.5MB (413)
    // -----------------------------------------------------------------------
    const xlsRes = await postUpload(
      shahidCookie,
      "/api/rera/import",
      Buffer.from("dummy-binary-xls"),
      "legacy.xls",
      "application/vnd.ms-excel",
    );
    assert.equal(xlsRes.status, 400);
    assert.match(xlsRes.body.error, /\.xls/i);

    const badZipRes = await postUpload(
      shahidCookie,
      "/api/rera/import",
      Buffer.from("NOT_A_ZIP_HEADER_12345"),
      "corrupt.xlsx",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    assert.equal(badZipRes.status, 400);
    assert.match(badZipRes.body.error, /ZIP/i);

    const oversizedBuf = Buffer.alloc(Math.floor(3.6 * 1024 * 1024), 0x41);
    const bigRes = await postUpload(
      shahidCookie,
      "/api/rera/import",
      oversizedBuf,
      "huge.csv",
      "text/csv",
    );
    assert.equal(bigRes.status, 413);
    console.log("PASS: rejects .xls (400), malformed .xlsx ZIP (400), and >3.5 MB (413)");

    // -----------------------------------------------------------------------
    // 2. CSV (UTF-8 BOM + quoted commas/newlines + semicolon delimiter) dryRun + import
    // -----------------------------------------------------------------------
    const semiCsv = [
      "\ufeffProject Registration No;Project Name;Promoter Name;Mobile No;Email;District;Taluka;Project Address;Pin Code;Project Status;Proposed Date of Completion",
      'P52100010001;"Skyline, Phase 1\nWing A";Apex Builders Pvt Ltd;9820011122;N/A;Pune;Haveli;"Baner Road, Near Highway";411045;Ongoing;31/12/2027',
      'P52100010002;Cedar Heights;Apex Builders Private Limited;+91 98200 22233;"n/a, sales@apexbuilders.in";Pune;Haveli;"Wakad, Pune 411057";;Extended;2028-06-30',
      'BAD-REG-1;Broken Project;Bad Promoter;12345;bad-email;Pune;Haveli;Baner;411045;Ongoing;2027-01-01',
      'P52100010001;"Skyline, Phase 1 Dup";Apex Builders Pvt Ltd;9820099988;contact@apexbuilders.in;Pune;Haveli;Baner;411045;Ongoing;31/12/2027',
    ].join("\r\n");

    const csvDry = await postUpload(
      shahidCookie,
      "/api/rera/import?dryRun=true",
      semiCsv,
      "pune_semi.csv",
      "text/csv",
    );
    assert.equal(csvDry.status, 200, JSON.stringify(csvDry.body));
    assert.equal(csvDry.body.dryRun, true);
    assert.equal(csvDry.body.totalRows, 4);
    assert.equal(csvDry.body.validationPreview.validCount, 3);
    assert.equal(csvDry.body.validationPreview.invalidCount, 1);

    const csvReal = await postUpload(
      shahidCookie,
      "/api/rera/import",
      semiCsv,
      "pune_semi.csv",
      "text/csv",
      { importMode: "merge", syncDevelopers: "true" },
    );
    assert.equal(csvReal.status, 200, JSON.stringify(csvReal.body));
    assert.equal(csvReal.body.summary.total, 4);
    assert.equal(csvReal.body.summary.inserted, 2);
    assert.equal(csvReal.body.summary.merged, 1);
    assert.equal(csvReal.body.summary.withinFileDuplicates, 1);
    assert.equal(csvReal.body.summary.failed, 1);

    const projectsAfterCsv = await getRows("ReraProjects");
    assert.equal(projectsAfterCsv.length, 2);
    const p1 = projectsAfterCsv.find(
      (r) => r.registration_number === "P52100010001",
    )!;
    assert.equal(p1.project_name, "Skyline, Phase 1\nWing A");
    assert.equal(p1.promoter_phone, "9820011122;9820099988");
    assert.equal(p1.promoter_email, "contact@apexbuilders.in");

    const p2 = projectsAfterCsv.find(
      (r) => r.registration_number === "P52100010002",
    )!;
    assert.equal(p2.promoter_email, "sales@apexbuilders.in");
    assert.equal(p2.pincode, "411057", "pincode fallback extracted from area");

    const devs = await getRows("Developers");
    assert.equal(devs.length, 1, "Pvt Ltd and Private Limited resolve to one developer");
    console.log("PASS: CSV BOM + quoted multiline + semicolon + N/A/multi-email + intra-file dedupe");

    // -----------------------------------------------------------------------
    // 3. ExcelJS multi-sheet workbook (RichText, Hyperlink, Formula, Date)
    // -----------------------------------------------------------------------
    const wb = new ExcelJS.Workbook();
    const cover = wb.addWorksheet("Summary");
    cover.addRow(["Exported by MahaRERA Portal"]);
    cover.addRow(["Generated", new Date("2026-01-15T00:00:00Z")]);

    const dataWs = wb.addWorksheet("Projects");
    dataWs.addRow([
      "Registration No",
      "Project Name",
      "Promoter Name",
      "Mobile",
      "Email",
      "District",
      "Area",
      "Pincode",
      "Registration Date",
      "Proposed Completion Date",
      "Status",
      "Total Units",
    ]);
    dataWs.addRow([
      { text: "P52100010003", hyperlink: "https://maharera.maharashtra.gov.in/P52100010003" },
      { richText: [{ text: "Emerald " }, { text: "Terraces" }] },
      "Emerald Infra LLP",
      "9811100022",
      "hello@emerald.in",
      "Pune",
      "Kothrud",
      "",
      new Date("2026-02-01T00:00:00Z"),
      new Date("2028-12-31T00:00:00Z"),
      "Registered",
      { formula: "40+60", result: 100 },
    ]);
    const xlsxBuf = Buffer.from(await wb.xlsx.writeBuffer());

    const xlsxDry = await postUpload(
      shahidCookie,
      "/api/rera/import?dryRun=true",
      xlsxBuf,
      "maharera_multi.xlsx",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    assert.equal(xlsxDry.status, 200, JSON.stringify(xlsxDry.body));
    assert.equal(xlsxDry.body.totalRows, 1);
    assert.equal(xlsxDry.body.validationPreview.validCount, 1);

    const xlsxReal = await postUpload(
      shahidCookie,
      "/api/rera/import",
      xlsxBuf,
      "maharera_multi.xlsx",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    assert.equal(xlsxReal.status, 200, JSON.stringify(xlsxReal.body));
    assert.equal(xlsxReal.body.summary.inserted, 1);

    const p3 = (await getRows("ReraProjects")).find(
      (r) => r.registration_number === "P52100010003",
    )!;
    assert.equal(p3.project_name, "Emerald Terraces");
    assert.equal(p3.registration_date, "2026-02-01");
    assert.equal(p3.completion_date, "2028-12-31");
    assert.equal(p3.total_units, "100");
    console.log("PASS: ExcelJS multi-sheet RichText, Hyperlink, Formula, Date parsing");

    // -----------------------------------------------------------------------
    // 4. Smart-merge vs skip_existing & preserving lead_id / filling blanks
    // -----------------------------------------------------------------------
    // Link lead_id on P52100010003 and leave pincode blank, then merge vs skip_existing
    await batchUpdateRowsByKey("ReraProjects", "registration_number", [
      { key: "P52100010003", patch: { lead_id: "999", pincode: "" } },
    ]);

    const skipCsv = [
      "Registration No,Project Name,Promoter Name,Mobile,District,Area,Pincode,Status",
      "P52100010003,Should Not Overwrite,Emerald Infra LLP,9811100099,Pune,Kothrud,411038,Extended",
    ].join("\n");
    const skipRes = await postUpload(
      shahidCookie,
      "/api/rera/import",
      skipCsv,
      "skip.csv",
      "text/csv",
      { importMode: "skip_existing" },
    );
    assert.equal(skipRes.status, 200);
    assert.equal(skipRes.body.summary.skipped, 1);
    assert.equal(skipRes.body.summary.merged, 0);
    const p3AfterSkip = (await getRows("ReraProjects")).find(
      (r) => r.registration_number === "P52100010003",
    )!;
    assert.equal(p3AfterSkip.pincode, "");
    assert.equal(p3AfterSkip.status, "Registered");

    const mergeRes = await postUpload(
      shahidCookie,
      "/api/rera/import",
      skipCsv,
      "merge.csv",
      "text/csv",
      { importMode: "merge" },
    );
    assert.equal(mergeRes.status, 200);
    assert.equal(mergeRes.body.summary.merged, 1);
    const p3AfterMerge = (await getRows("ReraProjects")).find(
      (r) => r.registration_number === "P52100010003",
    )!;
    assert.equal(p3AfterMerge.lead_id, "999", "merge preserves lead_id");
    assert.equal(p3AfterMerge.project_name, "Emerald Terraces", "merge preserves existing project_name");
    assert.equal(p3AfterMerge.pincode, "411038", "merge fills blank pincode");
    assert.equal(p3AfterMerge.promoter_phone, "9811100022;9811100099", "merge appends new phone");
    assert.equal(p3AfterMerge.status, "Extended", "file wins on status");

    // Re-uploading identical data produces unchanged, 0 merged
    const identicalRes = await postUpload(
      shahidCookie,
      "/api/rera/import",
      skipCsv,
      "identical.csv",
      "text/csv",
      { importMode: "merge" },
    );
    assert.equal(identicalRes.status, 200);
    assert.equal(identicalRes.body.summary.unchanged, 1);
    assert.equal(identicalRes.body.summary.merged, 0);

    // Reset lead_id on P52100010003 back to empty so generateLeads can test cleanly
    await batchUpdateRowsByKey("ReraProjects", "registration_number", [
      { key: "P52100010003", patch: { lead_id: "" } },
    ]);
    console.log("PASS: smart-merge vs skip_existing, lead_id preserved, blank filled, identical unchanged");

    // -----------------------------------------------------------------------
    // 5. Huge error batch: errors_json <= 40,000 chars while errorCsv has all rows
    // -----------------------------------------------------------------------
    const hugeErrors: string[] = [
      "Registration No,Project Name,Promoter Name,District,Area",
    ];
    for (let i = 1; i <= 450; i++) {
      hugeErrors.push(
        `BAD-${String(i).padStart(4, "0")},"Very Long Invalid Project Description Number ${i} ${"X".repeat(120)}",Promoter ${i},Pune,Baner`,
      );
    }
    const errRes = await postUpload(
      shahidCookie,
      "/api/rera/import",
      hugeErrors.join("\n"),
      "many_errors.csv",
      "text/csv",
    );
    assert.equal(errRes.status, 200, JSON.stringify(errRes.body));
    assert.equal(errRes.body.summary.failed, 450);
    const csvLines = String(errRes.body.errorCsv).trim().split(/\r?\n/);
    assert.equal(csvLines.length, 451, "errorCsv includes header + all 450 errors");
    const importLogs = await getRows("ReraImports");
    const latestImport = importLogs[importLogs.length - 1];
    assert(
      latestImport.error_log_json.length <= 40_000,
      `error_log_json must be <= 40000 chars, got ${latestImport.error_log_json.length}`,
    );
    assert.match(latestImport.error_log_json, /Truncated:/);
    console.log("PASS: error_log_json truncated <= 40,000 chars while errorCsv retains all 450 rows");

    // -----------------------------------------------------------------------
    // 6. Blank-row offset safety in batchUpdateRowsByKey()
    // -----------------------------------------------------------------------
    const grid = mock.tabs.get("ReraProjects")!;
    // Insert a completely blank row right before the last row in the mock sheet
    const lastRow = grid.rows.pop()!;
    grid.rows.push([]); // blank sheet row!
    grid.rows.push(lastRow);
    const lastReg = lastRow[grid.rows[0].indexOf("registration_number")];
    const updatedCount = await batchUpdateRowsByKey(
      "ReraProjects",
      "registration_number",
      [{ key: lastReg, patch: { area: "Baner-Offset-Verified" } }],
    );
    assert.equal(updatedCount, 1);
    const afterOffset = (await getRows("ReraProjects")).find(
      (r) => r.registration_number === lastReg,
    )!;
    assert.equal(afterOffset.area, "Baner-Offset-Verified");
    // Remove the injected blank row to keep sheet clean
    grid.rows.splice(grid.rows.length - 2, 1);
    console.log("PASS: batchUpdateRowsByKey preserves exact sheet row offsets across blank rows");

    // -----------------------------------------------------------------------
    // 7. 429 retry via mock.failNextCalls
    // -----------------------------------------------------------------------
    mock.failNextCalls.push({
      method: "values.get",
      status: 429,
      message: "Quota exceeded for quota metric",
    });
    const retryRes = await reraProjectsGet(
      makeReq("/api/rera/projects?district=Pune", { cookie: shahidCookie }),
    );
    assert.equal(retryRes.status, 200);
    assert.equal(mock.failNextCalls.length, 0, "429 failure was consumed and retried");
    console.log("PASS: transient 429 Google Sheets quota error retried transparently");

    // -----------------------------------------------------------------------
    // 8. rera.generateLeads promoter linking without Buyer Client misclassification
    // -----------------------------------------------------------------------
    const clientsBefore = (await getRows("Clients")).length;
    const genRes = await postOps(shahidCookie, "rera.generateLeads", {
      location: "Pune",
      area: "Haveli",
      limit: 10,
    });
    assert.equal(genRes.status, 200, JSON.stringify(genRes.body));
    const clientsAfter = (await getRows("Clients")).length;
    assert.equal(
      clientsAfter,
      clientsBefore,
      "rera.generateLeads must NOT create Buyer rows in Clients tab for promoters",
    );
    const leads = await getRows("Leads");
    const reraLead = leads.find(
      (l) => l.external_id === "rera:P52100010001",
    );
    assert(reraLead, "promoter lead created");
    assert.equal(reraLead.source, "RERA Maharashtra");
    assert.equal(reraLead.phone, "9820011122");
    assert.equal(reraLead.email, "contact@apexbuilders.in");
    console.log("PASS: rera.generateLeads links Developers without Buyer client misclassification");

    // -----------------------------------------------------------------------
    // 9. >200 imported rows: GET /api/rera/projects + GET /api/export?format=xlsx&dataset=rera
    // -----------------------------------------------------------------------
    const bulkLines = [
      "Registration No,Project Name,Promoter Name,Mobile,District,Area,Pincode,Status",
    ];
    for (let i = 1; i <= 210; i++) {
      const reg = `P5210009${String(i).padStart(4, "0")}`;
      bulkLines.push(
        `${reg},Bulk Project ${i},Bulk Builder ${i % 15},98900${String(i).padStart(5, "0")},Pune,Wakad,411057,Ongoing`,
      );
    }
    const bulkRes = await postUpload(
      shahidCookie,
      "/api/rera/import",
      bulkLines.join("\n"),
      "bulk_210.csv",
      "text/csv",
    );
    assert.equal(bulkRes.status, 200, JSON.stringify(bulkRes.body));
    assert.equal(bulkRes.body.summary.inserted, 210);

    const page1 = await reraProjectsGet(
      makeReq("/api/rera/projects?pincode=411057&page=1&pageSize=200", {
        cookie: shahidCookie,
      }),
    );
    assert.equal(page1.status, 200);
    const page1Json = await page1.json();
    assert(page1Json.total >= 213);
    assert(page1Json.filteredCount >= 211);
    assert.equal(page1Json.items.length, 200);

    const page2 = await reraProjectsGet(
      makeReq("/api/rera/projects?pincode=411057&page=2&pageSize=200", {
        cookie: shahidCookie,
      }),
    );
    const page2Json = await page2.json();
    assert(page2Json.items.length >= 11);

    const exportRes = await exportGet(
      makeReq("/api/export?format=xlsx&dataset=rera", { cookie: shahidCookie }),
    );
    assert.equal(exportRes.status, 200);
    const exportBuf = Buffer.from(await exportRes.arrayBuffer());
    const exportedWb = new ExcelJS.Workbook();
    await exportedWb.xlsx.load(exportBuf as never);
    const reraWs = exportedWb.getWorksheet("RERA");
    assert(reraWs, "exported workbook must have RERA worksheet");
    // 4 header/title rows (row 3 is a blank spacer) + >= 213 project rows
    assert(
      reraWs.rowCount >= 217 && reraWs.actualRowCount >= 216,
      `expected >= 217 total rows / >= 216 populated rows in exported RERA sheet, got rowCount=${reraWs.rowCount}, actualRowCount=${reraWs.actualRowCount}`,
    );
    console.log("PASS: >200 imported rows returned by GET /api/rera/projects and XLSX export");
  } finally {
    mock.restore();
  }
}

run().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
