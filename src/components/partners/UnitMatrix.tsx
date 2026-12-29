"use client";

import { useMemo, useState } from "react";
import { Building2, Heart, Layers3, Plus, Search, Upload } from "lucide-react";
import { useCRM } from "../context";
import { inr } from "@/lib/finance-model";
import { UNIT_STATUSES, type UnitStatus, type UnitView } from "@/lib/units-model";
import {
  AddUnitDialog,
  BulkCreateUnitsDialog,
  effectiveUnitPrice,
  UnitActionModal,
} from "./UnitDialogs";

const CHIP_STYLES: Record<
  UnitStatus,
  { bg: string; border: string; text: string; badgeBg: string; dot: string }
> = {
  Available: {
    bg: "#ecfdf5",
    border: "#86efac",
    text: "#166534",
    badgeBg: "#dcfce7",
    dot: "#16a34a",
  },
  "On hold": {
    bg: "#f3f4f6",
    border: "#d1d5db",
    text: "#4b5563",
    badgeBg: "#e5e7eb",
    dot: "#6b7280",
  },
  Booked: {
    bg: "#fffbeb",
    border: "#fcd34d",
    text: "#92400e",
    badgeBg: "#fef3c7",
    dot: "#d97706",
  },
  Sold: {
    bg: "#eff6ff",
    border: "#93c5fd",
    text: "#1e40af",
    badgeBg: "#dbeafe",
    dot: "#2563eb",
  },
};

function floorSortValue(floor: string): number {
  const trimmed = floor.trim().toLowerCase();
  if (!trimmed) return -9999;
  if (trimmed === "g" || trimmed === "ground") return 0;
  const match = trimmed.match(/-?\d+/);
  if (match) return Number(match[0]);
  return -9998;
}

export default function UnitMatrix({
  propertyIds,
  developerId,
  selectedPropertyId,
  onSelectPropertyId,
  showPropertyFilter = true,
  showManagementActions = true,
  onSelectUnit,
}: {
  propertyIds?: number[];
  developerId?: number;
  selectedPropertyId?: number;
  onSelectPropertyId?: (id: number) => void;
  showPropertyFilter?: boolean;
  showManagementActions?: boolean;
  onSelectUnit?: (unit: UnitView) => void;
}) {
  const { data } = useCRM();
  const isChannelPartner = data.currentMember.role === "Channel Partner";
  const canManageInventory =
    !isChannelPartner && data.permissions.manageInventory;
  const [internalPropId, setInternalPropId] = useState<string>("all");
  const [towerFilter, setTowerFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [query, setQuery] = useState("");
  const [activeUnitId, setActiveUnitId] = useState<number | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [showBulk, setShowBulk] = useState(false);

  const scopedProps = useMemo(() => {
    let list = data.properties;
    if (developerId !== undefined) {
      list = list.filter((p) => p.developerId === developerId);
    }
    if (propertyIds !== undefined) {
      const set = new Set(propertyIds);
      list = list.filter((p) => set.has(p.id));
    }
    return list;
  }, [data.properties, developerId, propertyIds]);

  const effectivePropFilter =
    selectedPropertyId !== undefined
      ? String(selectedPropertyId)
      : internalPropId;

  const scopedPropertyIdSet = useMemo(() => {
    if (effectivePropFilter !== "all" && effectivePropFilter !== "0") {
      return new Set([Number(effectivePropFilter)]);
    }
    return new Set(scopedProps.map((p) => p.id));
  }, [effectivePropFilter, scopedProps]);

  const scopedUnits = useMemo(
    () =>
      data.operations.units.filter((u) =>
        scopedPropertyIdSet.has(u.propertyId),
      ),
    [data.operations.units, scopedPropertyIdSet],
  );

  const towers = useMemo(
    () =>
      Array.from(
        new Set(scopedUnits.map((u) => (u.tower || "Main").trim() || "Main")),
      ).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
    [scopedUnits],
  );

  const leadNameById = useMemo(
    () => new Map(data.leads.map((l) => [l.id, l.name])),
    [data.leads],
  );
  const clientNameById = useMemo(
    () => new Map(data.clients.map((c) => [c.id, c.name])),
    [data.clients],
  );
  const propById = useMemo(
    () => new Map(data.properties.map((p) => [p.id, p])),
    [data.properties],
  );

  const filteredUnits = useMemo(() => {
    const q = query.trim().toLowerCase();
    return scopedUnits.filter((u) => {
      const t = (u.tower || "Main").trim() || "Main";
      if (towerFilter !== "all" && t !== towerFilter) return false;
      if (statusFilter === "Interested") {
        if ((u.interestedCount ?? 0) <= 0) return false;
      } else if (statusFilter !== "all" && u.status !== statusFilter) {
        return false;
      }
      if (q) {
        const buyer = u.buyerLeadId
          ? leadNameById.get(u.buyerLeadId) || ""
          : u.clientId
            ? clientNameById.get(u.clientId) || ""
            : "";
        const hay = `${u.unitNo} ${u.tower} ${u.floor} ${u.config} ${u.facing} ${u.category || ""} ${u.type || ""} ${buyer}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    scopedUnits,
    towerFilter,
    statusFilter,
    query,
    leadNameById,
    clientNameById,
  ]);

  const groupedByProperty = useMemo(() => {
    const byProp = new Map<number, UnitView[]>();
    for (const u of filteredUnits) {
      const list = byProp.get(u.propertyId) ?? [];
      list.push(u);
      byProp.set(u.propertyId, list);
    }

    return Array.from(byProp.entries()).map(([propId, units]) => {
      const prop = propById.get(propId);
      const byTower = new Map<string, UnitView[]>();
      for (const u of units) {
        const t = (u.tower || "Main Tower").trim() || "Main Tower";
        const list = byTower.get(t) ?? [];
        list.push(u);
        byTower.set(t, list);
      }

      const towerGroups = Array.from(byTower.entries())
        .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
        .map(([tower, towerUnits]) => {
          const byFloor = new Map<string, UnitView[]>();
          for (const u of towerUnits) {
            const fl = (u.floor || "0").trim() || "0";
            const list = byFloor.get(fl) ?? [];
            list.push(u);
            byFloor.set(fl, list);
          }

          const floorRows = Array.from(byFloor.entries())
            .sort(([fa], [fb]) => {
              const diff = floorSortValue(fb) - floorSortValue(fa);
              return diff !== 0
                ? diff
                : fb.localeCompare(fa, undefined, { numeric: true });
            })
            .map(([floor, floorUnits]) => ({
              floor,
              units: [...floorUnits].sort((a, b) =>
                a.unitNo.localeCompare(b.unitNo, undefined, { numeric: true }),
              ),
            }));

          return { tower, total: towerUnits.length, floors: floorRows };
        });

      return {
        propertyId: propId,
        propertyName:
          prop?.projectName || prop?.name || `Project #${propId}`,
        location: prop?.location || "",
        towers: towerGroups,
      };
    });
  }, [filteredUnits, propById]);

  const counts = useMemo(() => {
    const map: Record<UnitStatus, number> = {
      Available: 0,
      "On hold": 0,
      Booked: 0,
      Sold: 0,
    };
    for (const u of scopedUnits) {
      map[u.status] = (map[u.status] || 0) + 1;
    }
    return map;
  }, [scopedUnits]);

  const activeUnit =
    activeUnitId !== null
      ? data.operations.units.find((u) => u.id === activeUnitId) ?? null
      : null;

  const allowedPropertyIds = useMemo(
    () => scopedProps.map((p) => p.id),
    [scopedProps],
  );
  const defaultAddPropertyId =
    effectivePropFilter !== "all" && Number(effectivePropFilter) > 0
      ? Number(effectivePropFilter)
      : scopedProps[0]?.id;

  if (!scopedProps.length) {
    return (
      <div className="finance-empty">
        <span>
          <Building2 size={24} />
        </span>
        <h3>No linked projects yet</h3>
        <p>
          Link a property project first to manage its tower &amp; floor unit
          stacking matrix.
        </p>
      </div>
    );
  }

  return (
    <div>
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          gap: 8,
          marginBottom: 12,
        }}
      >
        {showPropertyFilter && scopedProps.length > 1 && (
          <label className="select-wrap">
            <select
              aria-label="Filter by project"
              value={effectivePropFilter}
              onChange={(e) => {
                if (onSelectPropertyId) {
                  onSelectPropertyId(Number(e.target.value) || 0);
                } else {
                  setInternalPropId(e.target.value);
                }
                setTowerFilter("all");
              }}
            >
              {selectedPropertyId === undefined && (
                <option value="all">
                  All projects ({scopedProps.length})
                </option>
              )}
              {scopedProps.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.projectName || p.name}
                </option>
              ))}
            </select>
          </label>
        )}

        {towers.length > 1 && (
          <label className="select-wrap">
            <select
              aria-label="Filter by tower"
              value={towerFilter}
              onChange={(e) => setTowerFilter(e.target.value)}
            >
              <option value="all">All towers</option>
              {towers.map((t) => (
                <option key={t} value={t}>
                  Tower {t}
                </option>
              ))}
            </select>
          </label>
        )}

        <label className="select-wrap">
          <select
            aria-label="Filter by unit status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="all">All statuses ({scopedUnits.length})</option>
            {UNIT_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s} ({counts[s]})
              </option>
            ))}
            <option value="Interested">
              Interested ({scopedUnits.filter((u) => (u.interestedCount ?? 0) > 0).length})
            </option>
          </select>
        </label>

        <label className="search-box" style={{ minWidth: 190, flex: "1 1 200px" }}>
          <Search size={14} />
          <input
            aria-label="Search units"
            placeholder="Unit no, config, facing, buyer..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>

        {showManagementActions && canManageInventory && (
          <div style={{ display: "flex", gap: 6, marginLeft: "auto" }}>
            <button
              type="button"
              className="btn secondary mini-btn"
              onClick={() => setShowBulk(true)}
            >
              <Upload size={13} />
              Bulk Grid / CSV Create
            </button>
            <button
              type="button"
              className="btn primary mini-btn"
              onClick={() => setShowAdd(true)}
            >
              <Plus size={13} />
              Add Unit
            </button>
          </div>
        )}
      </div>

      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: 8,
          marginBottom: 14,
          alignItems: "center",
        }}
      >
        {UNIT_STATUSES.map((st) => {
          const style = CHIP_STYLES[st];
          return (
            <button
              type="button"
              key={st}
              onClick={() =>
                setStatusFilter((prev) => (prev === st ? "all" : st))
              }
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                padding: "4px 10px",
                borderRadius: 999,
                fontSize: 11,
                fontWeight: 600,
                background: statusFilter === st ? style.badgeBg : style.bg,
                border: `1px solid ${style.border}`,
                color: style.text,
                cursor: "pointer",
              }}
            >
              <span
                style={{
                  width: 7,
                  height: 7,
                  borderRadius: "50%",
                  background: style.dot,
                }}
              />
              {st}: {counts[st]}
            </button>
          );
        })}
        {(() => {
          const interestedUnitsCount = scopedUnits.filter(
            (u) => (u.interestedCount ?? 0) > 0,
          ).length;
          return (
            <button
              type="button"
              onClick={() =>
                setStatusFilter((prev) =>
                  prev === "Interested" ? "all" : "Interested",
                )
              }
              className="unit-interest-badge"
              style={{
                padding: "4px 10px",
                fontSize: 11,
                cursor: "pointer",
                boxShadow:
                  statusFilter === "Interested"
                    ? "0 0 0 1px #db2777"
                    : undefined,
              }}
            >
              <Heart size={11} />
              Interested: {interestedUnitsCount}
            </button>
          );
        })()}
        <span style={{ fontSize: 11, color: "#8a9981", marginLeft: "auto" }}>
          Click any unit chip for sales details, pricing, interest &amp; booking.
        </span>
      </div>

      {!groupedByProperty.length ? (
        <div className="finance-empty">
          <span>
            <Layers3 size={24} />
          </span>
          <h3>
            {scopedUnits.length
              ? "No units match this filter"
              : "No units in stacking matrix yet"}
          </h3>
          <p>
            {scopedUnits.length
              ? "Try clearing the search or status filter."
              : "Use Add Unit or Bulk Grid / CSV Create to populate towers and floors."}
          </p>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {groupedByProperty.map((pg) => (
            <div
              key={pg.propertyId}
              style={{
                border: "1px solid #e1e8da",
                borderRadius: 10,
                background: "#fff",
                overflow: "hidden",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  padding: "10px 14px",
                  background: "#f7faf2",
                  borderBottom: "1px solid #e5ecdc",
                }}
              >
                <div>
                  <b style={{ fontSize: 13, color: "#4e7045" }}>
                    {pg.propertyName}
                  </b>
                  {pg.location && (
                    <small
                      style={{
                        marginLeft: 8,
                        fontSize: 11,
                        color: "#8a9981",
                      }}
                    >
                      {pg.location}
                    </small>
                  )}
                </div>
                <small style={{ fontSize: 11, color: "#6d8560" }}>
                  {pg.towers.reduce((n, t) => n + t.total, 0)} units across{" "}
                  {pg.towers.length} tower{pg.towers.length === 1 ? "" : "s"}
                </small>
              </div>

              <div
                style={{
                  padding: 14,
                  display: "flex",
                  flexDirection: "column",
                  gap: 16,
                }}
              >
                {pg.towers.map((tw) => (
                  <div key={tw.tower}>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        marginBottom: 8,
                      }}
                    >
                      <span
                        style={{
                          fontSize: 11.5,
                          fontWeight: 650,
                          color: "#53744b",
                          background: "#edf5e6",
                          border: "1px solid #d7e7cc",
                          borderRadius: 6,
                          padding: "3px 9px",
                        }}
                      >
                        Tower / Wing: {tw.tower}
                      </span>
                      <small style={{ fontSize: 11, color: "#8d9c83" }}>
                        {tw.total} unit{tw.total === 1 ? "" : "s"}
                      </small>
                    </div>

                    <div
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: 8,
                      }}
                    >
                      {tw.floors.map((fl) => (
                        <div
                          key={fl.floor}
                          style={{
                            display: "grid",
                            gridTemplateColumns: "82px minmax(0, 1fr)",
                            gap: 10,
                            alignItems: "stretch",
                          }}
                        >
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "center",
                              borderRadius: 7,
                              background: "#f4f7ef",
                              border: "1px solid #e3eadd",
                              fontSize: 11,
                              fontWeight: 600,
                              color: "#69825c",
                              padding: "6px 8px",
                            }}
                          >
                            Floor {fl.floor}
                          </div>
                          <div
                            style={{
                              display: "flex",
                              flexWrap: "wrap",
                              gap: 8,
                            }}
                          >
                            {fl.units.map((u) => {
                              const st = CHIP_STYLES[u.status];
                              const price =
                                u.agreementValue || effectiveUnitPrice(u);
                              const buyer = u.buyerLeadId
                                ? leadNameById.get(u.buyerLeadId)
                                : u.clientId
                                  ? clientNameById.get(u.clientId)
                                  : undefined;
                              const interestedCount = u.interestedCount ?? 0;
                              return (
                                <button
                                  key={u.id}
                                  type="button"
                                  onClick={() =>
                                    onSelectUnit
                                      ? onSelectUnit(u)
                                      : setActiveUnitId(u.id)
                                  }
                                  style={{
                                    display: "flex",
                                    flexDirection: "column",
                                    alignItems: "flex-start",
                                    gap: 3,
                                    minWidth: 142,
                                    maxWidth: 196,
                                    padding: "8px 10px",
                                    borderRadius: 8,
                                    border: `1px solid ${st.border}`,
                                    background: st.bg,
                                    color: st.text,
                                    textAlign: "left",
                                    cursor: "pointer",
                                  }}
                                >
                                  <div
                                    style={{
                                      display: "flex",
                                      width: "100%",
                                      alignItems: "center",
                                      justifyContent: "space-between",
                                      gap: 6,
                                    }}
                                  >
                                    <b style={{ fontSize: 12.5 }}>{u.unitNo}</b>
                                    <span
                                      style={{
                                        fontSize: 9.5,
                                        fontWeight: 600,
                                        padding: "1px 5px",
                                        borderRadius: 4,
                                        background: st.badgeBg,
                                      }}
                                    >
                                      {u.status}
                                    </span>
                                  </div>
                                  <div
                                    style={{
                                      fontSize: 10.5,
                                      opacity: 0.9,
                                    }}
                                  >
                                    {u.config || u.type || "Unit"}
                                    {u.carpetSqft
                                      ? ` · ${u.carpetSqft} sf`
                                      : ""}
                                    {u.facing ? ` · ${u.facing}` : ""}
                                  </div>
                                  <div
                                    style={{
                                      fontSize: 11,
                                      fontWeight: 600,
                                    }}
                                  >
                                    {price ? inr(price) : "Price TBD"}
                                  </div>
                                  {interestedCount > 0 && (
                                    <span
                                      className="unit-interest-badge"
                                      style={{ fontSize: 9.5, padding: "1px 6px" }}
                                    >
                                      <Heart size={9} />
                                      Interested ({interestedCount})
                                    </span>
                                  )}
                                  {buyer && (
                                    <small
                                      style={{
                                        fontSize: 9.5,
                                        opacity: 0.85,
                                        whiteSpace: "nowrap",
                                        overflow: "hidden",
                                        textOverflow: "ellipsis",
                                        maxWidth: "100%",
                                      }}
                                    >
                                      {buyer}
                                    </small>
                                  )}
                                  {u.collectionMilestone &&
                                    u.collectionMilestone !== "None" && (
                                      <small
                                        style={{
                                          fontSize: 9,
                                          fontWeight: 600,
                                          padding: "1px 5px",
                                          borderRadius: 4,
                                          background: "#ffffffaa",
                                        }}
                                      >
                                        {u.collectionMilestone}
                                      </small>
                                    )}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {activeUnit && (
        <UnitActionModal
          unit={activeUnit}
          onClose={() => setActiveUnitId(null)}
        />
      )}
      {showAdd && (
        <AddUnitDialog
          defaultPropertyId={defaultAddPropertyId}
          allowedPropertyIds={allowedPropertyIds}
          onClose={() => setShowAdd(false)}
        />
      )}
      {showBulk && (
        <BulkCreateUnitsDialog
          defaultPropertyId={defaultAddPropertyId}
          allowedPropertyIds={allowedPropertyIds}
          onClose={() => setShowBulk(false)}
        />
      )}
    </div>
  );
}
