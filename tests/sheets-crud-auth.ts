import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { installMockGoogleSheets } from "./_mock-sheets";
import {
  colToLetter,
  ensureSheetTabs,
  getRows,
  resetSheetMetadataCache,
} from "@/lib/sheets-db";
import {
  readBlobPayload,
  splitBlobPayload,
  writeBlobChunks,
  deleteBlobChunks,
} from "@/lib/sheets-store";
import { GET as healthGet } from "@/app/api/health/route";
import { POST as sessionPost, DELETE as sessionDelete } from "@/app/api/session/route";
import { GET as workspaceGet, POST as workspacePost } from "@/app/api/workspace/route";
import { POST as financePost } from "@/app/api/finance/route";
import { POST as billingPost } from "@/app/api/billing/route";
import { POST as operationsPost } from "@/app/api/operations/route";
import { GET as exportGet } from "@/app/api/export/route";

function makeReq(
  urlPath: string,
  options: {
    method?: string;
    cookie?: string;
    body?: unknown;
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
  if (options.body !== undefined) {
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
  const json = await res.json();
  return { status: res.status, body: json };
}

function listFilesRecursive(dir: string): string[] {
  const entries = readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) files.push(...listFilesRecursive(full));
    else files.push(full);
  }
  return files;
}

async function run() {
  const mock = installMockGoogleSheets();

  try {
    // -----------------------------------------------------------------------
    // 1. colToLetter, header evolution (>26 cols), and 40k BlobChunks roundtrip
    // -----------------------------------------------------------------------
    assert.equal(process.env.DATABASE_URL, undefined);
    assert.equal(colToLetter(1), "A");
    assert.equal(colToLetter(26), "Z");
    assert.equal(colToLetter(27), "AA");
    assert.equal(colToLetter(33), "AG");
    assert.throws(() => colToLetter(0));

    // Seed an older Clients tab with fewer columns and 1 existing row;
    // ensureSheetTabs() must append missing headers at colToLetter(existing+1)1
    // without overwriting existing rows.
    mock.seedTab("Clients", ["id", "name", "phone"], [
      { id: 901, name: "Legacy Client", phone: "+919900112233" },
    ]);
    resetSheetMetadataCache();
    await ensureSheetTabs();
    const clientRowsAfterEnsure = await getRows("Clients");
    assert.equal(clientRowsAfterEnsure.length, 1);
    assert.equal(clientRowsAfterEnsure[0].name, "Legacy Client");
    assert.equal(
      mock.tabs.get("Clients")!.rows[0].includes("updated_at"),
      true,
      "missing trailing columns must be appended",
    );
    assert.equal(colToLetter(mock.tabs.get("Invoices")!.rows[0].length), "AG");

    const bigPayload = "A".repeat(40_000) + "B".repeat(40_000) + "C".repeat(15_123);
    const parts = splitBlobPayload(bigPayload);
    assert.equal(parts.length, 3);
    assert(parts.every((p) => p.length <= 40_000));
    const chunkCount = await writeBlobChunks("vault", 777, bigPayload);
    assert.equal(chunkCount, 3);
    assert.equal(await readBlobPayload("vault", 777), bigPayload);
    await deleteBlobChunks("vault", 777);
    assert.equal(await readBlobPayload("vault", 777), "");
    mock.reset();
    console.log("PASS: colToLetter, header evolution (>26 cols), and 40k BlobChunks round-trip");

    // -----------------------------------------------------------------------
    // 2. Health check with DATABASE_URL unset
    // -----------------------------------------------------------------------
    const healthRes = await healthGet();
    assert.equal(healthRes.status, 200);
    assert.deepEqual(await healthRes.json(), { ok: true, backend: "google-sheets" });
    console.log("PASS: /api/health succeeds with Google Sheets backend and DATABASE_URL unset");

    // -----------------------------------------------------------------------
    // 3. Login-only enforcement (401 unauthenticated, 403 view.switch, no signup/OAuth/2FA/etc.)
    // -----------------------------------------------------------------------
    const unauthGet = await workspaceGet(makeReq("/api/workspace"));
    assert.equal(unauthGet.status, 401);
    const unauthPost = await workspacePost(
      makeReq("/api/workspace", {
        method: "POST",
        body: { action: "client.add", payload: { name: "No Auth" } },
      }),
    );
    assert.equal(unauthPost.status, 401);

    const apiFiles = listFilesRecursive(path.join(process.cwd(), "src", "app", "api"));
    const forbiddenRoutePattern = /(signup|register|forgot|reset|invite|oauth|sso|2fa|mfa|sessions)/i;
    for (const f of apiFiles) {
      const rel = path.relative(path.join(process.cwd(), "src", "app", "api"), f);
      assert.equal(
        forbiddenRoutePattern.test(rel),
        false,
        `Unexpected non-login-only API route: ${rel}`,
      );
    }
    const signInSource = readFileSync(
      path.join(process.cwd(), "src", "components", "SignIn.tsx"),
      "utf8",
    );
    assert(signInSource.includes('name="username"'));
    assert(signInSource.includes('name="password"'));
    assert(!/register|sign up|forgot password|remember me|oauth|2fa|invite/i.test(signInSource));
    console.log("PASS: login-only enforcement (401 unauth, no signup/forgot/invite/OAuth/2FA)");

    // -----------------------------------------------------------------------
    // 4. Shahid / TestOnly#12345 Admin authentication & session cookie
    // -----------------------------------------------------------------------
    const badLogin = await sessionPost(
      makeReq("/api/session", {
        method: "POST",
        body: { username: "Shahid", password: "WrongPassword1" },
      }),
    );
    assert.equal(badLogin.status, 401);

    const loginRes = await sessionPost(
      makeReq("/api/session", {
        method: "POST",
        body: { username: "Shahid", password: "TestOnly#12345" },
      }),
    );
    assert.equal(loginRes.status, 200);
    const setCookie = loginRes.headers.get("set-cookie") || "";
    const matchCookie = /estateflow-session=([^;]+)/.exec(setCookie);
    assert(matchCookie, "POST /api/session must issue estateflow-session cookie");
    assert(/HttpOnly/i.test(setCookie));
    assert(/SameSite=Strict/i.test(setCookie));
    const shahidCookie = `estateflow-session=${matchCookie[1]}`;

    const wsRes = await workspaceGet(makeReq("/api/workspace", { cookie: shahidCookie }));
    assert.equal(wsRes.status, 200);
    const ws = await wsRes.json();
    assert.equal(ws.currentMember.username, "Shahid");
    assert.equal(ws.currentMember.role, "Admin");
    assert.equal(ws.currentMember.passwordHash, "set");
    const shahidId = ws.currentMember.id as number;

    const switchRes = await callJson(
      workspacePost,
      "/api/workspace",
      shahidCookie,
      "view.switch",
      { id: 1 },
    );
    assert.equal(switchRes.status, 403);
    console.log("PASS: Shahid / TestOnly#12345 login, Admin session, masked passwordHash, and view.switch 403");

    // -----------------------------------------------------------------------
    // 5. client.add with DATABASE_URL unset (no "DATABASE_URL is required")
    // -----------------------------------------------------------------------
    const addClient = await callJson(
      workspacePost,
      "/api/workspace",
      shahidCookie,
      "client.add",
      {
        name: "Rohan Kulkarni",
        phone: "+919820012345",
        email: "rohan@example.com",
        budget: 15000000,
        location: "Baner",
        beds: 3,
        area: 1850,
        consent: true,
        homeLoan: false,
      },
    );
    assert.equal(addClient.status, 200, JSON.stringify(addClient.body));
    assert.equal(
      JSON.stringify(addClient.body).includes("DATABASE_URL is required"),
      false,
    );
    const clientId = addClient.body.id as number;
    assert(addClient.body.data.clients.some((c: { id: number }) => c.id === clientId));
    console.log("PASS: client.add succeeds with DATABASE_URL unset and persists to Google Sheets");

    // -----------------------------------------------------------------------
    // 6. Admin user account CRUD + Non-admin 403 enforcement (even with manageTeam=true)
    // -----------------------------------------------------------------------
    const addStaff = await callJson(
      workspacePost,
      "/api/workspace",
      shahidCookie,
      "member.add",
      {
        name: "Meera Nair",
        username: "meera.nair",
        email: "meera@example.com",
        role: "Staff",
        title: "Senior Advisor",
        phone: "+919811122233",
        password: "MeeraPass123",
        active: true,
      },
    );
    assert.equal(addStaff.status, 200, JSON.stringify(addStaff.body));
    const staffId = addStaff.body.id as number;

    const addPartner = await callJson(
      workspacePost,
      "/api/workspace",
      shahidCookie,
      "member.add",
      {
        name: "Vikram Joshi",
        username: "vikram.cp",
        email: "",
        role: "Channel Partner",
        password: "VikramPass123",
        active: true,
      },
    );
    assert.equal(addPartner.status, 200, JSON.stringify(addPartner.body));
    const partnerId = addPartner.body.id as number;

    // Edit Staff user (change username & password)
    const editStaff = await callJson(
      workspacePost,
      "/api/workspace",
      shahidCookie,
      "member.edit",
      {
        id: staffId,
        name: "Meera Nair Updated",
        username: "meera.updated",
        email: "meera@example.com",
        role: "Staff",
        password: "MeeraNewPass456",
        active: true,
      },
    );
    assert.equal(editStaff.status, 200, JSON.stringify(editStaff.body));

    // Old password fails, new username + new password authenticates
    const staffOldLogin = await sessionPost(
      makeReq("/api/session", {
        method: "POST",
        body: { username: "meera.updated", password: "MeeraPass123" },
      }),
    );
    assert.equal(staffOldLogin.status, 401);

    const staffLogin = await sessionPost(
      makeReq("/api/session", {
        method: "POST",
        body: { username: "meera.updated", password: "MeeraNewPass456" },
      }),
    );
    assert.equal(staffLogin.status, 200);
    const staffCookie = `estateflow-session=${/estateflow-session=([^;]+)/.exec(staffLogin.headers.get("set-cookie") || "")![1]}`;

    const partnerLogin = await sessionPost(
      makeReq("/api/session", {
        method: "POST",
        body: { username: "vikram.cp", password: "VikramPass123" },
      }),
    );
    assert.equal(partnerLogin.status, 200);
    const partnerCookie = `estateflow-session=${/estateflow-session=([^;]+)/.exec(partnerLogin.headers.get("set-cookie") || "")![1]}`;

    // Enable manageTeam + exportData in permissions for Staff & Channel Partner
    // to prove non-admin user account actions STILL return 403!
    const permSave = await callJson(
      workspacePost,
      "/api/workspace",
      shahidCookie,
      "permissions.save",
      {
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
            manageAccess: false,
            viewLoans: true,
            manageLoans: true,
            viewVault: true,
            uploadDocuments: true,
            reviewDocuments: false,
            manageLenders: false,
            viewFinancials: true,
            manageBilling: true,
            manageTasks: true,
            sendWorksheet: false,
            manageRera: false,
            managePartnerProfile: false,
            manageCommission: false,
            viewReports: true,
          },
          "Channel Partner": {
            viewAllClients: false,
            assignClients: false,
            messageClients: false,
            bookVisits: true,
            closeDeals: false,
            exportData: true,
            manageInventory: false,
            manageTeam: true,
            manageSettings: false,
            manageBusiness: false,
            manageAccess: false,
            viewLoans: false,
            manageLoans: false,
            viewVault: false,
            uploadDocuments: false,
            reviewDocuments: false,
            manageLenders: false,
            viewFinancials: false,
            manageBilling: false,
            manageTasks: false,
            sendWorksheet: false,
            manageRera: false,
            managePartnerProfile: true,
            manageCommission: false,
            viewReports: false,
          },
        },
      },
    );
    assert.equal(permSave.status, 200);

    for (const [label, cookie] of [
      ["Staff", staffCookie],
      ["Channel Partner", partnerCookie],
    ] as const) {
      for (const [action, payload] of [
        ["member.add", { name: "Hacker", username: "hacker1", role: "Staff", password: "Password123" }],
        ["member.edit", { id: staffId, name: "Edited", username: "meera.updated", role: "Staff" }],
        ["member.update", { id: staffId, role: "Admin" }],
        ["member.delete", { id: staffId }],
      ] as const) {
        const res = await callJson(workspacePost, "/api/workspace", cookie, action, payload);
        assert.equal(res.status, 403, `${label} must get 403 on ${action}`);
      }

      const exportUsersRes = await exportGet(
        makeReq("/api/export?format=xlsx&dataset=users", { cookie }),
      );
      assert.equal(exportUsersRes.status, 403, `${label} must get 403 on export?dataset=users`);

      const otherWaRes = await callJson(
        operationsPost,
        "/api/operations",
        cookie,
        "member.whatsapp",
        { id: shahidId, personalWhatsapp: "+919988776655", worksheetOptIn: true },
      );
      assert.equal(otherWaRes.status, 403, `${label} must get 403 targeting another member on member.whatsapp`);
    }

    // Staff CAN update own WhatsApp preferences
    const ownWaRes = await callJson(
      operationsPost,
      "/api/operations",
      staffCookie,
      "member.whatsapp",
      { id: staffId, personalWhatsapp: "+919811122233", worksheetOptIn: true },
    );
    assert.equal(ownWaRes.status, 200);

    // Shahid cannot be deleted
    const delShahid = await callJson(
      workspacePost,
      "/api/workspace",
      shahidCookie,
      "member.delete",
      { id: shahidId },
    );
    assert.equal(delShahid.status, 400);

    // Admin exports users XLSX cleanly
    const adminExportUsers = await exportGet(
      makeReq("/api/export?format=xlsx&dataset=users", { cookie: shahidCookie }),
    );
    assert.equal(adminExportUsers.status, 200);

    // Admin deletes created users
    assert.equal(
      (await callJson(workspacePost, "/api/workspace", shahidCookie, "member.delete", { id: staffId })).status,
      200,
    );
    assert.equal(
      (await callJson(workspacePost, "/api/workspace", shahidCookie, "member.delete", { id: partnerId })).status,
      200,
    );
    // Deleted user's session cookie no longer resolves
    const deletedSessionCheck = await workspaceGet(makeReq("/api/workspace", { cookie: staffCookie }));
    assert.equal(deletedSessionCheck.status, 401);
    console.log("PASS: Admin user CRUD, login with created user, and strict non-admin 403 enforcement");

    // -----------------------------------------------------------------------
    // 7. Full CRUD across all modules with DATABASE_URL unset
    // -----------------------------------------------------------------------
    // 7a. Client Update
    assert.equal(
      (
        await callJson(workspacePost, "/api/workspace", shahidCookie, "client.update", {
          id: clientId,
          name: "Rohan Kulkarni Updated",
          phone: "+919820012345",
          email: "rohan@example.com",
          status: "Nurturing",
          budget: 18000000,
          location: "Wakad",
          beds: 3,
          area: 1950,
          consent: true,
        })
      ).status,
      200,
    );

    // 7b. Developers CRUD (Create, Read, Update)
    const devCreate = await callJson(
      operationsPost,
      "/api/operations",
      shahidCookie,
      "developer.save",
      { name: "Horizon Infra", city: "Pune", email: "dev@horizon.example.com" },
    );
    assert.equal(devCreate.status, 200);
    const devId = devCreate.body.id as number;
    assert.equal(
      (
        await callJson(operationsPost, "/api/operations", shahidCookie, "developer.save", {
          id: devId,
          name: "Horizon Infra Pvt Ltd",
          city: "Pune",
          email: "dev@horizon.example.com",
        })
      ).status,
      200,
    );

    // 7c. Agreements CRUD (Create, Read, Update, Delete)
    const agrCreate = await callJson(
      operationsPost,
      "/api/operations",
      shahidCookie,
      "agreement.save",
      {
        developerId: devId,
        developerProject: "Horizon Crest",
        rateBps: 250,
        gstBps: 1800,
        basis: "Agreement value",
        payoutTrigger: "On booking",
        paymentTermsDays: 30,
        effectiveFrom: "2026-01-01",
      },
    );
    assert.equal(agrCreate.status, 200);
    const agrId = agrCreate.body.id as number;
    assert.equal(
      (
        await callJson(operationsPost, "/api/operations", shahidCookie, "agreement.status", {
          id: agrId,
          status: "Paused",
        })
      ).status,
      200,
    );

    // 7d. Properties CRUD (Create, Read, Update)
    const propCreate = await callJson(
      workspacePost,
      "/api/workspace",
      shahidCookie,
      "property.add",
      {
        name: "Horizon Crest 401",
        location: "Baner",
        city: "Pune",
        category: "Residential",
        type: "Apartment",
        price: 16000000,
        beds: 3,
        baths: 3,
        area: 1800,
        developerId: devId,
        projectName: "Horizon Crest",
      },
    );
    assert.equal(propCreate.status, 200);
    const propId = propCreate.body.id as number;
    assert.equal(
      (
        await callJson(workspacePost, "/api/workspace", shahidCookie, "property.edit", {
          id: propId,
          name: "Horizon Crest 401 Penthouse",
          price: 17500000,
        })
      ).status,
      200,
    );

    // 7e. Leads CRUD (Create, Read, Update)
    const leadCreate = await callJson(
      workspacePost,
      "/api/workspace",
      shahidCookie,
      "lead.add",
      {
        name: "Rohan Lead",
        phone: "+919820012399",
        email: "rohan.lead@example.com",
        source: "Website",
        budget: 18000000,
        location: "Baner",
        beds: 3,
        area: 1800,
        consent: true,
      },
    );
    assert.equal(leadCreate.status, 200, JSON.stringify(leadCreate.body));
    const leadId = leadCreate.body.id as number;
    const leadStage = await callJson(
      workspacePost,
      "/api/workspace",
      shahidCookie,
      "lead.stage",
      {
        id: leadId,
        stage: "Interested",
        reason: "Spoke with buyer about Baner 3 BHK options",
      },
    );
    assert.equal(leadStage.status, 200, JSON.stringify(leadStage.body));

    // 7f. Visits CRUD (Create, Read, Update, Delete)
    const visitAt = new Date(Date.now() + 2 * 86400000).toISOString();
    const visitCreate = await callJson(
      workspacePost,
      "/api/workspace",
      shahidCookie,
      "visit.book",
      { leadId, propertyId: propId, scheduledAt: visitAt, note: "Morning visit" },
    );
    assert.equal(visitCreate.status, 200, JSON.stringify(visitCreate.body));
    const visitId = visitCreate.body.id as number;
    assert.equal(
      (
        await callJson(workspacePost, "/api/workspace", shahidCookie, "visit.status", {
          id: visitId,
          status: "Completed",
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await callJson(workspacePost, "/api/workspace", shahidCookie, "visit.delete", {
          id: visitId,
        })
      ).status,
      200,
    );

    // 7g. Tasks CRUD (Create, Read, Update, Delete)
    const taskCreate = await callJson(
      operationsPost,
      "/api/operations",
      shahidCookie,
      "task.create",
      {
        title: "Verify PAN & salary slips",
        category: "Documentation",
        priority: "High",
        assigneeId: shahidId,
        clientId,
      },
    );
    assert.equal(taskCreate.status, 200);
    const taskId = taskCreate.body.id as number;
    assert.equal(
      (
        await callJson(operationsPost, "/api/operations", shahidCookie, "task.status", {
          id: taskId,
          status: "Completed",
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await callJson(operationsPost, "/api/operations", shahidCookie, "task.delete", {
          id: taskId,
        })
      ).status,
      200,
    );

    // 7h. Lenders CRUD (Create, Read, Update)
    const lenderCreate = await callJson(
      financePost,
      "/api/finance",
      shahidCookie,
      "lender.save",
      {
        name: "Axis Demo Bank",
        kind: "Bank",
        product: "Home Loan Prime",
        rate: 8.4,
        fee: 0.5,
        minCreditScore: 700,
        minMonthlyIncome: 30000,
        maxFoir: 60,
        maxLtv: 85,
        minAge: 21,
        maxAgeAtMaturity: 65,
        minEmploymentMonths: 12,
        maxTenureYears: 30,
        minAmount: 500000,
        maxAmount: 50000000,
        employments: "Salaried",
        propertyTypes: "Apartment",
        requiredDocuments: "Identity proof, PAN card",
        purposes: "Home purchase",
        cities: "All cities",
        turnaroundDays: 7,
      },
    );
    assert.equal(lenderCreate.status, 200, JSON.stringify(lenderCreate.body));
    const lenderId = lenderCreate.body.id as number;
    assert.equal(
      (
        await callJson(financePost, "/api/finance", shahidCookie, "lender.toggle", {
          id: lenderId,
          active: true,
        })
      ).status,
      200,
    );

    // 7i. Loan Profiles CRUD (Create, Read, Update)
    const loanSave = await callJson(
      financePost,
      "/api/finance",
      shahidCookie,
      "loan.save",
      {
        clientId,
        employment: "Salaried",
        purpose: "Home purchase",
        propertyType: "Apartment",
        monthlyIncome: 250000,
        coApplicantIncome: 0,
        existingEmi: 0,
        age: 32,
        creditScore: 790,
        requestedAmount: 8000000,
        propertyValue: 16000000,
        tenureYears: 20,
        employmentMonths: 48,
        city: "Pune",
        consent: true,
      },
    );
    assert.equal(loanSave.status, 200, JSON.stringify(loanSave.body));
    assert.equal(
      (
        await callJson(financePost, "/api/finance", shahidCookie, "loan.save", {
          clientId,
          employment: "Salaried",
          purpose: "Home purchase",
          propertyType: "Apartment",
          monthlyIncome: 275000,
          coApplicantIncome: 0,
          existingEmi: 0,
          age: 32,
          creditScore: 800,
          requestedAmount: 8500000,
          propertyValue: 16000000,
          tenureYears: 20,
          employmentMonths: 48,
          city: "Pune",
          consent: true,
        })
      ).status,
      200,
    );

    // 7j. Loan Applications CRUD (Create, Read, Update, Delete)
    const appCreate = await callJson(
      financePost,
      "/api/finance",
      shahidCookie,
      "loan.application.create",
      { clientId, lenderId },
    );
    assert.equal(appCreate.status, 200, JSON.stringify(appCreate.body));
    const appId = appCreate.body.id as number;
    assert.equal(
      (
        await callJson(
          financePost,
          "/api/finance",
          shahidCookie,
          "loan.application.update",
          { id: appId, status: "Documents pending", notes: "Collecting KYC" },
        )
      ).status,
      200,
    );
    assert.equal(
      (
        await callJson(
          financePost,
          "/api/finance",
          shahidCookie,
          "loan.application.delete",
          { id: appId },
        )
      ).status,
      200,
    );

    // Delete Loan Profile & Lender
    assert.equal(
      (await callJson(financePost, "/api/finance", shahidCookie, "loan.delete", { clientId })).status,
      200,
    );
    assert.equal(
      (await callJson(financePost, "/api/finance", shahidCookie, "lender.delete", { id: lenderId })).status,
      200,
    );

    // 7k. Quotations CRUD (Create, Read, Update, Delete)
    const quoteCreate = await callJson(
      operationsPost,
      "/api/operations",
      shahidCookie,
      "quotation.create",
      {
        clientId,
        propertyId: propId,
        vertical: "Real estate",
        state: "Maharashtra",
        loanAmount: 80,
      },
    );
    assert.equal(quoteCreate.status, 200, JSON.stringify(quoteCreate.body));
    const quoteId = quoteCreate.body.id as number;
    assert.equal(
      (
        await callJson(operationsPost, "/api/operations", shahidCookie, "quotation.status", {
          id: quoteId,
          status: "Shared",
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await callJson(operationsPost, "/api/operations", shahidCookie, "quotation.delete", {
          id: quoteId,
        })
      ).status,
      200,
    );

    // 7l. Invoices & Receipts CRUD (Create, Read, Update, Delete)
    const invCreate = await callJson(
      billingPost,
      "/api/billing",
      shahidCookie,
      "invoice.save",
      {
        kind: "Client",
        clientId,
        billToName: "Rohan Kulkarni Updated",
        issueDate: "2026-12-01",
        dueDate: "2026-12-20",
        lines: [{ description: "Advisory fee", quantity: 1, rate: 100000, gstBps: 1800 }],
      },
    );
    assert.equal(invCreate.status, 200, JSON.stringify(invCreate.body));
    const invId = invCreate.body.id as number;
    assert.equal(
      (
        await callJson(billingPost, "/api/billing", shahidCookie, "invoice.save", {
          id: invId,
          kind: "Client",
          clientId,
          billToName: "Rohan Kulkarni Edited",
          issueDate: "2026-12-01",
          dueDate: "2026-12-25",
          lines: [{ description: "Advisory fee", quantity: 1, rate: 120000, gstBps: 1800 }],
        })
      ).status,
      200,
    );

    const rcptCreate = await callJson(
      billingPost,
      "/api/billing",
      shahidCookie,
      "receipt.save",
      {
        invoiceId: invId,
        amount: 50000,
        tdsAmount: 0,
        mode: "UPI",
        receivedAt: "2026-12-05",
      },
    );
    assert.equal(rcptCreate.status, 200, JSON.stringify(rcptCreate.body));
    const rcptId = rcptCreate.body.id as number;
    assert.equal(
      (
        await callJson(billingPost, "/api/billing", shahidCookie, "receipt.save", {
          id: rcptId,
          invoiceId: invId,
          amount: 60000,
          tdsAmount: 0,
          mode: "Bank transfer",
          receivedAt: "2026-12-06",
        })
      ).status,
      200,
    );
    assert.equal(
      (await callJson(billingPost, "/api/billing", shahidCookie, "receipt.delete", { id: rcptId })).status,
      200,
    );
    assert.equal(
      (await callJson(billingPost, "/api/billing", shahidCookie, "invoice.delete", { id: invId })).status,
      200,
    );

    // 7m. Cleanup remaining entities via Delete actions (Property -> Developer -> Agreement, Lead, Client)
    assert.equal(
      (await callJson(workspacePost, "/api/workspace", shahidCookie, "property.delete", { id: propId })).status,
      200,
    );
    assert.equal(
      (await callJson(operationsPost, "/api/operations", shahidCookie, "agreement.delete", { id: agrId })).status,
      200,
    );
    assert.equal(
      (await callJson(operationsPost, "/api/operations", shahidCookie, "developer.delete", { id: devId })).status,
      200,
    );
    assert.equal(
      (await callJson(workspacePost, "/api/workspace", shahidCookie, "lead.delete", { id: leadId })).status,
      200,
    );
    assert.equal(
      (await callJson(workspacePost, "/api/workspace", shahidCookie, "client.delete", { id: clientId })).status,
      200,
    );

    // Verify clean state after deletes
    const finalWs = await (await workspaceGet(makeReq("/api/workspace", { cookie: shahidCookie }))).json();
    assert.equal(finalWs.clients.some((c: { id: number }) => c.id === clientId), false);
    assert.equal(finalWs.leads.some((l: { id: number }) => l.id === leadId), false);
    assert.equal(finalWs.properties.some((p: { id: number }) => p.id === propId), false);

    // Verify CSV exports & DELETE /api/session
    const csvClients = await exportGet(makeReq("/api/export?type=clients", { cookie: shahidCookie }));
    assert.equal(csvClients.status, 200);
    const logoutRes = await sessionDelete(makeReq("/api/session", { method: "DELETE" }));
    assert.equal(logoutRes.status, 200);

    console.log("PASS: full CRUD across Clients, Leads, Properties, Visits, Tasks, Quotations, Invoices, Receipts, Loan Profiles, Loan Applications, Lenders, Developers, and Agreements");
  } finally {
    mock.restore();
  }
}

run().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
