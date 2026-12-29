"use client";

import { useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Award,
  Building2,
  CalendarDays,
  CheckCircle2,
  Compass,
  Grid2x2,
  Handshake,
  Heart,
  HeartOff,
  KeyRound,
  Layers3,
  Lock,
  MapPin,
  Maximize,
  PauseCircle,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  TableProperties,
  UserCheck,
  UserRoundPlus,
  X,
} from "lucide-react";
import { inr } from "@/lib/finance-model";
import {
  PROPERTY_CATEGORIES,
  dateLabel,
  money,
  type Client,
  type Property,
} from "@/lib/model";
import { roleLabel } from "@/lib/permissions";
import {
  UNIT_STATUSES,
  type UnitStatus,
  type UnitView,
} from "@/lib/units-model";
import { useCRM } from "../context";
import UnitMatrix from "../partners/UnitMatrix";
import {
  effectiveUnitPrice,
  unitStatusTone,
} from "../partners/UnitDialogs";
import { Avatar, Empty, Modal } from "../ui";
import { SearchBox } from "../WorkPages";

interface BuyerUnitExplorerProps {
  selectedBuyerId: number | null;
  onSelectBuyerId: (id: number | null) => void;
}

function getFloorCount(prop: Property, propUnits: UnitView[]): number {
  if (prop.totalFloors && prop.totalFloors > 0) return prop.totalFloors;
  if (prop.floorPlan && prop.floorPlan.length > 0) return prop.floorPlan.length;
  const distinctFloors = new Set(
    propUnits.map((u) => u.floor.trim()).filter(Boolean),
  );
  return distinctFloors.size || 1;
}

function unitMatchesBuyer(unit: UnitView, buyer: Client): boolean {
  const price = unit.agreementValue || effectiveUnitPrice(unit);
  const budgetOk = !buyer.budget || !price || price <= buyer.budget;
  const bedsOk =
    !buyer.beds ||
    !unit.config ||
    unit.config.toLowerCase().includes(`${buyer.beds} bhk`) ||
    unit.config.toLowerCase().includes(`${buyer.beds}bhk`) ||
    unit.config.includes(String(buyer.beds));
  const area = unit.superBuiltupArea || unit.carpetSqft;
  const areaOk = !buyer.area || !area || area >= buyer.area;
  return budgetOk && bedsOk && areaOk;
}

function propertyMatchesBuyer(
  prop: Property,
  buyer: Client,
  propUnits: UnitView[],
): boolean {
  const locText = `${prop.location} ${prop.city} ${prop.projectName} ${prop.name}`.toLowerCase();
  const locationOk =
    !buyer.location || locText.includes(buyer.location.toLowerCase());
  if (!locationOk) return false;

  if (propUnits.length > 0) {
    return propUnits.some(
      (u) => u.status === "Available" && unitMatchesBuyer(u, buyer),
    );
  }
  const budgetOk = !buyer.budget || !prop.price || prop.price <= buyer.budget;
  const bedsOk = !buyer.beds || !prop.beds || prop.beds === buyer.beds;
  const areaOk = !buyer.area || !prop.area || prop.area >= buyer.area;
  return budgetOk && bedsOk && areaOk;
}

function buyerRelationToUnit(
  unit: UnitView,
  buyerId: number,
  buyerLeadIds: Set<number>,
): {
  isInterested: boolean;
  primaryRelation: UnitStatus | null;
} {
  const isInterested = (unit.interestedBuyers ?? []).some(
    (ib) =>
      ib.clientId === buyerId ||
      (ib.leadId !== null && buyerLeadIds.has(ib.leadId)),
  );
  const ownsUnit =
    unit.clientId === buyerId ||
    (unit.buyerLeadId !== null && buyerLeadIds.has(unit.buyerLeadId));
  return {
    isInterested,
    primaryRelation: ownsUnit ? unit.status : null,
  };
}

export default function BuyerUnitExplorer({
  selectedBuyerId,
  onSelectBuyerId,
}: BuyerUnitExplorerProps) {
  const { data, open, act, busy } = useCRM();
  const [buyerSearch, setBuyerSearch] = useState("");
  const [selectedPropertyId, setSelectedPropertyId] = useState<number | null>(
    null,
  );
  const [propQuery, setPropQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("All categories");
  const [developerFilter, setDeveloperFilter] = useState("All developers");
  const [onlyMatches, setOnlyMatches] = useState(false);

  const [detailView, setDetailView] = useState<"matrix" | "table">("matrix");
  const [unitStatusFilter, setUnitStatusFilter] = useState<string>("all");
  const [unitTowerFilter, setUnitTowerFilter] = useState<string>("all");
  const [unitQuery, setUnitQuery] = useState("");
  const [activeUnitId, setActiveUnitId] = useState<number | null>(null);

  const perms = data.permissions;
  const isChannelPartner = data.currentMember.role === "Channel Partner";

  const activeBuyer = useMemo(
    () =>
      selectedBuyerId !== null
        ? data.clients.find((c) => c.id === selectedBuyerId) ?? null
        : null,
    [data.clients, selectedBuyerId],
  );

  const activeBuyerLeadIds = useMemo(() => {
    if (!activeBuyer) return new Set<number>();
    return new Set(
      data.leads
        .filter((l) => l.clientId === activeBuyer.id)
        .map((l) => l.id),
    );
  }, [activeBuyer, data.leads]);

  const filteredBuyers = useMemo(() => {
    const q = buyerSearch.trim().toLowerCase();
    if (!q) return data.clients;
    return data.clients.filter((c) =>
      `${c.name} ${c.phone} ${c.email} ${c.location} ${c.company}`
        .toLowerCase()
        .includes(q),
    );
  }, [data.clients, buyerSearch]);

  const unitsByProperty = useMemo(() => {
    const map = new Map<number, UnitView[]>();
    for (const u of data.operations.units) {
      const arr = map.get(u.propertyId);
      if (arr) arr.push(u);
      else map.set(u.propertyId, [u]);
    }
    return map;
  }, [data.operations.units]);

  const devById = useMemo(
    () => new Map(data.operations.developers.map((d) => [d.id, d])),
    [data.operations.developers],
  );

  const leadById = useMemo(
    () => new Map(data.leads.map((l) => [l.id, l])),
    [data.leads],
  );

  const clientById = useMemo(
    () => new Map(data.clients.map((c) => [c.id, c])),
    [data.clients],
  );

  const filteredProperties = useMemo(() => {
    const q = propQuery.trim().toLowerCase();
    return data.properties.filter((p) => {
      if (categoryFilter !== "All categories" && p.category !== categoryFilter)
        return false;
      if (
        developerFilter !== "All developers" &&
        String(p.developerId ?? "") !== developerFilter
      )
        return false;
      const pUnits = unitsByProperty.get(p.id) ?? [];
      if (onlyMatches && activeBuyer && !propertyMatchesBuyer(p, activeBuyer, pUnits))
        return false;
      if (!q) return true;
      const devName = p.developerId ? devById.get(p.developerId)?.name || "" : "";
      return `${p.name} ${p.projectName} ${p.location} ${p.city} ${p.reraNumber} ${p.category} ${p.type} ${devName}`
        .toLowerCase()
        .includes(q);
    });
  }, [
    data.properties,
    categoryFilter,
    developerFilter,
    onlyMatches,
    activeBuyer,
    unitsByProperty,
    propQuery,
    devById,
  ]);

  const selectedProperty = useMemo(
    () =>
      selectedPropertyId !== null
        ? data.properties.find((p) => p.id === selectedPropertyId) ?? null
        : null,
    [data.properties, selectedPropertyId],
  );

  const propertyUnits = useMemo(
    () =>
      selectedProperty
        ? unitsByProperty.get(selectedProperty.id) ?? []
        : [],
    [selectedProperty, unitsByProperty],
  );

  const propertyTowers = useMemo(
    () =>
      Array.from(
        new Set(
          propertyUnits.map((u) => (u.tower || "Main").trim() || "Main"),
        ),
      ).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
    [propertyUnits],
  );

  const filteredPropertyUnits = useMemo(() => {
    const q = unitQuery.trim().toLowerCase();
    return propertyUnits.filter((u) => {
      const tower = (u.tower || "Main").trim() || "Main";
      if (unitTowerFilter !== "all" && tower !== unitTowerFilter) return false;
      if (unitStatusFilter === "Interested") {
        if ((u.interestedCount ?? 0) <= 0) return false;
      } else if (unitStatusFilter !== "all" && u.status !== unitStatusFilter) {
        return false;
      }
      if (!q) return true;
      const buyerName =
        (u.clientId ? clientById.get(u.clientId)?.name : "") ||
        (u.buyerLeadId ? leadById.get(u.buyerLeadId)?.name : "") ||
        "";
      return `${u.unitNo} ${u.tower} ${u.floor} ${u.config} ${u.facing} ${u.category || ""} ${u.type || ""} ${buyerName}`
        .toLowerCase()
        .includes(q);
    });
  }, [
    propertyUnits,
    unitTowerFilter,
    unitStatusFilter,
    unitQuery,
    clientById,
    leadById,
  ]);

  const activeUnit =
    activeUnitId !== null
      ? data.operations.units.find((u) => u.id === activeUnitId) ?? null
      : null;

  const activeBuyerOwner = activeBuyer?.ownerId
    ? data.members.find((m) => m.id === activeBuyer.ownerId)
    : undefined;

  return (
    <div className="buyer-explorer">
      {/* Active Buyer Client Bar */}
      <section className="panel buyer-explorer-bar">
        <div className="buyer-bar-controls">
          <div className="buyer-picker-group">
            <label className="buyer-search-input">
              <Search size={14} />
              <input
                aria-label="Search accessible buyer clients"
                placeholder="Filter buyer list by name, phone, area..."
                value={buyerSearch}
                onChange={(e) => setBuyerSearch(e.target.value)}
              />
              {buyerSearch && (
                <button
                  type="button"
                  aria-label="Clear buyer search"
                  onClick={() => setBuyerSearch("")}
                >
                  <X size={12} />
                </button>
              )}
            </label>
            <label className="select-wrap buyer-select-wrap">
              <select
                aria-label="Active buyer client"
                value={selectedBuyerId !== null ? String(selectedBuyerId) : ""}
                onChange={(e) => {
                  const val = e.target.value;
                  onSelectBuyerId(val ? Number(val) : null);
                  if (!val) setOnlyMatches(false);
                }}
              >
                <option value="">
                  All accessible buyers ({data.clients.length})
                </option>
                {filteredBuyers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {c.location ? ` · ${c.location}` : ""}
                    {c.budget ? ` · ${money(c.budget)}` : ""}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="buyer-bar-actions">
            {activeBuyer && (
              <>
                <button
                  type="button"
                  className="btn secondary mini-btn"
                  onClick={() => open({ kind: "client", id: activeBuyer.id })}
                >
                  <ArrowUpRight size={13} />
                  View profile
                </button>
                <button
                  type="button"
                  className="text-action"
                  onClick={() => {
                    onSelectBuyerId(null);
                    setOnlyMatches(false);
                  }}
                >
                  All buyers
                </button>
              </>
            )}
            <button
              type="button"
              className="btn primary mini-btn"
              onClick={() => open({ kind: "addClient" })}
            >
              <UserRoundPlus size={13} />
              Add buyer
            </button>
          </div>
        </div>

        {activeBuyer ? (
          <div className="buyer-active-strip">
            <div className="buyer-active-id">
              <Avatar
                name={activeBuyer.name}
                color={activeBuyer.color}
                size={36}
              />
              <div>
                <div className="buyer-name-row">
                  <b>{activeBuyer.name}</b>
                  <span className="soft-badge">{activeBuyer.clientType}</span>
                  <span
                    className={`soft-badge ${activeBuyer.status === "Active" ? "green" : ""}`}
                  >
                    {activeBuyer.status}
                  </span>
                </div>
                <small>
                  {activeBuyer.phone || activeBuyer.email || "No direct contact"}
                </small>
              </div>
            </div>

            <div className="buyer-req-chips">
              <span>
                <small>Budget</small>
                <b>{money(activeBuyer.budget)}</b>
              </span>
              <span>
                <small>Preferred area</small>
                <b>{activeBuyer.location || "Any area"}</b>
              </span>
              <span>
                <small>Config</small>
                <b>{activeBuyer.beds ? `${activeBuyer.beds} BHK` : "Any"}</b>
              </span>
              <span>
                <small>Engagement</small>
                <b>{activeBuyer.score}/100</b>
              </span>
              <span>
                <small>Advisor</small>
                {perms.assignClients ? (
                  <select
                    className="inline-select"
                    aria-label={`Reassign ${activeBuyer.name}`}
                    value={String(activeBuyer.ownerId ?? "")}
                    disabled={busy}
                    onChange={(e) =>
                      act("client.assign", {
                        id: activeBuyer.id,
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
                ) : (
                  <b>{activeBuyerOwner?.name || "Unassigned"}</b>
                )}
              </span>
            </div>
          </div>
        ) : (
          <div className="buyer-bar-hint">
            <Sparkles size={14} />
            <span>
              Select a buyer client above to highlight matching properties, view
              their unit interest &amp; bookings, or sync unit statuses directly.
            </span>
            {isChannelPartner && (
              <span className="soft-badge">
                Channel Partner scope · Mark Interested on your buyers
              </span>
            )}
          </div>
        )}
      </section>

      {/* Property-First Grid OR Property Detail Drill-Down */}
      {!selectedProperty ? (
        <>
          <div className="inventory-toolbar">
            <SearchBox
              value={propQuery}
              onChange={setPropQuery}
              placeholder="Search property, locality, city, RERA..."
            />
            <div className="filter-group">
              {activeBuyer && (
                <button
                  type="button"
                  className={`buyer-filter-chip ${onlyMatches ? "active" : ""}`}
                  onClick={() => setOnlyMatches((v) => !v)}
                >
                  <Sparkles size={12} />
                  Matches {activeBuyer.name.split(" ")[0]}
                </button>
              )}
              <label className="select-wrap">
                <select
                  aria-label="Filter properties by category"
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                >
                  <option value="All categories">All categories</option>
                  {PROPERTY_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
              <label className="select-wrap">
                <select
                  aria-label="Filter properties by developer"
                  value={developerFilter}
                  onChange={(e) => setDeveloperFilter(e.target.value)}
                >
                  <option value="All developers">All developers</option>
                  {data.operations.developers.map((d) => (
                    <option key={d.id} value={String(d.id)}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>

          <div className="list-caption">
            <b>
              {filteredProperties.length}{" "}
              {filteredProperties.length === 1 ? "property" : "properties"}
            </b>
            <span>
              Click any property to open its floor/unit breakdown and sync buyer
              interest or bookings.
            </span>
          </div>

          {!filteredProperties.length ? (
            <Empty icon={Building2} title="No matching properties">
              Adjust your search, category, developer, or buyer-match filter.
            </Empty>
          ) : (
            <div className="property-grid">
              {filteredProperties.map((p) => {
                const pUnits = unitsByProperty.get(p.id) ?? [];
                const dev = p.developerId
                  ? devById.get(p.developerId)
                  : undefined;
                const availableCount = pUnits.filter(
                  (u) => u.status === "Available",
                ).length;
                const holdCount = pUnits.filter(
                  (u) => u.status === "On hold",
                ).length;
                const bookedCount = pUnits.filter(
                  (u) => u.status === "Booked",
                ).length;
                const soldCount = pUnits.filter(
                  (u) => u.status === "Sold",
                ).length;
                const interestedSum = pUnits.reduce(
                  (acc, u) => acc + (u.interestedCount ?? 0),
                  0,
                );
                const floors = getFloorCount(p, pUnits);

                const matchesSelectedBuyer = activeBuyer
                  ? propertyMatchesBuyer(p, activeBuyer, pUnits)
                  : false;

                const buyerInterestedInProp = activeBuyer
                  ? pUnits.some(
                      (u) =>
                        buyerRelationToUnit(
                          u,
                          activeBuyer.id,
                          activeBuyerLeadIds,
                        ).isInterested,
                    )
                  : false;
                const buyerBookedInProp = activeBuyer
                  ? pUnits.some(
                      (u) =>
                        buyerRelationToUnit(
                          u,
                          activeBuyer.id,
                          activeBuyerLeadIds,
                        ).primaryRelation === "Booked",
                    )
                  : false;
                const buyerHeldInProp = activeBuyer
                  ? pUnits.some(
                      (u) =>
                        buyerRelationToUnit(
                          u,
                          activeBuyer.id,
                          activeBuyerLeadIds,
                        ).primaryRelation === "On hold",
                    )
                  : false;
                const buyerSoldInProp = activeBuyer
                  ? pUnits.some(
                      (u) =>
                        buyerRelationToUnit(
                          u,
                          activeBuyer.id,
                          activeBuyerLeadIds,
                        ).primaryRelation === "Sold",
                    )
                  : false;

                const unitPrices = pUnits
                  .map((u) => effectiveUnitPrice(u))
                  .filter((v) => v > 0);
                const minPrice = unitPrices.length
                  ? Math.min(...unitPrices)
                  : p.price;
                const maxPrice = unitPrices.length
                  ? Math.max(...unitPrices)
                  : p.price;

                return (
                  <button
                    type="button"
                    key={p.id}
                    className={`property-card panel ${matchesSelectedBuyer ? "buyer-matched-card" : ""}`}
                    onClick={() => {
                      setSelectedPropertyId(p.id);
                      setUnitStatusFilter("all");
                      setUnitTowerFilter("all");
                      setUnitQuery("");
                    }}
                  >
                    <div className="property-cover">
                      <img src={p.image} alt={p.projectName || p.name} />
                      <span
                        className={`photo-tag ${p.available ? "" : "hold"}`}
                      >
                        <i />
                        {pUnits.length
                          ? `${availableCount} / ${pUnits.length} Available`
                          : p.available
                            ? "Available"
                            : "On hold"}
                      </span>
                      <span className="property-type">{p.type}</span>
                      <span className="property-category">{p.category}</span>
                    </div>

                    <div className="property-info">
                      <div className="property-card-title">
                        <h3>{p.projectName || p.name}</h3>
                        <ArrowUpRight size={16} />
                      </div>
                      <div className="property-address">
                        <MapPin size={13} />
                        {p.location}, {p.city}
                      </div>

                      {(matchesSelectedBuyer ||
                        buyerInterestedInProp ||
                        buyerBookedInProp ||
                        buyerHeldInProp ||
                        buyerSoldInProp) && (
                        <div className="buyer-card-badges">
                          {matchesSelectedBuyer && (
                            <span className="buyer-match-badge">
                              <Sparkles size={11} />
                              Matches buyer criteria
                            </span>
                          )}
                          {buyerBookedInProp && (
                            <span className="buyer-unit-tag booked">
                              Buyer Booked
                            </span>
                          )}
                          {buyerSoldInProp && (
                            <span className="buyer-unit-tag sold">
                              Buyer Sold
                            </span>
                          )}
                          {buyerHeldInProp && (
                            <span className="buyer-unit-tag hold">
                              Buyer On hold
                            </span>
                          )}
                          {buyerInterestedInProp && (
                            <span className="buyer-unit-tag interested">
                              <Heart size={10} />
                              Buyer Interested
                            </span>
                          )}
                        </div>
                      )}

                      {dev && (
                        <div className="property-developer">
                          <Handshake size={12} />
                          {dev.name}
                          {p.phase ? ` · ${p.phase}` : ""}
                        </div>
                      )}

                      <div className="property-specs">
                        <span>
                          <Layers3 size={13} />
                          {floors} floor{floors === 1 ? "" : "s"}
                        </span>
                        {p.area > 0 && (
                          <span>
                            <Maximize size={13} />
                            {p.area.toLocaleString()} sq ft
                          </span>
                        )}
                        {p.possession && (
                          <span>
                            <CalendarDays size={13} />
                            {p.possession}
                          </span>
                        )}
                      </div>

                      {p.reraNumber && (
                        <div className="property-rera">
                          <ShieldCheck size={12} />
                          RERA {p.reraNumber}
                        </div>
                      )}

                      <div className="buyer-unit-pills">
                        <span className="unit-pill avail">
                          {availableCount} Avail
                        </span>
                        {holdCount > 0 && (
                          <span className="unit-pill hold">{holdCount} Hold</span>
                        )}
                        {bookedCount > 0 && (
                          <span className="unit-pill booked">
                            {bookedCount} Booked
                          </span>
                        )}
                        {soldCount > 0 && (
                          <span className="unit-pill sold">{soldCount} Sold</span>
                        )}
                        {interestedSum > 0 && (
                          <span className="unit-pill interested">
                            <Heart size={10} />
                            {interestedSum} Interested
                          </span>
                        )}
                      </div>

                      <div className="property-price">
                        {minPrice > 0
                          ? minPrice !== maxPrice
                            ? `${money(minPrice)} – ${money(maxPrice)}`
                            : money(minPrice)
                          : "Price TBD"}
                        <span>
                          Explore units <ArrowRight size={13} />
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </>
      ) : (
        <div className="buyer-property-detail">
          <div className="buyer-detail-topbar">
            <button
              type="button"
              className="btn secondary mini-btn"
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
                  setUnitStatusFilter("all");
                  setUnitTowerFilter("all");
                  setUnitQuery("");
                }}
              >
                {data.properties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.projectName || p.name} · {p.location}
                  </option>
                ))}
              </select>
            </label>

            <div className="segmented-choice" style={{ marginLeft: "auto" }}>
              <button
                type="button"
                className={detailView === "matrix" ? "active" : ""}
                onClick={() => setDetailView("matrix")}
              >
                <Grid2x2
                  size={12}
                  style={{ marginRight: 4, verticalAlign: "middle" }}
                />
                Stacking matrix
              </button>
              <button
                type="button"
                className={detailView === "table" ? "active" : ""}
                onClick={() => setDetailView("table")}
              >
                <TableProperties
                  size={12}
                  style={{ marginRight: 4, verticalAlign: "middle" }}
                />
                Table view
              </button>
            </div>
          </div>

          {/* Property Overview Banner */}
          <section className="panel buyer-property-overview">
            <div className="buyer-overview-head">
              <div className="buyer-overview-media">
                <img
                  src={selectedProperty.image}
                  alt={selectedProperty.projectName || selectedProperty.name}
                />
                {data.operations.propertyPhotos
                  .filter((ph) => ph.propertyId === selectedProperty.id)
                  .sort((a, b) => a.sortOrder - b.sortOrder)
                  .slice(0, 3)
                  .map((ph) => (
                    <img
                      key={ph.id}
                      src={`/api/photos?id=${ph.id}`}
                      alt={ph.caption || ph.name || selectedProperty.name}
                      className="buyer-overview-thumb"
                    />
                  ))}
              </div>

              <div className="buyer-overview-body">
                <div className="badge-row">
                  <span className="soft-badge">{selectedProperty.category}</span>
                  <span className="soft-badge">{selectedProperty.type}</span>
                  {selectedProperty.phase && (
                    <span className="soft-badge">{selectedProperty.phase}</span>
                  )}
                  {selectedProperty.reraNumber && (
                    <span className="soft-badge green">
                      <ShieldCheck size={11} />
                      RERA {selectedProperty.reraNumber}
                    </span>
                  )}
                </div>

                <h2>
                  {selectedProperty.projectName || selectedProperty.name}
                </h2>
                <p className="buyer-overview-loc">
                  <MapPin size={13} />
                  {selectedProperty.location}, {selectedProperty.city}
                  {selectedProperty.developerId &&
                    devById.get(selectedProperty.developerId) && (
                      <>
                        {" "}
                        · Developer:{" "}
                        <b>{devById.get(selectedProperty.developerId)?.name}</b>
                      </>
                    )}
                </p>

                {selectedProperty.description && (
                  <p className="buyer-overview-desc">
                    {selectedProperty.description}
                  </p>
                )}

                <div className="buyer-overview-specs">
                  <div>
                    <small>Total floors</small>
                    <b>{getFloorCount(selectedProperty, propertyUnits)}</b>
                  </div>
                  <div>
                    <small>Possession</small>
                    <b>{selectedProperty.possession || "TBD"}</b>
                  </div>
                  <div>
                    <small>Units</small>
                    <b>
                      {
                        propertyUnits.filter((u) => u.status === "Available")
                          .length
                      }{" "}
                      avail / {propertyUnits.length}
                    </b>
                  </div>
                  <div>
                    <small>Interested buyers</small>
                    <b>
                      {propertyUnits.reduce(
                        (s, u) => s + (u.interestedCount ?? 0),
                        0,
                      )}
                    </b>
                  </div>
                </div>

                {selectedProperty.amenities &&
                  selectedProperty.amenities.length > 0 && (
                    <div className="buyer-amenities-row">
                      {selectedProperty.amenities.map((a) => (
                        <span key={a} className="tag-chip">
                          {a}
                        </span>
                      ))}
                    </div>
                  )}

                {selectedProperty.paymentMilestones &&
                  selectedProperty.paymentMilestones.length > 0 && (
                    <div className="buyer-milestones-mini">
                      <b>Payment milestones</b>
                      <div>
                        {selectedProperty.paymentMilestones.map((m, idx) => (
                          <span key={`${m.label}-${idx}`}>
                            <b>{m.percentage}%</b> {m.label}
                            {m.dueStage ? ` (${m.dueStage})` : ""}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
              </div>
            </div>
          </section>

          {/* Active Buyer Unit Highlights for this Property */}
          {activeBuyer && (() => {
            const linkedHere = propertyUnits.filter((u) => {
              const rel = buyerRelationToUnit(
                u,
                activeBuyer.id,
                activeBuyerLeadIds,
              );
              return rel.isInterested || rel.primaryRelation !== null;
            });
            if (!linkedHere.length) return null;
            return (
              <section className="panel buyer-linked-strip">
                <div className="buyer-linked-strip-head">
                  <b>
                    <UserCheck size={14} />
                    {activeBuyer.name}’s units in this property (
                    {linkedHere.length})
                  </b>
                  <small>Click any unit chip to update status or interest</small>
                </div>
                <div className="buyer-linked-chips">
                  {linkedHere.map((u) => {
                    const rel = buyerRelationToUnit(
                      u,
                      activeBuyer.id,
                      activeBuyerLeadIds,
                    );
                    return (
                      <button
                        type="button"
                        key={u.id}
                        className="buyer-linked-unit-chip"
                        onClick={() => setActiveUnitId(u.id)}
                      >
                        <b>Unit {u.unitNo}</b>
                        <span className={`finance-status ${unitStatusTone(u.status)}`}>
                          <i />
                          {u.status}
                        </span>
                        {rel.isInterested && (
                          <span className="buyer-unit-tag interested">
                            <Heart size={10} />
                            Interested ({u.interestedCount ?? 1})
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })()}

          {/* Floor & Unit Breakdown */}
          {detailView === "matrix" ? (
            <section className="panel buyer-matrix-panel">
              <UnitMatrix
                selectedPropertyId={selectedProperty.id}
                showPropertyFilter={false}
                showManagementActions={false}
                onSelectUnit={(unit) => setActiveUnitId(unit.id)}
              />
            </section>
          ) : (
            <section className="panel operations-table-panel">
              <div className="table-toolbar" style={{ flexWrap: "wrap" }}>
                <SearchBox
                  value={unitQuery}
                  onChange={setUnitQuery}
                  placeholder="Search unit no, config, facing, buyer..."
                />
                <div className="filter-group" style={{ flexWrap: "wrap" }}>
                  {propertyTowers.length > 1 && (
                    <label className="select-wrap">
                      <select
                        aria-label="Filter units by tower"
                        value={unitTowerFilter}
                        onChange={(e) => setUnitTowerFilter(e.target.value)}
                      >
                        <option value="all">All towers</option>
                        {propertyTowers.map((t) => (
                          <option key={t} value={t}>
                            Tower {t}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {[
                    "all",
                    ...UNIT_STATUSES,
                    "Interested",
                  ].map((st) => (
                    <button
                      type="button"
                      key={st}
                      className={`buyer-filter-chip ${unitStatusFilter === st ? "active" : ""}`}
                      onClick={() => setUnitStatusFilter(st)}
                    >
                      {st === "all" ? `All (${propertyUnits.length})` : st}
                    </button>
                  ))}
                </div>
              </div>

              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Unit</th>
                      <th>Category / Config</th>
                      <th>Area &amp; Facing</th>
                      <th>Price</th>
                      <th>Status &amp; Interest</th>
                      <th>Buyer</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {filteredPropertyUnits.map((u) => {
                      const effective = effectiveUnitPrice(u);
                      const rel = activeBuyer
                        ? buyerRelationToUnit(
                            u,
                            activeBuyer.id,
                            activeBuyerLeadIds,
                          )
                        : null;
                      const linkedBuyerName =
                        (u.clientId ? clientById.get(u.clientId)?.name : "") ||
                        (u.buyerLeadId
                          ? leadById.get(u.buyerLeadId)?.name
                          : "") ||
                        "—";
                      return (
                        <tr
                          key={u.id}
                          className="clickable"
                          onClick={() => setActiveUnitId(u.id)}
                        >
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
                            {u.config || u.type || "Unit"}
                            <small className="cell-sub">
                              {[u.category, u.type].filter(Boolean).join(" · ")}
                            </small>
                          </td>
                          <td>
                            {u.carpetSqft ? `${u.carpetSqft} sf carpet` : "—"}
                            <small className="cell-sub">
                              {[
                                u.superBuiltupArea
                                  ? `${u.superBuiltupArea} sf built-up`
                                  : "",
                                u.facing,
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                            </small>
                          </td>
                          <td>
                            <b>
                              {u.agreementValue || effective
                                ? inr(u.agreementValue || effective)
                                : "Price TBD"}
                            </b>
                            {u.basePrice > 0 && (
                              <small className="cell-sub">
                                Base {inr(u.basePrice)}
                              </small>
                            )}
                          </td>
                          <td>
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
                              {rel?.isInterested && (
                                <span className="buyer-unit-tag mine">
                                  Buyer Interested
                                </span>
                              )}
                              {rel?.primaryRelation && (
                                <span className="buyer-unit-tag booked">
                                  Buyer {rel.primaryRelation}
                                </span>
                              )}
                            </div>
                          </td>
                          <td>{linkedBuyerName}</td>
                          <td className="nowrap">
                            <button
                              type="button"
                              className="text-action"
                              onClick={(e) => {
                                e.stopPropagation();
                                setActiveUnitId(u.id);
                              }}
                            >
                              <KeyRound size={12} />
                              Sync &amp; details
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {!filteredPropertyUnits.length && (
                <Empty icon={Layers3} title="No units in this filter">
                  Try clearing the status, tower, or search filter.
                </Empty>
              )}
            </section>
          )}
        </div>
      )}

      {activeUnit && (
        <BuyerUnitModal
          unit={activeUnit}
          defaultBuyerId={selectedBuyerId}
          onClose={() => setActiveUnitId(null)}
        />
      )}
    </div>
  );
}

function BuyerUnitModal({
  unit,
  defaultBuyerId,
  onClose,
}: {
  unit: UnitView;
  defaultBuyerId: number | null;
  onClose: () => void;
}) {
  const { data, act, busy } = useCRM();
  const prop = data.properties.find((p) => p.id === unit.propertyId);
  const dev =
    (unit.developerId &&
      data.operations.developers.find((d) => d.id === unit.developerId)) ||
    (prop?.developerId &&
      data.operations.developers.find((d) => d.id === prop.developerId)) ||
    undefined;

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

  const initialBuyerId =
    defaultBuyerId ??
    unit.clientId ??
    (unit.buyerLeadId
      ? data.leads.find((l) => l.id === unit.buyerLeadId)?.clientId ?? null
      : null) ??
    data.clients[0]?.id ??
    null;

  const [buyerId, setBuyerId] = useState<string>(
    initialBuyerId ? String(initialBuyerId) : "",
  );
  const [interestNote, setInterestNote] = useState("");
  const [agreementValue, setAgreementValue] = useState(
    String(unit.agreementValue || effectiveUnitPrice(unit) || ""),
  );
  const [holdExpiresAt, setHoldExpiresAt] = useState(
    unit.holdExpiresAt ? unit.holdExpiresAt.slice(0, 10) : "",
  );
  const [releaseReason, setReleaseReason] = useState("");
  const [error, setError] = useState("");

  const selectedBuyer = buyerId
    ? data.clients.find((c) => c.id === Number(buyerId)) ?? null
    : null;
  const selectedBuyerLeadIds = useMemo(
    () =>
      selectedBuyer
        ? new Set(
            data.leads
              .filter((l) => l.clientId === selectedBuyer.id)
              .map((l) => l.id),
          )
        : new Set<number>(),
    [selectedBuyer, data.leads],
  );

  const visibleInterests = unit.interestedBuyers ?? [];
  const totalInterested = unit.interestedCount ?? visibleInterests.length;
  const hiddenInterestCount = Math.max(
    0,
    totalInterested - visibleInterests.length,
  );

  const existingBuyerInterest = selectedBuyer
    ? visibleInterests.find(
        (ib) =>
          ib.clientId === selectedBuyer.id ||
          (ib.leadId !== null && selectedBuyerLeadIds.has(ib.leadId)),
      )
    : undefined;

  const effectivePrice = effectiveUnitPrice(unit);
  const priceBase = unit.agreementValue || effectivePrice;
  const carpetRate =
    unit.carpetSqft > 0 && priceBase > 0
      ? Math.round(priceBase / unit.carpetSqft)
      : 0;
  const builtupRate =
    unit.superBuiltupArea > 0 && priceBase > 0
      ? Math.round(priceBase / unit.superBuiltupArea)
      : 0;

  const milestones =
    unit.paymentMilestones && unit.paymentMilestones.length > 0
      ? unit.paymentMilestones
      : prop?.paymentMilestones ?? [];
  const amenities =
    unit.amenities && unit.amenities.length > 0
      ? unit.amenities
      : prop?.amenities ?? [];
  const description =
    unit.description || unit.notes || prop?.description || "";

  const bookedBuyerClient = unit.clientId
    ? data.clients.find((c) => c.id === unit.clientId)
    : undefined;
  const bookedBuyerLead = unit.buyerLeadId
    ? data.leads.find((l) => l.id === unit.buyerLeadId)
    : undefined;
  const linkedQuotation = unit.quotationId
    ? data.operations.quotations.find((q) => q.id === unit.quotationId)
    : undefined;

  const bookedToDifferentBuyer =
    (unit.status === "Booked" || unit.status === "Sold") &&
    selectedBuyer !== null &&
    !(
      unit.clientId === selectedBuyer.id ||
      (unit.buyerLeadId !== null && selectedBuyerLeadIds.has(unit.buyerLeadId))
    );

  async function toggleInterest() {
    if (!selectedBuyer) {
      setError("Select a buyer client first.");
      return;
    }
    setError("");
    const res = existingBuyerInterest
      ? await act("unit.interest.remove", {
          unitId: unit.id,
          clientId: selectedBuyer.id,
          interestId: existingBuyerInterest.id,
        })
      : await act("unit.interest.set", {
          unitId: unit.id,
          clientId: selectedBuyer.id,
          note: interestNote,
        });
    if (!res.ok) {
      setError(res.message || "Could not update unit interest.");
    } else {
      setInterestNote("");
    }
  }

  async function syncPrimaryStatus(targetStatus: UnitStatus) {
    setError("");
    if (
      (targetStatus === "Booked" || targetStatus === "Sold") &&
      !selectedBuyer &&
      !unit.buyerLeadId &&
      !unit.clientId
    ) {
      setError(`Choose a buyer client before marking unit ${targetStatus}.`);
      return;
    }
    if (
      targetStatus === "Available" &&
      unit.status === "Sold" &&
      releaseReason.trim().length < 5
    ) {
      setError("Enter a reason (at least 5 characters) to reverse a Sold unit.");
      return;
    }
    const res = await act("unit.syncStatus", {
      unitId: unit.id,
      status: targetStatus,
      clientId: selectedBuyer?.id ?? undefined,
      agreementValue:
        targetStatus === "Booked" || targetStatus === "Sold"
          ? Number(agreementValue) || undefined
          : undefined,
      holdExpiresAt:
        targetStatus === "On hold" && holdExpiresAt
          ? holdExpiresAt
          : undefined,
      reason: releaseReason.trim() || undefined,
      expectedLockVersion: unit.lockVersion,
    });
    if (!res.ok) {
      setError(res.message || "Could not synchronize unit status.");
    } else {
      setReleaseReason("");
    }
  }

  return (
    <Modal
      title={`Unit ${unit.unitNo}${unit.tower ? ` · Tower ${unit.tower}` : ""}`}
      subtitle={`${prop?.projectName || prop?.name || unit.projectName || "Property"}${unit.floor ? ` · Floor ${unit.floor}` : ""}${unit.config ? ` · ${unit.config}` : ""}`}
      onClose={onClose}
      className="buyer-unit-modal"
    >
      <div className="modal-body form-body">
        {/* Top Summary Strip */}
        <div className="buyer-modal-summary">
          <div>
            <small>Primary status</small>
            <div className="buyer-status-cell">
              <span className={`finance-status ${unitStatusTone(unit.status)}`}>
                <i />
                {unit.status}
              </span>
              {totalInterested > 0 && (
                <span className="buyer-unit-tag interested">
                  <Heart size={10} />
                  Interested ({totalInterested})
                </span>
              )}
            </div>
          </div>
          <div>
            <small>{unit.agreementValue ? "Agreement value" : "List price"}</small>
            <b>{priceBase > 0 ? inr(priceBase) : "Price TBD"}</b>
          </div>
          <div>
            <small>Category &amp; Type</small>
            <b>
              {[unit.category || prop?.category, unit.type || prop?.type]
                .filter(Boolean)
                .join(" · ") || "—"}
            </b>
          </div>
          <div>
            <small>Lock version</small>
            <b>
              <Lock size={11} style={{ verticalAlign: "middle", marginRight: 3 }} />
              v{unit.lockVersion}
            </b>
          </div>
        </div>

        {/* Status Synchronization Panel */}
        <section className="buyer-sync-panel">
          <div className="buyer-sync-head">
            <div>
              <h3>
                <Sparkles size={14} />
                Buyer Interest &amp; Live Status Sync
              </h3>
              <p>
                Mark <b>Interested</b> without overwriting availability, or
                sync primary inventory status directly to Google Sheets.
              </p>
            </div>
            <span className="soft-badge">
              {roleLabel(data.currentMember.role)}
            </span>
          </div>

          <div className="form-grid">
            <label className="field">
              Buyer client
              <select
                aria-label="Buyer client for status sync"
                value={buyerId}
                onChange={(e) => {
                  setError("");
                  setBuyerId(e.target.value);
                }}
              >
                <option value="">Choose buyer client…</option>
                {data.clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {c.location ? ` · ${c.location}` : ""}
                    {c.budget ? ` · ${money(c.budget)}` : ""}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              Interest note <small>Optional</small>
              <input
                maxLength={240}
                placeholder="e.g. Prefers morning light & corner balcony"
                value={interestNote}
                onChange={(e) => setInterestNote(e.target.value)}
              />
            </label>
          </div>

          <div className="buyer-sync-actions">
            {canMarkInterest && (
              <button
                type="button"
                className={`btn ${existingBuyerInterest ? "secondary" : "primary"} mini-btn`}
                disabled={busy || !selectedBuyer}
                onClick={toggleInterest}
              >
                {existingBuyerInterest ? (
                  <>
                    <HeartOff size={13} />
                    Remove Interest
                  </>
                ) : (
                  <>
                    <Heart size={13} />
                    Mark Interested
                  </>
                )}
              </button>
            )}
            <span className="buyer-sync-hint">
              Preserves primary status (<b>{unit.status}</b>) and updates the
              Interested counter ({totalInterested}).
            </span>
          </div>

          {canSyncPrimary ? (
            <div className="buyer-primary-sync">
              <div className="form-grid">
                <label className="field">
                  Agreement value (₹) <small>For Booked / Sold</small>
                  <input
                    type="number"
                    min="1"
                    placeholder={
                      effectivePrice ? String(effectivePrice) : "Agreement value"
                    }
                    value={agreementValue}
                    onChange={(e) => setAgreementValue(e.target.value)}
                  />
                </label>
                <label className="field">
                  Hold expiry <small>For On hold</small>
                  <input
                    type="date"
                    value={holdExpiresAt}
                    onChange={(e) => setHoldExpiresAt(e.target.value)}
                  />
                </label>
              </div>

              {(unit.status === "Booked" || unit.status === "Sold") && (
                <label className="field" style={{ marginTop: 10 }}>
                  Release / reversal reason{" "}
                  <small>
                    {unit.status === "Sold"
                      ? "Required (5+ chars) to set Available"
                      : "Optional"}
                  </small>
                  <input
                    maxLength={300}
                    placeholder="Reason for releasing unit back to Available..."
                    value={releaseReason}
                    onChange={(e) => setReleaseReason(e.target.value)}
                  />
                </label>
              )}

              <div className="buyer-primary-buttons">
                <button
                  type="button"
                  className="btn secondary mini-btn"
                  disabled={
                    busy ||
                    unit.status === "Booked" ||
                    unit.status === "Sold"
                  }
                  onClick={() => syncPrimaryStatus("On hold")}
                >
                  <PauseCircle size={13} />
                  On hold
                </button>
                <button
                  type="button"
                  className="btn primary mini-btn"
                  disabled={
                    busy ||
                    unit.status === "Sold" ||
                    bookedToDifferentBuyer ||
                    !selectedBuyer
                  }
                  onClick={() => syncPrimaryStatus("Booked")}
                >
                  <KeyRound size={13} />
                  Booked
                </button>
                <button
                  type="button"
                  className="btn primary mini-btn"
                  disabled={
                    busy ||
                    unit.status === "Sold" ||
                    bookedToDifferentBuyer ||
                    (unit.status !== "Booked" && !selectedBuyer)
                  }
                  onClick={() => syncPrimaryStatus("Sold")}
                >
                  <Award size={13} />
                  Sold
                </button>
                {(unit.status !== "Available" &&
                  (unit.status !== "Sold" || canReverseSold)) && (
                  <button
                    type="button"
                    className="btn secondary mini-btn"
                    disabled={busy || bookedToDifferentBuyer}
                    onClick={() => syncPrimaryStatus("Available")}
                  >
                    <RotateCcw size={13} />
                    Set Available
                  </button>
                )}
              </div>
              {bookedToDifferentBuyer && (
                <small className="buyer-conflict-hint">
                  This unit is currently {unit.status.toLowerCase()} for another
                  buyer. Release it before booking or selling to{" "}
                  {selectedBuyer?.name}.
                </small>
              )}
            </div>
          ) : (
            <div className="buyer-role-notice">
              <ShieldCheck size={14} />
              <span>
                <b>{roleLabel(data.currentMember.role)} access:</b> You can mark
                or remove <b>Interested</b> for your assigned buyers. Primary
                status changes (On hold, Booked, Sold, Available) are restricted
                to Master &amp; Admin.
              </span>
            </div>
          )}

          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
        </section>

        {/* Interested Buyers List */}
        <section className="buyer-detail-card">
          <div className="buyer-detail-card-head">
            <b>
              <Heart size={13} />
              Interested buyers ({totalInterested})
            </b>
            {hiddenInterestCount > 0 && (
              <small>
                {visibleInterests.length} visible to you · {hiddenInterestCount}{" "}
                with another advisor
              </small>
            )}
          </div>
          {visibleInterests.length > 0 ? (
            <div className="buyer-interest-list">
              {visibleInterests.map((ib) => (
                <div key={ib.id} className="buyer-interest-row">
                  <div>
                    <b>{ib.buyerName}</b>
                    <small>
                      {[ib.buyerPhone, ib.note].filter(Boolean).join(" · ") ||
                        `Marked ${dateLabel(ib.updatedAt)}`}
                    </small>
                  </div>
                  <button
                    type="button"
                    className="text-action"
                    disabled={busy}
                    onClick={() =>
                      act("unit.interest.remove", {
                        unitId: unit.id,
                        interestId: ib.id,
                      })
                    }
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p className="muted" style={{ fontSize: 11.5 }}>
              {totalInterested > 0
                ? `${totalInterested} interested buyer${totalInterested === 1 ? "" : "s"} managed by another advisor.`
                : "No buyers marked Interested on this unit yet."}
            </p>
          )}
        </section>

        {/* Sales-Ready Unit Specifications */}
        <div className="buyer-sales-grid">
          <section className="buyer-detail-card">
            <div className="buyer-detail-card-head">
              <b>Pricing breakdown</b>
              {carpetRate > 0 && (
                <small>₹{carpetRate.toLocaleString("en-IN")}/sq ft carpet</small>
              )}
            </div>
            <div className="buyer-kv-list">
              <div>
                <span>Base price</span>
                <b>{unit.basePrice ? inr(unit.basePrice) : "—"}</b>
              </div>
              <div>
                <span>Floor rise</span>
                <b>{unit.floorRise ? inr(unit.floorRise) : "—"}</b>
              </div>
              <div>
                <span>PLC</span>
                <b>{unit.plcAmount ? inr(unit.plcAmount) : "—"}</b>
              </div>
              <div>
                <span>Other charges</span>
                <b>{unit.otherCharges ? inr(unit.otherCharges) : "—"}</b>
              </div>
              <div>
                <span>List price</span>
                <b>{effectivePrice ? inr(effectivePrice) : "Price TBD"}</b>
              </div>
              {unit.agreementValue > 0 && (
                <div>
                  <span>Agreement value</span>
                  <b>{inr(unit.agreementValue)}</b>
                </div>
              )}
            </div>
          </section>

          <section className="buyer-detail-card">
            <div className="buyer-detail-card-head">
              <b>Area, orientation &amp; property</b>
              {builtupRate > 0 && (
                <small>
                  ₹{builtupRate.toLocaleString("en-IN")}/sq ft built-up
                </small>
              )}
            </div>
            <div className="buyer-kv-list">
              <div>
                <span>Carpet area</span>
                <b>{unit.carpetSqft ? `${unit.carpetSqft} sq ft` : "—"}</b>
              </div>
              <div>
                <span>Built-up area</span>
                <b>
                  {unit.superBuiltupArea
                    ? `${unit.superBuiltupArea} sq ft`
                    : "—"}
                </b>
              </div>
              <div>
                <span>Facing &amp; Floor</span>
                <b>
                  <Compass
                    size={11}
                    style={{ verticalAlign: "middle", marginRight: 3 }}
                  />
                  {unit.facing || "—"} · Floor {unit.floor || "—"}
                </b>
              </div>
              <div>
                <span>RERA &amp; Possession</span>
                <b>
                  {unit.reraNumber || prop?.reraNumber || "—"}
                  {prop?.possession ? ` · ${prop.possession}` : ""}
                </b>
              </div>
              <div>
                <span>Developer</span>
                <b>{dev?.name || "—"}</b>
              </div>
              <div>
                <span>Collection milestone</span>
                <b>{unit.collectionMilestone || "None"}</b>
              </div>
            </div>
          </section>
        </div>

        {/* Buyer & Booking Details */}
        {(bookedBuyerClient || bookedBuyerLead || unit.bookedAt || unit.holdExpiresAt || linkedQuotation) && (
          <section className="buyer-detail-card">
            <div className="buyer-detail-card-head">
              <b>Booking &amp; buyer details</b>
              {unit.status === "Sold" && unit.soldAt && (
                <small>Sold {dateLabel(unit.soldAt)}</small>
              )}
            </div>
            <div className="buyer-kv-list">
              <div>
                <span>Buyer</span>
                <b>
                  {bookedBuyerClient?.name || bookedBuyerLead?.name || "—"}
                </b>
              </div>
              <div>
                <span>Booking / Hold date</span>
                <b>
                  {unit.bookedAt
                    ? dateLabel(unit.bookedAt)
                    : unit.holdExpiresAt
                      ? `Hold till ${dateLabel(unit.holdExpiresAt)}`
                      : "—"}
                </b>
              </div>
              {linkedQuotation && (
                <div>
                  <span>Quotation</span>
                  <b>
                    {linkedQuotation.reference} ({linkedQuotation.status})
                  </b>
                </div>
              )}
            </div>
          </section>
        )}

        {/* Payment Milestones */}
        {milestones.length > 0 && (
          <section className="buyer-detail-card">
            <div className="buyer-detail-card-head">
              <b>Payment milestones</b>
              <small>{milestones.length} stages</small>
            </div>
            <div className="buyer-milestone-table">
              {milestones.map((m, idx) => (
                <div key={`${m.label}-${idx}`}>
                  <span>{m.label}</span>
                  <small>{m.dueStage || "—"}</small>
                  <b>
                    {m.percentage}%
                    {priceBase > 0
                      ? ` · ${inr(Math.round((priceBase * m.percentage) / 100))}`
                      : ""}
                  </b>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Amenities & Description */}
        {(amenities.length > 0 || description) && (
          <section className="buyer-detail-card">
            <div className="buyer-detail-card-head">
              <b>Amenities &amp; unit notes</b>
            </div>
            {amenities.length > 0 && (
              <div className="buyer-amenities-row" style={{ marginBottom: 8 }}>
                {amenities.map((a) => (
                  <span key={a} className="tag-chip">
                    {a}
                  </span>
                ))}
              </div>
            )}
            {description && (
              <p className="muted" style={{ fontSize: 11.5, lineHeight: 1.6 }}>
                {description}
              </p>
            )}
          </section>
        )}
      </div>

      <div className="modal-footer">
        <span className="status-pill">
          <CheckCircle2 size={11} style={{ marginRight: 4 }} />
          Synced with Unit Inventory
        </span>
        <button type="button" className="btn secondary" onClick={onClose}>
          Close
        </button>
      </div>
    </Modal>
  );
}
