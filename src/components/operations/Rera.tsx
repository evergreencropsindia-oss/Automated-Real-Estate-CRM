"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ArrowUpRight,
  Building2,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Filter,
  Landmark,
  Link2,
  Mail,
  Phone,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { relativeDay, type Workspace } from "@/lib/model";
import { MAHARASHTRA_LOCATIONS } from "@/lib/operations-model";
import { useCRM } from "../context";
import { Heading, SearchBox } from "../WorkPages";
import ReraImport from "./ReraImport";

type ReraProjectItem = Workspace["operations"]["reraProjects"][number];
type ReraImportItem = Workspace["operations"]["reraImports"][number];

type ReraFacets = {
  districts: string[];
  talukas: string[];
  areas: string[];
  pincodes: string[];
};

type ReraProjectsApiResponse = {
  ok: boolean;
  total: number;
  filteredCount: number;
  page: number;
  pageSize: number;
  items: ReraProjectItem[];
  facets: ReraFacets;
  importLogs?: ReraImportItem[];
};

type ProjectStatusFilter = "All" | "Ongoing" | "New" | "Extended" | "Completed";
type ClaimStateFilter = "all" | "unclaimed" | "claimed";

const PAGE_SIZE = 50;
const INACTIVE_STATUS_RE = /\b(completed|lapsed|revoked|cancelled)\b/i;

function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

export default function ReraPage() {
  const { data, act, busy, notify, go } = useCRM();

  const [location, setLocation] = useState("All Maharashtra");
  const [area, setArea] = useState("");
  const [pincode, setPincode] = useState("");
  const [projectStatus, setProjectStatus] = useState<ProjectStatusFilter>("All");
  const [hasPhone, setHasPhone] = useState(false);
  const [claimState, setClaimState] = useState<ClaimStateFilter>("all");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [copied, setCopied] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);

  const debouncedQ = useDebouncedValue(q, 250);
  const debouncedArea = useDebouncedValue(area, 250);
  const debouncedPincode = useDebouncedValue(pincode, 200);

  const [apiState, setApiState] = useState<{
    key: string;
    result: ReraProjectsApiResponse | null;
    error: string;
  }>({
    key: "",
    result: null,
    error: "",
  });

  const workspaceProjects = data.operations.reraProjects;
  const nowMs = useMemo(() => {
    const parsed = Date.parse(data.now);
    return Number.isFinite(parsed) ? parsed : 0;
  }, [data.now]);
  const thirtyDaysAgoMs = nowMs - 30 * 86400000;

  const hasActiveFilters =
    location !== "All Maharashtra" ||
    debouncedArea.trim() !== "" ||
    debouncedPincode.trim() !== "" ||
    projectStatus !== "All" ||
    hasPhone ||
    claimState !== "all" ||
    debouncedQ.trim() !== "";

  const shouldQueryApi =
    hasActiveFilters || page > 1 || workspaceProjects.length > 200 || refreshTick > 0;

  const queryParamsString = useMemo(() => {
    const sp = new URLSearchParams();
    if (location !== "All Maharashtra") sp.set("district", location);
    if (debouncedArea.trim()) sp.set("area", debouncedArea.trim());
    if (debouncedPincode.trim()) sp.set("pincode", debouncedPincode.trim());
    if (projectStatus !== "All") sp.set("projectStatus", projectStatus);
    if (hasPhone) sp.set("hasPhone", "true");
    if (claimState !== "all") sp.set("claimState", claimState);
    if (debouncedQ.trim()) sp.set("q", debouncedQ.trim());
    sp.set("page", String(page));
    sp.set("pageSize", String(PAGE_SIZE));
    return sp.toString();
  }, [
    location,
    debouncedArea,
    debouncedPincode,
    projectStatus,
    hasPhone,
    claimState,
    debouncedQ,
    page,
  ]);

  const requestKey = `${queryParamsString}&_r=${refreshTick}&_n=${data.now}`;

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/rera/projects?${queryParamsString}`, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then(async (res) => {
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(json.error || "Could not load MahaRERA projects.");
        }
        return json as ReraProjectsApiResponse;
      })
      .then((json) => {
        if (!controller.signal.aborted) {
          setApiState({ key: requestKey, result: json, error: "" });
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted && err?.name !== "AbortError") {
          setApiState((prev) => ({
            key: requestKey,
            result: prev.result,
            error:
              err instanceof Error
                ? err.message
                : "Could not load MahaRERA projects.",
          }));
        }
      });
    return () => controller.abort();
  }, [queryParamsString, requestKey]);

  const loading = shouldQueryApi && apiState.key !== requestKey && !apiState.error;

  const fallbackFiltered = useMemo(() => {
    const locLower = location.toLowerCase();
    const areaLower = area.trim().toLowerCase();
    const pinTrim = pincode.trim();
    const qLower = q.trim().toLowerCase();

    return workspaceProjects.filter((p) => {
      if (
        location !== "All Maharashtra" &&
        p.district.trim().toLowerCase() !== locLower &&
        p.taluka.trim().toLowerCase() !== locLower &&
        !p.area.trim().toLowerCase().includes(locLower)
      ) {
        return false;
      }
      if (areaLower) {
        const hay = [p.area, p.location, p.taluka].map((x) => x.toLowerCase());
        if (!hay.some((x) => x.includes(areaLower))) return false;
      }
      if (pinTrim && !p.pincode.startsWith(pinTrim)) return false;

      if (projectStatus !== "All") {
        const statusText = `${p.projectStatus} ${p.status} ${p.statusFlags}`.toLowerCase();
        if (projectStatus === "Ongoing") {
          if (INACTIVE_STATUS_RE.test(statusText)) return false;
        } else if (projectStatus === "New") {
          const regMs = p.registrationDate ? Date.parse(p.registrationDate) : NaN;
          const isRecent = Number.isFinite(regMs) && regMs >= thirtyDaysAgoMs;
          if (!isRecent && !statusText.includes("new")) return false;
        } else if (projectStatus === "Extended") {
          if (!statusText.includes("extend")) return false;
        } else if (projectStatus === "Completed") {
          if (!statusText.includes("completed")) return false;
        }
      }

      if (hasPhone && !p.promoterPhone.trim()) return false;
      if (claimState === "unclaimed" && p.leadId !== null) return false;
      if (claimState === "claimed" && p.leadId === null) return false;

      if (qLower) {
        const hay = [
          p.projectName,
          p.promoter,
          p.registrationNumber,
          p.promoterPhone,
          p.promoterEmail,
          p.pincode,
          p.area,
          p.taluka,
          p.district,
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(qLower)) return false;
      }
      return true;
    });
  }, [
    workspaceProjects,
    location,
    area,
    pincode,
    projectStatus,
    hasPhone,
    claimState,
    q,
    thirtyDaysAgoMs,
  ]);

  const apiResult = apiState.result;
  const rows = useMemo(() => {
    if (apiResult) return apiResult.items;
    const start = (page - 1) * PAGE_SIZE;
    return fallbackFiltered.slice(start, start + PAGE_SIZE);
  }, [apiResult, fallbackFiltered, page]);

  const totalProjects = apiResult ? apiResult.total : workspaceProjects.length;
  const filteredCount = apiResult ? apiResult.filteredCount : fallbackFiltered.length;
  const totalPages = Math.max(1, Math.ceil(filteredCount / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const rangeStart = filteredCount === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1;
  const rangeEnd = Math.min(filteredCount, safePage * PAGE_SIZE);

  const recent = useMemo(
    () =>
      workspaceProjects.filter(
        (p) =>
          p.registrationDate &&
          nowMs - Date.parse(p.registrationDate) < 30 * 86400000,
      ).length,
    [workspaceProjects, nowMs],
  );
  const unclaimed = useMemo(
    () => workspaceProjects.filter((p) => !p.leadId).length,
    [workspaceProjects],
  );
  const created = useMemo(
    () => workspaceProjects.filter((p) => p.leadId).length,
    [workspaceProjects],
  );

  const districtOptions = useMemo(() => {
    const seen = new Set<string>(MAHARASHTRA_LOCATIONS);
    const merged = [...MAHARASHTRA_LOCATIONS] as string[];
    const extra = apiResult?.facets.districts ?? workspaceProjects.map((p) => p.district);
    for (const d of extra) {
      const trimmed = d.trim();
      if (!trimmed) continue;
      if (![...seen].some((s) => s.toLowerCase() === trimmed.toLowerCase())) {
        seen.add(trimmed);
        merged.push(trimmed);
      }
    }
    return merged;
  }, [apiResult, workspaceProjects]);

  const areaSuggestions = useMemo(() => {
    if (apiResult?.facets) {
      return [...new Set([...apiResult.facets.areas, ...apiResult.facets.talukas])].sort(
        (a, b) => a.localeCompare(b),
      );
    }
    const set = new Set<string>();
    for (const p of workspaceProjects) {
      if (p.area.trim()) set.add(p.area.trim());
      if (p.taluka.trim()) set.add(p.taluka.trim());
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [apiResult, workspaceProjects]);

  const pincodeSuggestions = useMemo(() => {
    if (apiResult?.facets) return apiResult.facets.pincodes;
    const set = new Set<string>();
    for (const p of workspaceProjects) {
      if (p.pincode.trim()) set.add(p.pincode.trim());
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [apiResult, workspaceProjects]);

  const visibleUnclaimedIds = useMemo(
    () => rows.filter((r) => r.leadId === null).map((r) => r.id),
    [rows],
  );
  const allVisibleUnclaimedSelected =
    visibleUnclaimedIds.length > 0 &&
    visibleUnclaimedIds.every((id) => selectedIds.includes(id));

  function resetFilters() {
    setLocation("All Maharashtra");
    setArea("");
    setPincode("");
    setProjectStatus("All");
    setHasPhone(false);
    setClaimState("all");
    setQ("");
    setPage(1);
    setSelectedIds([]);
  }

  function updateFilter<T>(setter: (val: T) => void) {
    return (val: T) => {
      setter(val);
      setPage(1);
      setSelectedIds([]);
    };
  }

  function toggleRowSelection(id: number) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  function toggleSelectAllVisible() {
    if (allVisibleUnclaimedSelected) {
      setSelectedIds((prev) =>
        prev.filter((id) => !visibleUnclaimedIds.includes(id)),
      );
    } else {
      setSelectedIds((prev) => [
        ...new Set([...prev, ...visibleUnclaimedIds]),
      ]);
    }
  }

  async function runReraAction(
    actionName: string,
    payload: Record<string, unknown>,
  ) {
    const res = await act(actionName, payload);
    if (res.ok) {
      setSelectedIds([]);
      setRefreshTick((t) => t + 1);
    }
  }

  const webhook =
    typeof window !== "undefined"
      ? `${window.location.origin}/api/incoming/rera`
      : "";

  const anyFilterSet =
    location !== "All Maharashtra" ||
    area !== "" ||
    pincode !== "" ||
    projectStatus !== "All" ||
    hasPhone ||
    claimState !== "all" ||
    q !== "";

  return (
    <div className="page-enter">
      <Heading
        title="RERA lead generation"
        description="Turn recently registered Maharashtra projects into location-focused advisor opportunities."
      >
        <button
          className="btn secondary"
          disabled={!data.operations.reraFeedConfigured || busy}
          onClick={() => runReraAction("rera.refresh", { location })}
        >
          <RefreshCw size={15} />
          Refresh configured feed
        </button>
        {data.permissions.manageRera && (
          <button
            className="btn primary"
            disabled={busy}
            onClick={() =>
              runReraAction(
                "rera.generateLeads",
                selectedIds.length > 0
                  ? {
                      location,
                      area: area.trim() || undefined,
                      pincode: pincode.trim() || undefined,
                      projectIds: selectedIds,
                      limit: selectedIds.length,
                    }
                  : {
                      location,
                      area: area.trim() || undefined,
                      pincode: pincode.trim() || undefined,
                      limit: 10,
                    },
              )
            }
          >
            <Sparkles size={15} />
            {selectedIds.length > 0
              ? `Generate leads (${selectedIds.length})`
              : "Generate leads"}
          </button>
        )}
      </Heading>

      <section className="rera-banner">
        <span className="large-icon mint">
          <Landmark size={23} />
        </span>
        <div>
          <span className="finance-eyebrow">
            <i />
            MAHARASHTRA REGISTRY FEED
          </span>
          <h2>New registrations. Selected location. Straight to your inbox.</h2>
          <p>
            Choose a district, locality, or pincode, filter by project status and
            phone availability, and convert projects into advisor leads. Records
            are clearly attributed; sample records are never presented as official
            data.
          </p>
        </div>
        <span
          className={`status-pill ${data.operations.reraFeedConfigured ? "enabled" : ""}`}
        >
          {data.operations.reraFeedConfigured ? "Feed connected" : "Sample feed"}
        </span>
      </section>

      <div className="finance-kpis">
        {[
          {
            label: "Registry projects",
            value: String(totalProjects),
            hint: "Total imported projects",
            Icon: Building2,
            tint: "mint",
          },
          {
            label: "Registered in 30 days",
            value: String(recent),
            hint: "Recent opportunities",
            Icon: CalendarDays,
            tint: "lilac",
          },
          {
            label: "Not yet a lead",
            value: String(unclaimed),
            hint: "Available to generate",
            Icon: Filter,
            tint: "apricot",
          },
          {
            label: "Leads created",
            value: String(created),
            hint: "Linked to this workspace",
            Icon: Check,
            tint: "sky",
          },
        ].map(({ label, value, hint, Icon, tint }) => (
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

      <div className="rera-controls rera-filter-bar">
        <label className="select-wrap">
          <select
            aria-label="Filter by district"
            value={location}
            onChange={(e) => updateFilter(setLocation)(e.target.value)}
          >
            {districtOptions.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
        </label>

        <input
          aria-label="Filter by area or locality"
          className="field-input rera-filter-input"
          list="rera-area-suggestions"
          placeholder="Area / locality"
          value={area}
          onChange={(e) => updateFilter(setArea)(e.target.value)}
        />
        <datalist id="rera-area-suggestions">
          {areaSuggestions.slice(0, 120).map((a) => (
            <option key={a} value={a} />
          ))}
        </datalist>

        <input
          aria-label="Filter by pincode"
          className="field-input rera-pin-input"
          inputMode="numeric"
          list="rera-pincode-suggestions"
          maxLength={6}
          placeholder="Pincode"
          value={pincode}
          onChange={(e) =>
            updateFilter(setPincode)(e.target.value.replace(/\D/g, ""))
          }
        />
        <datalist id="rera-pincode-suggestions">
          {pincodeSuggestions.slice(0, 120).map((pin) => (
            <option key={pin} value={pin} />
          ))}
        </datalist>

        <label className="select-wrap">
          <select
            aria-label="Filter by project status"
            value={projectStatus}
            onChange={(e) =>
              updateFilter(setProjectStatus)(
                e.target.value as ProjectStatusFilter,
              )
            }
          >
            <option value="All">Status: All</option>
            <option value="Ongoing">Ongoing</option>
            <option value="New">New (30d)</option>
            <option value="Extended">Extended</option>
            <option value="Completed">Completed</option>
          </select>
        </label>

        <label className="select-wrap">
          <select
            aria-label="Filter by lead claim state"
            value={claimState}
            onChange={(e) =>
              updateFilter(setClaimState)(e.target.value as ClaimStateFilter)
            }
          >
            <option value="all">Claim: All</option>
            <option value="unclaimed">Unclaimed</option>
            <option value="claimed">Claimed</option>
          </select>
        </label>

        <label className="checkbox-label rera-phone-toggle">
          <input
            type="checkbox"
            checked={hasPhone}
            onChange={(e) => updateFilter(setHasPhone)(e.target.checked)}
          />
          <span>Has Phone</span>
        </label>

        <SearchBox
          value={q}
          onChange={(val) => updateFilter(setQ)(val)}
          placeholder="Search project, promoter, RERA no..."
        />

        {anyFilterSet && (
          <button
            className="btn secondary"
            type="button"
            onClick={resetFilters}
          >
            <RotateCcw size={14} />
            Reset
          </button>
        )}

        <button
          className="btn secondary"
          disabled={busy}
          onClick={() => runReraAction("rera.sample", {})}
        >
          Load illustrative feed
        </button>
      </div>

      <section className="panel operations-table-panel">
        <div className="table-toolbar">
          <div>
            <h2 className="operations-panel-title">
              Recently registered projects
            </h2>
            <p>
              Normalized registry rows for {location}
              {area.trim() ? ` · ${area.trim()}` : ""}
              {pincode.trim() ? ` · PIN ${pincode.trim()}` : ""}
              {loading ? " · Updating..." : ""}
            </p>
          </div>
          <span className="soft-badge">
            {filteredCount} matching{totalProjects !== filteredCount ? ` / ${totalProjects} total` : ""}
          </span>
        </div>

        {apiState.error && (
          <p className="form-error rera-inline-error" role="alert">
            {apiState.error} (Showing cached workspace rows.)
          </p>
        )}

        <div className="table-scroll">
          <table className="data-table rera-table">
            <thead>
              <tr>
                {data.permissions.manageRera && (
                  <th className="rera-check-col">
                    <input
                      aria-label="Select all unclaimed projects on this page"
                      type="checkbox"
                      checked={allVisibleUnclaimedSelected}
                      disabled={visibleUnclaimedIds.length === 0}
                      onChange={toggleSelectAllVisible}
                    />
                  </th>
                )}
                <th>Project / promoter</th>
                <th>Area &amp; location</th>
                <th>Promoter contact</th>
                <th>Status</th>
                <th>Registration</th>
                <th>Registered</th>
                <th>Source</th>
                <th>Lead</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => {
                const statusText = p.projectStatus || p.status || "Registered";
                const statusTone = INACTIVE_STATUS_RE.test(statusText)
                  ? ""
                  : "green";
                const phones = p.promoterPhone
                  ? p.promoterPhone
                      .split(/[;,]/)
                      .map((s) => s.trim())
                      .filter(Boolean)
                  : [];

                return (
                  <tr key={p.id}>
                    {data.permissions.manageRera && (
                      <td className="rera-check-col">
                        <input
                          aria-label={`Select ${p.projectName}`}
                          type="checkbox"
                          checked={selectedIds.includes(p.id)}
                          disabled={p.leadId !== null}
                          onChange={() => toggleRowSelection(p.id)}
                        />
                      </td>
                    )}
                    <td>
                      <div className="person-cell">
                        <span className="notice-icon neutral">
                          <Building2 size={16} />
                        </span>
                        <span>
                          <b>{p.projectName}</b>
                          <small>{p.promoter || "Promoter not listed"}</small>
                        </span>
                      </div>
                    </td>
                    <td>
                      <span className="requirement-cell">
                        <b>{p.area || p.taluka || p.district || "—"}</b>
                        <small>
                          {[p.taluka, p.district].filter(Boolean).join(", ") ||
                            "Maharashtra"}
                          {p.pincode ? ` · PIN ${p.pincode}` : ""}
                        </small>
                      </span>
                    </td>
                    <td>
                      <div className="rera-contact-cell">
                        {phones.length > 0 ? (
                          <div className="rera-contact-links">
                            {phones.map((n) => (
                              <a
                                key={n}
                                className="text-action"
                                href={`tel:${n.startsWith("+") ? n : `+91${n}`}`}
                              >
                                <Phone size={11} />
                                {n}
                              </a>
                            ))}
                          </div>
                        ) : (
                          <span className="muted">No phone</span>
                        )}
                        {p.promoterEmail ? (
                          <a
                            className="rera-email-link"
                            href={`mailto:${p.promoterEmail}`}
                          >
                            <Mail size={11} />
                            {p.promoterEmail}
                          </a>
                        ) : null}
                      </div>
                    </td>
                    <td>
                      <span className={`soft-badge ${statusTone}`}>
                        {statusText}
                      </span>
                    </td>
                    <td>
                      <span className="rera-number">{p.registrationNumber}</span>
                    </td>
                    <td className="muted nowrap">
                      {p.registrationDate
                        ? relativeDay(p.registrationDate, new Date(data.now))
                        : "—"}
                    </td>
                    <td>
                      <span
                        className={`soft-badge ${p.dataSource === "Sample feed" ? "" : "green"}`}
                      >
                        {p.dataSource}
                      </span>
                    </td>
                    <td>
                      {p.leadId ? (
                        <button
                          className="text-action"
                          onClick={() => go("Lead inbox")}
                        >
                          In inbox <ArrowUpRight size={11} />
                        </button>
                      ) : (
                        <span className="finance-status warning">
                          <i />
                          Not yet
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {!rows.length && (
          <div className="finance-empty">
            <span>
              <Building2 size={25} />
            </span>
            <h3>No projects match these filters</h3>
            <p>
              Try clearing area/pincode filters, switching project status, or
              importing a MahaRERA CSV/Excel export below.
            </p>
          </div>
        )}

        <div className="pagination rera-pagination">
          <span>
            Showing <b>{rangeStart}</b>–<b>{rangeEnd}</b> of{" "}
            <b>{filteredCount}</b> projects
          </span>
          <div>
            <span>
              Page <b>{safePage}</b> of <b>{totalPages}</b>
            </span>
            <button
              aria-label="Previous page"
              className="btn secondary mini-btn"
              disabled={safePage <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              <ChevronLeft size={14} />
              Prev
            </button>
            <button
              aria-label="Next page"
              className="btn secondary mini-btn"
              disabled={safePage >= totalPages || loading}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              Next
              <ChevronRight size={14} />
            </button>
          </div>
        </div>
      </section>

      <ReraImport
        importLogs={apiResult?.importLogs}
        onImported={() => setRefreshTick((t) => t + 1)}
      />

      <div className="rera-config-grid">
        <section className="panel rera-config">
          <div className="panel-head">
            <div>
              <h2>Configured feed adapter</h2>
              <p>Server-side, HTTPS, and never a browser scrape.</p>
            </div>
            <Link2 size={16} />
          </div>
          <div className="config-steps">
            <div>
              <span>1</span>
              <p>
                Set <code>RERA_FEED_URL</code> to your licensed or official
                normalized JSON feed. Optional <code>RERA_FEED_TOKEN</code>{" "}
                authenticates the request.
              </p>
            </div>
            <div>
              <span>2</span>
              <p>
                For push delivery, POST an array of projects to the webhook with{" "}
                <code>RERA_WEBHOOK_SECRET</code>. Add{" "}
                <code>RERA_FEED_SIGNING_SECRET</code> for HMAC verification.
              </p>
            </div>
            <div>
              <span>3</span>
              <p>
                Filter by district, area, or pincode and generate leads.
                Duplicate registration numbers update the same project and
                cannot create duplicate leads.
              </p>
            </div>
          </div>
          <div className="copy-field">
            <code>{webhook}</code>
            <button
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(webhook);
                  setCopied(true);
                  notify("Webhook URL copied");
                } catch {
                  notify("Select and copy the webhook URL.");
                }
              }}
            >
              {copied ? <Check size={14} /> : <Copy size={14} />}
            </button>
          </div>
          <div className="rera-env">
            <code>RERA_FEED_URL</code>
            <code>RERA_FEED_TOKEN</code>
            <code>RERA_WEBHOOK_SECRET</code>
            <code>RERA_FEED_SIGNING_SECRET</code>
          </div>
        </section>

        <section className="panel rera-trust">
          <ShieldCheck size={23} />
          <h3>Source &amp; compliance</h3>
          <p>
            This workspace does not scrape captcha-protected MahaRERA project
            detail pages or claim an official API. Sample registration numbers
            are fictional and marked “Sample feed”. A configured feed must
            provide normalized public registry facts with appropriate rights.
          </p>
          <p>
            Imported promoter contact numbers are business registry data you
            supplied; use them only for relevant business enquiries and honour
            opt-out requests. Verify any registration on the official portal
            before business use.
          </p>
          <a
            href="https://maharera.maharashtra.gov.in/"
            target="_blank"
            rel="noopener noreferrer"
          >
            Official MahaRERA portal <ArrowUpRight size={13} />
          </a>
        </section>
      </div>
    </div>
  );
}
