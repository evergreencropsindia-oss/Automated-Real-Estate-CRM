import { AsyncLocalStorage } from "node:async_hooks";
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
    "next_followup_at",
    "lost_reason",
    "unit_id",
    "booking_date",
    "closed_at",
    "stage_updated_at",
    "shortlisted_property_ids",
    "active_unit_id",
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
    "total_floors",
    "amenities",
    "payment_milestones_json",
    "floor_plan_json",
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
    "outcome",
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
    "related_id",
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
    "unit_id",
    "base_price",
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
    "phones",
    "source",
    "last_imported_at",
    "district",
    "pincode",
    "data_source",
    "updated_at",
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
    "agreement_ref",
    "renewal_notice_days",
    "exclusive",
    "document_url",
    "mandate_type",
    "commission_type",
    "flat_amount",
    "slabs_json",
    "tds_bps",
    "document_ref",
    "expiry_alert_days",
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
    "note",
    "next_followup_at",
    "property_id",
    "unit_id",
    "checklist_json",
    "duration_hours",
  ],
  FollowUps: [
    "id",
    "lead_id",
    "client_id",
    "assignee_id",
    "kind",
    "title",
    "scheduled_at",
    "remind_before_mins",
    "status",
    "snoozed_until",
    "snooze_count",
    "stage_at_creation",
    "note",
    "outcome",
    "completed_at",
    "created_by_id",
    "created_at",
    "updated_at",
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
  Units: [
    "id",
    "property_id",
    "developer_id",
    "agreement_id",
    "unit_no",
    "tower",
    "floor",
    "config",
    "carpet_sqft",
    "list_price",
    "status",
    "buyer_lead_id",
    "booked_at",
    "sold_at",
    "agreement_value",
    "commission_status",
    "commission_amount",
    "notes",
    "created_at",
    "updated_at",
    "project_name",
    "rera_number",
    "super_builtup_area",
    "facing",
    "base_price",
    "floor_rise",
    "plc_amount",
    "other_charges",
    "client_id",
    "quotation_id",
    "hold_expires_at",
    "collection_milestone",
    "collection_verified_at",
    "collection_verified_by",
    "lock_version",
  ],
  UnitDetails: [
    "id",
    "unit_id",
    "category",
    "type",
    "description",
    "amenities",
    "payment_milestones_json",
    "updated_at",
  ],
  UnitInterests: [
    "id",
    "unit_id",
    "property_id",
    "client_id",
    "lead_id",
    "member_id",
    "status",
    "note",
    "created_at",
    "updated_at",
  ],
  ReraImports: [
    "id",
    "batch_id",
    "file_name",
    "uploaded_by_id",
    "started_at",
    "rows_total",
    "inserted",
    "merged",
    "skipped",
    "failed",
    "status",
    "error_log_json",
    "file_type",
    "actor_name",
  ],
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
    "pincode",
    "area",
    "promoter_phone",
    "promoter_email",
    "completion_date",
    "total_units",
    "developer_id",
    "import_batch_id",
    "updated_at",
    "project_status",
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

export const SHEET_QUOTA_ERROR_MESSAGE =
  "Workspace storage is temporarily busy due to rate limits. Please retry in a few seconds.";

export class SheetQuotaError extends Error {
  readonly status = 429;
  readonly code = 429;

  constructor(message = SHEET_QUOTA_ERROR_MESSAGE) {
    super(message);
    this.name = "SheetQuotaError";
  }
}

export function isSheetQuotaError(err: unknown): boolean {
  if (typeof err === "string") {
    return /quota exceeded|rate[ -]?limit|too many requests|resource_exhausted|\b429\b/i.test(
      err,
    );
  }
  const seen = new Set<unknown>();
  let current: unknown = err;
  while (current && typeof current === "object" && !seen.has(current)) {
    seen.add(current);
    if (current instanceof SheetQuotaError) return true;
    const e = current as {
      name?: unknown;
      status?: unknown;
      statusCode?: unknown;
      code?: unknown;
      message?: unknown;
      errors?: Array<{ reason?: unknown; message?: unknown }>;
      response?: {
        status?: unknown;
        data?: {
          error?: {
            code?: unknown;
            status?: unknown;
            message?: unknown;
          };
        };
      };
      cause?: unknown;
    };
    if (e.name === "SheetQuotaError") return true;
    if (
      e.status === 429 ||
      e.statusCode === 429 ||
      e.code === 429 ||
      e.code === "429" ||
      e.response?.status === 429 ||
      e.response?.data?.error?.code === 429 ||
      e.response?.data?.error?.status === "RESOURCE_EXHAUSTED"
    ) {
      return true;
    }
    if (Array.isArray(e.errors)) {
      for (const item of e.errors) {
        if (
          item?.reason === "rateLimitExceeded" ||
          item?.reason === "quotaExceeded" ||
          item?.reason === "userRateLimitExceeded"
        ) {
          return true;
        }
        if (
          typeof item?.message === "string" &&
          /quota exceeded|rate[ -]?limit|too many requests|resource_exhausted|\b429\b/i.test(
            item.message,
          )
        ) {
          return true;
        }
      }
    }
    const msg =
      typeof e.message === "string"
        ? e.message
        : typeof e.response?.data?.error?.message === "string"
          ? e.response.data.error.message
          : "";
    if (
      msg &&
      /quota exceeded|rate[ -]?limit|too many requests|resource_exhausted|\b429\b/i.test(
        msg,
      )
    ) {
      return true;
    }
    current = e.cause;
  }
  return false;
}

function toSanitizedSheetsError(err: unknown): unknown {
  if (err instanceof SheetQuotaError) return err;
  if (isSheetQuotaError(err)) {
    return new SheetQuotaError(SHEET_QUOTA_ERROR_MESSAGE);
  }
  return err;
}

export type SheetsRetryOptions = {
  maxRetries?: number;
  baseDelayMs?: number;
};

export function isTransientSheetsError(err: unknown): boolean {
  if (isSheetQuotaError(err)) return true;
  if (typeof err === "string") {
    return /\b(429|503|ECONNRESET|ETIMEDOUT|EAI_AGAIN|socket hang up|service unavailable)\b/i.test(
      err,
    );
  }
  const seen = new Set<unknown>();
  let current: unknown = err;
  while (current && typeof current === "object" && !seen.has(current)) {
    seen.add(current);
    const e = current as {
      status?: unknown;
      statusCode?: unknown;
      code?: unknown;
      errno?: unknown;
      message?: unknown;
      errors?: Array<{ reason?: unknown; message?: unknown }>;
      response?: {
        status?: unknown;
        data?: {
          error?: {
            code?: unknown;
            status?: unknown;
            message?: unknown;
          };
        };
      };
      cause?: unknown;
    };
    const codes = [
      e.status,
      e.statusCode,
      e.code,
      e.errno,
      e.response?.status,
      e.response?.data?.error?.code,
    ];
    for (const c of codes) {
      if (
        c === 429 ||
        c === "429" ||
        c === 503 ||
        c === "503" ||
        c === "ECONNRESET" ||
        c === "ETIMEDOUT"
      ) {
        return true;
      }
    }
    const statusStr = e.response?.data?.error?.status;
    if (statusStr === "UNAVAILABLE" || statusStr === "RESOURCE_EXHAUSTED") {
      return true;
    }
    if (Array.isArray(e.errors)) {
      for (const item of e.errors) {
        if (
          item?.reason === "backendError" ||
          item?.reason === "rateLimitExceeded" ||
          item?.reason === "quotaExceeded" ||
          item?.reason === "userRateLimitExceeded"
        ) {
          return true;
        }
      }
    }
    const msg =
      typeof e.message === "string"
        ? e.message
        : typeof e.response?.data?.error?.message === "string"
          ? e.response.data.error.message
          : "";
    if (
      msg &&
      /\b(429|503|ECONNRESET|ETIMEDOUT|socket hang up|service unavailable)\b/i.test(
        msg,
      )
    ) {
      return true;
    }
    current = e.cause;
  }
  return false;
}

export async function withSheetsRetry<T>(
  fn: () => Promise<T>,
  opts?: SheetsRetryOptions,
): Promise<T> {
  const maxRetries = opts?.maxRetries ?? 3;
  const envBase = process.env.SHEETS_RETRY_BASE_MS;
  const parsedEnvBase =
    envBase !== undefined && envBase.trim() !== "" ? Number(envBase) : Number.NaN;
  const baseDelayMs =
    opts?.baseDelayMs !== undefined
      ? opts.baseDelayMs
      : Number.isFinite(parsedEnvBase) && parsedEnvBase >= 0
        ? parsedEnvBase
        : 500;
  const multipliers = [1, 3, 8];

  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (attempt >= maxRetries || !isTransientSheetsError(err)) {
        throw err;
      }
      const factor = multipliers[attempt] ?? Math.pow(3, attempt);
      const base = Math.max(0, baseDelayMs) * factor;
      const jitter =
        base > 0 ? Math.floor(Math.random() * Math.max(1, Math.floor(base * 0.2))) : 0;
      const waitMs = base + jitter;
      if (waitMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, waitMs));
      }
    }
  }
  throw lastError;
}

async function callSheets<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await withSheetsRetry(fn);
  } catch (err) {
    throw toSanitizedSheetsError(err);
  }
}

// Per-HTTP-request read cache ONLY (never cache row data across HTTP requests).
type SheetCacheEntry = {
  epoch: number;
  rows: Record<string, string>[];
};
type SheetRequestCache = Map<string, SheetCacheEntry>;
const sheetRequestStorage = new AsyncLocalStorage<SheetRequestCache>();
const tabMutationEpochs = new Map<string, number>();
let globalMutationEpoch = 0;

function getTabEpoch(tab: string): number {
  return globalMutationEpoch + (tabMutationEpochs.get(tab) ?? 0);
}

function getFreshCachedRows(
  store: SheetRequestCache | undefined,
  tab: string,
): Record<string, string>[] | undefined {
  if (!store) return undefined;
  const entry = store.get(tab);
  if (!entry) return undefined;
  if (entry.epoch !== getTabEpoch(tab)) {
    store.delete(tab);
    return undefined;
  }
  return entry.rows.map((r) => ({ ...r }));
}

export async function withSheetRequestCache<T>(
  fn: () => Promise<T>,
): Promise<T> {
  const existing = sheetRequestStorage.getStore();
  if (existing) {
    return fn();
  }
  return sheetRequestStorage.run(new Map(), fn);
}

// Structural metadata cache ONLY (never cache row data across requests for Vercel serverless coherence).
let tabsEnsured = false;
let ensureInFlight: Promise<{
  created: string[];
  alreadyEnsured: boolean;
}> | null = null;
let lastSpreadsheetId = "";
let metadataGeneration = 0;
const sheetIds = new Map<string, number>();
const tabHeaders = new Map<string, string[]>();

export function getSheetMetadataGeneration(): number {
  return metadataGeneration;
}

export function resetSheetMetadataCache(): void {
  tabsEnsured = false;
  ensureInFlight = null;
  sheetIds.clear();
  tabHeaders.clear();
  metadataGeneration += 1;
  invalidateSheetCache();
}

export function invalidateSheetCache(tab?: string): void {
  if (tab) {
    tabMutationEpochs.set(tab, (tabMutationEpochs.get(tab) ?? 0) + 1);
  } else {
    globalMutationEpoch += 1;
  }
  const store = sheetRequestStorage.getStore();
  if (!store) return;
  if (tab) {
    store.delete(tab);
  } else {
    store.clear();
  }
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
      const meta = await callSheets(() =>
        sheets.spreadsheets.get({
          spreadsheetId,
          fields: "sheets.properties(sheetId,title,gridProperties.columnCount)",
        }),
      );

      sheetIds.clear();
      const columnCounts = new Map<string, number>();
      for (const s of meta.data.sheets ?? []) {
        const title = s.properties?.title;
        const id = s.properties?.sheetId;
        if (title && typeof id === "number") {
          sheetIds.set(title, id);
          const colCount = s.properties?.gridProperties?.columnCount;
          columnCounts.set(
            title,
            typeof colCount === "number" && colCount > 0 ? colCount : 26,
          );
        }
      }

      const existingTabs = ALL_SHEET_TABS.filter((t) => sheetIds.has(t));
      const missingTabs = ALL_SHEET_TABS.filter((t) => !sheetIds.has(t));

      if (missingTabs.length > 0) {
        const addRes = await callSheets(() =>
          sheets.spreadsheets.batchUpdate({
            spreadsheetId,
            requestBody: {
              requests: missingTabs.map((title) => ({
                addSheet: {
                  properties: {
                    title,
                    gridProperties: {
                      columnCount: Math.max(26, SHEET_SCHEMAS[title].length),
                    },
                  },
                },
              })),
            },
          }),
        );
        for (const reply of addRes.data.replies ?? []) {
          const props = reply.addSheet?.properties;
          if (props?.title && typeof props.sheetId === "number") {
            sheetIds.set(props.title, props.sheetId);
            const colCount = props.gridProperties?.columnCount;
            columnCounts.set(
              props.title,
              typeof colCount === "number" && colCount > 0
                ? colCount
                : Math.max(26, SHEET_SCHEMAS[props.title]?.length ?? 26),
            );
          }
        }
      }

      const dimensionRequests: sheets_v4.Schema$Request[] = [];
      const headerWrites: sheets_v4.Schema$ValueRange[] = [];
      const modifiedTabs = new Set<string>(missingTabs);

      for (const tab of missingTabs) {
        const expected = SHEET_SCHEMAS[tab];
        headerWrites.push({
          range: `${tab}!A1`,
          values: [expected],
        });
        tabHeaders.set(tab, [...expected]);
      }

      if (existingTabs.length > 0) {
        const headerRes = await callSheets(() =>
          sheets.spreadsheets.values.batchGet({
            spreadsheetId,
            ranges: existingTabs.map((t) => `${t}!1:1`),
          }),
        );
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

          const currentColumnCount = columnCounts.get(tab) ?? 26;
          let neededCols = expected.length;

          if (existing.length === 0) {
            neededCols = expected.length;
            headerWrites.push({
              range: `${tab}!A1`,
              values: [expected],
            });
            tabHeaders.set(tab, [...expected]);
            modifiedTabs.add(tab);
          } else {
            const missingCols = expected.filter((col) => !existing.includes(col));
            neededCols = Math.max(expected.length, existing.length + missingCols.length);
            if (missingCols.length > 0) {
              const startCol = colToLetter(existing.length + 1);
              headerWrites.push({
                range: `${tab}!${startCol}1`,
                values: [missingCols],
              });
              tabHeaders.set(tab, [...existing, ...missingCols]);
              modifiedTabs.add(tab);
            } else {
              tabHeaders.set(tab, existing);
            }
          }

          if (currentColumnCount < neededCols) {
            const sheetId = sheetIds.get(tab);
            if (typeof sheetId === "number") {
              dimensionRequests.push({
                appendDimension: {
                  sheetId,
                  dimension: "COLUMNS",
                  length: neededCols - currentColumnCount,
                },
              });
            }
          }
        }
      }

      if (dimensionRequests.length > 0) {
        await callSheets(() =>
          sheets.spreadsheets.batchUpdate({
            spreadsheetId,
            requestBody: {
              requests: dimensionRequests,
            },
          }),
        );
      }

      if (headerWrites.length > 0) {
        await callSheets(() =>
          sheets.spreadsheets.values.batchUpdate({
            spreadsheetId,
            requestBody: {
              valueInputOption: "RAW",
              data: headerWrites,
            },
          }),
        );
      }

      for (const tab of modifiedTabs) {
        invalidateSheetCache(tab);
      }

      tabsEnsured = true;
      return { created: missingTabs, alreadyEnsured: false };
    } catch (error) {
      resetSheetMetadataCache();
      throw toSanitizedSheetsError(error);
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
  const meta = await callSheets(() =>
    sheets.spreadsheets.get({
      spreadsheetId,
      fields: "sheets.properties(sheetId,title)",
    }),
  );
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
  const store = sheetRequestStorage.getStore();
  const uniqueTabs = Array.from(new Set(tabs));

  if (store) {
    const out: Record<string, Record<string, string>[]> = {};
    const missing: string[] = [];
    for (const tab of uniqueTabs) {
      const hit = getFreshCachedRows(store, tab);
      if (hit) {
        out[tab] = hit;
      } else {
        missing.push(tab);
      }
    }

    if (missing.length > 0) {
      await ensureSheetTabs();
      const tabsToFetch: string[] = [];
      for (const tab of missing) {
        const hit = getFreshCachedRows(store, tab);
        if (hit) {
          out[tab] = hit;
        } else {
          tabsToFetch.push(tab);
        }
      }
      if (tabsToFetch.length > 0) {
        const readEpochs = new Map<string, number>();
        for (const tab of tabsToFetch) {
          readEpochs.set(tab, getTabEpoch(tab));
        }
        const sheets = getSheetsClient();
        const spreadsheetId = getSpreadsheetId();
        const res = await callSheets(() =>
          sheets.spreadsheets.values.batchGet({
            spreadsheetId,
            ranges: tabsToFetch.map((t) => `${t}!A:ZZ`),
          }),
        );
        const valueRanges = res.data.valueRanges ?? [];
        for (let i = 0; i < tabsToFetch.length; i++) {
          const tab = tabsToFetch[i];
          const parsed = parseValueGrid(tab, valueRanges[i]?.values);
          out[tab] = parsed;
          const readEpoch = readEpochs.get(tab)!;
          if (getTabEpoch(tab) === readEpoch) {
            store.set(tab, {
              epoch: readEpoch,
              rows: parsed.map((r) => ({ ...r })),
            });
          }
        }
      }
    }

    const result: Record<string, Record<string, string>[]> = {};
    for (const tab of tabs) {
      result[tab] = (out[tab] ?? []).map((r) => ({ ...r }));
    }
    return result;
  }

  await ensureSheetTabs();
  const sheets = getSheetsClient();
  const spreadsheetId = getSpreadsheetId();
  const res = await callSheets(() =>
    sheets.spreadsheets.values.batchGet({
      spreadsheetId,
      ranges: uniqueTabs.map((t) => `${t}!A:ZZ`),
    }),
  );
  const valueRanges = res.data.valueRanges ?? [];
  const fetched = new Map<string, Record<string, string>[]>();
  for (let i = 0; i < uniqueTabs.length; i++) {
    const tab = uniqueTabs[i];
    fetched.set(tab, parseValueGrid(tab, valueRanges[i]?.values));
  }
  const out: Record<string, Record<string, string>[]> = {};
  for (const tab of tabs) {
    out[tab] = (fetched.get(tab) ?? []).map((r) => ({ ...r }));
  }
  return out;
}

export async function getRows(tab: string): Promise<Record<string, string>[]> {
  const store = sheetRequestStorage.getStore();
  const cached = getFreshCachedRows(store, tab);
  if (cached) {
    return cached;
  }
  await ensureSheetTabs();
  const cachedAfterEnsure = getFreshCachedRows(store, tab);
  if (cachedAfterEnsure) {
    return cachedAfterEnsure;
  }
  const readEpoch = getTabEpoch(tab);
  const sheets = getSheetsClient();
  const spreadsheetId = getSpreadsheetId();
  const res = await callSheets(() =>
    sheets.spreadsheets.values.get({
      spreadsheetId,
      range: `${tab}!A:ZZ`,
    }),
  );
  const parsed = parseValueGrid(tab, res.data.values);
  if (store && getTabEpoch(tab) === readEpoch) {
    store.set(tab, {
      epoch: readEpoch,
      rows: parsed.map((r) => ({ ...r })),
    });
  }
  return parsed;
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

  const CHUNK_SIZE = 250;
  try {
    for (let i = 0; i < matrix.length; i += CHUNK_SIZE) {
      const chunk = matrix.slice(i, i + CHUNK_SIZE);
      await callSheets(() =>
        sheets.spreadsheets.values.append({
          spreadsheetId,
          range: `${tab}!A1`,
          valueInputOption: "RAW",
          insertDataOption: "INSERT_ROWS",
          requestBody: { values: chunk },
        }),
      );
    }
  } finally {
    invalidateSheetCache(tab);
  }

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
  const res = await callSheets(() =>
    sheets.spreadsheets.values.get({
      spreadsheetId,
      range: `${tab}!A:ZZ`,
    }),
  );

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
  await callSheets(() =>
    sheets.spreadsheets.values.update({
      spreadsheetId,
      range: `${tab}!A${sheetRowNumber}:${endCol}${sheetRowNumber}`,
      valueInputOption: "RAW",
      requestBody: { values: [merged] },
    }),
  );
  invalidateSheetCache(tab);

  const saved: Record<string, string> = {};
  headers.forEach((h, i) => {
    if (h) saved[h] = merged[i];
  });
  return saved;
}

export async function batchUpdateRowsByKey(
  tab: string,
  keyColumn: string,
  updates: Array<{ key: string; patch: Record<string, unknown> }>,
): Promise<number> {
  if (updates.length === 0) return 0;
  const patchByKey = new Map<string, Record<string, unknown>>();
  for (const u of updates) {
    const k = String(u.key).trim();
    if (!k) continue;
    const prev = patchByKey.get(k);
    patchByKey.set(k, prev ? { ...prev, ...u.patch } : { ...u.patch });
  }
  if (patchByKey.size === 0) return 0;

  await ensureSheetTabs();
  const sheets = getSheetsClient();
  const spreadsheetId = getSpreadsheetId();
  const res = await callSheets(() =>
    sheets.spreadsheets.values.get({ spreadsheetId, range: `${tab}!A:ZZ` }),
  );
  const values = res.data.values ?? [];
  if (values.length <= 1) return 0;

  const rawRow1 = (values[0] ?? []).map((h) => String(h ?? "").trim());
  while (rawRow1.length > 0 && rawRow1[rawRow1.length - 1] === "") {
    rawRow1.pop();
  }
  const headers = rawRow1.length > 0 ? rawRow1 : await getTabHeaders(tab);
  if (headers.some(Boolean)) {
    tabHeaders.set(tab, headers);
  }
  const keyIndex = headers.indexOf(keyColumn);
  if (keyIndex === -1) {
    throw new Error(`Tab ${tab} does not have a ${keyColumn} column.`);
  }

  const endCol = colToLetter(Math.max(1, headers.length));
  const data: sheets_v4.Schema$ValueRange[] = [];
  for (let i = 1; i < values.length; i++) {
    const row = values[i] ?? [];
    const rowKey = String(row[keyIndex] ?? "").trim();
    if (!rowKey) continue;
    const patch = patchByKey.get(rowKey);
    if (!patch) continue;
    const sheetRowNumber = i + 1;
    const merged = headers.map((h, c) =>
      h && h in patch
        ? patch[h] !== undefined && patch[h] !== null
          ? String(patch[h])
          : ""
        : row[c] !== undefined && row[c] !== null
          ? String(row[c])
          : "",
    );
    data.push({
      range: `${tab}!A${sheetRowNumber}:${endCol}${sheetRowNumber}`,
      values: [merged],
    });
  }
  if (data.length === 0) return 0;

  const CHUNK_SIZE = 200;
  try {
    for (let i = 0; i < data.length; i += CHUNK_SIZE) {
      const chunk = data.slice(i, i + CHUNK_SIZE);
      await callSheets(() =>
        sheets.spreadsheets.values.batchUpdate({
          spreadsheetId,
          requestBody: { valueInputOption: "RAW", data: chunk },
        }),
      );
    }
  } finally {
    invalidateSheetCache(tab);
  }
  return data.length;
}

/**
 * Update many rows of one tab (matched by id) with a single read and batched
 * writes. Returns the number of rows updated.
 */
export async function updateRowsByIds(
  tab: string,
  updatesById: Map<string, Record<string, unknown>>,
): Promise<number> {
  if (updatesById.size === 0) return 0;
  const updates: Array<{ key: string; patch: Record<string, unknown> }> = [];
  for (const [key, patch] of updatesById.entries()) {
    updates.push({ key, patch });
  }
  return batchUpdateRowsByKey(tab, "id", updates);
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
  const res = await callSheets(() =>
    sheets.spreadsheets.values.get({
      spreadsheetId,
      range: `${tab}!A:ZZ`,
    }),
  );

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

  await callSheets(() =>
    sheets.spreadsheets.batchUpdate({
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
    }),
  );
  invalidateSheetCache(tab);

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
