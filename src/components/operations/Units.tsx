"use client";
import { useMemo, useState } from "react";
import {
  Building2,
  Grid2x2,
  KeyRound,
  Plus,
  TableProperties,
  Trash2,
  Upload,
} from "lucide-react";
import { agreementHealth, inr } from "@/lib/finance-model";
import { money } from "@/lib/model";
import { COMMISSION_STATUSES } from "@/lib/operations-model";
import type { UnitView } from "@/lib/units-model";
import { useCRM } from "../context";
import { Heading } from "../WorkPages";
import UnitMatrix from "../partners/UnitMatrix";
import {
  AddUnitDialog,
  BulkCreateUnitsDialog,
  effectiveUnitPrice,
  UnitActionModal,
  unitStatusTone,
} from "../partners/UnitDialogs";

export default function UnitsPage() {
  const { data, act, busy } = useCRM();
  const units = data.operations.units;
  const props = data.properties;
  const [propertyId, setPropertyId] = useState<number>(0);
  const [view, setView] = useState<"matrix" | "table">("matrix");
  const [activeUnitId, setActiveUnitId] = useState<number | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [showBulk, setShowBulk] = useState(false);

  const canCommission = data.permissions.manageCommission;
  const mine = useMemo(
    () => (propertyId === 0 ? units : units.filter((u) => u.propertyId === propertyId)),
    [units, propertyId],
  );
  const count = (s: UnitView["status"]) =>
    mine.filter((u) => u.status === s).length;
  const accrued = mine
    .filter((u) => ["Accrued", "Invoiced"].includes(u.commissionStatus))
    .reduce((n, u) => n + u.commissionAmount, 0);
  const prop = props.find((p) => p.id === propertyId);
  const agreement = data.operations.commissionAgreements.find(
    (a) => a.developerId === prop?.developerId && a.status === "Active",
  );
  const nowRef = data.now ? Date.parse(data.now) : undefined;
  const health = agreement ? agreementHealth(agreement, nowRef) : null;
  const leadName = (id: number | null) =>
    data.leads.find((l) => l.id === id)?.name || "—";

  const activeUnit =
    activeUnitId !== null
      ? units.find((u) => u.id === activeUnitId) ?? null
      : null;

  return (
    <div className="page-enter">
      <Heading
        title="Unit inventory"
        description="Tower/floor stacking matrix and table inventory — book units, manage holds, verify collection milestones, and track developer commissions."
      >
        {props.length > 0 && data.permissions.manageInventory && (
          <>
            <button
              className="btn secondary"
              onClick={() => setShowBulk(true)}
            >
              <Upload size={14} />
              Bulk Grid / CSV Create
            </button>
            <button className="btn primary" onClick={() => setShowAdd(true)}>
              <Plus size={15} />
              Add Unit
            </button>
          </>
        )}
      </Heading>

      {!props.length ? (
        <div className="finance-empty">
          <span>
            <Building2 size={25} />
          </span>
          <h3>Add a project first</h3>
          <p>
            Create a property in Property inventory, then add its units here.
          </p>
        </div>
      ) : (
        <>
          <div className="rera-controls" style={{ flexWrap: "wrap" }}>
            <label className="select-wrap">
              <select
                aria-label="Project"
                value={propertyId}
                onChange={(e) => setPropertyId(Number(e.target.value))}
              >
                <option value={0}>All properties ({units.length})</option>
                {props.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.projectName || p.name}
                  </option>
                ))}
              </select>
            </label>
            <span className="soft-badge green">
              {count("Available")} available
            </span>
            <span className="soft-badge">{count("On hold")} on hold</span>
            <span className="soft-badge">{count("Booked")} booked</span>
            <span className="soft-badge">{count("Sold")} sold</span>
            {canCommission && (
              <span className="soft-badge">Commission {money(accrued)}</span>
            )}
            <div
              className="segmented-choice"
              style={{ marginLeft: "auto" }}
            >
              <button
                type="button"
                className={view === "matrix" ? "active" : ""}
                onClick={() => setView("matrix")}
              >
                <Grid2x2
                  size={12}
                  style={{ marginRight: 4, verticalAlign: "middle" }}
                />
                Stacking matrix
              </button>
              <button
                type="button"
                className={view === "table" ? "active" : ""}
                onClick={() => setView("table")}
              >
                <TableProperties
                  size={12}
                  style={{ marginRight: 4, verticalAlign: "middle" }}
                />
                Table view
              </button>
            </div>
          </div>

          {canCommission && (
            <p className="muted" style={{ marginBottom: 12 }}>
              {agreement
                ? `Agreement (${agreement.mandateType || "Open"} · ${agreement.commissionType || "Percentage"}): ${
                    agreement.commissionType === "Flat"
                      ? inr(agreement.flatAmount || 0)
                      : `${(agreement.rateBps / 100).toFixed(2)}% of ${agreement.basis.toLowerCase()}`
                  } · ${agreement.payoutTrigger} · TDS ${(agreement.tdsBps ?? 0) / 100}% · ${health}`
                : "No active agreement for this developer — commission will not accrue until one is added in Developer partners."}
            </p>
          )}

          {view === "matrix" ? (
            <UnitMatrix
              selectedPropertyId={propertyId}
              onSelectPropertyId={setPropertyId}
              showPropertyFilter={false}
            />
          ) : (
            <section className="panel operations-table-panel">
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Unit</th>
                      <th>Config</th>
                      <th>Base / List Price</th>
                      <th>Status</th>
                      <th>Collection Milestone</th>
                      <th>Buyer</th>
                      {canCommission && <th>Commission</th>}
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {mine.map((u) => {
                      const effective = effectiveUnitPrice(u);
                      return (
                        <tr key={u.id}>
                          <td>
                            <b>{u.unitNo}</b>
                            <small className="cell-sub">
                              {[
                                u.tower && `Tower ${u.tower}`,
                                u.floor && `Floor ${u.floor}`,
                                u.facing,
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                            </small>
                          </td>
                          <td>
                            {u.config || "—"}
                            {u.carpetSqft > 0 && (
                              <small className="cell-sub">
                                {u.carpetSqft} sq ft
                              </small>
                            )}
                          </td>
                          <td>
                            <b>
                              {u.agreementValue || effective
                                ? inr(u.agreementValue || effective)
                                : "—"}
                            </b>
                            {u.basePrice > 0 && (
                              <small className="cell-sub">
                                Base {inr(u.basePrice)}
                              </small>
                            )}
                          </td>
                          <td>
                            <span
                              className={`finance-status ${unitStatusTone(u.status)}`}
                            >
                              <i />
                              {u.status}
                            </span>
                          </td>
                          <td>
                            <span className="soft-badge">
                              {u.collectionMilestone || "None"}
                            </span>
                          </td>
                          <td>{leadName(u.buyerLeadId)}</td>
                          {canCommission && (
                            <td>
                              {u.commissionAmount ? (
                                <>
                                  <b>{money(u.commissionAmount)}</b>
                                  <label className="select-wrap">
                                    <select
                                      aria-label={`Commission status for ${u.unitNo}`}
                                      value={u.commissionStatus}
                                      disabled={busy}
                                      onChange={(e) =>
                                        e.target.value &&
                                        act("unit.commission", {
                                          id: u.id,
                                          unitId: u.id,
                                          status: e.target.value,
                                        })
                                      }
                                    >
                                      <option value="">Not yet payable</option>
                                      {COMMISSION_STATUSES.filter((c) => c !== "Pending milestone").map((c) => (
                                        <option key={c}>{c}</option>
                                      ))}
                                    </select>
                                  </label>
                                </>
                              ) : (
                                "—"
                              )}
                            </td>
                          )}
                          <td className="nowrap">
                            <button
                              className="text-action"
                              onClick={() => setActiveUnitId(u.id)}
                            >
                              <KeyRound size={12} />
                              Manage
                            </button>{" "}
                            {u.status === "Available" &&
                              data.permissions.manageInventory && (
                                <button
                                  className="icon-btn"
                                  aria-label={`Delete unit ${u.unitNo}`}
                                  disabled={busy}
                                  onClick={() =>
                                    act("unit.delete", {
                                      unitId: u.id,
                                      expectedLockVersion: u.lockVersion,
                                    })
                                  }
                                >
                                  <Trash2 size={13} />
                                </button>
                              )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {!mine.length && (
                <div className="finance-empty">
                  <h3>No units yet</h3>
                  <p>
                    Use Add Unit or Bulk Grid / CSV Create above to populate
                    units for this project.
                  </p>
                </div>
              )}
            </section>
          )}
        </>
      )}

      {activeUnit && (
        <UnitActionModal
          unit={activeUnit}
          onClose={() => setActiveUnitId(null)}
        />
      )}
      {showAdd && (
        <AddUnitDialog
          defaultPropertyId={propertyId}
          onClose={() => setShowAdd(false)}
        />
      )}
      {showBulk && (
        <BulkCreateUnitsDialog
          defaultPropertyId={propertyId}
          onClose={() => setShowBulk(false)}
        />
      )}
    </div>
  );
}
