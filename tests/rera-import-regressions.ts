import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { installMockGoogleSheets } from "./_mock-sheets";
import { issueSession } from "@/lib/access";
import {
  buildImportErrorsCsv,
  safeCell,
  validateRow,
} from "@/lib/rera-import";
import { ensureWorkspace } from "@/lib/workspace";
import { POST as reraImportPost } from "@/app/api/rera/import/route";
import { GET as reraProjectsGet } from "@/app/api/rera/projects/route";

function makeReq(
  urlPath: string,
  options: { method?: string; cookie?: string; formData?: FormData } = {},
): NextRequest {
  const headers = new Headers({
    host: "crm.test",
    origin: "https://crm.test",
  });
  if (options.cookie) headers.set("cookie", options.cookie);
  const init: RequestInit = { method: options.method ?? "GET", headers };
  if (options.formData !== undefined) init.body = options.formData;
  return new NextRequest(`https://crm.test${urlPath}`, init as never);
}

async function run() {
  // 1. Formula injection neutralization for +1+1 / -1+1 while keeping plain phones/numbers
  assert.equal(safeCell("=CMD()"), "'=CMD()");
  assert.equal(safeCell("@SUM(1,2)"), "'@SUM(1,2)");
  assert.equal(safeCell("+1+1"), "'+1+1");
  assert.equal(safeCell("-1+1"), "'-1+1");
  assert.equal(safeCell("+919820011122"), "+919820011122");

  const errCsv = buildImportErrorsCsv([
    { row: 2, reason: "+1+1", values: "=CMD()" },
  ]);
  assert.match(errCsv, /"'\+1\+1"/);

  // 2. Invalid pincode ("N/A", "4110") should fall back to 6-digit pincode in address/area
  const invalidPinRow = validateRow(
    {
      registrationNumber: "P52100020005",
      projectName: "Invalid Pin Fallback",
      area: "Baner Road, Pune 411045",
      pincode: "N/A",
    },
    2,
  );
  assert.equal(invalidPinRow.ok, true);
  if (invalidPinRow.ok) {
    assert.equal(invalidPinRow.value.row.pincode, "411045");
  }

  // 3. Cascading facets in GET /api/rera/projects when filtered by district
  const mock = installMockGoogleSheets();
  try {
    await ensureWorkspace();
    const shahidCookie = `estateflow-session=${issueSession("Shahid")}`;
    const csv = [
      "Registration No,Project Name,Promoter Name,District,Taluka,Area,Pincode,Status",
      "P52100070001,Pune Alpha,Pune Dev,Pune,Haveli,Baner,411045,Ongoing",
      "P51700070002,Thane Beta,Thane Dev,Thane,Kalyan,Kalyan West,421301,Ongoing",
      "P51900070003,Mumbai Gamma,Mumbai Dev,Mumbai Suburban,Andheri,Andheri West,400058,Ongoing",
    ].join("\n");

    const form = new FormData();
    form.set(
      "file",
      new Blob([new Uint8Array(Buffer.from(csv, "utf8"))], { type: "text/csv" }),
      "facets.csv",
    );
    const up = await reraImportPost(
      makeReq("/api/rera/import", {
        method: "POST",
        cookie: shahidCookie,
        formData: form,
      }),
    );
    assert.equal(up.status, 200);

    const res = await reraProjectsGet(
      makeReq("/api/rera/projects?district=Pune", { cookie: shahidCookie }),
    );
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.deepEqual(body.facets.talukas, ["Haveli"]);
    assert.deepEqual(body.facets.areas, ["Baner"]);
    assert.deepEqual(body.facets.pincodes, ["411045"]);
    assert(body.facets.districts.includes("Thane"));
    assert(body.facets.districts.includes("Mumbai Suburban"));
  } finally {
    mock.restore();
  }
}

run().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
