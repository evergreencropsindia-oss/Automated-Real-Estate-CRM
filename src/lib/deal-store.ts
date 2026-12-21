import {
  agreementInForce,
  checkStageMove,
  checkUnitMove,
  computeCommission,
  triggerFires,
  UNIT_STATUSES,
  type AgreementLike,
  type UnitStatus,
} from "./deal-rules";
import { n, intOrNull, rowToUnit, type UnitView } from "./units-model";
export type { UnitView };
import { FinanceError } from "./finance-service";
import { appendRow, appendRows, deleteRowById, getRows, updateRowById, withSheetLock } from "./sheets-db";
import { createStageChange, createTask, nextNumericId, updateLead, listCommissionAgreements } from "./sheets-store";
import { nextTaskCode } from "./task-code";

export const COMMISSION_FLOW = ["Accrued", "Invoiced", "Received", "Not eligible"] as const;

export async function listUnits(): Promise<UnitView[]> {
  return (await getRows("Units")).map(rowToUnit).sort((a, b) => a.id - b.id);
}

export type UnitInput = { propertyId: number; unitNo: string; tower?: string; floor?: string; config?: string; carpetSqft?: number; listPrice?: number; notes?: string };
export class DealError extends FinanceError {}

const sameUnit = (a: Record<string, string>, propertyId: number, unitNo: string, tower: string) =>
  n(a.property_id) === propertyId && (a.unit_no || "").trim().toLowerCase() === unitNo.trim().toLowerCase() && (a.tower || "").trim().toLowerCase() === tower.trim().toLowerCase();

async function propertyInfo(propertyId: number) {
  const p = (await getRows("Properties")).find((r) => n(r.id) === propertyId);
  if (!p) throw new DealError("Property not found.", 404);
  return { developerId: intOrNull(p.developer_id), project: p.project_name || p.title || "" };
}

export async function createUnit(input: UnitInput): Promise<UnitView> {
  const unitNo = input.unitNo.trim();
  if (!unitNo) throw new DealError("Enter a unit number.");
  const info = await propertyInfo(input.propertyId);
  return withSheetLock("tab:Units", async () => {
    const rows = await getRows("Units");
    if (rows.some((r) => sameUnit(r, input.propertyId, unitNo, input.tower || ""))) throw new DealError(`Unit ${unitNo} already exists for this project.`, 409);
    const now = new Date().toISOString();
    const rec = { id: nextNumericId(rows), property_id: input.propertyId, developer_id: info.developerId ?? "", agreement_id: "", unit_no: unitNo, tower: input.tower || "", floor: input.floor || "", config: input.config || "", carpet_sqft: input.carpetSqft || "", list_price: input.listPrice || "", status: "Available", buyer_lead_id: "", booked_at: "", sold_at: "", agreement_value: "", commission_status: "", commission_amount: "", notes: input.notes || "", created_at: now, updated_at: now };
    await appendRow("Units", rec);
    return rowToUnit(rec as unknown as Record<string, string>);
  });
}

/** Bulk create. Each row succeeds or fails independently. */
export async function bulkCreateUnits(propertyId: number, items: Array<Partial<UnitInput> & { unitNo?: string }>) {
  const info = await propertyInfo(propertyId);
  return withSheetLock("tab:Units", async () => {
    const rows = await getRows("Units");
    let next = nextNumericId(rows);
    const seen = [...rows];
    const inserts: Record<string, unknown>[] = [];
    const errors: Array<{ row: number; reason: string }> = [];
    const now = new Date().toISOString();
    items.slice(0, 500).forEach((it, i) => {
      const unitNo = String(it.unitNo ?? "").trim();
      if (!unitNo) { errors.push({ row: i + 1, reason: "Missing unit number" }); return; }
      const price = Number(it.listPrice ?? 0);
      if (!Number.isFinite(price) || price < 0) { errors.push({ row: i + 1, reason: "Invalid price" }); return; }
      if (seen.some((r) => sameUnit(r, propertyId, unitNo, it.tower || ""))) { errors.push({ row: i + 1, reason: `Duplicate unit ${unitNo}` }); return; }
      const rec = { id: next++, property_id: propertyId, developer_id: info.developerId ?? "", unit_no: unitNo, tower: it.tower || "", floor: it.floor || "", config: it.config || "", carpet_sqft: it.carpetSqft || "", list_price: price || "", status: "Available", notes: it.notes || "", created_at: now, updated_at: now };
      inserts.push(rec); seen.push(rec as unknown as Record<string, string>);
    });
    if (inserts.length) await appendRows("Units", inserts);
    return { created: inserts.length, failed: errors.length, errors };
  });
}

export async function updateUnitDetails(id: number, patch: Partial<UnitInput>): Promise<UnitView> {
  return withSheetLock("tab:Units", async () => {
    const rows = await getRows("Units");
    const cur = rows.find((r) => n(r.id) === id);
    if (!cur) throw new DealError("Unit not found.", 404);
    const upd: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (patch.unitNo !== undefined) {
      const un = patch.unitNo.trim();
      if (!un) throw new DealError("Enter a unit number.");
      if (rows.some((r) => n(r.id) !== id && sameUnit(r, n(cur.property_id), un, patch.tower ?? cur.tower ?? ""))) throw new DealError(`Unit ${un} already exists for this project.`, 409);
      upd.unit_no = un;
    }
    for (const [k, col] of [["tower", "tower"], ["floor", "floor"], ["config", "config"], ["notes", "notes"]] as const) if (patch[k] !== undefined) upd[col] = patch[k];
    if (patch.carpetSqft !== undefined) upd.carpet_sqft = patch.carpetSqft;
    if (patch.listPrice !== undefined) {
      if (cur.status !== "Available" && n(cur.commission_amount) > 0 && ["Invoiced", "Received"].includes(cur.commission_status)) throw new DealError("Price is locked once commission is invoiced.");
      upd.list_price = patch.listPrice;
    }
    const saved = await updateRowById("Units", String(id), upd);
    return rowToUnit(saved!);
  });
}

export async function deleteUnit(id: number): Promise<void> {
  await withSheetLock("tab:Units", async () => {
    const cur = (await getRows("Units")).find((r) => n(r.id) === id);
    if (!cur) throw new DealError("Unit not found.", 404);
    if (cur.status !== "Available") throw new DealError("Only available units can be deleted. Release the booking first.");
    await deleteRowById("Units", String(id));
  });
}

async function agreementsLike(): Promise<AgreementLike[]> {
  const extra = new Map((await getRows("CommissionAgreements")).map((r) => [r.id, r]));
  return (await listCommissionAgreements()).map((a) => ({
    id: String(a.id), developerId: String(a.developerId), project: a.developerProject || "", status: a.status,
    effectiveFrom: a.effectiveFrom || "", validTo: a.validTo || "", rateBps: a.rateBps, gstBps: a.gstBps, basis: a.basis,
    payoutTrigger: a.payoutTrigger, renewalNoticeDays: n(extra.get(String(a.id))?.renewal_notice_days) || 30,
  }));
}

export type MoveInput = { to: UnitStatus; buyerLeadId?: number | null; agreementValue?: number; reason?: string; actorId: number | null; canReverseSold?: boolean };

/**
 * Move a unit through Available → Booked → Sold under the Units lock, so two
 * people can never book the same unit. Booking/selling also moves the buyer
 * lead's stage and computes commission from the agreement in force.
 */
export async function moveUnit(id: number, input: MoveInput): Promise<UnitView> {
  const agreements = await agreementsLike();
  const leadRows = await getRows("Leads");
  const result = await withSheetLock("tab:Units", async () => {
    const rows = await getRows("Units");
    const cur = rows.find((r) => n(r.id) === id);
    if (!cur) throw new DealError("Unit not found.", 404);
    const from = rowToUnit(cur).status;
    const leadId = input.to === "Booked" ? input.buyerLeadId ?? intOrNull(cur.buyer_lead_id) : intOrNull(cur.buyer_lead_id);
    const check = checkUnitMove(from, input.to, { buyerLeadId: leadId ? String(leadId) : "", reason: input.reason, canReverseSold: input.canReverseSold });
    if (!check.ok) throw new DealError(check.error, 409);
    if (input.to === "Booked" && from === "Available") {
      const lead = leadRows.find((l) => n(l.id) === leadId);
      if (!lead) throw new DealError("Buyer lead not found.", 404);
      if (rows.some((r) => n(r.id) !== id && n(r.buyer_lead_id) === leadId && r.status !== "Available" && r.status !== "Sold")) throw new DealError("This buyer already has another unit booked.", 409);
    }
    const now = new Date();
    const upd: Record<string, unknown> = { status: input.to, updated_at: now.toISOString() };
    const prop = await propertyInfo(n(cur.property_id));
    const developerId = prop.developerId ?? intOrNull(cur.developer_id);
    const unit = rowToUnit(cur);
    const value = input.agreementValue && input.agreementValue > 0 ? input.agreementValue : unit.agreementValue || unit.listPrice;
    if (input.to === "Booked") {
      if (from === "Available") { upd.buyer_lead_id = leadId; upd.booked_at = now.toISOString(); }
      else { upd.sold_at = ""; } // sold -> booked reversal
    }
    if (input.to === "Available") { upd.buyer_lead_id = ""; upd.booked_at = ""; upd.sold_at = ""; upd.agreement_value = ""; upd.commission_status = ""; upd.commission_amount = ""; upd.agreement_id = ""; }
    if (input.to === "Booked" || input.to === "Sold") {
      if (input.to === "Sold") upd.sold_at = now.toISOString();
      upd.agreement_value = value;
      const event = input.to === "Booked" ? "booked" : "sold";
      const bookedOn = cur.booked_at ? new Date(cur.booked_at) : now;
      const ag = developerId ? agreementInForce(agreements, String(developerId), prop.project, bookedOn) : null;
      if (!ag) { upd.agreement_id = ""; upd.commission_status = ""; upd.commission_amount = ""; }
      else {
        const c = computeCommission({ basis: ag.basis, agreementValue: value, listPrice: unit.listPrice, rateBps: ag.rateBps, gstBps: ag.gstBps });
        upd.agreement_id = ag.id; upd.commission_amount = c.commission;
        const current = cur.commission_status;
        if (current === "Invoiced" || current === "Received") { /* keep invoiced/received state */ upd.commission_amount = n(cur.commission_amount) || c.commission; }
        else upd.commission_status = triggerFires(ag.payoutTrigger, event) ? "Accrued" : "";
      }
    }
    const saved = await updateRowById("Units", String(id), upd);
    return { unit: rowToUnit(saved!), leadId, from };
  });
  const { unit, leadId } = result;
  // Keep the buyer lead in step (outside the Units lock to avoid lock nesting).
  if (leadId) {
    const lead = leadRows.find((l) => n(l.id) === leadId);
    const stage = input.to === "Booked" ? (result.from === "Sold" ? "Booked" : "Booked") : input.to === "Sold" ? "Deal closed" : null;
    if (lead && stage && lead.stage !== stage) {
      await updateLead(leadId, { stage });
      await createStageChange({ leadId, fromStage: lead.stage, toStage: stage, reason: `Unit ${unit.unitNo} ${input.to.toLowerCase()}`, actorId: input.actorId });
    }
    const extras: Record<string, unknown> = input.to === "Available" ? { unit_id: "", booking_date: "" } : { unit_id: unit.id, booking_date: unit.bookedAt || new Date().toISOString() };
    if (input.to === "Sold") extras.closed_at = new Date().toISOString();
    await updateRowById("Leads", String(leadId), extras);
  }
  return unit;
}

export async function setCommissionStatus(id: number, status: string): Promise<UnitView> {
  if (!(COMMISSION_FLOW as readonly string[]).includes(status)) throw new DealError("Choose a valid commission status.");
  return withSheetLock("tab:Units", async () => {
    const cur = (await getRows("Units")).find((r) => n(r.id) === id);
    if (!cur) throw new DealError("Unit not found.", 404);
    if (cur.status === "Available") throw new DealError("Commission starts once a unit is booked.");
    if (!n(cur.commission_amount) && status !== "Not eligible") throw new DealError("No commission is calculated for this unit — add an agreement first.");
    return rowToUnit((await updateRowById("Units", String(id), { commission_status: status, updated_at: new Date().toISOString() }))!);
  });
}

// ------------------------------------------------------------- Buyer follow-ups
/** Earliest open follow-up task for a lead, or "". */
async function earliestOpenFollowup(leadId: number): Promise<string> {
  const open = (await getRows("Tasks")).filter((t) => t.related_type === "lead" && n(t.related_id) === leadId && (t.status === "Pending" || t.status === "In progress") && t.due_date);
  return open.map((t) => t.due_date).sort()[0] || "";
}

export async function refreshLeadFollowup(leadId: number) {
  await updateRowById("Leads", String(leadId), { next_followup_at: await earliestOpenFollowup(leadId) });
}

export async function scheduleLeadFollowup(a: { leadId: number; clientId: number | null; dueAt: string; note: string; assigneeId: number | null; actorId: number | null; title?: string }) {
  const due = new Date(a.dueAt);
  if (!Number.isFinite(+due)) throw new DealError("Choose a valid follow-up date and time.");
  if (+due < Date.now() - 60_000) throw new DealError("Follow-up must be in the future.");
  const task = await withSheetLock("op:task.create", async () => {
    const code = await nextTaskCode();
    return createTask({ code, title: a.title || "Follow up with buyer", category: "Follow-up", priority: "Normal", status: "Pending", assigneeId: a.assigneeId, clientId: a.clientId, relatedType: "Manual", dueAt: due.toISOString(), note: a.note, completedAt: null, createdById: a.actorId });
  });
  await withSheetLock("tab:Tasks", async () => { await updateRowById("Tasks", String(task.id), { related_type: "lead", related_id: a.leadId }); });
  await refreshLeadFollowup(a.leadId);
  return task;
}

/** Validate + apply a stage change including the extra Leads columns. */
export async function moveLeadStage(a: { leadId: number; to: string; reason: string; lostReason?: string; actorId: number | null; nextFollowupAt?: string }) {
  const lead = (await getRows("Leads")).find((l) => n(l.id) === a.leadId);
  if (!lead) throw new DealError("Lead not found.", 404);
  const check = checkStageMove(lead.stage, a.to, a.reason, { unitId: lead.unit_id, lostReason: a.lostReason });
  if (!check.ok) throw new DealError(check.error, 409);
  const extras: Record<string, unknown> = {};
  if (a.to === "Cancelled") extras.lost_reason = (a.lostReason || a.reason).slice(0, 300);
  if (lead.stage === "Cancelled" && a.to !== "Cancelled") extras.lost_reason = "";
  if (a.to === "Deal closed") extras.closed_at = new Date().toISOString();
  if (Object.keys(extras).length) await updateRowById("Leads", String(a.leadId), extras);
  return lead;
}

/** After a lead reaches "Deal closed": mark its booked unit Sold so inventory and commission stay in step. */
export async function closeLeadUnit(leadId: number, actorId: number | null) {
  const lead = (await getRows("Leads")).find((l) => n(l.id) === leadId);
  const unitId = lead ? intOrNull(lead.unit_id) : null;
  if (!unitId) return;
  const unit = (await getRows("Units")).find((u) => n(u.id) === unitId);
  if (unit && unit.status === "Booked") await moveUnit(unitId, { to: "Sold", actorId });
}
