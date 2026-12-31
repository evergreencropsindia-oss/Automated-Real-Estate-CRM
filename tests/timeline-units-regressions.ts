import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { installMockGoogleSheets } from "./_mock-sheets";
import { issueSession } from "@/lib/access";
import { scheduleLeadFollowup } from "@/lib/deal-store";
import { commissionLines } from "@/lib/finance-model";
import { normalizeStage, stageLabel } from "@/lib/model";
import { getRows, updateRowById } from "@/lib/sheets-db";
import { ensureWorkspace, loadWorkspace } from "@/lib/workspace";
import { POST as workspacePost } from "@/app/api/workspace/route";
import { POST as unitsPost } from "@/app/api/units/route";
import { POST as billingPost } from "@/app/api/billing/route";
import { POST as operationsPost } from "@/app/api/operations/route";
import { POST as sessionPost } from "@/app/api/session/route";

function makeReq(
  urlPath: string,
  options: { method?: string; cookie?: string; body?: unknown } = {},
): NextRequest {
  const headers = new Headers({ host: "crm.test", origin: "https://crm.test" });
  if (options.cookie) headers.set("cookie", options.cookie);
  const init: RequestInit = { method: options.method ?? "GET", headers };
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
  const m = /estateflow-session=([^;]+)/.exec(
    res.headers.get("set-cookie") || "",
  );
  assert(m, "Expected session cookie");
  return `estateflow-session=${m[1]}`;
}

async function run() {
  const mock = installMockGoogleSheets();
  try {
    assert.equal(process.env.DATABASE_URL, undefined);
    await ensureWorkspace();
    const adminCookie = `estateflow-session=${issueSession("Shahid")}`;

    // Setup team members (2 Staff, 1 Channel Partner)
    const adv1Id = (
      await callJson(workspacePost, "/api/workspace", adminCookie, "member.add", {
        name: "Staff One",
        username: "staff.one",
        email: "staff1@crm.test",
        role: "Staff",
        password: "Password123",
        active: true,
      })
    ).body.id as number;

    const adv2Id = (
      await callJson(workspacePost, "/api/workspace", adminCookie, "member.add", {
        name: "Staff Two",
        username: "staff.two",
        email: "staff2@crm.test",
        role: "Staff",
        password: "Password123",
        active: true,
      })
    ).body.id as number;

    const cpId = (
      await callJson(workspacePost, "/api/workspace", adminCookie, "member.add", {
        name: "Channel Partner One",
        username: "cp.one",
        email: "cp1@crm.test",
        role: "Channel Partner",
        password: "Password123",
        active: true,
      })
    ).body.id as number;

    const staffCookie = await signIn("staff.one", "Password123");
    const cpCookie = await signIn("cp.one", "Password123");

    // Setup developer & projects
    const devId = (
      await callJson(operationsPost, "/api/operations", adminCookie, "developer.save", {
        name: "Regression Realty",
        legalName: "Regression Realty Pvt Ltd",
        city: "Pune",
        email: "billing@regression.test",
      })
    ).body.id as number;

    const pSlab = (
      await callJson(workspacePost, "/api/workspace", adminCookie, "property.add", {
        name: "Slab Residency",
        projectName: "Slab Residency",
        developerId: devId,
        location: "Baner",
        city: "Pune",
        category: "Residential",
        type: "Apartment",
        price: 10000000,
        beds: 3,
        baths: 3,
        area: 1500,
      })
    ).body.id as number;

    const pFlat = (
      await callJson(workspacePost, "/api/workspace", adminCookie, "property.add", {
        name: "Flat Enclave",
        projectName: "Flat Enclave",
        developerId: devId,
        location: "Wakad",
        city: "Pune",
        category: "Residential",
        type: "Apartment",
        price: 10000000,
        beds: 2,
        baths: 2,
        area: 1100,
      })
    ).body.id as number;

    const pExp = (
      await callJson(workspacePost, "/api/workspace", adminCookie, "property.add", {
        name: "Window Heights",
        projectName: "Window Heights",
        developerId: devId,
        location: "Kharadi",
        city: "Pune",
        category: "Residential",
        type: "Apartment",
        price: 10000000,
        beds: 2,
        baths: 2,
        area: 1150,
      })
    ).body.id as number;

    // Agreements
    assert.equal(
      (
        await callJson(operationsPost, "/api/operations", adminCookie, "agreement.save", {
          developerId: devId,
          developerProject: "Slab Residency",
          mandateType: "Exclusive",
          commissionType: "Slab",
          slabs: [
            { minUnits: 1, maxUnits: 1, rateBps: 200 },
            { minUnits: 2, maxUnits: 2, rateBps: 250 },
            { minUnits: 3, maxUnits: null, rateBps: 300 },
          ],
          basis: "Agreement value",
          payoutTrigger: "On booking",
          gstBps: 1800,
          tdsBps: 500,
          effectiveFrom: "2026-01-01",
        })
      ).status,
      200,
    );

    assert.equal(
      (
        await callJson(operationsPost, "/api/operations", adminCookie, "agreement.save", {
          developerId: devId,
          developerProject: "Flat Enclave",
          mandateType: "Sole",
          commissionType: "Flat",
          flatAmount: 333000,
          basis: "Agreement value",
          payoutTrigger: "On booking",
          gstBps: 1800,
          tdsBps: 200,
          effectiveFrom: "2026-01-01",
        })
      ).status,
      200,
    );

    assert.equal(
      (
        await callJson(operationsPost, "/api/operations", adminCookie, "agreement.save", {
          developerId: devId,
          developerProject: "Window Heights",
          mandateType: "Open",
          commissionType: "Percentage",
          rateBps: 200,
          basis: "Agreement value",
          payoutTrigger: "On booking",
          gstBps: 1800,
          tdsBps: 500,
          effectiveFrom: "2026-01-01",
          validTo: "2026-03-31",
        })
      ).status,
      200,
    );

    // -----------------------------------------------------------------------
    // 1. normalizeStage("Negotiation & Offer") + legacy stage aliases
    // -----------------------------------------------------------------------
    assert.equal(stageLabel("Booked"), "Yes/No (Booked)");
    assert.equal(normalizeStage("First Visit"), "Site Visited");
    assert.equal(normalizeStage("Revisit & Shortlist"), "Site Visited");
    assert.equal(normalizeStage("Negotiation & Offer"), "Negotiation");
    assert.equal(normalizeStage("Booking & Token"), "Booked");
    assert.equal(normalizeStage("Loan & Documentation"), "Under Home Loan Finance");
    assert.equal(normalizeStage("Agreement & Registration"), "Under Home Loan Finance");
    assert.equal(normalizeStage("Lost / cancelled"), "Deal Cancel");

    const aliasLeadId = (
      await callJson(workspacePost, "/api/workspace", adminCookie, "lead.add", {
        name: "Alias Buyer",
        phone: "+919810000001",
        email: "alias@crm.test",
        memberId: adv1Id,
        consent: true,
      })
    ).body.id as number;
    const aliasMove = await callJson(
      workspacePost,
      "/api/workspace",
      adminCookie,
      "lead.stage",
      {
        id: aliasLeadId,
        stage: "Negotiation & Offer",
        reason: "Buyer entered price negotiation",
      },
    );
    assert.equal(aliasMove.status, 200, JSON.stringify(aliasMove.body));
    const aliasRow = (await getRows("Leads")).find(
      (r) => Number(r.id) === aliasLeadId,
    )!;
    assert.equal(aliasRow.stage, "Negotiation");
    console.log("PASS: normalizeStage('Negotiation & Offer') and lead.stage alias normalization");

    // -----------------------------------------------------------------------
    // 2. commissionLines() uses booking date (unit.bookedAt || quote.createdAt),
    //    not quote.updatedAt -> invoicing S-1 must NOT flip Slab ranks or break
    //    post-validTo eligibility
    // -----------------------------------------------------------------------
    const sUnits: number[] = [];
    for (let i = 1; i <= 3; i++) {
      sUnits.push(
        (
          await callJson(unitsPost, "/api/units", adminCookie, "unit.save", {
            propertyId: pSlab,
            unitNo: `S-${i}`,
            tower: "S",
            floor: `${i}`,
            config: "3 BHK",
            basePrice: 10000000,
            listPrice: 10000000,
          })
        ).body.id as number,
      );
    }

    const slabBuyerIds: number[] = [];
    const slabQuoteIds: number[] = [];
    for (let i = 0; i < 3; i++) {
      const lid = (
        await callJson(workspacePost, "/api/workspace", adminCookie, "lead.add", {
          name: `Slab Buyer ${i + 1}`,
          phone: `+91981000010${i}`,
          email: `slabbuyer${i + 1}@crm.test`,
          memberId: adv1Id,
          consent: true,
        })
      ).body.id as number;
      slabBuyerIds.push(lid);

      const bookRes = await callJson(unitsPost, "/api/units", adminCookie, "unit.book", {
        unitId: sUnits[i],
        leadId: lid,
        agreementValue: 10000000,
      });
      assert.equal(bookRes.status, 200);
      const qid = bookRes.body.unit.quotationId as number;
      slabQuoteIds.push(qid);

      const ts = new Date(Date.UTC(2026, 2, 1 + i, 10, 0, 0)).toISOString();
      await updateRowById("Quotations", String(qid), {
        created_at: ts,
        updated_at: ts,
      });
      await updateRowById("Units", String(sUnits[i]), { booked_at: ts });
    }

    // Invoice S-1 only (updates S-1 quotation.updatedAt to now!)
    const invS1 = await callJson(
      billingPost,
      "/api/billing",
      adminCookie,
      "invoice.commission",
      { developerId: devId, quotationIds: [slabQuoteIds[0]] },
    );
    assert.equal(invS1.status, 200, JSON.stringify(invS1.body));

    const wsAfterInv1 = await loadWorkspace(1);
    const linesAfterInv1 = commissionLines({
      quotations: wsAfterInv1.operations.quotations,
      properties: wsAfterInv1.properties,
      agreements: wsAfterInv1.operations.commissionAgreements,
      invoices: wsAfterInv1.operations.invoices,
      units: wsAfterInv1.operations.units,
      leads: wsAfterInv1.leads,
    });
    const lS1 = linesAfterInv1.find((l) => l.unitId === sUnits[0])!;
    const lS2 = linesAfterInv1.find((l) => l.unitId === sUnits[1])!;
    const lS3 = linesAfterInv1.find((l) => l.unitId === sUnits[2])!;
    assert.equal(lS1.rateBps, 200, "S-1 must remain rank 1 (200 bps) after invoicing");
    assert.equal(lS1.commission, 200000);
    assert.equal(lS2.rateBps, 250, "S-2 must remain rank 2 (250 bps) after S-1 invoiced");
    assert.equal(lS2.commission, 250000);
    assert.equal(lS3.rateBps, 300, "S-3 must remain rank 3 (300 bps) after S-1 invoiced");
    assert.equal(lS3.commission, 300000);

    // Post-validTo booking remains eligible when booked_at/created_at is inside window
    const uExpId = (
      await callJson(unitsPost, "/api/units", adminCookie, "unit.save", {
        propertyId: pExp,
        unitNo: "W-1",
        tower: "W",
        floor: "1",
        config: "2 BHK",
        basePrice: 10000000,
        listPrice: 10000000,
      })
    ).body.id as number;
    const bookExp = await callJson(unitsPost, "/api/units", adminCookie, "unit.book", {
      unitId: uExpId,
      leadId: slabBuyerIds[0],
      agreementValue: 10000000,
    });
    assert.equal(bookExp.status, 200);
    const expQuoteId = bookExp.body.unit.quotationId as number;
    await updateRowById("Units", String(uExpId), {
      booked_at: "2026-03-15T10:00:00.000Z",
    });
    await updateRowById("Quotations", String(expQuoteId), {
      created_at: "2026-03-15T10:00:00.000Z",
      // updated_at remains today (> 2026-03-31)
    });
    const wsExp = await loadWorkspace(1);
    const expLine = commissionLines({
      quotations: wsExp.operations.quotations,
      properties: wsExp.properties,
      agreements: wsExp.operations.commissionAgreements,
      invoices: wsExp.operations.invoices,
      units: wsExp.operations.units,
      leads: wsExp.leads,
    }).find((l) => l.unitId === uExpId)!;
    assert.equal(expLine.status, "Accrued");
    assert.equal(expLine.rateBps, 200);
    assert.equal(expLine.commission, 200000);
    console.log("PASS: commissionLines() preserves Slab ranks on invoice and agreement window via bookedAt");

    // -----------------------------------------------------------------------
    // 3. Invoiced Slab rateBps freeze after earlier unit is released
    // -----------------------------------------------------------------------
    // Invoice S-2 (currently Rank 2 -> 250 bps, commission = 250,000)
    const invS2 = await callJson(
      billingPost,
      "/api/billing",
      adminCookie,
      "invoice.commission",
      { developerId: devId, quotationIds: [slabQuoteIds[1]] },
    );
    assert.equal(invS2.status, 200, JSON.stringify(invS2.body));

    // Cancel S-1 invoice & release S-1 -> S-2 becomes rank 1, S-3 becomes rank 2
    assert.equal(
      (
        await callJson(billingPost, "/api/billing", adminCookie, "invoice.cancel", {
          id: invS1.body.id,
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await callJson(unitsPost, "/api/units", adminCookie, "unit.release", {
          unitId: sUnits[0],
          reason: "Buyer cancelled S-1 booking",
        })
      ).status,
      200,
    );

    const wsAfterRel = await loadWorkspace(1);
    const linesAfterRel = commissionLines({
      quotations: wsAfterRel.operations.quotations,
      properties: wsAfterRel.properties,
      agreements: wsAfterRel.operations.commissionAgreements,
      invoices: wsAfterRel.operations.invoices,
      units: wsAfterRel.operations.units,
      leads: wsAfterRel.leads,
    });
    const lS2Frozen = linesAfterRel.find((l) => l.unitId === sUnits[1])!;
    const lS3Shifted = linesAfterRel.find((l) => l.unitId === sUnits[2])!;
    assert.equal(
      lS2Frozen.commission,
      250000,
      "Already-invoiced S-2 commission must remain frozen at 250,000",
    );
    assert.equal(
      lS2Frozen.rateBps,
      250,
      "Already-invoiced S-2 rateBps must remain frozen at 250 bps",
    );
    assert.equal(
      lS3Shifted.rateBps,
      250,
      "Uninvoiced S-3 shifts to rank 2 (250 bps) after S-1 release",
    );
    assert.equal(lS3Shifted.commission, 250000);
    console.log("PASS: Invoiced Slab rateBps and commission remain frozen after earlier unit release");

    // -----------------------------------------------------------------------
    // 4. closeLeadUnit() preserves Flat / Slab commission math on Deal closed
    // -----------------------------------------------------------------------
    const uFlatId = (
      await callJson(unitsPost, "/api/units", adminCookie, "unit.save", {
        propertyId: pFlat,
        unitNo: "FL-1",
        tower: "FL",
        floor: "1",
        config: "2 BHK",
        basePrice: 10000000,
        listPrice: 10000000,
      })
    ).body.id as number;
    const flatLeadId = (
      await callJson(workspacePost, "/api/workspace", adminCookie, "lead.add", {
        name: "Flat Deal Buyer",
        phone: "+919810000201",
        email: "flatbuyer@crm.test",
        memberId: adv1Id,
        consent: true,
      })
    ).body.id as number;

    assert.equal(
      (
        await callJson(unitsPost, "/api/units", adminCookie, "unit.book", {
          unitId: uFlatId,
          leadId: flatLeadId,
          agreementValue: 10000000,
        })
      ).status,
      200,
    );
    // Simulate previously recorded Flat commission amount or verify Deal closed doesn't zero it
    await updateRowById("Units", String(uFlatId), {
      commission_amount: "333000",
      commission_status: "Accrued",
    });

    const closeFlat = await callJson(
      workspacePost,
      "/api/workspace",
      adminCookie,
      "lead.stage",
      {
        id: flatLeadId,
        stage: "Deal closed",
        reason: "Registration completed",
      },
    );
    assert.equal(closeFlat.status, 200, JSON.stringify(closeFlat.body));

    const wsAfterClose = await loadWorkspace(1);
    const flatUnitAfter = wsAfterClose.operations.units.find(
      (u) => u.id === uFlatId,
    )!;
    assert.equal(flatUnitAfter.status, "Sold");
    assert.equal(
      flatUnitAfter.commissionAmount,
      333000,
      "closeLeadUnit() must NOT overwrite Flat commissionAmount with 0",
    );
    const flatLine = commissionLines({
      quotations: wsAfterClose.operations.quotations,
      properties: wsAfterClose.properties,
      agreements: wsAfterClose.operations.commissionAgreements,
      invoices: wsAfterClose.operations.invoices,
      units: wsAfterClose.operations.units,
      leads: wsAfterClose.leads,
    }).find((l) => l.unitId === uFlatId)!;
    assert.equal(flatLine.commission, 333000);
    console.log("PASS: closeLeadUnit() preserves Flat commission via sellUnitAtomic()");

    // -----------------------------------------------------------------------
    // 5. lead.stage -> "Booking & Token" with existing activeUnitId books unit
    // -----------------------------------------------------------------------
    const fUnitId = (
      await callJson(unitsPost, "/api/units", adminCookie, "unit.save", {
        propertyId: pFlat,
        unitNo: "FL-2",
        tower: "FL",
        floor: "2",
        config: "2 BHK",
        basePrice: 10000000,
        listPrice: 10000000,
      })
    ).body.id as number;
    const activeUnitLeadId = (
      await callJson(workspacePost, "/api/workspace", adminCookie, "lead.add", {
        name: "Active Unit Lead",
        phone: "+919810000301",
        email: "activeunit@crm.test",
        memberId: adv1Id,
        consent: true,
      })
    ).body.id as number;

    assert.equal(
      (
        await callJson(workspacePost, "/api/workspace", adminCookie, "lead.stage", {
          id: activeUnitLeadId,
          stage: "Negotiation",
          unitId: fUnitId,
          reason: "Shortlisted unit FL-2",
        })
      ).status,
      200,
    );

    // Move to "Booking & Token" WITHOUT passing unitId in payload (uses existing activeUnitId)
    const bookViaAlias = await callJson(
      workspacePost,
      "/api/workspace",
      adminCookie,
      "lead.stage",
      {
        id: activeUnitLeadId,
        stage: "Booking & Token",
        reason: "Token cheque collected for FL-2",
      },
    );
    assert.equal(bookViaAlias.status, 200, JSON.stringify(bookViaAlias.body));

    const fUnitRow = (await getRows("Units")).find((u) => Number(u.id) === fUnitId)!;
    assert.equal(fUnitRow.status, "Booked");
    assert.equal(Number(fUnitRow.buyer_lead_id), activeUnitLeadId);
    const fDealTask = (await getRows("DealTasks")).find(
      (d) => Number(d.lead_id) === activeUnitLeadId,
    )!;
    assert.equal(fDealTask.stage, "Booked");
    console.log("PASS: lead.stage -> 'Booking & Token' books existing activeUnitId and syncs DealTasks");

    // -----------------------------------------------------------------------
    // 6. client.assign & client.bulkAssign sync FollowUps.assignee_id across ALL stages
    // -----------------------------------------------------------------------
    const assignLead1 = (
      await callJson(workspacePost, "/api/workspace", adminCookie, "lead.add", {
        name: "Assign Stage Lead 1",
        phone: "+919810000401",
        email: "assign1@crm.test",
        memberId: adv1Id,
        consent: true,
      })
    ).body.id as number;
    const assignLead2 = (
      await callJson(workspacePost, "/api/workspace", adminCookie, "lead.add", {
        name: "Assign Stage Lead 2",
        phone: "+919810000402",
        email: "assign2@crm.test",
        memberId: adv1Id,
        consent: true,
      })
    ).body.id as number;

    const c1Id = Number(
      (await getRows("Leads")).find((r) => Number(r.id) === assignLead1)!.client_id,
    );
    const c2Id = Number(
      (await getRows("Leads")).find((r) => Number(r.id) === assignLead2)!.client_id,
    );

    // Move both leads to non-New stages ("Interested" and "Site visit")
    await callJson(workspacePost, "/api/workspace", adminCookie, "lead.stage", {
      id: assignLead1,
      stage: "Interested",
      reason: "Qualified",
    });
    await callJson(workspacePost, "/api/workspace", adminCookie, "lead.stage", {
      id: assignLead2,
      stage: "First Visit",
      reason: "Scheduled visit",
    });

    const fu1Id = (
      await callJson(workspacePost, "/api/workspace", adminCookie, "followup.schedule", {
        leadId: assignLead1,
        kind: "Call",
        title: "Open FU 1",
        scheduledAt: new Date(Date.now() + 3600_000).toISOString(),
      })
    ).body.id as number;
    const fu2Id = (
      await callJson(workspacePost, "/api/workspace", adminCookie, "followup.schedule", {
        leadId: assignLead2,
        kind: "Call",
        title: "Open FU 2",
        scheduledAt: new Date(Date.now() + 7200_000).toISOString(),
      })
    ).body.id as number;

    // client.assign on Interested lead
    assert.equal(
      (
        await callJson(workspacePost, "/api/workspace", adminCookie, "client.assign", {
          id: c1Id,
          ownerId: adv2Id,
        })
      ).status,
      200,
    );
    const fu1Row = (await getRows("FollowUps")).find((f) => Number(f.id) === fu1Id)!;
    assert.equal(
      Number(fu1Row.assignee_id),
      adv2Id,
      "client.assign must sync open FollowUps.assignee_id on Interested lead",
    );

    // client.bulkAssign on Site visit lead
    assert.equal(
      (
        await callJson(workspacePost, "/api/workspace", adminCookie, "client.bulkAssign", {
          ids: [c2Id],
          ownerId: adv2Id,
        })
      ).status,
      200,
    );
    const fu2Row = (await getRows("FollowUps")).find((f) => Number(f.id) === fu2Id)!;
    assert.equal(
      Number(fu2Row.assignee_id),
      adv2Id,
      "client.bulkAssign must sync open FollowUps.assignee_id on Site visit lead",
    );
    console.log("PASS: client.assign & client.bulkAssign sync FollowUps.assignee_id across non-New stages");

    // -----------------------------------------------------------------------
    // 7. scheduleLeadFollowup() + followup.complete/snooze/cancel Leads.next_followup_at sync
    // -----------------------------------------------------------------------
    const syncLeadId = (
      await callJson(workspacePost, "/api/workspace", adminCookie, "lead.add", {
        name: "Next Followup Sync Buyer",
        phone: "+919810000501",
        email: "nextsync@crm.test",
        memberId: adv1Id,
        consent: true,
      })
    ).body.id as number;
    const syncClientId = Number(
      (await getRows("Leads")).find((r) => Number(r.id) === syncLeadId)!.client_id,
    );

    const t1 = new Date(Date.now() + 2 * 3600_000).toISOString();
    const t2 = new Date(Date.now() + 4 * 3600_000).toISOString();
    const t3 = new Date(Date.now() + 6 * 3600_000).toISOString();

    await scheduleLeadFollowup({
      leadId: syncLeadId,
      clientId: syncClientId,
      dueAt: t1,
      note: "Initial scheduled followup",
      assigneeId: adv1Id,
      actorId: 1,
      title: "Direct scheduleLeadFollowup",
    });

    let syncLeadRow = (await getRows("Leads")).find(
      (r) => Number(r.id) === syncLeadId,
    )!;
    assert.equal(
      syncLeadRow.next_followup_at,
      t1,
      "scheduleLeadFollowup() must sync Leads.next_followup_at",
    );

    const scheduledFu = (await getRows("FollowUps")).find(
      (f) => Number(f.lead_id) === syncLeadId && f.title === "Direct scheduleLeadFollowup",
    )!;
    const fuAId = Number(scheduledFu.id);

    // Snooze fuA -> t2 (updates next_followup_at)
    assert.equal(
      (
        await callJson(workspacePost, "/api/workspace", adminCookie, "followup.snooze", {
          id: fuAId,
          snoozedUntil: t2,
          reason: "Rescheduled",
        })
      ).status,
      200,
    );
    syncLeadRow = (await getRows("Leads")).find((r) => Number(r.id) === syncLeadId)!;
    assert.equal(syncLeadRow.next_followup_at, t2);

    // Complete fuA with nextScheduledAt = t3 -> updates next_followup_at to t3
    const compRes = await callJson(
      workspacePost,
      "/api/workspace",
      adminCookie,
      "followup.complete",
      {
        id: fuAId,
        outcome: "Spoke and scheduled next call",
        nextScheduledAt: t3,
        nextTitle: "Follow-up B",
      },
    );
    assert.equal(compRes.status, 200, JSON.stringify(compRes.body));
    const fuBId = compRes.body.id as number;
    syncLeadRow = (await getRows("Leads")).find((r) => Number(r.id) === syncLeadId)!;
    assert.equal(syncLeadRow.next_followup_at, t3);

    // Cancel fuB -> clears next_followup_at (note: also complete/close the linked Task from scheduleLeadFollowup if needed)
    // First clear the Task created by scheduleLeadFollowup so only FollowUp drives next_followup_at
    const linkedTasks = (await getRows("Tasks")).filter(
      (t) => t.related_type === "lead" && Number(t.related_id) === syncLeadId,
    );
    for (const lt of linkedTasks) {
      await callJson(operationsPost, "/api/operations", adminCookie, "task.status", {
        id: Number(lt.id),
        status: "Completed",
      });
    }
    assert.equal(
      (
        await callJson(workspacePost, "/api/workspace", adminCookie, "followup.cancel", {
          id: fuBId,
          reason: "No longer required",
        })
      ).status,
      200,
    );
    syncLeadRow = (await getRows("Leads")).find((r) => Number(r.id) === syncLeadId)!;
    assert.equal(
      syncLeadRow.next_followup_at,
      "",
      "followup.cancel must clear Leads.next_followup_at when no open follow-ups remain",
    );
    console.log("PASS: scheduleLeadFollowup() & followup.snooze/complete/cancel sync Leads.next_followup_at");

    // -----------------------------------------------------------------------
    // 8. Default Staff & Channel Partner units visibility in loadWorkspaceFromSheets()
    // -----------------------------------------------------------------------
    const staffWs = await loadWorkspace(adv1Id);
    assert(
      staffWs.operations.units.length > 0,
      "Default Staff (bookVisits/closeDeals/viewFinancials) must see units in loadWorkspace()",
    );
    const staffSeenFlat = staffWs.operations.units.find((u) => u.id === uFlatId)!;
    assert.equal(staffSeenFlat.unitNo, "FL-1");
    assert.equal(
      staffSeenFlat.commissionAmount,
      333000,
      "Staff with default viewFinancials=true retains commissionAmount",
    );

    const cpWs = await loadWorkspace(cpId);
    assert(
      cpWs.operations.units.length > 0,
      "Channel Partner (bookVisits=true) must see units in loadWorkspace()",
    );
    const cpSeenFlat = cpWs.operations.units.find((u) => u.id === uFlatId)!;
    assert.equal(
      cpSeenFlat.commissionAmount,
      0,
      "Channel Partner (manageCommission=false, viewFinancials=false) must have commissionAmount scrubbed to 0",
    );
    assert.equal(cpSeenFlat.commissionStatus, "");

    // Sanity check Staff session endpoint still works with units
    const staffProfileRes = await callJson(
      workspacePost,
      "/api/workspace",
      staffCookie,
      "lead.note",
      { id: aliasLeadId, body: "Staff verified unit visibility" },
    );
    assert.equal(staffProfileRes.status, 200);
    assert(staffProfileRes.body.data.operations.units.length > 0);
    assert.ok(cpCookie);
    console.log("PASS: Default Staff & Channel Partner units visibility & commission scrubbing in loadWorkspaceFromSheets()");
  } finally {
    mock.restore();
  }
}

run().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
