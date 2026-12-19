import { google, sheets_v4 } from "googleapis";

const CACHE_TTL_MS = 15_000;
const cache = new Map<string, { rows: Record<string, string>[]; expiresAt: number }>();

export const SHEET_SCHEMAS: Record<string, string[]> = {
  Members: ["id", "name", "email", "role", "active", "service_areas", "whatsapp_number"],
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
  ],
  Visits: ["id", "client_id", "property_id", "member_id", "visit_date", "status", "notes", "created_at"],
  Activities: ["id", "client_id", "lead_id", "member_id", "type", "summary", "created_at"],
  Tasks: ["id", "title", "client_id", "assigned_to", "due_date", "status", "priority"],
  Quotations: ["id", "client_id", "property_id", "total_amount", "gst", "status", "created_at"],
  Invoices: ["id", "quotation_id", "invoice_number", "client_id", "amount", "status", "issued_at"],
  LoanProfiles: ["id", "client_id", "requested_amount", "income", "credit_score", "status", "lender_id"],
  Settings: ["key", "value", "updated_at"],
};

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

function getSheetsClient(): sheets_v4.Sheets {
  const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
  const rawKey = process.env.GOOGLE_PRIVATE_KEY;
  if (!email || !rawKey) {
    throw new Error("Google service account credentials are not configured.");
  }
  const auth = new google.auth.JWT({
    email,
    key: rawKey.replace(/\\n/g, "\n"),
    scopes: ["https://www.googleapis.com/auth/spreadsheets"],
  });
  return google.sheets({ version: "v4", auth });
}

export function invalidateSheetCache(tab?: string) {
  if (tab) cache.delete(tab);
  else cache.clear();
}

export async function ensureSheetTabs(): Promise<{ created: string[] }> {
  const sheets = getSheetsClient();
  const spreadsheetId = getSpreadsheetId();
  const meta = await sheets.spreadsheets.get({ spreadsheetId });
  const existing = new Set(
    (meta.data.sheets ?? []).map((s) => s.properties?.title).filter(Boolean) as string[],
  );

  const missing = Object.keys(SHEET_SCHEMAS).filter((tab) => !existing.has(tab));
  if (missing.length > 0) {
    await sheets.spreadsheets.batchUpdate({
      spreadsheetId,
      requestBody: {
        requests: missing.map((title) => ({ addSheet: { properties: { title } } })),
      },
    });

    for (const tab of missing) {
      await sheets.spreadsheets.values.update({
        spreadsheetId,
        range: `${tab}!A1`,
        valueInputOption: "RAW",
        requestBody: { values: [SHEET_SCHEMAS[tab]] },
      });
    }
  }
  return { created: missing };
}

export async function getRows(tab: string): Promise<Record<string, string>[]> {
  const cached = cache.get(tab);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.rows;
  }

  const sheets = getSheetsClient();
  const spreadsheetId = getSpreadsheetId();
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: `${tab}!A:ZZ`,
  });

  const values = res.data.values ?? [];
  if (values.length <= 1) {
    cache.set(tab, { rows: [], expiresAt: Date.now() + CACHE_TTL_MS });
    return [];
  }

  const headers = values[0].map((h) => String(h).trim());
  const rows = values.slice(1).map((row) => {
    const record: Record<string, string> = {};
    headers.forEach((header, idx) => {
      record[header] = row[idx] !== undefined ? String(row[idx]) : "";
    });
    return record;
  });

  cache.set(tab, { rows, expiresAt: Date.now() + CACHE_TTL_MS });
  return rows;
}

export async function appendRow(tab: string, data: Record<string, unknown>): Promise<Record<string, string>> {
  const headers = SHEET_SCHEMAS[tab];
  if (!headers) throw new Error(`Unknown sheet tab: ${tab}`);

  const sheets = getSheetsClient();
  const spreadsheetId = getSpreadsheetId();
  const rowValues = headers.map((h) => (data[h] !== undefined && data[h] !== null ? String(data[h]) : ""));

  await sheets.spreadsheets.values.append({
    spreadsheetId,
    range: `${tab}!A:A`,
    valueInputOption: "USER_ENTERED",
    requestBody: { values: [rowValues] },
  });

  invalidateSheetCache(tab);
  const saved: Record<string, string> = {};
  headers.forEach((h, i) => {
    saved[h] = rowValues[i];
  });
  return saved;
}

export async function updateRowById(
  tab: string,
  id: string,
  updates: Record<string, unknown>,
): Promise<Record<string, string> | null> {
  const headers = SHEET_SCHEMAS[tab];
  if (!headers) throw new Error(`Unknown sheet tab: ${tab}`);

  const sheets = getSheetsClient();
  const spreadsheetId = getSpreadsheetId();
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: `${tab}!A:ZZ`,
  });

  const values = res.data.values ?? [];
  const idIndex = headers.indexOf("id");
  if (idIndex === -1) throw new Error(`Tab ${tab} does not have an id column.`);

  const rowIdx = values.slice(1).findIndex((r) => String(r[idIndex] ?? "") === id);
  if (rowIdx === -1) return null;

  const sheetRowNumber = rowIdx + 2;
  const currentRow = values[rowIdx + 1];
  const merged = headers.map((h, i) => {
    if (h in updates) {
      return updates[h] !== undefined && updates[h] !== null ? String(updates[h]) : "";
    }
    return currentRow[i] !== undefined ? String(currentRow[i]) : "";
  });

  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range: `${tab}!A${sheetRowNumber}`,
    valueInputOption: "USER_ENTERED",
    requestBody: { values: [merged] },
  });

  invalidateSheetCache(tab);
  const saved: Record<string, string> = {};
  headers.forEach((h, i) => {
    saved[h] = merged[i];
  });
  return saved;
}
