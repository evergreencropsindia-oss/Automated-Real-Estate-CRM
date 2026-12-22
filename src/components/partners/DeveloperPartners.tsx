"use client";
import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  BadgeCheck,
  Building2,
  CalendarRange,
  FilePenLine,
  FileSignature,
  FileSpreadsheet,
  HandCoins,
  Handshake,
  Landmark,
  Link2,
  Mail,
  MapPin,
  Pause,
  Phone,
  Play,
  Plus,
  Receipt,
  Search,
  ShieldCheck,
  Trash2,
  Wallet,
  X,
} from "lucide-react";
import { useCRM } from "../context";
import { Modal, downloadExcel } from "../ui";
import { Heading } from "../WorkPages";
import { dateLabel, money } from "@/lib/model";
import {
  AGREEMENT_BASES,
  COMMISSION_TYPES,
  MANDATE_TYPES,
  PAYOUT_TRIGGERS,
} from "@/lib/operations-model";
import {
  agreementHealth,
  developerLedger,
  inr,
  type Agreement,
  type CommissionSlab,
  type Developer,
} from "@/lib/finance-model";
import {
  CommissionInvoiceDialog,
  InvoiceStatus,
  InvoiceView,
} from "../finance/FinanceDocs";
import UnitMatrix from "./UnitMatrix";

const toneFor = (s: string) =>
  s === "Received"
    ? "positive"
    : s === "Invoiced" || s === "Pending milestone"
      ? "warning"
      : s === "Accrued"
        ? "neutral-status"
        : "negative";

function parseSlabsList(raw: string | undefined): CommissionSlab[] {
  if (!raw || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (s): s is CommissionSlab =>
        s && typeof s.minUnits === "number" && typeof s.rateBps === "number",
    );
  } catch {
    return [];
  }
}

function agreementRateSummary(a: Agreement) {
  const cType = a.commissionType || "Percentage";
  if (cType === "Flat") {
    return {
      headline: inr(a.flatAmount || 0),
      sub: "flat / unit",
      badge: "Flat",
    };
  }
  if (cType === "Slab") {
    const slabs = parseSlabsList(a.slabsJson);
    const first = slabs[0];
    const last = slabs[slabs.length - 1];
    const headline =
      slabs.length > 0
        ? `${(first.rateBps / 100).toFixed(2)}%–${(last.rateBps / 100).toFixed(2)}%`
        : `${(a.rateBps / 100).toFixed(2)}%`;
    return {
      headline,
      sub: `${slabs.length || 1}-tier slab · ${a.basis.toLowerCase()}`,
      badge: "Slab",
    };
  }
  return {
    headline: `${(a.rateBps / 100).toFixed(2)}%`,
    sub: `of ${a.basis.toLowerCase()}`,
    badge: "Percentage",
  };
}

export default function DeveloperPartners() {
  const { data } = useCRM();
  const [q, setQ] = useState("");
  const [cityFilter, setCityFilter] = useState("all");
  const [pincodeFilter, setPincodeFilter] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const [editDev, setEditDev] = useState<number | "new" | null>(null);

  const cityOptions = useMemo(() => {
    const set = new Set<string>();
    for (const d of data.operations.developers) {
      if (d.district?.trim()) set.add(d.district.trim());
      if (d.city?.trim()) set.add(d.city.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [data.operations.developers]);

  const rows = useMemo(() => {
    const input = {
      quotations: data.operations.quotations,
      properties: data.properties,
      agreements: data.operations.commissionAgreements,
      invoices: data.operations.invoices,
      receipts: data.operations.receipts,
      units: data.operations.units,
      leads: data.leads,
    };
    const ql = q.trim().toLowerCase();
    const cf = cityFilter.toLowerCase();
    const pf = pincodeFilter.trim();

    return data.operations.developers
      .map((d) => ({
        dev: d,
        led: developerLedger(d.id, input),
        terms: data.operations.commissionAgreements.filter(
          (a) => a.developerId === d.id && a.status === "Active",
        ),
      }))
      .filter(({ dev }) => {
        if (cityFilter !== "all") {
          const matchesCity =
            (dev.city || "").trim().toLowerCase() === cf ||
            (dev.district || "").trim().toLowerCase() === cf;
          if (!matchesCity) return false;
        }
        if (pf && !(dev.pincode || "").startsWith(pf)) return false;
        if (ql) {
          const hay = [
            dev.name,
            dev.legalName,
            dev.city,
            dev.district || "",
            dev.pincode || "",
            dev.reraNumbers,
            dev.phone,
          ]
            .join(" ")
            .toLowerCase();
          if (!hay.includes(ql)) return false;
        }
        return true;
      });
  }, [
    data.operations.quotations,
    data.properties,
    data.operations.commissionAgreements,
    data.operations.invoices,
    data.operations.receipts,
    data.operations.units,
    data.leads,
    data.operations.developers,
    q,
    cityFilter,
    pincodeFilter,
  ]);

  const totals = rows.reduce(
    (t, r) => ({
      sale: t.sale + r.led.saleValue,
      accrued: t.accrued + r.led.accrued,
      received: t.received + r.led.received,
      outstanding: t.outstanding + r.led.outstanding + r.led.uninvoiced,
    }),
    { sale: 0, accrued: 0, received: 0, outstanding: 0 },
  );
  const canEdit =
    data.permissions.managePartnerProfile ||
    data.permissions.manageCommission ||
    data.permissions.manageInventory;

  return (
    <div className="page-enter">
      <Heading
        title="Developer partners"
        description="The developers whose inventory we sell — agreement terms, commission rates, projects and earnings in one place."
      >
        {data.permissions.exportData && (
          <button
            className="btn secondary"
            onClick={() =>
              downloadExcel("estateflow-developer-partners", "developers").then(
                () => undefined,
                (e) => console.error(e),
              )
            }
          >
            <FileSpreadsheet size={15} />
            Export Excel
          </button>
        )}
        {data.permissions.exportData && (
          <button
            className="btn secondary"
            onClick={() =>
              downloadExcel("estateflow-agreements", "agreements")
            }
          >
            <FileSignature size={15} />
            Agreements
          </button>
        )}
        {data.permissions.exportData && (
          <button
            className="btn secondary"
            onClick={() =>
              downloadExcel("estateflow-commission", "commission")
            }
          >
            <HandCoins size={15} />
            Commission
          </button>
        )}
        {canEdit && (
          <button className="btn primary" onClick={() => setEditDev("new")}>
            <Plus size={16} />
            Add developer partner
          </button>
        )}
      </Heading>

      <section className="partner-hero dev-hero">
        <span className="partner-monogram">
          <Handshake size={26} />
        </span>
        <div>
          <span className="finance-eyebrow">
            <i />
            DEVELOPER PARTNERSHIPS
          </span>
          <h2>Sell their inventory. Earn on agreed terms.</h2>
          <p>
            Each partner has mandate &amp; commission terms by project, a basis
            (agreement value, basic sale price, or net of taxes), TDS &amp;
            payout trigger gating, and live unit stacking inventory.
          </p>
        </div>
      </section>

      <div className="finance-kpis">
        {[
          {
            label: "Developer partners",
            value: String(rows.length),
            hint: `${rows.reduce((n, r) => n + r.terms.length, 0)} active agreements`,
            tint: "mint",
            Icon: Handshake,
          },
          {
            label: "Inventory sold",
            value: money(totals.sale),
            hint: "Sale value of accepted bookings",
            tint: "sky",
            Icon: Building2,
          },
          {
            label: "Commission earned",
            value: inr(totals.accrued),
            hint: "Incl. GST at agreed rates",
            tint: "lilac",
            Icon: HandCoins,
          },
          {
            label: "Yet to collect",
            value: inr(totals.outstanding),
            hint: `${inr(totals.received)} received so far`,
            tint: "apricot",
            Icon: Wallet,
          },
        ].map(({ label, value, hint, tint, Icon }) => (
          <div className="panel finance-kpi" key={label}>
            <span className={`stat-icon ${tint}`}>
              <Icon size={18} />
            </span>
            <div>
              <small>{label}</small>
              <b>{value}</b>
              <span>{hint}</span>
            </div>
          </div>
        ))}
      </div>

      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: 10,
          alignItems: "center",
          marginBottom: 15,
        }}
      >
        <label
          className="search-box partner-search"
          style={{ marginBottom: 0, flex: "1 1 260px" }}
        >
          <Search size={15} />
          <input
            aria-label="Search developers"
            placeholder="Search name, city, district, pincode, RERA, phone..."
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </label>
        <label className="select-wrap">
          <select
            aria-label="Filter by district or city"
            value={cityFilter}
            onChange={(e) => setCityFilter(e.target.value)}
          >
            <option value="all">All districts / cities</option>
            {cityOptions.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
        <input
          className="field-input"
          aria-label="Filter by pincode"
          placeholder="Pincode…"
          maxLength={6}
          style={{ width: 120 }}
          value={pincodeFilter}
          onChange={(e) =>
            setPincodeFilter(e.target.value.replace(/\D/g, ""))
          }
        />
      </div>

      <div className="developer-grid">
        {rows.map(({ dev, led, terms }) => (
          <button
            key={dev.id}
            className={`panel developer-card ${dev.active ? "" : "inactive"}`}
            onClick={() => setOpen(dev.id)}
          >
            <div className="developer-card-head">
              <span className={`lender-mark ${dev.color}`}>
                {dev.name
                  .split(" ")
                  .slice(0, 2)
                  .map((s) => s[0])
                  .join("")}
              </span>
              <span>
                <b>{dev.name}</b>
                <small>
                  {dev.legalName ||
                    [dev.district || dev.city, dev.pincode]
                      .filter(Boolean)
                      .join(" · ") ||
                    "Legal name not set"}
                </small>
              </span>
              <ArrowUpRight size={15} />
            </div>
            <div className="developer-terms">
              {terms.length ? (
                terms.map((t) => {
                  const summary = agreementRateSummary(t);
                  return (
                    <span key={t.id}>
                      <b>{summary.headline}</b>
                      {t.developerProject || "All projects"}
                      {t.mandateType ? ` · ${t.mandateType}` : ""}
                    </span>
                  );
                })
              ) : (
                <span className="no-terms">No active agreement</span>
              )}
            </div>
            <div className="developer-stats">
              <span>
                <small>Projects</small>
                <b>{led.projects}</b>
              </span>
              <span>
                <small>Units sold</small>
                <b>
                  {led.soldUnits}/{led.units}
                </b>
              </span>
              <span>
                <small>Sell-through</small>
                <b>{led.sellThrough}%</b>
              </span>
            </div>
            <div className="developer-money">
              <span>
                <small>Earned</small>
                <b>{inr(led.accrued)}</b>
              </span>
              <span>
                <small>Received</small>
                <b>{inr(led.received)}</b>
              </span>
              <span>
                <small>Outstanding</small>
                <b className={led.outstanding + led.uninvoiced ? "warn" : ""}>
                  {inr(led.outstanding + led.uninvoiced)}
                </b>
              </span>
            </div>
            <div className="developer-progress">
              <i
                style={{
                  width: `${led.accrued ? Math.min(100, (led.received / led.accrued) * 100) : 0}%`,
                }}
              />
            </div>
          </button>
        ))}
      </div>

      {!rows.length && (
        <div className="panel finance-empty">
          <span>
            <Handshake size={25} />
          </span>
          <h3>No developer partners match</h3>
          <p>
            Add the developers whose projects you sell, or clear your search and
            location filters.
          </p>
        </div>
      )}

      {open !== null && (
        <PartnerDetail
          id={open}
          onClose={() => setOpen(null)}
          onEdit={() => {
            setEditDev(open);
            setOpen(null);
          }}
        />
      )}
      {editDev !== null && (
        <DeveloperEditor
          developer={
            editDev === "new"
              ? undefined
              : data.operations.developers.find((d) => d.id === editDev)
          }
          onClose={() => setEditDev(null)}
        />
      )}
    </div>
  );
}

function PartnerDetail({
  id,
  onClose,
  onEdit,
}: {
  id: number;
  onClose: () => void;
  onEdit: () => void;
}) {
  const { data, act, busy } = useCRM();
  const [tab, setTab] = useState("Agreement terms");
  const [agreement, setAgreement] = useState<number | "new" | null>(null);
  const [invoice, setInvoice] = useState(false);
  const [viewInv, setViewInv] = useState<number | null>(null);
  const [link, setLink] = useState("");
  const [confirmDeleteDev, setConfirmDeleteDev] = useState(false);
  const [confirmDeleteAgreement, setConfirmDeleteAgreement] = useState<
    number | null
  >(null);

  const dev = data.operations.developers.find((d) => d.id === id);
  const led = useMemo(
    () =>
      developerLedger(id, {
        quotations: data.operations.quotations,
        properties: data.properties,
        agreements: data.operations.commissionAgreements,
        invoices: data.operations.invoices,
        receipts: data.operations.receipts,
        units: data.operations.units,
        leads: data.leads,
      }),
    [
      data.operations.quotations,
      data.properties,
      data.operations.commissionAgreements,
      data.operations.invoices,
      data.operations.receipts,
      data.operations.units,
      data.leads,
      id,
    ],
  );

  if (!dev) return null;
  if (agreement !== null) {
    return (
      <AgreementEditor
        developer={dev}
        agreement={
          agreement === "new"
            ? undefined
            : data.operations.commissionAgreements.find((a) => a.id === agreement)
        }
        onClose={() => setAgreement(null)}
      />
    );
  }
  if (invoice) {
    return (
      <CommissionInvoiceDialog
        developerId={id}
        onClose={() => setInvoice(false)}
      />
    );
  }
  if (viewInv !== null) {
    return (
      <InvoiceView
        id={viewInv}
        onClose={() => setViewInv(null)}
        onEdit={() => setViewInv(null)}
        onReceipt={() => setViewInv(null)}
      />
    );
  }

  const agreements = data.operations.commissionAgreements
    .filter((a) => a.developerId === id)
    .sort((a, b) => Number(b.status === "Active") - Number(a.status === "Active"));
  const props = data.properties.filter((p) => p.developerId === id);
  const unlinked = data.properties.filter((p) => !p.developerId);
  const propIds = props.map((p) => p.id);
  const devUnitCount = data.operations.units.filter((u) =>
    propIds.includes(u.propertyId),
  ).length;
  const nowRef = data.now ? Date.parse(data.now) : undefined;

  return (
    <Modal
      title={dev.name}
      subtitle={`${dev.legalName || "Developer partner"} · partner since ${dev.partnerSince ? dateLabel(dev.partnerSince) : "—"}`}
      onClose={onClose}
      wide
      className="partner-detail-modal"
    >
      <div className="partner-detail-top">
        <div className="partner-contact">
          {dev.contactName && (
            <span>
              <BadgeCheck size={13} />
              {dev.contactName}
            </span>
          )}
          {dev.phone && (
            <a href={`tel:${dev.phone}`}>
              <Phone size={13} />
              {dev.phone}
            </a>
          )}
          {(dev.billingEmail || dev.email) && (
            <a href={`mailto:${dev.billingEmail || dev.email}`}>
              <Mail size={13} />
              {dev.billingEmail || dev.email}
            </a>
          )}
          {(dev.address || dev.city || dev.district || dev.pincode) && (
            <span>
              <MapPin size={13} />
              {[dev.address, dev.district || dev.city, dev.pincode]
                .filter(Boolean)
                .join(", ")}
            </span>
          )}
        </div>
        <div className="partner-ids">
          <span>
            GSTIN <b>{dev.gstin || "—"}</b>
          </span>
          <span>
            PAN <b>{dev.pan || "—"}</b>
          </span>
          <span>
            RERA <b>{dev.reraNumbers || "—"}</b>
          </span>
        </div>
      </div>

      <div className="loan-case-summary partner-summary">
        <span>
          <small>Units sold</small>
          <b>
            {led.soldUnits} of {led.units}
          </b>
        </span>
        <span>
          <small>Sale value</small>
          <b>{money(led.saleValue)}</b>
        </span>
        <span>
          <small>Commission earned</small>
          <b>{inr(led.accrued)}</b>
        </span>
        <span>
          <small>Received</small>
          <b className="text-green">{inr(led.received)}</b>
        </span>
        <span>
          <small>Invoiced, unpaid</small>
          <b>{inr(led.outstanding)}</b>
        </span>
        <span>
          <small>Not yet invoiced</small>
          <b>{inr(led.uninvoiced)}</b>
        </span>
      </div>

      <div className="tabs finance-case-tabs">
        {[
          "Agreement terms",
          "Commission ledger",
          "Units & Inventory",
          "Projects & inventory",
          "Profile",
        ].map((t) => (
          <button
            key={t}
            className={tab === t ? "active" : ""}
            onClick={() => setTab(t)}
          >
            {t}
            {t === "Agreement terms" && (
              <small>{agreements.filter((a) => a.status === "Active").length}</small>
            )}
            {t === "Commission ledger" && <small>{led.lines.length}</small>}
            {t === "Units & Inventory" && <small>{devUnitCount}</small>}
          </button>
        ))}
      </div>

      <div className="finance-case-body">
        {tab === "Agreement terms" && (
          <>
            <div className="case-document-actions">
              <p>
                <FileSignature size={13} />
                Project-specific terms override developer-wide terms for that
                project. Only one active agreement may cover a scope and date
                range.
              </p>
              {data.permissions.manageCommission && (
                <button
                  className="btn primary mini-btn"
                  onClick={() => setAgreement("new")}
                >
                  <Plus size={12} />
                  New agreement
                </button>
              )}
            </div>

            <div className="agreement-cards">
              {agreements.map((a) => {
                const rateInfo = agreementRateSummary(a);
                const health = agreementHealth(a, nowRef);
                const slabs =
                  a.commissionType === "Slab"
                    ? parseSlabsList(a.slabsJson)
                    : [];
                return (
                  <div
                    key={a.id}
                    className={`agreement-card ${a.status === "Active" ? "" : "paused"}`}
                  >
                    <div className="agreement-card-head">
                      <span className="agreement-rate-big">
                        {rateInfo.headline}
                        <small>{rateInfo.sub}</small>
                      </span>
                      <span>
                        <b>{a.developerProject || "All projects"}</b>
                        <small>
                          <CalendarRange size={11} />
                          {dateLabel(a.effectiveFrom)} –{" "}
                          {a.validTo ? dateLabel(a.validTo) : "open-ended"}
                        </small>
                        <div
                          style={{
                            display: "flex",
                            flexWrap: "wrap",
                            gap: 4,
                            marginTop: 4,
                          }}
                        >
                          <span className="soft-badge">
                            {a.mandateType || "Open"}
                          </span>
                          <span className="soft-badge">{rateInfo.badge}</span>
                          {(health === "Expired" ||
                            health === "Expiring soon") && (
                            <span
                              className={`finance-status ${health === "Expired" ? "negative" : "warning"}`}
                            >
                              <AlertTriangle size={11} />
                              {health}
                            </span>
                          )}
                        </div>
                      </span>
                      <span
                        className={`finance-status ${a.status === "Active" ? "positive" : "warning"}`}
                      >
                        <i />
                        {a.status}
                      </span>
                    </div>

                    <div className="agreement-facts">
                      <span>
                        <small>Payable</small>
                        <b>{a.payoutTrigger}</b>
                      </span>
                      <span>
                        <small>Payment terms</small>
                        <b>{a.paymentTermsDays} days</b>
                      </span>
                      <span>
                        <small>GST / TDS</small>
                        <b>
                          {a.gstBps / 100}% GST · {(a.tdsBps ?? 0) / 100}% TDS
                        </b>
                      </span>
                    </div>

                    {slabs.length > 0 && (
                      <div
                        style={{
                          fontSize: 10.5,
                          color: "#5f7954",
                          background: "#f4f8ee",
                          padding: "6px 9px",
                          borderRadius: 6,
                        }}
                      >
                        {slabs.map((s, idx) => (
                          <div key={idx}>
                            Units {s.minUnits}
                            {s.maxUnits ? `–${s.maxUnits}` : "+"}:{" "}
                            <b>{(s.rateBps / 100).toFixed(2)}%</b>
                          </div>
                        ))}
                      </div>
                    )}

                    {a.documentRef && (
                      <small style={{ fontSize: 10, color: "#6f8663" }}>
                        Doc ref: <b>{a.documentRef}</b>
                      </small>
                    )}

                    {a.terms && (
                      <p className="agreement-terms-text">{a.terms}</p>
                    )}

                    {data.permissions.manageCommission && (
                      <div className="agreement-actions">
                        <button
                          className="btn secondary mini-btn"
                          onClick={() => setAgreement(a.id)}
                        >
                          <FilePenLine size={12} />
                          Edit terms
                        </button>
                        <button
                          className="btn secondary mini-btn"
                          disabled={busy}
                          onClick={() =>
                            act("agreement.status", {
                              id: a.id,
                              status:
                                a.status === "Active" ? "Paused" : "Active",
                            })
                          }
                        >
                          {a.status === "Active" ? (
                            <>
                              <Pause size={12} />
                              Pause
                            </>
                          ) : (
                            <>
                              <Play size={12} />
                              Activate
                            </>
                          )}
                        </button>
                        <button
                          className="btn secondary mini-btn danger-text"
                          disabled={busy}
                          onClick={() => setConfirmDeleteAgreement(a.id)}
                        >
                          <Trash2 size={12} />
                          Delete
                        </button>
                      </div>
                    )}

                    {confirmDeleteAgreement === a.id && (
                      <div className="confirm-box">
                        <b>Delete this commission agreement?</b>
                        <p>
                          This permanently removes the agreement terms for{" "}
                          {a.developerProject || "all projects"}.
                        </p>
                        <button
                          className="btn danger mini-btn"
                          disabled={busy}
                          onClick={async () => {
                            const r = await act("agreement.delete", {
                              id: a.id,
                            });
                            if (r.ok) setConfirmDeleteAgreement(null);
                          }}
                        >
                          Confirm delete
                        </button>
                        <button
                          className="text-action"
                          onClick={() => setConfirmDeleteAgreement(null)}
                        >
                          Keep agreement
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            {!agreements.length && (
              <p className="empty-inline">
                No agreement yet. Add the commission terms you have agreed with{" "}
                {dev.name}.
              </p>
            )}
          </>
        )}

        {tab === "Commission ledger" && (
          <>
            <div className="case-document-actions">
              <p>
                <HandCoins size={13} />
                Accepted sales of this developer’s inventory, valued with
                slab/flat/percentage rules, TDS deduction and payout milestone
                gating.
              </p>
              {data.permissions.manageBilling &&
                data.permissions.viewAllClients && (
                  <button
                    className="btn primary mini-btn"
                    disabled={!led.lines.some((l) => l.status === "Accrued")}
                    onClick={() => setInvoice(true)}
                  >
                    <Receipt size={12} />
                    Raise commission invoice
                  </button>
                )}
            </div>
            <div className="table-scroll">
              <table className="data-table finance-table compact">
                <thead>
                  <tr>
                    <th>Booking</th>
                    <th>Project / unit</th>
                    <th className="num">Sale value</th>
                    <th className="num">Rate</th>
                    <th className="num">Comm + GST</th>
                    <th className="num">TDS</th>
                    <th className="num">Net receivable</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {led.lines.map((l) => {
                    const c = data.clients.find(
                      (x) => x.id === l.quote.clientId,
                    );
                    const rateDisplay = !l.agreement
                      ? "—"
                      : l.agreement.commissionType === "Flat"
                        ? "Flat"
                        : `${(l.rateBps / 100).toFixed(2)}%`;
                    return (
                      <tr key={l.quote.id}>
                        <td>
                          <b>{l.quote.reference}</b>
                          <small className="cell-sub">{c?.name}</small>
                        </td>
                        <td>
                          {l.property.projectName || l.property.name}
                          {l.unitNumber ? ` · Unit ${l.unitNumber}` : ""}
                          <small className="cell-sub">
                            {l.property.phase || l.property.location}
                          </small>
                        </td>
                        <td className="num">{inr(l.saleValue)}</td>
                        <td className="num">{rateDisplay}</td>
                        <td className="num">
                          <b>{inr(l.total)}</b>
                        </td>
                        <td className="num">{inr(l.tds)}</td>
                        <td className="num">
                          <b>{inr(l.netReceivable)}</b>
                        </td>
                        <td>
                          {l.invoiceId ? (
                            <button
                              className={`finance-status ${toneFor(l.status)} as-link`}
                              onClick={() => setViewInv(l.invoiceId!)}
                            >
                              <i />
                              {l.status}
                            </button>
                          ) : (
                            <span
                              className={`finance-status ${toneFor(l.status)}`}
                              title={
                                l.status === "Pending milestone" && l.agreement
                                  ? `Waiting for ${l.agreement.payoutTrigger}`
                                  : undefined
                              }
                            >
                              <i />
                              {l.status === "Not eligible"
                                ? "No agreement"
                                : l.status}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {!led.lines.length && (
              <p className="empty-inline">
                No accepted sales yet. Commission accrues automatically once a
                unit is booked or a quotation for this developer’s inventory is
                accepted.
              </p>
            )}
            {led.invoices.length > 0 && (
              <>
                <h4 className="sub-heading">Commission invoices</h4>
                {led.invoices.map((i) => (
                  <button
                    key={i.id}
                    className="case-application-row"
                    onClick={() => setViewInv(i.id)}
                  >
                    <span className="notice-icon mint">
                      <Landmark size={15} />
                    </span>
                    <span>
                      <b>{i.number}</b>
                      <small>
                        {dateLabel(i.issueDate)} · {inr(i.total)} · received{" "}
                        {inr(i.amountPaid)}
                      </small>
                    </span>
                    <InvoiceStatus inv={i} />
                    <ArrowUpRight size={14} />
                  </button>
                ))}
              </>
            )}
          </>
        )}

        {tab === "Units & Inventory" && (
          <UnitMatrix developerId={id} propertyIds={propIds} />
        )}

        {tab === "Projects & inventory" && (
          <>
            <div className="table-scroll">
              <table className="data-table finance-table compact">
                <thead>
                  <tr>
                    <th>Project / unit</th>
                    <th>Phase &amp; RERA</th>
                    <th>Location</th>
                    <th className="num">Price</th>
                    <th>Status</th>
                    {(data.permissions.managePartnerProfile ||
                      data.permissions.manageInventory) && <th />}
                  </tr>
                </thead>
                <tbody>
                  {props.map((p) => {
                    const sold = led.lines.some((l) => l.property.id === p.id);
                    return (
                      <tr key={p.id}>
                        <td>
                          <b>{p.projectName || p.name}</b>
                          <small className="cell-sub">
                            {p.type} · {p.beds} BHK · {p.area.toLocaleString()}{" "}
                            sq ft
                          </small>
                        </td>
                        <td>
                          {p.phase || "—"}
                          <small className="cell-sub">
                            {p.reraNumber || "RERA not set"}
                          </small>
                        </td>
                        <td>{p.location}</td>
                        <td className="num">{money(p.price)}</td>
                        <td>
                          <span
                            className={`finance-status ${sold ? "positive" : p.available ? "neutral-status" : "warning"}`}
                          >
                            <i />
                            {sold
                              ? "Sold"
                              : p.available
                                ? "Available"
                                : "On hold"}
                          </span>
                        </td>
                        {(data.permissions.managePartnerProfile ||
                          data.permissions.manageInventory) && (
                          <td>
                            <button
                              className="text-action"
                              disabled={busy}
                              onClick={() =>
                                act("property.link", {
                                  propertyId: p.id,
                                  developerId: null,
                                  projectName: p.projectName,
                                  phase: p.phase,
                                  reraNumber: p.reraNumber,
                                })
                              }
                            >
                              Unlink
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {!props.length && (
              <p className="empty-inline">
                No inventory linked to this developer yet.
              </p>
            )}
            {(data.permissions.managePartnerProfile ||
              data.permissions.manageInventory) &&
              unlinked.length > 0 && (
                <div className="link-inventory">
                  <Link2 size={14} />
                  <select
                    aria-label="Inventory to link"
                    value={link}
                    onChange={(e) => setLink(e.target.value)}
                  >
                    <option value="">Link unassigned inventory…</option>
                    {unlinked.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} · {p.location} · {money(p.price)}
                      </option>
                    ))}
                  </select>
                  <button
                    className="btn secondary mini-btn"
                    disabled={!link || busy}
                    onClick={async () => {
                      const p = unlinked.find((x) => x.id === Number(link));
                      const r = await act("property.link", {
                        propertyId: Number(link),
                        developerId: id,
                        projectName: p?.projectName || p?.name,
                      });
                      if (r.ok) setLink("");
                    }}
                  >
                    Link
                  </button>
                </div>
              )}
          </>
        )}

        {tab === "Profile" && (
          <div className="partner-profile-grid">
            {[
              ["Developer", dev.name],
              ["Legal entity", dev.legalName],
              ["GSTIN", dev.gstin],
              ["PAN", dev.pan],
              ["RERA registrations", dev.reraNumbers],
              ["Contact person", dev.contactName],
              ["Phone", dev.phone],
              ["Email", dev.email],
              ["Billing email", dev.billingEmail],
              ["Website", dev.website],
              ["City", dev.city],
              ["District", dev.district || ""],
              ["Pincode", dev.pincode || ""],
              ["Registered address", dev.address],
              ["Internal notes", dev.notes],
            ].map(([k, v]) => (
              <div key={k}>
                <small>{k}</small>
                <b>{v || "—"}</b>
              </div>
            ))}
          </div>
        )}
      </div>

      {confirmDeleteDev && (
        <div className="confirm-box" style={{ margin: "0 22px 14px" }}>
          <b>Delete developer partner {dev.name}?</b>
          <p>
            This removes the developer partner and its unlinked agreements.
            Partners with linked inventory or active commission invoices cannot
            be deleted.
          </p>
          <button
            className="btn danger mini-btn"
            disabled={busy}
            onClick={async () => {
              const r = await act("developer.delete", { id: dev.id });
              if (r.ok) onClose();
            }}
          >
            Confirm delete
          </button>
          <button
            className="text-action"
            onClick={() => setConfirmDeleteDev(false)}
          >
            Keep partner
          </button>
        </div>
      )}

      <div className="modal-footer">
        <button className="btn secondary" onClick={onClose}>
          Close
        </button>
        {(data.permissions.managePartnerProfile ||
          data.permissions.manageCommission ||
          data.permissions.manageInventory) && (
          <>
            <button
              className="btn secondary danger-text"
              disabled={busy}
              onClick={() => setConfirmDeleteDev(true)}
            >
              <Trash2 size={14} />
              Delete partner
            </button>
            <button className="btn primary" onClick={onEdit}>
              <FilePenLine size={14} />
              Edit profile
            </button>
          </>
        )}
      </div>
    </Modal>
  );
}

function DeveloperEditor({
  developer,
  onClose,
}: {
  developer?: Developer;
  onClose: () => void;
}) {
  const { data, act, busy } = useCRM();
  const [error, setError] = useState("");
  const [rate, setRate] = useState("2.00");
  const [mandateType, setMandateType] = useState<string>("Open");
  const [commissionType, setCommissionType] = useState<string>("Percentage");
  const [flatAmount, setFlatAmount] = useState("100000");
  const [tdsPercent, setTdsPercent] = useState("5");
  const [withTerms, setWithTerms] = useState(!developer);
  const d = developer;
  const f = (
    name: keyof Developer,
    label: string,
    opts: {
      required?: boolean;
      type?: string;
      max?: number;
      placeholder?: string;
    } = {},
  ) => (
    <label className="field" key={name}>
      {label}
      <input
        name={name}
        type={opts.type || "text"}
        required={opts.required}
        maxLength={opts.max || 200}
        defaultValue={String(d?.[name] ?? "")}
        placeholder={opts.placeholder}
      />
    </label>
  );
  const projects = [
    ...new Set(
      data.properties
        .filter((p) => p.developerId === developer?.id)
        .map((p) => p.projectName || p.name),
    ),
  ];
  const sample = (10000000 * Number(rate || 0)) / 100;

  return (
    <Modal
      title={d ? `Edit ${d.name}` : "Add developer partner"}
      subtitle="Company identity, billing details and the commission terms you have agreed."
      onClose={onClose}
      wide
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setError("");
          const v = Object.fromEntries(new FormData(e.currentTarget));
          const dev = await act("developer.save", {
            ...v,
            id: d?.id,
            active: v.active === "on",
          });
          if (!dev.ok) {
            setError(dev.message || "Could not save the developer.");
            return;
          }
          if (withTerms) {
            const ag = await act("agreement.save", {
              ...v,
              developerId: dev.id,
              mandateType,
              commissionType,
              rateBps: Math.round(Number(rate || 0) * 100),
              flatAmount:
                commissionType === "Flat"
                  ? Math.round(Number(flatAmount || 0))
                  : 0,
              gstBps: Math.round(Number(v.gstPercent || 18) * 100),
              tdsBps: Math.round(Number(tdsPercent || 0) * 100),
              paymentTermsDays: Number(v.paymentTermsDays || 30),
              expiryAlertDays: Number(v.expiryAlertDays || 30),
            });
            if (!ag.ok) {
              setError(
                ag.message ||
                  "Developer saved, but the agreement could not be saved.",
              );
              return;
            }
          }
          onClose();
        }}
      >
        <div className="modal-body form-body">
          <fieldset disabled={busy}>
            <div className="finance-form-section">
              <span>01</span>
              <div>
                <h3>Developer identity</h3>
                <p>Company details used on commission invoices.</p>
              </div>
            </div>
            <div className="form-grid">
              {f("name", "Developer / brand name", {
                required: true,
                max: 120,
              })}
              {f("legalName", "Legal entity name", { max: 150 })}
              {f("gstin", "GSTIN", {
                max: 15,
                placeholder: "27AAAAA0000A1Z5",
              })}
              {f("pan", "PAN", { max: 10, placeholder: "AAAAA0000A" })}
              {f("reraNumbers", "RERA registration numbers", { max: 300 })}
              {f("city", "City", { max: 100 })}
              {f("district", "District", { max: 100 })}
              {f("pincode", "Pincode", { max: 6, placeholder: "400001" })}
              {f("contactName", "Contact person", { max: 100 })}
              {f("phone", "Phone", { max: 30 })}
              {f("email", "Contact email", { type: "email" })}
              {f("billingEmail", "Billing / accounts email", { type: "email" })}
              {f("website", "Website")}
            </div>
            {f("address", "Registered / billing address", { max: 400 })}
            <label className="field">
              Internal notes
              <textarea
                name="notes"
                rows={2}
                maxLength={1500}
                defaultValue={d?.notes}
              />
            </label>
            <label className="checkbox-label">
              <input
                type="checkbox"
                name="active"
                defaultChecked={d?.active ?? true}
              />
              Active partner
            </label>

            <div className="finance-form-section">
              <span>02</span>
              <div>
                <h3>Agreed commission on sales</h3>
                <p>
                  The rate applied to every unit of this developer’s inventory
                  you sell.
                </p>
              </div>
            </div>
            <label className="checkbox-label terms-toggle">
              <input
                type="checkbox"
                checked={withTerms}
                onChange={(e) => setWithTerms(e.target.checked)}
              />
              <span>
                Set commission terms now
                {d ? " (adds another agreement)" : ""}
              </span>
            </label>
            {withTerms && (
              <>
                <div className="form-grid">
                  <label className="field">
                    Project scope
                    <select name="developerProject" defaultValue="">
                      {projects.length ? (
                        <>
                          <option value="">All projects (developer-wide)</option>
                          {projects.map((p) => (
                            <option key={p}>{p}</option>
                          ))}
                        </>
                      ) : (
                        <>
                          <option value="">All projects (developer-wide)</option>
                          <option value="Project-specific…">
                            Project-specific (add after linking inventory)
                          </option>
                        </>
                      )}
                    </select>
                    <small>Link inventory first to pick a single project.</small>
                  </label>
                  <label className="field">
                    Mandate type
                    <select
                      value={mandateType}
                      onChange={(e) => setMandateType(e.target.value)}
                    >
                      {MANDATE_TYPES.map((m) => (
                        <option key={m}>{m}</option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    Commission type
                    <select
                      value={commissionType}
                      onChange={(e) => setCommissionType(e.target.value)}
                    >
                      {COMMISSION_TYPES.filter((c) => c !== "Slab").map((c) => (
                        <option key={c}>{c}</option>
                      ))}
                    </select>
                    <small>Use Agreement Editor to configure progressive slabs.</small>
                  </label>
                  {commissionType === "Flat" ? (
                    <label className="field">
                      Flat commission amount (₹)
                      <input
                        type="number"
                        min="1"
                        required
                        value={flatAmount}
                        onChange={(e) => setFlatAmount(e.target.value)}
                      />
                    </label>
                  ) : (
                    <label className="field">
                      Commission rate (%)
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        max="20"
                        required
                        value={rate}
                        onChange={(e) => setRate(e.target.value)}
                      />
                    </label>
                  )}
                  <label className="field">
                    Commission basis
                    <select name="basis">
                      {AGREEMENT_BASES.map((b) => (
                        <option key={b}>{b}</option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    Payable when
                    <select name="payoutTrigger">
                      {PAYOUT_TRIGGERS.map((b) => (
                        <option key={b}>{b}</option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    Payment terms (days)
                    <input
                      type="number"
                      name="paymentTermsDays"
                      min="0"
                      max="180"
                      defaultValue={30}
                    />
                  </label>
                  <label className="field">
                    GST on commission (%)
                    <input
                      type="number"
                      name="gstPercent"
                      step="0.01"
                      min="0"
                      max="28"
                      defaultValue={18}
                    />
                  </label>
                  <label className="field">
                    TDS u/s 194H (%)
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      max="20"
                      value={tdsPercent}
                      onChange={(e) => setTdsPercent(e.target.value)}
                    />
                  </label>
                  <label className="field">
                    Signed document ref
                    <input
                      name="documentRef"
                      maxLength={400}
                      placeholder="e.g. MOU-2026-01"
                    />
                  </label>
                  <label className="field">
                    Expiry alert days
                    <input
                      type="number"
                      name="expiryAlertDays"
                      min="1"
                      max="365"
                      defaultValue={30}
                    />
                  </label>
                  <label className="field">
                    Valid from
                    <input
                      type="date"
                      name="effectiveFrom"
                      required
                      defaultValue={data.now.slice(0, 10)}
                    />
                  </label>
                  <label className="field">
                    Valid until <small>Optional</small>
                    <input type="date" name="validTo" />
                  </label>
                </div>
                <label className="field">
                  Agreement terms
                  <textarea
                    name="terms"
                    rows={3}
                    maxLength={3000}
                    placeholder="Commission slabs, exclusions, clawback on cancellation, documents required with the invoice..."
                  />
                </label>
                <div className="form-tip">
                  <HandCoins size={15} />
                  Example: a ₹1 Cr sale earns{" "}
                  {commissionType === "Flat"
                    ? inr(Number(flatAmount || 0))
                    : inr(sample)}{" "}
                  commission +{" "}
                  {inr(
                    (commissionType === "Flat"
                      ? Number(flatAmount || 0)
                      : sample) * 0.18,
                  )}{" "}
                  GST at these terms.
                </div>
              </>
            )}
          </fieldset>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
        </div>
        <div className="modal-footer">
          <button type="button" className="btn secondary" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={busy}>
            <FileSignature size={14} />
            {d ? "Save developer" : "Add developer & terms"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

type SlabDraft = { minUnits: string; maxUnits: string; ratePercent: string };

function AgreementEditor({
  developer,
  agreement,
  onClose,
}: {
  developer: Developer;
  agreement?: Agreement;
  onClose: () => void;
}) {
  const { data, act, busy } = useCRM();
  const [error, setError] = useState("");
  const [rate, setRate] = useState(
    agreement ? (agreement.rateBps / 100).toFixed(2) : "2.00",
  );
  const [scope, setScope] = useState(agreement?.developerProject || "");
  const [mandateType, setMandateType] = useState(
    agreement?.mandateType || "Open",
  );
  const [commissionType, setCommissionType] = useState(
    agreement?.commissionType || "Percentage",
  );
  const [flatAmount, setFlatAmount] = useState(
    agreement?.flatAmount ? String(agreement.flatAmount) : "100000",
  );
  const [tdsPercent, setTdsPercent] = useState(
    agreement?.tdsBps !== undefined
      ? String(agreement.tdsBps / 100)
      : "5",
  );
  const [documentRef, setDocumentRef] = useState(agreement?.documentRef || "");
  const [expiryAlertDays, setExpiryAlertDays] = useState(
    String(agreement?.expiryAlertDays ?? 30),
  );
  const [slabs, setSlabs] = useState<SlabDraft[]>(() => {
    const parsed = parseSlabsList(agreement?.slabsJson);
    if (parsed.length > 0) {
      return parsed.map((s) => ({
        minUnits: String(s.minUnits),
        maxUnits: s.maxUnits === null ? "" : String(s.maxUnits),
        ratePercent: (s.rateBps / 100).toFixed(2),
      }));
    }
    return [
      { minUnits: "1", maxUnits: "5", ratePercent: "2.00" },
      { minUnits: "6", maxUnits: "", ratePercent: "2.50" },
    ];
  });

  const projects = [
    ...new Set(
      data.properties
        .filter((p) => p.developerId === developer.id)
        .map((p) => p.projectName || p.name),
    ),
  ];
  const clash =
    !agreement &&
    data.operations.commissionAgreements.find(
      (a) =>
        a.status === "Active" &&
        a.developerId === developer.id &&
        a.developerProject === scope,
    );
  const sampleBase =
    commissionType === "Flat"
      ? Number(flatAmount || 0)
      : commissionType === "Slab"
        ? (10000000 * Number(slabs[0]?.ratePercent || 0)) / 100
        : (10000000 * Number(rate || 0)) / 100;

  return (
    <Modal
      title={
        agreement
          ? "Edit agreement terms"
          : `New agreement with ${developer.name}`
      }
      subtitle="These terms decide the commission earned on every unit of this developer’s inventory you sell."
      onClose={onClose}
      wide
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setError("");
          const v = Object.fromEntries(new FormData(e.currentTarget));
          let slabsJson = "";
          let effectiveRateBps = Math.round(Number(rate || 0) * 100);

          if (commissionType === "Slab") {
            const formatted = slabs.map((s) => ({
              minUnits: Math.max(1, Math.floor(Number(s.minUnits) || 1)),
              maxUnits:
                s.maxUnits.trim() === ""
                  ? null
                  : Math.max(1, Math.floor(Number(s.maxUnits) || 1)),
              rateBps: Math.round(Number(s.ratePercent || 0) * 100),
            }));
            slabsJson = JSON.stringify(formatted);
            if (!effectiveRateBps && formatted[0]?.rateBps) {
              effectiveRateBps = formatted[0].rateBps;
            }
          }

          const r = await act("agreement.save", {
            ...v,
            id: agreement?.id,
            developerId: developer.id,
            mandateType,
            commissionType,
            flatAmount:
              commissionType === "Flat"
                ? Math.round(Number(flatAmount || 0))
                : 0,
            slabsJson,
            tdsBps: Math.round(Number(tdsPercent || 0) * 100),
            documentRef,
            expiryAlertDays: Number(expiryAlertDays || 30),
            supersede: v.supersede === "on",
            rateBps: effectiveRateBps,
            gstBps: Math.round(Number(v.gstPercent || 18) * 100),
            paymentTermsDays: Number(v.paymentTermsDays || 0),
          });
          if (r.ok) onClose();
          else setError(r.message || "Could not save the agreement.");
        }}
      >
        <div className="modal-body form-body">
          <fieldset disabled={busy}>
            <div className="form-grid">
              <label className="field">
                Project scope
                <select
                  name="developerProject"
                  value={scope}
                  onChange={(e) => setScope(e.target.value)}
                >
                  <option value="">All projects (developer-wide)</option>
                  {projects.map((p) => (
                    <option key={p}>{p}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                Mandate type
                <select
                  value={mandateType}
                  onChange={(e) => setMandateType(e.target.value)}
                >
                  {MANDATE_TYPES.map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                Commission type
                <select
                  value={commissionType}
                  onChange={(e) => setCommissionType(e.target.value)}
                >
                  {COMMISSION_TYPES.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>

              {commissionType === "Percentage" && (
                <label className="field">
                  Commission rate (%)
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    max="20"
                    required
                    value={rate}
                    onChange={(e) => setRate(e.target.value)}
                  />
                </label>
              )}

              {commissionType === "Flat" && (
                <label className="field">
                  Flat amount per unit (₹)
                  <input
                    type="number"
                    min="1"
                    required
                    value={flatAmount}
                    onChange={(e) => setFlatAmount(e.target.value)}
                  />
                </label>
              )}

              <label className="field">
                Commission basis
                <select
                  name="basis"
                  defaultValue={agreement?.basis || "Agreement value"}
                >
                  {AGREEMENT_BASES.map((b) => (
                    <option key={b}>{b}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                Payable when
                <select
                  name="payoutTrigger"
                  defaultValue={
                    agreement?.payoutTrigger || "On agreement registration"
                  }
                >
                  {PAYOUT_TRIGGERS.map((b) => (
                    <option key={b}>{b}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                Payment terms (days)
                <input
                  type="number"
                  name="paymentTermsDays"
                  min="0"
                  max="180"
                  defaultValue={agreement?.paymentTermsDays ?? 30}
                />
              </label>
              <label className="field">
                GST on commission (%)
                <input
                  type="number"
                  name="gstPercent"
                  step="0.01"
                  min="0"
                  max="28"
                  defaultValue={agreement ? agreement.gstBps / 100 : 18}
                />
              </label>
              <label className="field">
                TDS %
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max="20"
                  value={tdsPercent}
                  onChange={(e) => setTdsPercent(e.target.value)}
                />
              </label>
              <label className="field">
                Signed document ref
                <input
                  maxLength={400}
                  placeholder="e.g. SIGNED-MOU-2026-04"
                  value={documentRef}
                  onChange={(e) => setDocumentRef(e.target.value)}
                />
              </label>
              <label className="field">
                Expiry alert days
                <input
                  type="number"
                  min="1"
                  max="365"
                  value={expiryAlertDays}
                  onChange={(e) => setExpiryAlertDays(e.target.value)}
                />
              </label>
              <label className="field">
                Valid from
                <input
                  type="date"
                  name="effectiveFrom"
                  required
                  defaultValue={(
                    agreement?.effectiveFrom || data.now
                  ).slice(0, 10)}
                />
              </label>
              <label className="field">
                Valid until <small>Optional</small>
                <input
                  type="date"
                  name="validTo"
                  defaultValue={agreement?.validTo?.slice(0, 10) || ""}
                />
              </label>
              <label className="field">
                Status
                <select
                  name="status"
                  defaultValue={agreement?.status || "Active"}
                >
                  <option>Active</option>
                  <option>Paused</option>
                </select>
              </label>
            </div>

            {commissionType === "Slab" && (
              <div
                style={{
                  border: "1px solid #dfe8d6",
                  borderRadius: 9,
                  padding: 12,
                  background: "#f8fbf3",
                  marginBottom: 12,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    marginBottom: 8,
                  }}
                >
                  <div>
                    <b style={{ fontSize: 12, color: "#4e7146" }}>
                      Commission Slabs (contiguous unit tiers)
                    </b>
                    <small
                      style={{
                        display: "block",
                        fontSize: 10,
                        color: "#7f9473",
                      }}
                    >
                      Leave Max units blank on the final tier for open-ended
                      volume.
                    </small>
                  </div>
                  <button
                    type="button"
                    className="btn secondary mini-btn"
                    onClick={() => {
                      const prev = slabs[slabs.length - 1];
                      const nextMin =
                        prev && prev.maxUnits
                          ? String(Number(prev.maxUnits) + 1)
                          : String(
                              (prev ? Number(prev.minUnits) || 1 : 0) + 5,
                            );
                      setSlabs([
                        ...slabs,
                        {
                          minUnits: nextMin,
                          maxUnits: "",
                          ratePercent: prev ? prev.ratePercent : "2.50",
                        },
                      ]);
                    }}
                  >
                    <Plus size={12} />
                    Add slab
                  </button>
                </div>
                <div
                  style={{ display: "flex", flexDirection: "column", gap: 6 }}
                >
                  {slabs.map((s, idx) => (
                    <div
                      key={idx}
                      style={{
                        display: "grid",
                        gridTemplateColumns: "1fr 1fr 1fr 32px",
                        gap: 8,
                        alignItems: "end",
                      }}
                    >
                      <label className="field" style={{ margin: 0 }}>
                        Min units
                        <input
                          type="number"
                          min="1"
                          required
                          value={s.minUnits}
                          onChange={(e) =>
                            setSlabs(
                              slabs.map((x, j) =>
                                j === idx
                                  ? { ...x, minUnits: e.target.value }
                                  : x,
                              ),
                            )
                          }
                        />
                      </label>
                      <label className="field" style={{ margin: 0 }}>
                        Max units
                        <input
                          type="number"
                          min="1"
                          placeholder="∞"
                          value={s.maxUnits}
                          onChange={(e) =>
                            setSlabs(
                              slabs.map((x, j) =>
                                j === idx
                                  ? { ...x, maxUnits: e.target.value }
                                  : x,
                              ),
                            )
                          }
                        />
                      </label>
                      <label className="field" style={{ margin: 0 }}>
                        Rate (%)
                        <input
                          type="number"
                          step="0.01"
                          min="0.01"
                          max="20"
                          required
                          value={s.ratePercent}
                          onChange={(e) =>
                            setSlabs(
                              slabs.map((x, j) =>
                                j === idx
                                  ? { ...x, ratePercent: e.target.value }
                                  : x,
                              ),
                            )
                          }
                        />
                      </label>
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label={`Remove slab ${idx + 1}`}
                        disabled={slabs.length === 1}
                        onClick={() =>
                          setSlabs(slabs.filter((_, j) => j !== idx))
                        }
                      >
                        <X size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <label className="field">
              Agreement terms
              <textarea
                name="terms"
                rows={4}
                maxLength={3000}
                defaultValue={agreement?.terms}
                placeholder="Commission slabs, exclusions, cancellation clawback, documents required with the invoice..."
              />
            </label>

            {clash && (
              <div className="form-tip warn">
                <ShieldCheck size={15} />
                <span>
                  <b>
                    An active {(clash.rateBps / 100).toFixed(2)}% agreement
                    already covers {scope || "all projects"} for these dates.
                  </b>{" "}
                  Tick the option below to replace it — the old agreement is
                  paused and kept for history, so earlier bookings stay valued
                  at the rate that applied when they were sold.
                </span>
              </div>
            )}
            {clash && (
              <label className="checkbox-label">
                <input type="checkbox" name="supersede" defaultChecked />
                <span>
                  Replace the existing {(clash.rateBps / 100).toFixed(2)}%
                  agreement (it will be paused, not deleted)
                </span>
              </label>
            )}
            <div className="form-tip">
              <HandCoins size={15} />
              Example: a ₹1 Cr sale earns {inr(sampleBase)} commission +{" "}
              {inr(sampleBase * 0.18)} GST (TDS{" "}
              {inr((sampleBase * Number(tdsPercent || 0)) / 100)}).
            </div>
          </fieldset>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
        </div>
        <div className="modal-footer">
          <button type="button" className="btn secondary" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={busy}>
            <FileSignature size={14} />
            Save agreement
          </button>
        </div>
      </form>
    </Modal>
  );
}
