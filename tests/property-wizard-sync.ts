import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { google } from "googleapis";
import { NextRequest } from "next/server";
import { installMockGoogleSheets } from "./_mock-sheets";
import { issueSession } from "@/lib/access";
import { datasetSheets } from "@/lib/export-datasets";
import {
  ensureSheetTabs,
  getRows,
  resetSheetMetadataCache,
  SHEET_SCHEMAS,
  updateRowById,
} from "@/lib/sheets-db";
import { loadWorkspaceFromSheets } from "@/lib/sheets-workspace";
import {
  computeUnitListPrice,
  DEFAULT_AMENITY_OPTIONS,
  DEFAULT_PAYMENT_MILESTONES,
  floorsToFloorPlan,
  generateAllUnits,
  generateFloorRows,
  generateFloorUnits,
  resolvePropertyImage,
} from "@/lib/unit-wizard";
import { ensureWorkspace } from "@/lib/workspace";
import { POST as sessionPost } from "@/app/api/session/route";
import { POST as workspacePost } from "@/app/api/workspace/route";
import { POST as unitsPost } from "@/app/api/units/route";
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
  const body = await res.json();
  return { status: res.status, body };
}

async function signIn(username: string, password: string): Promise<string> {
  const res = await sessionPost(
    makeReq("/api/session", {
      method: "POST",
      body: { username, password },
    }),
  );
  assert.equal(res.status, 200, `Login failed for ${username}`);
  const match = /estateflow-session=([^;]+)/.exec(
    res.headers.get("set-cookie") || "",
  );
  assert(match, "Expected session cookie");
  return `estateflow-session=${match[1]}`;
}

async function run() {
  // =========================================================================
  // 1. Pure Floor & Unit Auto-Generation (src/lib/unit-wizard.ts)
  // =========================================================================
  const floors5 = generateFloorRows(5, [], false, "A", 2);
  assert.equal(floors5.length, 5);
  assert.deepEqual(
    floors5.map((f) => f.floor),
    ["1", "2", "3", "4", "5"],
  );

  // Configure custom counts & towers on floors 1..5, increase to 7, then trim to 3
  floors5[0].unitCount = 2;
  floors5[1].unitCount = 4;
  floors5[1].tower = "B";
  floors5[2].unitCount = 3;
  floors5[3].unitCount = 1;
  floors5[4].unitCount = 5;

  const floors7 = generateFloorRows(7, floors5, false, "A", 2);
  assert.equal(floors7.length, 7);
  assert.deepEqual(
    floors7.map((f) => f.floor),
    ["1", "2", "3", "4", "5", "6", "7"],
  );
  assert.deepEqual(
    floors7.slice(0, 5).map((f) => f.unitCount),
    [2, 4, 3, 1, 5],
  );
  assert.equal(floors7[1].tower, "B");

  const floors3 = generateFloorRows(3, floors7, false, "A", 2);
  assert.equal(floors3.length, 3);
  assert.deepEqual(
    floors3.map((f) => f.floor),
    ["1", "2", "3"],
  );
  assert.deepEqual(
    floors3.map((f) => f.unitCount),
    [2, 4, 3],
  );
  assert.equal(floors3[1].tower, "B");

  // Ground floor toggle
  const groundFloors = generateFloorRows(4, [], true, "T1", 2);
  assert.deepEqual(
    groundFloors.map((f) => f.floor),
    ["G", "1", "2", "3"],
  );
  const groundUnits = generateFloorUnits(groundFloors[0], {
    category: "Residential",
    type: "Apartment",
    basePrice: 8000000,
  });
  assert.equal(groundUnits.length, 2);
  assert.equal(groundUnits[0].unitNo, "T1-G01");
  assert.equal(groundUnits[1].unitNo, "T1-G02");

  // Per-floor counts [2, 4, 3] => 9 units, pricing breakdown, draft preservation
  const defaults = {
    category: "Residential",
    type: "Apartment",
    config: "3 BHK",
    carpetSqft: 1150,
    superBuiltupArea: 1480,
    facing: "North-East",
    basePrice: 10000000,
    floorRisePerFloor: 150000,
    plcAmount: 250000,
    otherCharges: 100000,
    amenities: [...DEFAULT_AMENITY_OPTIONS.slice(0, 3)],
    paymentMilestones: DEFAULT_PAYMENT_MILESTONES,
  };
  const generated9 = generateAllUnits(floors3, defaults);
  assert.equal(generated9.length, 9);
  assert.deepEqual(
    generated9.map((u) => [u.floor, u.unitNo]),
    [
      ["1", "A-101"],
      ["1", "A-102"],
      ["2", "B-201"],
      ["2", "B-202"],
      ["2", "B-203"],
      ["2", "B-204"],
      ["3", "A-301"],
      ["3", "A-302"],
      ["3", "A-303"],
    ],
  );
  // Pricing breakdown sums check (floor index 0 => 0 rise, index 2 => 300k rise)
  assert.equal(
    generated9[0].listPrice,
    computeUnitListPrice({
      basePrice: 10000000,
      floorRise: 0,
      plcAmount: 250000,
      otherCharges: 100000,
    }),
  );
  assert.equal(generated9[0].listPrice, 10350000);
  assert.equal(generated9[6].floorRise, 300000);
  assert.equal(generated9[6].listPrice, 10650000);

  // Draft preservation when unit count changes on floor 2 (4 -> 5)
  const editedDrafts = generated9.map((u) =>
    u.key === "1::1"
      ? { ...u, unitNo: "B-202-CUSTOM", config: "3 BHK Penthouse", basePrice: 12500000 }
      : u,
  );
  const floor2Expanded = { ...floors3[1], unitCount: 5 };
  const floor2Units = generateFloorUnits(floor2Expanded, defaults, editedDrafts);
  assert.equal(floor2Units.length, 5);
  assert.equal(floor2Units[1].unitNo, "B-202-CUSTOM");
  assert.equal(floor2Units[1].config, "3 BHK Penthouse");
  assert.equal(floor2Units[1].basePrice, 12500000);
  assert.equal(floor2Units[4].unitNo, "B-205");

  assert.equal(floorsToFloorPlan(floors3).length, 3);
  assert.equal(resolvePropertyImage("skyline"), "/images/skyline.jpg");
  console.log("PASS: pure floor & unit auto-generation, draft preservation, ground toggle, and pricing sums");

  // =========================================================================
  // 2. Schema Evolution & property.createWithUnits Persistence + Rollback
  // =========================================================================
  const mock = installMockGoogleSheets();
  try {
    assert.equal(process.env.DATABASE_URL, undefined);
    assert.equal(SHEET_SCHEMAS.Units.length, 35);

    // Seed legacy Properties (21 cols) & Units (20 cols) without UnitDetails / UnitInterests
    const legacyPropHeaders = SHEET_SCHEMAS.Properties.slice(0, 21);
    mock.seedTab("Properties", legacyPropHeaders, [
      {
        id: 501,
        title: "Legacy Crest",
        location: "Kothrud",
        price: 9500000,
        bedrooms: 2,
        area_sqft: 1100,
        type: "Apartment",
        status: "Available",
        city: "Pune",
        project_name: "Legacy Crest",
        category: "Residential",
      },
    ]);
    mock.seedTab("Units", SHEET_SCHEMAS.Units.slice(0, 20), []);

    resetSheetMetadataCache();
    await ensureSheetTabs();

    assert.equal(mock.tabs.get("Units")!.rows[0].length, 35);
    assert.equal(mock.tabs.get("Properties")!.rows[0].length, SHEET_SCHEMAS.Properties.length);
    for (const col of [
      "total_floors",
      "amenities",
      "payment_milestones_json",
      "floor_plan_json",
    ]) {
      assert(
        mock.tabs.get("Properties")!.rows[0].includes(col),
        `Properties schema missing ${col}`,
      );
    }
    const legacyPropRows = await getRows("Properties");
    assert.equal(legacyPropRows.length, 1);
    assert.equal(legacyPropRows[0].title, "Legacy Crest");
    assert.deepEqual(mock.tabs.get("UnitDetails")!.rows[0], SHEET_SCHEMAS.UnitDetails);
    assert.deepEqual(mock.tabs.get("UnitInterests")!.rows[0], SHEET_SCHEMAS.UnitInterests);

    await ensureWorkspace();
    const adminCookie = `estateflow-session=${issueSession("Shahid")}`;

    // Create Staff ("Admin" UI) and Channel Partner users
    const staff1Id = (
      await callJson(workspacePost, "/api/workspace", adminCookie, "member.add", {
        name: "Advisor One",
        username: "adv.one",
        email: "adv1@crm.test",
        role: "Staff",
        password: "Password123",
        active: true,
      })
    ).body.id as number;
    const staff2Id = (
      await callJson(workspacePost, "/api/workspace", adminCookie, "member.add", {
        name: "Advisor Two",
        username: "adv.two",
        email: "adv2@crm.test",
        role: "Staff",
        password: "Password123",
        active: true,
      })
    ).body.id as number;
    const cpId = (
      await callJson(workspacePost, "/api/workspace", adminCookie, "member.add", {
        name: "Partner Wizard",
        username: "cp.wizard",
        email: "cpwiz@crm.test",
        role: "Channel Partner",
        password: "Password123",
        active: true,
      })
    ).body.id as number;

    const staff1Cookie = await signIn("adv.one", "Password123");
    const cpCookie = await signIn("cp.wizard", "Password123");

    // Create buyer clients owned by different roles (clients WITHOUT pre-existing leads to verify auto-lead without capture)
    const addClient = async (
      cookie: string,
      name: string,
      phone: string,
      ownerId?: number,
    ) => {
      const r = await callJson(workspacePost, "/api/workspace", cookie, "client.add", {
        name,
        phone,
        email: `${name.toLowerCase().replace(/[^a-z0-9]/g, "")}@buyer.test`,
        budget: 15000000,
        location: "Baner",
        beds: 3,
        area: 1400,
        consent: true,
        ...(ownerId ? { ownerId } : {}),
      });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      return r.body.id as number;
    };

    const buyerStaff1Id = await addClient(staff1Cookie, "Buyer Alpha", "+919820001001");
    const buyerStaff2Id = await addClient(adminCookie, "Buyer Beta", "+919820001002", staff2Id);
    const buyerCpId = await addClient(cpCookie, "Buyer Partner", "+919820001003");
    const buyerMasterId = await addClient(adminCookie, "Buyer Master", "+919820001004", 1);

    // Also create a client via raw tab or check Leads before wizard Booked/Sold creation
    const messagesBeforeWizard = (await getRows("Messages")).length;

    // Create property + 4 units (Available, On hold, Booked, Sold) via property.createWithUnits
    const wizardPayload = {
      property: {
        name: "Emerald Horizon",
        projectName: "Emerald Horizon",
        category: "Residential",
        type: "Apartment",
        location: "Baner",
        city: "Pune",
        reraNumber: "P52100077889",
        phase: "Tower A",
        possession: "Dec 2027",
        price: 11000000,
        beds: 3,
        baths: 3,
        area: 1520,
        carpetArea: 1180,
        description: "Sales-ready luxury tower with panoramic views.",
        image: "skyline",
        totalFloors: 3,
        amenities: ["Clubhouse", "Swimming pool", "EV charging"],
        paymentMilestones: DEFAULT_PAYMENT_MILESTONES,
        floorPlan: [
          { floor: "1", tower: "A", unitCount: 2 },
          { floor: "2", tower: "A", unitCount: 1 },
          { floor: "3", tower: "A", unitCount: 1 },
        ],
      },
      units: [
        {
          unitNo: "A-101",
          tower: "A",
          floor: "1",
          category: "Residential",
          type: "Apartment",
          config: "3 BHK",
          carpetSqft: 1180,
          superBuiltupArea: 1520,
          facing: "East",
          basePrice: 11000000,
          floorRise: 0,
          plcAmount: 200000,
          otherCharges: 150000,
          listPrice: 11350000,
          status: "Available",
          description: "Corner East-facing unit overlooking podium.",
          amenities: ["Clubhouse", "EV charging"],
          paymentMilestones: DEFAULT_PAYMENT_MILESTONES,
        },
        {
          unitNo: "A-102",
          tower: "A",
          floor: "1",
          category: "Residential",
          type: "Apartment",
          config: "3 BHK",
          carpetSqft: 1180,
          superBuiltupArea: 1520,
          facing: "North-East",
          basePrice: 11000000,
          floorRise: 0,
          plcAmount: 250000,
          otherCharges: 150000,
          listPrice: 11400000,
          status: "On hold",
          clientId: buyerCpId,
          holdExpiresAt: "2027-01-15",
        },
        {
          unitNo: "A-201",
          tower: "A",
          floor: "2",
          category: "Residential",
          type: "Apartment",
          config: "3 BHK",
          carpetSqft: 1200,
          superBuiltupArea: 1560,
          facing: "North",
          basePrice: 11200000,
          floorRise: 150000,
          plcAmount: 200000,
          otherCharges: 150000,
          listPrice: 11700000,
          status: "Booked",
          clientId: buyerStaff1Id,
          agreementValue: 11650000,
        },
        {
          unitNo: "A-301",
          tower: "A",
          floor: "3",
          category: "Residential",
          type: "Penthouse",
          config: "4 BHK",
          carpetSqft: 1850,
          superBuiltupArea: 2350,
          facing: "North-East",
          basePrice: 18000000,
          floorRise: 300000,
          plcAmount: 500000,
          otherCharges: 200000,
          listPrice: 19000000,
          status: "Sold",
          clientId: buyerMasterId,
          agreementValue: 18800000,
        },
      ],
    };

    const wizRes = await callJson(
      unitsPost,
      "/api/units",
      adminCookie,
      "property.createWithUnits",
      wizardPayload,
    );
    assert.equal(wizRes.status, 200, JSON.stringify(wizRes.body));
    const wizPropId = wizRes.body.propertyId as number;
    assert.equal(wizRes.body.createdUnits, 4);

    // Ensure no WhatsApp capture() messages were triggered by Booked/Sold lead auto-creation
    assert.equal((await getRows("Messages")).length, messagesBeforeWizard);

    // Fresh reload via loadWorkspaceFromSheets() verifies full persistence
    const reloaded = await loadWorkspaceFromSheets(1);
    const savedProp = reloaded.properties.find((p) => p.id === wizPropId)!;
    assert(savedProp, "Created property must exist after fresh reload");
    assert.equal(savedProp.totalFloors, 3);
    assert.deepEqual(savedProp.amenities, ["Clubhouse", "Swimming pool", "EV charging"]);
    assert.equal(savedProp.paymentMilestones?.length, 4);
    assert.equal(savedProp.floorPlan?.length, 3);
    assert.equal(savedProp.image, "/images/skyline.jpg");

    const propUnits = reloaded.operations.units.filter((u) => u.propertyId === wizPropId);
    assert.equal(propUnits.length, 4);
    const u101 = propUnits.find((u) => u.unitNo === "A-101")!;
    const u102 = propUnits.find((u) => u.unitNo === "A-102")!;
    const u201 = propUnits.find((u) => u.unitNo === "A-201")!;
    const u301 = propUnits.find((u) => u.unitNo === "A-301")!;
    assert.equal(u101.status, "Available");
    assert.equal(u101.description, "Corner East-facing unit overlooking podium.");
    assert.deepEqual(u101.amenities, ["Clubhouse", "EV charging"]);
    assert.equal(u101.paymentMilestones?.length, 4);
    assert.equal(u101.listPrice, 11350000);
    assert.equal(u102.status, "On hold");
    assert.equal(u102.clientId, buyerCpId);
    assert.equal(u201.status, "Booked");
    assert(u201.quotationId, "Booked unit should have auto-created quotation");
    assert.equal(u301.status, "Sold");
    assert(u301.quotationId, "Sold unit should have auto-created quotation");

    // Existing property.edit flow (/api/workspace) must NOT wipe totalFloors/amenities/paymentMilestones/floorPlan
    const editRes = await callJson(
      workspacePost,
      "/api/workspace",
      adminCookie,
      "property.edit",
      {
        id: wizPropId,
        name: "Emerald Horizon",
        projectName: "Emerald Horizon",
        category: "Residential",
        type: "Apartment",
        location: "Baner",
        city: "Pune",
        price: 11000000,
        beds: 3,
        baths: 3,
        area: 1520,
        available: true,
        description: "Updated core description via legacy property.edit.",
      },
    );
    assert.equal(editRes.status, 200, JSON.stringify(editRes.body));
    const afterLegacyEdit = (await loadWorkspaceFromSheets(1)).properties.find(
      (p) => p.id === wizPropId,
    )!;
    assert.equal(afterLegacyEdit.totalFloors, 3);
    assert.equal(afterLegacyEdit.amenities?.length, 3);
    assert.equal(afterLegacyEdit.paymentMilestones?.length, 4);
    assert.equal(afterLegacyEdit.floorPlan?.length, 3);

    // Validation & Rollback check
    const countsBeforeRollback = {
      properties: (await getRows("Properties")).length,
      units: (await getRows("Units")).length,
      details: (await getRows("UnitDetails")).length,
      quotations: (await getRows("Quotations")).length,
    };

    // 2a. Upfront validation rejection (duplicate unitNo in same tower)
    const dupRes = await callJson(
      unitsPost,
      "/api/units",
      adminCookie,
      "property.createWithUnits",
      {
        property: {
          name: "Duplicate Unit Project",
          category: "Residential",
          type: "Apartment",
          location: "Wakad",
          city: "Pune",
          totalFloors: 1,
        },
        units: [
          { unitNo: "101", tower: "A", floor: "1" },
          { unitNo: "101", tower: "A", floor: "1" },
        ],
      },
    );
    assert.equal(dupRes.status, 400);
    assert.match(dupRes.body.error, /Duplicate unit/i);

    // 2b. Mid-flight failure during Quotations append rolls back Properties, Units, UnitDetails
    const rawSheets = google.sheets({ version: "v4" }) as unknown as {
      spreadsheets: {
        values: {
          append: (args: { range: string; requestBody: unknown }) => Promise<unknown>;
        };
      };
    };
    const origAppend = rawSheets.spreadsheets.values.append.bind(
      rawSheets.spreadsheets.values,
    );
    let failedOnce = false;
    rawSheets.spreadsheets.values.append = async (args) => {
      if (!failedOnce && args.range.startsWith("Quotations!")) {
        failedOnce = true;
        throw Object.assign(new Error("Simulated Quotations failure"), {
          status: 400,
          code: 400,
        });
      }
      return origAppend(args);
    };

    try {
      const rbRes = await callJson(
        unitsPost,
        "/api/units",
        adminCookie,
        "property.createWithUnits",
        {
          property: {
            name: "Rollback Tower",
            category: "Residential",
            type: "Apartment",
            location: "Hinjewadi",
            city: "Pune",
            totalFloors: 1,
          },
          units: [
            {
              unitNo: "R-101",
              tower: "R",
              floor: "1",
              status: "Booked",
              clientId: buyerMasterId,
              listPrice: 9000000,
            },
          ],
        },
      );
      assert(failedOnce, "Failure interceptor should have triggered");
      assert(rbRes.status >= 400, `Expected failure status, got ${rbRes.status}`);
    } finally {
      rawSheets.spreadsheets.values.append = origAppend;
    }

    assert.equal((await getRows("Properties")).length, countsBeforeRollback.properties);
    assert.equal((await getRows("Units")).length, countsBeforeRollback.units);
    assert.equal((await getRows("UnitDetails")).length, countsBeforeRollback.details);
    assert.equal((await getRows("Quotations")).length, countsBeforeRollback.quotations);
    console.log("PASS: schema evolution, property.createWithUnits persistence, legacy property.edit preservation, and clean rollback");

    // =========================================================================
    // 3. Buyer Client <-> Unit Inventory Status Sync (R4) & Lock Safety
    // =========================================================================
    // Available -> On hold -> Booked -> Sold on u101
    let syncRes = await callJson(unitsPost, "/api/units", staff1Cookie, "unit.syncStatus", {
      unitId: u101.id,
      status: "On hold",
      clientId: buyerStaff1Id,
      holdExpiresAt: "2027-02-01",
    });
    assert.equal(syncRes.status, 200, JSON.stringify(syncRes.body));
    assert.equal(syncRes.body.unit.status, "On hold");
    assert.equal(syncRes.body.unit.clientId, buyerStaff1Id);

    // On hold -> Available clears buyer_lead_id and client_id
    syncRes = await callJson(unitsPost, "/api/units", staff1Cookie, "unit.syncStatus", {
      unitId: u101.id,
      status: "Available",
    });
    assert.equal(syncRes.status, 200);
    assert.equal(syncRes.body.unit.status, "Available");
    assert.equal(syncRes.body.unit.clientId, null);
    assert.equal(syncRes.body.unit.buyerLeadId, null);

    // Available -> On hold -> Booked -> Sold
    syncRes = await callJson(unitsPost, "/api/units", staff1Cookie, "unit.syncStatus", {
      unitId: u101.id,
      status: "On hold",
      clientId: buyerStaff1Id,
    });
    assert.equal(syncRes.status, 200);
    syncRes = await callJson(unitsPost, "/api/units", staff1Cookie, "unit.syncStatus", {
      unitId: u101.id,
      status: "Booked",
      clientId: buyerStaff1Id,
      agreementValue: 11250000,
    });
    assert.equal(syncRes.status, 200, JSON.stringify(syncRes.body));
    assert.equal(syncRes.body.unit.status, "Booked");
    assert.equal(syncRes.body.unit.clientId, buyerStaff1Id);
    assert(syncRes.body.unit.buyerLeadId);

    // Buyer conflict 409: trying to Book or Sell u101 for a different buyer fails with 409
    const conflictBook = await callJson(
      unitsPost,
      "/api/units",
      adminCookie,
      "unit.syncStatus",
      {
        unitId: u101.id,
        status: "Booked",
        clientId: buyerStaff2Id,
      },
    );
    assert.equal(conflictBook.status, 409);

    const conflictSell = await callJson(
      unitsPost,
      "/api/units",
      adminCookie,
      "unit.syncStatus",
      {
        unitId: u101.id,
        status: "Sold",
        clientId: buyerStaff2Id,
      },
    );
    assert.equal(conflictSell.status, 409);

    // Stale lockVersion fails with 409
    const staleLockRes = await callJson(
      unitsPost,
      "/api/units",
      staff1Cookie,
      "unit.syncStatus",
      {
        unitId: u101.id,
        status: "Sold",
        clientId: buyerStaff1Id,
        expectedLockVersion: 1,
      },
    );
    assert.equal(staleLockRes.status, 409);

    // Valid Booked -> Sold
    syncRes = await callJson(unitsPost, "/api/units", staff1Cookie, "unit.syncStatus", {
      unitId: u101.id,
      status: "Sold",
      clientId: buyerStaff1Id,
      expectedLockVersion: syncRes.body.unit.lockVersion,
    });
    assert.equal(syncRes.status, 200, JSON.stringify(syncRes.body));
    assert.equal(syncRes.body.unit.status, "Sold");

    // Staff cannot reverse Sold -> Available (403); Admin without reason gets 400; Master with reason succeeds (200)
    const staffReverseSold = await callJson(
      unitsPost,
      "/api/units",
      staff1Cookie,
      "unit.syncStatus",
      { unitId: u101.id, status: "Available", reason: "Buyer backed out" },
    );
    assert.equal(staffReverseSold.status, 403);

    const shortReasonSold = await callJson(
      unitsPost,
      "/api/units",
      adminCookie,
      "unit.syncStatus",
      { unitId: u101.id, status: "Available", reason: "no" },
    );
    assert.equal(shortReasonSold.status, 400);

    const masterReverseSold = await callJson(
      unitsPost,
      "/api/units",
      adminCookie,
      "unit.syncStatus",
      { unitId: u101.id, status: "Available", reason: "Allotment cancelled mutually" },
    );
    assert.equal(masterReverseSold.status, 200, JSON.stringify(masterReverseSold.body));
    assert.equal(masterReverseSold.body.unit.status, "Available");
    assert.equal(masterReverseSold.body.unit.clientId, null);

    // Booked -> Available on u201
    const bookedToAvail = await callJson(
      unitsPost,
      "/api/units",
      adminCookie,
      "unit.syncStatus",
      { unitId: u201.id, status: "Available", reason: "Released from Buyer Client workspace" },
    );
    assert.equal(bookedToAvail.status, 200);
    assert.equal(bookedToAvail.body.unit.status, "Available");
    assert.equal(bookedToAvail.body.unit.clientId, null);
    assert.equal(bookedToAvail.body.unit.buyerLeadId, null);

    // holdUnitAtomic toggle On hold -> Available on u102 clears buyerLeadId & clientId
    const unholdRes = await callJson(unitsPost, "/api/units", adminCookie, "unit.hold", {
      unitId: u102.id,
      expectedLockVersion: u102.lockVersion,
    });
    assert.equal(unholdRes.status, 200);
    assert.equal(unholdRes.body.unit.status, "Available");
    assert.equal(unholdRes.body.unit.clientId, null);
    assert.equal(unholdRes.body.unit.buyerLeadId, null);

    // Direct Available -> Sold on u201 for a fresh client (NO existing lead):
    // single lockVersion increment + auto-creates Lead without capture() WhatsApp messages
    const directBuyerId = await addClient(adminCookie, "Direct Buyer", "+919820001099", 1);
    const msgsBeforeDirectSold = (await getRows("Messages")).length;
    const leadsBeforeDirectSold = (await getRows("Leads")).filter(
      (l) => Number(l.client_id) === directBuyerId,
    ).length;
    assert.equal(leadsBeforeDirectSold, 0);

    const verBeforeDirect = bookedToAvail.body.unit.lockVersion as number;
    const directSold = await callJson(
      unitsPost,
      "/api/units",
      adminCookie,
      "unit.syncStatus",
      {
        unitId: u201.id,
        status: "Sold",
        clientId: directBuyerId,
        expectedLockVersion: verBeforeDirect,
      },
    );
    assert.equal(directSold.status, 200, JSON.stringify(directSold.body));
    assert.equal(directSold.body.unit.status, "Sold");
    assert.equal(
      directSold.body.unit.lockVersion,
      verBeforeDirect + 1,
      "Direct Available -> Sold must increment lockVersion exactly once",
    );
    const leadsAfterDirectSold = (await getRows("Leads")).filter(
      (l) => Number(l.client_id) === directBuyerId,
    );
    assert.equal(leadsAfterDirectSold.length, 1);
    assert.equal(leadsAfterDirectSold[0].stage, "Deal Closed");
    assert.equal((await getRows("Messages")).length, msgsBeforeDirectSold);

    // Concurrent sync calls on same unit do not deadlock (1 wins, 1 conflicts 409)
    const verForRace = directSold.body.unit.lockVersion as number;
    await callJson(unitsPost, "/api/units", adminCookie, "unit.syncStatus", {
      unitId: u201.id,
      status: "Available",
      reason: "Reset for concurrency check",
    });
    const refreshedU201 = (await loadWorkspaceFromSheets(1)).operations.units.find(
      (u) => u.id === u201.id,
    )!;
    const [race1, race2] = await Promise.all([
      callJson(unitsPost, "/api/units", adminCookie, "unit.syncStatus", {
        unitId: u201.id,
        status: "Booked",
        clientId: buyerStaff1Id,
        expectedLockVersion: refreshedU201.lockVersion,
      }),
      callJson(unitsPost, "/api/units", adminCookie, "unit.syncStatus", {
        unitId: u201.id,
        status: "Booked",
        clientId: buyerStaff2Id,
        expectedLockVersion: refreshedU201.lockVersion,
      }),
    ]);
    const raceStatuses = [race1.status, race2.status].sort();
    assert.deepEqual(raceStatuses, [200, 409]);
    assert.notEqual(verForRace, 0);
    console.log("PASS: unit.syncStatus transitions, direct Available->Sold lockVersion=1, 409 conflict guards, and no lock deadlocks");

    // =========================================================================
    // 4. Multi-Buyer Interested Count & Primary Status Preservation (R4)
    // =========================================================================
    // u101 is currently Available
    let intRes = await callJson(
      unitsPost,
      "/api/units",
      staff1Cookie,
      "unit.interest.set",
      { unitId: u101.id, clientId: buyerStaff1Id, note: "Prefers morning sun" },
    );
    assert.equal(intRes.status, 200, JSON.stringify(intRes.body));
    assert.equal(intRes.body.interestedCount, 1);

    let u101View = (await loadWorkspaceFromSheets(1)).operations.units.find(
      (u) => u.id === u101.id,
    )!;
    assert.equal(u101View.status, "Available", "Interested must preserve Available primary status");
    assert.equal(u101View.interestedCount, 1);

    // Buyer 2 (Staff 2's buyer, marked by Master) marks same unit Interested => count === 2
    intRes = await callJson(
      unitsPost,
      "/api/units",
      adminCookie,
      "unit.interest.set",
      { unitId: u101.id, clientId: buyerStaff2Id, note: "Comparing floor 1" },
    );
    assert.equal(intRes.status, 200);
    assert.equal(intRes.body.interestedCount, 2);

    // Buyer 1 marks same unit Interested again => idempotent, count stays 2
    intRes = await callJson(
      unitsPost,
      "/api/units",
      staff1Cookie,
      "unit.interest.set",
      { unitId: u101.id, clientId: buyerStaff1Id, note: "Updated note" },
    );
    assert.equal(intRes.status, 200);
    assert.equal(intRes.body.interestedCount, 2);

    u101View = (await loadWorkspaceFromSheets(1)).operations.units.find(
      (u) => u.id === u101.id,
    )!;
    assert.equal(u101View.status, "Available");
    assert.equal(u101View.interestedCount, 2);

    // Buyer 3 (Master's buyer) marks Booked unit u201 Interested => primary status stays Booked, count === 1
    const bookedIntRes = await callJson(
      unitsPost,
      "/api/units",
      adminCookie,
      "unit.interest.set",
      { unitId: u201.id, clientId: buyerMasterId, note: "Backup buyer interest" },
    );
    assert.equal(bookedIntRes.status, 200);
    assert.equal(bookedIntRes.body.interestedCount, 1);
    const u201View = (await loadWorkspaceFromSheets(1)).operations.units.find(
      (u) => u.id === u201.id,
    )!;
    assert.equal(u201View.status, "Booked");
    assert.equal(u201View.interestedCount, 1);

    // unit.interest.remove decrements interestedCount accurately (2 -> 1)
    const remIntRes = await callJson(
      unitsPost,
      "/api/units",
      adminCookie,
      "unit.interest.remove",
      { unitId: u101.id, clientId: buyerStaff2Id },
    );
    assert.equal(remIntRes.status, 200);
    assert.equal(remIntRes.body.interestedCount, 1);

    // Cascade deletes: client.delete, lead.delete, unit.delete
    const tempClientId = await addClient(adminCookie, "Cascade Client", "+919820001055", 1);
    await callJson(unitsPost, "/api/units", adminCookie, "unit.interest.set", {
      unitId: u101.id,
      clientId: tempClientId,
    });
    assert.equal(
      (await loadWorkspaceFromSheets(1)).operations.units.find((u) => u.id === u101.id)!
        .interestedCount,
      2,
    );
    const delClientRes = await callJson(
      workspacePost,
      "/api/workspace",
      adminCookie,
      "client.delete",
      { id: tempClientId },
    );
    assert.equal(delClientRes.status, 200, JSON.stringify(delClientRes.body));
    assert.equal(
      (await loadWorkspaceFromSheets(1)).operations.units.find((u) => u.id === u101.id)!
        .interestedCount,
      1,
      "client.delete must cascade-delete UnitInterests",
    );

    // lead.delete cascades UnitInterests
    const tempLeadRes = await callJson(
      workspacePost,
      "/api/workspace",
      adminCookie,
      "lead.add",
      { name: "Cascade Lead", phone: "+919820001056" },
    );
    assert.equal(tempLeadRes.status, 200);
    const tempLeadId = tempLeadRes.body.id as number;
    await callJson(unitsPost, "/api/units", adminCookie, "unit.interest.set", {
      unitId: u101.id,
      leadId: tempLeadId,
    });
    assert.equal(
      (await loadWorkspaceFromSheets(1)).operations.units.find((u) => u.id === u101.id)!
        .interestedCount,
      2,
    );
    const delLeadRes = await callJson(
      workspacePost,
      "/api/workspace",
      adminCookie,
      "lead.delete",
      { id: tempLeadId },
    );
    assert.equal(delLeadRes.status, 200);
    assert.equal(
      (await loadWorkspaceFromSheets(1)).operations.units.find((u) => u.id === u101.id)!
        .interestedCount,
      1,
      "lead.delete must cascade-delete UnitInterests",
    );

    // unit.delete cascades UnitDetails and UnitInterests
    await callJson(unitsPost, "/api/units", adminCookie, "unit.interest.set", {
      unitId: u102.id,
      clientId: buyerMasterId,
    });
    assert(
      (await getRows("UnitDetails")).some((r) => Number(r.unit_id) === u102.id),
    );
    assert(
      (await getRows("UnitInterests")).some((r) => Number(r.unit_id) === u102.id),
    );
    const delUnitRes = await callJson(unitsPost, "/api/units", adminCookie, "unit.delete", {
      unitId: u102.id,
    });
    assert.equal(delUnitRes.status, 200, JSON.stringify(delUnitRes.body));
    assert.equal(
      (await getRows("UnitDetails")).some((r) => Number(r.unit_id) === u102.id),
      false,
      "unit.delete must cascade-delete UnitDetails",
    );
    assert.equal(
      (await getRows("UnitInterests")).some((r) => Number(r.unit_id) === u102.id),
      false,
      "unit.delete must cascade-delete UnitInterests",
    );
    console.log("PASS: multi-buyer Interested count, primary status preservation, idempotency, and cascade cleanup");

    // =========================================================================
    // 5. Role Boundaries & Excel Export
    // =========================================================================
    // Staff1 cannot access out-of-scope buyer (buyerStaff2Id) on unit.interest.set or unit.syncStatus
    const staffOutOfScopeInt = await callJson(
      unitsPost,
      "/api/units",
      staff1Cookie,
      "unit.interest.set",
      { unitId: u101.id, clientId: buyerStaff2Id },
    );
    assert.equal(staffOutOfScopeInt.status, 403);

    const staffOutOfScopeSync = await callJson(
      unitsPost,
      "/api/units",
      staff1Cookie,
      "unit.syncStatus",
      { unitId: u101.id, status: "On hold", clientId: buyerStaff2Id },
    );
    assert.equal(staffOutOfScopeSync.status, 403);

    // Channel Partner CAN mark/remove Interested on own buyer (200)
    const cpIntSet = await callJson(
      unitsPost,
      "/api/units",
      cpCookie,
      "unit.interest.set",
      { unitId: u101.id, clientId: buyerCpId, note: "CP client interested" },
    );
    assert.equal(cpIntSet.status, 200, JSON.stringify(cpIntSet.body));
    assert.equal(cpIntSet.body.interestedCount, 2);

    // Channel Partner receives 403 on unit.syncStatus for Booked, On hold, Sold, Available
    for (const targetStatus of ["Booked", "On hold", "Sold", "Available"] as const) {
      const cpSync = await callJson(
        unitsPost,
        "/api/units",
        cpCookie,
        "unit.syncStatus",
        { unitId: u101.id, status: targetStatus, clientId: buyerCpId },
      );
      assert.equal(
        cpSync.status,
        403,
        `Channel Partner must receive 403 on unit.syncStatus -> ${targetStatus}`,
      );
    }

    // Channel Partner receives 403 on property.createWithUnits
    const cpCreateProp = await callJson(
      unitsPost,
      "/api/units",
      cpCookie,
      "property.createWithUnits",
      {
        property: {
          name: "CP Blocked Tower",
          category: "Residential",
          type: "Apartment",
          location: "Baner",
          city: "Pune",
          totalFloors: 1,
        },
        units: [{ unitNo: "101", floor: "1" }],
      },
    );
    assert.equal(cpCreateProp.status, 403);

    // Put u101 On hold for buyerCpId (with no buyerLeadId) by Admin, then inspect CP's workspace
    const holdForCp = await callJson(
      unitsPost,
      "/api/units",
      adminCookie,
      "unit.syncStatus",
      { unitId: u101.id, status: "On hold", clientId: buyerCpId },
    );
    assert.equal(holdForCp.status, 200);

    const cpWorkspace = await loadWorkspaceFromSheets(cpId);
    const cpU101 = cpWorkspace.operations.units.find((u) => u.id === u101.id)!;
    const cpU201 = cpWorkspace.operations.units.find((u) => u.id === u201.id)!;

    // CP sees accurate interestedCount (2: buyerStaff1 + buyerCp) WITHOUT leaking buyerStaff1 PII in interestedBuyers
    assert.equal(cpU101.interestedCount, 2);
    assert.equal(cpU101.interestedBuyers?.length, 1);
    assert.equal(cpU101.interestedBuyers?.[0].clientId, buyerCpId);

    // CP retains visibility of own clientId on On hold unit, while out-of-scope Booked unit is scrubbed
    assert.equal(cpU101.clientId, buyerCpId);
    assert.equal(cpU201.buyerLeadId, null);
    assert.equal(cpU201.clientId, null);
    assert.equal(cpU201.agreementValue, 0);
    assert.equal(cpU201.interestedCount, 1);
    assert.equal(cpU201.interestedBuyers?.length, 0);

    // CP can remove own buyer's Interested mark (200)
    const cpIntRem = await callJson(
      unitsPost,
      "/api/units",
      cpCookie,
      "unit.interest.remove",
      { unitId: u101.id, clientId: buyerCpId },
    );
    assert.equal(cpIntRem.status, 200);
    assert.equal(cpIntRem.body.interestedCount, 1);

    // Excel export (export-datasets.ts & GET /api/export?format=xlsx&dataset=units)
    const masterWorkspace = await loadWorkspaceFromSheets(1);
    const ds = datasetSheets("units", masterWorkspace, { period: "All time" });
    const headers = ds.sheets[0].columns.map((c) => c.header);
    for (const expectedHeader of [
      "Category",
      "Type",
      "Super built-up area",
      "Facing",
      "Interested buyers",
    ]) {
      assert(headers.includes(expectedHeader), `Missing export column ${expectedHeader}`);
    }
    const u101Row = ds.sheets[0].rows.find((r) => r.unitNo === "A-101")!;
    assert.equal(u101Row.category, "Residential");
    assert.equal(u101Row.type, "Apartment");
    assert.equal(u101Row.superBuiltupArea, 1520);
    assert.equal(u101Row.facing, "East");
    assert.equal(u101Row.interestedBuyers, 1);

    const exportRes = await exportGet(
      makeReq("/api/export?format=xlsx&dataset=units", {
        method: "GET",
        cookie: adminCookie,
      }),
    );
    assert.equal(exportRes.status, 200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await exportRes.arrayBuffer());
    const ws = wb.getWorksheet("Units")!;
    assert(ws.actualRowCount >= 7, `Expected >= 7 rows in Units worksheet, got ${ws.actualRowCount}`);
    const xlsxRows: string[][] = [];
    ws.eachRow((row) => {
      xlsxRows.push((row.values as unknown[]).slice(1).map((v) => String(v ?? "")));
    });
    const headerRow = xlsxRows.find((r) => r.includes("Unit no.") && r.includes("Interested buyers"));
    assert(headerRow, "XLSX Units sheet must contain Unit no. and Interested buyers headers");
    for (const h of ["Category", "Type", "Super built-up area", "Facing", "Interested buyers"]) {
      assert(headerRow.includes(h), `XLSX header missing ${h}`);
    }
    const u101Xlsx = xlsxRows.find((r) => r[0] === "A-101");
    assert(u101Xlsx, "XLSX Units sheet must include A-101 row");
    assert.equal(u101Xlsx[headerRow.indexOf("Interested buyers")], "1");
    console.log("PASS: Master/Admin/Channel Partner boundaries, PII scrubbing, and Excel units export");

    // =========================================================================
    // 6. Gate 2 Defect Regressions (Rollback, Conflicts, Interest, Delete, CP Hardening)
    // =========================================================================

    // 6.1 createPropertyWithUnits rollback when Booked/Sold unit belongs to Client without Lead
    const rbFreshClientId = await addClient(adminCookie, "Rollback NoLead Client", "+919820009901", 1);
    assert.equal(
      (await getRows("Leads")).filter((l) => Number(l.client_id) === rbFreshClientId).length,
      0,
    );
    const countsBeforeRb2 = {
      properties: (await getRows("Properties")).length,
      units: (await getRows("Units")).length,
      details: (await getRows("UnitDetails")).length,
      quotations: (await getRows("Quotations")).length,
      leads: (await getRows("Leads")).length,
      dealTasks: (await getRows("DealTasks")).length,
    };

    const rawSheets2 = google.sheets({ version: "v4" }) as unknown as {
      spreadsheets: {
        values: {
          append: (args: { range: string; requestBody: unknown }) => Promise<unknown>;
        };
        batchUpdate: (args: {
          spreadsheetId: string;
          requestBody: {
            requests?: Array<{
              deleteDimension?: { range?: { sheetId?: number } };
            }>;
          };
        }) => Promise<unknown>;
      };
    };
    const origAppend2 = rawSheets2.spreadsheets.values.append.bind(rawSheets2.spreadsheets.values);
    let failedQuot2 = false;
    rawSheets2.spreadsheets.values.append = async (args) => {
      if (!failedQuot2 && args.range.startsWith("Quotations!")) {
        failedQuot2 = true;
        throw Object.assign(new Error("Simulated Quotations failure for lead rollback"), {
          status: 400,
          code: 400,
        });
      }
      return origAppend2(args);
    };
    try {
      const rb2Res = await callJson(
        unitsPost,
        "/api/units",
        adminCookie,
        "property.createWithUnits",
        {
          property: {
            name: "Rollback Orphan Lead Check",
            category: "Residential",
            type: "Apartment",
            location: "Baner",
            city: "Pune",
            totalFloors: 1,
          },
          units: [
            {
              unitNo: "RB-201",
              tower: "R",
              floor: "1",
              status: "Booked",
              clientId: rbFreshClientId,
              listPrice: 9500000,
            },
          ],
        },
      );
      assert(failedQuot2, "Quotations failure interceptor should have fired");
      assert(rb2Res.status >= 400);
    } finally {
      rawSheets2.spreadsheets.values.append = origAppend2;
    }

    assert.equal((await getRows("Properties")).length, countsBeforeRb2.properties);
    assert.equal((await getRows("Units")).length, countsBeforeRb2.units);
    assert.equal((await getRows("UnitDetails")).length, countsBeforeRb2.details);
    assert.equal((await getRows("Quotations")).length, countsBeforeRb2.quotations);
    assert.equal(
      (await getRows("Leads")).length,
      countsBeforeRb2.leads,
      "createPropertyWithUnits rollback must delete auto-created Leads",
    );
    assert.equal(
      (await getRows("DealTasks")).length,
      countsBeforeRb2.dealTasks,
      "createPropertyWithUnits rollback must delete auto-created DealTasks",
    );

    // 6.2 unit.syncStatus On hold conflict (lead-only hold vs client without lead) & Booked->Booked 409 zero orphan Leads
    const conflictUnitRes = await callJson(
      unitsPost,
      "/api/units",
      adminCookie,
      "property.createWithUnits",
      {
        property: {
          name: "Conflict & Guard Tower",
          category: "Residential",
          type: "Apartment",
          location: "Wakad",
          city: "Pune",
          totalFloors: 1,
        },
        units: [
          { unitNo: "CG-101", floor: "1", listPrice: 8000000 },
          { unitNo: "CG-102", floor: "1", listPrice: 8200000 },
          { unitNo: "CG-103", floor: "1", listPrice: 8400000 },
        ],
      },
    );
    assert.equal(conflictUnitRes.status, 200);
    const cgPropId = conflictUnitRes.body.propertyId as number;
    const cgUnits = (await loadWorkspaceFromSheets(1)).operations.units.filter(
      (u) => u.propertyId === cgPropId,
    );
    const cg101 = cgUnits.find((u) => u.unitNo === "CG-101")!;
    const cg102 = cgUnits.find((u) => u.unitNo === "CG-102")!;
    const cg103 = cgUnits.find((u) => u.unitNo === "CG-103")!;

    const holdOnlyLeadRes = await callJson(
      workspacePost,
      "/api/workspace",
      adminCookie,
      "lead.add",
      { name: "Lead Only Hold Buyer", phone: "+919820009902" },
    );
    assert.equal(holdOnlyLeadRes.status, 200);
    const holdOnlyLeadId = holdOnlyLeadRes.body.id as number;

    const holdLeadSync = await callJson(
      unitsPost,
      "/api/units",
      adminCookie,
      "unit.syncStatus",
      { unitId: cg101.id, status: "On hold", leadId: holdOnlyLeadId },
    );
    assert.equal(holdLeadSync.status, 200);
    // Simulate legacy hold row with buyer_lead_id only (empty client_id)
    await updateRowById("Units", String(cg101.id), { client_id: "" });

    const otherNoLeadClientId = await addClient(adminCookie, "Other NoLead Hold", "+919820009903", 1);
    const mixedHoldConflict = await callJson(
      unitsPost,
      "/api/units",
      adminCookie,
      "unit.syncStatus",
      { unitId: cg101.id, status: "On hold", clientId: otherNoLeadClientId },
    );
    assert.equal(
      mixedHoldConflict.status,
      409,
      "On hold with buyerLeadId only must return 409 for a different client without a lead",
    );
    const cg101AfterHoldConflict = (await loadWorkspaceFromSheets(1)).operations.units.find(
      (u) => u.id === cg101.id,
    )!;
    assert.equal(cg101AfterHoldConflict.buyerLeadId, holdOnlyLeadId);
    assert.equal(cg101AfterHoldConflict.clientId, null);

    // Booked -> Booked conflict for a client without a lead must return 409 AND leave zero orphan Leads/DealTasks
    const bookCg102 = await callJson(
      unitsPost,
      "/api/units",
      adminCookie,
      "unit.syncStatus",
      { unitId: cg102.id, status: "Booked", clientId: buyerMasterId },
    );
    assert.equal(bookCg102.status, 200);
    const leadsBeforeBookedConflict = (await getRows("Leads")).length;
    const dealsBeforeBookedConflict = (await getRows("DealTasks")).length;

    const bookedConflictNoLead = await callJson(
      unitsPost,
      "/api/units",
      adminCookie,
      "unit.syncStatus",
      { unitId: cg102.id, status: "Booked", clientId: otherNoLeadClientId },
    );
    assert.equal(bookedConflictNoLead.status, 409);
    assert.equal(
      (await getRows("Leads")).length,
      leadsBeforeBookedConflict,
      "Booked -> Booked 409 conflict must not auto-create an orphan Lead",
    );
    assert.equal(
      (await getRows("DealTasks")).length,
      dealsBeforeBookedConflict,
      "Booked -> Booked 409 conflict must not auto-create an orphan DealTask",
    );

    // Booked -> Sold and Sold -> Sold symmetrical buyer conflict (409) with zero orphan Leads/DealTasks
    const bookedToSoldConflict = await callJson(
      unitsPost,
      "/api/units",
      adminCookie,
      "unit.syncStatus",
      { unitId: cg102.id, status: "Sold", clientId: otherNoLeadClientId },
    );
    assert.equal(bookedToSoldConflict.status, 409);
    assert.equal((await getRows("Leads")).length, leadsBeforeBookedConflict);
    assert.equal((await getRows("DealTasks")).length, dealsBeforeBookedConflict);

    const sellCg102 = await callJson(
      unitsPost,
      "/api/units",
      adminCookie,
      "unit.syncStatus",
      { unitId: cg102.id, status: "Sold", clientId: buyerMasterId },
    );
    assert.equal(sellCg102.status, 200, JSON.stringify(sellCg102.body));

    const leadsBeforeSoldConflict = (await getRows("Leads")).length;
    const dealsBeforeSoldConflict = (await getRows("DealTasks")).length;
    const otherSoldLeadRes = await callJson(
      workspacePost,
      "/api/workspace",
      adminCookie,
      "lead.add",
      { name: "Sold Conflict Other Lead", phone: "+919820009906" },
    );
    assert.equal(otherSoldLeadRes.status, 200);
    const otherSoldLeadId = otherSoldLeadRes.body.id as number;
    const leadsCountWithOtherLead = (await getRows("Leads")).length;
    const dealsCountWithOtherLead = (await getRows("DealTasks")).length;

    // Sold with clientId set and buyerLeadId null -> conflict on different clientId & different leadId
    await updateRowById("Units", String(cg102.id), { buyer_lead_id: "" });
    assert.equal(
      (
        await callJson(unitsPost, "/api/units", adminCookie, "unit.syncStatus", {
          unitId: cg102.id,
          status: "Sold",
          clientId: otherNoLeadClientId,
        })
      ).status,
      409,
    );
    assert.equal((await getRows("Leads")).length, leadsCountWithOtherLead);
    assert.equal((await getRows("DealTasks")).length, dealsCountWithOtherLead);
    assert.equal(
      (
        await callJson(unitsPost, "/api/units", adminCookie, "unit.syncStatus", {
          unitId: cg102.id,
          status: "Sold",
          leadId: holdOnlyLeadId,
        })
      ).status,
      409,
    );

    // Sold with buyerLeadId set and clientId null -> conflict on different clientId & different leadId
    await updateRowById("Units", String(cg102.id), {
      buyer_lead_id: String(holdOnlyLeadId),
      client_id: "",
    });
    assert.equal(
      (
        await callJson(unitsPost, "/api/units", adminCookie, "unit.syncStatus", {
          unitId: cg102.id,
          status: "Sold",
          clientId: otherNoLeadClientId,
        })
      ).status,
      409,
    );
    assert.equal((await getRows("Leads")).length, leadsCountWithOtherLead);
    assert.equal((await getRows("DealTasks")).length, dealsCountWithOtherLead);
    assert.equal(
      (
        await callJson(unitsPost, "/api/units", adminCookie, "unit.syncStatus", {
          unitId: cg102.id,
          status: "Sold",
          leadId: otherSoldLeadId,
        })
      ).status,
      409,
    );
    assert.ok(leadsCountWithOtherLead > leadsBeforeSoldConflict);
    assert.ok(dealsCountWithOtherLead >= dealsBeforeSoldConflict);

    // 6.3 unit.interest.remove by leadId removes client-only UnitInterests row, and vice versa
    const intClientOnlyId = await addClient(adminCookie, "Interest ClientToLead", "+919820009904", 1);
    const setClientOnlyInt = await callJson(
      unitsPost,
      "/api/units",
      adminCookie,
      "unit.interest.set",
      { unitId: cg103.id, clientId: intClientOnlyId },
    );
    assert.equal(setClientOnlyInt.status, 200);
    const clientOnlyRow = (await getRows("UnitInterests")).find(
      (r) => Number(r.unit_id) === cg103.id && Number(r.client_id) === intClientOnlyId,
    )!;
    assert.equal(clientOnlyRow.lead_id, "");

    const createdIntLeadRes = await callJson(
      workspacePost,
      "/api/workspace",
      adminCookie,
      "client.lead",
      { id: intClientOnlyId },
    );
    assert.equal(createdIntLeadRes.status, 200);
    const createdIntLeadId = createdIntLeadRes.body.id as number;

    const remByLeadRes = await callJson(
      unitsPost,
      "/api/units",
      adminCookie,
      "unit.interest.remove",
      { unitId: cg103.id, leadId: createdIntLeadId },
    );
    assert.equal(remByLeadRes.status, 200);
    assert.equal(
      remByLeadRes.body.interestedCount,
      0,
      "unit.interest.remove by leadId must delete client-only interest row",
    );

    // Vice versa: lead-only UnitInterests row (client_id="") removed by clientId
    const setLeadInt = await callJson(
      unitsPost,
      "/api/units",
      adminCookie,
      "unit.interest.set",
      { unitId: cg103.id, leadId: createdIntLeadId },
    );
    assert.equal(setLeadInt.status, 200);
    const createdIntRow = (await getRows("UnitInterests")).find(
      (r) => Number(r.unit_id) === cg103.id && Number(r.lead_id) === createdIntLeadId,
    )!;
    await updateRowById("UnitInterests", createdIntRow.id, { client_id: "" });

    const remByClientRes = await callJson(
      unitsPost,
      "/api/units",
      adminCookie,
      "unit.interest.remove",
      { unitId: cg103.id, clientId: intClientOnlyId },
    );
    assert.equal(remByClientRes.status, 200);
    assert.equal(
      remByClientRes.body.interestedCount,
      0,
      "unit.interest.remove by clientId must delete lead-only interest row",
    );

    // 6.4 client.delete and lead.delete reject (400) while linked to active On hold / Booked / Sold units
    const guardClientRes = await callJson(
      workspacePost,
      "/api/workspace",
      adminCookie,
      "client.add",
      { name: "Delete Guard Buyer", phone: "+919820009905", consent: true },
    );
    const guardClientId = guardClientRes.body.id as number;
    const guardLeadRes = await callJson(
      workspacePost,
      "/api/workspace",
      adminCookie,
      "client.lead",
      { id: guardClientId },
    );
    const guardLeadId = guardLeadRes.body.id as number;

    await callJson(unitsPost, "/api/units", adminCookie, "unit.syncStatus", {
      unitId: cg103.id,
      status: "On hold",
      clientId: guardClientId,
    });
    const delClientOnHold = await callJson(
      workspacePost,
      "/api/workspace",
      adminCookie,
      "client.delete",
      { id: guardClientId },
    );
    assert.equal(delClientOnHold.status, 400, "client.delete must block when linked to On hold unit");
    const delLeadOnHold = await callJson(
      workspacePost,
      "/api/workspace",
      adminCookie,
      "lead.delete",
      { id: guardLeadId },
    );
    assert.equal(delLeadOnHold.status, 400, "lead.delete must block when linked to On hold unit");

    await callJson(unitsPost, "/api/units", adminCookie, "unit.syncStatus", {
      unitId: cg103.id,
      status: "Booked",
      leadId: guardLeadId,
    });
    assert.equal(
      (await callJson(workspacePost, "/api/workspace", adminCookie, "client.delete", { id: guardClientId })).status,
      400,
    );
    assert.equal(
      (await callJson(workspacePost, "/api/workspace", adminCookie, "lead.delete", { id: guardLeadId })).status,
      400,
    );

    await callJson(unitsPost, "/api/units", adminCookie, "unit.syncStatus", {
      unitId: cg103.id,
      status: "Sold",
      leadId: guardLeadId,
    });
    assert.equal(
      (await callJson(workspacePost, "/api/workspace", adminCookie, "client.delete", { id: guardClientId })).status,
      400,
    );
    assert.equal(
      (await callJson(workspacePost, "/api/workspace", adminCookie, "lead.delete", { id: guardLeadId })).status,
      400,
    );

    // 6.5 unit.delete deletes UnitDetails/UnitInterests before Units (no orphans on Units delete failure + clean retry)
    await callJson(unitsPost, "/api/units", adminCookie, "unit.syncStatus", {
      unitId: cg103.id,
      status: "Available",
      reason: "Release for unit.delete failure test",
    });
    await callJson(unitsPost, "/api/units", adminCookie, "unit.interest.set", {
      unitId: cg103.id,
      clientId: guardClientId,
    });
    assert((await getRows("UnitDetails")).some((r) => Number(r.unit_id) === cg103.id));
    assert((await getRows("UnitInterests")).some((r) => Number(r.unit_id) === cg103.id));

    const origBatchUpdate = rawSheets2.spreadsheets.batchUpdate.bind(rawSheets2.spreadsheets);
    const unitsSheetId = mock.tabs.get("Units")!.sheetId;
    let failedUnitsDeleteOnce = false;
    rawSheets2.spreadsheets.batchUpdate = async (args) => {
      const deletingUnitsRow = (args.requestBody?.requests ?? []).some(
        (reqItem) => reqItem.deleteDimension?.range?.sheetId === unitsSheetId,
      );
      if (!failedUnitsDeleteOnce && deletingUnitsRow) {
        failedUnitsDeleteOnce = true;
        throw Object.assign(new Error("Simulated transient error deleting Units row"), {
          status: 400,
          code: 400,
        });
      }
      return origBatchUpdate(args);
    };
    try {
      const failUnitDel = await callJson(
        unitsPost,
        "/api/units",
        adminCookie,
        "unit.delete",
        { unitId: cg103.id },
      );
      assert(failedUnitsDeleteOnce, "Units delete interceptor should have triggered");
      assert(failUnitDel.status >= 400);
    } finally {
      rawSheets2.spreadsheets.batchUpdate = origBatchUpdate;
    }

    // UnitDetails & UnitInterests already deleted before Units row delete failed -> zero orphans
    assert.equal(
      (await getRows("UnitDetails")).some((r) => Number(r.unit_id) === cg103.id),
      false,
      "UnitDetails must be deleted before Units row deletion",
    );
    assert.equal(
      (await getRows("UnitInterests")).some((r) => Number(r.unit_id) === cg103.id),
      false,
      "UnitInterests must be deleted before Units row deletion",
    );
    assert(
      (await getRows("Units")).some((r) => Number(r.id) === cg103.id),
      "Units row remains until retry",
    );

    const retryUnitDel = await callJson(
      unitsPost,
      "/api/units",
      adminCookie,
      "unit.delete",
      { unitId: cg103.id },
    );
    assert.equal(retryUnitDel.status, 200);
    assert.equal((await getRows("Units")).some((r) => Number(r.id) === cg103.id), false);
    assert.equal((await getRows("UnitDetails")).some((r) => Number(r.unit_id) === cg103.id), false);
    assert.equal((await getRows("UnitInterests")).some((r) => Number(r.unit_id) === cg103.id), false);

    // 6.6 Channel Partner boundaries enforced even if Settings.permissions_matrix grants elevated flags
    const matrixBefore = (await loadWorkspaceFromSheets(1)).permissionsByRole;
    const cpOrigPerm = matrixBefore.find((r) => r.role === "Channel Partner")!;
    const matrixPayload = Object.fromEntries(
      matrixBefore.map((r) =>
        r.role === "Channel Partner"
          ? [
              r.role,
              {
                ...r,
                manageInventory: true,
                closeDeals: true,
                viewAllClients: true,
                bookVisits: true,
                manageBilling: true,
              },
            ]
          : [r.role, r],
      ),
    );
    const permSaveRes = await callJson(
      workspacePost,
      "/api/workspace",
      adminCookie,
      "permissions.save",
      { matrix: matrixPayload },
    );
    assert.equal(permSaveRes.status, 200, JSON.stringify(permSaveRes.body));

    // Even with elevated matrix flags, CP gets 403 on property.createWithUnits and unit.syncStatus
    const cpElevatedCreate = await callJson(
      unitsPost,
      "/api/units",
      cpCookie,
      "property.createWithUnits",
      {
        property: {
          name: "CP Elevated Blocked",
          category: "Residential",
          type: "Apartment",
          location: "Baner",
          city: "Pune",
          totalFloors: 1,
        },
        units: [{ unitNo: "CP-1", floor: "1" }],
      },
    );
    assert.equal(cpElevatedCreate.status, 403);

    for (const s of ["On hold", "Booked", "Sold", "Available"] as const) {
      const cpElevatedSync = await callJson(
        unitsPost,
        "/api/units",
        cpCookie,
        "unit.syncStatus",
        { unitId: u101.id, status: s, clientId: buyerCpId },
      );
      assert.equal(
        cpElevatedSync.status,
        403,
        `CP must still get 403 on unit.syncStatus -> ${s} even with elevated matrix flags`,
      );
    }

    // CP CAN mark Interested on own buyer (200)
    const cpOwnInt = await callJson(
      unitsPost,
      "/api/units",
      cpCookie,
      "unit.interest.set",
      { unitId: u101.id, clientId: buyerCpId, note: "Still allowed for own buyer" },
    );
    assert.equal(cpOwnInt.status, 200);

    // loadWorkspaceFromSheets(cpId) still scrubs out-of-scope clients, buyer PII, and interestedBuyers,
    // and clamps effective Channel Partner permissions
    const cpElevatedWs = await loadWorkspaceFromSheets(cpId);
    assert.equal(cpElevatedWs.permissions.viewAllClients, false);
    assert.equal(cpElevatedWs.permissions.manageInventory, false);
    assert.equal(cpElevatedWs.permissions.closeDeals, false);
    assert.equal(cpElevatedWs.permissions.manageBilling, false);
    assert.equal(cpElevatedWs.operations.quotations.length, 0);
    assert(
      cpElevatedWs.clients.every((c) => c.ownerId === cpId),
      "Channel Partner must only see own clients even when viewAllClients=true",
    );
    const cpElU201 = cpElevatedWs.operations.units.find((u) => u.id === u201.id)!;
    assert.equal(cpElU201.buyerLeadId, null);
    assert.equal(cpElU201.clientId, null);
    assert.equal(cpElU201.agreementValue, 0);
    assert.equal(cpElU201.interestedCount, 1);
    assert.equal(cpElU201.interestedBuyers?.length, 0);

    const cpElU101 = cpElevatedWs.operations.units.find((u) => u.id === u101.id)!;
    assert.equal(cpElU101.interestedCount, 2);
    assert.equal(cpElU101.interestedBuyers?.length, 1);
    assert.equal(cpElU101.interestedBuyers?.[0].clientId, buyerCpId);

    // Out-of-scope buyer mutations remain blocked for Channel Partner even with elevated matrix flags
    const cpOutOfScopeIntSet = await callJson(
      unitsPost,
      "/api/units",
      cpCookie,
      "unit.interest.set",
      { unitId: u101.id, clientId: buyerMasterId, note: "Out-of-scope set" },
    );
    assert.equal(cpOutOfScopeIntSet.status, 403);

    const cpOutOfScopeIntRem = await callJson(
      unitsPost,
      "/api/units",
      cpCookie,
      "unit.interest.remove",
      { unitId: u101.id, clientId: buyerMasterId },
    );
    assert.equal(cpOutOfScopeIntRem.status, 403);

    const cpOutOfScopeClientUpdate = await callJson(
      workspacePost,
      "/api/workspace",
      cpCookie,
      "client.update",
      { id: buyerMasterId, name: "Out-of-scope Update" },
    );
    assert.equal(cpOutOfScopeClientUpdate.status, 400);
    assert.match(cpOutOfScopeClientUpdate.body.error, /outside your assigned book/i);

    // Channel Partner with elevated manageBilling=true still cannot book via lead.stage -> "Booked" with unitId
    const releaseCg101 = await callJson(
      unitsPost,
      "/api/units",
      adminCookie,
      "unit.syncStatus",
      { unitId: cg101.id, status: "Available", reason: "Release for CP lead.stage check" },
    );
    assert.equal(releaseCg101.status, 200);
    const cpStageLeadRes = await callJson(
      workspacePost,
      "/api/workspace",
      cpCookie,
      "lead.add",
      { name: "CP Stage Book Blocked", phone: "+919820009911" },
    );
    assert.equal(cpStageLeadRes.status, 200);
    const cpStageLeadId = cpStageLeadRes.body.id as number;
    const cpLeadStageBook = await callJson(
      workspacePost,
      "/api/workspace",
      cpCookie,
      "lead.stage",
      {
        id: cpStageLeadId,
        stage: "Booked",
        unitId: cg101.id,
        reason: "Attempt CP booking via stage",
      },
    );
    assert(
      cpLeadStageBook.status === 400 || cpLeadStageBook.status === 403,
      `Expected 400/403 when CP attempts lead.stage -> Booked with unitId, got ${cpLeadStageBook.status}`,
    );
    assert.equal(
      (await loadWorkspaceFromSheets(1)).operations.units.find((u) => u.id === cg101.id)!.status,
      "Available",
      "Blocked CP lead.stage -> Booked must leave unit Available",
    );

    // Restore original CP permissions matrix
    await callJson(workspacePost, "/api/workspace", adminCookie, "permissions.save", {
      matrix: {
        ...matrixPayload,
        "Channel Partner": cpOrigPerm,
      },
    });

    // 6.7 UnitInterests PII scrubbing & unit.interest.remove blocked (403) after client.assign away from CP
    const reassignedBuyerId = await addClient(cpCookie, "CP Reassigned Buyer", "+919820009912");
    const cpMarkReassignRes = await callJson(
      unitsPost,
      "/api/units",
      cpCookie,
      "unit.interest.set",
      { unitId: u101.id, clientId: reassignedBuyerId, note: "Before reassignment" },
    );
    assert.equal(cpMarkReassignRes.status, 200);
    const reassignedInterestId = cpMarkReassignRes.body.id as number;
    assert.ok(reassignedInterestId > 0);

    const reassignRes = await callJson(
      workspacePost,
      "/api/workspace",
      adminCookie,
      "client.assign",
      { id: reassignedBuyerId, ownerId: staff1Id },
    );
    assert.equal(reassignRes.status, 200, JSON.stringify(reassignRes.body));

    const cpAfterAssignWs = await loadWorkspaceFromSheets(cpId);
    const cpAfterAssignU101 = cpAfterAssignWs.operations.units.find((u) => u.id === u101.id)!;
    assert.equal(cpAfterAssignU101.interestedCount, 3);
    assert.equal(
      cpAfterAssignU101.interestedBuyers?.some((b) => b.clientId === reassignedBuyerId),
      false,
      "Reassigned buyer PII must no longer appear in CP interestedBuyers",
    );
    assert(
      cpAfterAssignU101.interestedBuyers?.every((b) => b.clientId === buyerCpId),
      "CP interestedBuyers must only include own buyers",
    );

    const cpRemoveReassignedInt = await callJson(
      unitsPost,
      "/api/units",
      cpCookie,
      "unit.interest.remove",
      { unitId: u101.id, interestId: reassignedInterestId },
    );
    assert.equal(cpRemoveReassignedInt.status, 403);
    assert.equal(
      (await loadWorkspaceFromSheets(1)).operations.units.find((u) => u.id === u101.id)!
        .interestedCount,
      3,
      "Blocked CP interest.remove must not delete reassigned buyer interest",
    );
    console.log("PASS: Gate 2 defect regressions (rollback, conflicts, interest remove, delete guards, unit.delete order, CP hardening)");
  } finally {
    mock.restore();
  }
}

run().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
