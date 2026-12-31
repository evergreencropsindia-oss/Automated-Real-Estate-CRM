import assert from "node:assert/strict";
import { installMockGoogleSheets } from "./_mock-sheets";
import { getRows } from "@/lib/sheets-db";
import {
  isValidRegistration, mergeProject, normalizeDate, normalizePhone, parseCsv, passesFilter, suggestMapping, validateRow,
} from "@/lib/rera-import";
import { importReraChunk } from "@/lib/rera-import-store";
import {
  agreementInForce, agreementState, agreementsOverlap, buildTimeline, checkStageMove, checkUnitMove, computeCommission, followUpState, triggerFires,
} from "@/lib/deal-rules";
import { bulkCreateUnits, createUnit, deleteUnit, moveUnit, scheduleLeadFollowup, setCommissionStatus, moveLeadStage, DealError } from "@/lib/deal-store";
import { appendRow } from "@/lib/sheets-db";

async function run() {
  const mock = installMockGoogleSheets();
  try {
    // ---------------------------------------------------------- pure RERA helpers
    assert.deepEqual(parseCsv('a,b\r\n"x, y","he said ""hi"""\n\n1,2'), [["a", "b"], ["x, y", 'he said "hi"'], ["1", "2"]]);
    assert.equal(parseCsv("\ufeffa,b\n1,2")[0][0], "a");
    const map = suggestMapping(["Sr", "Project Registration No", "Project Name", "Promoter Name", "Mobile No", "Pin Code", "District"]);
    assert.equal(map.registrationNumber, 1); assert.equal(map.promoterPhone, 4); assert.equal(map.pincode, 5); assert.equal(map.district, 6);
    assert.equal(normalizePhone("+91 98765-43210"), "9876543210"); assert.equal(normalizePhone("12345"), "");
    assert.equal(normalizeDate("31/12/2025"), "2025-12-31"); assert.equal(normalizeDate("31/02/2025"), "");
    assert(isValidRegistration("p51800012345")); assert(!isValidRegistration("P123"));
    const bad = validateRow({ registrationNumber: "XYZ", projectName: "A" }, 5);
    assert(!bad.ok && bad.issue.row === 5);
    const ok = validateRow({ registrationNumber: "P51800000001", projectName: "=HYPERLINK(1)", pincode: "40001", promoterPhone: "98765 43210 / 9123456789" }, 2);
    assert(ok.ok && ok.value.row.projectName.startsWith("'") && ok.value.row.pincode === "" && ok.value.row.promoterPhone === "9876543210;9123456789" && ok.value.warnings.length === 1);
    assert(passesFilter({ district: "Pune", taluka: "", area: "Baner", pincode: "411045" } as never, { area: "pune", pincode: "411045" }));
    assert(!passesFilter({ district: "Pune", taluka: "", area: "", pincode: "411045" } as never, { pincode: "400001" }));
    const merged = mergeProject({ project_name: "Keep", promoter_phone: "9876543210", status: "Registered", pincode: "" }, { projectName: "New", promoterPhone: "9123456789", status: "Lapsed", pincode: "411045" } as never);
    assert.equal(merged.project_name, undefined); assert.equal(merged.status, "Lapsed"); assert.equal(merged.pincode, "411045"); assert.equal(merged.promoter_phone, "9876543210;9123456789");

    // ------------------------------------------------------- RERA import (mock sheet)
    const rows = [
      { registrationNumber: "P51800000001", projectName: "Alpha", promoter: "Sky Builders Pvt Ltd", promoterPhone: "9876543210", district: "Pune", pincode: "411045" },
      { registrationNumber: "P51800000002", projectName: "Beta", promoter: "Sky Builders Private Limited", promoterPhone: "9123456789", district: "Pune" },
      { registrationNumber: "bogus", projectName: "Bad" },
      { registrationNumber: "P51800000001", projectName: "Alpha dup", promoter: "Sky Builders", promoterPhone: "9988776655", district: "Pune" },
      { registrationNumber: "P51800000003", projectName: "Gamma", district: "Thane" },
    ];
    const r1 = await importReraChunk({ batchId: "batch-1", fileName: "a.csv", userId: 1, startRow: 2, rows, filter: { area: "Pune" } });
    assert.equal(r1.total, 5); assert.equal(r1.inserted, 2); assert.equal(r1.failed, 1); assert.equal(r1.filteredOut, 1); assert.equal(r1.merged, 1);
    assert(r1.errors.some((e) => e.row === 4 && /Invalid registration/.test(e.reason)));
    let rera = await getRows("ReraProjects");
    assert.equal(rera.length, 2);
    assert.equal(rera.find((r) => r.registration_number === "P51800000001")!.promoter_phone, "9876543210;9988776655");
    const devs = await getRows("Developers");
    assert.equal(devs.length, 1, "same promoter (Pvt Ltd vs Private Limited) must resolve to one developer");
    assert(rera.every((r) => r.developer_id === devs[0].id));
    // Re-upload is idempotent
    const r2 = await importReraChunk({ batchId: "batch-1", fileName: "a.csv", userId: 1, startRow: 2, rows, filter: { area: "Pune" } });
    assert.equal(r2.inserted, 0); assert.equal(r2.failed, 1);
    assert.equal((await getRows("ReraProjects")).length, 2);
    const log = (await getRows("ReraImports"))[0];
    assert.equal(log.batch_id, "batch-1"); assert.equal(Number(log.rows_total), 10);

    // ---------------------------------------------------------- rules
    assert(!checkStageMove("Interested", "Booked", "ok").ok);
    assert(checkStageMove("Interested", "Booked", "ok booked", { unitId: "3" }).ok);
    assert(!checkStageMove("Negotiation", "Interested", "").ok); assert(checkStageMove("Negotiation", "Interested", "client cooling").ok);
    assert(!checkStageMove("New", "Cancelled", "").ok);
    assert(checkUnitMove("Available", "Booked", { buyerLeadId: "1" }).ok); assert(!checkUnitMove("Available", "Sold", { buyerLeadId: "1" }).ok);
    assert(!checkUnitMove("Sold", "Available", { reason: "x" }).ok); assert(!checkUnitMove("Booked", "Available", {}).ok);
    assert.deepEqual(computeCommission({ basis: "Agreement value", agreementValue: 12_345_678, listPrice: 0, rateBps: 250, gstBps: 1800 }), { base: 12345678, commission: 308642, gst: 55556, total: 364198 });
    assert.equal(computeCommission({ basis: "Basic sale price", agreementValue: 1, listPrice: 1_000_000, rateBps: 100, gstBps: 0 }).commission, 10000);
    assert(triggerFires("On booking", "booked")); assert(!triggerFires("On agreement registration", "booked")); assert(triggerFires("On agreement registration", "sold")); assert(!triggerFires("On full payment", "sold"));
    const base = { id: "1", developerId: "1", project: "", status: "Active", effectiveFrom: "2025-01-01", validTo: "2025-12-31", rateBps: 200, gstBps: 1800, basis: "Agreement value", payoutTrigger: "On booking", renewalNoticeDays: 30 };
    assert.equal(agreementState(base, new Date("2025-06-01")), "Active"); assert.equal(agreementState(base, new Date("2025-12-10")), "Expiring"); assert.equal(agreementState(base, new Date("2026-01-02")), "Expired");
    assert(agreementsOverlap(base, { ...base, id: "2", effectiveFrom: "2025-06-01", validTo: "2026-06-01" })); assert(!agreementsOverlap(base, { ...base, id: "2", effectiveFrom: "2026-01-01", validTo: "2026-06-01" }));
    assert.equal(agreementInForce([base, { ...base, id: "9", project: "Alpha" }], "1", "Alpha", new Date("2025-03-01"))!.id, "9");
    assert.equal(agreementInForce([base], "1", "Alpha", new Date("2026-03-01")), null);
    assert.equal(followUpState(new Date(Date.now() - 3 * 86400000).toISOString()), "overdue"); assert.equal(followUpState(new Date(Date.now() + 3 * 86400000).toISOString()), "upcoming"); assert.equal(followUpState(""), "none");
    assert.equal(buildTimeline({ stageChanges: [{ createdAt: "2025-01-02", fromStage: "New", toStage: "Contacted", reason: "r" }], visits: [{ scheduledAt: "2025-01-01", status: "Done", note: "" }], activities: [], followups: [{ dueAt: "2025-01-03", title: "t", status: "Pending" }] }).map((e) => e.kind).join(), "visit,stage,followup");

    // ----------------------------------------- units, commission, buyer flow (mock sheet)
    await appendRow("Properties", { id: 1, title: "Alpha Towers", project_name: "Alpha", developer_id: 7, price: 1 });
    await appendRow("Leads", { id: 11, name: "Buyer A", stage: "Negotiation", client_id: 5 });
    await appendRow("Leads", { id: 12, name: "Buyer B", stage: "Negotiation" });
    await appendRow("CommissionAgreements", { id: 3, developer_id: 7, developer_project: "", rate_bps: 200, gst_bps: 1800, status: "Active", effective_from: "2020-01-01T00:00:00.000Z", valid_to: "", basis: "Agreement value", payout_trigger: "On agreement registration" });
    const u = await createUnit({ propertyId: 1, unitNo: "A-101", listPrice: 10_000_000 });
    await assert.rejects(() => createUnit({ propertyId: 1, unitNo: "a-101" }), /already exists/);
    const bulk = await bulkCreateUnits(1, [{ unitNo: "A-102", listPrice: 1 }, { unitNo: "A-101" }, { unitNo: "" }, { unitNo: "A-103", listPrice: -5 }]);
    assert.deepEqual([bulk.created, bulk.failed], [1, 3]);
    await assert.rejects(() => moveUnit(u.id, { to: "Sold", actorId: 1 }), /cannot move/);
    await assert.rejects(() => moveUnit(u.id, { to: "Booked", actorId: 1 }), /buyer lead/i);
    // two parallel bookings of the same unit: exactly one wins
    const race = await Promise.allSettled([moveUnit(u.id, { to: "Booked", buyerLeadId: 11, actorId: 1 }), moveUnit(u.id, { to: "Booked", buyerLeadId: 12, actorId: 1 })]);
    assert.equal(race.filter((x) => x.status === "fulfilled").length, 1, "double booking must be impossible");
    const booked = (await getRows("Units")).find((r) => r.id === String(u.id))!;
    assert.equal(booked.status, "Booked"); assert.equal(booked.commission_status, "", "registration trigger: nothing accrued at booking");
    const leadId = Number(booked.buyer_lead_id);
    assert.equal((await getRows("Leads")).find((l) => l.id === String(leadId))!.stage, "Booked");
    await assert.rejects(() => deleteUnit(u.id), /Only available/);
    const sold = await moveUnit(u.id, { to: "Sold", agreementValue: 9_500_000, actorId: 1 });
    assert.equal(sold.status, "Sold"); assert.equal(sold.commissionStatus, "Accrued"); assert.equal(sold.commissionAmount, 190000);
    assert.equal((await getRows("Leads")).find((l) => l.id === String(leadId))!.stage, "Deal Closed");
    await assert.rejects(() => moveUnit(u.id, { to: "Available", reason: "oops", actorId: 1 }), /sold unit/i);
    assert.equal((await setCommissionStatus(u.id, "Invoiced")).commissionStatus, "Invoiced");

    // lead stage + follow-ups
    await assert.rejects(() => moveLeadStage({ leadId: 12, to: "Booked", reason: "x", actorId: 1 }), /Link a unit/);
    await assert.rejects(() => scheduleLeadFollowup({ leadId: 12, clientId: null, dueAt: "2001-01-01T00:00:00Z", note: "", assigneeId: 1, actorId: 1 }), DealError);
    const due = new Date(Date.now() + 86400000).toISOString();
    await scheduleLeadFollowup({ leadId: 12, clientId: null, dueAt: due, note: "call", assigneeId: 1, actorId: 1 });
    const lead12 = (await getRows("Leads")).find((l) => l.id === "12")!;
    assert.equal(lead12.next_followup_at, due);
    const task = (await getRows("Tasks"))[0];
    assert.equal(task.related_type, "lead"); assert.equal(task.related_id, "12");
    console.log("PASS: MahaRERA import, buyer timeline rules, units and commission");
  } finally {
    mock.restore();
  }
}
run().catch((e) => { console.error(e); process.exitCode = 1; });
