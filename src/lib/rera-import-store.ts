import {
  buildImportErrorsCsv,
  emptySummary,
  errorsJsonWithBudget,
  IMPORT_FIELDS,
  mergePhones,
  mergeProject,
  normalizeName,
  parseReraWorkbookBuffer,
  passesFilter,
  suggestMapping,
  validateRow,
  type ImportFilter,
  type ImportMode,
  type ImportRow,
  type ImportSummary,
  type RowIssue,
} from "./rera-import";
import {
  appendRow,
  appendRows,
  batchUpdateRowsByKey,
  getRows,
  updateRowById,
  updateRowsByIds,
  withSheetLock,
} from "./sheets-db";
import { nextNumericId } from "./sheets-store";

export const MAX_CHUNK_ROWS = 200;
export const MAX_FILE_IMPORT_ROWS = 5000;
export const MAX_ERROR_LOG = 200;
const OFFICIAL = "https://maharera.maharashtra.gov.in/";

export type ChunkInput = {
  batchId: string;
  fileName: string;
  userId: number | null;
  /** 1-based number of the first data row in the file, for error messages. */
  startRow: number;
  rows: Array<Partial<Record<keyof ImportRow, string>>>;
  filter?: ImportFilter;
  importMode?: ImportMode;
  syncDevelopers?: boolean;
  fileType?: string;
  actorName?: string;
};

export type ImportFileBufferInput = {
  buffer: Buffer;
  fileName: string;
  defaultDistrict?: string;
  area?: string;
  pincode?: string;
  importMode?: ImportMode;
  syncDevelopers?: boolean;
  ongoingOnly?: boolean;
  dryRun?: boolean;
  userId: number | null;
  userName?: string;
};

export type DryRunPreviewResult = {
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

export type FileImportResult = {
  dryRun?: false;
  batchId: string;
  summary: ImportSummary;
  errorCsv: string;
};

function inferFileType(fileName: string, explicit?: string): string {
  if (explicit && explicit.trim()) return explicit.trim().slice(0, 20);
  const lower = fileName.trim().toLowerCase();
  if (lower.endsWith(".xlsx")) return "xlsx";
  if (lower.endsWith(".csv")) return "csv";
  if (lower.endsWith(".txt")) return "txt";
  return "file";
}

const projectRecord = (r: ImportRow) => ({
  registration_number: r.registrationNumber,
  project_name: r.projectName,
  promoter: r.promoter,
  district: r.district,
  taluka: r.taluka,
  location: r.area || r.taluka,
  area: r.area,
  pincode: r.pincode,
  project_type: r.projectType,
  registration_date: r.registrationDate,
  completion_date: r.completionDate,
  status: r.status,
  project_status: r.status,
  promoter_phone: r.promoterPhone,
  promoter_email: r.promoterEmail,
  total_units: r.totalUnits,
});

/** Match or create Developers for the promoters in this batch; returns promoter-key -> developer id. */
async function syncDevelopersForRows(
  rows: ImportRow[],
  now: string,
  options?: { skipOverwrite?: boolean },
): Promise<{ ids: Map<string, string>; ambiguous: Set<string> }> {
  const ids = new Map<string, string>();
  const ambiguous = new Set<string>();
  const named = rows.filter((r) => r.promoter);
  if (!named.length) return { ids, ambiguous };
  const skipOverwrite = options?.skipOverwrite === true;

  await withSheetLock("tab:Developers", async () => {
    const existing = await getRows("Developers");
    let nextId = nextNumericId(existing);
    const byName = new Map<string, Record<string, string>[]>();
    for (const d of existing) {
      const k = normalizeName(d.name || "") || normalizeName(d.legal_name || "");
      if (!k) continue;
      byName.set(k, [...(byName.get(k) || []), d]);
    }
    const updates = new Map<string, Record<string, unknown>>();
    const inserts: Record<string, unknown>[] = [];
    for (const r of named) {
      const key = normalizeName(r.promoter);
      if (!key) continue;
      const matches = byName.get(key) || [];
      if (matches.length > 1) {
        ambiguous.add(key);
        continue;
      }
      if (matches.length === 1) {
        const d = matches[0];
        ids.set(key, d.id);
        const pending = updates.get(d.id) || {};
        const upd: Record<string, unknown> = { ...pending };
        const regs = String(pending.rera_numbers ?? d.rera_numbers ?? "");
        const regList = regs
          .split(/[;,\s]+/)
          .map((s) => s.trim().toUpperCase())
          .filter(Boolean);
        if (!regList.includes(r.registrationNumber.toUpperCase())) {
          upd.rera_numbers = [regs, r.registrationNumber].filter(Boolean).join("; ");
        }
        if (!skipOverwrite) {
          const phones = mergePhones(
            String(pending.phones ?? d.phones ?? ""),
            r.promoterPhone,
          );
          if (phones !== (d.phones || "")) upd.phones = phones;
          if (!d.phone && r.promoterPhone) {
            upd.phone = r.promoterPhone.split(";")[0];
          }
          if (!d.email && r.promoterEmail) upd.email = r.promoterEmail;
          if (!d.district && r.district) upd.district = r.district;
          if (!d.pincode && r.pincode) upd.pincode = r.pincode;
        }
        if (Object.keys(upd).length) {
          upd.last_imported_at = now;
          upd.updated_at = now;
          updates.set(d.id, upd);
        }
      } else {
        const id = String(nextId++);
        const rec = {
          id,
          name: r.promoter,
          legal_name: r.promoter,
          rera_numbers: r.registrationNumber,
          contact_name: "",
          phone: r.promoterPhone.split(";")[0] || "",
          phones: r.promoterPhone,
          email: r.promoterEmail,
          website: "",
          city: r.district,
          color: "sage",
          active: "true",
          gstin: "",
          pan: "",
          address: "",
          billing_email: "",
          notes: "Created from MahaRERA import",
          partner_since: "",
          created_at: now,
          source: "MahaRERA import",
          last_imported_at: now,
          district: r.district,
          pincode: r.pincode,
          data_source: "MahaRERA import",
          updated_at: now,
        };
        inserts.push(rec);
        byName.set(key, [rec as unknown as Record<string, string>]);
        ids.set(key, id);
      }
    }
    if (inserts.length) await appendRows("Developers", inserts);
    if (updates.size) await updateRowsByIds("Developers", updates);
  });
  return { ids, ambiguous };
}

async function upsertReraRowsBatch(
  valid: Array<{ rowNumber: number; row: ImportRow; warnings: string[] }>,
  options: {
    batchId: string;
    importMode: ImportMode;
    syncDevelopers: boolean;
    now: string;
    sum: ImportSummary;
  },
) {
  const { batchId, importMode, syncDevelopers, now, sum } = options;
  if (!valid.length) return;

  const { ids, ambiguous } = syncDevelopers
    ? await syncDevelopersForRows(
        valid.map((v) => v.row),
        now,
        { skipOverwrite: importMode === "skip_existing" },
      )
    : { ids: new Map<string, string>(), ambiguous: new Set<string>() };

  for (const key of ambiguous) {
    sum.errors.push({
      row: 0,
      reason: `Warning: several developers match promoter "${key}"; project left unlinked for review`,
      values: "",
    });
  }

  await withSheetLock("tab:ReraProjects", async () => {
    const existing = await getRows("ReraProjects");
    let nextId = nextNumericId(existing);
    const state = new Map<string, Record<string, string>>();
    for (const r of existing) {
      const reg = (r.registration_number || "").trim().toUpperCase();
      if (reg) state.set(reg, r);
    }

    const updatesByReg = new Map<
      string,
      { key: string; patch: Record<string, unknown> }
    >();
    const insertsByReg = new Map<string, Record<string, unknown>>();

    for (const { row } of valid) {
      const reg = row.registrationNumber;
      const devId = ids.get(normalizeName(row.promoter)) || "";
      const cur = state.get(reg);
      if (!cur) {
        const rec: Record<string, unknown> = {
          id: nextId++,
          ...projectRecord(row),
          developer_id: devId,
          lead_id: "",
          source_url: OFFICIAL,
          data_source: "MahaRERA file import",
          import_batch_id: batchId,
          created_at: now,
          updated_at: now,
        };
        insertsByReg.set(reg, rec);
        state.set(reg, rec as unknown as Record<string, string>);
        sum.inserted++;
        continue;
      }

      if (insertsByReg.has(reg)) sum.withinFileDuplicates++;

      if (importMode === "skip_existing") {
        sum.skipped++;
        continue;
      }

      const upd: Record<string, unknown> = mergeProject(cur, row);
      if (devId && !cur.developer_id) upd.developer_id = devId;
      if (row.status && (!cur.project_status || upd.status)) {
        upd.project_status = row.status;
      }
      if (!Object.keys(upd).length) {
        sum.unchanged++;
        continue;
      }
      upd.updated_at = now;
      Object.assign(cur, upd);
      if (insertsByReg.has(reg)) {
        Object.assign(insertsByReg.get(reg)!, upd);
      } else {
        const sheetKey = (cur.registration_number || reg).trim();
        const prev = updatesByReg.get(reg);
        updatesByReg.set(reg, {
          key: sheetKey,
          patch: {
            ...(prev?.patch || {}),
            ...upd,
            import_batch_id: batchId,
          },
        });
      }
      sum.merged++;
    }

    if (insertsByReg.size) {
      await appendRows("ReraProjects", [...insertsByReg.values()]);
    }
    if (updatesByReg.size) {
      await batchUpdateRowsByKey(
        "ReraProjects",
        "registration_number",
        [...updatesByReg.values()],
      );
    }
  });
}

/**
 * Import one chunk (<= MAX_CHUNK_ROWS). Every row is handled independently:
 * invalid rows are reported, duplicates are merged or skipped per importMode,
 * nothing aborts the batch.
 */
export async function importReraChunk(input: ChunkInput): Promise<ImportSummary> {
  const sum = emptySummary();
  const now = new Date().toISOString();
  const importMode: ImportMode =
    input.importMode === "skip_existing" ? "skip_existing" : "merge";
  const syncDevelopers = input.syncDevelopers !== false;
  const valid: Array<{ rowNumber: number; row: ImportRow; warnings: string[] }> = [];

  input.rows.slice(0, MAX_CHUNK_ROWS).forEach((raw, i) => {
    const rowNumber = input.startRow + i;
    sum.total++;
    let res;
    try {
      res = validateRow(raw, rowNumber);
    } catch (e) {
      res = {
        ok: false as const,
        issue: {
          row: rowNumber,
          reason: e instanceof Error ? e.message : "Unreadable row",
          values: "",
        },
      };
    }
    if (!res.ok) {
      sum.failed++;
      sum.errors.push(res.issue);
      return;
    }
    if (!passesFilter(res.value.row, input.filter || {})) {
      sum.filteredOut++;
      sum.skipped++;
      return;
    }
    if (res.value.warnings.length) {
      sum.warnings += res.value.warnings.length;
      sum.errors.push({
        row: rowNumber,
        reason: `Warning: ${res.value.warnings.join("; ")}`,
        values: res.value.row.registrationNumber,
      });
    }
    valid.push(res.value);
  });

  if (valid.length) {
    await upsertReraRowsBatch(valid, {
      batchId: input.batchId,
      importMode,
      syncDevelopers,
      now,
      sum,
    });
  }
  await logBatch(input, sum, now);
  return sum;
}

/**
 * Parse and import (or dry-run preview) an entire .csv or .xlsx buffer
 * containing up to 5,000 rows in memory with single-pass batch Sheet writes.
 */
export async function importReraFileBuffer(
  input: ImportFileBufferInput,
): Promise<DryRunPreviewResult | FileImportResult> {
  const { headers, rows } = await parseReraWorkbookBuffer(
    input.buffer,
    input.fileName,
  );
  if (!headers.length || !rows.length) {
    throw new Error("The uploaded file contains no data rows.");
  }
  if (rows.length > MAX_FILE_IMPORT_ROWS) {
    throw new Error(
      `File has ${rows.length} rows, exceeding the ${MAX_FILE_IMPORT_ROWS.toLocaleString()}-row limit per upload. Split the file by district and upload in parts.`,
    );
  }

  const mapping = suggestMapping(headers);
  if (
    !input.dryRun &&
    (mapping.registrationNumber < 0 || mapping.projectName < 0)
  ) {
    throw new Error(
      "Could not detect registration number and project name columns in the file header.",
    );
  }

  const defaultDist =
    input.defaultDistrict &&
    input.defaultDistrict.trim() &&
    input.defaultDistrict.trim().toLowerCase() !== "all maharashtra"
      ? input.defaultDistrict.trim()
      : "";

  const filter: ImportFilter = {
    area: input.area,
    pincode: input.pincode,
    ongoingOnly: input.ongoingOnly === true,
  };

  const sum = emptySummary();
  const valid: Array<{ rowNumber: number; row: ImportRow; warnings: string[] }> = [];

  for (let idx = 0; idx < rows.length; idx++) {
    const cells = rows[idx];
    const rowNumber = idx + 2;
    sum.total++;
    const raw: Partial<Record<keyof ImportRow, string>> = {};
    for (const f of IMPORT_FIELDS) {
      const colIdx = mapping[f.key];
      if (colIdx !== undefined && colIdx >= 0) {
        raw[f.key] = String(cells[colIdx] ?? "").slice(0, 300);
      }
    }
    if (!String(raw.district ?? "").trim() && defaultDist) {
      raw.district = defaultDist;
    }

    let res;
    try {
      res = validateRow(raw, rowNumber);
    } catch (e) {
      res = {
        ok: false as const,
        issue: {
          row: rowNumber,
          reason: e instanceof Error ? e.message : "Unreadable row",
          values: "",
        },
      };
    }
    if (!res.ok) {
      sum.failed++;
      sum.errors.push(res.issue);
      continue;
    }
    if (!passesFilter(res.value.row, filter)) {
      sum.filteredOut++;
      sum.skipped++;
      continue;
    }
    if (res.value.warnings.length) {
      sum.warnings += res.value.warnings.length;
      sum.errors.push({
        row: rowNumber,
        reason: `Warning: ${res.value.warnings.join("; ")}`,
        values: res.value.row.registrationNumber,
      });
    }
    valid.push(res.value);
  }

  if (input.dryRun) {
    return {
      dryRun: true,
      previewHeaders: headers,
      mapping,
      totalRows: rows.length,
      sampleRows: rows.slice(0, 10),
      validationPreview: {
        validCount: valid.length,
        invalidCount: sum.failed,
        filteredOutCount: sum.filteredOut,
        warningCount: sum.warnings,
        sampleIssues: sum.errors.slice(0, 20),
      },
    };
  }

  const now = new Date().toISOString();
  const batchId = `b${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const importMode: ImportMode =
    input.importMode === "skip_existing" ? "skip_existing" : "merge";
  const syncDevelopers = input.syncDevelopers !== false;

  if (valid.length) {
    await upsertReraRowsBatch(valid, {
      batchId,
      importMode,
      syncDevelopers,
      now,
      sum,
    });
  }

  const status = sum.failed ? "Completed with errors" : "Completed";
  await withSheetLock("tab:ReraImports", async () => {
    const logRows = await getRows("ReraImports");
    await appendRow("ReraImports", {
      id: nextNumericId(logRows),
      batch_id: batchId,
      file_name: input.fileName.slice(0, 120),
      uploaded_by_id: input.userId ?? "",
      started_at: now,
      rows_total: sum.total,
      inserted: sum.inserted,
      merged: sum.merged,
      skipped: sum.skipped,
      failed: sum.failed,
      status,
      error_log_json: errorsJsonWithBudget(sum.errors, 40000),
      file_type: inferFileType(input.fileName),
      actor_name: (input.userName || "").slice(0, 120),
    });
  });

  return {
    batchId,
    summary: sum,
    errorCsv: buildImportErrorsCsv(sum.errors),
  };
}

async function logBatch(input: ChunkInput, sum: ImportSummary, now: string) {
  await withSheetLock("tab:ReraImports", async () => {
    const rows = await getRows("ReraImports");
    const cur = rows.find((r) => r.batch_id === input.batchId);
    if (!cur) {
      await appendRow("ReraImports", {
        id: nextNumericId(rows),
        batch_id: input.batchId,
        file_name: input.fileName.slice(0, 120),
        uploaded_by_id: input.userId ?? "",
        started_at: now,
        rows_total: sum.total,
        inserted: sum.inserted,
        merged: sum.merged,
        skipped: sum.skipped,
        failed: sum.failed,
        status: "Running",
        error_log_json: errorsJsonWithBudget(sum.errors, 40000),
        file_type: inferFileType(input.fileName, input.fileType),
        actor_name: (input.actorName || "").slice(0, 120),
      });
      return;
    }
    let prior: RowIssue[] = [];
    try {
      const parsed = JSON.parse(cur.error_log_json || "[]");
      if (Array.isArray(parsed)) prior = parsed as RowIssue[];
    } catch {
      prior = [];
    }
    const merged = [...prior, ...sum.errors];
    await updateRowById("ReraImports", cur.id, {
      rows_total: Number(cur.rows_total || 0) + sum.total,
      inserted: Number(cur.inserted || 0) + sum.inserted,
      merged: Number(cur.merged || 0) + sum.merged,
      skipped: Number(cur.skipped || 0) + sum.skipped,
      failed: Number(cur.failed || 0) + sum.failed,
      error_log_json: errorsJsonWithBudget(merged, 40000),
    });
  });
}

export async function finishReraImport(
  batchId: string,
  status: "Completed" | "Completed with errors" | "Aborted",
) {
  await withSheetLock("tab:ReraImports", async () => {
    const rows = await getRows("ReraImports");
    const cur = rows.find((r) => r.batch_id === batchId);
    if (cur) await updateRowById("ReraImports", cur.id, { status });
  });
}

export type ReraImportListItem = {
  id: number;
  batchId: string;
  fileName: string;
  startedAt: string;
  total: number;
  inserted: number;
  merged: number;
  skipped: number;
  failed: number;
  status: string;
  fileType?: string;
  actorName?: string;
  errors: RowIssue[];
};

export async function listReraImports(): Promise<ReraImportListItem[]> {
  const rows = await getRows("ReraImports");
  return rows
    .map((r) => ({
      id: Number(r.id),
      batchId: r.batch_id,
      fileName: r.file_name,
      startedAt: r.started_at,
      total: Number(r.rows_total || 0),
      inserted: Number(r.inserted || 0),
      merged: Number(r.merged || 0),
      skipped: Number(r.skipped || 0),
      failed: Number(r.failed || 0),
      status: r.status,
      fileType: r.file_type || "",
      actorName: r.actor_name || "",
      errors: (() => {
        try {
          const parsed = JSON.parse(r.error_log_json || "[]");
          return Array.isArray(parsed) ? (parsed as RowIssue[]) : [];
        } catch {
          return [];
        }
      })(),
    }))
    .sort((a, b) => b.id - a.id)
    .slice(0, 20);
}
