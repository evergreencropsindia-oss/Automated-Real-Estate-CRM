"use client";
import { roleLabel } from "@/lib/permissions";
import { inr } from "@/lib/finance-model";
import { dateLabel, money, relativeDay } from "@/lib/model";
import type { UnitStatus, UnitView } from "@/lib/units-model";
import {
  ArrowUpRight,
  Award,
  BadgeCheck,
  BriefcaseBusiness,
  Building2,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleUserRound,
  Compass,
  FileSpreadsheet,
  Filter,
  Heart,
  HeartOff,
  KeyRound,
  Landmark,
  Lock,
  Mail,
  MapPin,
  PauseCircle,
  Phone,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
  UserRoundPlus,
  UsersRound,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import BuyerUnitExplorer from "./clients/BuyerUnitExplorer";
import { useCRM } from "./context";
import { effectiveUnitPrice, unitStatusTone } from "./partners/UnitDialogs";
import { Avatar, Empty, Modal, Select, Source, Stage } from "./ui";
import { Heading, SearchBox } from "./WorkPages";

const TYPES = ["All types", "Buyer", "Investor", "Tenant", "Seller"];
const STATUSES = ["All statuses", "Active", "Nurturing", "Archived"];
const EXPLORER_BUYER_STORAGE_KEY = "estateflow:explorerBuyerId";
const EXPLORER_BUYER_EVENT = "estateflow:select-buyer";

export default function ClientsPage() {
  const { data, open, notify, act, busy } = useCRM();
  const [workspaceTab, setWorkspaceTab] = useState<"explorer" | "directory">(
    "explorer",
  );
  const [explorerBuyerId, setExplorerBuyerId] = useState<number | null>(null);
  const [q, setQ] = useState("");
  const [tab, setTab] = useState("All clients");
  const [type, setType] = useState("All types");
  const [status, setStatus] = useState("All statuses");
  const [owner, setOwner] = useState("All advisors");
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<number[]>([]);
  const [assignTo, setAssignTo] = useState("");

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(EXPLORER_BUYER_STORAGE_KEY);
      if (saved) {
        sessionStorage.removeItem(EXPLORER_BUYER_STORAGE_KEY);
        const parsed = Number(saved);
        if (Number.isInteger(parsed) && parsed > 0) {
          queueMicrotask(() => {
            setExplorerBuyerId(parsed);
            setWorkspaceTab("explorer");
          });
        }
      }
    } catch {
      /* Ignore storage access issues in restricted contexts. */
    }
    const onSelectBuyer = (e: Event) => {
      const detail = (e as CustomEvent<{ clientId?: number }>).detail;
      const cid = Number(detail?.clientId);
      if (Number.isInteger(cid) && cid > 0) {
        try {
          sessionStorage.removeItem(EXPLORER_BUYER_STORAGE_KEY);
        } catch {
          /* ignore */
        }
        setExplorerBuyerId(cid);
        setWorkspaceTab("explorer");
      }
    };
    window.addEventListener(EXPLORER_BUYER_EVENT, onSelectBuyer);
    return () => window.removeEventListener(EXPLORER_BUYER_EVENT, onSelectBuyer);
  }, []);

  const perms = data.permissions;
  const unassigned = data.clients.filter((c) => !c.ownerId).length;
  const mine = data.clients.filter(
    (c) => c.ownerId === data.currentMember.id,
  ).length;
  const buyers = data.clients.filter(
    (c) => c.clientType === "Buyer" && c.status === "Active",
  ).length;
  const unitsWithInterest = data.operations.units.filter(
    (u) => (u.interestedCount ?? 0) > 0,
  ).length;
  const bookedSoldUnits = data.operations.units.filter(
    (u) => u.status === "Booked" || u.status === "Sold",
  ).length;

  const rows = useMemo(
    () =>
      data.clients.filter((c) => {
        if (tab === "Unassigned" && c.ownerId) return false;
        if (tab === "My clients" && c.ownerId !== data.currentMember.id)
          return false;
        if (tab === "Active" && c.status !== "Active") return false;
        if (type !== "All types" && c.clientType !== type) return false;
        if (status !== "All statuses" && c.status !== status) return false;
        if (
          owner !== "All advisors" &&
          String(c.ownerId ?? "Unassigned") !== owner
        )
          return false;
        return `${c.name} ${c.email} ${c.phone} ${c.company} ${c.location} ${c.tags}`
          .toLowerCase()
          .includes(q.toLowerCase());
      }),
    [data.clients, data.currentMember.id, tab, type, status, owner, q],
  );
  const pageSize = 10;
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const safe = Math.min(page, pages - 1);
  const shown = rows.slice(safe * pageSize, (safe + 1) * pageSize);
  const allShownSelected =
    shown.length > 0 && shown.every((c) => selected.includes(c.id));

  const exportClients = async () => {
    const res = await fetch("/api/export?type=clients");
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      notify(j.error || "Export is not available for your role.");
      return;
    }
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a");
    a.href = url;
    a.download = "estateflow-clients.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify(`${rows.length} visible clients exported`);
  };

  return (
    <div className="page-enter">
      <Heading
        title="Buyer clients"
        description="Property-first buyer matching, live unit interest & status synchronization, and your complete buyer directory."
      >
        {perms.exportData && (
          <button className="btn secondary" onClick={exportClients}>
            <FileSpreadsheet size={15} />
            Export Excel
          </button>
        )}
        <button
          className="btn primary"
          onClick={() => open({ kind: "addClient" })}
        >
          <UserRoundPlus size={16} />
          Add buyer
        </button>
      </Heading>

      <div className="client-kpis buyer-kpis">
        {[
          {
            label: "Accessible buyers",
            value: data.clients.length,
            hint: perms.viewAllClients
              ? "All client relationships"
              : "Assigned to you",
            Icon: UsersRound,
            tint: "mint",
          },
          {
            label: "Active buyers",
            value: buyers,
            hint: "Ready for unit matching",
            Icon: Sparkles,
            tint: "lilac",
          },
          {
            label: "Units with interest",
            value: unitsWithInterest,
            hint: "Live buyer shortlist sync",
            Icon: Heart,
            tint: "sky",
          },
          {
            label: "Booked / Sold units",
            value: bookedSoldUnits,
            hint: "Synced with Unit Inventory",
            Icon: KeyRound,
            tint: "mint",
          },
          perms.assignClients || perms.viewAllClients
            ? {
                label: "Unassigned queue",
                value: unassigned,
                hint: perms.assignClients
                  ? "Assign from directory or bar"
                  : "Pending advisor owner",
                Icon: CircleUserRound,
                tint: "apricot",
              }
            : {
                label: "Assigned to me",
                value: mine,
                hint: "Your personal portfolio",
                Icon: UserCheck,
                tint: "apricot",
              },
        ].map(({ label, value, hint, Icon, tint }) => (
          <div className="panel client-kpi" key={label}>
            <span className={`large-icon ${tint}`}>
              <Icon size={19} />
            </span>
            <span>
              <small>{label}</small>
              <b>{value}</b>
              <em>{hint}</em>
            </span>
          </div>
        ))}
      </div>

      <div
        className="workspace-mode-tabs"
        role="tablist"
        aria-label="Buyer client workspace views"
      >
        <button
          type="button"
          role="tab"
          aria-selected={workspaceTab === "explorer"}
          className={workspaceTab === "explorer" ? "active" : ""}
          onClick={() => setWorkspaceTab("explorer")}
        >
          <Compass size={14} />
          Property &amp; Unit Matching
          <small>{data.properties.length}</small>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={workspaceTab === "directory"}
          className={workspaceTab === "directory" ? "active" : ""}
          onClick={() => setWorkspaceTab("directory")}
        >
          <UsersRound size={14} />
          Buyer Directory
          <small>{data.clients.length}</small>
        </button>
      </div>

      {workspaceTab === "explorer" ? (
        <BuyerUnitExplorer
          selectedBuyerId={explorerBuyerId}
          onSelectBuyerId={setExplorerBuyerId}
        />
      ) : (
        <section className="panel">
          <div className="tabs">
            {[
              ["All clients", data.clients.length],
              ["My clients", mine],
              ["Unassigned", unassigned],
              [
                "Active",
                data.clients.filter((c) => c.status === "Active").length,
              ],
            ].map(([label, n]) => (
              <button
                key={String(label)}
                className={tab === label ? "active" : ""}
                onClick={() => {
                  setTab(String(label));
                  setPage(0);
                }}
              >
                {label}
                <small>{Number(n)}</small>
              </button>
            ))}
          </div>
          <div className="table-toolbar">
            <SearchBox
              value={q}
              onChange={(v) => {
                setQ(v);
                setPage(0);
              }}
              placeholder="Search clients, tags, or neighborhoods..."
            />
            <div className="filter-group">
              <Select
                label="Client type"
                value={type}
                onChange={(v) => {
                  setType(v);
                  setPage(0);
                }}
                values={TYPES}
              />
              <Select
                label="Client status"
                value={status}
                onChange={(v) => {
                  setStatus(v);
                  setPage(0);
                }}
                values={STATUSES}
              />
              {perms.viewAllClients && (
                <label className="select-wrap">
                  <select
                    aria-label="Client owner"
                    value={owner}
                    onChange={(e) => {
                      setOwner(e.target.value);
                      setPage(0);
                    }}
                  >
                    <option>All advisors</option>
                    <option value="Unassigned">Unassigned</option>
                    {data.members.map((m) => (
                      <option key={m.id} value={String(m.id)}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                  <ChevronDown size={13} />
                </label>
              )}
            </div>
          </div>
          {perms.assignClients && selected.length > 0 && (
            <div className="bulk-bar">
              <span>
                <Check size={14} />
                {selected.length} selected
              </span>
              <select
                aria-label="Assign selected clients to"
                value={assignTo}
                onChange={(e) => setAssignTo(e.target.value)}
              >
                <option value="">Unassigned queue</option>
                {data.members
                  .filter((m) => m.active)
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} · {roleLabel(m.role)}
                    </option>
                  ))}
              </select>
              <button
                className="btn primary mini-btn"
                disabled={busy}
                onClick={async () => {
                  const res = await act("client.bulkAssign", {
                    ids: selected,
                    ownerId: assignTo ? Number(assignTo) : null,
                  });
                  if (res.ok) {
                    setSelected([]);
                    setAssignTo("");
                  }
                }}
              >
                <UserCheck size={13} />
                Assign {selected.length}
              </button>
              <button className="text-action" onClick={() => setSelected([])}>
                Clear
              </button>
            </div>
          )}
          <div className="table-scroll">
            <table className="data-table client-table">
              <thead>
                <tr>
                  {perms.assignClients && (
                    <th className="check-cell">
                      <input
                        type="checkbox"
                        aria-label="Select all visible clients"
                        checked={allShownSelected}
                        onChange={(e) =>
                          setSelected(
                            e.target.checked
                              ? [
                                  ...new Set([
                                    ...selected,
                                    ...shown.map((c) => c.id),
                                  ]),
                                ]
                              : selected.filter(
                                  (id) => !shown.some((c) => c.id === id),
                                ),
                          )
                        }
                      />
                    </th>
                  )}
                  <th>Client</th>
                  <th>Requirement</th>
                  <th>Owner</th>
                  <th>Status</th>
                  <th>Engagement</th>
                  <th>Updated</th>
                  <th aria-label="Open" />
                </tr>
              </thead>
              <tbody>
                {shown.map((c) => {
                  const ownerRecord = data.members.find(
                    (m) => m.id === c.ownerId,
                  );
                  const linked = data.leads.filter(
                    (l) => l.clientId === c.id,
                  ).length;
                  return (
                    <tr
                      key={c.id}
                      className="clickable"
                      onClick={() => open({ kind: "client", id: c.id })}
                      tabIndex={0}
                      onKeyDown={(e) =>
                        e.key === "Enter" && open({ kind: "client", id: c.id })
                      }
                    >
                      {perms.assignClients && (
                        <td
                          className="check-cell"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="checkbox"
                            aria-label={`Select ${c.name}`}
                            checked={selected.includes(c.id)}
                            onChange={(e) =>
                              setSelected(
                                e.target.checked
                                  ? [...selected, c.id]
                                  : selected.filter((id) => id !== c.id),
                              )
                            }
                          />
                        </td>
                      )}
                      <td>
                        <div className="person-cell">
                          <Avatar name={c.name} color={c.color} />
                          <span>
                            <b>
                              {c.name}
                              {c.consent && (
                                <i
                                  className="consent-dot"
                                  title="WhatsApp opted in"
                                />
                              )}
                              {c.homeLoan && (
                                <span
                                  className="client-loan-tag"
                                  title="Home-loan assistance requested"
                                >
                                  <Landmark size={10} />
                                </span>
                              )}
                            </b>
                            <small>
                              {c.clientType} ·{" "}
                              {linked
                                ? `${linked} enquir${linked === 1 ? "y" : "ies"}`
                                : c.company || c.email || c.phone}
                            </small>
                          </span>
                        </div>
                      </td>
                      <td>
                        <span className="requirement-cell">
                          <b>{money(c.budget)}</b>
                          <small>
                            {c.location || "Area pending"} ·{" "}
                            {c.beds ? `${c.beds} BHK` : "Any size"}
                          </small>
                        </span>
                      </td>
                      <td onClick={(e) => e.stopPropagation()}>
                        {perms.assignClients ? (
                          <select
                            className="inline-select"
                            aria-label={`Assign ${c.name}`}
                            value={String(c.ownerId ?? "")}
                            onChange={async (e) => {
                              const payload = e.target.value
                                ? Number(e.target.value)
                                : null;
                              await act("client.assign", {
                                id: c.id,
                                ownerId: payload,
                              });
                            }}
                          >
                            <option value="">Unassigned</option>
                            {data.members
                              .filter((m) => m.active)
                              .map((m) => (
                                <option key={m.id} value={m.id}>
                                  {m.name}
                                </option>
                              ))}
                          </select>
                        ) : (
                          <span className="owner-chip">
                            {ownerRecord ? (
                              <>
                                <Avatar
                                  name={ownerRecord.name}
                                  color={ownerRecord.color}
                                  size={22}
                                />
                                {ownerRecord.name.split(" ")[0]}
                              </>
                            ) : (
                              "Unassigned"
                            )}
                          </span>
                        )}
                      </td>
                      <td>
                        <span
                          className={`stage ${c.status === "Active" ? "deal-closed" : c.status === "Nurturing" ? "site-visit" : "new"}`}
                        >
                          <i />
                          {c.status}
                        </span>
                      </td>
                      <td>
                        <div className="score-cell">
                          <div>
                            <i style={{ width: `${c.score}%` }} />
                          </div>
                          <small>{c.score}</small>
                        </div>
                      </td>
                      <td className="muted nowrap">
                        {relativeDay(c.updatedAt, new Date(data.now))}
                      </td>
                      <td>
                        <ArrowUpRight className="row-arrow" size={14} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {!rows.length && (
            <Empty icon={UsersRound} title="No clients in this view">
              Adjust the filters or add a buyer client.
            </Empty>
          )}
          <div className="pagination">
            <span>
              Showing{" "}
              <b>
                {rows.length ? safe * pageSize + 1 : 0}–
                {Math.min((safe + 1) * pageSize, rows.length)}
              </b>{" "}
              of {rows.length} clients
            </span>
            <div>
              <button
                className="icon-btn outlined"
                disabled={safe === 0}
                aria-label="Previous page"
                onClick={() => setPage(safe - 1)}
              >
                <ChevronLeft size={15} />
              </button>
              <span>
                {safe + 1} / {pages}
              </span>
              <button
                className="icon-btn outlined"
                disabled={safe >= pages - 1}
                aria-label="Next page"
                onClick={() => setPage(safe + 1)}
              >
                <ChevronRight size={15} />
              </button>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}

export function ClientProfile({ id }: { id: number }) {
  const { data, close, open, openLead, go, act, busy } = useCRM();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const client = data.clients.find((c) => c.id === id);
  if (!client) return null;

  const owner = data.members.find((m) => m.id === client.ownerId);
  const linked = data.leads.filter((l) => l.clientId === client.id);
  const linkedLeadIds = new Set(linked.map((l) => l.id));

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

  const linkedUnits = data.operations.units.filter((u) => {
    const hasInterest = (u.interestedBuyers ?? []).some(
      (ib) =>
        ib.clientId === client.id ||
        (ib.leadId !== null && linkedLeadIds.has(ib.leadId)),
    );
    const hasPrimary =
      u.clientId === client.id ||
      (u.buyerLeadId !== null && linkedLeadIds.has(u.buyerLeadId));
    return hasInterest || hasPrimary;
  });

  const shortlist = data.properties
    .filter(
      (p) =>
        p.available &&
        (!client.budget || p.price <= client.budget) &&
        (!client.location ||
          `${p.location} ${p.city}`
            .toLowerCase()
            .includes(client.location.toLowerCase())) &&
        (!client.beds || p.beds === client.beds) &&
        (!client.area || p.area >= client.area),
    )
    .slice(0, 3);
  const tags = client.tags
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);

  const openInExplorer = () => {
    try {
      sessionStorage.setItem(EXPLORER_BUYER_STORAGE_KEY, String(client.id));
    } catch {
      /* ignore */
    }
    window.dispatchEvent(
      new CustomEvent(EXPLORER_BUYER_EVENT, { detail: { clientId: client.id } }),
    );
    close();
    go("Clients");
  };

  const syncLinkedUnitStatus = async (u: UnitView, status: UnitStatus) => {
    await act("unit.syncStatus", {
      unitId: u.id,
      status,
      clientId: client.id,
      agreementValue:
        status === "Booked" || status === "Sold"
          ? u.agreementValue || effectiveUnitPrice(u) || undefined
          : undefined,
      reason:
        status === "Available"
          ? `Released for ${client.name} from Buyer profile`
          : undefined,
      expectedLockVersion: u.lockVersion,
    });
  };

  return (
    <Modal title="Buyer client" onClose={close} className="lead-drawer">
      <div className="drawer-scroll">
        <section className="profile-identity client-identity">
          <div className="profile-idline">
            <Avatar name={client.name} color={client.color} size={60} />
            <div>
              <small>
                CLIENT #{String(client.id).padStart(4, "0")} ·{" "}
                {client.source.toUpperCase()}
              </small>
              <h2>{client.name}</h2>
              <div className="badge-row">
                <span className="soft-badge">{client.clientType}</span>
                <span
                  className={`soft-badge ${client.status === "Active" ? "green" : ""}`}
                >
                  {client.status}
                </span>
                {client.consent && (
                  <span className="soft-badge green">
                    <BadgeCheck size={11} />
                    WhatsApp opted in
                  </span>
                )}
              </div>
            </div>
          </div>
          <div className="profile-contacts">
            {client.phone && (
              <a href={`tel:${client.phone}`}>
                <Phone size={13} />
                {client.phone}
              </a>
            )}
            {client.email && (
              <a href={`mailto:${client.email}`}>
                <Mail size={13} />
                {client.email}
              </a>
            )}
            {client.company && (
              <span>
                <BriefcaseBusiness size={13} />
                {client.company}
              </span>
            )}
          </div>
          <div className="profile-actions">
            <button
              className="btn secondary"
              onClick={() => open({ kind: "clientEdit", id: client.id })}
            >
              Edit details
            </button>
            <button
              className="btn primary"
              disabled={busy}
              onClick={async () => {
                const r = await act("client.lead", { id: client.id });
                if (r.ok && r.id) openLead(r.id);
              }}
            >
              <Sparkles size={14} />
              Open enquiry
            </button>
            {data.currentMember.role === "Admin" && (
              <button
                className="btn secondary danger-text"
                disabled={busy}
                onClick={() => setConfirmDelete(true)}
              >
                <Trash2 size={14} />
                Delete client
              </button>
            )}
          </div>
          <button
            type="button"
            className="btn secondary full"
            style={{ marginTop: 8 }}
            onClick={openInExplorer}
          >
            <Compass size={14} />
            Open in Property Explorer
          </button>
          {confirmDelete && (
            <div className="confirm-box">
              <b>Delete {client.name}?</b>
              <p>
                This permanently removes the client, their loan profile, and
                vault documents. Linked enquiries will remain unlinked.
              </p>
              <button
                className="btn danger mini-btn"
                disabled={busy}
                onClick={async () => {
                  const r = await act("client.delete", { id: client.id });
                  if (r.ok) close();
                }}
              >
                Confirm delete
              </button>
              <button
                className="text-action"
                onClick={() => setConfirmDelete(false)}
              >
                Keep client
              </button>
            </div>
          )}
        </section>
        <div className="profile-content">
          {data.permissions.viewLoans && data.permissions.viewFinancials && (
            <button
              className="client-finance-callout"
              onClick={() =>
                open({
                  kind: client.homeLoan ? "loanCase" : "loanIntake",
                  clientId: client.id,
                })
              }
            >
              <span className="large-icon mint">
                <Landmark size={20} />
              </span>
              <span>
                <b>
                  {client.homeLoan
                    ? "Home-loan assistance is active"
                    : "Help this client finance their home"}
                </b>
                <small>
                  {client.homeLoan
                    ? "View lender matches, documents and applications"
                    : "Record loan requirements and find matching lenders"}
                </small>
              </span>
              <ArrowUpRight size={15} />
            </button>
          )}
          <div className="client-owner-card">
            <div>
              <small>Relationship owner</small>
              <b>
                {owner ? (
                  <>
                    <Avatar name={owner.name} color={owner.color} size={22} />
                    {owner.name}
                  </>
                ) : (
                  "Unassigned"
                )}
              </b>
            </div>
            {data.permissions.assignClients && (
              <select
                aria-label="Reassign client"
                className="inline-select"
                value={String(client.ownerId ?? "")}
                onChange={(e) =>
                  act("client.assign", {
                    id: client.id,
                    ownerId: e.target.value ? Number(e.target.value) : null,
                  })
                }
              >
                <option value="">Unassigned</option>
                {data.members
                  .filter((m) => m.active)
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
              </select>
            )}
          </div>
          <div className="client-score-row">
            <div
              className="score-orb"
              style={{ "--score": `${client.score}` } as React.CSSProperties}
            >
              <span>{client.score}</span>
            </div>
            <div>
              <b>Engagement score</b>
              <p>Based on requirement completeness, consent, and activity.</p>
              <small>
                Last updated {relativeDay(client.updatedAt, new Date(data.now))}
              </small>
            </div>
          </div>

          {/* Linked Units & Live Status Sync */}
          <div className="profile-section-head">
            <h3>Linked units &amp; interest</h3>
            <small>{linkedUnits.length} units</small>
          </div>
          {linkedUnits.length > 0 ? (
            <div className="client-linked-units">
              {linkedUnits.map((u) => {
                const prop = data.properties.find(
                  (p) => p.id === u.propertyId,
                );
                const interestEntry = (u.interestedBuyers ?? []).find(
                  (ib) =>
                    ib.clientId === client.id ||
                    (ib.leadId !== null && linkedLeadIds.has(ib.leadId)),
                );
                const price = u.agreementValue || effectiveUnitPrice(u);
                const ownedByThisClient =
                  u.clientId === client.id ||
                  (u.buyerLeadId !== null && linkedLeadIds.has(u.buyerLeadId));
                const bookedOrSoldToOther =
                  (u.status === "Booked" || u.status === "Sold") &&
                  !ownedByThisClient;
                return (
                  <div key={u.id} className="client-linked-unit-card">
                    <div className="client-linked-unit-top">
                      <div>
                        <b>
                          Unit {u.unitNo}
                          {u.tower ? ` · Tower ${u.tower}` : ""}
                        </b>
                        <small>
                          {prop?.projectName || prop?.name || u.projectName}
                          {u.floor ? ` · Floor ${u.floor}` : ""}
                          {price ? ` · ${inr(price)}` : ""}
                        </small>
                      </div>
                      <div className="buyer-status-cell">
                        <span
                          className={`finance-status ${unitStatusTone(u.status)}`}
                        >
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

                    <div className="client-linked-unit-actions">
                      {canMarkInterest && (
                        <button
                          type="button"
                          className="btn secondary mini-btn"
                          disabled={busy}
                          onClick={() =>
                            interestEntry
                              ? act("unit.interest.remove", {
                                  unitId: u.id,
                                  clientId: client.id,
                                  interestId: interestEntry.id,
                                })
                              : act("unit.interest.set", {
                                  unitId: u.id,
                                  clientId: client.id,
                                })
                          }
                        >
                          {interestEntry ? (
                            <>
                              <HeartOff size={12} />
                              Remove interest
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
                            <Lock size={11} />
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
                                onClick={() =>
                                  syncLinkedUnitStatus(u, "On hold")
                                }
                              >
                                <PauseCircle size={12} />
                                On hold
                              </button>
                            )}
                            {(u.status === "Available" ||
                              u.status === "On hold") && (
                              <button
                                type="button"
                                className="btn primary mini-btn"
                                disabled={busy}
                                onClick={() =>
                                  syncLinkedUnitStatus(u, "Booked")
                                }
                              >
                                <KeyRound size={12} />
                                Book
                              </button>
                            )}
                            {u.status !== "Sold" && (
                              <button
                                type="button"
                                className="btn primary mini-btn"
                                disabled={busy}
                                onClick={() => syncLinkedUnitStatus(u, "Sold")}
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
                                onClick={() =>
                                  syncLinkedUnitStatus(u, "Available")
                                }
                              >
                                <RotateCcw size={12} />
                                Available
                              </button>
                            )}
                          </>
                        )
                      ) : (
                        <span className="soft-badge">
                          <ShieldCheck size={11} />
                          Primary status: Master &amp; Admin only
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="empty-inline">
              No units linked yet.{" "}
              <button
                type="button"
                className="text-action"
                onClick={openInExplorer}
              >
                Explore properties &amp; units →
              </button>
            </div>
          )}

          <div className="profile-section-head">
            <h3>Buying requirements</h3>
            <button
              className="text-action"
              onClick={() => open({ kind: "clientEdit", id: client.id })}
            >
              Edit
            </button>
          </div>
          <div className="requirements-grid">
            <div>
              <small>
                <Building2 size={13} />
                Budget
              </small>
              <b>{money(client.budget)}</b>
            </div>
            <div>
              <small>
                <MapPin size={13} />
                Preferred area
              </small>
              <b>{client.location || "Not set"}</b>
            </div>
            <div>
              <small>
                <UsersRound size={13} />
                Configuration
              </small>
              <b>{client.beds ? `${client.beds} BHK` : "Any"}</b>
            </div>
            <div>
              <small>
                <Filter size={13} />
                Minimum area
              </small>
              <b>
                {client.area ? `${client.area.toLocaleString()} sq ft` : "Any"}
              </b>
            </div>
          </div>
          {tags.length > 0 && (
            <div className="tag-row">
              {tags.map((t) => (
                <span key={t} className="tag-chip">
                  #{t}
                </span>
              ))}
            </div>
          )}
          {client.notes && (
            <div className="client-notes">
              <b>Advisor notes</b>
              <p>{client.notes}</p>
            </div>
          )}
          <div className="profile-section-head">
            <h3>Linked enquiries</h3>
            <small>{linked.length} in pipeline</small>
          </div>
          {linked.length ? (
            linked.map((l) => (
              <button
                key={l.id}
                className="linked-lead"
                onClick={() => openLead(l.id)}
              >
                <span>
                  <b>{l.name}</b>
                  <small>
                    {l.source} · {relativeDay(l.createdAt, new Date(data.now))}
                  </small>
                </span>
                <Stage stage={l.stage} />
                <ArrowUpRight size={14} />
              </button>
            ))
          ) : (
            <p className="empty-inline">
              No enquiries yet. Open one when the client is ready to view homes.
            </p>
          )}
          {shortlist.length > 0 && (
            <>
              <div className="profile-section-head">
                <h3>Suggested matches</h3>
                <small>From your inventory</small>
              </div>
              {shortlist.map((p) => (
                <button
                  key={p.id}
                  className="match-mini"
                  onClick={() =>
                    open({ kind: "property", id: p.id, clientId: client.id })
                  }
                >
                  <img src={p.image} alt={p.name} />
                  <span>
                    <b>{p.name}</b>
                    <small>
                      {p.location} · {p.beds} BHK · {p.area.toLocaleString()} sq
                      ft
                    </small>
                  </span>
                  <strong>{money(p.price)}</strong>
                </button>
              ))}
            </>
          )}
          <div className="profile-meta">
            <div>
              <span>Client since</span>
              <b>{dateLabel(client.createdAt)}</b>
            </div>
            <div>
              <span>Last contact</span>
              <b>
                {client.lastContactAt
                  ? dateLabel(client.lastContactAt)
                  : "Not recorded"}
              </b>
            </div>
            <div>
              <span>Data source</span>
              <b>
                <Source source={client.source} />
              </b>
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
}
