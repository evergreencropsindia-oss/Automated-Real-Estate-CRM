"use client";
import { useState } from "react";
import { CalendarClock, Check, Flag, MapPin, MessageSquare } from "lucide-react";
import { buildTimeline, daysInStage, followUpState, TIMELINE_STAGES } from "@/lib/deal-rules";
import { dateLabel, stageLabel, timeLabel } from "@/lib/model";
import { useCRM } from "./context";

const ICON = { stage: Flag, visit: MapPin, activity: MessageSquare, followup: CalendarClock };
export default function LeadTimeline({ id }: { id: number }) {
  const { data, act, busy } = useCRM();
  const lead = data.leads.find((l) => l.id === id);
  const [at, setAt] = useState(""), [note, setNote] = useState("");
  if (!lead) return null;
  const extra = data.operations.leadExtras[id];
  const changes = data.stageChanges.filter((s) => s.leadId === id);
  const cancelled = lead.stage === "Cancelled";
  const current = TIMELINE_STAGES.indexOf(lead.stage as never);
  const reachedAt = (stage: string) => changes.filter((c) => c.toStage === stage).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]?.createdAt;
  const events = buildTimeline({
    stageChanges: changes,
    visits: data.visits.filter((v) => v.leadId === id).map((v) => ({ scheduledAt: v.scheduledAt, status: v.status, note: v.note })),
    activities: data.activities.filter((a) => a.leadId === id).map((a) => ({ createdAt: a.createdAt, kind: a.kind, body: a.body })),
    followups: data.operations.tasks.filter((t) => t.clientId === lead.clientId && t.category === "Follow-up").map((t) => ({ dueAt: t.dueAt, title: t.title, status: t.status })),
  }).reverse();
  const fu = followUpState(extra?.nextFollowupAt);
  const days = daysInStage(changes, lead.stage, lead.createdAt);
  return (
    <div className="lead-timeline">
      <ol className="stage-stepper" aria-label="Buyer journey">
        {TIMELINE_STAGES.map((s, i) => {
          const state = cancelled ? (reachedAt(s) ? "done" : "todo") : i < current ? "done" : i === current ? "current" : "todo";
          return <li key={s} className={`step ${state}`} aria-current={state === "current" ? "step" : undefined}><span className="dot">{state === "done" ? <Check size={11} /> : i + 1}</span><b>{stageLabel(s)}</b><small>{reachedAt(s) ? dateLabel(reachedAt(s)!) : ""}</small></li>;
        })}
      </ol>
      {cancelled ? <p className="form-error">Lost / cancelled{extra?.lostReason ? `: ${extra.lostReason}` : ""}</p> : <p className="muted">{days} day{days === 1 ? "" : "s"} in {stageLabel(lead.stage)}.</p>}
      <div className="followup-box">
        <h3><CalendarClock size={14} /> Next follow-up</h3>
        <p className={fu === "overdue" ? "form-error" : "muted"}>{extra?.nextFollowupAt ? `${fu === "overdue" ? "Overdue · " : fu === "today" ? "Today · " : ""}${dateLabel(extra.nextFollowupAt)} ${timeLabel(extra.nextFollowupAt)}` : "None scheduled"}</p>
        {!cancelled && lead.stage !== "Deal closed" && (
          <div className="rera-controls">
            <input type="datetime-local" aria-label="Follow-up date and time" className="field-input" value={at} onChange={(e) => setAt(e.target.value)} />
            <input className="field-input" aria-label="Follow-up note" placeholder="What to discuss" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
            <button className="btn primary" disabled={busy || !at} onClick={async () => { const r = await act("followup.schedule", { leadId: id, dueAt: new Date(at).toISOString(), note }); if (r.ok) { setAt(""); setNote(""); } }}>Schedule</button>
          </div>
        )}
      </div>
      <ul className="timeline-feed">
        {events.map((e, i) => { const Icon = ICON[e.kind]; return <li key={i} className={e.kind}><span><Icon size={13} /></span><div><b>{e.title}</b><small>{dateLabel(e.at)} {timeLabel(e.at)}</small>{e.detail && <p>{e.detail}</p>}</div></li>; })}
        {!events.length && <li className="muted">No activity yet.</li>}
      </ul>
    </div>
  );
}
