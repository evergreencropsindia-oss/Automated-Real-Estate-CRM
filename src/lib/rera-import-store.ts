import {
  emptySummary,
  mergePhones,
  mergeProject,
  normalizeName,
  passesFilter,
  validateRow,
  type ImportFilter,
  type ImportRow,
  type ImportSummary,
} from "./rera-import";
import {
  appendRow,
  appendRows,
  getRows,
  updateRowById,
  updateRowsByIds,
  withSheetLock,
} from "./sheets-db";
import { nextNumericId } from "./sheets-store";

export const MAX_CHUNK_ROWS = 200;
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
};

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
  promoter_phone: r.promoterPhone,
  promoter_email: r.promoterEmail,
  total_units: r.totalUnits,
});

/** Match or create Developers for the promoters in this chunk; returns promoter-key -> developer id. */
async function syncDevelopers(rows: ImportRow[], now: string): Promise<{ ids: Map<string, string>; ambiguous: Set<string> }> {
  const ids = new Map<string, string>();
  const ambiguous = new Set<string>();
  const named = rows.filter((r) => r.promoter);
  if (!named.length) return { ids, ambiguous };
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
      if (matches.length > 1) { ambiguous.add(key); continue; }
      if (matches.length === 1) {
        const d = matches[0];
        ids.set(key, d.id);
        const pending = updates.get(d.id) || {};
        const phones = mergePhones(String(pending.phones ?? d.phones ?? ""), r.promoterPhone);
        const upd: Record<string, unknown> = { ...pending };
        if (phones !== (d.phones || "")) upd.phones = phones;
        if (!d.phone && r.promoterPhone) upd.phone = r.promoterPhone.split(";")[0];
        if (!d.email && r.promoterEmail) upd.email = r.promoterEmail;
        const regs = String(pending.rera_numbers ?? d.rera_numbers ?? "");
        if (!regs.split(/[;,\s]+/).includes(r.registrationNumber)) upd.rera_numbers = [regs, r.registrationNumber].filter(Boolean).join("; ");
        if (Object.keys(upd).length) { upd.last_imported_at = now; updates.set(d.id, upd); }
      } else {
        const id = String(nextId++);
        const rec = {
          id, name: r.promoter, legal_name: r.promoter, rera_numbers: r.registrationNumber, contact_name: "",
          phone: r.promoterPhone.split(";")[0] || "", phones: r.promoterPhone, email: r.promoterEmail, website: "",
          city: r.district, color: "sage", active: "true", gstin: "", pan: "", address: "", billing_email: "",
          notes: "Created from MahaRERA import", partner_since: "", created_at: now, source: "MahaRERA import", last_imported_at: now,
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

/**
 * Import one chunk (<= MAX_CHUNK_ROWS). Every row is handled independently:
 * invalid rows are reported, duplicates are merged, nothing aborts the batch.
 */
export async function importReraChunk(input: ChunkInput): Promise<ImportSummary> {
  const sum = emptySummary();
  const now = new Date().toISOString();
  const valid: Array<{ rowNumber: number; row: ImportRow; warnings: string[] }> = [];
  input.rows.slice(0, MAX_CHUNK_ROWS).forEach((raw, i) => {
    const rowNumber = input.startRow + i;
    sum.total++;
    let res;
    try { res = validateRow(raw, rowNumber); }
    catch (e) { res = { ok: false as const, issue: { row: rowNumber, reason: e instanceof Error ? e.message : "Unreadable row", values: "" } }; }
    if (!res.ok) { sum.failed++; sum.errors.push(res.issue); return; }
    if (!passesFilter(res.value.row, input.filter || {})) { sum.filteredOut++; sum.skipped++; return; }
    if (res.value.warnings.length) {
      sum.warnings += res.value.warnings.length;
      sum.errors.push({ row: rowNumber, reason: `Warning: ${res.value.warnings.join("; ")}`, values: res.value.row.registrationNumber });
    }
    valid.push(res.value);
  });
  if (!valid.length) { await logBatch(input, sum, now); return sum; }

  const { ids, ambiguous } = await syncDevelopers(valid.map((v) => v.row), now);
  for (const key of ambiguous) sum.errors.push({ row: 0, reason: `Warning: several developers match promoter "${key}"; project left unlinked for review`, values: "" });

  await withSheetLock("tab:ReraProjects", async () => {
    const existing = await getRows("ReraProjects");
    let nextId = nextNumericId(existing);
    const state = new Map<string, Record<string, string>>();
    for (const r of existing) { const reg = (r.registration_number || "").trim().toUpperCase(); if (reg) state.set(reg, r); }
    const updates = new Map<string, Record<string, unknown>>();
    const insertsByReg = new Map<string, Record<string, unknown>>();
    for (const { row } of valid) {
      const reg = row.registrationNumber;
      const devId = ids.get(normalizeName(row.promoter)) || "";
      const cur = state.get(reg);
      if (!cur) {
        const rec: Record<string, unknown> = { id: nextId++, ...projectRecord(row), developer_id: devId, lead_id: "", source_url: OFFICIAL, data_source: "MahaRERA file import", import_batch_id: input.batchId, created_at: now, updated_at: now };
        insertsByReg.set(reg, rec);
        state.set(reg, rec as unknown as Record<string, string>);
        sum.inserted++;
        continue;
      }
      if (insertsByReg.has(reg)) sum.withinFileDuplicates++;
      const upd = mergeProject(cur, row);
      if (devId && !cur.developer_id) upd.developer_id = devId;
      if (!Object.keys(upd).length) { sum.unchanged++; continue; }
      upd.updated_at = now;
      Object.assign(cur, upd);
      if (insertsByReg.has(reg)) Object.assign(insertsByReg.get(reg)!, upd);
      else updates.set(String(cur.id), { ...(updates.get(String(cur.id)) || {}), ...upd, import_batch_id: input.batchId });
      sum.merged++;
    }
    if (insertsByReg.size) await appendRows("ReraProjects", [...insertsByReg.values()]);
    if (updates.size) await updateRowsByIds("ReraProjects", updates);
  });
  await logBatch(input, sum, now);
  return sum;
}

async function logBatch(input: ChunkInput, sum: ImportSummary, now: string) {
  await withSheetLock("tab:ReraImports", async () => {
    const rows = await getRows("ReraImports");
    const cur = rows.find((r) => r.batch_id === input.batchId);
    if (!cur) {
      await appendRow("ReraImports", {
        id: nextNumericId(rows), batch_id: input.batchId, file_name: input.fileName.slice(0, 120), uploaded_by_id: input.userId ?? "",
        started_at: now, rows_total: sum.total, inserted: sum.inserted, merged: sum.merged, skipped: sum.skipped, failed: sum.failed,
        status: "Running", error_log_json: JSON.stringify(sum.errors.slice(0, MAX_ERROR_LOG)),
      });
      return;
    }
    let prior: unknown[] = [];
    try { prior = JSON.parse(cur.error_log_json || "[]"); } catch { prior = []; }
    const merged = [...prior, ...sum.errors].slice(0, MAX_ERROR_LOG);
    await updateRowById("ReraImports", cur.id, {
      rows_total: Number(cur.rows_total || 0) + sum.total, inserted: Number(cur.inserted || 0) + sum.inserted,
      merged: Number(cur.merged || 0) + sum.merged, skipped: Number(cur.skipped || 0) + sum.skipped,
      failed: Number(cur.failed || 0) + sum.failed, error_log_json: JSON.stringify(merged),
    });
  });
}

export async function finishReraImport(batchId: string, status: "Completed" | "Completed with errors" | "Aborted") {
  await withSheetLock("tab:ReraImports", async () => {
    const rows = await getRows("ReraImports");
    const cur = rows.find((r) => r.batch_id === batchId);
    if (cur) await updateRowById("ReraImports", cur.id, { status });
  });
}

export async function listReraImports() {
  const rows = await getRows("ReraImports");
  return rows.map((r) => ({
    id: Number(r.id), batchId: r.batch_id, fileName: r.file_name, startedAt: r.started_at, total: Number(r.rows_total || 0),
    inserted: Number(r.inserted || 0), merged: Number(r.merged || 0), skipped: Number(r.skipped || 0), failed: Number(r.failed || 0),
    status: r.status, errors: (() => { try { return JSON.parse(r.error_log_json || "[]"); } catch { return []; } })(),
  })).sort((a, b) => b.id - a.id).slice(0, 20);
}
