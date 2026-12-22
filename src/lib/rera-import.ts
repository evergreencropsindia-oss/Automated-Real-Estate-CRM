import ExcelJS from "exceljs";

// Pure / buffer helpers for importing MahaRERA project exports (CSV / XLSX).
// Persistence lives in rera-import-store.ts.

export type ImportMode = "merge" | "skip_existing";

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

export const IMPORT_FIELDS: Array<{
  key: keyof ImportRow;
  label: string;
  synonyms: string[];
}> = [
  {
    key: "registrationNumber",
    label: "Registration number",
    synonyms: [
      "maharera registration no",
      "maharera registration number",
      "rera registration no",
      "rera registration number",
      "maharera reg no",
      "registration no",
      "registration number",
      "rera no",
      "rera number",
      "rera registration",
      "reg no",
      "project registration no",
      "certificate no",
    ],
  },
  {
    key: "projectName",
    label: "Project name",
    synonyms: [
      "name of the project",
      "project name",
      "name of project",
      "project title",
      "project",
    ],
  },
  {
    key: "promoter",
    label: "Promoter / builder",
    synonyms: [
      "promoter name",
      "name of the promoter",
      "name of promoter",
      "promoter company",
      "promoter",
      "builder",
      "developer",
      "organization name",
      "company name",
    ],
  },
  {
    key: "promoterPhone",
    label: "Promoter phone",
    synonyms: [
      "promoter mobile",
      "promoter contact",
      "contact mobile",
      "mobile no",
      "mobile number",
      "mobile",
      "phone",
      "contact no",
      "contact number",
      "telephone",
      "contact",
    ],
  },
  {
    key: "promoterEmail",
    label: "Promoter email",
    synonyms: [
      "official email",
      "promoter email id",
      "promoter email",
      "email id",
      "email address",
      "e-mail",
      "email",
    ],
  },
  {
    key: "district",
    label: "District",
    synonyms: ["district name", "district"],
  },
  {
    key: "taluka",
    label: "Taluka",
    synonyms: ["sub district", "sub-district", "taluka name", "taluka", "tehsil"],
  },
  {
    key: "area",
    label: "Area / locality",
    synonyms: [
      "project address",
      "project location",
      "area",
      "locality",
      "village name",
      "village",
      "location",
      "address",
      "sector",
    ],
  },
  {
    key: "pincode",
    label: "Pincode",
    synonyms: ["pincode", "pin code", "postal code", "pin", "zip"],
  },
  {
    key: "projectType",
    label: "Project type",
    synonyms: ["project type", "project category", "type of project", "type"],
  },
  {
    key: "registrationDate",
    label: "Registration date",
    synonyms: [
      "original registration date",
      "date of registration",
      "registration date",
      "registered on",
      "reg date",
    ],
  },
  {
    key: "completionDate",
    label: "Completion date",
    synonyms: [
      "revised proposed date of completion",
      "proposed date of completion",
      "proposed completion date",
      "extended completion date",
      "revised completion date",
      "completion date",
      "proposed completion",
      "end date",
    ],
  },
  {
    key: "status",
    label: "Status",
    synonyms: ["project status", "construction status", "current status", "status"],
  },
  {
    key: "totalUnits",
    label: "Total units",
    synonyms: [
      "total no of units",
      "sanctioned units",
      "total units",
      "no of units",
      "number of units",
      "units",
    ],
  },
];

function detectCsvDelimiter(text: string): "," | ";" | "\t" {
  let comma = 0;
  let semi = 0;
  let tab = 0;
  let inQuotes = false;
  let sawContent = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') i++;
        else inQuotes = false;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
      sawContent = true;
      continue;
    }
    if (ch === "\n" || ch === "\r") {
      if (sawContent) break;
      continue;
    }
    if (ch.trim() !== "") sawContent = true;
    if (ch === ",") comma++;
    else if (ch === ";") semi++;
    else if (ch === "\t") tab++;
  }
  if (comma === 0) {
    if (tab > 0 && tab >= semi) return "\t";
    if (semi > 0) return ";";
  }
  return ",";
}

/**
 * RFC-4180 style CSV parser.
 * Supports UTF-8 BOM stripping, quoted multiline cells, escaped quotes "",
 * CRLF/LF/CR, and comma/semicolon/tab delimiter auto-detection on header line.
 */
export function parseCsv(input: string): string[][] {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const delim = detectCsvDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delim) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      cell = "";
      if (row.some((c) => c.trim() !== "")) rows.push(row);
      row = [];
    } else {
      cell += ch;
    }
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== "")) rows.push(row);
  return rows;
}

function unwrapExcelValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? value.toISOString().slice(0, 10) : "";
  }
  if (typeof value === "object") {
    const v = value as {
      error?: unknown;
      richText?: Array<{ text?: string }>;
      formula?: string;
      sharedFormula?: string;
      result?: unknown;
      text?: unknown;
      hyperlink?: unknown;
    };
    if ("error" in v && v.error !== undefined) return "";
    if (Array.isArray(v.richText)) {
      return v.richText.map((part) => String(part?.text ?? "")).join("");
    }
    if ("formula" in v || "sharedFormula" in v) {
      return "result" in v && v.result !== undefined
        ? unwrapExcelValue(v.result)
        : "";
    }
    if ("text" in v || "hyperlink" in v) {
      return String(v.text ?? v.hyperlink ?? "");
    }
    return String(value);
  }
  return String(value);
}

/**
 * Parse a .csv or .xlsx buffer into { headers, rows }.
 * Rejects legacy .xls binary files and invalid .xlsx ZIP payloads with clear errors.
 */
export async function parseReraWorkbookBuffer(
  buffer: Buffer,
  fileName: string,
): Promise<{ headers: string[]; rows: string[][] }> {
  const lower = fileName.trim().toLowerCase();
  if (/\.xls$/.test(lower)) {
    throw new Error(
      "Legacy .xls binary files are not supported directly; export as .csv or re-save as .xlsx in Excel/Google Sheets.",
    );
  }

  if (lower.endsWith(".csv") || lower.endsWith(".txt")) {
    const grid = parseCsv(buffer.toString("utf8"));
    if (!grid.length) return { headers: [], rows: [] };
    return {
      headers: grid[0].map((h) => h.trim()),
      rows: grid.slice(1),
    };
  }

  if (!lower.endsWith(".xlsx")) {
    throw new Error("Unsupported file type. Upload a .csv or .xlsx file.");
  }

  if (
    buffer.length < 4 ||
    buffer[0] !== 0x50 ||
    buffer[1] !== 0x4b ||
    buffer[2] !== 0x03 ||
    buffer[3] !== 0x04
  ) {
    throw new Error("Invalid .xlsx file: missing ZIP file header.");
  }

  const wb = new ExcelJS.Workbook();
  const ab = buffer.buffer.slice(
    buffer.byteOffset,
    buffer.byteOffset + buffer.byteLength,
  );
  await wb.xlsx.load(ab as ArrayBuffer);

  const grids: string[][][] = [];
  for (const ws of wb.worksheets) {
    const sheetRows: string[][] = [];
    ws.eachRow({ includeEmpty: false }, (row) => {
      const cells: string[] = [];
      const count = row.cellCount;
      for (let c = 1; c <= count; c++) {
        cells.push(unwrapExcelValue(row.getCell(c).value));
      }
      if (cells.some((x) => x.trim() !== "")) {
        sheetRows.push(cells);
      }
    });
    if (sheetRows.length > 0) {
      grids.push(sheetRows);
    }
  }

  if (!grids.length) return { headers: [], rows: [] };

  let chosen = grids[0];
  for (const grid of grids) {
    const mapped = suggestMapping(grid[0].map((h) => h.trim()));
    const matchCount = Object.values(mapped).filter((idx) => idx >= 0).length;
    if (matchCount >= 2) {
      chosen = grid;
      break;
    }
  }

  return {
    headers: chosen[0].map((h) => h.trim()),
    rows: chosen.slice(1),
  };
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
      if (i !== -1) {
        idx = i;
        break;
      }
    }
    if (idx === -1) {
      for (const syn of f.synonyms) {
        const i = normalized.findIndex((h, n) => !used.has(n) && h.includes(syn));
        if (i !== -1) {
          idx = i;
          break;
        }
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
export const isValidRegistration = (v: string) =>
  REG_RE.test(normalizeRegistration(v));

/**
 * Normalise to a 10-digit Indian mobile, STD landline (0 + 9-10 digits),
 * or E.164 international number (+7..15 digits); returns "" when invalid.
 */
export function normalizePhone(v: string): string {
  const trimmed = v.trim();
  if (!trimmed) return "";
  const digits = trimmed.replace(/\D/g, "");
  if (!digits) return "";
  let d = digits;
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  if (/^[6-9]\d{9}$/.test(d)) return d;
  if (/^0\d{9,10}$/.test(digits)) return digits;
  if (trimmed.startsWith("+") && /^\d{7,15}$/.test(digits)) {
    return `+${digits}`;
  }
  return "";
}

/** Accepts DD/MM/YYYY, DD-MM-YYYY, YYYY-MM-DD, Excel serials. Returns YYYY-MM-DD or "". */
export function normalizeDate(v: string): string {
  const s = v.trim();
  if (!s) return "";
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  let y: number, mo: number, d: number;
  if (m) {
    y = +m[1];
    mo = +m[2];
    d = +m[3];
  } else if ((m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s))) {
    d = +m[1];
    mo = +m[2];
    y = +m[3];
  } else if (/^\d{5}$/.test(s)) {
    const t = new Date(Date.UTC(1899, 11, 30) + Number(s) * 86400000);
    return t.toISOString().slice(0, 10);
  } else {
    return "";
  }
  const t = new Date(Date.UTC(y, mo - 1, d));
  if (
    t.getUTCFullYear() !== y ||
    t.getUTCMonth() !== mo - 1 ||
    t.getUTCDate() !== d
  ) {
    return "";
  }
  return t.toISOString().slice(0, 10);
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PLACEHOLDER_EMAILS = new Set([
  "n/a",
  "na",
  "-",
  "--",
  "nil",
  "none",
  "null",
]);
/** Neutralise spreadsheet formula injection. */
export const safeCell = (v: string) =>
  /^[=+\-@]/.test(v) && !/^[+-]?\d+(\.\d+)?$/.test(v) ? `'${v}` : v;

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
  const fail = (reason: string) => ({
    ok: false as const,
    issue: {
      row: rowNumber,
      reason,
      values: JSON.stringify(raw).slice(0, 300),
    },
  });
  const reg = normalizeRegistration(get("registrationNumber"));
  if (!reg) return fail("Missing registration number");
  if (!REG_RE.test(reg)) {
    return fail(`Invalid registration number "${reg}" (expected P + 11 digits)`);
  }
  const projectName = get("projectName");
  if (!projectName) return fail("Missing project name");
  const warnings: string[] = [];

  const rawArea = get("area");
  let pincode = get("pincode").replace(/\s+/g, "");
  if (pincode && !/^[1-9]\d{5}$/.test(pincode)) {
    warnings.push(`Invalid pincode "${pincode}" cleared`);
    pincode = "";
  }
  if (!pincode && rawArea) {
    const pinMatch = /\b([1-9]\d{5})\b/.exec(rawArea);
    if (pinMatch) pincode = pinMatch[1];
  }

  let promoterPhone = "";
  const phoneRaw = get("promoterPhone");
  if (phoneRaw) {
    // Allow several numbers separated by , ; / |
    const nums = phoneRaw.split(/[,;/|]+/).map(normalizePhone).filter(Boolean);
    if (nums.length) promoterPhone = [...new Set(nums)].join(";");
    else warnings.push(`Invalid phone "${phoneRaw}" cleared`);
  }

  let promoterEmail = "";
  const emailRaw = get("promoterEmail");
  if (emailRaw && !PLACEHOLDER_EMAILS.has(emailRaw.toLowerCase())) {
    const candidates = emailRaw
      .split(/[,;]+/)
      .map((s) => s.trim())
      .filter((s) => s && !PLACEHOLDER_EMAILS.has(s.toLowerCase()));
    const validEmail = candidates.find((c) => EMAIL_RE.test(c));
    if (validEmail) {
      promoterEmail = validEmail;
    } else if (candidates.length) {
      warnings.push(`Invalid email "${emailRaw}" cleared`);
    }
  }

  const dateOf = (k: "registrationDate" | "completionDate") => {
    const v = get(k);
    if (!v) return "";
    const n = normalizeDate(v);
    if (!n) {
      warnings.push(
        `Unreadable ${k === "registrationDate" ? "registration" : "completion"} date "${v}" cleared`,
      );
    }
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
    area: safeCell(rawArea),
    pincode,
    projectType: safeCell(get("projectType")) || "Residential",
    registrationDate: dateOf("registrationDate"),
    completionDate: dateOf("completionDate"),
    status: safeCell(get("status")) || "Registered",
    totalUnits: /^\d+$/.test(totalUnitsRaw) ? totalUnitsRaw : "",
  };
  return { ok: true, value: { rowNumber, row, warnings } };
}

export type ImportFilter = {
  area?: string;
  pincode?: string;
  ongoingOnly?: boolean;
};

const INACTIVE_STATUS_RE = /\b(completed|lapsed|revoked|cancelled)\b/i;

/**
 * Area matches district, taluka or locality (case-insensitive substring).
 * "All Maharashtra"/empty = no filter.
 * Pincode matches exact 6-digit or 3-5 digit prefix.
 * ongoingOnly excludes Completed / Lapsed / Revoked / Cancelled rows.
 */
export function passesFilter(row: ImportRow, f: ImportFilter): boolean {
  const area = (f.area || "").trim().toLowerCase();
  if (area && area !== "all maharashtra") {
    const hay = [row.district, row.taluka, row.area].map((x) =>
      String(x || "").toLowerCase(),
    );
    if (!hay.some((x) => x.includes(area))) return false;
  }
  const pin = (f.pincode || "").trim();
  if (pin && !String(row.pincode || "").startsWith(pin)) return false;
  if (f.ongoingOnly === true && INACTIVE_STATUS_RE.test(row.status || "")) {
    return false;
  }
  return true;
}

const FILL_BLANK_ONLY: Array<[keyof ImportRow, string]> = [
  ["projectName", "project_name"],
  ["promoter", "promoter"],
  ["district", "district"],
  ["taluka", "taluka"],
  ["area", "area"],
  ["pincode", "pincode"],
  ["promoterEmail", "promoter_email"],
  ["registrationDate", "registration_date"],
  ["totalUnits", "total_units"],
  ["projectType", "project_type"],
];
/** Fields where the file is authoritative because registry values change over time. */
const FILE_WINS: Array<[keyof ImportRow, string]> = [
  ["status", "status"],
  ["completionDate", "completion_date"],
];

/** Merge phones (semicolon separated), keeping existing order, no duplicates. */
export function mergePhones(existing: string, incoming: string): string {
  const all = [...existing.split(/[;,]/), ...incoming.split(/[;,]/)]
    .map((s) => s.trim())
    .filter(Boolean);
  return [...new Set(all)].join(";");
}

/**
 * Merge an incoming row into an existing ReraProjects sheet row. Existing
 * non-empty values are never overwritten, except status and completion date.
 * Returns only the changed columns (empty object => nothing to write).
 */
export function mergeProject(
  existing: Record<string, string>,
  inc: ImportRow,
): Record<string, string> {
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

/**
 * Serialize errors iteratively so the resulting JSON string NEVER exceeds maxChars.
 * Reserves room for a truncation sentinel when issues must be omitted.
 */
export function errorsJsonWithBudget(
  errors: RowIssue[],
  maxChars = 40000,
): string {
  const direct = JSON.stringify(errors);
  if (direct.length <= maxChars) return direct;

  const softCap = Math.min(39500, Math.max(256, maxChars - 500));
  const kept: RowIssue[] = [];
  let approxLen = 2; // "[]"
  for (let i = 0; i < errors.length; i++) {
    const serialized = JSON.stringify(errors[i]);
    const addedLen = serialized.length + (kept.length > 0 ? 1 : 0);
    if (approxLen + addedLen > softCap) break;
    kept.push(errors[i]);
    approxLen += addedLen;
  }

  let omitted = errors.length - kept.length;
  const makeSentinel = (count: number): RowIssue => ({
    row: 0,
    reason: `Truncated: ${count} additional issues omitted from Sheet log (download CSV for full list)`,
    values: "",
  });

  let out = JSON.stringify([...kept, makeSentinel(omitted)]);
  while (out.length > maxChars && kept.length > 0) {
    kept.pop();
    omitted = errors.length - kept.length;
    out = JSON.stringify([...kept, makeSentinel(omitted)]);
  }
  if (out.length > maxChars) {
    return JSON.stringify([makeSentinel(errors.length)]).slice(0, maxChars);
  }
  return out;
}

/** Build an RFC-4180 CSV download of all row issues/warnings. */
export function buildImportErrorsCsv(errors: RowIssue[]): string {
  const esc = (v: string | number) => {
    const raw = String(v ?? "");
    const neutralized =
      /^[=+\-@\t\r]/.test(raw) && !/^[+-]?\d+(\.\d+)?$/.test(raw) ? `'${raw}` : raw;
    return `"${neutralized.replace(/"/g, '""')}"`;
  };
  return [
    "Row,Problem,Values",
    ...errors.map((e) => [e.row, e.reason, e.values].map(esc).join(",")),
  ].join("\r\n");
}

export type ImportSummary = {
  total: number;
  inserted: number;
  merged: number;
  unchanged: number;
  skipped: number;
  failed: number;
  filteredOut: number;
  withinFileDuplicates: number;
  warnings: number;
  errors: RowIssue[];
};
export const emptySummary = (): ImportSummary => ({
  total: 0,
  inserted: 0,
  merged: 0,
  unchanged: 0,
  skipped: 0,
  failed: 0,
  filteredOut: 0,
  withinFileDuplicates: 0,
  warnings: 0,
  errors: [],
});

export const normalizeName = (s: string) =>
  s
    .toLowerCase()
    .replace(/\b(pvt|private|ltd|limited|llp|and|&)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
