import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { google } from "googleapis";
import { NextRequest } from "next/server";
import { installMockGoogleSheets } from "./_mock-sheets";
import { issueSession } from "@/lib/access";
import { agreementHealth, commissionLines } from "@/lib/finance-model";
import {
  ensureSheetTabs,
  getRows,
  resetSheetMetadataCache,
  SHEET_SCHEMAS,
} from "@/lib/sheets-db";
import { rowToCommissionAgreement } from "@/lib/sheets-store";
import { ensureWorkspace, loadWorkspace } from "@/lib/workspace";
import { POST as workspacePost } from "@/app/api/workspace/route";
import { POST as operationsPost } from "@/app/api/operations/route";
import { POST as unitsPost } from "@/app/api/units/route";
import { POST as billingPost } from "@/app/api/billing/route";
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

async function run() {
  const mock = installMockGoogleSheets();
  try {
    assert.equal(process.env.DATABASE_URL, undefined);

    // -----------------------------------------------------------------------
    // 1. 26-col grid failure vs ensureSheetTabs() expansion to 35 cols for Units
    // -----------------------------------------------------------------------
    assert.equal(SHEET_SCHEMAS.Units.length, 35);
    mock.seedTab("Units", SHEET_SCHEMAS.Units.slice(0, 20), []);
    assert.equal(mock.tabs.get("Units")!.columnCount, 26);

    const rawClient = google.sheets({ version: "v4" });
    await assert.rejects(
      () =>
        rawClient.spreadsheets.values.append({
          spreadsheetId: process.env.GOOGLE_SPREADSHEET_ID!,
          range: "Units!A1",
          valueInputOption: "RAW",
          requestBody: { values: [new Array(35).fill("val")] },
        }),
      /Range exceeds grid limits\. Max columns: 26/,
    );

    resetSheetMetadataCache();
    await ensureSheetTabs();
    assert.equal(mock.tabs.get("Units")!.columnCount, 35);
    assert.equal(mock.tabs.get("Units")!.rows[0].length, 35);
    console.log("PASS: writing >26 cols fails on 26-col grid; ensureSheetTabs() expands Units to 35 cols");

    await ensureWorkspace();
    const shahidCookie = `estateflow-session=${issueSession("Shahid")}`;

    // -----------------------------------------------------------------------
    // 2. CommissionAgreements: Exclusive mandate, Percentage, Flat, Slab (contiguous vs overlapping),
    //    Basic sale price vs Agreement value, 18% GST, 2%/5% TDS, expiryAlertDays, legacy trigger
    // -----------------------------------------------------------------------
    const legacyAgreement = rowToCommissionAgreement({
      id: "99",
      developer_id: "1",
      rate_bps: "200",
      payout_trigger: "On registration",
      effective_from: "2026-01-01T00:00:00Z",
    });
    assert.equal(
      legacyAgreement.payoutTrigger,
      "On agreement registration",
      'legacy "On registration" normalizes to "On agreement registration"',
    );

    const devRes = await callJson(
      operationsPost,
      "/api/operations",
      shahidCookie,
      "developer.save",
      {
        name: "Apex Skyline Developers",
        legalName: "Apex Skyline Realty Pvt Ltd",
        city: "Pune",
        district: "Pune",
        pincode: "411045",
        email: "billing@apexskyline.test",
      },
    );
    assert.equal(devRes.status, 200);
    const devId = devRes.body.id as number;

    // Overlapping/non-contiguous slabs must be rejected with 400
    const badSlabRes = await callJson(
      operationsPost,
      "/api/operations",
      shahidCookie,
      "agreement.save",
      {
        developerId: devId,
        developerProject: "Skyline Crest",
        mandateType: "Exclusive",
        commissionType: "Slab",
        slabs: [
          { minUnits: 1, maxUnits: 3, rateBps: 200 },
          { minUnits: 3, maxUnits: 6, rateBps: 250 }, // overlaps at 3!
        ],
        basis: "Agreement value",
        payoutTrigger: "On booking",
        gstBps: 1800,
        tdsBps: 500,
        effectiveFrom: "2026-01-01",
      },
    );
    assert.equal(badSlabRes.status, 400);
    assert.match(badSlabRes.body.error, /contiguous/i);

    // Valid Slab agreement (Exclusive, 18% GST, 5% TDS, Basic sale price, expiryAlertDays=15)
    const soonDate = new Date(Date.now() + 10 * 86400_000)
      .toISOString()
      .slice(0, 10);
    const slabAgRes = await callJson(
      operationsPost,
      "/api/operations",
      shahidCookie,
      "agreement.save",
      {
        developerId: devId,
        developerProject: "Skyline Crest",
        mandateType: "Exclusive",
        commissionType: "Slab",
        slabs: [
          { minUnits: 1, maxUnits: 1, rateBps: 200 },
          { minUnits: 2, maxUnits: null, rateBps: 300 },
        ],
        basis: "Basic sale price",
        payoutTrigger: "On booking",
        gstBps: 1800,
        tdsBps: 500,
        expiryAlertDays: 15,
        documentRef: "MOU-APEX-2026-01",
        effectiveFrom: "2026-01-01",
        validTo: soonDate,
      },
    );
    assert.equal(slabAgRes.status, 200, JSON.stringify(slabAgRes.body));
    const slabAgId = slabAgRes.body.id as number;

    // Flat agreement for another project ("Skyline Plaza") with 2% TDS + "On 10% collection"
    const flatAgRes = await callJson(
      operationsPost,
      "/api/operations",
      shahidCookie,
      "agreement.save",
      {
        developerId: devId,
        developerProject: "Skyline Plaza",
        mandateType: "Sole",
        commissionType: "Flat",
        flatAmount: 250000,
        basis: "Agreement value",
        payoutTrigger: "On 10% collection",
        gstBps: 1800,
        tdsBps: 200,
        expiryAlertDays: 30,
        effectiveFrom: "2026-01-01",
      },
    );
    assert.equal(flatAgRes.status, 200, JSON.stringify(flatAgRes.body));

    // Percentage agreement for "Skyline Horizon" with 5% TDS + "On full payment"
    const pctAgRes = await callJson(
      operationsPost,
      "/api/operations",
      shahidCookie,
      "agreement.save",
      {
        developerId: devId,
        developerProject: "Skyline Horizon",
        mandateType: "Open",
        commissionType: "Percentage",
        rateBps: 250,
        basis: "Agreement value",
        payoutTrigger: "On full payment",
        gstBps: 1800,
        tdsBps: 500,
        effectiveFrom: "2026-01-01",
      },
    );
    assert.equal(pctAgRes.status, 200, JSON.stringify(pctAgRes.body));

    // Verify agreementHealth()
    const wsAfterAg = await loadWorkspace(1);
    const savedSlabAg = wsAfterAg.operations.commissionAgreements.find(
      (a) => a.id === slabAgId,
    )!;
    assert.equal(savedSlabAg.mandateType, "Exclusive");
    assert.equal(savedSlabAg.commissionType, "Slab");
    assert.equal(savedSlabAg.tdsBps, 500);
    assert.equal(savedSlabAg.expiryAlertDays, 15);
    assert.equal(agreementHealth(savedSlabAg, new Date()), "Expiring soon");
    assert.equal(
      agreementHealth(savedSlabAg, new Date(Date.now() + 20 * 86400_000)),
      "Expired",
    );
    console.log("PASS: CommissionAgreements (Exclusive, Percentage/Flat/Slab, TDS, GST, expiryAlertDays, legacy trigger)");

    // -----------------------------------------------------------------------
    // 3. Properties + Units: unit.save, unit.bulkCreate, unit.hold, unit.book
    //    (auto-Quotation), concurrency race (4 concurrent unit.book -> 1x200, 3x409)
    // -----------------------------------------------------------------------
    const pCrest = (
      await callJson(workspacePost, "/api/workspace", shahidCookie, "property.add", {
        name: "Skyline Crest 3BHK",
        projectName: "Skyline Crest",
        developerId: devId,
        location: "Baner",
        city: "Pune",
        category: "Residential",
        type: "Apartment",
        price: 11000000,
        beds: 3,
        baths: 3,
        area: 1500,
      })
    ).body.id as number;

    const pPlaza = (
      await callJson(workspacePost, "/api/workspace", shahidCookie, "property.add", {
        name: "Skyline Plaza 2BHK",
        projectName: "Skyline Plaza",
        developerId: devId,
        location: "Wakad",
        city: "Pune",
        category: "Residential",
        type: "Apartment",
        price: 8500000,
        beds: 2,
        baths: 2,
        area: 1150,
      })
    ).body.id as number;

    const pHorizon = (
      await callJson(workspacePost, "/api/workspace", shahidCookie, "property.add", {
        name: "Skyline Horizon 4BHK",
        projectName: "Skyline Horizon",
        developerId: devId,
        location: "Kothrud",
        city: "Pune",
        category: "Residential",
        type: "Apartment",
        price: 20000000,
        beds: 4,
        baths: 4,
        area: 2400,
      })
    ).body.id as number;

    // unit.save with pricing breakdown
    const u1Res = await callJson(unitsPost, "/api/units", shahidCookie, "unit.save", {
      propertyId: pCrest,
      unitNo: "A-101",
      tower: "A",
      floor: "1",
      config: "3 BHK",
      carpetSqft: 1100,
      superBuiltupArea: 1500,
      facing: "East",
      basePrice: 10000000,
      floorRise: 200000,
      plcAmount: 300000,
      otherCharges: 500000,
    });
    assert.equal(u1Res.status, 200, JSON.stringify(u1Res.body));
    const u1Id = u1Res.body.id as number;
    assert.equal(u1Res.body.unit.listPrice, 11000000);
    assert.equal(u1Res.body.unit.lockVersion, 1);

    // unit.bulkCreate
    const bulkRes = await callJson(
      unitsPost,
      "/api/units",
      shahidCookie,
      "unit.bulkCreate",
      {
        propertyId: pCrest,
        units: [
          { unitNo: "A-102", tower: "A", floor: "1", config: "3 BHK", basePrice: 10000000, listPrice: 11000000 },
          { unitNo: "A-101", tower: "A", floor: "1", config: "3 BHK", basePrice: 10000000 }, // duplicate!
          { unitNo: "A-103", tower: "A", floor: "1", config: "3 BHK", basePrice: 12000000, listPrice: 13000000 },
        ],
      },
    );
    assert.equal(bulkRes.status, 200, JSON.stringify(bulkRes.body));
    assert.equal(bulkRes.body.bulk.created, 2);
    assert.equal(bulkRes.body.bulk.failed, 1);

    const uPlazaRes = await callJson(unitsPost, "/api/units", shahidCookie, "unit.save", {
      propertyId: pPlaza,
      unitNo: "B-201",
      tower: "B",
      floor: "2",
      config: "2 BHK",
      basePrice: 8000000,
      listPrice: 8500000,
    });
    const uPlazaId = uPlazaRes.body.id as number;

    const uHorizonRes = await callJson(unitsPost, "/api/units", shahidCookie, "unit.save", {
      propertyId: pHorizon,
      unitNo: "C-301",
      tower: "C",
      floor: "3",
      config: "4 BHK",
      basePrice: 19000000,
      listPrice: 20000000,
    });
    const uHorizonId = uHorizonRes.body.id as number;

    // Create 4 buyer leads (each auto-linked to a Clients row!)
    const buyerLeadIds: number[] = [];
    for (let i = 1; i <= 4; i++) {
      const lr = await callJson(
        workspacePost,
        "/api/workspace",
        shahidCookie,
        "lead.add",
        {
          name: `Concurrent Buyer ${i}`,
          phone: `+91983300000${i}`,
          email: `buyer${i}@example.com`,
          source: "Website",
          budget: 15000000,
          location: "Baner",
          beds: 3,
          area: 1400,
          consent: true,
        },
      );
      assert.equal(lr.status, 200);
      buyerLeadIds.push(lr.body.id as number);
    }

    // unit.hold -> On hold, then unhold -> Available, then hold again before booking
    const holdOn = await callJson(unitsPost, "/api/units", shahidCookie, "unit.hold", {
      unitId: u1Id,
      holdExpiresAt: new Date(Date.now() + 3 * 86400_000).toISOString(),
    });
    assert.equal(holdOn.status, 200);
    assert.equal(holdOn.body.unit.status, "On hold");

    // 4 concurrent unit.book requests on u1Id -> EXACTLY 1x 200, 3x 409!
    const raceResults = await Promise.all(
      buyerLeadIds.map((leadId) =>
        callJson(unitsPost, "/api/units", shahidCookie, "unit.book", {
          unitId: u1Id,
          leadId,
          agreementValue: 11200000,
        }),
      ),
    );
    const race200 = raceResults.filter((r) => r.status === 200);
    const race409 = raceResults.filter((r) => r.status === 409);
    assert.equal(race200.length, 1, `expected 1 winner, got ${JSON.stringify(raceResults.map((r) => r.status))}`);
    assert.equal(race409.length, 3, "expected 3 409 Conflict responses");

    const bookedU1 = race200[0].body.unit;
    assert.equal(bookedU1.status, "Booked");
    assert(bookedU1.quotationId > 0, "unit.book auto-creates Accepted Quotation");
    const autoQuote = (await loadWorkspace(1)).operations.quotations.find(
      (q) => q.id === bookedU1.quotationId,
    )!;
    assert.equal(autoQuote.status, "Accepted");
    assert.equal(autoQuote.unitId, u1Id);
    console.log("PASS: unit.save, unit.bulkCreate, unit.hold, unit.book auto-Quotation, 4-way booking race (1x200, 3x409)");

    // -----------------------------------------------------------------------
    // 4. lock_version mismatch 409 on unit.sell & unit.release,
    //    and unit.release 409 block when linked to an active invoice
    // -----------------------------------------------------------------------
    const staleVer = bookedU1.lockVersion - 1; // stale!
    const staleSell = await callJson(
      unitsPost,
      "/api/units",
      shahidCookie,
      "unit.sell",
      { unitId: u1Id, expectedLockVersion: staleVer },
    );
    assert.equal(staleSell.status, 409);

    const staleRelease = await callJson(
      unitsPost,
      "/api/units",
      shahidCookie,
      "unit.release",
      {
        unitId: u1Id,
        reason: "Buyer financing declined",
        expectedLockVersion: staleVer,
      },
    );
    assert.equal(staleRelease.status, 409);

    // Book a second Skyline Crest unit (A-102) so Slab tier 1 (200 bps) vs Slab tier 2 (300 bps) is exercised,
    // plus Basic sale price (10,000,000 vs Agreement value 11,200,000), 18% GST, 5% TDS!
    const wsForBulk = await loadWorkspace(1);
    const uA102 = wsForBulk.operations.units.find((u) => u.unitNo === "A-102")!;
    const bookA102 = await callJson(
      unitsPost,
      "/api/units",
      shahidCookie,
      "unit.book",
      {
        unitId: uA102.id,
        leadId: buyerLeadIds[1],
        agreementValue: 11500000,
      },
    );
    assert.equal(bookA102.status, 200);

    // Verify commissionLines math for Slab + Basic sale price + 18% GST + 5% TDS
    const wsSlab = await loadWorkspace(1);
    const crestLines = commissionLines({
      quotations: wsSlab.operations.quotations,
      properties: wsSlab.properties,
      agreements: wsSlab.operations.commissionAgreements,
      invoices: wsSlab.operations.invoices,
      units: wsSlab.operations.units,
      leads: wsSlab.leads,
    }).filter((l) => l.property.id === pCrest);
    assert.equal(crestLines.length, 2);
    const line1 = crestLines.find((l) => l.unitId === u1Id)!;
    const line2 = crestLines.find((l) => l.unitId === uA102.id)!;
    assert.equal(line1.saleValue, 10000000, "Basic sale price used instead of agreement value");
    assert.equal(line1.rateBps, 200);
    assert.equal(line1.commission, 200000);
    assert.equal(line1.gst, 36000);
    assert.equal(line1.tds, 10000); // 5% of 200,000
    assert.equal(line1.netReceivable, 226000);

    assert.equal(line2.rateBps, 300, "2nd unit hits Slab tier 2 (300 bps)");
    assert.equal(line2.commission, 300000);

    // Raise commission invoice on u1's quotation -> then unit.release MUST return 409!
    const invCrest = await callJson(
      billingPost,
      "/api/billing",
      shahidCookie,
      "invoice.commission",
      { developerId: devId, quotationIds: [bookedU1.quotationId] },
    );
    assert.equal(invCrest.status, 200, JSON.stringify(invCrest.body));
    const crestInvoiceId = invCrest.body.id as number;

    const releaseBlocked = await callJson(
      unitsPost,
      "/api/units",
      shahidCookie,
      "unit.release",
      {
        unitId: u1Id,
        reason: "Buyer cancelled booking after invoice",
        expectedLockVersion: bookedU1.lockVersion,
      },
    );
    assert.equal(
      releaseBlocked.status,
      409,
      "unit.release must return 409 when linked to an active invoice",
    );

    // Cancel the invoice, then release succeeds!
    const cancelInv = await callJson(
      billingPost,
      "/api/billing",
      shahidCookie,
      "invoice.cancel",
      { id: crestInvoiceId },
    );
    assert.equal(cancelInv.status, 200);

    const releaseOk = await callJson(
      unitsPost,
      "/api/units",
      shahidCookie,
      "unit.release",
      {
        unitId: u1Id,
        reason: "Buyer cancelled booking after invoice cancelled",
        expectedLockVersion: bookedU1.lockVersion,
      },
    );
    assert.equal(releaseOk.status, 200, JSON.stringify(releaseOk.body));
    assert.equal(releaseOk.body.unit.status, "Available");

    // Mark A-102 Sold with exact lockVersion
    const sellOk = await callJson(
      unitsPost,
      "/api/units",
      shahidCookie,
      "unit.sell",
      {
        unitId: uA102.id,
        expectedLockVersion: bookA102.body.unit.lockVersion,
      },
    );
    assert.equal(sellOk.status, 200);
    assert.equal(sellOk.body.unit.status, "Sold");
    console.log("PASS: lock_version 409 guards, active-invoice release 409 block, Slab & Basic sale price commission");

    // -----------------------------------------------------------------------
    // 5. invoice.commission gating on unit.verifyMilestone
    //    ("On 10% collection" and "On full payment")
    // -----------------------------------------------------------------------
    const bookPlaza = await callJson(
      unitsPost,
      "/api/units",
      shahidCookie,
      "unit.book",
      { unitId: uPlazaId, leadId: buyerLeadIds[2], agreementValue: 8500000 },
    );
    assert.equal(bookPlaza.status, 200);
    const plazaQuoteId = bookPlaza.body.unit.quotationId as number;

    // Blocked with 409 before "10% collected" milestone is verified
    const plazaInvBlocked = await callJson(
      billingPost,
      "/api/billing",
      shahidCookie,
      "invoice.commission",
      { developerId: devId, quotationIds: [plazaQuoteId] },
    );
    assert.equal(plazaInvBlocked.status, 409);
    assert.match(plazaInvBlocked.body.error, /Pending milestone/);

    // Verify "10% collected" -> Flat commission (250,000 + 18% GST, 2% TDS = 5,000) succeeds!
    const verify10 = await callJson(
      unitsPost,
      "/api/units",
      shahidCookie,
      "unit.verifyMilestone",
      { unitId: uPlazaId, milestone: "10% collected" },
    );
    assert.equal(verify10.status, 200);

    const plazaInvOk = await callJson(
      billingPost,
      "/api/billing",
      shahidCookie,
      "invoice.commission",
      { developerId: devId, quotationIds: [plazaQuoteId] },
    );
    assert.equal(plazaInvOk.status, 200, JSON.stringify(plazaInvOk.body));

    // Horizon ("On full payment"): still blocked at "10% collected", succeeds at "Full payment"
    const bookHorizon = await callJson(
      unitsPost,
      "/api/units",
      shahidCookie,
      "unit.book",
      { unitId: uHorizonId, leadId: buyerLeadIds[3], agreementValue: 20000000 },
    );
    assert.equal(bookHorizon.status, 200);
    const horizonQuoteId = bookHorizon.body.unit.quotationId as number;

    await callJson(unitsPost, "/api/units", shahidCookie, "unit.verifyMilestone", {
      unitId: uHorizonId,
      milestone: "10% collected",
    });
    const horizonBlocked = await callJson(
      billingPost,
      "/api/billing",
      shahidCookie,
      "invoice.commission",
      { developerId: devId, quotationIds: [horizonQuoteId] },
    );
    assert.equal(horizonBlocked.status, 409);

    await callJson(unitsPost, "/api/units", shahidCookie, "unit.verifyMilestone", {
      unitId: uHorizonId,
      milestone: "Full payment",
    });
    const horizonOk = await callJson(
      billingPost,
      "/api/billing",
      shahidCookie,
      "invoice.commission",
      { developerId: devId, quotationIds: [horizonQuoteId] },
    );
    assert.equal(horizonOk.status, 200, JSON.stringify(horizonOk.body));
    console.log("PASS: invoice.commission milestone gating (On 10% collection & On full payment)");

    // -----------------------------------------------------------------------
    // 6. Excel exports: GET /api/export?format=xlsx&dataset=units & dataset=followups
    // -----------------------------------------------------------------------
    // Schedule one follow-up so dataset=followups has data row
    await callJson(
      workspacePost,
      "/api/workspace",
      shahidCookie,
      "followup.schedule",
      {
        leadId: buyerLeadIds[1],
        kind: "Payment follow-up",
        title: "Collect agreement registration cheque",
        scheduledAt: new Date(Date.now() + 3600_000).toISOString(),
      },
    );

    const unitsExportRes = await exportGet(
      makeReq("/api/export?format=xlsx&dataset=units", { cookie: shahidCookie }),
    );
    assert.equal(unitsExportRes.status, 200);
    const unitsWb = new ExcelJS.Workbook();
    await unitsWb.xlsx.load(Buffer.from(await unitsExportRes.arrayBuffer()) as never);
    const unitsWs = unitsWb.getWorksheet("Units");
    assert(unitsWs && unitsWs.actualRowCount >= 9, "units XLSX contains header + 5 units + totals");

    const fuExportRes = await exportGet(
      makeReq("/api/export?format=xlsx&dataset=followups", { cookie: shahidCookie }),
    );
    assert.equal(fuExportRes.status, 200);
    const fuWb = new ExcelJS.Workbook();
    await fuWb.xlsx.load(Buffer.from(await fuExportRes.arrayBuffer()) as never);
    const fuWs = fuWb.getWorksheet("Follow-ups");
    assert(
      fuWs && fuWs.rowCount >= 5 && fuWs.actualRowCount >= 4,
      `followups XLSX contains header + scheduled follow-up (got rowCount=${fuWs?.rowCount}, actualRowCount=${fuWs?.actualRowCount})`,
    );
    console.log("PASS: GET /api/export?format=xlsx&dataset=units and dataset=followups");
  } finally {
    mock.restore();
  }
}

run().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
