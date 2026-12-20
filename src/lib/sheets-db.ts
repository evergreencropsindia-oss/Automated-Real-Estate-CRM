import { google, sheets_v4 } from "googleapis";

export const SHEET_SCHEMAS: Record<string, string[]> = {
  Members: [
    "id",
    "name",
    "email",
    "role",
    "active",
    "service_areas",
    "whatsapp_number",
    "username",
    "password_hash",
    "title",
    "phone",
    "color",
    "monthly_target",
    "worksheet_opt_in",
    "created_at",
  ],
  Clients: [
    "id",
    "name",
    "phone",
    "email",
    "owner_id",
    "budget",
    "location",
    "bedrooms",
    "area_sqft",
    "stage",
    "consent",
    "notes",
    "created_at",
    "company",
    "client_type",
    "vertical",
    "home_loan",
    "source",
    "tags",
    "score",
    "color",
    "demo",
    "created_by_id",
    "last_contact_at",
    "updated_at",
  ],
  Leads: [
    "id",
    "client_id",
    "name",
    "phone",
    "email",
    "source",
    "stage",
    "owner_id",
    "property_interest",
    "created_at",
    "budget",
    "location",
    "beds",
    "area",
    "color",
    "unread",
    "consent",
    "demo",
    "external_id",
    "last_inbound_at",
    "last_contact_at",
    "last_followup_at",
  ],
  Properties: [
    "id",
    "title",
    "location",
    "price",
    "bedrooms",
    "area_sqft",
    "type",
    "status",
    "developer_id",
    "created_at",
    "city",
    "category",
    "baths",
    "image",
    "available",
    "description",
    "project_name",
    "rera_number",
    "phase",
    "carpet_area",
    "possession",
  ],
  Visits: [
    "id",
    "client_id",
    "property_id",
    "member_id",
    "visit_date",
    "status",
    "notes",
    "created_at",
    "lead_id",
  ],
  Activities: [
    "id",
    "client_id",
    "lead_id",
    "member_id",
    "type",
    "summary",
    "created_at",
    "status",
    "external_id",
  ],
  Tasks: [
    "id",
    "title",
    "client_id",
    "assigned_to",
    "due_date",
    "status",
    "priority",
    "code",
    "category",
    "related_type",
    "note",
    "completed_at",
    "created_by_id",
    "created_at",
  ],
  Quotations: [
    "id",
    "client_id",
    "property_id",
    "total_amount",
    "gst",
    "status",
    "created_at",
    "reference",
    "lender_id",
    "vertical",
    "property_value",
    "loan_amount",
    "subtotal",
    "cash_requirement",
    "invoice_number",
    "invoice_id",
    "commission_invoice_id",
    "valid_until",
    "note",
    "created_by_id",
    "updated_at",
    "items_json",
  ],
  Invoices: [
    "id",
    "quotation_id",
    "invoice_number",
    "client_id",
    "amount",
    "status",
    "issued_at",
    "kind",
    "developer_id",
    "agreement_id",
    "bill_to_name",
    "bill_to_address",
    "bill_to_gstin",
    "bill_to_email",
    "due_date",
    "subtotal",
    "tax_total",
    "amount_paid",
    "notes",
    "template",
    "discount",
    "round_off",
    "po_number",
    "place_of_supply",
    "payment_terms",
    "bank_details",
    "custom_fields",
    "currency",
    "sent_at",
    "demo",
    "created_by_id",
    "updated_at",
    "items_json",
  ],
  LoanProfiles: [
    "id",
    "client_id",
    "requested_amount",
    "income",
    "credit_score",
    "status",
    "lender_id",
    "vertical",
    "purpose",
    "employment",
    "co_applicant_income",
    "existing_emi",
    "age",
    "employment_months",
    "property_value",
    "tenure_years",
    "city",
    "property_type",
    "consent",
    "notes",
    "created_at",
    "updated_at",
    "entity_type",
    "business_name",
    "annual_turnover",
    "business_months",
    "commodity",
    "collateral_type",
  ],
  Settings: ["key", "value", "updated_at"],
  Developers: [
    "id",
    "name",
    "legal_name",
    "rera_numbers",
    "contact_name",
    "phone",
    "email",
    "website",
    "city",
    "color",
    "active",
    "gstin",
    "pan",
    "address",
    "billing_email",
    "notes",
    "partner_since",
    "created_at",
  ],
  CommissionAgreements: [
    "id",
    "member_id",
    "developer_id",
    "developer_project",
    "rate_bps",
    "fee_bps",
    "gst_bps",
    "status",
    "effective_from",
    "valid_to",
    "basis",
    "payout_trigger",
    "payment_terms_days",
    "terms",
    "notes",
    "created_at",
    "updated_at",
  ],
  Lenders: [
    "id",
    "name",
    "kind",
    "product",
    "verticals",
    "purposes",
    "color",
    "active",
    "demo",
    "rate_bps",
    "min_credit_score",
    "min_monthly_income",
    "max_foir",
    "max_ltv",
    "min_age",
    "max_age_at_maturity",
    "min_employment_months",
    "max_tenure_years",
    "min_amount",
    "max_amount",
    "fee_bps",
    "employments",
    "property_types",
    "cities",
    "required_documents",
    "contact_name",
    "contact_email",
    "turnaround_days",
    "notes",
    "reviewed_at",
    "updated_at",
    "min_annual_turnover",
    "min_business_months",
    "commodities",
    "collateral_types",
  ],
  LoanApplications: [
    "id",
    "client_id",
    "lender_id",
    "status",
    "reference",
    "requested_amount",
    "sanctioned_amount",
    "rate_bps",
    "tenure_years",
    "notes",
    "created_by_id",
    "created_at",
    "updated_at",
  ],
  Receipts: [
    "id",
    "number",
    "invoice_id",
    "amount",
    "tds_amount",
    "received_at",
    "mode",
    "reference",
    "notes",
    "demo",
    "created_by_id",
    "created_at",
    "updated_at",
  ],
  DealTasks: [
    "id",
    "code",
    "lead_id",
    "client_id",
    "assignee_id",
    "stage",
    "title",
    "status",
    "priority",
    "due_at",
    "note",
    "created_by_id",
    "created_at",
    "updated_at",
  ],
  StageChanges: [
    "id",
    "lead_id",
    "from_stage",
    "to_stage",
    "reason",
    "actor_id",
    "created_at",
  ],
  Audit: ["id", "actor_id", "actor_name", "action", "detail", "created_at"],
  VaultDocuments: [
    "id",
    "client_id",
    "category",
    "name",
    "mime_type",
    "size",
    "encrypted",
    "checksum",
    "demo",
    "status",
    "note",
    "expires_at",
    "uploaded_by_id",
    "reviewed_by_id",
    "created_at",
    "updated_at",
    "chunk_count",
  ],
  PropertyPhotos: [
    "id",
    "property_id",
    "name",
    "mime_type",
    "size",
    "caption",
    "sort_order",
    "is_cover",
    "uploaded_by_id",
    "created_at",
    "chunk_count",
  ],
  BlobChunks: ["id", "kind", "parent_id", "chunk_index", "data"],
  ReraProjects: [
    "id",
    "registration_number",
    "project_name",
    "promoter",
    "district",
    "taluka",
    "location",
    "project_type",
    "registration_date",
    "status",
    "status_flags",
    "source_url",
    "data_source",
    "lead_id",
    "created_at",
  ],
};

export const ALL_SHEET_TABS = Object.keys(SHEET_SCHEMAS);

/** Convert a 1-based column index (e.g. 1 -> A, 27 -> AA, 33 -> AG) to A1 column letters. */
export function colToLetter(colIndex1Based: number): string {
  let n = Math.floor(colIndex1Based);
  if (!Number.isFinite(n) || n < 1) {
    throw new Error(`Invalid 1-based column index: ${colIndex1Based}`);
  }
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

export function sheetsConfigured(): boolean {
  return Boolean(
    process.env.GOOGLE_SPREADSHEET_ID &&
      process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL &&
      process.env.GOOGLE_PRIVATE_KEY,
  );
}

function getSpreadsheetId(): string {
  const id = process.env.GOOGLE_SPREADSHEET_ID;
  if (!id) throw new Error("GOOGLE_SPREADSHEET_ID is not configured.");
  return id;
}

let cachedClientKey = "";
let cachedSheetsClient: sheets_v4.Sheets | null = null;

function getSheetsClient(): sheets_v4.Sheets {
  const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
  const rawKey = process.env.GOOGLE_PRIVATE_KEY;
  if (!email || !rawKey) {
    throw new Error("Google service account credentials are not configured.");
  }
  const normalizedKey = rawKey.replace(/\\n/g, "\n");
  const cacheKey = `${email}::${normalizedKey.slice(0, 64)}`;
  if (cachedSheetsClient && cachedClientKey === cacheKey) {
    return cachedSheetsClient;
  }
  const auth = new google.auth.JWT({
    email,
    key: normalizedKey,
    scopes: ["https://www.googleapis.com/auth/spreadsheets"],
  });
  cachedClientKey = cacheKey;
  cachedSheetsClient = google.sheets({ version: "v4", auth });
  return cachedSheetsClient;
}

// Structural metadata cache ONLY (never cache row data across requests for Vercel serverless coherence).
let tabsEnsured = false;
let ensureInFlight: Promise<{
  created: string[];
  alreadyEnsured: boolean;
}> | null = null;
let lastSpreadsheetId = "";
const sheetIds = new Map<string, number>();
const tabHeaders = new Map<string, string[]>();

export function resetSheetMetadataCache(): void {
  tabsEnsured = false;
  ensureInFlight = null;
  sheetIds.clear();
  tabHeaders.clear();
}

export function invalidateSheetCache(_tab?: string): void {
  // Row data is intentionally never cached cross-request on serverless instances.
}

const lockQueues = new Map<string, Promise<void>>();

/** In-process mutex queue keyed by resource name to serialize local concurrent mutations. */
export async function withSheetLock<T>(
  key: string,
  fn: () => Promise<T>,
): Promise<T> {
  const prev = lockQueues.get(key) ?? Promise.resolve();
  let release!: () => void;
  const next = new Promise<void>((res) => {
    release = res;
  });
  const tail = prev.then(
    () => next,
    () => next,
  );
  lockQueues.set(key, tail);
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (lockQueues.get(key) === tail) {
      lockQueues.delete(key);
    }
  }
}

export async function ensureSheetTabs(): Promise<{
  created: string[];
  alreadyEnsured: boolean;
}> {
  if (!sheetsConfigured()) {
    return { created: [], alreadyEnsured: false };
  }
  const spreadsheetId = getSpreadsheetId();
  if (lastSpreadsheetId !== spreadsheetId) {
    resetSheetMetadataCache();
    lastSpreadsheetId = spreadsheetId;
  }
  if (tabsEnsured) {
    return { created: [], alreadyEnsured: true };
  }
  if (ensureInFlight) {
    return ensureInFlight;
  }

  ensureInFlight = (async () => {
    try {
      const sheets = getSheetsClient();
      const meta = await sheets.spreadsheets.get({
        spreadsheetId,
        fields: "sheets.properties(sheetId,title)",
      });

      sheetIds.clear();
      for (const s of meta.data.sheets ?? []) {
        const title = s.properties?.title;
        const id = s.properties?.sheetId;
        if (title && typeof id === "number") {
          sheetIds.set(title, id);
        }
      }

      const existingTabs = ALL_SHEET_TABS.filter((t) => sheetIds.has(t));
      const missingTabs = ALL_SHEET_TABS.filter((t) => !sheetIds.has(t));

      if (missingTabs.length > 0) {
        const addRes = await sheets.spreadsheets.batchUpdate({
          spreadsheetId,
          requestBody: {
            requests: missingTabs.map((title) => ({
              addSheet: { properties: { title } },
            })),
          },
        });
        for (const reply of addRes.data.replies ?? []) {
          const props = reply.addSheet?.properties;
          if (props?.title && typeof props.sheetId === "number") {
            sheetIds.set(props.title, props.sheetId);
          }
        }
      }

      const headerWrites: sheets_v4.Schema$ValueRange[] = [];

      for (const tab of missingTabs) {
        const expected = SHEET_SCHEMAS[tab];
        headerWrites.push({
          range: `${tab}!A1`,
          values: [expected],
        });
        tabHeaders.set(tab, [...expected]);
      }

      if (existingTabs.length > 0) {
        const headerRes = await sheets.spreadsheets.values.batchGet({
          spreadsheetId,
          ranges: existingTabs.map((t) => `${t}!1:1`),
        });
        const valueRanges = headerRes.data.valueRanges ?? [];
        for (let i = 0; i < existingTabs.length; i++) {
          const tab = existingTabs[i];
          const expected = SHEET_SCHEMAS[tab];
          const row1 = valueRanges[i]?.values?.[0] ?? [];
          const existing = row1.map((c) => String(c).trim());
          // Trim trailing empty cells if any
          while (existing.length > 0 && existing[existing.length - 1] === "") {
            existing.pop();
          }

          if (existing.length === 0) {
            headerWrites.push({
              range: `${tab}!A1`,
              values: [expected],
            });
            tabHeaders.set(tab, [...expected]);
          } else {
            const missingCols = expected.filter((col) => !existing.includes(col));
            if (missingCols.length > 0) {
              const startCol = colToLetter(existing.length + 1);
              headerWrites.push({
                range: `${tab}!${startCol}1`,
                values: [missingCols],
              });
              tabHeaders.set(tab, [...existing, ...missingCols]);
            } else {
              tabHeaders.set(tab, existing);
            }
          }
        }
      }

      if (headerWrites.length > 0) {
        await sheets.spreadsheets.values.batchUpdate({
          spreadsheetId,
          requestBody: {
            valueInputOption: "RAW",
            data: headerWrites,
          },
        });
      }

      tabsEnsured = true;
      return { created: missingTabs, alreadyEnsured: false };
    } catch (error) {
      resetSheetMetadataCache();
      throw error;
    } finally {
      ensureInFlight = null;
    }
  })();

  return ensureInFlight;
}

function parseValueGrid(
  tab: string,
  values: unknown[][] | null | undefined,
): Record<string, string>[] {
  if (!values || values.length <= 1) return [];
  const rawHeaders = values[0].map((h) => String(h ?? "").trim());
  if (rawHeaders.some(Boolean)) {
    tabHeaders.set(tab, rawHeaders);
  }
  const headers = rawHeaders.length ? rawHeaders : (SHEET_SCHEMAS[tab] ?? []);
  const out: Record<string, string>[] = [];
  for (let r = 1; r < values.length; r++) {
    const row = values[r];
    if (!row || row.every((cell) => cell === undefined || String(cell).trim() === "")) {
      continue;
    }
    const record: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      const h = headers[c];
      if (!h) continue;
      record[h] = row[c] !== undefined && row[c] !== null ? String(row[c]) : "";
    }
    out.push(record);
  }
  return out;
}

async function getTabHeaders(tab: string): Promise<string[]> {
  await ensureSheetTabs();
  const known = tabHeaders.get(tab);
  if (known && known.length > 0) return known;
  const schema = SHEET_SCHEMAS[tab];
  if (!schema) throw new Error(`Unknown sheet tab: ${tab}`);
  return schema;
}

async function getSheetIdForTab(tab: string): Promise<number> {
  await ensureSheetTabs();
  const cached = sheetIds.get(tab);
  if (typeof cached === "number") return cached;
  const sheets = getSheetsClient();
  const spreadsheetId = getSpreadsheetId();
  const meta = await sheets.spreadsheets.get({
    spreadsheetId,
    fields: "sheets.properties(sheetId,title)",
  });
  for (const s of meta.data.sheets ?? []) {
    if (s.properties?.title && typeof s.properties.sheetId === "number") {
      sheetIds.set(s.properties.title, s.properties.sheetId);
    }
  }
  const resolved = sheetIds.get(tab);
  if (typeof resolved !== "number") {
    throw new Error(`Could not resolve sheetId for tab: ${tab}`);
  }
  return resolved;
}

export async function batchGetRows(
  tabs: string[],
): Promise<Record<string, Record<string, string>[]>> {
  if (tabs.length === 0) return {};
  await ensureSheetTabs();
  const sheets = getSheetsClient();
  const spreadsheetId = getSpreadsheetId();
  const res = await sheets.spreadsheets.values.batchGet({
    spreadsheetId,
    ranges: tabs.map((t) => `${t}!A:ZZ`),
  });
  const valueRanges = res.data.valueRanges ?? [];
  const out: Record<string, Record<string, string>[]> = {};
  for (let i = 0; i < tabs.length; i++) {
    const tab = tabs[i];
    out[tab] = parseValueGrid(tab, valueRanges[i]?.values);
  }
  return out;
}

export async function getRows(tab: string): Promise<Record<string, string>[]> {
  await ensureSheetTabs();
  const sheets = getSheetsClient();
  const spreadsheetId = getSpreadsheetId();
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: `${tab}!A:ZZ`,
  });
  return parseValueGrid(tab, res.data.values);
}

export async function appendRows(
  tab: string,
  rows: Record<string, unknown>[],
): Promise<Record<string, string>[]> {
  if (rows.length === 0) return [];
  const headers = await getTabHeaders(tab);
  const sheets = getSheetsClient();
  const spreadsheetId = getSpreadsheetId();

  const matrix = rows.map((data) =>
    headers.map((h) => (data[h] !== undefined && data[h] !== null ? String(data[h]) : "")),
  );

  await sheets.spreadsheets.values.append({
    spreadsheetId,
    range: `${tab}!A1`,
    valueInputOption: "RAW",
    insertDataOption: "INSERT_ROWS",
    requestBody: { values: matrix },
  });

  return matrix.map((rowValues) => {
    const saved: Record<string, string> = {};
    headers.forEach((h, i) => {
      if (h) saved[h] = rowValues[i];
    });
    return saved;
  });
}

export async function appendRow(
  tab: string,
  data: Record<string, unknown>,
): Promise<Record<string, string>> {
  const [saved] = await appendRows(tab, [data]);
  return saved;
}

export async function updateRowByKey(
  tab: string,
  keyColumn: string,
  keyValue: string,
  updates: Record<string, unknown>,
): Promise<Record<string, string> | null> {
  await ensureSheetTabs();
  const sheets = getSheetsClient();
  const spreadsheetId = getSpreadsheetId();
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: `${tab}!A:ZZ`,
  });

  const values = res.data.values ?? [];
  const headers =
    values[0]?.map((h) => String(h ?? "").trim()) ??
    (await getTabHeaders(tab));
  if (headers.some(Boolean)) {
    tabHeaders.set(tab, headers);
  }
  const keyIndex = headers.indexOf(keyColumn);
  if (keyIndex === -1) {
    throw new Error(`Tab ${tab} does not have a ${keyColumn} column.`);
  }

  const target = String(keyValue).trim();
  const rowIdx = values
    .slice(1)
    .findIndex((r) => String(r[keyIndex] ?? "").trim() === target);
  if (rowIdx === -1) return null;

  const sheetRowNumber = rowIdx + 2;
  const currentRow = values[rowIdx + 1] ?? [];
  const merged = headers.map((h, i) => {
    if (h && h in updates) {
      return updates[h] !== undefined && updates[h] !== null
        ? String(updates[h])
        : "";
    }
    return currentRow[i] !== undefined && currentRow[i] !== null
      ? String(currentRow[i])
      : "";
  });

  const endCol = colToLetter(Math.max(1, headers.length));
  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range: `${tab}!A${sheetRowNumber}:${endCol}${sheetRowNumber}`,
    valueInputOption: "RAW",
    requestBody: { values: [merged] },
  });

  const saved: Record<string, string> = {};
  headers.forEach((h, i) => {
    if (h) saved[h] = merged[i];
  });
  return saved;
}

export async function updateRowById(
  tab: string,
  id: string,
  updates: Record<string, unknown>,
): Promise<Record<string, string> | null> {
  return updateRowByKey(tab, "id", id, updates);
}

export async function deleteRowsWhere(
  tab: string,
  predicate: (row: Record<string, string>) => boolean,
): Promise<number> {
  await ensureSheetTabs();
  const sheets = getSheetsClient();
  const spreadsheetId = getSpreadsheetId();
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: `${tab}!A:ZZ`,
  });

  const values = res.data.values ?? [];
  if (values.length <= 1) return 0;

  const headers = values[0].map((h) => String(h ?? "").trim());
  const matchingSheetIndices: number[] = [];

  for (let r = 1; r < values.length; r++) {
    const row = values[r] ?? [];
    if (row.every((c) => c === undefined || String(c).trim() === "")) {
      continue;
    }
    const record: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      const h = headers[c];
      if (!h) continue;
      record[h] = row[c] !== undefined && row[c] !== null ? String(row[c]) : "";
    }
    if (predicate(record)) {
      matchingSheetIndices.push(r); // 0-based sheet row index (row 1 is 0)
    }
  }

  if (matchingSheetIndices.length === 0) return 0;

  const sheetId = await getSheetIdForTab(tab);
  matchingSheetIndices.sort((a, b) => b - a);

  await sheets.spreadsheets.batchUpdate({
    spreadsheetId,
    requestBody: {
      requests: matchingSheetIndices.map((startIndex) => ({
        deleteDimension: {
          range: {
            sheetId,
            dimension: "ROWS",
            startIndex,
            endIndex: startIndex + 1,
          },
        },
      })),
    },
  });

  return matchingSheetIndices.length;
}

export async function deleteRowById(tab: string, id: string): Promise<boolean> {
  const target = String(id).trim();
  if (!target) return false;
  const deleted = await deleteRowsWhere(
    tab,
    (row) => String(row.id ?? "").trim() === target,
  );
  return deleted > 0;
}
