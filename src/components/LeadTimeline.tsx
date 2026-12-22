"use client";
import { useState } from "react";
import {
  CalendarClock,
  Check,
  Clock3,
  Flag,
  MapPin,
  MessageSquare,
  PauseCircle,
  Plus,
  XCircle,
} from "lucide-react";
import { buildTimeline, daysInStage } from "@/lib/deal-rules";
import {
  ACTIVE_BUYER_STAGES,
  DAY,
  FOLLOWUP_KINDS,
  dateLabel,
  followupAlertState,
  normalizeStage,
  stageLabel,
  timeLabel,
  type FollowUp,
  type Lead,
  type StageChange,
} from "@/lib/model";
import { useCRM } from "./context";
import {
  FollowupCancelModal,
  FollowupCompleteModal,
  FollowupSnoozeModal,
} from "./TimelineModals";

const ICON = {
  stage: Flag,
  visit: MapPin,
  activity: MessageSquare,
  followup: CalendarClock,
};

function formatDurationHours(hours: number | null | undefined): string {
  if (hours === null || hours === undefined || !Number.isFinite(hours) || hours < 0) return "";
  if (hours < 1) return "<1h";
  if (hours < 24) return `${Math.round(hours)}h`;
  const days = Math.floor(hours / 24);
  const rem = Math.round(hours % 24);
  return rem > 0 ? `${days}d ${rem}h` : `${days}d`;
}

const ALERT_CLASS: Record<string, string> = {
  missed: "bg-[#fdece6] text-[#a54531]",
  overdue: "bg-[#fdece6] text-[#a54531]",
  due_soon: "bg-[#fbefdc] text-[#9b6520]",
  today: "bg-[#fbefdc] text-[#9b6520]",
  upcoming: "bg-[#e8f4ed] text-[#167a54]",
};

export function StageStepper({
  lead,
  changes,
  lostReason,
  onSelectStage,
}: {
  lead: Lead;
  changes: StageChange[];
  lostReason?: string;
  onSelectStage?: (stage: string) => void;
}) {
  const norm = normalizeStage(lead.stage);
  const cancelled = norm === "Cancelled";
  const onHold = norm === "On hold";
  const current = ACTIVE_BUYER_STAGES.indexOf(norm as never);

  const latestTo = (stage: string) =>
    changes
      .filter((c) => normalizeStage(c.toStage) === stage)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];

  const latestFrom = (stage: string) =>
    changes
      .filter((c) => normalizeStage(c.fromStage) === stage && c.durationHours != null)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];

  return (
    <div className="stage-stepper-wrap">
      <ol className="stage-stepper" aria-label="Buyer journey">
        {ACTIVE_BUYER_STAGES.map((s, i) => {
          const entered = latestTo(s);
          const exited = latestFrom(s);
          const reached = !!entered;
          const state =
            cancelled || onHold
              ? reached
                ? "done"
                : "todo"
              : i < current
                ? "done"
                : i === current
                  ? "current"
                  : "todo";
          const dur = formatDurationHours(exited?.durationHours);
          const ts = entered?.createdAt
            ? dateLabel(entered.createdAt)
            : s === "New"
              ? dateLabel(lead.createdAt)
              : "";
          return (
            <li
              key={s}
              className={`step ${state}`}
              aria-current={state === "current" ? "step" : undefined}
            >
              <button
                type="button"
                className="step-btn grid justify-items-center gap-0.5 text-center cursor-pointer rounded-md p-1 hover:bg-[#f0f6ed]"
                onClick={() => onSelectStage?.(s)}
                title={
                  onSelectStage
                    ? `Move lead to ${stageLabel(s)}`
                    : stageLabel(s)
                }
              >
                <span className="dot">
                  {state === "done" ? <Check size={11} /> : i + 1}
                </span>
                <b>{stageLabel(s)}</b>
                {ts && <small>{ts}</small>}
                {dur && (
                  <small className="step-dur text-[10px] text-[#5c7f63] bg-[#edf5e9] rounded px-1">
                    {dur}
                  </small>
                )}
              </button>
            </li>
          );
        })}
      </ol>
      {(cancelled || onHold) && (
        <div
          className={`stepper-exit-badge inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs mt-1 border ${
            cancelled
              ? "cancelled bg-[#fff4ed] text-[#a46447] border-[#ecdbce]"
              : "on-hold bg-[#fbefdc] text-[#8d6124] border-[#eedab5]"
          }`}
        >
          {cancelled ? <XCircle size={13} /> : <PauseCircle size={13} />}
          <span>
            <b>{stageLabel(norm)}</b>
            {(lead.lostReason || lostReason) && ` — ${lead.lostReason || lostReason}`}
          </span>
        </div>
      )}
    </div>
  );
}

export default function LeadTimeline({
  id,
  showStepper = true,
  onSelectStage,
}: {
  id: number;
  showStepper?: boolean;
  onSelectStage?: (stage: string) => void;
}) {
  const { data, act, busy } = useCRM();
  const lead = data.leads.find((l) => l.id === id);

  const [kind, setKind] = useState<string>("Call");
  const [title, setTitle] = useState<string>("");
  const [scheduledAt, setScheduledAt] = useState<string>("");
  const [remindBeforeMins, setRemindBeforeMins] = useState<number>(15);
  const [note, setNote] = useState<string>("");

  const [completing, setCompleting] = useState<FollowUp | null>(null);
  const [snoozing, setSnoozing] = useState<FollowUp | null>(null);
  const [cancelling, setCancelling] = useState<FollowUp | null>(null);

  if (!lead) return null;
  const extra = data.operations.leadExtras[id];
  const changes = data.stageChanges.filter((s) => s.leadId === id);
  const normStage = normalizeStage(lead.stage);
  const closedOrCancelled = normStage === "Cancelled" || normStage === "Deal closed";
  const nowDate = new Date(data.now);

  const leadFollowUps = data.followUps.filter((f) => f.leadId === id);
  const openFollowUps = leadFollowUps
    .filter((f) => ["Scheduled", "Snoozed", "Missed"].includes(f.status))
    .sort((a, b) => {
      const ae = a.status === "Snoozed" && a.snoozedUntil ? a.snoozedUntil : a.scheduledAt;
      const be = b.status === "Snoozed" && b.snoozedUntil ? b.snoozedUntil : b.scheduledAt;
      return ae.localeCompare(be);
    });

  const lenderById = new Map(data.finance.lenders.map((l) => [l.id, l.name]));
  const quotations = lead.clientId
    ? data.operations.quotations.filter((q) => q.clientId === lead.clientId)
    : [];
  const loans = lead.clientId
    ? data.finance.applications
        .filter((a) => a.clientId === lead.clientId)
        .map((a) => ({
          ...a,
          lenderName: lenderById.get(a.lenderId) || "",
        }))
    : [];

  const events = buildTimeline({
    stageChanges: changes,
    visits: data.visits
      .filter((v) => v.leadId === id)
      .map((v) => ({ scheduledAt: v.scheduledAt, status: v.status, note: v.note })),
    activities: data.activities
      .filter((a) => a.leadId === id)
      .map((a) => ({ createdAt: a.createdAt, kind: a.kind, body: a.body })),
    followups: leadFollowUps.map((f) => ({
      scheduledAt: f.scheduledAt,
      snoozedUntil: f.snoozedUntil,
      title: f.outcome ? `${f.title} (${f.outcome})` : f.title,
      status: f.status,
      kind: f.kind,
    })),
    quotations,
    loans,
  });

  const days = daysInStage(changes, normStage, lead.createdAt, Date.parse(data.now) || undefined);

  const scheduleInline = async () => {
    if (!scheduledAt) return;
    const r = await act("followup.schedule", {
      leadId: id,
      kind,
      title: title.trim() || `${kind} — ${lead.name}`,
      scheduledAt: new Date(scheduledAt).toISOString(),
      remindBeforeMins,
      note: note.trim(),
    });
    if (r.ok) {
      setTitle("");
      setScheduledAt("");
      setNote("");
    }
  };

  return (
    <div className="lead-timeline">
      {showStepper && (
        <StageStepper
          lead={lead}
          changes={changes}
          lostReason={extra?.lostReason}
          onSelectStage={onSelectStage}
        />
      )}

      <p className="muted" style={{ marginBottom: 10 }}>
        {normStage === "Cancelled"
          ? `Lost / cancelled${lead.lostReason || extra?.lostReason ? `: ${lead.lostReason || extra?.lostReason}` : ""}`
          : `${days} day${days === 1 ? "" : "s"} in ${stageLabel(normStage)}.`}
      </p>

      <div className="followup-box">
        <h3>
          <CalendarClock size={14} /> Schedule follow-up
        </h3>

        {openFollowUps.length > 0 && (
          <div className="timeline-open-followups grid gap-2 my-2">
            {openFollowUps.map((f) => {
              const alert = followupAlertState(f, nowDate);
              const effectiveIso =
                f.status === "Snoozed" && f.snoozedUntil
                  ? f.snoozedUntil
                  : f.scheduledAt;
              return (
                <div
                  key={f.id}
                  className={`timeline-fu-item alert-${alert} flex flex-col gap-2 rounded-lg border border-[#e2e8df] bg-[#fafcf9] p-2.5`}
                >
                  <div className="timeline-fu-info grid gap-1">
                    <div className="timeline-fu-head flex flex-wrap items-center gap-1.5 text-xs">
                      <span
                        className={`fu-alert-pill inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                          ALERT_CLASS[alert] || "bg-[#f0f2ef] text-[#58675c]"
                        }`}
                      >
                        {({
                          missed: "Missed",
                          overdue: "Overdue",
                          due_soon: "Due soon",
                          today: "Due today",
                          upcoming: "Scheduled",
                        } as Record<string, string>)[alert] || f.status}
                      </span>
                      <span className="soft-badge">{f.kind}</span>
                      <b>{f.title}</b>
                    </div>
                    <small className="inline-flex items-center gap-1 text-[11px] text-[#6b7f66]">
                      <Clock3 size={11} /> {dateLabel(effectiveIso)} ·{" "}
                      {timeLabel(effectiveIso)}
                      {f.snoozeCount > 0 && ` · Snoozed ${f.snoozeCount}×`}
                    </small>
                    {f.note && <p className="text-xs text-[#58675c]">{f.note}</p>}
                  </div>
                  <div className="timeline-fu-actions flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      className="btn primary mini-btn"
                      disabled={busy}
                      onClick={() => setCompleting(f)}
                    >
                      <Check size={12} /> Complete
                    </button>
                    <button
                      type="button"
                      className="btn secondary mini-btn"
                      disabled={busy}
                      onClick={() => {
                        const baseMs = Math.max(
                          Date.now(),
                          Date.parse(data.now) || 0,
                        );
                        void act("followup.snooze", {
                          id: f.id,
                          snoozedUntil: new Date(baseMs + DAY).toISOString(),
                          reason: "Snoozed +1 day",
                        });
                      }}
                    >
                      +1d
                    </button>
                    <button
                      type="button"
                      className="btn secondary mini-btn"
                      disabled={busy}
                      onClick={() => setSnoozing(f)}
                    >
                      Snooze
                    </button>
                    <button
                      type="button"
                      className="btn secondary mini-btn"
                      disabled={busy}
                      onClick={() => setCancelling(f)}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {!closedOrCancelled && (
          <div className="inline-followup-form grid gap-2 mt-2">
            <div className="form-grid">
              <label className="field">
                Kind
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
                  <option value="0">At time</option>
                  <option value="15">15 mins</option>
                  <option value="60">1 hour</option>
                  <option value="1440">1 day</option>
                </select>
              </label>
              <label className="field">
                Title
                <input
                  className="field-input"
                  placeholder={`${kind} — ${lead.name}`}
                  maxLength={180}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </label>
              <label className="field">
                Date & time
                <input
                  type="datetime-local"
                  aria-label="Follow-up date and time"
                  className="field-input"
                  value={scheduledAt}
                  onChange={(e) => setScheduledAt(e.target.value)}
                />
              </label>
            </div>
            <div className="inline-followup-note-row flex items-center gap-2">
              <input
                className="field-input flex-1 rounded-md border border-[#dbe2db] bg-white px-2.5 py-1.5 text-xs"
                aria-label="Follow-up note"
                placeholder="Note / agenda (optional)"
                maxLength={300}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
              <button
                type="button"
                className="btn primary mini-btn"
                disabled={busy || !scheduledAt}
                onClick={scheduleInline}
              >
                <Plus size={13} /> Schedule
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="profile-section-head">
        <h3>Unified buyer timeline</h3>
        <small>{events.length} events</small>
      </div>
      <ul className="timeline-feed">
        {events.map((e, i) => {
          const Icon = ICON[e.kind];
          return (
            <li key={`${e.kind}-${e.at}-${i}`} className={e.kind}>
              <span>
                <Icon size={13} />
              </span>
              <div>
                <b>{e.title}</b>
                <small>
                  {dateLabel(e.at)} · {timeLabel(e.at)}
                </small>
                {e.detail && <p>{e.detail}</p>}
              </div>
            </li>
          );
        })}
        {!events.length && <li className="muted">No activity yet.</li>}
      </ul>

      {completing && (
        <FollowupCompleteModal
          followUp={completing}
          leadName={lead.name}
          busy={busy}
          onClose={() => setCompleting(null)}
          onSubmit={async (payload) => {
            const r = await act("followup.complete", payload);
            if (r.ok) setCompleting(null);
          }}
        />
      )}
      {snoozing && (
        <FollowupSnoozeModal
          followUp={snoozing}
          leadName={lead.name}
          nowIso={data.now}
          busy={busy}
          onClose={() => setSnoozing(null)}
          onSubmit={async (payload) => {
            const r = await act("followup.snooze", payload);
            if (r.ok) setSnoozing(null);
          }}
        />
      )}
      {cancelling && (
        <FollowupCancelModal
          followUp={cancelling}
          leadName={lead.name}
          busy={busy}
          onClose={() => setCancelling(null)}
          onSubmit={async (payload) => {
            const r = await act("followup.cancel", payload);
            if (r.ok) setCancelling(null);
          }}
        />
      )}
    </div>
  );
}
