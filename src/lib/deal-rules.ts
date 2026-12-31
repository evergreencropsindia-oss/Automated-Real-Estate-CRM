// Pure rules for the buyer timeline, unit inventory and commission maths.
import { ACTIVE_BUYER_STAGES, normalizeStage, STAGES } from "./model";
import { UNIT_STATUSES, type UnitStatus } from "./units-model";

export { UNIT_STATUSES, type UnitStatus };

// ---------------------------------------------------------------- Buyer stages
export const TIMELINE_STAGES = ACTIVE_BUYER_STAGES;

export type StageCheck = { ok: true } | { ok: false; error: string };

/**
 * Forward moves are always allowed. Backward moves need a reason of at least
 * 3 characters. Deal Cancel needs a lost reason. Booked (Yes/No) needs a reason too.
 * Closed/cancelled leads can only be re-opened by an explicit reason too.
 */
export function checkStageMove(from: string, to: string, reason: string, opts: { unitId?: string; lostReason?: string } = {}): StageCheck {
  const fromNorm = normalizeStage(from);
  const toNorm = normalizeStage(to);
  if (!(STAGES as readonly string[]).includes(toNorm)) return { ok: false, error: "Choose an available pipeline stage." };
  if (fromNorm === toNorm) return { ok: true };
  const fi = TIMELINE_STAGES.indexOf(fromNorm as never);
  const ti = TIMELINE_STAGES.indexOf(toNorm as never);
  const r = reason.trim();
  if (toNorm === "Deal Cancel") {
    return (opts.lostReason || r).trim().length >= 3 ? { ok: true } : { ok: false, error: "Add a lost reason before cancelling this lead." };
  }
  if (toNorm === "Booked") {
    if (!opts.unitId) return { ok: false, error: `Link a unit before moving to ${toNorm}.` };
    return r.length >= 3 ? { ok: true } : { ok: false, error: "Add a reason for the Yes/No booking decision." };
  }
  if (toNorm === "Under Home Loan Finance" && !opts.unitId) {
    return { ok: false, error: `Link a unit before moving to ${toNorm}.` };
  }
  const backward = fromNorm === "Deal Cancel" || (fi !== -1 && ti !== -1 && ti < fi);
  if (backward && r.length < 3) return { ok: false, error: "Moving a lead backward needs a short reason." };
  return { ok: true };
}

export type TimelineEvent = { at: string; kind: "stage" | "visit" | "activity" | "followup"; title: string; detail: string };

/** Merge heterogeneous records into one newest-last timeline. */
export function buildTimeline(parts: {
  stageChanges: Array<{ createdAt: string; fromStage: string; toStage: string; reason: string }>;
  visits: Array<{ scheduledAt: string; status: string; note: string }>;
  activities: Array<{ createdAt: string; kind: string; body: string }>;
  followups: Array<{ dueAt?: string | null; scheduledAt?: string | null; snoozedUntil?: string | null; title: string; status: string; kind?: string }>;
  quotations?: Array<{ createdAt: string; reference: string; status: string; grandTotal?: number }>;
  loans?: Array<{ updatedAt?: string; createdAt: string; status: string; requestedAmount?: number; lenderName?: string }>;
}): TimelineEvent[] {
  const out: TimelineEvent[] = [];
  for (const s of parts.stageChanges) out.push({ at: s.createdAt, kind: "stage", title: `${s.fromStage || "Created"} → ${s.toStage}`, detail: s.reason });
  for (const v of parts.visits) out.push({ at: v.scheduledAt, kind: "visit", title: `Site visit · ${v.status}`, detail: v.note });
  for (const a of parts.activities) out.push({ at: a.createdAt, kind: "activity", title: a.kind, detail: a.body });
  for (const f of parts.followups) {
    const at = f.status === "Snoozed" && f.snoozedUntil ? f.snoozedUntil : (f.snoozedUntil || f.scheduledAt || f.dueAt);
    if (at) out.push({ at, kind: "followup", title: `${f.kind ? f.kind : "Follow-up"} · ${f.status}`, detail: f.title });
  }
  for (const q of parts.quotations ?? []) {
    out.push({ at: q.createdAt, kind: "activity", title: `Quotation · ${q.status}`, detail: `${q.reference}${q.grandTotal ? ` (₹${Math.round(q.grandTotal).toLocaleString("en-IN")})` : ""}` });
  }
  for (const l of parts.loans ?? []) {
    out.push({ at: l.updatedAt || l.createdAt, kind: "activity", title: `Loan · ${l.status}`, detail: `${l.lenderName ? `${l.lenderName} · ` : ""}${l.requestedAmount ? `₹${Math.round(l.requestedAmount).toLocaleString("en-IN")}` : ""}`.trim() });
  }
  return out.filter((e) => e.at).sort((a, b) => a.at.localeCompare(b.at));
}

/** Days spent in the current stage given the lead's stage-change history. */
export function daysInStage(changes: Array<{ createdAt: string; toStage: string }>, stage: string, createdAt: string, now = Date.now()): number {
  const last = [...changes].filter((c) => c.toStage === stage).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  return Math.max(0, Math.floor((now - Date.parse(last?.createdAt || createdAt)) / 86400000));
}

export type FollowUpState = "overdue" | "today" | "upcoming" | "none";
export function followUpState(nextAt: string | null | undefined, now = new Date()): FollowUpState {
  if (!nextAt) return "none";
  const t = Date.parse(nextAt);
  if (!Number.isFinite(t)) return "none";
  const startOfToday = new Date(now); startOfToday.setHours(0, 0, 0, 0);
  const endOfToday = startOfToday.getTime() + 86400000;
  if (t < now.getTime() && t < startOfToday.getTime()) return "overdue";
  if (t < endOfToday) return t < now.getTime() ? "overdue" : "today";
  return "upcoming";
}

// ------------------------------------------------------------------- Units
const UNIT_FLOW: Record<UnitStatus, UnitStatus[]> = {
  Available: ["On hold", "Booked"],
  "On hold": ["Available", "Booked"],
  Booked: ["Sold", "Available"],
  Sold: [],
};

export function checkUnitMove(from: UnitStatus, to: UnitStatus, opts: { buyerLeadId?: string; reason?: string; canReverseSold?: boolean } = {}): StageCheck {
  if (from === to) return { ok: false, error: `Unit is already ${from}.` };
  if (from === "Sold") return opts.canReverseSold && (opts.reason || "").trim().length >= 3 && to === "Booked" ? { ok: true } : { ok: false, error: "A sold unit can only be reversed by someone who manages commission, with a reason." };
  if (!UNIT_FLOW[from].includes(to)) return { ok: false, error: `A unit cannot move from ${from} to ${to}.` };
  if (to === "Booked" && !opts.buyerLeadId) return { ok: false, error: "Choose the buyer lead before booking a unit." };
  if (from === "Booked" && to === "Available" && (opts.reason || "").trim().length < 3) return { ok: false, error: "Add a reason for releasing a booked unit." };
  return { ok: true };
}

// ------------------------------------------------------------- Agreements
export type AgreementLike = { id: string; developerId: string; project: string; status: string; effectiveFrom: string; validTo: string; rateBps: number; gstBps: number; basis: string; payoutTrigger: string; renewalNoticeDays: number };
export type AgreementState = "Upcoming" | "Active" | "Expiring" | "Expired" | "Inactive";

export function agreementState(a: Pick<AgreementLike, "status" | "effectiveFrom" | "validTo" | "renewalNoticeDays">, on = new Date()): AgreementState {
  if (a.status !== "Active") return "Inactive";
  const t = on.getTime();
  const from = a.effectiveFrom ? Date.parse(a.effectiveFrom) : NaN;
  const to = a.validTo ? Date.parse(a.validTo) + 86399999 : NaN;
  if (Number.isFinite(from) && t < from) return "Upcoming";
  if (Number.isFinite(to) && t > to) return "Expired";
  if (Number.isFinite(to) && to - t <= Math.max(0, a.renewalNoticeDays || 30) * 86400000) return "Expiring";
  return "Active";
}

export function validateAgreementWindow(effectiveFrom: string, validTo: string): StageCheck {
  if (effectiveFrom && validTo && Date.parse(validTo) <= Date.parse(effectiveFrom)) return { ok: false, error: "Valid-to must be after the effective date." };
  return { ok: true };
}

const range = (a: { effectiveFrom: string; validTo: string }) => [a.effectiveFrom ? Date.parse(a.effectiveFrom) : -Infinity, a.validTo ? Date.parse(a.validTo) + 86399999 : Infinity] as const;
/** True when two Active agreements for the same developer+project overlap in time. */
export function agreementsOverlap(a: AgreementLike, b: AgreementLike): boolean {
  if (a.id === b.id || a.developerId !== b.developerId || a.status !== "Active" || b.status !== "Active") return false;
  if (a.project.trim().toLowerCase() !== b.project.trim().toLowerCase()) return false;
  const [a0, a1] = range(a), [b0, b1] = range(b);
  return a0 <= b1 && b0 <= a1;
}

/** Agreement in force on a date: project-specific beats developer-wide. */
export function agreementInForce(list: AgreementLike[], developerId: string, project: string, on: Date): AgreementLike | null {
  const t = on.getTime();
  const live = list.filter((a) => a.developerId === developerId && a.status === "Active" && (() => { const [f, e] = range(a); return t >= f && t <= e; })());
  const p = project.trim().toLowerCase();
  return live.find((a) => a.project.trim().toLowerCase() === p && p) || live.find((a) => !a.project.trim()) || null;
}

// -------------------------------------------------------------- Commission
export type CommissionInput = { basis: string; agreementValue: number; listPrice: number; rateBps: number; gstBps: number };
export type CommissionResult = { base: number; commission: number; gst: number; total: number };

/** Integer rupees and basis points only. "Net of taxes" uses the agreement value as entered (taxes are not stored per unit). */
export function computeCommission(i: CommissionInput): CommissionResult {
  const base = Math.max(0, Math.round(i.basis === "Basic sale price" ? i.listPrice || i.agreementValue : i.agreementValue || i.listPrice));
  const commission = Math.round((base * Math.max(0, i.rateBps)) / 10000);
  const gst = Math.round((commission * Math.max(0, i.gstBps)) / 10000);
  return { base, commission, gst, total: commission + gst };
}

/** Does this payout trigger accrue the commission at the given unit event? */
export function triggerFires(trigger: string, event: "booked" | "sold"): boolean {
  if (trigger === "On booking") return true;
  if (trigger === "On agreement registration" || trigger === "On registration") return event === "sold";
  return false; // collection-based triggers are confirmed manually
}
