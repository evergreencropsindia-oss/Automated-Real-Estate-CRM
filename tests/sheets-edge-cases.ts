import assert from "node:assert/strict";
import { google } from "googleapis";
import { NextRequest } from "next/server";
import { installMockGoogleSheets } from "./_mock-sheets";
import {
  appendRow,
  batchGetRows,
  colToLetter,
  deleteRowById,
  ensureSheetTabs,
  getRows,
  invalidateSheetCache,
  resetSheetMetadataCache,
  SHEET_QUOTA_ERROR_MESSAGE,
  withSheetRequestCache,
} from "@/lib/sheets-db";
import {
  allocateNextInvoiceNumber,
  allocateNextSequenceNumber,
  deleteBlobChunks,
  readBlobPayload,
  splitBlobPayload,
  writeBlobChunks,
} from "@/lib/sheets-store";
import { loadWorkspaceFromSheets } from "@/lib/sheets-workspace";
import { ensureWorkspace } from "@/lib/workspace";
import { nextTaskCode } from "@/lib/task-code";
import { POST as sessionPost } from "@/app/api/session/route";
import { GET as workspaceGet, POST as workspacePost } from "@/app/api/workspace/route";
import { POST as financePost } from "@/app/api/finance/route";
import { POST as billingPost } from "@/app/api/billing/route";
import { POST as operationsPost } from "@/app/api/operations/route";
import { GET as exportGet } from "@/app/api/export/route";
import { POST as sheetsInitPost } from "@/app/api/sheets/init/route";
import { POST as vaultPost } from "@/app/api/vault/route";
import { GET as vaultIdGet } from "@/app/api/vault/[id]/route";
import { POST as photosPost, GET as photosGet } from "@/app/api/photos/route";

function makeReq(
  urlPath: string,
  options: {
    method?: string;
    cookie?: string;
    body?: unknown;
    rawBody?: string;
    headers?: Record<string, string>;
    formData?: FormData;
  } = {},
): NextRequest {
  const headers = new Headers({
    host: "crm.test",
    origin: "https://crm.test",
    ...(options.headers ?? {}),
  });
  if (options.cookie) headers.set("cookie", options.cookie);
  const init: RequestInit = {
    method: options.method ?? "GET",
    headers,
  };
  if (options.formData !== undefined) {
    init.body = options.formData;
  } else if (options.rawBody !== undefined) {
    headers.set("content-type", "application/json");
    init.body = options.rawBody;
  } else if (options.body !== undefined) {
    headers.set("content-type", "application/json");
    init.body = JSON.stringify(options.body);
  }
  return new NextRequest(`https://crm.test${urlPath}`, init as never);
}

async function callJson(
  handler: (req: NextRequest) => Promise<Response>,
  urlPath: string,
  cookie: string,
  action: string,
  payload: Record<string, unknown>,
) {
  const res = await handler(
    makeReq(urlPath, { method: "POST", cookie, body: { action, payload } }),
  );
  const body = (await res.json()) as Record<string, unknown>;
  return { status: res.status, body };
}

function extractCookie(res: Response): string {
  const sc = res.headers.get("set-cookie") || "";
  const m = /estateflow-session=([^;]+)/.exec(sc);
  assert(m, `Expected estateflow-session cookie, got: ${sc}`);
  return `estateflow-session=${m[1]}`;
}

async function run() {
  const mock = installMockGoogleSheets();
  const prevVaultKey = process.env.CRM_VAULT_KEY;
  process.env.CRM_VAULT_KEY = "a".repeat(64);

  try {
    // 1. colToLetter boundaries
    assert.equal(colToLetter(1), "A");
    assert.equal(colToLetter(26), "Z");
    assert.equal(colToLetter(27), "AA");
    assert.equal(colToLetter(52), "AZ");
    assert.equal(colToLetter(53), "BA");
    assert.equal(colToLetter(702), "ZZ");
    assert.equal(colToLetter(703), "AAA");
    assert.throws(() => colToLetter(0));
    assert.throws(() => colToLetter(-1));
    assert.throws(() => colToLetter(Number.NaN));

    // 2. Legacy schema compatibility & Shahid repair
    mock.seedTab(
      "Members",
      ["id", "name", "email", "role", "active", "service_areas", "whatsapp_number"],
      [
        {
          id: 1,
          name: "Shahid",
          email: "",
          role: "Staff",
          active: "false",
          service_areas: "Pune",
          whatsapp_number: "+919999000011",
        },
      ],
    );
    mock.seedTab(
      "Clients",
      [
        "id",
        "name",
        "phone",
        "email",
        "owner_id",
        "budget",
        "location",
        "bedrooms",
        "area_sqft",
        "stage",
        "consent",
        "notes",
        "created_at",
      ],
      [
        {
          id: 10,
          name: "Legacy Empty Stage",
          phone: "+919810000001",
          email: "legacy1@example.com",
          owner_id: 1,
          budget: 9000000,
          location: "Baner",
          bedrooms: 3,
          area_sqft: 1650,
          stage: "",
          consent: "true",
          notes: "Legacy note",
          created_at: "2026-01-10T10:00:00.000Z",
        },
        {
          id: 11,
          name: "Legacy New Stage",
          phone: "+919810000002",
          email: "legacy2@example.com",
          owner_id: 1,
          budget: 12000000,
          location: "Wakad",
          bedrooms: 4,
          area_sqft: 2200,
          stage: "New",
          consent: "false",
          notes: "",
          created_at: "2026-01-11T10:00:00.000Z",
        },
      ],
    );
    mock.seedTab(
      "Properties",
      ["id", "title", "location", "price", "bedrooms", "area_sqft", "type", "status"],
      [
        {
          id: 20,
          title: "Legacy Tower",
          location: "Baner",
          price: 15000000,
          bedrooms: 3,
          area_sqft: 1800,
          type: "Apartment",
          status: "On hold",
        },
      ],
    );
    mock.seedTab(
      "Visits",
      ["id", "client_id", "property_id", "visit_date", "status", "notes"],
      [
        {
          id: 30,
          client_id: 10,
          property_id: 20,
          visit_date: "2026-05-01T10:00:00.000Z",
          status: "Scheduled",
          notes: "Legacy visit note",
        },
      ],
    );
    mock.seedTab(
      "Activities",
      ["id", "client_id", "lead_id", "type", "summary", "created_at"],
      [
        {
          id: 40,
          client_id: 10,
          lead_id: 10,
          type: "note",
          summary: "Legacy activity summary",
          created_at: "2026-01-10T12:00:00.000Z",
        },
      ],
    );

    resetSheetMetadataCache();
    await ensureSheetTabs();
    const legacyWs = await loadWorkspaceFromSheets();
    // An existing row is never silently promoted, reactivated or re-passworded.
    const legacy = legacyWs.members.find((m) => m.id === 1)!;
    assert.equal(legacy.role, "Staff");
    assert.equal(legacy.active, false);
    assert.equal(legacy.passwordHash, "");
    assert.equal(legacy.personalWhatsapp, "+919999000011");
    const bootstrapped = legacyWs.members.find((m) => m.username === "Shahid")!;
    assert.equal(bootstrapped.role, "Admin");
    assert.equal(bootstrapped.passwordHash, "set");

    const c10 = legacyWs.clients.find((c) => c.id === 10)!;
    assert.equal(c10.beds, 3);
    assert.equal(c10.area, 1650);
    assert.equal(c10.status, "Active");
    assert.equal(legacyWs.clients.find((c) => c.id === 11)!.status, "Active");
    assert.equal(legacyWs.properties[0].name, "Legacy Tower");
    assert.equal(legacyWs.properties[0].available, false);
    assert.equal(legacyWs.visits[0].note, "Legacy visit note");
    assert.equal(legacyWs.activities[0].kind, "note");
    assert.equal(legacyWs.activities[0].body, "Legacy activity summary");

    // 2b. Mixed legacy + canonical headers where legacy column is blank (regression)
    mock.reset();
    mock.seedTab(
      "Clients",
      ["id", "name", "phone", "bedrooms", "beds", "area_sqft", "area", "stage"],
      [
        {
          id: 1,
          name: "Mixed Header Client",
          phone: "+919810000099",
          bedrooms: "",
          beds: "4",
          area_sqft: "",
          area: "2100",
          stage: "Active",
        },
      ],
    );
    mock.seedTab(
      "Properties",
      ["id", "title", "location", "price", "bedrooms", "beds", "area_sqft", "area", "type", "status"],
      [
        {
          id: 2,
          title: "Mixed Header Prop",
          location: "Baner",
          price: 12000000,
          bedrooms: "",
          beds: "3",
          area_sqft: "",
          area: "1750",
          type: "Apartment",
          status: "Available",
        },
      ],
    );
    resetSheetMetadataCache();
    const mixedWs = await loadWorkspaceFromSheets();
    assert.equal(mixedWs.clients[0].beds, 4, "Client beds must fall back when legacy bedrooms cell is empty");
    assert.equal(mixedWs.clients[0].area, 2100, "Client area must fall back when legacy area_sqft cell is empty");
    assert.equal(mixedWs.properties[0].beds, 3, "Property beds must fall back when legacy bedrooms cell is empty");
    assert.equal(mixedWs.properties[0].area, 1750, "Property area must fall back when legacy area_sqft cell is empty");

    // Reset clean workspace for concurrency, blob, and security probes
    mock.reset();
    const loginRes = await sessionPost(
      makeReq("/api/session", {
        method: "POST",
        body: { username: "Shahid", password: "TestOnly#12345" },
      }),
    );
    assert.equal(loginRes.status, 200);
    const shahidCookie = extractCookie(loginRes);

    const cRes = await callJson(workspacePost, "/api/workspace", shahidCookie, "client.add", {
      name: "Edge Client",
      phone: "+919800000001",
      email: "edge@example.com",
      budget: 15000000,
      location: "Baner",
      beds: 3,
      area: 1800,
      consent: true,
    });
    assert.equal(cRes.status, 200);
    const clientId = cRes.body.id as number;

    const pRes = await callJson(workspacePost, "/api/workspace", shahidCookie, "property.add", {
      name: "Edge Residency",
      location: "Baner",
      city: "Pune",
      category: "Residential",
      type: "Apartment",
      price: 15000000,
      beds: 3,
      baths: 3,
      area: 1800,
    });
    assert.equal(pRes.status, 200);
    const propId = pRes.body.id as number;

    const lRes = await callJson(workspacePost, "/api/workspace", shahidCookie, "lead.add", {
      name: "Edge Lead",
      phone: "+919800000002",
      email: "edgelead@example.com",
      source: "Website",
      consent: true,
    });
    assert.equal(lRes.status, 200);
    const leadId = lRes.body.id as number;

    // 3. Concurrency & uniqueness under withSheetLock
    const visitSlot = new Date(Date.now() + 3 * 86400000).toISOString();
    const visitRaces = await Promise.all(
      [0, 1, 2, 3].map((i) =>
        callJson(workspacePost, "/api/workspace", shahidCookie, "visit.book", {
          leadId,
          propertyId: propId,
          scheduledAt: visitSlot,
          note: `Race ${i}`,
        }),
      ),
    );
    assert.equal(visitRaces.filter((r) => r.status === 200).length, 1);

    const invNums = await Promise.all(
      Array.from({ length: 5 }, () => allocateNextInvoiceNumber(new Date())),
    );
    assert.equal(new Set(invNums).size, 5);

    // Regression: concurrent nextTaskCode() calls must produce unique codes
    const taskCodesDirect = await Promise.all(
      Array.from({ length: 5 }, () => nextTaskCode(new Date())),
    );
    assert.equal(
      new Set(taskCodesDirect).size,
      5,
      `Concurrent nextTaskCode() produced duplicates: ${taskCodesDirect.join(", ")}`,
    );

    // Regression: concurrent task.create calls must produce unique task codes
    const wsBeforeTasks = await loadWorkspaceFromSheets();
    const shahidId = wsBeforeTasks.currentMember.id;
    const taskCreates = await Promise.all(
      Array.from({ length: 5 }, (_, i) =>
        callJson(operationsPost, "/api/operations", shahidCookie, "task.create", {
          title: `Concurrent Task ${i}`,
          category: "Follow-up",
          priority: "Normal",
          assigneeId: shahidId,
          clientId,
        }),
      ),
    );
    assert(taskCreates.every((r) => r.status === 200));
    const wsAfterTasks = await loadWorkspaceFromSheets();
    const createdCodes = wsAfterTasks.operations.tasks
      .filter((t) => t.title.startsWith("Concurrent Task "))
      .map((t) => t.code);
    assert.equal(
      new Set(createdCodes).size,
      5,
      `Concurrent task.create produced duplicate codes: ${createdCodes.join(", ")}`,
    );

    // Regression: concurrent client.add with identical phone/email must not create duplicates
    const clientRaces = await Promise.all(
      [0, 1, 2].map((i) =>
        callJson(workspacePost, "/api/workspace", shahidCookie, "client.add", {
          name: `Duplicate Race ${i}`,
          phone: "+919877766655",
          email: "duprace@example.com",
        }),
      ),
    );
    assert.equal(
      clientRaces.filter((r) => r.status === 200).length,
      1,
      "Concurrent client.add with same phone/email must allow only 1 creation",
    );

    // 4. BlobChunks boundaries & upload caps
    assert.deepEqual(splitBlobPayload(""), [""]);
    assert.equal(splitBlobPayload("X".repeat(40_000)).length, 1);
    assert.equal(splitBlobPayload("X".repeat(40_001)).length, 2);
    for (const [blobId, data] of [
      [8001, ""],
      [8002, "X".repeat(40_000)],
      [8003, "X".repeat(40_000) + "Y"],
    ] as const) {
      await writeBlobChunks("vault", blobId, data);
      assert.equal(await readBlobPayload("vault", blobId), data);
      await deleteBlobChunks("vault", blobId);
    }

    await callJson(financePost, "/api/finance", shahidCookie, "loan.save", {
      clientId,
      employment: "Salaried",
      purpose: "Home purchase",
      propertyType: "Apartment",
      monthlyIncome: 200000,
      coApplicantIncome: 0,
      existingEmi: 0,
      age: 32,
      creditScore: 780,
      requestedAmount: 8000000,
      propertyValue: 15000000,
      tenureYears: 20,
      employmentMonths: 36,
      city: "Pune",
      consent: true,
    });

    const threeMb = 3 * 1024 * 1024;
    const pdf3Mb = Buffer.alloc(threeMb, 0x20);
    Buffer.from("%PDF-1.4\n").copy(pdf3Mb, 0);
    const fd3Mb = new FormData();
    fd3Mb.set("clientId", String(clientId));
    fd3Mb.set("category", "PAN card");
    fd3Mb.set("file", new File([pdf3Mb], "max3mb.pdf", { type: "application/pdf" }));
    const rVault3Mb = await vaultPost(
      makeReq("/api/vault", { method: "POST", cookie: shahidCookie, formData: fd3Mb }),
    );
    assert.equal(rVault3Mb.status, 200);
    const vaultDocId = (await rVault3Mb.json()).id as number;
    const dl3Mb = await vaultIdGet(
      makeReq(`/api/vault/${vaultDocId}`, { cookie: shahidCookie }),
      { params: Promise.resolve({ id: String(vaultDocId) }) },
    );
    assert.equal(dl3Mb.status, 200);
    assert.equal((await dl3Mb.arrayBuffer()).byteLength, threeMb);

    const fdOver3Mb = new FormData();
    fdOver3Mb.set("clientId", String(clientId));
    fdOver3Mb.set("category", "PAN card");
    const overPdf = Buffer.alloc(threeMb + 1, 0x20);
    Buffer.from("%PDF-1.4\n").copy(overPdf, 0);
    fdOver3Mb.set("file", new File([overPdf], "over.pdf", { type: "application/pdf" }));
    assert.equal(
      (await vaultPost(makeReq("/api/vault", { method: "POST", cookie: shahidCookie, formData: fdOver3Mb }))).status,
      413,
    );

    const pngSig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);
    const fdPhoto = new FormData();
    fdPhoto.set("propertyId", String(propId));
    fdPhoto.append("photos", new File([pngSig], "ok.png", { type: "image/png" }));
    const rPhoto = await photosPost(
      makeReq("/api/photos", { method: "POST", cookie: shahidCookie, formData: fdPhoto }),
    );
    assert.equal(rPhoto.status, 200);
    const photoId = (await rPhoto.json()).data.operations.propertyPhotos[0].id as number;
    assert.equal((await photosGet(makeReq(`/api/photos?id=${photoId}`, { cookie: shahidCookie }))).status, 200);

    // 5. Security, inactive user session invalidation, non-admin escalation, Origin: null
    const staffAdd = await callJson(workspacePost, "/api/workspace", shahidCookie, "member.add", {
      name: "Edge Staff",
      username: "edge.staff",
      role: "Staff",
      password: "EdgeStaff123",
      active: true,
    });
    assert.equal(staffAdd.status, 200);
    const staffId = staffAdd.body.id as number;
    const staffLogin = await sessionPost(
      makeReq("/api/session", {
        method: "POST",
        body: { username: "edge.staff", password: "EdgeStaff123" },
      }),
    );
    const staffCookie = extractCookie(staffLogin);

    // Grant manageAccess + manageTeam + exportData to Staff
    await callJson(workspacePost, "/api/workspace", shahidCookie, "permissions.save", {
      matrix: {
        Staff: {
          viewAllClients: false,
          assignClients: false,
          messageClients: true,
          bookVisits: true,
          closeDeals: false,
          exportData: true,
          manageInventory: false,
          manageTeam: true,
          manageSettings: false,
          manageBusiness: false,
          manageAccess: true,
          viewLoans: false,
          manageLoans: false,
          viewVault: false,
          uploadDocuments: false,
          reviewDocuments: false,
          manageLenders: false,
          viewFinancials: false,
          manageBilling: false,
          manageTasks: true,
          sendWorksheet: false,
          manageRera: false,
          managePartnerProfile: false,
          manageCommission: false,
          viewReports: false,
        },
      },
    });

    assert.equal((await callJson(workspacePost, "/api/workspace", staffCookie, "member.add", { name: "X", username: "x.user", role: "Admin", password: "Password123" })).status, 403);
    assert.equal((await callJson(workspacePost, "/api/workspace", staffCookie, "member.edit", { id: staffId, name: "X", username: "edge.staff", role: "Admin" })).status, 403);
    assert.equal((await callJson(workspacePost, "/api/workspace", staffCookie, "member.update", { id: staffId, role: "Admin" })).status, 403);
    assert.equal((await callJson(workspacePost, "/api/workspace", staffCookie, "member.delete", { id: shahidId })).status, 403);
    assert.equal((await callJson(operationsPost, "/api/operations", staffCookie, "member.whatsapp", { id: shahidId, personalWhatsapp: "+919988776655", worksheetOptIn: true })).status, 403);
    assert.equal((await exportGet(makeReq("/api/export?format=xlsx&dataset=users", { cookie: staffCookie }))).status, 403);
    assert.equal((await sheetsInitPost(makeReq("/api/sheets/init", { method: "POST", cookie: staffCookie }))).status, 403);
    assert.equal((await callJson(workspacePost, "/api/workspace", staffCookie, "view.switch", { id: shahidId })).status, 403);

    // Regression: non-admin Staff with manageAccess=true must NOT be able to call permissions.save
    assert.equal(
      (
        await callJson(workspacePost, "/api/workspace", staffCookie, "permissions.save", {
          matrix: {
            Staff: {
              viewAllClients: true,
              manageBilling: true,
              viewFinancials: true,
              deleteFinance: true,
            },
          },
        })
      ).status,
      403,
      "Non-admin Staff must not be allowed to modify role permissions via permissions.save",
    );

    // Inactive user immediately invalidates existing cookie
    await callJson(workspacePost, "/api/workspace", shahidCookie, "member.update", {
      id: staffId,
      active: false,
    });
    assert.equal((await workspaceGet(makeReq("/api/workspace", { cookie: staffCookie }))).status, 401);
    await callJson(workspacePost, "/api/workspace", shahidCookie, "member.delete", { id: staffId });

    // Regression: Origin: "null" must return 403 (not 500 or uncaught TypeError)
    assert.equal(
      (
        await workspacePost(
          makeReq("/api/workspace", {
            method: "POST",
            cookie: shahidCookie,
            headers: { origin: "null" },
            body: { action: "client.add", payload: { name: "Origin Test" } },
          }),
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await sessionPost(
          makeReq("/api/session", {
            method: "POST",
            headers: { origin: "null" },
            body: { username: "Shahid", password: "TestOnly#12345" },
          }),
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await financePost(
          makeReq("/api/finance", {
            method: "POST",
            cookie: shahidCookie,
            headers: { origin: "null" },
            body: { action: "lender.toggle", payload: { id: 1, active: true } },
          }),
        )
      ).status,
      403,
    );

    // 6. Concurrent allocateNextInvoiceNumber + allocateNextSequenceNumber("invoice")
    const fixedAt = new Date("2026-12-21T10:00:00.000Z");
    const mixedInvoiceNums = await Promise.all([
      ...Array.from({ length: 5 }, () => allocateNextInvoiceNumber(fixedAt)),
      ...Array.from({ length: 5 }, () => allocateNextSequenceNumber("invoice", fixedAt)),
    ]);
    assert.equal(
      new Set(mixedInvoiceNums).size,
      10,
      `Concurrent allocateNextInvoiceNumber + allocateNextSequenceNumber produced duplicates: ${mixedInvoiceNums.join(", ")}`,
    );

    // 7. Concurrent member.add with same username creates at most 1 user
    const dupMemberRaces = await Promise.all(
      [0, 1, 2].map((i) =>
        callJson(workspacePost, "/api/workspace", shahidCookie, "member.add", {
          name: `Concurrent Member ${i}`,
          username: "dup.member.race",
          role: "Staff",
          password: "Password123",
          active: true,
        }),
      ),
    );
    assert.equal(dupMemberRaces.filter((r) => r.status === 200).length, 1);
    assert.equal(dupMemberRaces.filter((r) => r.status === 400).length, 2);
    const raceMemberId = dupMemberRaces.find((r) => r.status === 200)!.body.id as number;
    assert.equal(
      mock.readTab("Members").filter((m) => m.username === "dup.member.race").length,
      1,
    );
    assert.equal(
      (await callJson(workspacePost, "/api/workspace", shahidCookie, "member.delete", { id: raceMemberId })).status,
      200,
    );

    // 8. Demoting an inactive second Admin succeeds in member.edit & member.update; last active Admin still 400
    const inactiveAdminAdd = await callJson(workspacePost, "/api/workspace", shahidCookie, "member.add", {
      name: "Inactive Admin",
      username: "inactive.admin",
      role: "Admin",
      password: "Password123",
      active: false,
    });
    assert.equal(inactiveAdminAdd.status, 200);
    const inactiveAdminId = inactiveAdminAdd.body.id as number;

    const demoteViaEdit = await callJson(workspacePost, "/api/workspace", shahidCookie, "member.edit", {
      id: inactiveAdminId,
      name: "Inactive Admin",
      username: "inactive.admin",
      role: "Staff",
      active: false,
    });
    assert.equal(demoteViaEdit.status, 200, "Demoting an inactive second Admin via member.edit must succeed");

    const repromoteViaUpdate = await callJson(workspacePost, "/api/workspace", shahidCookie, "member.update", {
      id: inactiveAdminId,
      role: "Admin",
    });
    assert.equal(repromoteViaUpdate.status, 200);

    const demoteViaUpdate = await callJson(workspacePost, "/api/workspace", shahidCookie, "member.update", {
      id: inactiveAdminId,
      role: "Staff",
    });
    assert.equal(demoteViaUpdate.status, 200, "Demoting an inactive second Admin via member.update must succeed");
    await callJson(workspacePost, "/api/workspace", shahidCookie, "member.delete", { id: inactiveAdminId });

    assert.equal(
      (
        await callJson(workspacePost, "/api/workspace", shahidCookie, "member.edit", {
          id: shahidId,
          name: "Shahid",
          username: "Shahid",
          role: "Staff",
          active: true,
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await callJson(workspacePost, "/api/workspace", shahidCookie, "member.update", {
          id: shahidId,
          role: "Staff",
        })
      ).status,
      400,
    );

    // 9. client.delete active Quotations/Invoices guard, safe cleanup, & orphaned invoice cleanup
    const delClientRes = await callJson(workspacePost, "/api/workspace", shahidCookie, "client.add", {
      name: "Delete Guard Client",
      phone: "+919855500001",
      email: "delguard@example.com",
      budget: 14000000,
      location: "Baner",
      beds: 3,
      area: 1700,
      consent: true,
    });
    assert.equal(delClientRes.status, 200);
    const delClientId = delClientRes.body.id as number;

    const delQuoteRes = await callJson(operationsPost, "/api/operations", shahidCookie, "quotation.create", {
      clientId: delClientId,
      propertyId: propId,
      state: "Maharashtra",
      advisoryFeeBps: 100,
      legalFee: 10000,
      valuationFee: 5000,
    });
    assert.equal(delQuoteRes.status, 200);
    const delQuoteId = delQuoteRes.body.id as number;

    assert.equal(
      (await callJson(workspacePost, "/api/workspace", shahidCookie, "client.delete", { id: delClientId })).status,
      400,
      "client.delete must reject when client has an active quotation",
    );

    assert.equal(
      (
        await callJson(operationsPost, "/api/operations", shahidCookie, "quotation.status", {
          id: delQuoteId,
          status: "Cancelled",
        })
      ).status,
      200,
    );

    const delExpiredQuoteRes = await callJson(operationsPost, "/api/operations", shahidCookie, "quotation.create", {
      clientId: delClientId,
      propertyId: propId,
      state: "Maharashtra",
      advisoryFeeBps: 100,
      legalFee: 5000,
      valuationFee: 2500,
    });
    assert.equal(delExpiredQuoteRes.status, 200);
    const delExpiredQuoteId = delExpiredQuoteRes.body.id as number;
    assert.equal(
      (
        await callJson(operationsPost, "/api/operations", shahidCookie, "quotation.status", {
          id: delExpiredQuoteId,
          status: "Expired",
        })
      ).status,
      200,
    );

    const delInvRes = await callJson(billingPost, "/api/billing", shahidCookie, "invoice.save", {
      kind: "Client",
      clientId: delClientId,
      billToName: "Delete Guard Client",
      lines: [{ description: "Advisory fee", quantity: 1, rate: 25000, gstBps: 1800 }],
    });
    assert.equal(delInvRes.status, 200);
    const delInvId = delInvRes.body.id as number;

    assert.equal(
      (await callJson(workspacePost, "/api/workspace", shahidCookie, "client.delete", { id: delClientId })).status,
      400,
      "client.delete must reject when client has an active invoice",
    );

    assert.equal(
      (await callJson(billingPost, "/api/billing", shahidCookie, "invoice.cancel", { id: delInvId })).status,
      200,
    );

    const delTaskRes = await callJson(operationsPost, "/api/operations", shahidCookie, "task.create", {
      title: "Client Cleanup Task",
      category: "Follow-up",
      priority: "Normal",
      assigneeId: shahidId,
      clientId: delClientId,
    });
    assert.equal(delTaskRes.status, 200);
    const delTaskId = delTaskRes.body.id as number;

    await appendRow("DealTasks", {
      id: "9101",
      code: "DEAL-9101",
      lead_id: leadId,
      client_id: delClientId,
      property_id: propId,
      assignee_id: shahidId,
      title: "Orphanable Deal Task",
      stage: "Negotiation",
      status: "Open",
      priority: "Normal",
      due_at: new Date().toISOString(),
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });

    const delClientSafeRes = await callJson(workspacePost, "/api/workspace", shahidCookie, "client.delete", {
      id: delClientId,
    });
    assert.equal(delClientSafeRes.status, 200);

    const wsAfterClientDel = await loadWorkspaceFromSheets();
    assert(!wsAfterClientDel.clients.some((c) => c.id === delClientId));
    assert(!wsAfterClientDel.operations.quotations.some((q) => q.id === delQuoteId));
    assert(!wsAfterClientDel.operations.quotations.some((q) => q.id === delExpiredQuoteId));
    assert(!wsAfterClientDel.operations.tasks.some((t) => t.id === delTaskId));
    const clearedDealTask = wsAfterClientDel.operations.dealTasks.find((d) => d.id === 9101);
    assert(clearedDealTask && clearedDealTask.clientId === null, "client.delete must clear DealTask clientId");
    const orphanedCancelledInv = wsAfterClientDel.operations.invoices.find((i) => i.id === delInvId);
    assert(
      orphanedCancelledInv && orphanedCancelledInv.clientId === null,
      "client.delete must preserve cancelled invoice with null clientId",
    );

    assert.equal(
      (await callJson(billingPost, "/api/billing", shahidCookie, "invoice.delete", { id: delInvId })).status,
      200,
      "Admin invoice.delete must clean up orphaned cancelled invoice",
    );

    // Orphaned active invoice (clientId pointing to a deleted/missing client) can be cancelled & deleted
    const orphanInvCreate = await callJson(billingPost, "/api/billing", shahidCookie, "invoice.save", {
      kind: "Client",
      clientId,
      billToName: "Will Orphan",
      lines: [{ description: "Retainer", quantity: 1, rate: 10000, gstBps: 1800 }],
    });
    assert.equal(orphanInvCreate.status, 200);
    const orphanInvId = orphanInvCreate.body.id as number;
    const invGrid = mock.tabs.get("Invoices")!;
    const invIdIdx = invGrid.rows[0].indexOf("id");
    const invClientIdx = invGrid.rows[0].indexOf("client_id");
    const targetInvRow = invGrid.rows.slice(1).find((r) => r[invIdIdx] === String(orphanInvId))!;
    targetInvRow[invClientIdx] = "999999";

    assert.equal(
      (await callJson(billingPost, "/api/billing", shahidCookie, "invoice.cancel", { id: orphanInvId })).status,
      200,
      "invoice.cancel must clean up orphaned invoice with missing clientId",
    );
    assert.equal(
      (await callJson(billingPost, "/api/billing", shahidCookie, "invoice.delete", { id: orphanInvId })).status,
      200,
      "invoice.delete must clean up orphaned invoice with missing clientId",
    );

    // 10. withSheetRequestCache caching/invalidation & SheetQuotaError (429) sanitization
    const sheetsClient = (
      google.sheets as unknown as () => {
        spreadsheets: {
          values: {
            get: (arg: { range: string }) => Promise<unknown>;
            batchGet: (arg: { ranges: string[] }) => Promise<unknown>;
            append: (arg: unknown) => Promise<unknown>;
          };
        };
      }
    )();
    const origGet = sheetsClient.spreadsheets.values.get;
    const origBatchGet = sheetsClient.spreadsheets.values.batchGet;
    const origAppend = sheetsClient.spreadsheets.values.append;

    let getCount = 0;
    let batchGetRanges: string[][] = [];
    sheetsClient.spreadsheets.values.get = async (arg) => {
      getCount += 1;
      return origGet(arg);
    };
    sheetsClient.spreadsheets.values.batchGet = async (arg) => {
      batchGetRanges.push([...arg.ranges]);
      return origBatchGet(arg);
    };

    try {
      await withSheetRequestCache(async () => {
        const g0 = getCount;
        await getRows("Clients");
        await getRows("Clients");
        assert.equal(getCount - g0, 1, "withSheetRequestCache must cache repeated getRows within a request");

        batchGetRanges = [];
        await batchGetRows(["Clients", "Properties"]);
        assert.deepEqual(batchGetRanges, [["Properties!A:ZZ"]]);

        await batchGetRows(["Clients", "Properties"]);
        assert.equal(batchGetRanges.length, 1, "batchGetRows must reuse cached tabs in request");

        await appendRow("Clients", { id: "9001", name: "Cache Invalidated Client" });
        await batchGetRows(["Clients", "Properties"]);
        assert.deepEqual(
          batchGetRanges,
          [["Properties!A:ZZ"], ["Clients!A:ZZ"]],
          "Write to Clients must invalidate only Clients cache",
        );

        invalidateSheetCache();
        await batchGetRows(["Properties"]);
        assert.equal(batchGetRanges.length, 3, "Global invalidateSheetCache must clear remaining cached tabs");
      });
      await deleteRowById("Clients", "9001");

      const outsideBefore = getCount;
      await getRows("Clients");
      await getRows("Clients");
      assert.equal(getCount - outsideBefore, 2, "Reads outside withSheetRequestCache must never cache across requests");

      // Inject Google 429 quota error with project_number: leak attempt
      const quotaErr = Object.assign(
        new Error(
          "Quota exceeded for quota metric 'Read requests' of service 'sheets.googleapis.com' for consumer 'project_number:555666777888'.",
        ),
        { code: 429, status: 429 },
      );
      sheetsClient.spreadsheets.values.get = async () => {
        throw quotaErr;
      };
      sheetsClient.spreadsheets.values.batchGet = async () => {
        throw quotaErr;
      };

      const quotaResponses = await Promise.all([
        workspaceGet(makeReq("/api/workspace", { cookie: shahidCookie })),
        workspacePost(
          makeReq("/api/workspace", {
            method: "POST",
            cookie: shahidCookie,
            body: { action: "client.add", payload: { name: "Quota Test" } },
          }),
        ),
        billingPost(
          makeReq("/api/billing", {
            method: "POST",
            cookie: shahidCookie,
            body: { action: "invoice.save", payload: {} },
          }),
        ),
        operationsPost(
          makeReq("/api/operations", {
            method: "POST",
            cookie: shahidCookie,
            body: { action: "task.create", payload: {} },
          }),
        ),
        financePost(
          makeReq("/api/finance", {
            method: "POST",
            cookie: shahidCookie,
            body: { action: "lender.toggle", payload: { id: 1, active: true } },
          }),
        ),
      ]);
      for (const res of quotaResponses) {
        assert.equal(res.status, 429);
        const body = (await res.json()) as { error?: string };
        assert.equal(body.error, SHEET_QUOTA_ERROR_MESSAGE);
        assert(!JSON.stringify(body).includes("project_number:"));
      }

      // Non-429 upstream error containing project_number: must be sanitized on workspacePost
      sheetsClient.spreadsheets.values.get = origGet;
      sheetsClient.spreadsheets.values.batchGet = origBatchGet;
      sheetsClient.spreadsheets.values.append = async () => {
        throw new Error("Upstream failure for project_number:111222333444");
      };
      const nonQuotaLeakRes = await workspacePost(
        makeReq("/api/workspace", {
          method: "POST",
          cookie: shahidCookie,
          body: { action: "client.add", payload: { name: "Sanitize Error Client" } },
        }),
      );
      assert.equal(nonQuotaLeakRes.status, 400);
      const nonQuotaBody = (await nonQuotaLeakRes.json()) as { error?: string };
      assert(!JSON.stringify(nonQuotaBody).includes("project_number:"));
    } finally {
      sheetsClient.spreadsheets.values.get = origGet;
      sheetsClient.spreadsheets.values.batchGet = origBatchGet;
      sheetsClient.spreadsheets.values.append = origAppend;
    }

    // 11. ensureSheetTabs() before ensureWorkspace() & transient bootstrap error recovery
    mock.reset();
    await ensureSheetTabs();
    await ensureWorkspace();
    assert(
      mock.readTab("Members").some((m) => m.username === "Shahid" && m.role === "Admin" && m.active === "true"),
      "ensureWorkspace must still initialize Shahid when ensureSheetTabs ran first",
    );
    assert(mock.readTab("Settings").length > 0, "ensureWorkspace must initialize default settings");

    mock.reset();
    let failMembersOnce = true;
    sheetsClient.spreadsheets.values.get = async (arg) => {
      if (failMembersOnce && arg.range.startsWith("Members!")) {
        failMembersOnce = false;
        throw new Error("Transient bootstrap failure");
      }
      return origGet(arg);
    };
    try {
      await assert.rejects(() => ensureWorkspace(), /Transient bootstrap failure/);
      assert.equal(mock.readTab("Members").length, 0);
    } finally {
      sheetsClient.spreadsheets.values.get = origGet;
    }
    await ensureWorkspace();
    assert(
      mock.readTab("Members").some((m) => m.username === "Shahid" && m.role === "Admin" && m.active === "true"),
      "Subsequent ensureWorkspace after transient failure must complete bootstrap",
    );
    assert(mock.readTab("Settings").length > 0);

    console.log("PASS: All edge-case regression checks passed!");
  } finally {
    if (prevVaultKey === undefined) delete process.env.CRM_VAULT_KEY;
    else process.env.CRM_VAULT_KEY = prevVaultKey;
    mock.restore();
  }
}

run();
