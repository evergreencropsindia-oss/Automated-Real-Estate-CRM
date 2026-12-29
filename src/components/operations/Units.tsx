"use client";

import { useMemo, useState } from "react";
import {
  ArrowLeft,
  Building2,
  Grid2x2,
  Heart,
  KeyRound,
  Layers3,
  MapPin,
  Pencil,
  Plus,
  Search,
  TableProperties,
  Trash2,
  Upload,
} from "lucide-react";
import { agreementHealth, inr } from "@/lib/finance-model";
import { money, PROPERTY_CATEGORIES } from "@/lib/model";
import { COMMISSION_STATUSES } from "@/lib/operations-model";
import { UNIT_STATUSES, type UnitStatus, type UnitView } from "@/lib/units-model";
import { useCRM } from "../context";
import { ExportExcelButton } from "../ui";
import { Heading } from "../WorkPages";
import UnitMatrix from "../partners/UnitMatrix";
import {
  AddUnitDialog,
  BulkCreateUnitsDialog,
  effectiveUnitPrice,
  UnitActionModal,
  unitStatusTone,
} from "../partners/UnitDialogs";
import AddPropertyWizard from "./AddPropertyWizard";

export default function UnitsPage() {
  const { data, act, open, busy } = useCRM();
  const units = data.operations.units;
  const props = data.properties;
  const developers = data.operations.developers;

  const [selectedPropertyId, setSelectedPropertyId] = useState<number | null>(
    null,
  );
  const [activeUnitId, setActiveUnitId] = useState<number | null>(null);
  const [showWizard, setShowWizard] = useState(false);
  const [showAddUnit, setShowAddUnit] = useState(false);
  const [showBulk, setShowBulk] = useState(false);

  // All Properties filters
  const [propQuery, setPropQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [developerFilter, setDeveloperFilter] = useState("all");

  // Property Detail controls (table view + shared view toggle)
  const [view, setView] = useState<"matrix" | "table">("matrix");
  const [tableStatusFilter, setTableStatusFilter] = useState<string>("all");
  const [tableTowerFilter, setTableTowerFilter] = useState<string>("all");
  const [tableQuery, setTableQuery] = useState("");

  const isChannelPartner = data.currentMember.role === "Channel Partner";
  const canManageInventory =
    !isChannelPartner && data.permissions.manageInventory;
  const canCommission = data.permissions.manageCommission;
  const canExport = data.permissions.exportData;

  const devById = useMemo(
    () => new Map(developers.map((d) => [d.id, d])),
    [developers],
  );
  const leadById = useMemo(
    () => new Map(data.leads.map((l) => [l.id, l])),
    [data.leads],
  );
  const clientById = useMemo(
    () => new Map(data.clients.map((c) => [c.id, c])),
    [data.clients],
  );

  const unitsByPropId = useMemo(() => {
    const map = new Map<number, UnitView[]>();
    for (const u of units) {
      const list = map.get(u.propertyId) ?? [];
      list.push(u);
      map.set(u.propertyId, list);
    }
    return map;
  }, [units]);

  const totalKpis = useMemo(() => {
    let available = 0;
    let onHold = 0;
    let booked = 0;
    let sold = 0;
    let interestedBuyers = 0;
    for (const u of units) {
      if (u.status === "Available") available++;
      else if (u.status === "On hold") onHold++;
      else if (u.status === "Booked") booked++;
      else if (u.status === "Sold") sold++;
      interestedBuyers += u.interestedCount ?? 0;
    }
    return {
      properties: props.length,
      totalUnits: units.length,
      available,
      onHold,
      booked,
      sold,
      interestedBuyers,
    };
  }, [props.length, units]);

  const filteredProps = useMemo(() => {
    const q = propQuery.trim().toLowerCase();
    return props.filter((p) => {
      if (categoryFilter !== "all" && p.category !== categoryFilter) {
        return false;
      }
      if (
        developerFilter !== "all" &&
        String(p.developerId ?? "") !== developerFilter
      ) {
        return false;
      }
      if (q) {
        const devName = p.developerId ? devById.get(p.developerId)?.name || "" : "";
        const hay = `${p.name} ${p.projectName} ${p.location} ${p.city} ${p.reraNumber} ${p.phase} ${devName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [props, propQuery, categoryFilter, developerFilter, devById]);

  const selectedProperty =
    selectedPropertyId !== null
      ? props.find((p) => p.id === selectedPropertyId) ?? null
      : null;

  const activeUnit =
    activeUnitId !== null
      ? units.find((u) => u.id === activeUnitId) ?? null
      : null;

  const propUnits = useMemo(
    () =>
      selectedProperty ? unitsByPropId.get(selectedProperty.id) ?? [] : [],
    [selectedProperty, unitsByPropId],
  );

  const propUnitCounts = useMemo(() => {
    const counts: Record<UnitStatus, number> & { Interested: number } = {
      Available: 0,
      "On hold": 0,
      Booked: 0,
      Sold: 0,
      Interested: 0,
    };
    for (const u of propUnits) {
      counts[u.status] = (counts[u.status] || 0) + 1;
      if ((u.interestedCount ?? 0) > 0) counts.Interested++;
    }
    return counts;
  }, [propUnits]);

  const propTowers = useMemo(
    () =>
      Array.from(
        new Set(propUnits.map((u) => (u.tower || "Main").trim() || "Main")),
      ).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
    [propUnits],
  );

  const filteredTableUnits = useMemo(() => {
    const q = tableQuery.trim().toLowerCase();
    return propUnits.filter((u) => {
      const t = (u.tower || "Main").trim() || "Main";
      if (tableTowerFilter !== "all" && t !== tableTowerFilter) return false;
      if (tableStatusFilter === "Interested") {
        if ((u.interestedCount ?? 0) <= 0) return false;
      } else if (tableStatusFilter !== "all" && u.status !== tableStatusFilter) {
        return false;
      }
      if (q) {
        const buyer = u.buyerLeadId
          ? leadById.get(u.buyerLeadId)?.name || ""
          : u.clientId
            ? clientById.get(u.clientId)?.name || ""
            : "";
        const hay = `${u.unitNo} ${u.tower} ${u.floor} ${u.config} ${u.facing} ${u.category || ""} ${u.type || ""} ${buyer}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    propUnits,
    tableTowerFilter,
    tableStatusFilter,
    tableQuery,
    leadById,
    clientById,
  ]);

  const propDeveloper = selectedProperty?.developerId
    ? devById.get(selectedProperty.developerId)
    : undefined;
  const agreement = selectedProperty?.developerId
    ? data.operations.commissionAgreements.find(
        (a) =>
          a.developerId === selectedProperty.developerId &&
          a.status === "Active",
      )
    : undefined;
  const nowRef = data.now ? Date.parse(data.now) : undefined;
  const health = agreement ? agreementHealth(agreement, nowRef) : null;
  const propPhotos = useMemo(
    () =>
      selectedProperty
        ? data.operations.propertyPhotos
            .filter((ph) => ph.propertyId === selectedProperty.id)
            .sort((a, b) => a.sortOrder - b.sortOrder)
        : [],
    [selectedProperty, data.operations.propertyPhotos],
  );

  const buyerLabel = (u: UnitView) => {
    if (u.buyerLeadId) return leadById.get(u.buyerLeadId)?.name || "—";
    if (u.clientId) return clientById.get(u.clientId)?.name || "—";
    return "—";
  };

  const accruedCommission = propUnits
    .filter((u) => ["Accrued", "Invoiced"].includes(u.commissionStatus))
    .reduce((n, u) => n + u.commissionAmount, 0);

  return (
    <div className="page-enter">
      <Heading
        title="Unit inventory"
        description={
          selectedProperty
            ? `${selectedProperty.projectName || selectedProperty.name} — floor & unit stacking matrix, sales pricing, amenities, payment milestones, and buyer interest.`
            : "Property-first unit inventory — browse all projects, create new properties with auto-generated floors & units, and drill down into sales-ready unit details."
        }
      >
        {canExport && (
          <ExportExcelButton
            filename="estateflow-units"
            dataset="units"
            label="Export Units"
          />
        )}
        {!selectedProperty && canManageInventory && (
          <button
            className="btn primary"
            onClick={() => setShowWizard(true)}
          >
            <Plus size={15} />
            Add Property
          </button>
        )}
        {selectedProperty && canManageInventory && (
          <>
            <button
              className="btn secondary"
              onClick={() =>
                open({ kind: "editProperty", id: selectedProperty.id })
              }
            >
              <Pencil size={14} />
              Edit Property
            </button>
            <button
              className="btn secondary"
              onClick={() => setShowBulk(true)}
            >
              <Upload size={14} />
              Bulk Create
            </button>
            <button
              className="btn primary"
              onClick={() => setShowAddUnit(true)}
            >
              <Plus size={15} />
              Add Unit
            </button>
          </>
        )}
      </Heading>

      {!selectedProperty ? (
        <>
          <div className="units-kpi-strip">
            <div className="units-kpi-card">
              <small>Properties</small>
              <b>{totalKpis.properties}</b>
              <span>Active projects</span>
            </div>
            <div className="units-kpi-card">
              <small>Total Units</small>
              <b>{totalKpis.totalUnits}</b>
              <span>Across all floors</span>
            </div>
            <div className="units-kpi-card">
              <small>Available</small>
              <b style={{ color: "#166534" }}>{totalKpis.available}</b>
              <span>Ready to pitch</span>
            </div>
            <div className="units-kpi-card">
              <small>On hold</small>
              <b style={{ color: "#4b5563" }}>{totalKpis.onHold}</b>
              <span>Token pending</span>
            </div>
            <div className="units-kpi-card">
              <small>Booked</small>
              <b style={{ color: "#92400e" }}>{totalKpis.booked}</b>
              <span>Agreement stage</span>
            </div>
            <div className="units-kpi-card">
              <small>Sold</small>
              <b style={{ color: "#1e40af" }}>{totalKpis.sold}</b>
              <span>Registered</span>
            </div>
            <div className="units-kpi-card">
              <small>Interested</small>
              <b style={{ color: "#9d174d" }}>{totalKpis.interestedBuyers}</b>
              <span>Buyer marks</span>
            </div>
          </div>

          <div
            className="rera-controls"
            style={{ flexWrap: "wrap", marginBottom: 16 }}
          >
            <label className="search-box" style={{ flex: "1 1 240px" }}>
              <Search size={15} />
              <input
                aria-label="Search properties"
                placeholder="Search project, locality, city, RERA…"
                value={propQuery}
                onChange={(e) => setPropQuery(e.target.value)}
              />
            </label>
            <label className="select-wrap">
              <select
                aria-label="Filter by category"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
              >
                <option value="all">All categories</option>
                {PROPERTY_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            <label className="select-wrap">
              <select
                aria-label="Filter by developer"
                value={developerFilter}
                onChange={(e) => setDeveloperFilter(e.target.value)}
              >
                <option value="all">All developers</option>
                {developers.map((d) => (
                  <option key={d.id} value={String(d.id)}>
                    {d.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {!props.length ? (
            <div className="finance-empty">
              <span>
                <Building2 size={25} />
              </span>
              <h3>No properties yet</h3>
              <p>
                Use Add Property to create a project, generate its floors and
                units in 4 guided steps, and start selling.
              </p>
              {canManageInventory && (
                <button
                  className="btn primary"
                  onClick={() => setShowWizard(true)}
                >
                  <Plus size={15} />
                  Add Property
                </button>
              )}
            </div>
          ) : !filteredProps.length ? (
            <div className="finance-empty">
              <span>
                <Search size={24} />
              </span>
              <h3>No properties match your filters</h3>
              <p>Try clearing the search query, category, or developer filter.</p>
            </div>
          ) : (
            <div className="units-property-grid">
              {filteredProps.map((prop) => {
                const pUnits = unitsByPropId.get(prop.id) ?? [];
                const avail = pUnits.filter((u) => u.status === "Available").length;
                const hold = pUnits.filter((u) => u.status === "On hold").length;
                const booked = pUnits.filter((u) => u.status === "Booked").length;
                const sold = pUnits.filter((u) => u.status === "Sold").length;
                const interestedTotal = pUnits.reduce(
                  (n, u) => n + (u.interestedCount ?? 0),
                  0,
                );
                const prices = pUnits
                  .map((u) => u.agreementValue || effectiveUnitPrice(u))
                  .filter((v) => v > 0);
                const minPrice = prices.length ? Math.min(...prices) : prop.price;
                const maxPrice = prices.length ? Math.max(...prices) : prop.price;
                const priceSummary =
                  minPrice > 0
                    ? maxPrice > minPrice
                      ? `${inr(minPrice)} – ${inr(maxPrice)}`
                      : inr(minPrice)
                    : prop.price > 0
                      ? money(prop.price)
                      : "Price TBD";
                const dev = prop.developerId
                  ? devById.get(prop.developerId)
                  : undefined;
                const floorCount =
                  prop.totalFloors ||
                  new Set(
                    pUnits
                      .map((u) => u.floor.trim())
                      .filter(Boolean),
                  ).size ||
                  0;

                return (
                  <button
                    key={prop.id}
                    type="button"
                    className="units-property-card"
                    onClick={() => {
                      setSelectedPropertyId(prop.id);
                      setTableStatusFilter("all");
                      setTableTowerFilter("all");
                      setTableQuery("");
                    }}
                  >
                    <div className="units-property-cover">
                      <img
                        src={prop.image || "/images/cedar.jpg"}
                        alt={prop.name}
                      />
                      <div className="units-property-badges">
                        <span className="units-cat-pill">
                          {prop.category} · {prop.type}
                        </span>
                        <span className="units-cat-pill">
                          {pUnits.length} unit{pUnits.length === 1 ? "" : "s"}
                        </span>
                      </div>
                    </div>
                    <div className="units-property-body">
                      <div>
                        <b style={{ fontSize: 15, color: "#365734" }}>
                          {prop.projectName || prop.name}
                        </b>
                        {prop.projectName &&
                          prop.name &&
                          prop.projectName !== prop.name && (
                            <small
                              className="muted"
                              style={{ display: "block", fontSize: 11 }}
                            >
                              {prop.name}
                            </small>
                          )}
                      </div>
                      <div className="units-property-meta">
                        <span>
                          <MapPin size={12} />
                          {[prop.location, prop.city].filter(Boolean).join(", ")}
                        </span>
                        {dev && (
                          <span>
                            <Building2 size={12} />
                            {dev.name}
                            {prop.phase ? ` · ${prop.phase}` : ""}
                          </span>
                        )}
                        {!dev && prop.phase && <span>{prop.phase}</span>}
                      </div>
                      <div className="units-property-meta">
                        {prop.reraNumber && (
                          <span>RERA: {prop.reraNumber}</span>
                        )}
                        {prop.possession && (
                          <span>Possession: {prop.possession}</span>
                        )}
                        {floorCount > 0 && (
                          <span>
                            <Layers3 size={12} />
                            {floorCount} floor{floorCount === 1 ? "" : "s"}
                          </span>
                        )}
                      </div>
                      <div className="units-status-pills">
                        <span className="unit-pill avail">
                          {avail} Available
                        </span>
                        <span className="unit-pill hold">{hold} On hold</span>
                        <span className="unit-pill booked">
                          {booked} Booked
                        </span>
                        <span className="unit-pill sold">{sold} Sold</span>
                        {interestedTotal > 0 && (
                          <span className="unit-interest-badge">
                            <Heart size={10} />
                            {interestedTotal} Interested
                          </span>
                        )}
                      </div>
                      <div
                        style={{
                          marginTop: "auto",
                          paddingTop: 10,
                          borderTop: "1px solid #eef2e9",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          width: "100%",
                        }}
                      >
                        <b style={{ fontSize: 13.5, color: "#3b6539" }}>
                          {priceSummary}
                        </b>
                        <span className="text-action">Open inventory →</span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </>
      ) : (
        <>
          <div
            className="rera-controls"
            style={{ flexWrap: "wrap", marginBottom: 14 }}
          >
            <button
              type="button"
              className="btn secondary"
              onClick={() => setSelectedPropertyId(null)}
            >
              <ArrowLeft size={14} />
              All Properties
            </button>
            <label className="select-wrap">
              <select
                aria-label="Switch property"
                value={selectedProperty.id}
                onChange={(e) => {
                  setSelectedPropertyId(Number(e.target.value));
                  setTableStatusFilter("all");
                  setTableTowerFilter("all");
                  setTableQuery("");
                }}
              >
                {props.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.projectName || p.name} ({unitsByPropId.get(p.id)?.length ?? 0})
                  </option>
                ))}
              </select>
            </label>

            {canCommission && (
              <span className="soft-badge">
                Commission {money(accruedCommission)}
              </span>
            )}

            <div className="segmented-choice" style={{ marginLeft: "auto" }}>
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

          <section className="units-detail-banner">
            <div className="units-detail-cover">
              <img
                src={selectedProperty.image || "/images/cedar.jpg"}
                alt={selectedProperty.name}
              />
              {propPhotos.length > 0 && (
                <div className="units-thumb-strip">
                  {propPhotos.map((ph) => (
                    <img
                      key={ph.id}
                      src={`/api/photos?id=${ph.id}`}
                      alt={ph.caption || ph.name}
                    />
                  ))}
                </div>
              )}
            </div>
            <div>
              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  alignItems: "center",
                  gap: 8,
                }}
              >
                <span className="soft-badge green">
                  {selectedProperty.category} · {selectedProperty.type}
                </span>
                {selectedProperty.phase && (
                  <span className="soft-badge">{selectedProperty.phase}</span>
                )}
                <span className="soft-badge">
                  {propUnits.length} unit{propUnits.length === 1 ? "" : "s"}
                </span>
              </div>
              <h2
                style={{
                  fontSize: 21,
                  color: "#355933",
                  marginTop: 6,
                  letterSpacing: "-0.5px",
                }}
              >
                {selectedProperty.projectName || selectedProperty.name}
              </h2>
              <p className="muted" style={{ fontSize: 12, marginTop: 2 }}>
                {[selectedProperty.location, selectedProperty.city]
                  .filter(Boolean)
                  .join(", ")}
                {selectedProperty.description
                  ? ` — ${selectedProperty.description}`
                  : ""}
              </p>

              <div className="units-detail-facts">
                <div>
                  <small>RERA Registration</small>
                  <b>{selectedProperty.reraNumber || "—"}</b>
                </div>
                <div>
                  <small>Possession</small>
                  <b>{selectedProperty.possession || "—"}</b>
                </div>
                <div>
                  <small>Total Floors</small>
                  <b>
                    {selectedProperty.totalFloors ||
                      new Set(
                        propUnits.map((u) => u.floor.trim()).filter(Boolean),
                      ).size ||
                      "—"}
                  </b>
                </div>
                <div>
                  <small>Developer Partner</small>
                  <b>{propDeveloper?.name || "—"}</b>
                </div>
              </div>

              {canCommission && (
                <p className="muted" style={{ fontSize: 11, marginBottom: 8 }}>
                  {agreement
                    ? `Agreement (${agreement.mandateType || "Open"} · ${agreement.commissionType || "Percentage"}): ${
                        agreement.commissionType === "Flat"
                          ? inr(agreement.flatAmount || 0)
                          : `${(agreement.rateBps / 100).toFixed(2)}% of ${agreement.basis.toLowerCase()}`
                      } · ${agreement.payoutTrigger} · TDS ${(agreement.tdsBps ?? 0) / 100}% · ${health}`
                    : "No active commission agreement for this developer."}
                </p>
              )}

              {(selectedProperty.amenities?.length ?? 0) > 0 && (
                <div
                  className="wizard-amenity-chips"
                  style={{ marginBottom: 8 }}
                >
                  {selectedProperty.amenities?.map((am) => (
                    <span key={am} className="wizard-chip-btn selected">
                      {am}
                    </span>
                  ))}
                </div>
              )}

              {(selectedProperty.paymentMilestones?.length ?? 0) > 0 && (
                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    gap: 6,
                    fontSize: 10.5,
                    color: "#577153",
                  }}
                >
                  <b>Payment schedule:</b>
                  {selectedProperty.paymentMilestones?.map((m, idx) => (
                    <span key={idx} className="soft-badge">
                      {m.label} ({m.percentage}%
                      {m.dueStage ? ` · ${m.dueStage}` : ""})
                    </span>
                  ))}
                </div>
              )}
            </div>
          </section>

          {view === "matrix" ? (
            <UnitMatrix
              selectedPropertyId={selectedProperty.id}
              showPropertyFilter={false}
              showManagementActions={false}
              onSelectUnit={(u) => setActiveUnitId(u.id)}
            />
          ) : (
            <section className="panel operations-table-panel">
              <div
                className="table-toolbar"
                style={{ flexWrap: "wrap", gap: 8 }}
              >
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  <button
                    type="button"
                    className={`wizard-chip-btn ${tableStatusFilter === "all" ? "selected" : ""}`}
                    onClick={() => setTableStatusFilter("all")}
                  >
                    All ({propUnits.length})
                  </button>
                  {UNIT_STATUSES.map((st) => (
                    <button
                      key={st}
                      type="button"
                      className={`wizard-chip-btn ${tableStatusFilter === st ? "selected" : ""}`}
                      onClick={() =>
                        setTableStatusFilter((prev) =>
                          prev === st ? "all" : st,
                        )
                      }
                    >
                      {st} ({propUnitCounts[st]})
                    </button>
                  ))}
                  <button
                    type="button"
                    className="unit-interest-badge"
                    style={{
                      padding: "4px 10px",
                      cursor: "pointer",
                      boxShadow:
                        tableStatusFilter === "Interested"
                          ? "0 0 0 1px #db2777"
                          : undefined,
                    }}
                    onClick={() =>
                      setTableStatusFilter((prev) =>
                        prev === "Interested" ? "all" : "Interested",
                      )
                    }
                  >
                    <Heart size={11} />
                    Interested ({propUnitCounts.Interested})
                  </button>
                </div>

                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    gap: 8,
                    marginLeft: "auto",
                  }}
                >
                  {propTowers.length > 1 && (
                    <label className="select-wrap">
                      <select
                        aria-label="Filter by tower"
                        value={tableTowerFilter}
                        onChange={(e) => setTableTowerFilter(e.target.value)}
                      >
                        <option value="all">All towers</option>
                        {propTowers.map((t) => (
                          <option key={t} value={t}>
                            Tower {t}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <label className="search-box" style={{ minWidth: 200 }}>
                    <Search size={14} />
                    <input
                      aria-label="Search units"
                      placeholder="Unit no, config, facing, buyer…"
                      value={tableQuery}
                      onChange={(e) => setTableQuery(e.target.value)}
                    />
                  </label>
                </div>
              </div>

              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Unit</th>
                      <th>Category &amp; Config</th>
                      <th>Area &amp; Facing</th>
                      <th>Pricing</th>
                      <th>Status &amp; Interest</th>
                      <th>Collection Milestone</th>
                      <th>Buyer</th>
                      {canCommission && <th>Commission</th>}
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {filteredTableUnits.map((u) => {
                      const effective = effectiveUnitPrice(u);
                      const interestedCount = u.interestedCount ?? 0;
                      return (
                        <tr key={u.id}>
                          <td>
                            <b>{u.unitNo}</b>
                            <small className="cell-sub">
                              {[
                                u.tower && `Tower ${u.tower}`,
                                u.floor && `Floor ${u.floor}`,
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                            </small>
                          </td>
                          <td>
                            <b>
                              {u.config ||
                                u.type ||
                                selectedProperty.type ||
                                "—"}
                            </b>
                            <small className="cell-sub">
                              {u.category || selectedProperty.category} ·{" "}
                              {u.type || selectedProperty.type}
                            </small>
                          </td>
                          <td>
                            {u.carpetSqft > 0
                              ? `${u.carpetSqft} sq ft carpet`
                              : "—"}
                            <small className="cell-sub">
                              {[
                                u.superBuiltupArea > 0 &&
                                  `${u.superBuiltupArea} built-up`,
                                u.facing,
                              ]
                                .filter(Boolean)
                                .join(" · ") || "—"}
                            </small>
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
                            <div
                              style={{
                                display: "flex",
                                flexWrap: "wrap",
                                gap: 4,
                                alignItems: "center",
                              }}
                            >
                              <span
                                className={`finance-status ${unitStatusTone(u.status)}`}
                              >
                                <i />
                                {u.status}
                              </span>
                              {interestedCount > 0 && (
                                <span className="unit-interest-badge">
                                  <Heart size={9} />
                                  Interested ({interestedCount})
                                </span>
                              )}
                            </div>
                          </td>
                          <td>
                            <span className="soft-badge">
                              {u.collectionMilestone || "None"}
                            </span>
                          </td>
                          <td>{buyerLabel(u)}</td>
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
                                      {COMMISSION_STATUSES.filter(
                                        (c) => c !== "Pending milestone",
                                      ).map((c) => (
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
                              Details
                            </button>{" "}
                            {u.status === "Available" && canManageInventory && (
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
              {!filteredTableUnits.length && (
                <div className="finance-empty">
                  <h3>
                    {propUnits.length
                      ? "No units match this filter"
                      : "No units yet"}
                  </h3>
                  <p>
                    {propUnits.length
                      ? "Try clearing the search or status filter."
                      : "Use Add Unit or Bulk Create above to populate units for this project."}
                  </p>
                </div>
              )}
            </section>
          )}
        </>
      )}

      {activeUnit && (
        <UnitActionModal
          key={activeUnit.id}
          unit={activeUnit}
          onClose={() => setActiveUnitId(null)}
        />
      )}
      {showWizard && (
        <AddPropertyWizard
          onClose={() => setShowWizard(false)}
          onCreated={(newPropId) => setSelectedPropertyId(newPropId)}
        />
      )}
      {showAddUnit && (
        <AddUnitDialog
          defaultPropertyId={selectedProperty?.id}
          onClose={() => setShowAddUnit(false)}
        />
      )}
      {showBulk && (
        <BulkCreateUnitsDialog
          defaultPropertyId={selectedProperty?.id}
          onClose={() => setShowBulk(false)}
        />
      )}
    </div>
  );
}
