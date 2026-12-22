"use client";

import { useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  Eye,
  FileSpreadsheet,
  Upload,
  X,
} from "lucide-react";
import type { Workspace } from "@/lib/model";
import {
  buildImportErrorsCsv,
  IMPORT_FIELDS,
  type ImportMode,
  type ImportRow,
  type ImportSummary,
  type RowIssue,
} from "@/lib/rera-import";
import { MAHARASHTRA_LOCATIONS } from "@/lib/operations-model";
import { useCRM } from "../context";

type ImportLogItem = Workspace["operations"]["reraImports"][number];

type DryRunResponse = {
  ok: true;
  dryRun: true;
  previewHeaders: string[];
  mapping: Record<keyof ImportRow, number>;
  totalRows: number;
  sampleRows: string[][];
  validationPreview: {
    validCount: number;
    invalidCount: number;
    filteredOutCount: number;
    warningCount: number;
    sampleIssues: RowIssue[];
  };
};

type CommitResponse = {
  ok: true;
  batchId: string;
  summary: ImportSummary;
  errorCsv: string;
};

const MAX_UPLOAD_BYTES = Math.floor(3.5 * 1024 * 1024);

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function ReraImport({
  importLogs,
  onImported,
}: {
  importLogs?: ImportLogItem[];
  onImported?: () => void;
}) {
  const { data, refresh, notify } = useCRM();
  const inputRef = useRef<HTMLInputElement>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [defaultDistrict, setDefaultDistrict] = useState("All Maharashtra");
  const [area, setArea] = useState("");
  const [pincode, setPincode] = useState("");
  const [importMode, setImportMode] = useState<ImportMode>("merge");
  const [syncDevelopers, setSyncDevelopers] = useState(true);
  const [ongoingOnly, setOngoingOnly] = useState(false);

  const [previewing, setPreviewing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [preview, setPreview] = useState<DryRunResponse | null>(null);
  const [result, setResult] = useState<CommitResponse | null>(null);
  const [errorsExpanded, setErrorsExpanded] = useState(false);
  const [error, setError] = useState("");

  const pinBad = pincode !== "" && !/^[1-9]\d{2,5}$/.test(pincode);
  const busy = previewing || importing;

  function buildFormData(file: File): FormData {
    const fd = new FormData();
    fd.append("file", file);
    fd.append("importMode", importMode);
    fd.append("syncDevelopers", String(syncDevelopers));
    fd.append("ongoingOnly", String(ongoingOnly));
    if (area.trim()) fd.append("area", area.trim());
    if (pincode.trim()) fd.append("pincode", pincode.trim());
    if (defaultDistrict && defaultDistrict !== "All Maharashtra") {
      fd.append("defaultDistrict", defaultDistrict);
    }
    return fd;
  }

  async function runDryRun(file: File) {
    if (pinBad) {
      setError("Pincode filter must be 3 to 6 digits starting with 1–9.");
      return;
    }
    setPreviewing(true);
    setError("");
    try {
      const res = await fetch("/api/rera/import?dryRun=true", {
        method: "POST",
        body: buildFormData(file),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.error || "Could not preview this file.");
      }
      setPreview(json as DryRunResponse);
    } catch (e) {
      setPreview(null);
      setError(e instanceof Error ? e.message : "Could not preview this file.");
    } finally {
      setPreviewing(false);
    }
  }

  async function handleFilePick(file: File | undefined) {
    setError("");
    setResult(null);
    setErrorsExpanded(false);
    setPreview(null);
    if (!file) {
      setSelectedFile(null);
      return;
    }

    const lower = file.name.trim().toLowerCase();
    if (/\.xls$/.test(lower)) {
      setSelectedFile(null);
      setError(
        "Legacy .xls binary files are not supported directly. Open in Excel or Google Sheets and export as .xlsx or .csv.",
      );
      return;
    }
    if (
      !lower.endsWith(".csv") &&
      !lower.endsWith(".txt") &&
      !lower.endsWith(".xlsx")
    ) {
      setSelectedFile(null);
      setError("Unsupported file format. Please upload a .csv or .xlsx file.");
      return;
    }
    if (file.size === 0) {
      setSelectedFile(null);
      setError("The selected file is empty.");
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setSelectedFile(null);
      setError(
        "File exceeds the 3.5 MB limit (up to 5,000 rows per upload). Split it by district and upload in parts.",
      );
      return;
    }

    setSelectedFile(file);
    await runDryRun(file);
  }

  async function handleCommitImport() {
    if (!selectedFile || pinBad) return;
    setImporting(true);
    setError("");
    try {
      const res = await fetch("/api/rera/import", {
        method: "POST",
        body: buildFormData(selectedFile),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.error || "Import failed.");
      }
      const commitRes = json as CommitResponse;
      setResult(commitRes);
      setErrorsExpanded(commitRes.summary.errors.length > 0 && commitRes.summary.failed > 0);
      await refresh();
      onImported?.();
      notify(
        `Import complete: ${commitRes.summary.inserted} inserted, ${commitRes.summary.merged} merged, ${commitRes.summary.failed} failed`,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Import failed.");
    } finally {
      setImporting(false);
    }
  }

  function clearSelectedFile() {
    setSelectedFile(null);
    setPreview(null);
    setError("");
    if (inputRef.current) inputRef.current.value = "";
  }

  function downloadErrorCsv() {
    if (!result) return;
    const csv =
      result.errorCsv || buildImportErrorsCsv(result.summary.errors || []);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `rera-import-errors-${result.batchId || "log"}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const historyRows =
    importLogs && importLogs.length > 0
      ? importLogs
      : data.operations.reraImports;

  const missingRequiredMapping =
    preview !== null &&
    (preview.mapping.registrationNumber < 0 || preview.mapping.projectName < 0);

  return (
    <section className="panel rera-config rera-import-panel">
      <div className="panel-head">
        <div>
          <h2>Import MahaRERA project file</h2>
          <p>
            Upload a <code>.csv</code> or <code>.xlsx</code> export (up to 3.5 MB
            / 5,000 rows). Preview detected columns and validation before
            committing.
          </p>
        </div>
        <FileSpreadsheet size={16} />
      </div>

      <div className="rera-import-body">
        <div className="rera-controls rera-import-controls">
          <label className="select-wrap">
            <select
              aria-label="Default district if missing in file"
              disabled={busy}
              value={defaultDistrict}
              onChange={(e) => setDefaultDistrict(e.target.value)}
            >
              {MAHARASHTRA_LOCATIONS.map((l) => (
                <option key={l} value={l}>
                  {l === "All Maharashtra" ? "Default district: Auto" : l}
                </option>
              ))}
            </select>
          </label>

          <input
            aria-label="Area or locality filter"
            className="field-input rera-filter-input"
            disabled={busy}
            placeholder="Area / locality filter (optional)"
            value={area}
            onChange={(e) => setArea(e.target.value)}
          />

          <input
            aria-label="Pincode filter"
            className="field-input rera-pin-input"
            disabled={busy}
            inputMode="numeric"
            maxLength={6}
            placeholder="Pincode (optional)"
            value={pincode}
            onChange={(e) => setPincode(e.target.value.replace(/\D/g, ""))}
          />

          <label className="select-wrap">
            <select
              aria-label="Duplicate resolution mode"
              disabled={busy}
              value={importMode}
              onChange={(e) => setImportMode(e.target.value as ImportMode)}
            >
              <option value="merge">Merge new details (recommended)</option>
              <option value="skip_existing">Skip existing registrations</option>
            </select>
          </label>

          <input
            ref={inputRef}
            type="file"
            accept=".csv,.xlsx,.xls,.txt,text/csv"
            hidden
            onChange={(e) => handleFilePick(e.target.files?.[0])}
          />

          <button
            className="btn secondary"
            disabled={busy}
            type="button"
            onClick={() => inputRef.current?.click()}
          >
            <Upload size={15} />
            Choose .csv / .xlsx
          </button>

          {selectedFile && (
            <button
              className="btn secondary"
              disabled={busy || pinBad}
              type="button"
              onClick={() => runDryRun(selectedFile)}
            >
              <Eye size={14} />
              {previewing ? "Previewing..." : "Refresh preview"}
            </button>
          )}
        </div>

        <div className="rera-import-toggles">
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={syncDevelopers}
              disabled={busy}
              onChange={(e) => setSyncDevelopers(e.target.checked)}
            />
            <span>Create/Update Developer Partners</span>
          </label>

          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={ongoingOnly}
              disabled={busy}
              onChange={(e) => setOngoingOnly(e.target.checked)}
            />
            <span>Ongoing projects only</span>
          </label>
        </div>

        {pinBad && (
          <p className="form-error">
            Pincode filter must be 3 to 6 digits (e.g. 400 or 411045).
          </p>
        )}

        {error && (
          <p className="form-error" role="alert">
            <AlertTriangle size={14} /> {error}
          </p>
        )}

        {selectedFile && preview && (
          <div className="rera-preview-box">
            <div className="rera-preview-head">
              <div>
                <h3>
                  Dry-run preview · {selectedFile.name} (
                  {formatFileSize(selectedFile.size)})
                </h3>
                <p>
                  {preview.totalRows.toLocaleString()} data rows detected ·{" "}
                  <b>{preview.validationPreview.validCount}</b> ready to import
                  {" · "}
                  <b>{preview.validationPreview.invalidCount}</b> invalid
                  {" · "}
                  {preview.validationPreview.filteredOutCount} outside filter
                  {" · "}
                  {preview.validationPreview.warningCount} warnings
                </p>
              </div>
              <button
                aria-label="Clear selected file"
                className="btn secondary mini-btn"
                disabled={busy}
                type="button"
                onClick={clearSelectedFile}
              >
                <X size={13} />
                Clear
              </button>
            </div>

            {missingRequiredMapping && (
              <p className="form-error" role="alert">
                Required columns (Registration number and Project name) could
                not be auto-detected in this header row. Verify column headers
                before importing.
              </p>
            )}

            <div className="rera-mapping-grid">
              {IMPORT_FIELDS.map((field) => {
                const idx = preview.mapping[field.key];
                const mappedHeader =
                  idx !== undefined && idx >= 0
                    ? preview.previewHeaders[idx] || `Column ${idx + 1}`
                    : null;
                return (
                  <div
                    className={`rera-map-pill ${mappedHeader ? "mapped" : ""}`}
                    key={field.key}
                  >
                    <small>
                      {field.label}
                      {(field.key === "registrationNumber" ||
                        field.key === "projectName") &&
                        " *"}
                    </small>
                    <b>{mappedHeader ?? "Not in file"}</b>
                  </div>
                );
              })}
            </div>

            {preview.sampleRows.length > 0 && (
              <div className="table-scroll rera-preview-table-wrap">
                <table className="data-table rera-preview-table">
                  <thead>
                    <tr>
                      {preview.previewHeaders.map((h, i) => (
                        <th key={i}>{h || `Col ${i + 1}`}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {preview.sampleRows.slice(0, 5).map((rowCells, rIdx) => (
                      <tr key={rIdx}>
                        {preview.previewHeaders.map((_, cIdx) => (
                          <td key={cIdx}>{rowCells[cIdx] || "—"}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {preview.validationPreview.sampleIssues.length > 0 && (
              <div className="rera-preview-issues">
                <strong>
                  Sample validation issues / warnings (
                  {preview.validationPreview.sampleIssues.length}):
                </strong>
                <ul className="import-issues">
                  {preview.validationPreview.sampleIssues
                    .slice(0, 6)
                    .map((issue, idx) => (
                      <li key={idx}>
                        {issue.row ? `Row ${issue.row}: ` : ""}
                        {issue.reason}
                      </li>
                    ))}
                </ul>
              </div>
            )}

            <div className="rera-preview-actions">
              <button
                className="btn primary"
                disabled={busy || pinBad || missingRequiredMapping}
                type="button"
                onClick={handleCommitImport}
              >
                <Upload size={15} />
                {importing
                  ? "Importing into Google Sheets..."
                  : `Confirm & import (${preview.validationPreview.validCount} rows)`}
              </button>
              <span className="muted">
                Mode:{" "}
                <b>
                  {importMode === "merge"
                    ? "Merge new details"
                    : "Skip existing"}
                </b>
                {syncDevelopers ? " · Sync Developers" : ""}
                {ongoingOnly ? " · Ongoing only" : ""}
              </span>
            </div>
          </div>
        )}

        {result && (
          <div className="import-summary" role="status">
            <div className="import-summary-head">
              <h3>
                <CheckCircle2 size={15} /> Import summary · Batch{" "}
                <code>{result.batchId}</code>
              </h3>
              {result.summary.errors.length > 0 && (
                <div className="import-summary-actions">
                  <button
                    className="btn secondary mini-btn"
                    type="button"
                    onClick={() => setErrorsExpanded((v) => !v)}
                  >
                    {errorsExpanded ? (
                      <ChevronUp size={13} />
                    ) : (
                      <ChevronDown size={13} />
                    )}
                    {errorsExpanded ? "Hide" : "Show"} row issues (
                    {result.summary.errors.length})
                  </button>
                  <button
                    className="btn secondary mini-btn"
                    type="button"
                    onClick={downloadErrorCsv}
                  >
                    <Download size={13} />
                    Download Error Rows CSV
                  </button>
                </div>
              )}
            </div>

            <div className="import-summary-grid">
              <div>
                <small>Total</small>
                <b>{result.summary.total}</b>
              </div>
              <div>
                <small>Inserted</small>
                <b>{result.summary.inserted}</b>
              </div>
              <div>
                <small>Merged</small>
                <b>{result.summary.merged}</b>
              </div>
              <div>
                <small>Skipped</small>
                <b>{result.summary.skipped}</b>
              </div>
              <div>
                <small>Failed</small>
                <b>{result.summary.failed}</b>
              </div>
            </div>

            {(result.summary.unchanged > 0 ||
              result.summary.warnings > 0 ||
              result.summary.withinFileDuplicates > 0) && (
              <p className="muted import-summary-note">
                Unchanged: {result.summary.unchanged} · Warnings:{" "}
                {result.summary.warnings} · In-file duplicates merged/skipped:{" "}
                {result.summary.withinFileDuplicates}
              </p>
            )}

            {errorsExpanded && result.summary.errors.length > 0 && (
              <div className="table-scroll import-errors-table-wrap">
                <table className="data-table import-errors-table">
                  <thead>
                    <tr>
                      <th>Row</th>
                      <th>Problem</th>
                      <th>Row values</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.summary.errors.slice(0, 100).map((issue, idx) => (
                      <tr key={idx}>
                        <td className="nowrap">{issue.row || "—"}</td>
                        <td>{issue.reason}</td>
                        <td className="muted import-issue-values">
                          {issue.values || "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {result.summary.errors.length > 100 && (
                  <p className="muted import-summary-note">
                    Showing first 100 issues. Use “Download Error Rows CSV” for
                    all {result.summary.errors.length} issues.
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {historyRows.length > 0 && (
          <div className="rera-import-history">
            <h3>Import history</h3>
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>File</th>
                    <th>Type</th>
                    <th>By</th>
                    <th>When</th>
                    <th>Rows</th>
                    <th>New</th>
                    <th>Merged</th>
                    <th>Skipped</th>
                    <th>Failed</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {historyRows.map((h) => (
                    <tr key={h.id}>
                      <td>{h.fileName}</td>
                      <td className="muted">
                        {(h.fileType || "file").toUpperCase()}
                      </td>
                      <td className="muted">{h.actorName || "—"}</td>
                      <td className="muted nowrap">
                        {h.startedAt.slice(0, 16).replace("T", " ")}
                      </td>
                      <td>{h.total}</td>
                      <td>{h.inserted}</td>
                      <td>{h.merged}</td>
                      <td>{h.skipped}</td>
                      <td>{h.failed}</td>
                      <td>
                        <span
                          className={`soft-badge ${h.failed > 0 ? "" : "green"}`}
                        >
                          {h.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
