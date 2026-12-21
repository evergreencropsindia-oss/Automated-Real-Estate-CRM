"use client";
import { useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Upload } from "lucide-react";
import { IMPORT_FIELDS, parseCsv, suggestMapping, type ImportRow } from "@/lib/rera-import";
import { MAHARASHTRA_LOCATIONS } from "@/lib/operations-model";
import { useCRM } from "../context";

type Parsed = { fileName: string; headers: string[]; rows: string[][] };
type Totals = { total: number; inserted: number; merged: number; unchanged: number; failed: number; filteredOut: number; warnings: number };
type Issue = { row: number; reason: string; values: string };
const CHUNK = 150;
const blank: Totals = { total: 0, inserted: 0, merged: 0, unchanged: 0, failed: 0, filteredOut: 0, warnings: 0 };

async function readSheetFile(file: File): Promise<string[][]> {
  if (/\.csv$|\.txt$/i.test(file.name)) return parseCsv(await file.text());
  if (/\.xlsx$/i.test(file.name)) {
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await file.arrayBuffer());
    const ws = wb.worksheets[0];
    const out: string[][] = [];
    ws?.eachRow({ includeEmpty: false }, (row) => {
      const cells: string[] = [];
      for (let c = 1; c <= row.cellCount; c++) {
        const v = row.getCell(c).value as unknown;
        cells.push(v instanceof Date ? v.toISOString().slice(0, 10) : v && typeof v === "object" ? String((v as { text?: string; result?: unknown }).text ?? (v as { result?: unknown }).result ?? "") : String(v ?? ""));
      }
      if (cells.some((x) => x.trim())) out.push(cells);
    });
    return out;
  }
  throw new Error("Upload a .csv or .xlsx file. Older .xls files: open in Excel and save as .xlsx or .csv.");
}

export default function ReraImport() {
  const { data, refresh, notify } = useCRM();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<Parsed | null>(null);
  const [map, setMap] = useState<Record<string, number>>({});
  const [area, setArea] = useState("All Maharashtra");
  const [pincode, setPincode] = useState("");
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [totals, setTotals] = useState<Totals | null>(null);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [error, setError] = useState("");
  const pinBad = pincode !== "" && !/^[1-9]\d{5}$/.test(pincode);

  async function pick(f: File | undefined) {
    setError(""); setTotals(null); setIssues([]);
    if (!f) return;
    if (f.size > 5_000_000) { setError("File is larger than 5 MB. Split it by district and upload each part."); return; }
    try {
      const grid = await readSheetFile(f);
      if (grid.length < 2) { setError("The file has no data rows."); return; }
      if (grid.length > 10_001) { setError("More than 10,000 rows. Split the file and upload in parts."); return; }
      setFile({ fileName: f.name, headers: grid[0].map((h) => h.trim()), rows: grid.slice(1) });
      setMap(suggestMapping(grid[0]));
    } catch (e) { setError(e instanceof Error ? e.message : "Could not read this file."); setFile(null); }
  }

  async function post(body: Record<string, unknown>) {
    const res = await fetch("/api/operations", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || "Import request failed.");
    return json;
  }

  async function start() {
    if (!file) return;
    if (map.registrationNumber === undefined || map.registrationNumber < 0 || map.projectName === undefined || map.projectName < 0) { setError("Map at least the registration number and project name columns."); return; }
    setRunning(true); setError(""); setTotals({ ...blank }); setIssues([]); setProgress(0);
    const batchId = `b${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const acc = { ...blank }; const allIssues: Issue[] = [];
    const rows = file.rows.map((cells) => {
      const o: Partial<Record<keyof ImportRow, string>> = {};
      for (const f of IMPORT_FIELDS) { const i = map[f.key]; if (i !== undefined && i >= 0) o[f.key] = cells[i] ?? ""; }
      return o;
    });
    let failedChunks = 0;
    for (let at = 0; at < rows.length; at += CHUNK) {
      const slice = rows.slice(at, at + CHUNK);
      const last = at + CHUNK >= rows.length;
      let ok = false;
      for (let attempt = 0; attempt < 3 && !ok; attempt++) {
        try {
          const r = await post({ action: "rera.import", payload: { batchId, fileName: file.fileName, startRow: at + 2, rows: slice, area, pincode, final: last } });
          const s = r.summary;
          for (const k of Object.keys(acc) as (keyof Totals)[]) acc[k] += s[k] || 0;
          allIssues.push(...s.errors);
          ok = true;
        } catch (e) {
          if (attempt === 2) { failedChunks++; allIssues.push({ row: at + 2, reason: `Rows ${at + 2}–${at + slice.length + 1} could not be saved: ${e instanceof Error ? e.message : "error"}. Re-upload the file; completed rows will merge, not duplicate.`, values: "" }); acc.failed += slice.length; acc.total += slice.length; }
          else await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
        }
      }
      setTotals({ ...acc }); setIssues([...allIssues]); setProgress(Math.min(100, Math.round(((at + slice.length) / rows.length) * 100)));
    }
    if (failedChunks) { try { await post({ action: "rera.import.abort", payload: { batchId } }); } catch { /* batch log already holds the counts */ } }
    setRunning(false);
    await refresh();
    notify(`Import finished: ${acc.inserted} new, ${acc.merged} merged, ${acc.failed} failed`);
  }

  function downloadIssues() {
    const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
    const csv = ["Row,Problem,Values", ...issues.map((i) => [i.row, i.reason, i.values].map(esc).join(","))].join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = "rera-import-problems.csv"; a.click(); URL.revokeObjectURL(a.href);
  }

  return (
    <section className="panel rera-config">
      <div className="panel-head"><div><h2>Import MahaRERA project file</h2><p>Upload a CSV or Excel export you downloaded from the MahaRERA portal. Rows are checked one by one; bad rows are reported and never stop the upload.</p></div><FileSpreadsheet size={16} /></div>
      <div className="rera-controls">
        <label className="select-wrap"><select aria-label="Import area filter" value={area} onChange={(e) => setArea(e.target.value)}>{MAHARASHTRA_LOCATIONS.map((l) => <option key={l}>{l}</option>)}</select></label>
        <input aria-label="Pincode filter" className="field-input" inputMode="numeric" maxLength={6} placeholder="Pincode (optional)" value={pincode} onChange={(e) => setPincode(e.target.value.replace(/\D/g, ""))} />
        <input ref={input} type="file" accept=".csv,.xlsx,text/csv" hidden onChange={(e) => pick(e.target.files?.[0])} />
        <button className="btn secondary" disabled={running} onClick={() => input.current?.click()}><Upload size={15} />Choose CSV / Excel</button>
      </div>
      {pinBad && <p className="form-error">Pincode must be 6 digits.</p>}
      <p className="muted">Only rows in the chosen area / pincode are imported. Existing projects are <b>merged</b>: blanks are filled, phone numbers are added, status and completion date are refreshed, and nothing you typed is overwritten.</p>
      {error && <p className="form-error" role="alert"><AlertTriangle size={14} /> {error}</p>}
      {file && (
        <>
          <h3>{file.fileName} · {file.rows.length} rows</h3>
          <div className="table-scroll"><table className="data-table"><thead><tr><th>CRM field</th><th>Column in your file</th><th>First row</th></tr></thead><tbody>
            {IMPORT_FIELDS.map((f) => (
              <tr key={f.key}><td>{f.label}{(f.key === "registrationNumber" || f.key === "projectName") && " *"}</td>
                <td><label className="select-wrap"><select aria-label={`Column for ${f.label}`} value={map[f.key] ?? -1} onChange={(e) => setMap({ ...map, [f.key]: Number(e.target.value) })}><option value={-1}>— not in file —</option>{file.headers.map((h, i) => <option key={i} value={i}>{h || `Column ${i + 1}`}</option>)}</select></label></td>
                <td className="muted">{(map[f.key] ?? -1) >= 0 ? file.rows[0]?.[map[f.key]] : ""}</td></tr>
            ))}
          </tbody></table></div>
          <button className="btn primary" disabled={running || pinBad} onClick={start}><Upload size={15} />{running ? `Importing… ${progress}%` : "Start import"}</button>
        </>
      )}
      {totals && (
        <div className="import-summary" role="status">
          <h3><CheckCircle2 size={15} /> Result</h3>
          <p>{totals.total} rows read · <b>{totals.inserted}</b> new · <b>{totals.merged}</b> merged · {totals.unchanged} already up to date · {totals.filteredOut} outside filter · <b>{totals.failed}</b> failed · {totals.warnings} warnings</p>
          {issues.length > 0 && (
            <>
              <button className="btn secondary" onClick={downloadIssues}><Download size={14} />Download problem list</button>
              <ul className="import-issues">{issues.slice(0, 8).map((i, k) => <li key={k}>{i.row ? `Row ${i.row}: ` : ""}{i.reason}</li>)}{issues.length > 8 && <li>…and {issues.length - 8} more in the download.</li>}</ul>
            </>
          )}
        </div>
      )}
      {data.operations.reraImports.length > 0 && (
        <>
          <h3>Import history</h3>
          <div className="table-scroll"><table className="data-table"><thead><tr><th>File</th><th>When</th><th>Rows</th><th>New</th><th>Merged</th><th>Failed</th><th>Status</th></tr></thead><tbody>
            {data.operations.reraImports.map((h) => <tr key={h.id}><td>{h.fileName}</td><td className="muted nowrap">{h.startedAt.slice(0, 16).replace("T", " ")}</td><td>{h.total}</td><td>{h.inserted}</td><td>{h.merged}</td><td>{h.failed}</td><td>{h.status}</td></tr>)}
          </tbody></table></div>
        </>
      )}
    </section>
  );
}
