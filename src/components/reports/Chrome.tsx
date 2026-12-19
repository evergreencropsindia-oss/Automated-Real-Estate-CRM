"use client";
import type { ReactNode } from "react";
import { ArrowDownRight, ArrowUpRight, FileSpreadsheet, Minus, Printer, Search, SlidersHorizontal } from "lucide-react";
import { SOURCES } from "@/lib/model";
import { REPORT_PERIODS, type Kpi, type ReportPeriod, type ReportScope } from "@/lib/report-model";
import { useCRM } from "../context";
import { Heading } from "../WorkPages";

export function ReportToolbar({ scope, setScope, section }: { scope: ReportScope; setScope: (s: ReportScope) => void; section: string }) {
  const { data, notify } = useCRM();
  const exportReport = async () => {
    try {
      const dataset = section.startsWith("report-") ? section : `report-${section}`;
      const params = new URLSearchParams({ format: "xlsx", dataset, period: scope.period });
      if (scope.developerId) params.set("developerId", String(scope.developerId));
      if (scope.ownerId) params.set("ownerId", String(scope.ownerId));
      if (scope.source) params.set("source", scope.source);
      if (scope.q) params.set("q", scope.q);
      const res = await fetch(`/api/export?${params.toString()}`);
      if (!res.ok) { const j = await res.json().catch(() => ({})); notify(j.error || "Excel export is not available for your role."); return; }
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a"); a.href = url; a.download = `estateflow-${dataset}.xlsx`; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000); notify("Report exported to Excel");
    } catch { notify("Could not export this report. Please try again."); }
  };
  return <div className="report-toolbar-wrap">
    <Heading title="Reports & analytics" description="Live performance, forecasting, developer commission and collections intelligence for your real-estate business.">
      <button className="btn secondary" onClick={() => window.print()}><Printer size={15} />Print / PDF</button>
      {data.permissions.exportData ? <button className="btn secondary" onClick={exportReport}><FileSpreadsheet size={15} />Export Excel</button> : <span className="export-restricted" title="Ask an administrator for Export data permission"><FileSpreadsheet size={14} />Export restricted</span>}
    </Heading>
    <div className="report-filters">
      <span className="report-filter-icon"><SlidersHorizontal size={14} /></span>
      <label><span>Period</span><select aria-label="Report period" value={scope.period} onChange={(e) => setScope({ ...scope, period: e.target.value as ReportPeriod })}>{REPORT_PERIODS.map((p) => <option key={p}>{p}</option>)}</select></label>
      <label><span>Developer</span><select aria-label="Report developer" value={scope.developerId || ""} onChange={(e) => setScope({ ...scope, developerId: e.target.value ? Number(e.target.value) : undefined })}><option value="">All developers</option>{data.operations.developers.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
      {data.permissions.viewAllClients && <label><span>User</span><select aria-label="Report user" value={scope.ownerId || ""} onChange={(e) => setScope({ ...scope, ownerId: e.target.value ? Number(e.target.value) : undefined })}><option value="">All users</option>{data.members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>}
      <label><span>Source</span><select aria-label="Report lead source" value={scope.source || ""} onChange={(e) => setScope({ ...scope, source: e.target.value || undefined })}><option value="">All sources</option>{[...SOURCES, "Manual", "Referral", "WhatsApp"].map((s) => <option key={s}>{s}</option>)}</select></label>
      <label className="report-search"><Search size={13} /><input aria-label="Search report" value={scope.q || ""} onChange={(e) => setScope({ ...scope, q: e.target.value })} placeholder="Search this report..." /></label>
    </div>
  </div>;
}
export function fmt(k: Pick<Kpi, "format">, v: number, canMoney: boolean) {
  if (k.format === "money") return canMoney ? `₹${v >= 1e7 ? `${(v / 1e7).toFixed(2)} Cr` : v >= 1e5 ? `${(v / 1e5).toFixed(1)} L` : Math.round(v).toLocaleString("en-IN")}` : "—";
  if (k.format === "percent") return `${v}%`;
  if (k.format === "days") return `${v} d`;
  return v.toLocaleString("en-IN");
}
export function KpiCard({ k, canMoney }: { k: Kpi; canMoney: boolean }) {
  const delta = k.prev ? Math.round(((k.value - k.prev) / k.prev) * 100) : k.prev === 0 && k.value > 0 ? 100 : null;
  const good = delta === null || delta === 0 ? "flat" : (delta > 0) === (k.goodWhenUp !== false) ? "up" : "down";
  return <div className="panel report-kpi advanced">
    <small>{k.label}</small><b>{fmt(k, k.value, canMoney)}</b>
    <div className="kpi-foot">{delta !== null && (k.format !== "money" || canMoney) ? <span className={`kpi-delta ${good}`}>{delta > 0 ? <ArrowUpRight size={11} /> : delta < 0 ? <ArrowDownRight size={11} /> : <Minus size={11} />}{Math.abs(delta)}%</span> : <span className="kpi-delta flat">—</span>}<span>{k.prev !== null ? `vs ${fmt(k, k.prev, canMoney)}` : k.hint}</span></div>
  </div>;
}
export function ReportCard({ title, subtitle, children, className = "", action }: { title: string; subtitle?: string; children: ReactNode; className?: string; action?: ReactNode }) {
  return <section className={`panel report-card ${className}`}><div className="report-card-head"><div><h3>{title}</h3>{subtitle && <p>{subtitle}</p>}</div>{action}</div>{children}</section>;
}
export function ReportEmpty({ title, children }: { title: string; children?: ReactNode }) { return <div className="report-empty"><span>↗</span><b>{title}</b>{children && <p>{children}</p>}</div>; }
export function ReportTable({ headers, rows, numeric = [] }: { headers: string[]; rows: ReactNode[][]; numeric?: number[] }) {
  return <div className="report-table-scroll"><table className="data-table report-table"><thead><tr>{headers.map((h, i) => <th key={h} className={numeric.includes(i) ? "number-col" : ""}>{h}</th>)}</tr></thead><tbody>{rows.map((row, i) => <tr key={i}>{row.map((c, j) => <td key={j} className={numeric.includes(j) ? "number-col" : ""}>{c}</td>)}</tr>)}</tbody></table>{!rows.length && <ReportEmpty title="No records for these filters">Adjust the period, developer, user, source or search.</ReportEmpty>}</div>;
}
export function ReportNotice({ children }: { children: ReactNode }) { return <div className="report-notice"><SlidersHorizontal size={14} /><span>{children}</span></div>; }
export function Meter({ value, tone = "green" }: { value: number; tone?: "green" | "gold" | "red" }) { return <span className={`meter ${tone}`}><i style={{ width: `${Math.max(0, Math.min(100, value))}%` }} /><small>{value}%</small></span>; }
