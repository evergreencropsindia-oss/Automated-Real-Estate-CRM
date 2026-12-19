"use client";
import { useState } from "react";
import type { FunnelStep, TrendPoint } from "@/lib/report-model";
import { ReportCard, ReportEmpty } from "./Chrome";

const short = (n: number) => n >= 1e7 ? `${(n / 1e7).toFixed(1)}Cr` : n >= 1e5 ? `${(n / 1e5).toFixed(0)}L` : n >= 1e3 ? `${(n / 1e3).toFixed(0)}k` : String(Math.round(n));
export function ComboTrend({ points, mode, canMoney }: { points: TrendPoint[]; mode: "sales" | "cash"; canMoney: boolean }) {
  const [hover, setHover] = useState<number | null>(null);
  const a = (p: TrendPoint) => mode === "sales" ? p.saleValue : p.invoiced, b = (p: TrendPoint) => mode === "sales" ? p.collected : p.collected;
  const maxBar = Math.max(1, ...points.flatMap((p) => [a(p), b(p)])), maxLine = Math.max(1, ...points.map((p) => mode === "sales" ? p.leads : p.bookings));
  const W = 640, H = 200, pad = 26, step = (W - pad * 2) / Math.max(1, points.length);
  const line = points.map((p, i) => `${i ? "L" : "M"} ${pad + step * i + step / 2} ${H - 22 - ((mode === "sales" ? p.leads : p.bookings) / maxLine) * (H - 50)}`).join(" ");
  const labels = mode === "sales" ? ["Sale value", "Collections", "Leads"] : ["Invoiced", "Collected", "Bookings"];
  return <ReportCard title={mode === "sales" ? "Sales momentum" : "Billing vs collections"} subtitle={mode === "sales" ? "Monthly sale value of bookings and cash collected, with lead intake." : "Monthly invoices raised against cash received, with bookings."}>
    {points.length ? <div className="combo-chart" onMouseLeave={() => setHover(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${labels.join(", ")} by month`}>
        {[0, 1, 2, 3].map((g) => <line key={g} x1={pad} x2={W - pad} y1={20 + g * ((H - 42) / 3)} y2={20 + g * ((H - 42) / 3)} className="grid" />)}
        {points.map((p, i) => { const x = pad + step * i + step / 2; const h1 = (a(p) / maxBar) * (H - 50), h2 = (b(p) / maxBar) * (H - 50); return <g key={i} onMouseEnter={() => setHover(i)}>
          <rect x={x - 13} y={H - 22 - h1} width={11} height={Math.max(1, h1)} rx={3} className="bar-a" />
          <rect x={x + 2} y={H - 22 - h2} width={11} height={Math.max(1, h2)} rx={3} className="bar-b" />
          <rect x={x - step / 2} y={0} width={step} height={H} fill="transparent" />
          <text x={x} y={H - 6} className="axis">{p.label}</text></g>; })}
        <path d={line} className="trend-line" />
        {points.map((p, i) => <circle key={i} cx={pad + step * i + step / 2} cy={H - 22 - ((mode === "sales" ? p.leads : p.bookings) / maxLine) * (H - 50)} r={hover === i ? 4.5 : 3} className="trend-dot" />)}
      </svg>
      {hover !== null && <div className="combo-tip" style={{ left: `${((pad + step * hover + step / 2) / W) * 100}%` }}><b>{points[hover].label}</b><span>{labels[0]}: {canMoney ? `₹${short(a(points[hover]))}` : "—"}</span><span>{labels[1]}: {canMoney ? `₹${short(b(points[hover]))}` : "—"}</span><span>{labels[2]}: {mode === "sales" ? points[hover].leads : points[hover].bookings}</span></div>}
    </div> : <ReportEmpty title="No trend data yet" />}
    <div className="report-chart-legend"><span><i className="key-a" />{labels[0]}</span><span><i className="key-b" />{labels[1]}</span><span><i className="key-line" />{labels[2]}</span></div>
  </ReportCard>;
}
export function FunnelChart({ rows }: { rows: FunnelStep[] }) {
  return <ReportCard title="Conversion funnel" subtitle="Leads created in the period that reached each stage, with stage-to-stage conversion.">
    <div className="funnel-v2">{rows.map((r, i) => <div key={r.stage} className="funnel-step"><div className="funnel-bar" style={{ width: `${Math.max(8, r.share)}%` }}><b>{r.count}</b></div><span>{r.stage}<small>{r.share}% of leads{i > 0 ? ` · ${r.stepConversion}% from ${rows[i - 1].stage}` : ""}</small></span></div>)}</div>
  </ReportCard>;
}
export function HBars({ rows, money }: { rows: { label: string; value: number; sub?: string; tone?: string }[]; money?: (n: number) => string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return <div className="hbars">{rows.map((r) => <div key={r.label} className={`hbar-row ${r.tone || ""}`}><span>{r.label}{r.sub && <small>{r.sub}</small>}</span><div><i style={{ width: `${(r.value / max) * 100}%` }} /></div><b>{money ? money(r.value) : r.value}</b></div>)}{!rows.length && <ReportEmpty title="Nothing to chart" />}</div>;
}
