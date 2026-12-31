import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { installMockGoogleSheets } from "./_mock-sheets";
import { issueSession } from "@/lib/access";
import { runScheduledFollowupReminders } from "@/lib/automation";
import { buildReport } from "@/lib/report-engine";
import { getRows, updateRowById } from "@/lib/sheets-db";
import { ensureWorkspace, loadWorkspace } from "@/lib/workspace";
import { POST as workspacePost } from "@/app/api/workspace/route";
import { POST as unitsPost } from "@/app/api/units/route";
import { POST as sessionPost } from "@/app/api/session/route";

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
    await ensureWorkspace();
    const shahidCookie = `estateflow-session=${issueSession("Shahid")}`;

    // -----------------------------------------------------------------------
    // 1. Create a Staff user & authenticate their session
    // -----------------------------------------------------------------------
    const staffAdd = await callJson(
      workspacePost,
      "/api/workspace",
      shahidCookie,
      "member.add",
      {
        name: "Ananya Rao",
        username: "ananya.rao",
        email: "ananya@crm.test",
        role: "Staff",
        password: "StaffPass123",
        active: true,
      },
    );
    assert.equal(staffAdd.status, 200, JSON.stringify(staffAdd.body));
    const staffId = staffAdd.body.id as number;

    const staffLogin = await sessionPost(
      makeReq("/api/session", {
        method: "POST",
        body: { username: "ananya.rao", password: "StaffPass123" },
      }),
    );
    assert.equal(staffLogin.status, 200);
    const staffCookie = `estateflow-session=${
      /estateflow-session=([^;]+)/.exec(
        staffLogin.headers.get("set-cookie") || "",
      )![1]
    }`;

    // Create a Property & Unit as Admin (Shahid)
    const propRes = await callJson(
      workspacePost,
      "/api/workspace",
      shahidCookie,
      "property.add",
      {
        name: "Greenwood Crest",
        location: "Baner",
        city: "Pune",
        category: "Residential",
        type: "Apartment",
        price: 12000000,
        beds: 3,
        baths: 3,
        area: 1650,
      },
    );
    assert.equal(propRes.status, 200);
    const propertyId = propRes.body.id as number;

    const unitRes = await callJson(
      unitsPost,
      "/api/units",
      shahidCookie,
      "unit.save",
      {
        propertyId,
        unitNo: "T1-901",
        tower: "T1",
        floor: "9",
        config: "3 BHK",
        listPrice: 12000000,
      },
    );
    assert.equal(unitRes.status, 200);
    const unitId = unitRes.body.id as number;

    // -----------------------------------------------------------------------
    // 2. Staff creates lead & walks full pipeline:
    //    New -> Interested -> First Visit (Site visit) -> Negotiation -> Booked -> Agreement -> Registration -> Deal closed
    // -----------------------------------------------------------------------
    const leadRes = await callJson(
      workspacePost,
      "/api/workspace",
      staffCookie,
      "lead.add",
      {
        name: "Kavita Deshmukh",
        phone: "+919822011122",
        email: "kavita@example.com",
        source: "Website",
        budget: 13000000,
        location: "Baner",
        beds: 3,
        area: 1600,
        consent: true,
      },
    );
    assert.equal(leadRes.status, 200, JSON.stringify(leadRes.body));
    const leadId = leadRes.body.id as number;

    // Backdate stage_updated_at by 5 hours so duration_hours >= 5 on transition
    const fiveHoursAgo = new Date(Date.now() - 5 * 3600_000).toISOString();
    await updateRowById("Leads", String(leadId), {
      stage_updated_at: fiveHoursAgo,
      created_at: fiveHoursAgo,
    });

    // Move New -> Interested
    const m1 = await callJson(
      workspacePost,
      "/api/workspace",
      staffCookie,
      "lead.stage",
      {
        id: leadId,
        stage: "Qualified",
        reason: "Buyer confirmed 3 BHK requirement in Baner",
        propertyId,
      },
    );
    assert.equal(m1.status, 200, JSON.stringify(m1.body));

    // Move Qualified -> "First Visit" (alias must normalize to "Site Visited")
    const m2 = await callJson(
      workspacePost,
      "/api/workspace",
      staffCookie,
      "lead.stage",
      {
        id: leadId,
        stage: "First Visit",
        reason: "Walkthrough scheduled for Greenwood Crest",
        propertyId,
      },
    );
    assert.equal(m2.status, 200, JSON.stringify(m2.body));
    const leadAfterAlias = (await getRows("Leads")).find(
      (l) => Number(l.id) === leadId,
    )!;
    assert.equal(
      leadAfterAlias.stage,
      "Site Visited",
      '"First Visit" alias must normalize to stored stage "Site Visited"',
    );

    // Move Site Visited -> Negotiation
    const m3 = await callJson(
      workspacePost,
      "/api/workspace",
      staffCookie,
      "lead.stage",
      {
        id: leadId,
        stage: "Negotiation",
        reason: "Discussing floor-rise discount",
      },
    );
    assert.equal(m3.status, 200, JSON.stringify(m3.body));

    // -----------------------------------------------------------------------
    // 3. visit.book non-downgrade rule:
    //    - Booking a visit on Negotiation lead must NOT downgrade to Site Visit Schedule
    //    - Booking a visit on a New lead advances it to Site Visit Schedule + writes StageChanges
    // -----------------------------------------------------------------------
    const visit1At = new Date(Date.now() + 3600_000).toISOString();
    const negVisit = await callJson(
      workspacePost,
      "/api/workspace",
      staffCookie,
      "visit.book",
      {
        leadId,
        propertyId,
        scheduledAt: visit1At,
        note: "Second walkthrough with family",
      },
    );
    assert.equal(negVisit.status, 200, JSON.stringify(negVisit.body));
    const leadAfterNegVisit = (await getRows("Leads")).find(
      (l) => Number(l.id) === leadId,
    )!;
    assert.equal(
      leadAfterNegVisit.stage,
      "Negotiation",
      "visit.book must NOT downgrade a Negotiation lead back to Site Visit Schedule",
    );

    const newLeadRes = await callJson(
      workspacePost,
      "/api/workspace",
      staffCookie,
      "lead.add",
      {
        name: "Suresh Patil",
        phone: "+919822022233",
        email: "suresh@example.com",
        source: "Meta Ads",
        budget: 10000000,
        location: "Baner",
        beds: 2,
        area: 1100,
        consent: true,
      },
    );
    assert.equal(newLeadRes.status, 200);
    const newLeadId = newLeadRes.body.id as number;

    const visit2At = new Date(Date.now() + 7200_000).toISOString();
    const newVisit = await callJson(
      workspacePost,
      "/api/workspace",
      staffCookie,
      "visit.book",
      {
        leadId: newLeadId,
        propertyId,
        scheduledAt: visit2At,
        note: "First site visit",
      },
    );
    assert.equal(newVisit.status, 200, JSON.stringify(newVisit.body));
    const newLeadAfterVisit = (await getRows("Leads")).find(
      (l) => Number(l.id) === newLeadId,
    )!;
    assert.equal(newLeadAfterVisit.stage, "Site Visit Schedule");
    const newLeadStageChanges = (await getRows("StageChanges")).filter(
      (sc) => Number(sc.lead_id) === newLeadId,
    );
    assert(
      newLeadStageChanges.some(
        (sc) =>
          sc.from_stage === "New Leads" &&
          sc.to_stage === "Site Visit Schedule" &&
          sc.reason === "Site visit booked",
      ),
      "visit.book on New lead writes StageChanges row",
    );
    console.log("PASS: visit.book non-downgrade rule + New -> Site Visit Schedule auto-advance");

    // -----------------------------------------------------------------------
    // 4. Booked (with unitId) -> Under Home Loan Finance -> Deal Closed
    // -----------------------------------------------------------------------
    for (const [stage, reason, extra] of [
      ["Booked", "Token cheque received for T1-901", { unitId }],
      ["Under Home Loan Finance", "Draft sale agreement executed", { unitId }],
      ["Deal Closed", "Registration completed and keys handed over", {}],
    ] as const) {
      const res = await callJson(
        workspacePost,
        "/api/workspace",
        staffCookie,
        "lead.stage",
        { id: leadId, stage, reason, ...extra },
      );
      assert.equal(res.status, 200, `${stage} failed: ${JSON.stringify(res.body)}`);
    }

    const stageChanges = (await getRows("StageChanges")).filter(
      (sc) => Number(sc.lead_id) === leadId,
    );
    assert.equal(stageChanges.length, 6);
    assert.equal(stageChanges[0].to_stage, "Qualified");
    assert(
      Number(stageChanges[0].duration_hours) >= 4,
      `expected duration_hours >= 4, got ${stageChanges[0].duration_hours}`,
    );
    assert.equal(stageChanges[stageChanges.length - 1].to_stage, "Deal Closed");

    const dealTask = (await getRows("DealTasks")).find(
      (d) => Number(d.lead_id) === leadId,
    )!;
    assert.equal(dealTask.stage, "Deal Closed");
    assert.equal(dealTask.status, "Closed");
    console.log("PASS: full stage progression, StageChanges duration_hours, DealTasks.stage sync");

    // -----------------------------------------------------------------------
    // 5. "Follow up" handling & report-engine.ts reached() excluding Follow up / Deal Cancel
    // -----------------------------------------------------------------------
    const holdLeadRes = await callJson(
      workspacePost,
      "/api/workspace",
      staffCookie,
      "lead.add",
      {
        name: "Priya Hold",
        phone: "+919822033344",
        email: "priya.hold@example.com",
        source: "Website",
        budget: 9000000,
        location: "Baner",
        beds: 2,
        area: 1000,
        consent: true,
      },
    );
    const holdLeadId = holdLeadRes.body.id as number;
    assert.equal(
      (
        await callJson(workspacePost, "/api/workspace", staffCookie, "lead.stage", {
          id: holdLeadId,
          stage: "Follow up",
          reason: "Buyer travelling abroad for 3 months",
        })
      ).status,
      200,
    );

    const cancelLeadRes = await callJson(
      workspacePost,
      "/api/workspace",
      staffCookie,
      "lead.add",
      {
        name: "Vikram Cancelled",
        phone: "+919822044455",
        email: "vikram.cancel@example.com",
        source: "Website",
        budget: 9000000,
        location: "Baner",
        beds: 2,
        area: 1000,
        consent: true,
      },
    );
    const cancelLeadId = cancelLeadRes.body.id as number;
    assert.equal(
      (
        await callJson(workspacePost, "/api/workspace", staffCookie, "lead.stage", {
          id: cancelLeadId,
          stage: "Deal Cancel",
          lostReason: "Bought competitor project",
          reason: "Bought competitor project",
        })
      ).status,
      200,
    );

    const ws = await loadWorkspace(1);
    const report = buildReport(ws, { period: "This month" });
    const funnelClosed = report.funnel.find((f) => f.stage === "Deal Closed")!;
    const funnelNew = report.funnel.find((f) => f.stage === "New Leads")!;
    // Only Kavita (Deal Closed) reached Deal Closed; Suresh (Site Visit Schedule) reached that stage;
    // Priya (Follow up) & Vikram (Deal Cancel) must be excluded from funnel reached()!
    assert.equal(funnelClosed.count, 1);
    assert.equal(
      funnelNew.count,
      3,
      "Only Deal Cancel leads are excluded from the ACTIVE_BUYER_STAGES funnel; Follow up is now an active stage",
    );
    console.log("PASS: Deal Cancel excluded from report-engine funnel reached()");

    // -----------------------------------------------------------------------
    // 6. Follow-up lifecycle: schedule, snooze, complete (outcome >= 3 + lastContactAt),
    //    cancel, Missed (>24h), Leads.next_followup_at, and reminder idempotency
    // -----------------------------------------------------------------------
    const tPlus2h = new Date(Date.now() + 2 * 3600_000).toISOString();
    const tPlus5h = new Date(Date.now() + 5 * 3600_000).toISOString();
    const tPlus8h = new Date(Date.now() + 8 * 3600_000).toISOString();

    const fu1Res = await callJson(
      workspacePost,
      "/api/workspace",
      staffCookie,
      "followup.schedule",
      {
        leadId: newLeadId,
        kind: "Call",
        title: "Confirm feedback after site visit",
        scheduledAt: tPlus2h,
        remindBeforeMins: 15,
        note: "Check loan readiness",
      },
    );
    assert.equal(fu1Res.status, 200, JSON.stringify(fu1Res.body));
    const fu1Id = fu1Res.body.id as number;
    assert.equal(
      (await getRows("Leads")).find((l) => Number(l.id) === newLeadId)!
        .next_followup_at,
      tPlus2h,
    );

    // Snooze fu1 -> tPlus5h
    const snoozeRes = await callJson(
      workspacePost,
      "/api/workspace",
      staffCookie,
      "followup.snooze",
      {
        id: fu1Id,
        snoozedUntil: tPlus5h,
        reason: "Buyer asked to call in evening",
      },
    );
    assert.equal(snoozeRes.status, 200, JSON.stringify(snoozeRes.body));
    const fu1Row = (await getRows("FollowUps")).find(
      (f) => Number(f.id) === fu1Id,
    )!;
    assert.equal(fu1Row.status, "Snoozed");
    assert.equal(fu1Row.snooze_count, "1");
    assert.equal(
      (await getRows("Leads")).find((l) => Number(l.id) === newLeadId)!
        .next_followup_at,
      tPlus5h,
    );

    // Complete requires outcome >= 3 chars
    const badComplete = await callJson(
      workspacePost,
      "/api/workspace",
      staffCookie,
      "followup.complete",
      { id: fu1Id, outcome: "ok" },
    );
    assert.equal(badComplete.status, 400);

    const goodComplete = await callJson(
      workspacePost,
      "/api/workspace",
      staffCookie,
      "followup.complete",
      {
        id: fu1Id,
        outcome: "Buyer liked 3 BHK layout and asked for quotation",
        nextScheduledAt: tPlus8h,
        nextKind: "WhatsApp",
        nextTitle: "Send cost sheet",
      },
    );
    assert.equal(goodComplete.status, 200, JSON.stringify(goodComplete.body));
    const fu2Id = goodComplete.body.id as number;
    const leadAfterComplete = (await getRows("Leads")).find(
      (l) => Number(l.id) === newLeadId,
    )!;
    assert(
      leadAfterComplete.last_contact_at,
      "completing Call follow-up updates Leads.last_contact_at",
    );
    assert.equal(leadAfterComplete.next_followup_at, tPlus8h);

    // Cancel fu2 -> clears next_followup_at
    const cancelFuRes = await callJson(
      workspacePost,
      "/api/workspace",
      staffCookie,
      "followup.cancel",
      { id: fu2Id, reason: "Buyer visited office directly" },
    );
    assert.equal(cancelFuRes.status, 200);
    assert.equal(
      (await getRows("Leads")).find((l) => Number(l.id) === newLeadId)!
        .next_followup_at,
      "",
    );

    // Schedule fu3 due soon (within remindBeforeMins) & fu4 (>24h overdue) to test runScheduledFollowupReminders()
    const dueSoonAt = new Date(Date.now() + 10 * 60_000).toISOString();
    const fu3Res = await callJson(
      workspacePost,
      "/api/workspace",
      staffCookie,
      "followup.schedule",
      {
        leadId: newLeadId,
        kind: "Call",
        title: "Urgent reminder test",
        scheduledAt: dueSoonAt,
        remindBeforeMins: 15,
      },
    );
    assert.equal(fu3Res.status, 200);
    const fu3Id = fu3Res.body.id as number;

    const fu4Res = await callJson(
      workspacePost,
      "/api/workspace",
      staffCookie,
      "followup.schedule",
      {
        leadId: newLeadId,
        kind: "Call",
        title: "Old missed followup",
        scheduledAt: new Date(Date.now() + 60_000).toISOString(),
        remindBeforeMins: 15,
      },
    );
    assert.equal(fu4Res.status, 200);
    const fu4Id = fu4Res.body.id as number;
    const overdueIso = new Date(Date.now() - 26 * 3600_000).toISOString();
    await updateRowById("FollowUps", String(fu4Id), {
      scheduled_at: overdueIso,
    });

    const remRun1 = await runScheduledFollowupReminders(new Date());
    assert.equal(remRun1.reminded, 1, "fu3 reminder fired once");
    assert.equal(remRun1.missed, 1, "fu4 (>24h overdue) marked Missed");

    const remRun2 = await runScheduledFollowupReminders(new Date());
    assert.equal(
      remRun2.reminded,
      0,
      "rem:${id}:${effectiveAt} externalId guarantees reminder idempotency",
    );
    assert.equal(remRun2.missed, 0);

    const fu4Row = (await getRows("FollowUps")).find(
      (f) => Number(f.id) === fu4Id,
    )!;
    assert.equal(fu4Row.status, "Missed");
    const remActivities = (await getRows("Activities")).filter(
      (a) => a.external_id === `rem:${fu3Id}:${dueSoonAt}`,
    );
    assert.equal(remActivities.length, 1);
    console.log("PASS: FollowUps lifecycle, Missed (>24h), next_followup_at, and reminder idempotency");

    // -----------------------------------------------------------------------
    // 7. client.assign syncs FollowUps.assignee_id & lead.delete cascades FollowUps
    // -----------------------------------------------------------------------
    const assignLeadRes = await callJson(
      workspacePost,
      "/api/workspace",
      shahidCookie,
      "lead.add",
      {
        name: "Ritu Assign",
        phone: "+919822055566",
        email: "ritu.assign@example.com",
        source: "Website",
        budget: 8500000,
        location: "Baner",
        beds: 2,
        area: 950,
        consent: true,
      },
    );
    assert.equal(assignLeadRes.status, 200);
    const assignLeadId = assignLeadRes.body.id as number;
    const assignLeadRow = (await getRows("Leads")).find(
      (l) => Number(l.id) === assignLeadId,
    )!;
    const assignClientId = Number(assignLeadRow.client_id);

    const fuAssignRes = await callJson(
      workspacePost,
      "/api/workspace",
      shahidCookie,
      "followup.schedule",
      {
        leadId: assignLeadId,
        kind: "Call",
        title: "Intro call",
        scheduledAt: new Date(Date.now() + 3600_000).toISOString(),
      },
    );
    assert.equal(fuAssignRes.status, 200);
    const fuAssignId = fuAssignRes.body.id as number;

    const clientAssignRes = await callJson(
      workspacePost,
      "/api/workspace",
      shahidCookie,
      "client.assign",
      { id: assignClientId, ownerId: staffId },
    );
    assert.equal(clientAssignRes.status, 200, JSON.stringify(clientAssignRes.body));
    const fuAfterAssign = (await getRows("FollowUps")).find(
      (f) => Number(f.id) === fuAssignId,
    )!;
    assert.equal(
      Number(fuAfterAssign.assignee_id),
      staffId,
      "client.assign must sync open FollowUps.assignee_id",
    );

    // Delete assignLead and verify FollowUps cascade cleanup
    const delRes = await callJson(
      workspacePost,
      "/api/workspace",
      shahidCookie,
      "lead.delete",
      { id: assignLeadId },
    );
    assert.equal(delRes.status, 200);
    const remainingForDeletedLead = (await getRows("FollowUps")).filter(
      (f) => Number(f.lead_id) === assignLeadId,
    );
    assert.equal(
      remainingForDeletedLead.length,
      0,
      "lead.delete must cascade-delete FollowUps rows",
    );
    console.log("PASS: client.assign syncs FollowUps.assignee_id & lead.delete cascades FollowUps");
  } finally {
    mock.restore();
  }
}

run().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
