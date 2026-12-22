"use client";
import { useState } from "react";
import {
  ArrowRight,
  Building2,
  CalendarClock,
  Check,
  CheckSquare,
  Clock3,
  X,
} from "lucide-react";
import {
  ACTIVE_BUYER_STAGES,
  FOLLOWUP_KINDS,
  money,
  normalizeStage,
  stageClass,
  stageLabel,
  type FollowUp,
  type Lead,
  type Property,
} from "@/lib/model";
import type { UnitView } from "@/lib/units-model";

const STAGE_CHECKLISTS: Record<string, string[]> = {
  New: ["Verify phone or email contact", "Capture enquiry source & initial budget"],
  Contacted: ["Log first outreach outcome", "Confirm buyer timeline & preference"],
  Interested: ["Confirm budget, location & BHK", "Share matching inventory options"],
  "Site visit": ["Confirm visit date & time", "Share project location & brochure"],
  Negotiation: ["Shortlist preferred unit / floor", "Discuss quotation & payment plan"],
  Booked: ["Link booked unit", "Record booking token & allotment", "Request KYC documents"],
  Agreement: ["Verify unit allotment", "Review draft sale agreement", "Plan stamp duty payment"],
  Registration: ["Confirm linked unit & loan sanction", "Schedule sub-registrar appointment"],
  "Deal closed": ["Registration completed", "Possession & commission checklist cleared"],
  "On hold": ["Document hold reason", "Set re-engagement follow-up date"],
  Cancelled: ["Record lost / cancellation reason", "Capture buyer feedback"],
};

const QUICK_REASONS: Record<string, string[]> = {
  Cancelled: [
    "Budget did not match available inventory",
    "Client purchased through another channel",
    "Not responding after repeated follow-ups",
    "Requirement outside our service areas",
  ],
  "On hold": [
    "Buyer paused search for a few weeks",
    "Awaiting family approval or funds",
    "Waiting for new tower / phase launch",
  ],
  "Deal closed": [
    "Registration completed with the developer",
    "Final allotment and possession formalities completed",
  ],
  Registration: [
    "Agreement executed, registration scheduled",
    "Loan disbursed and stamp duty paid",
  ],
  Agreement: [
    "Booking confirmed and agreement drafted",
    "Allotment letter issued by developer",
  ],
  Booked: [
    "Token amount received and unit blocked",
    "Booking form signed by buyer",
  ],
  Negotiation: [
    "Buyer shortlisted unit after visit, negotiating pricing",
    "Cost sheet shared, discussing payment schedule",
  ],
  "Site visit": [
    "Requirements confirmed, site visit scheduled",
    "Client shortlisted projects and agreed to visit",
  ],
  Interested: [
    "Budget and location confirmed on call / WhatsApp",
    "Matched inventory shared, buyer is interested",
  ],
  Contacted: [
    "Initial discovery call completed",
    "Sent welcome details and requested preferences",
  ],
  New: ["Fresh enquiry captured", "Re-opened lead for fresh qualification"],
};

export function suggestedStageReason(stage: string): string {
  const norm = normalizeStage(stage);
  return QUICK_REASONS[norm]?.[0] || "Stage updated after discussion with the buyer";
}

function toDatetimeLocalValue(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function StageTransitionModal({
  lead,
  targetStage,
  properties,
  units,
  busy,
  onClose,
  onSubmit,
}: {
  lead: Lead;
  targetStage: string;
  properties: Property[];
  units: UnitView[];
  busy: boolean;
  onClose: () => void;
  onSubmit: (payload: {
    stage: string;
    reason: string;
    lostReason?: string;
    propertyId?: number;
    unitId?: number;
    checklist?: string[];
    nextFollowupAt?: string;
  }) => Promise<void>;
}) {
  const fromNorm = normalizeStage(lead.stage);
  const toNorm = normalizeStage(targetStage);
  const initialUnitId = lead.activeUnitId ?? lead.unitId ?? null;
  const initialUnit = initialUnitId ? units.find((u) => u.id === initialUnitId) : undefined;
  const [propertyId, setPropertyId] = useState<string>(
    initialUnit ? String(initialUnit.propertyId) : lead.shortlistedPropertyIds?.[0] ? String(lead.shortlistedPropertyIds[0]) : "",
  );
  const [unitId, setUnitId] = useState<string>(initialUnitId ? String(initialUnitId) : "");
  const [reason, setReason] = useState<string>(() => suggestedStageReason(toNorm));
  const [nextFollowupAt, setNextFollowupAt] = useState<string>("");
  const checklistItems = STAGE_CHECKLISTS[toNorm] ?? [];
  const [checked, setChecked] = useState<string[]>(checklistItems);

  const unitRequired = ["Booked", "Agreement", "Registration"].includes(toNorm);
  const selectableUnits = units.filter((u) => {
    if (propertyId && String(u.propertyId) !== propertyId) return false;
    return (
      u.status === "Available" ||
      u.status === "On hold" ||
      u.buyerLeadId === lead.id ||
      u.id === initialUnitId
    );
  });

  const canSubmit =
    !busy &&
    reason.trim().length >= 3 &&
    (!unitRequired || !!unitId);

  const toggleCheck = (item: string) => {
    setChecked((prev) =>
      prev.includes(item) ? prev.filter((x) => x !== item) : [...prev, item],
    );
  };

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        className="modal stage-reason-modal"
        role="dialog"
        aria-modal="true"
        aria-label={`Move to ${stageLabel(toNorm)}`}
      >
        <div className="modal-heading">
          <div>
            <h2>Move to {stageLabel(toNorm)}</h2>
            <p>Record the stage transition, checklist, and unit link for {lead.name}.</p>
          </div>
          <button type="button" className="icon-btn" aria-label="Close dialog" onClick={onClose}>
            <X size={19} />
          </button>
        </div>
        <div className="modal-body form-body">
          <div className="stage-shift-preview">
            <span className="stage-pill-chip">{stageLabel(fromNorm)}</span>
            <ArrowRight size={16} />
            <span className={`stage-pill-chip to ${stageClass(toNorm)}`}>
              {stageLabel(toNorm)}
            </span>
          </div>

          {checklistItems.length > 0 && (
            <div className="stage-checklist-box rounded-lg border border-[#e4eade] bg-[#f8faf6] p-3 grid gap-2">
              <small className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#58675c]">
                <CheckSquare size={12} /> Stage readiness checklist
              </small>
              <div className="stage-checklist-items grid gap-1.5">
                {checklistItems.map((item) => (
                  <label key={item} className="checkbox-label">
                    <input
                      type="checkbox"
                      checked={checked.includes(item)}
                      onChange={() => toggleCheck(item)}
                    />
                    <span>{item}</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          {toNorm !== "Cancelled" && (
            <div className="form-grid">
              <label className="field">
                Property / Project (optional)
                <select
                  value={propertyId}
                  onChange={(e) => {
                    const nextProp = e.target.value;
                    setPropertyId(nextProp);
                    if (unitId) {
                      const currentUnit = units.find((u) => String(u.id) === unitId);
                      if (nextProp && currentUnit && String(currentUnit.propertyId) !== nextProp) {
                        setUnitId("");
                      }
                    }
                  }}
                >
                  <option value="">All projects</option>
                  {properties.map((p) => (
                    <option key={p.id} value={String(p.id)}>
                      {p.projectName || p.name} ({p.location})
                    </option>
                  ))}
                </select>
              </label>

              <label className="field">
                Unit {unitRequired ? <em>*</em> : "(optional)"}
                <select
                  value={unitId}
                  onChange={(e) => {
                    const nextUnitId = e.target.value;
                    setUnitId(nextUnitId);
                    const picked = units.find((u) => String(u.id) === nextUnitId);
                    if (picked && !propertyId) setPropertyId(String(picked.propertyId));
                  }}
                >
                  <option value="">
                    {selectableUnits.length
                      ? unitRequired
                        ? "Select a unit..."
                        : "No unit linked"
                      : "No matching units"}
                  </option>
                  {selectableUnits.map((u) => (
                    <option key={u.id} value={String(u.id)}>
                      {u.unitNo}
                      {u.tower ? ` · ${u.tower}` : ""} ({u.status}
                      {u.listPrice ? ` · ${money(u.listPrice)}` : ""})
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}

          {unitRequired && !unitId && (
            <p className="form-error">
              <Building2 size={13} /> Link an available or booked unit before moving to{" "}
              {stageLabel(toNorm)}.
            </p>
          )}

          <label className="field">
            {toNorm === "Cancelled" ? "Lost / cancellation reason" : "Reason for stage change"}{" "}
            <em>*</em>
            <textarea
              autoFocus
              rows={3}
              maxLength={600}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={
                toNorm === "Cancelled"
                  ? "e.g. Buyer purchased directly; budget mismatch"
                  : toNorm === "On hold"
                    ? "e.g. Buyer paused search until next quarter"
                    : "e.g. Requirements confirmed, moving forward"
              }
            />
            <small>{600 - reason.length} characters left · minimum 3</small>
          </label>

          <div className="quick-reasons">
            {(QUICK_REASONS[toNorm] || ["Stage updated after discussion with the buyer"]).map(
              (r) => (
                <button type="button" key={r} onClick={() => setReason(r)}>
                  {r}
                </button>
              ),
            )}
          </div>

          {!["Cancelled", "Deal closed", "On hold"].includes(toNorm) && (
            <label className="field">
              Next follow-up (optional)
              <input
                type="datetime-local"
                aria-label="Next follow-up"
                value={nextFollowupAt}
                onChange={(e) => setNextFollowupAt(e.target.value)}
              />
            </label>
          )}
        </div>
        <div className="modal-footer">
          <button type="button" className="btn secondary" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={!canSubmit}
            onClick={() =>
              onSubmit({
                stage: toNorm,
                reason: reason.trim(),
                lostReason: toNorm === "Cancelled" ? reason.trim() : undefined,
                propertyId: propertyId ? Number(propertyId) : undefined,
                unitId: unitId ? Number(unitId) : undefined,
                checklist: checked,
                nextFollowupAt: nextFollowupAt
                  ? new Date(nextFollowupAt).toISOString()
                  : undefined,
              })
            }
          >
            <ArrowRight size={14} />
            Move to {stageLabel(toNorm)}
          </button>
        </div>
      </div>
    </div>
  );
}

export function FollowupScheduleModal({
  leads,
  fixedLeadId,
  nowIso,
  busy,
  onClose,
  onSubmit,
}: {
  leads: Lead[];
  fixedLeadId?: number;
  nowIso: string;
  busy: boolean;
  onClose: () => void;
  onSubmit: (payload: {
    leadId: number;
    kind: string;
    title: string;
    scheduledAt: string;
    remindBeforeMins: number;
    note: string;
  }) => Promise<void>;
}) {
  const openLeads = leads.filter(
    (l) => !["Deal closed", "Cancelled"].includes(normalizeStage(l.stage)),
  );
  const defaultLeads = openLeads.length ? openLeads : leads;
  const [leadId, setLeadId] = useState<string>(
    fixedLeadId ? String(fixedLeadId) : defaultLeads[0] ? String(defaultLeads[0].id) : "",
  );
  const [kind, setKind] = useState<string>("Call");
  const [title, setTitle] = useState<string>("");
  const [scheduledAt, setScheduledAt] = useState<string>(() => {
    const base = Date.parse(nowIso);
    const nextHour = Number.isFinite(base) ? base + 3600_000 : 0;
    return nextHour ? toDatetimeLocalValue(new Date(nextHour).toISOString()) : "";
  });
  const [remindBeforeMins, setRemindBeforeMins] = useState<number>(15);
  const [note, setNote] = useState<string>("");

  const activeLead = leads.find((l) => String(l.id) === leadId);
  const canSubmit = !busy && !!leadId && !!scheduledAt;

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label="Schedule follow-up"
      >
        <div className="modal-heading">
          <div>
            <h2>Schedule follow-up</h2>
            <p>Set a dated reminder so nothing slips through the cracks.</p>
          </div>
          <button type="button" className="icon-btn" aria-label="Close dialog" onClick={onClose}>
            <X size={19} />
          </button>
        </div>
        <div className="modal-body form-body">
          <div className="form-grid">
            {!fixedLeadId && (
              <label className="field">
                Buyer lead <em>*</em>
                <select value={leadId} onChange={(e) => setLeadId(e.target.value)}>
                  {defaultLeads.map((l) => (
                    <option key={l.id} value={String(l.id)}>
                      {l.name} ({stageLabel(normalizeStage(l.stage))})
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="field">
              Follow-up kind
              <select value={kind} onChange={(e) => setKind(e.target.value)}>
                {FOLLOWUP_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              Remind before
              <select
                value={String(remindBeforeMins)}
                onChange={(e) => setRemindBeforeMins(Number(e.target.value))}
              >
                <option value="0">At scheduled time</option>
                <option value="15">15 minutes before</option>
                <option value="60">1 hour before</option>
                <option value="1440">1 day before</option>
              </select>
            </label>
          </div>
          <label className="field">
            Title
            <input
              type="text"
              maxLength={180}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={activeLead ? `${kind} — ${activeLead.name}` : "Follow-up title"}
            />
          </label>
          <label className="field">
            Scheduled date & time <em>*</em>
            <input
              type="datetime-local"
              value={scheduledAt}
              onChange={(e) => setScheduledAt(e.target.value)}
            />
          </label>
          <label className="field">
            Note / agenda
            <textarea
              rows={2}
              maxLength={1000}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="What to confirm, share, or ask on this follow-up..."
            />
          </label>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn secondary" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={!canSubmit}
            onClick={() =>
              onSubmit({
                leadId: Number(leadId),
                kind,
                title: title.trim() || `${kind} — ${activeLead?.name || "Buyer"}`,
                scheduledAt: new Date(scheduledAt).toISOString(),
                remindBeforeMins,
                note: note.trim(),
              })
            }
          >
            <CalendarClock size={14} />
            Schedule follow-up
          </button>
        </div>
      </div>
    </div>
  );
}

const OUTCOME_CHIPS = [
  "Spoke with buyer, progressing to next step",
  "Shared shortlisted units & cost sheet on WhatsApp",
  "Buyer requested callback later this week",
  "Site visit confirmed with buyer",
];

export function FollowupCompleteModal({
  followUp,
  leadName,
  busy,
  onClose,
  onSubmit,
}: {
  followUp: FollowUp;
  leadName?: string;
  busy: boolean;
  onClose: () => void;
  onSubmit: (payload: {
    id: number;
    outcome: string;
    nextScheduledAt?: string;
    nextKind?: string;
    nextNote?: string;
  }) => Promise<void>;
}) {
  const [outcome, setOutcome] = useState("");
  const [scheduleNext, setScheduleNext] = useState(false);
  const [nextKind, setNextKind] = useState(followUp.kind || "Call");
  const [nextScheduledAt, setNextScheduledAt] = useState("");
  const [nextNote, setNextNote] = useState("");

  const canSubmit = !busy && outcome.trim().length >= 3 && (!scheduleNext || !!nextScheduledAt);

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label="Complete follow-up"
      >
        <div className="modal-heading">
          <div>
            <h2>Complete follow-up</h2>
            <p>
              {followUp.title}
              {leadName ? ` · ${leadName}` : ""}
            </p>
          </div>
          <button type="button" className="icon-btn" aria-label="Close dialog" onClick={onClose}>
            <X size={19} />
          </button>
        </div>
        <div className="modal-body form-body">
          <label className="field">
            Outcome summary <em>*</em>
            <textarea
              autoFocus
              rows={3}
              maxLength={1000}
              value={outcome}
              onChange={(e) => setOutcome(e.target.value)}
              placeholder="Record what happened on this follow-up..."
            />
            <small>Minimum 3 characters</small>
          </label>
          <div className="quick-reasons">
            {OUTCOME_CHIPS.map((c) => (
              <button type="button" key={c} onClick={() => setOutcome(c)}>
                {c}
              </button>
            ))}
          </div>
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={scheduleNext}
              onChange={(e) => setScheduleNext(e.target.checked)}
            />
            <span>Schedule the next follow-up immediately</span>
          </label>
          {scheduleNext && (
            <div className="form-grid">
              <label className="field">
                Next kind
                <select value={nextKind} onChange={(e) => setNextKind(e.target.value)}>
                  {FOLLOWUP_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {k}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                Next date & time <em>*</em>
                <input
                  type="datetime-local"
                  value={nextScheduledAt}
                  onChange={(e) => setNextScheduledAt(e.target.value)}
                />
              </label>
              <label className="field" style={{ gridColumn: "1 / -1" }}>
                Next agenda (optional)
                <input
                  type="text"
                  maxLength={300}
                  value={nextNote}
                  onChange={(e) => setNextNote(e.target.value)}
                  placeholder="Next action note..."
                />
              </label>
            </div>
          )}
        </div>
        <div className="modal-footer">
          <button type="button" className="btn secondary" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={!canSubmit}
            onClick={() =>
              onSubmit({
                id: followUp.id,
                outcome: outcome.trim(),
                ...(scheduleNext && nextScheduledAt
                  ? {
                      nextScheduledAt: new Date(nextScheduledAt).toISOString(),
                      nextKind,
                      nextNote: nextNote.trim(),
                    }
                  : {}),
              })
            }
          >
            <Check size={14} />
            Mark completed
          </button>
        </div>
      </div>
    </div>
  );
}

export function FollowupSnoozeModal({
  followUp,
  leadName,
  nowIso,
  busy,
  onClose,
  onSubmit,
}: {
  followUp: FollowUp;
  leadName?: string;
  nowIso: string;
  busy: boolean;
  onClose: () => void;
  onSubmit: (payload: {
    id: number;
    snoozedUntil: string;
    reason: string;
  }) => Promise<void>;
}) {
  const [snoozedUntil, setSnoozedUntil] = useState<string>(() => {
    const baseMs = Math.max(Date.parse(nowIso) || 0, Date.parse(followUp.snoozedUntil || followUp.scheduledAt) || 0);
    return baseMs ? toDatetimeLocalValue(new Date(baseMs + 86400_000).toISOString()) : "";
  });
  const [reason, setReason] = useState<string>("");

  const applyPresetDays = (days: number) => {
    const baseMs = Math.max(Date.now(), Date.parse(nowIso) || 0);
    setSnoozedUntil(toDatetimeLocalValue(new Date(baseMs + days * 86400_000).toISOString()));
  };

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label="Snooze or reschedule follow-up"
      >
        <div className="modal-heading">
          <div>
            <h2>Snooze / reschedule</h2>
            <p>
              {followUp.title}
              {leadName ? ` · ${leadName}` : ""}
            </p>
          </div>
          <button type="button" className="icon-btn" aria-label="Close dialog" onClick={onClose}>
            <X size={19} />
          </button>
        </div>
        <div className="modal-body form-body">
          <div className="quick-reasons">
            <button type="button" onClick={() => applyPresetDays(1)}>+1 day</button>
            <button type="button" onClick={() => applyPresetDays(2)}>+2 days</button>
            <button type="button" onClick={() => applyPresetDays(3)}>+3 days</button>
            <button type="button" onClick={() => applyPresetDays(7)}>+1 week</button>
          </div>
          <label className="field">
            New date & time <em>*</em>
            <input
              type="datetime-local"
              value={snoozedUntil}
              onChange={(e) => setSnoozedUntil(e.target.value)}
            />
          </label>
          <label className="field">
            Reason (optional)
            <input
              type="text"
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Buyer asked to call tomorrow afternoon"
            />
          </label>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn secondary" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={busy || !snoozedUntil}
            onClick={() =>
              onSubmit({
                id: followUp.id,
                snoozedUntil: new Date(snoozedUntil).toISOString(),
                reason: reason.trim(),
              })
            }
          >
            <Clock3 size={14} />
            Save new time
          </button>
        </div>
      </div>
    </div>
  );
}

export function FollowupCancelModal({
  followUp,
  leadName,
  busy,
  onClose,
  onSubmit,
}: {
  followUp: FollowUp;
  leadName?: string;
  busy: boolean;
  onClose: () => void;
  onSubmit: (payload: { id: number; reason: string }) => Promise<void>;
}) {
  const [reason, setReason] = useState("");
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label="Cancel follow-up"
      >
        <div className="modal-heading">
          <div>
            <h2>Cancel follow-up</h2>
            <p>
              {followUp.title}
              {leadName ? ` · ${leadName}` : ""}
            </p>
          </div>
          <button type="button" className="icon-btn" aria-label="Close dialog" onClick={onClose}>
            <X size={19} />
          </button>
        </div>
        <div className="modal-body form-body">
          <label className="field">
            Cancellation note (optional)
            <textarea
              autoFocus
              rows={2}
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Why is this reminder no longer needed?"
            />
          </label>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn secondary" onClick={onClose}>
            Keep follow-up
          </button>
          <button
            type="button"
            className="btn danger"
            disabled={busy}
            onClick={() => onSubmit({ id: followUp.id, reason: reason.trim() })}
          >
            Cancel follow-up
          </button>
        </div>
      </div>
    </div>
  );
}

export { ACTIVE_BUYER_STAGES };
