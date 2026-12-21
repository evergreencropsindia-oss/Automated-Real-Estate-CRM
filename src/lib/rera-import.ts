// Pure helpers for importing MahaRERA project exports (CSV / rows parsed from
// Excel). No I/O here: parsing, header mapping, per-row validation, filtering
// and merge rules. Persistence lives in rera-import-store.ts.

export type ImportRow = {
  registrationNumber: string;
  projectName: string;
  promoter: string;
  promoterPhone: string;
  promoterEmail: string;
  district: string;
  taluka: string;
  area: string;
  pincode: string;
  projectType: string;
  registrationDate: string;
  completionDate: string;
  status: string;
  totalUnits: string;
};

export const IMPORT_FIELDS: Array<{ key: keyof ImportRow; label: string; synonyms: string[] }> = [
  { key: "registrationNumber", label: "Registration number", synonyms: ["registration no", "registration number", "rera no", "rera number", "rera registration", "reg no", "project registration no", "certificate no"] },
  { key: "projectName", label: "Project name", synonyms: ["project name", "name of project", "project"] },
  { key: "promoter", label: "Promoter / builder", synonyms: ["promoter name", "promoter", "builder", "developer", "name of promoter", "organization name"] },
  { key: "promoterPhone", label: "Promoter phone", synonyms: ["mobile", "mobile no", "mobile number", "phone", "contact no", "contact number", "promoter mobile", "promoter contact"] },
  { key: "promoterEmail", label: "Promoter email", synonyms: ["email", "email id", "promoter email", "e-mail"] },
  { key: "district", label: "District", synonyms: ["district"] },
  { key: "taluka", label: "Taluka", synonyms: ["taluka", "tehsil"] },
  { key: "area", label: "Area / locality", synonyms: ["area", "locality", "village", "location", "project location"] },
  { key: "pincode", label: "Pincode", synonyms: ["pincode", "pin code", "pin", "postal code"] },
  { key: "projectType", label: "Project type", synonyms: ["project type", "type", "project category"] },
  { key: "registrationDate", label: "Registration date", synonyms: ["registration date", "date of registration", "registered on", "reg date"] },
  { key: "completionDate", label: "Completion date", synonyms: ["completion date", "proposed completion", "proposed date of completion", "revised completion date", "end date"] },
  { key: "status", label: "Status", synonyms: ["status", "project status"] },
  { key: "totalUnits", label: "Total units", synonyms: ["total units", "units", "no of units", "number of units"] },
];

/** RFC-4180 style CSV parser. Handles BOM, quotes, escaped quotes, CRLF. */
export function parseCsv(input: string): string[][] {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; } else inQuotes = false;
      } else cell += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((c) => c.trim() !== "")) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== "")) rows.push(row);
  return rows;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Suggest a column mapping: field -> header index (-1 when not found). */
export function suggestMapping(headers: string[]): Record<keyof ImportRow, number> {
  const normalized = headers.map(norm);
  const out = {} as Record<keyof ImportRow, number>;
  const used = new Set<number>();
  for (const f of IMPORT_FIELDS) {
    let idx = -1;
    for (const syn of f.synonyms) {
      const i = normalized.findIndex((h, n) => h === syn && !used.has(n));
      if (i !== -1) { idx = i; break; }
    }
    if (idx === -1) {
      for (const syn of f.synonyms) {
        const i = normalized.findIndex((h, n) => !used.has(n) && h.includes(syn));
        if (i !== -1) { idx = i; break; }
      }
    }
    if (idx !== -1) used.add(idx);
    out[f.key] = idx;
  }
  return out;
}

export function normalizeRegistration(v: string): string {
  return v.replace(/\s+/g, "").toUpperCase();
}
const REG_RE = /^P\d{11}$/;
export const isValidRegistration = (v: string) => REG_RE.test(normalizeRegistration(v));

/** Normalise to a 10-digit Indian mobile; returns "" when not valid. */
export function normalizePhone(v: string): string {
  const digits = v.replace(/\D/g, "");
  let d = digits;
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : "";
}

/** Accepts DD/MM/YYYY, DD-MM-YYYY, YYYY-MM-DD, Excel serials. Returns YYYY-MM-DD or "". */
export function normalizeDate(v: string): string {
  const s = v.trim();
  if (!s) return "";
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  let y: number, mo: number, d: number;
  if (m) { y = +m[1]; mo = +m[2]; d = +m[3]; }
  else if ((m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s))) { d = +m[1]; mo = +m[2]; y = +m[3]; }
  else if (/^\d{5}$/.test(s)) {
    const t = new Date(Date.UTC(1899, 11, 30) + Number(s) * 86400000);
    return t.toISOString().slice(0, 10);
  } else return "";
  const t = new Date(Date.UTC(y, mo - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) return "";
  return t.toISOString().slice(0, 10);
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** Neutralise spreadsheet formula injection. */
export const safeCell = (v: string) => (/^[=+\-@]/.test(v) && !/^[+-]?\d/.test(v) ? `'${v}` : v);

export type RowIssue = { row: number; reason: string; values: string };
export type ValidatedRow = { rowNumber: number; row: ImportRow; warnings: string[] };

/**
 * Validate one raw row (field -> string). Returns either a normalised row or
 * the failure reason. Never throws.
 */
export function validateRow(
  raw: Partial<Record<keyof ImportRow, string>>,
  rowNumber: number,
): { ok: true; value: ValidatedRow } | { ok: false; issue: RowIssue } {
  const get = (k: keyof ImportRow) => String(raw[k] ?? "").trim();
  const fail = (reason: string) => ({ ok: false as const, issue: { row: rowNumber, reason, values: JSON.stringify(raw).slice(0, 300) } });
  const reg = normalizeRegistration(get("registrationNumber"));
  if (!reg) return fail("Missing registration number");
  if (!REG_RE.test(reg)) return fail(`Invalid registration number "${reg}" (expected P + 11 digits)`);
  const projectName = get("projectName");
  if (!projectName) return fail("Missing project name");
  const warnings: string[] = [];
  let pincode = get("pincode").replace(/\s+/g, "");
  if (pincode && !/^[1-9]\d{5}$/.test(pincode)) { warnings.push(`Invalid pincode "${pincode}" cleared`); pincode = ""; }
  let promoterPhone = "";
  const phoneRaw = get("promoterPhone");
  if (phoneRaw) {
    // Allow several numbers separated by , ; /
    const nums = phoneRaw.split(/[,;/|]+/).map(normalizePhone).filter(Boolean);
    if (nums.length) promoterPhone = [...new Set(nums)].join(";");
    else warnings.push(`Invalid phone "${phoneRaw}" cleared`);
  }
  let promoterEmail = get("promoterEmail");
  if (promoterEmail && !EMAIL_RE.test(promoterEmail)) { warnings.push(`Invalid email "${promoterEmail}" cleared`); promoterEmail = ""; }
  const dateOf = (k: "registrationDate" | "completionDate") => {
    const v = get(k);
    if (!v) return "";
    const n = normalizeDate(v);
    if (!n) warnings.push(`Unreadable ${k === "registrationDate" ? "registration" : "completion"} date "${v}" cleared`);
    return n;
  };
  const totalUnitsRaw = get("totalUnits").replace(/,/g, "");
  const row: ImportRow = {
    registrationNumber: reg,
    projectName: safeCell(projectName),
    promoter: safeCell(get("promoter")),
    promoterPhone,
    promoterEmail: safeCell(promoterEmail),
    district: safeCell(get("district")),
    taluka: safeCell(get("taluka")),
    area: safeCell(get("area")),
    pincode,
    projectType: safeCell(get("projectType")) || "Residential",
    registrationDate: dateOf("registrationDate"),
    completionDate: dateOf("completionDate"),
    status: safeCell(get("status")) || "Registered",
    totalUnits: /^\d+$/.test(totalUnitsRaw) ? totalUnitsRaw : "",
  };
  return { ok: true, value: { rowNumber, row, warnings } };
}

export type ImportFilter = { area?: string; pincode?: string };

/** Area matches district, taluka or locality (case-insensitive). "All Maharashtra"/empty = no filter. */
export function passesFilter(row: ImportRow, f: ImportFilter): boolean {
  const area = (f.area || "").trim().toLowerCase();
  if (area && area !== "all maharashtra") {
    const hay = [row.district, row.taluka, row.area].map((x) => x.toLowerCase());
    if (!hay.includes(area)) return false;
  }
  const pin = (f.pincode || "").trim();
  if (pin && row.pincode !== pin) return false;
  return true;
}

const FILL_BLANK_ONLY: Array<[keyof ImportRow, string]> = [
  ["projectName", "project_name"], ["promoter", "promoter"], ["district", "district"], ["taluka", "taluka"],
  ["area", "area"], ["pincode", "pincode"], ["promoterEmail", "promoter_email"], ["registrationDate", "registration_date"],
  ["totalUnits", "total_units"], ["projectType", "project_type"],
];
/** Fields where the file is authoritative because registry values change over time. */
const FILE_WINS: Array<[keyof ImportRow, string]> = [["status", "status"], ["completionDate", "completion_date"]];

/** Merge phones (semicolon separated), keeping existing order, no duplicates. */
export function mergePhones(existing: string, incoming: string): string {
  const all = [...existing.split(/[;,]/), ...incoming.split(/[;,]/)].map((s) => s.trim()).filter(Boolean);
  return [...new Set(all)].join(";");
}

/**
 * Merge an incoming row into an existing ReraProjects sheet row. Existing
 * non-empty values are never overwritten, except status and completion date.
 * Returns only the changed columns (empty object => nothing to write).
 */
export function mergeProject(existing: Record<string, string>, inc: ImportRow): Record<string, string> {
  const updates: Record<string, string> = {};
  for (const [k, col] of FILL_BLANK_ONLY) {
    const cur = (existing[col] || "").trim();
    const val = inc[k];
    if (!cur && val) updates[col] = val;
  }
  for (const [k, col] of FILE_WINS) {
    const val = inc[k];
    if (val && val !== (existing[col] || "")) updates[col] = val;
  }
  const phones = mergePhones(existing.promoter_phone || "", inc.promoterPhone);
  if (phones !== (existing.promoter_phone || "")) updates.promoter_phone = phones;
  return updates;
}

export type ImportSummary = {
  total: number; inserted: number; merged: number; unchanged: number; skipped: number; failed: number;
  filteredOut: number; withinFileDuplicates: number; warnings: number; errors: RowIssue[];
};
export const emptySummary = (): ImportSummary => ({ total: 0, inserted: 0, merged: 0, unchanged: 0, skipped: 0, failed: 0, filteredOut: 0, withinFileDuplicates: 0, warnings: 0, errors: [] });

export const normalizeName = (s: string) => s.toLowerCase().replace(/\b(pvt|private|ltd|limited|llp|and|&)\b/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
