"use client";
import { inr } from "@/lib/finance-model";
import {
  STAGES,
  dateLabel,
  matches,
  money,
  normalizeStage,
  relativeDay,
  stageLabel,
  timeLabel,
} from "@/lib/model";
import type { UnitStatus, UnitView } from "@/lib/units-model";
import {
  ArrowRight,
  ArrowUpRight,
  Award,
  BedDouble,
  Building2,
  CalendarDays,
  Check,
  ChevronDown,
  FileText,
  Heart,
  HeartOff,
  History,
  KeyRound,
  Lock,
  Mail,
  MapPin,
  Maximize,
  MessageCircle,
  PauseCircle,
  Pencil,
  Phone,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wallet,
} from "lucide-react";
import { useState } from "react";
import { useCRM } from "./context";
import LeadTimeline, { StageStepper } from "./LeadTimeline";
import { effectiveUnitPrice, unitStatusTone } from "./partners/UnitDialogs";
import { StageTransitionModal } from "./TimelineModals";
import { Avatar, Empty, Modal, Source } from "./ui";

export default function LeadProfile({ id }: { id: number }) {
  const { data, closeLead, open, act, busy } = useCRM();
  const lead = data.leads.find((l) => l.id === id);
  const [tab, setTab] = useState("Overview"),
    [mode, setMode] = useState("Note"),
    [body, setBody] = useState(""),
    [shift, setShift] = useState<string | null>(null),
    [confirmDelete, setConfirmDelete] = useState(false);
  if (!lead) return null;
  const owner = data.members.find((m) => m.id === lead.memberId);
  const found = matches(lead, data.properties);
  const history = data.activities.filter((a) => a.leadId === id);
  const booked = data.visits.filter(
    (v) => v.leadId === id && v.status === "Scheduled",
  );
  const changes = data.stageChanges.filter((s) => s.leadId === id);
  const extra = data.operations.leadExtras[id];
  const isChannelPartner = data.currentMember.role === "Channel Partner";
  const canSyncPrimary =
    !isChannelPartner &&
    (data.permissions.manageInventory || data.permissions.closeDeals);
  const canReverseSold =
    !isChannelPartner &&
    (data.permissions.manageCommission || data.currentMember.role === "Admin");
  const canMarkInterest =
    data.permissions.manageInventory ||
    data.permissions.closeDeals ||
    data.permissions.bookVisits ||
    data.permissions.viewAllClients;

  const isLeadInterested = (u: UnitView) =>
    (u.interestedBuyers ?? []).find(
      (ib) =>
        ib.leadId === lead.id ||
        (lead.clientId !== null && ib.clientId === lead.clientId),
    );

  const leadLinkedUnits = data.operations.units.filter(
    (u) =>
      Boolean(isLeadInterested(u)) ||
      u.buyerLeadId === lead.id ||
      (lead.clientId !== null && u.clientId === lead.clientId),
  );

  const syncLeadUnitStatus = (u: UnitView, status: UnitStatus) =>
    act("unit.syncStatus", {
      unitId: u.id,
      status,
      leadId: lead.id,
      clientId: lead.clientId ?? undefined,
      agreementValue:
        status === "Booked" || status === "Sold"
          ? u.agreementValue || effectiveUnitPrice(u) || undefined
          : undefined,
      reason:
        status === "Available"
          ? `Released for ${lead.name} from Lead profile`
          : undefined,
      expectedLockVersion: u.lockVersion,
    });

  const renderUnitSyncRow = (u: UnitView, showProperty = false) => {
    const interestEntry = isLeadInterested(u);
    const price = u.agreementValue || effectiveUnitPrice(u);
    const prop = showProperty
      ? data.properties.find((pr) => pr.id === u.propertyId)
      : undefined;
    const ownedByThisLead =
      u.buyerLeadId === lead.id ||
      (lead.clientId !== null && u.clientId === lead.clientId);
    const bookedOrSoldToOther =
      (u.status === "Booked" || u.status === "Sold") && !ownedByThisLead;
    return (
      <div className="lead-match-unit-row" key={u.id}>
        <div className="lead-match-unit-info">
          <div>
            <b>
              Unit {u.unitNo}
              {u.tower ? ` · ${u.tower}` : ""}
            </b>
            <small>
              {[
                prop ? prop.projectName || prop.name : "",
                u.floor ? `Floor ${u.floor}` : "",
                u.config,
                price ? inr(price) : "",
              ]
                .filter(Boolean)
                .join(" · ")}
            </small>
          </div>
          <div className="buyer-status-cell">
            <span className={`finance-status ${unitStatusTone(u.status)}`}>
              <i />
              {u.status}
            </span>
            {(u.interestedCount ?? 0) > 0 && (
              <span className="buyer-unit-tag interested">
                <Heart size={10} />
                Interested ({u.interestedCount})
              </span>
            )}
          </div>
        </div>
        <div className="lead-match-unit-actions">
          {canMarkInterest && (
            <button
              type="button"
              className={`btn ${interestEntry ? "secondary" : "primary"} mini-btn`}
              disabled={busy}
              onClick={() =>
                interestEntry
                  ? act("unit.interest.remove", {
                      unitId: u.id,
                      leadId: lead.id,
                      clientId: lead.clientId ?? undefined,
                      interestId: interestEntry.id,
                    })
                  : act("unit.interest.set", {
                      unitId: u.id,
                      leadId: lead.id,
                      clientId: lead.clientId ?? undefined,
                    })
              }
            >
              {interestEntry ? (
                <>
                  <HeartOff size={12} />
                  Remove Interest
                </>
              ) : (
                <>
                  <Heart size={12} />
                  Mark Interested
                </>
              )}
            </button>
          )}
          {canSyncPrimary ? (
            bookedOrSoldToOther ? (
              <span className="soft-badge">
                <Lock size={10} />
                {u.status === "Sold"
                  ? "Sold to another buyer"
                  : "Booked to another buyer"}
              </span>
            ) : (
              <>
                {u.status === "Available" && (
                  <button
                    type="button"
                    className="btn secondary mini-btn"
                    disabled={busy}
                    onClick={() => syncLeadUnitStatus(u, "On hold")}
                  >
                    <PauseCircle size={12} />
                    Hold
                  </button>
                )}
                {(u.status === "Available" || u.status === "On hold") && (
                  <button
                    type="button"
                    className="btn secondary mini-btn"
                    disabled={busy}
                    onClick={() => syncLeadUnitStatus(u, "Booked")}
                  >
                    <KeyRound size={12} />
                    Book
                  </button>
                )}
                {u.status !== "Sold" && (
                  <button
                    type="button"
                    className="btn secondary mini-btn"
                    disabled={busy}
                    onClick={() => syncLeadUnitStatus(u, "Sold")}
                  >
                    <Award size={12} />
                    Sold
                  </button>
                )}
                {(u.status === "On hold" ||
                  u.status === "Booked" ||
                  (u.status === "Sold" && canReverseSold)) && (
                  <button
                    type="button"
                    className="btn secondary mini-btn"
                    disabled={busy}
                    onClick={() => syncLeadUnitStatus(u, "Available")}
                  >
                    <RotateCcw size={12} />
                    Release
                  </button>
                )}
              </>
            )
          ) : (
            <span className="soft-badge">
              <ShieldCheck size={10} />
              Primary status: Master &amp; Admin
            </span>
          )}
        </div>
      </div>
    );
  };
  const save = async () => {
    if (!body.trim()) return;
    const result = await act(
      mode === "WhatsApp" ? "lead.message" : "lead.note",
      { id, body, kind: mode === "Call note" ? "call" : "note" },
    );
    if (result.ok) {
      setBody("");
      setTab("Activity");
    }
  };
  const composer = (
    <div className="note-composer">
      <div className="composer-heading">
        <FileText size={15} />
        <b>
          {mode === "WhatsApp"
            ? "WhatsApp message"
            : mode === "Call note"
              ? "Record a call note"
              : "Add a note"}
        </b>
      </div>
      <div className="composer-tabs">
        {["Note", "Call note", "WhatsApp"].map((s) => (
          <button
            key={s}
            className={mode === s ? "active" : ""}
            onClick={() => setMode(s)}
          >
            {s}
          </button>
        ))}
      </div>
      <textarea
        rows={3}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder={
          mode === "WhatsApp"
            ? `Write a message to ${lead.name.split(" ")[0]}...`
            : mode === "Call note"
              ? "Record the call outcome and next steps..."
              : "Write a note about this lead..."
        }
      />
      {mode === "WhatsApp" && (
        <small className="composer-hint">
          {lead.demo
            ? "Sample lead: this message is saved as a draft."
            : !data.connections.WhatsApp
              ? "WhatsApp is not connected. Your message will be saved as a draft."
              : "Messages outside the 24-hour session are saved as drafts unless an approved template is used."}
        </small>
      )}
      <div className="composer-save">
        <button
          className="btn primary mini-btn"
          disabled={!body.trim() || busy}
          onClick={save}
        >
          {mode === "WhatsApp" ? <Send size={13} /> : <Check size={13} />}{" "}
          {mode === "WhatsApp"
            ? lead.demo || !data.connections.WhatsApp
              ? "Save draft"
              : "Send message"
            : "Save note"}
        </button>
      </div>
    </div>
  );
  return (
    <Modal title="Lead profile" onClose={closeLead} className="lead-drawer">
      <div className="drawer-scroll">
        <section className="profile-identity">
          <div className="profile-idline">
            <Avatar name={lead.name} color={lead.color} size={60} />
            <div>
              <small>LEAD #{String(lead.id).padStart(4, "0")}</small>
              <h2>{lead.name}</h2>
              <Source source={lead.source} />
            </div>
          </div>
          <div className="profile-contacts">
            {lead.phone && (
              <a href={`tel:${lead.phone}`}>
                <Phone size={13} />
                {lead.phone}
              </a>
            )}
            {lead.email && (
              <a href={`mailto:${lead.email}`}>
                <Mail size={13} />
                {lead.email}
              </a>
            )}
          </div>
          <div className="profile-actions">
            {lead.phone && (
              <a
                href={`tel:${lead.phone}`}
                className="btn secondary"
                onClick={() => {
                  setTab("Activity");
                  setMode("Call note");
                }}
              >
                <Phone size={14} />
                Call lead
              </a>
            )}
            <button
              className="btn secondary"
              onClick={() => {
                setTab("Activity");
                setMode("WhatsApp");
              }}
            >
              <MessageCircle size={15} />
              WhatsApp
            </button>
            <button
              className="btn primary"
              onClick={() => open({ kind: "bookVisit", leadId: id })}
            >
              <CalendarDays size={14} />
              Book visit
            </button>
            {data.currentMember.role === "Admin" && (
              <button
                className="btn secondary danger-text"
                disabled={busy}
                onClick={() => setConfirmDelete(true)}
              >
                <Trash2 size={14} />
                Delete lead
              </button>
            )}
          </div>
          {confirmDelete && (
            <div className="confirm-box">
              <b>Delete {lead.name}?</b>
              <p>
                This permanently removes the lead, its scheduled visits, and activity timeline.
              </p>
              <button
                className="btn danger mini-btn"
                disabled={busy}
                onClick={async () => {
                  const r = await act("lead.delete", { id });
                  if (r.ok) closeLead();
                }}
              >
                Confirm delete
              </button>
              <button className="text-action" onClick={() => setConfirmDelete(false)}>
                Keep lead
              </button>
            </div>
          )}
        </section>
        <div className="profile-stepper-strip px-5 pb-3 border-b border-[#e4e8e5]">
          <StageStepper
            lead={lead}
            changes={changes}
            lostReason={extra?.lostReason}
            onSelectStage={(stage) => setShift(stage)}
          />
        </div>
        <div className="tabs drawer-tabs">
          {["Overview", "Timeline", "Matches", "Activity"].map((t) => (
            <button
              className={tab === t ? "active" : ""}
              key={t}
              onClick={() => setTab(t)}
            >
              {t}
              {t === "Matches" && <small>{found.length}</small>}
            </button>
          ))}
        </div>
        <div className="profile-content">
          {tab === "Overview" ? (
            <>
              <div className="profile-stage">
                <span>Pipeline stage</span>
                <label className="select-wrap">
                  <select
                    aria-label="Lead pipeline stage"
                    value={normalizeStage(lead.stage)}
                    onChange={(e) => setShift(e.target.value)}
                  >
                    {STAGES.map((s) => (
                      <option key={s} value={s}>
                        {stageLabel(s)}
                      </option>
                    ))}
                  </select>
                  <ChevronDown size={13} />
                </label>
              </div>
              <div className="profile-section-head">
                <h3>Property requirements</h3>
                <button
                  className="text-action"
                  onClick={() => open({ kind: "requirements", id })}
                >
                  <Pencil size={12} />
                  Edit
                </button>
              </div>
              <div className="requirements-grid">
                {[
                  { Icon: Wallet, n: "Maximum budget", v: money(lead.budget) },
                  {
                    Icon: MapPin,
                    n: "Preferred location",
                    v: lead.location || "Not specified",
                  },
                  {
                    Icon: BedDouble,
                    n: "Bedrooms",
                    v: lead.beds ? `${lead.beds} BHK` : "Any",
                  },
                  {
                    Icon: Maximize,
                    n: "Minimum area",
                    v: lead.area
                      ? `${lead.area.toLocaleString()} sq ft`
                      : "Any",
                  },
                ].map(({ Icon, n, v }) => (
                  <div key={n}>
                    <small>
                      <Icon size={13} />
                      {n}
                    </small>
                    <b>{v}</b>
                  </div>
                ))}
              </div>
              <button
                className="match-callout"
                onClick={() => setTab("Matches")}
              >
                <span>
                  <Sparkles size={17} />
                  {found.length} matching{" "}
                  {found.length === 1 ? "property" : "properties"}
                </span>
                <ArrowRight size={15} />
              </button>
              {lead.clientId &&
                (() => {
                  const master = data.clients.find(
                    (c) => c.id === lead.clientId,
                  );
                  return master ? (
                    <button
                      className="master-client-callout"
                      onClick={() => open({ kind: "client", id: master.id })}
                    >
                      <Avatar
                        name={master.name}
                        color={master.color}
                        size={30}
                      />
                      <span>
                        <small>MASTER CLIENT</small>
                        <b>{master.name}</b>
                      </span>
                      <span className="soft-badge">{master.clientType}</span>
                      <ArrowUpRight size={14} />
                    </button>
                  ) : null;
                })()}
              <div className="profile-meta">
                <div>
                  <span>Assigned advisor</span>
                  <b>
                    <Avatar
                      name={owner?.name || "Team"}
                      color={owner?.color}
                      size={21}
                    />
                    {owner?.name}
                  </b>
                </div>
                <div>
                  <span>Lead created</span>
                  <b>{dateLabel(lead.createdAt)}</b>
                </div>
                <div>
                  <span>WhatsApp consent</span>
                  <b className={lead.consent ? "text-green" : ""}>
                    {lead.consent ? "Opted in" : "Not provided"}
                  </b>
                </div>
              </div>
              {booked.map((v) => (
                <button
                  key={v.id}
                  className="booked-callout"
                  onClick={() => open({ kind: "visitDetail", id: v.id })}
                >
                  <CalendarDays size={17} />
                  <span>
                    <b>
                      {data.properties.find((p) => p.id === v.propertyId)?.name}
                    </b>
                    <small>
                      {relativeDay(v.scheduledAt, new Date(data.now))} ·{" "}
                      {timeLabel(v.scheduledAt)}
                    </small>
                  </span>
                  <ArrowUpRight size={14} />
                </button>
              ))}
              {composer}
            </>
          ) : tab === "Timeline" ? (
            <LeadTimeline
              id={id}
              showStepper={false}
              onSelectStage={(stage) => setShift(stage)}
            />
          ) : tab === "Matches" ? (
            <>
              {leadLinkedUnits.length > 0 && (
                <div className="lead-linked-units-box">
                  <div className="profile-section-head">
                    <div>
                      <h3>Linked &amp; interested units</h3>
                      <p>Live interest and booking state synced with Unit Inventory.</p>
                    </div>
                    <small>{leadLinkedUnits.length}</small>
                  </div>
                  <div className="lead-match-units">
                    {leadLinkedUnits.map((u) => renderUnitSyncRow(u, true))}
                  </div>
                </div>
              )}
              <div className="profile-section-head">
                <div>
                  <h3>Matched inventory</h3>
                  <p>Available homes and units within this lead’s requirements.</p>
                </div>
                <button
                  className="icon-btn outlined"
                  aria-label="Edit matching requirements"
                  onClick={() => open({ kind: "requirements", id })}
                >
                  <Pencil size={14} />
                </button>
              </div>
              {found.map((p) => {
                const propUnits = data.operations.units.filter(
                  (u) => u.propertyId === p.id,
                );
                return (
                  <div className="match-card" key={p.id}>
                    <button
                      className="match-main"
                      onClick={() =>
                        open({ kind: "property", id: p.id, leadId: id })
                      }
                    >
                      <img src={p.image} alt={p.name} />
                      <span>
                        <b>{p.name}</b>
                        <small>
                          {p.location} · {p.beds} BHK
                        </small>
                        <strong>{money(p.price)}</strong>
                      </span>
                    </button>
                    <div className="match-actions">
                      <button
                        className="btn secondary mini-btn"
                        disabled={busy}
                        onClick={() =>
                          act("lead.share", { id, propertyId: p.id })
                        }
                      >
                        <MessageCircle size={13} />
                        Share match
                      </button>
                      <button
                        className="btn secondary mini-btn"
                        onClick={() =>
                          open({
                            kind: "bookVisit",
                            leadId: id,
                            propertyId: p.id,
                          })
                        }
                      >
                        <CalendarDays size={13} />
                        Book visit
                      </button>
                    </div>
                    {propUnits.length > 0 && (
                      <div className="lead-match-units">
                        {propUnits.slice(0, 6).map((u) => renderUnitSyncRow(u))}
                      </div>
                    )}
                  </div>
                );
              })}
              {!found.length && (
                <Empty icon={Building2} title="No exact matches yet">
                  Edit the budget or location to explore more homes in your
                  inventory.
                </Empty>
              )}
            </>
          ) : (
            <>
              {composer}
              <div className="profile-section-head">
                <h3>Activity timeline</h3>
                <small>{history.length} events</small>
              </div>
              <div className="timeline">
                {history.map((a) => {
                  const Icon =
                    a.kind === "call"
                      ? Phone
                      : a.kind === "note"
                        ? FileText
                        : a.kind === "event"
                          ? History
                          : MessageCircle;
                  const label =
                    a.kind === "note"
                      ? "Advisor note"
                      : a.kind === "call"
                        ? "Call note"
                        : a.kind === "inbound"
                          ? "Incoming reply"
                          : a.kind === "followup"
                            ? "Follow-up"
                            : a.kind === "outbound"
                              ? "WhatsApp message"
                              : "Workspace activity";
                  return (
                    <div className="timeline-item" key={a.id}>
                      <span
                        className={`timeline-icon ${a.kind === "inbound" || a.kind === "outbound" ? "mint" : a.kind === "call" ? "lilac" : "neutral"}`}
                      >
                        <Icon size={14} />
                      </span>
                      <div>
                        <div className="timeline-title">
                          <b>{label}</b>
                          {!["Recorded", "Received"].includes(a.status) && (
                            <small className="status-pill">{a.status}</small>
                          )}
                        </div>
                        <p>{a.body}</p>
                        <small>
                          {relativeDay(a.createdAt, new Date(data.now))} at{" "}
                          {timeLabel(a.createdAt)}
                        </small>
                      </div>
                    </div>
                  );
                })}
                {!history.length && (
                  <Empty icon={History} title="A fresh conversation">
                    Calls, notes, and messages will appear here.
                  </Empty>
                )}
              </div>
            </>
          )}{" "}
        </div>
      </div>
      {shift && (
        <StageTransitionModal
          lead={lead}
          targetStage={shift}
          properties={data.properties}
          units={data.operations.units}
          busy={busy}
          onClose={() => setShift(null)}
          onSubmit={async (payload) => {
            const r = await act("lead.stage", { id, ...payload });
            if (r.ok) setShift(null);
          }}
        />
      )}
    </Modal>
  );
}
