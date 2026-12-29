import { samePhone } from "./phone";
import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import {
  categoryOf,
  normalizeStage,
  STAGES,
  type Activity,
  type AuditEntry,
  type BusinessProfile,
  type Client,
  type FloorPlanEntry,
  type FollowUp,
  type Integration,
  type Lead,
  type Member,
  type PaymentMilestone,
  type Property,
  type Settings,
  type StageChange,
  type Visit,
} from "./model";
import type {
  Agreement,
  Developer,
  Invoice,
  InvoiceItem,
  Receipt,
} from "./finance-model";
import type {
  FinanceEvent,
  Lender,
  LoanApplication,
  LoanProfile,
  VaultDocument,
} from "./loan-model";
import { UNIT_COLLECTION_MILESTONES } from "./operations-model";
import {
  adminPermission,
  defaultPermission,
  PERMISSION_KEYS,
  ROLES,
  type Permission,
} from "./permissions";
import {
  appendRow,
  appendRows,
  batchUpdateRowsByKey,
  deleteRowById,
  deleteRowsWhere,
  ensureSheetTabs,
  getRows,
  getSheetMetadataGeneration,
  sheetsConfigured,
  updateRowById,
  updateRowByKey,
  updateRowsByIds,
  withSheetLock,
} from "./sheets-db";
import { rowToUnit, type UnitStatus, type UnitView } from "./units-model";

const deriveScrypt = promisify(scrypt);

export const BLOB_CHUNK_SIZE = 40_000;

export type MemberRow = Member;
export type ClientRow = Client;
export type LeadRow = Lead;
export type PropertyRow = Property;
export type VisitRow = Visit;
export type ActivityRow = Activity;
export type StageChangeRow = StageChange;
export type SettingsRow = Settings;
export type BusinessRow = Omit<BusinessProfile, "completion">;
export type IntegrationRow = Integration;
export type AuditRow = AuditEntry;
export type PermissionRow = Permission;
export type LoanProfileRow = LoanProfile;
export type LenderRow = Lender;
export type LoanApplicationRow = LoanApplication;
export type VaultDocumentMeta = VaultDocument;
export type VaultDocumentRecord = VaultDocumentMeta & {
  checksum: string;
  chunkCount: number;
};
export type FinanceEventRow = FinanceEvent;
export type DeveloperRow = Developer & {
  phones?: string;
  source?: string;
  lastImportedAt?: string;
};
export type CommissionAgreementRow = Agreement & {
  agreementRef?: string;
  renewalNoticeDays?: number;
  exclusive?: boolean;
  documentUrl?: string;
};
export interface QuotationRow {
  id: number;
  reference: string;
  clientId: number;
  propertyId: number | null;
  lenderId: number | null;
  vertical: string;
  status: string;
  propertyValue: number;
  loanAmount: number;
  subtotal: number;
  taxTotal: number;
  grandTotal: number;
  cashRequirement: number;
  invoiceNumber: string;
  invoiceId: number | null;
  commissionInvoiceId: number | null;
  validUntil: string | null;
  note: string;
  createdById: number | null;
  createdAt: string;
  updatedAt: string;
  unitId?: number | null;
  basePrice?: number;
}
export interface QuotationItemRow {
  id: number;
  quotationId: number;
  category: string;
  label: string;
  detail: string;
  amount: number;
  gstBps: number;
  sortOrder: number;
}
export type InvoiceRow = Invoice;
export type InvoiceItemRow = InvoiceItem;
export type ReceiptRow = Receipt;
export interface TaskRow {
  id: number;
  code: string;
  title: string;
  category: string;
  priority: string;
  status: string;
  assigneeId: number | null;
  clientId: number | null;
  relatedType: string;
  dueAt: string | null;
  note: string;
  completedAt: string | null;
  createdById: number | null;
  createdAt: string;
  relatedId?: number | null;
}
export interface DealTaskRow {
  id: number;
  code: string;
  leadId: number;
  clientId: number | null;
  assigneeId: number | null;
  stage: string;
  title: string;
  status: string;
  priority: string;
  dueAt: string | null;
  note: string;
  createdById: number | null;
  createdAt: string;
  updatedAt: string;
}
export interface WorksheetRow {
  id: number;
  workDate: string;
  summary: string;
  createdById: number | null;
  createdAt: string;
}
export interface WorksheetDeliveryRow {
  id: number;
  worksheetId: number;
  memberId: number;
  status: string;
  body: string;
  createdAt: string;
}
export interface ReraProjectRow {
  id: number;
  registrationNumber: string;
  projectName: string;
  promoter: string;
  district: string;
  taluka: string;
  location: string;
  projectType: string;
  registrationDate: string | null;
  status: string;
  statusFlags: string;
  sourceUrl: string;
  dataSource: string;
  leadId: number | null;
  createdAt: string;
  pincode: string;
  area: string;
  promoterPhone: string;
  promoterEmail: string;
  completionDate: string;
  totalUnits: string;
  developerId: number | null;
  projectStatus: string;
  importBatchId: string;
  updatedAt: string;
}
export interface PartnerProfileRow {
  id: number;
  memberId: number;
  firmName: string;
  partnerType: string;
  gstin: string;
  region: string;
  districts: string;
  verticals: string;
  commissionBps: number;
  about: string;
  status: string;
  updatedAt: string;
}
export interface PropertyPhotoMeta {
  id: number;
  propertyId: number;
  name: string;
  mimeType: string;
  size: number;
  caption: string;
  sortOrder: number;
  isCover: boolean;
  createdAt: string;
}
export interface InvoiceSettingsRow {
  id: number;
  prefix: string;
  separator: string;
  includeYear: boolean;
  yearFormat: string;
  padding: number;
  nextNumber: number;
  template: string;
  accent: string;
  footerNote: string;
  bankDetails: string;
  paymentTerms: string;
  signatureName: string;
  showSignature: boolean;
  showTaxBreakup: boolean;
  updatedAt: string;
}
export type FollowUpRow = FollowUp;
export type UnitRow = UnitView;
export interface ReraImportLogRow {
  id: number;
  batchId: string;
  fileName: string;
  uploadedById: number | null;
  startedAt: string;
  rowsTotal: number;
  inserted: number;
  merged: number;
  skipped: number;
  failed: number;
  status: string;
  errorLogJson: string;
  fileType: string;
  actorName: string;
}

export type ReraUpsertInput = {
  registrationNumber: string;
  projectName: string;
  promoter?: string;
  district?: string;
  taluka?: string;
  location?: string;
  projectType?: string;
  registrationDate?: string;
  status?: string;
  statusFlags?: string;
  sourceUrl?: string;
  dataSource?: string;
  pincode?: string;
  area?: string;
  promoterPhone?: string;
  promoterEmail?: string;
  completionDate?: string;
  totalUnits?: string;
  developerId?: number | null;
  projectStatus?: string;
  importBatchId?: string;
};

export function numVal(v: string | undefined | null, fallback = 0): number {
  if (v === undefined || v === null || v === "") return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

export function intOrNull(v: string | undefined | null): number | null {
  if (v === undefined || v === null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
}

export function boolVal(v: string | undefined | null, fallback = false): boolean {
  if (v === undefined || v === null || v === "") return fallback;
  const s = v.trim().toLowerCase();
  if (s === "true" || s === "1" || s === "yes") return true;
  if (s === "false" || s === "0" || s === "no") return false;
  return fallback;
}

export function isoVal(v: string | undefined | null, fallback?: string): string {
  if (v && v.trim()) {
    const parsed = Date.parse(v);
    if (Number.isFinite(parsed)) return new Date(parsed).toISOString();
  }
  return fallback ?? new Date().toISOString();
}

export function isoOrNull(v: string | undefined | null): string | null {
  if (!v || !v.trim()) return null;
  const parsed = Date.parse(v);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
}

export function parseJson<T>(raw: string | undefined | null, fallback: T): T {
  if (!raw || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function nextNumericId(rows: Record<string, string>[]): number {
  let maxId = 0;
  for (const r of rows) {
    const id = Number(r.id);
    if (Number.isInteger(id) && id > maxId && id < 2_000_000_000) {
      maxId = id;
    }
  }
  return maxId + 1;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const hash = (await deriveScrypt(password, salt, 64)) as Buffer;
  return `${salt}:${hash.toString("hex")}`;
}

export async function verifyPassword(
  password: string,
  storedHash: string,
): Promise<boolean> {
  if (!/^[a-f0-9]{32}:[a-f0-9]{128}$/i.test(storedHash)) return false;
  const [salt, expectedHex] = storedHash.split(":");
  const candidate = (await deriveScrypt(password, salt, 64)) as Buffer;
  const expected = Buffer.from(expectedHex, "hex");
  return (
    candidate.length === expected.length && timingSafeEqual(candidate, expected)
  );
}

export function maskMember(m: MemberRow): MemberRow {
  return {
    ...m,
    passwordHash: m.passwordHash ? "set" : "",
  };
}

export function computeBusinessCompletion(b: Partial<BusinessRow> | undefined): number {
  if (!b) return 0;
  const checks = [
    b.name,
    b.legalName,
    b.phone,
    b.whatsapp,
    b.email,
    b.address,
    b.city,
    b.serviceAreas,
    b.primaryFocus,
    b.hours,
    b.about,
  ];
  const done = checks.filter((v) => String(v || "").trim().length > 1).length;
  return Math.round((done / checks.length) * 100);
}

export function defaultWorkspaceSettings(): SettingsRow {
  return {
    id: 1,
    financeInitialized: true,
    verticalsInitialized: true,
    realEstateOnly: true,
    partnersV2: true,
    name: "Horizon Realty",
    qualify: true,
    matching: true,
    followup: true,
    followupDays: 2,
    followupText:
      "Hi {name}, just checking in on your property search. Would you like to explore a few matching homes or arrange a site visit?",
  };
}

export function defaultBusinessProfile(): BusinessRow {
  return {
    id: 1,
    name: "Horizon Realty",
    legalName: "",
    businessType: "Real estate agency",
    rera: "",
    phone: "",
    whatsapp: "",
    email: "",
    website: "",
    address: "",
    city: "",
    serviceAreas: "",
    primaryFocus: "Residential homes",
    about: "",
    hours: "Mon–Sat, 9:30 AM – 7:00 PM",
    assignmentStrategy: "Round robin",
    autoAssign: true,
    whatsappStatus: "Not configured",
    whatsappVerifyToken: "",
    whatsappWelcome: "",
    whatsappFollowup: "",
    updatedAt: new Date().toISOString(),
  };
}

export function defaultInvoiceSettings(): InvoiceSettingsRow {
  return {
    id: 1,
    prefix: "INV",
    separator: "-",
    includeYear: true,
    yearFormat: "Calendar",
    padding: 4,
    nextNumber: 1,
    template: "Classic",
    accent: "Emerald",
    footerNote: "Thank you for your business.",
    bankDetails: "",
    paymentTerms: "Payment due within 15 days of invoice date.",
    signatureName: "",
    showSignature: true,
    showTaxBreakup: true,
    updatedAt: new Date().toISOString(),
  };
}

export function defaultPermissionsMatrix(): PermissionRow[] {
  return ROLES.map((role) =>
    role === "Admin" ? adminPermission() : defaultPermission(role),
  );
}

export function defaultIntegrations(): IntegrationRow[] {
  const now = new Date().toISOString();
  const ready = !!process.env.LEAD_WEBHOOK_SECRET;
  return [
    {
      source: "WhatsApp",
      status: "Not connected",
      detail: "Add your business details to auto-configure WhatsApp.",
      verifyToken: "",
      updatedAt: now,
    },
    {
      source: "Meta Ads",
      status: "Not connected",
      detail: "Connect Meta lead forms from the Integrations page.",
      verifyToken: "",
      updatedAt: now,
    },
    {
      source: "Google Ads",
      status: process.env.GOOGLE_LEAD_KEY ? "Connected" : "Not connected",
      detail: "Use a lead form webhook with your Google lead key.",
      verifyToken: "",
      updatedAt: now,
    },
    {
      source: "Website",
      status: ready ? "Connected" : "Not connected",
      detail: "Send server-side form submissions with a Bearer secret.",
      verifyToken: "",
      updatedAt: now,
    },
    {
      source: "Property portal",
      status: ready ? "Connected" : "Not connected",
      detail: "Connect a portal delivery adapter.",
      verifyToken: "",
      updatedAt: now,
    },
    {
      source: "RERA Maharashtra",
      status: process.env.RERA_FEED_URL ? "Connected" : "Sample feed",
      detail:
        "Illustrative Maharashtra project records. Configure RERA_FEED_URL for a real normalized registry feed.",
      verifyToken: "",
      updatedAt: now,
    },
  ];
}

const DEFAULT_LENDERS_SEED: Omit<LenderRow, "id" | "reviewedAt" | "updatedAt">[] =
  [
    {
      name: "Evergreen Bank",
      kind: "Bank",
      product: "Evergreen Home Advantage",
      verticals: "Real estate",
      purposes: "Home purchase, Construction, Balance transfer",
      minAnnualTurnover: 0,
      minBusinessMonths: 0,
      commodities: "All commodities",
      collateralTypes: "All collateral",
      color: "sage",
      active: true,
      demo: true,
      rateBps: 835,
      minCreditScore: 750,
      minMonthlyIncome: 35000,
      maxFoir: 55,
      maxLtv: 80,
      minAge: 21,
      maxAgeAtMaturity: 65,
      minEmploymentMonths: 12,
      maxTenureYears: 30,
      minAmount: 500000,
      maxAmount: 50000000,
      feeBps: 35,
      employments: "Salaried, Professional",
      propertyTypes: "Apartment, Villa, Townhouse",
      cities: "All cities",
      requiredDocuments:
        "Identity proof, PAN card, Address proof, Bank statement, Property papers",
      contactName: "",
      contactEmail: "",
      turnaroundDays: 5,
      notes:
        "Illustrative policy. Salaried and professional borrowers; subject to legal and technical checks.",
    },
    {
      name: "Crestline Housing",
      kind: "Housing finance",
      product: "Crestline Flexi Home",
      verticals: "Real estate",
      purposes: "Home purchase, Construction, Balance transfer",
      minAnnualTurnover: 0,
      minBusinessMonths: 0,
      commodities: "All commodities",
      collateralTypes: "All collateral",
      color: "violet",
      active: true,
      demo: true,
      rateBps: 865,
      minCreditScore: 700,
      minMonthlyIncome: 25000,
      maxFoir: 60,
      maxLtv: 85,
      minAge: 21,
      maxAgeAtMaturity: 70,
      minEmploymentMonths: 12,
      maxTenureYears: 30,
      minAmount: 500000,
      maxAmount: 50000000,
      feeBps: 50,
      employments: "Salaried, Self-employed, Professional",
      propertyTypes: "Apartment, Villa, Townhouse",
      cities: "All cities",
      requiredDocuments:
        "Identity proof, PAN card, Address proof, Bank statement, Property papers",
      contactName: "",
      contactEmail: "",
      turnaroundDays: 7,
      notes:
        "Illustrative flexible underwriting. Actual sanction remains at the lender’s discretion.",
    },
    {
      name: "Northstar Bank",
      kind: "Bank",
      product: "Northstar Prime Living",
      verticals: "Real estate",
      purposes: "Home purchase, Construction, Balance transfer",
      minAnnualTurnover: 0,
      minBusinessMonths: 0,
      commodities: "All commodities",
      collateralTypes: "All collateral",
      color: "blue",
      active: true,
      demo: true,
      rateBps: 825,
      minCreditScore: 780,
      minMonthlyIncome: 60000,
      maxFoir: 50,
      maxLtv: 75,
      minAge: 21,
      maxAgeAtMaturity: 65,
      minEmploymentMonths: 24,
      maxTenureYears: 30,
      minAmount: 500000,
      maxAmount: 50000000,
      feeBps: 25,
      employments: "Salaried, Professional",
      propertyTypes: "Apartment, Villa, Townhouse",
      cities: "All cities",
      requiredDocuments:
        "Identity proof, PAN card, Address proof, Bank statement, Property papers",
      contactName: "",
      contactEmail: "",
      turnaroundDays: 6,
      notes:
        "Illustrative premium borrower policy with lower maximum loan-to-value.",
    },
    {
      name: "Meridian Finance",
      kind: "NBFC",
      product: "Meridian Smart Home",
      verticals: "Real estate",
      purposes: "Home purchase, Construction, Balance transfer",
      minAnnualTurnover: 0,
      minBusinessMonths: 0,
      commodities: "All commodities",
      collateralTypes: "All collateral",
      color: "peach",
      active: true,
      demo: true,
      rateBps: 925,
      minCreditScore: 650,
      minMonthlyIncome: 22000,
      maxFoir: 65,
      maxLtv: 80,
      minAge: 21,
      maxAgeAtMaturity: 70,
      minEmploymentMonths: 6,
      maxTenureYears: 30,
      minAmount: 500000,
      maxAmount: 50000000,
      feeBps: 100,
      employments: "Salaried, Self-employed",
      propertyTypes: "Apartment, Villa, Townhouse",
      cities: "All cities",
      requiredDocuments:
        "Identity proof, PAN card, Address proof, Bank statement, Property papers",
      contactName: "",
      contactEmail: "",
      turnaroundDays: 4,
      notes: "Illustrative alternative financing policy, not a live offer.",
    },
    {
      name: "Civic Home Finance",
      kind: "Housing finance",
      product: "Civic First Home",
      verticals: "Real estate",
      purposes: "Home purchase, Construction, Balance transfer",
      minAnnualTurnover: 0,
      minBusinessMonths: 0,
      commodities: "All commodities",
      collateralTypes: "All collateral",
      color: "sand",
      active: true,
      demo: true,
      rateBps: 875,
      minCreditScore: 700,
      minMonthlyIncome: 30000,
      maxFoir: 55,
      maxLtv: 90,
      minAge: 21,
      maxAgeAtMaturity: 65,
      minEmploymentMonths: 12,
      maxTenureYears: 30,
      minAmount: 500000,
      maxAmount: 7500000,
      feeBps: 50,
      employments: "Salaried, Self-employed",
      propertyTypes: "Apartment, Villa, Townhouse",
      cities: "Bengaluru, Hyderabad, Chennai, Pune",
      requiredDocuments:
        "Identity proof, PAN card, Address proof, Bank statement, Property papers",
      contactName: "",
      contactEmail: "",
      turnaroundDays: 8,
      notes: "Illustrative first-home policy for smaller loan requests.",
    },
  ];

// ============================================================================
// Row Mappers (Canonical <-> Legacy Dual Mapping)
// ============================================================================

export function rowToMember(r: Record<string, string>, idx = 0): MemberRow {
  const role = ["Admin", "Staff", "Channel Partner"].includes(r.role)
    ? r.role
    : "Staff";
  return {
    id: numVal(r.id, idx + 1),
    name: r.name || r.username || `Member ${idx + 1}`,
    username: (r.username || "").trim(),
    email: (r.email || "").trim().toLowerCase(),
    role,
    color: r.color || "sage",
    title: r.title || "Property advisor",
    phone: r.phone || "",
    serviceAreas: r.service_areas || "",
    active: boolVal(r.active, true),
    monthlyTarget: numVal(r.monthly_target, 0),
    personalWhatsapp: r.whatsapp_number || r.personal_whatsapp || "",
    worksheetOptIn: boolVal(r.worksheet_opt_in, false),
    passwordHash: r.password_hash || "",
    createdAt: isoOrNull(r.created_at),
  };
}

function memberToSheetRecord(m: Partial<MemberRow> & { id?: number }): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (m.id !== undefined) out.id = m.id;
  if (m.name !== undefined) out.name = m.name;
  if (m.username !== undefined) out.username = m.username;
  if (m.email !== undefined) out.email = m.email;
  if (m.role !== undefined) out.role = m.role;
  if (m.active !== undefined) out.active = String(m.active);
  if (m.serviceAreas !== undefined) out.service_areas = m.serviceAreas;
  if (m.personalWhatsapp !== undefined) out.whatsapp_number = m.personalWhatsapp;
  if (m.passwordHash !== undefined) out.password_hash = m.passwordHash;
  if (m.title !== undefined) out.title = m.title;
  if (m.phone !== undefined) out.phone = m.phone;
  if (m.color !== undefined) out.color = m.color;
  if (m.monthlyTarget !== undefined) out.monthly_target = String(m.monthlyTarget);
  if (m.worksheetOptIn !== undefined) out.worksheet_opt_in = String(m.worksheetOptIn);
  if (m.createdAt !== undefined) out.created_at = m.createdAt ?? "";
  return out;
}

export function rowToClient(r: Record<string, string>, idx = 0): ClientRow {
  const rawStatus = (r.stage || r.status || "").trim();
  const status = ["Active", "Nurturing", "Archived"].includes(rawStatus)
    ? rawStatus
    : "Active";
  const created = isoVal(r.created_at);
  return {
    id: numVal(r.id, idx + 1),
    name: r.name || "",
    email: (r.email || "").trim().toLowerCase(),
    phone: r.phone || "",
    company: r.company || "",
    clientType: ["Buyer", "Investor", "Tenant", "Seller"].includes(r.client_type)
      ? r.client_type
      : "Buyer",
    vertical: r.vertical || "Real estate",
    homeLoan: boolVal(r.home_loan, false),
    status,
    source: r.source || "Manual",
    ownerId: intOrNull(r.owner_id),
    createdById: intOrNull(r.created_by_id),
    budget: numVal(r.budget, 0),
    location: r.location || "",
    beds: numVal(r.bedrooms || r.beds, 0),
    area: numVal(r.area_sqft || r.area, 0),
    tags: r.tags || "",
    notes: r.notes || "",
    consent: boolVal(r.consent, false),
    score: numVal(r.score, 50),
    color: r.color || "sage",
    demo: boolVal(r.demo, false),
    lastContactAt: isoOrNull(r.last_contact_at),
    createdAt: created,
    updatedAt: isoVal(r.updated_at, created),
  };
}

function clientToSheetRecord(c: Partial<ClientRow> & { id?: number }): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (c.id !== undefined) out.id = c.id;
  if (c.name !== undefined) out.name = c.name;
  if (c.phone !== undefined) out.phone = c.phone;
  if (c.email !== undefined) out.email = c.email;
  if (c.ownerId !== undefined) out.owner_id = c.ownerId ?? "";
  if (c.budget !== undefined) out.budget = String(c.budget);
  if (c.location !== undefined) out.location = c.location;
  if (c.beds !== undefined) out.bedrooms = String(c.beds);
  if (c.area !== undefined) out.area_sqft = String(c.area);
  if (c.status !== undefined) out.stage = c.status;
  if (c.consent !== undefined) out.consent = String(c.consent);
  if (c.notes !== undefined) out.notes = c.notes;
  if (c.createdAt !== undefined) out.created_at = c.createdAt;
  if (c.company !== undefined) out.company = c.company;
  if (c.clientType !== undefined) out.client_type = c.clientType;
  if (c.vertical !== undefined) out.vertical = c.vertical;
  if (c.homeLoan !== undefined) out.home_loan = String(c.homeLoan);
  if (c.source !== undefined) out.source = c.source;
  if (c.tags !== undefined) out.tags = c.tags;
  if (c.score !== undefined) out.score = String(c.score);
  if (c.color !== undefined) out.color = c.color;
  if (c.demo !== undefined) out.demo = String(c.demo);
  if (c.createdById !== undefined) out.created_by_id = c.createdById ?? "";
  if (c.lastContactAt !== undefined) out.last_contact_at = c.lastContactAt ?? "";
  if (c.updatedAt !== undefined) out.updated_at = c.updatedAt;
  return out;
}

function parseIdList(raw: string | undefined | null): number[] {
  if (!raw || !raw.trim()) return [];
  const s = raw.trim();
  let items: unknown[] = [];
  if (s.startsWith("[")) {
    const parsed = parseJson<unknown[]>(s, []);
    if (Array.isArray(parsed)) items = parsed;
  } else {
    items = s.split(/[\s,;]+/).filter(Boolean);
  }
  const seen = new Set<number>();
  const out: number[] = [];
  for (const item of items) {
    const n = Number(item);
    if (Number.isInteger(n) && n > 0 && !seen.has(n)) {
      seen.add(n);
      out.push(n);
    }
  }
  return out;
}

export function rowToLead(
  r: Record<string, string>,
  idx = 0,
  fallbackMemberId = 1,
): LeadRow {
  const unitId = intOrNull(r.unit_id);
  const activeUnitId = intOrNull(r.active_unit_id) ?? unitId;
  return {
    id: numVal(r.id, idx + 1),
    name: r.name || "",
    email: (r.email || "").trim().toLowerCase(),
    phone: r.phone || "",
    source: r.source || "Website",
    stage: normalizeStage(r.stage || "New"),
    budget: numVal(r.budget, 0),
    location: r.location || r.property_interest || "",
    beds: numVal(r.beds, 0),
    area: numVal(r.area, 0),
    memberId: numVal(r.owner_id || r.member_id, fallbackMemberId) || fallbackMemberId,
    color: r.color || "sage",
    clientId: intOrNull(r.client_id),
    unread: boolVal(r.unread, true),
    consent: boolVal(r.consent, false),
    demo: boolVal(r.demo, false),
    externalId: r.external_id ? r.external_id : null,
    createdAt: isoVal(r.created_at),
    lastInboundAt: isoOrNull(r.last_inbound_at),
    lastContactAt: isoOrNull(r.last_contact_at),
    lastFollowupAt: isoOrNull(r.last_followup_at),
    stageUpdatedAt: isoOrNull(r.stage_updated_at),
    shortlistedPropertyIds: parseIdList(r.shortlisted_property_ids),
    activeUnitId,
    nextFollowupAt: isoOrNull(r.next_followup_at),
    lostReason: r.lost_reason || "",
    unitId: unitId ?? activeUnitId,
    bookingDate: isoOrNull(r.booking_date),
    closedAt: isoOrNull(r.closed_at),
  };
}

function leadToSheetRecord(l: Partial<LeadRow> & { id?: number }): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (l.id !== undefined) out.id = l.id;
  if (l.clientId !== undefined) out.client_id = l.clientId ?? "";
  if (l.name !== undefined) out.name = l.name;
  if (l.phone !== undefined) out.phone = l.phone;
  if (l.email !== undefined) out.email = l.email;
  if (l.source !== undefined) out.source = l.source;
  if (l.stage !== undefined) out.stage = l.stage;
  if (l.memberId !== undefined) out.owner_id = String(l.memberId);
  if (l.location !== undefined) {
    out.location = l.location;
    out.property_interest = l.location;
  }
  if (l.createdAt !== undefined) out.created_at = l.createdAt;
  if (l.budget !== undefined) out.budget = String(l.budget);
  if (l.beds !== undefined) out.beds = String(l.beds);
  if (l.area !== undefined) out.area = String(l.area);
  if (l.color !== undefined) out.color = l.color;
  if (l.unread !== undefined) out.unread = String(l.unread);
  if (l.consent !== undefined) out.consent = String(l.consent);
  if (l.demo !== undefined) out.demo = String(l.demo);
  if (l.externalId !== undefined) out.external_id = l.externalId ?? "";
  if (l.lastInboundAt !== undefined) out.last_inbound_at = l.lastInboundAt ?? "";
  if (l.lastContactAt !== undefined) out.last_contact_at = l.lastContactAt ?? "";
  if (l.lastFollowupAt !== undefined) out.last_followup_at = l.lastFollowupAt ?? "";
  if (l.stageUpdatedAt !== undefined) out.stage_updated_at = l.stageUpdatedAt ?? "";
  if (l.shortlistedPropertyIds !== undefined) {
    out.shortlisted_property_ids = JSON.stringify(l.shortlistedPropertyIds);
  }
  if (l.activeUnitId !== undefined) out.active_unit_id = l.activeUnitId ?? "";
  if (l.nextFollowupAt !== undefined) out.next_followup_at = l.nextFollowupAt ?? "";
  if (l.lostReason !== undefined) out.lost_reason = l.lostReason ?? "";
  if (l.unitId !== undefined) out.unit_id = l.unitId ?? "";
  if (l.bookingDate !== undefined) out.booking_date = l.bookingDate ?? "";
  if (l.closedAt !== undefined) out.closed_at = l.closedAt ?? "";
  return out;
}

export function parseStringList(raw: string | undefined | null): string[] {
  if (!raw || !raw.trim()) return [];
  const s = raw.trim();
  if (s.startsWith("[")) {
    const parsed = parseJson<unknown[]>(s, []);
    if (Array.isArray(parsed)) {
      return Array.from(
        new Set(parsed.map((x) => String(x ?? "").trim()).filter(Boolean)),
      );
    }
  }
  return Array.from(
    new Set(
      s
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean),
    ),
  );
}

export function parsePaymentMilestones(
  raw: string | undefined | null,
): PaymentMilestone[] {
  const parsed = parseJson<unknown[]>(raw, []);
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter((x): x is Record<string, unknown> => !!x && typeof x === "object")
    .map((x) => ({
      label: String(x.label ?? "").trim(),
      percentage: Number(x.percentage) || 0,
      dueStage: String(x.dueStage ?? "").trim(),
    }))
    .filter((m) => m.label.length > 0 || m.percentage > 0);
}

export function parseFloorPlan(
  raw: string | undefined | null,
): FloorPlanEntry[] {
  const parsed = parseJson<unknown[]>(raw, []);
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter((x): x is Record<string, unknown> => !!x && typeof x === "object")
    .map((x) => ({
      floor: String(x.floor ?? "").trim(),
      ...(x.tower ? { tower: String(x.tower).trim() } : {}),
      unitCount: Math.max(0, Math.floor(Number(x.unitCount) || 0)),
    }))
    .filter((f) => f.floor.length > 0);
}

export function rowToProperty(r: Record<string, string>, idx = 0): PropertyRow {
  const type = r.type || "Apartment";
  const hasExplicitAvailable = r.available !== undefined && r.available !== "";
  const available = hasExplicitAvailable
    ? boolVal(r.available, true)
    : (r.status || "Available") !== "On hold";
  const totalFloorsRaw = numVal(r.total_floors, 0);
  return {
    id: numVal(r.id, idx + 1),
    name: r.title || r.name || "",
    location: r.location || "",
    city: r.city || "Bengaluru",
    type,
    category: r.category || categoryOf(type) || "Residential",
    price: numVal(r.price, 0),
    beds: numVal(r.bedrooms || r.beds, 0),
    baths: numVal(r.baths, 2),
    area: numVal(r.area_sqft || r.area, 0),
    image: r.image || "/images/cedar.jpg",
    available,
    description: r.description || "",
    developerId: intOrNull(r.developer_id),
    projectName: r.project_name || "",
    reraNumber: r.rera_number || "",
    phase: r.phase || "",
    carpetArea: numVal(r.carpet_area, 0),
    possession: r.possession || "",
    ...(totalFloorsRaw > 0 ? { totalFloors: totalFloorsRaw } : {}),
    amenities: parseStringList(r.amenities),
    paymentMilestones: parsePaymentMilestones(r.payment_milestones_json),
    floorPlan: parseFloorPlan(r.floor_plan_json),
  };
}

function propertyToSheetRecord(p: Partial<PropertyRow> & { id?: number }): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (p.id !== undefined) out.id = p.id;
  if (p.name !== undefined) out.title = p.name;
  if (p.location !== undefined) out.location = p.location;
  if (p.price !== undefined) out.price = String(p.price);
  if (p.beds !== undefined) out.bedrooms = String(p.beds);
  if (p.area !== undefined) out.area_sqft = String(p.area);
  if (p.type !== undefined) out.type = p.type;
  if (p.available !== undefined) {
    out.available = String(p.available);
    out.status = p.available ? "Available" : "On hold";
  }
  if (p.developerId !== undefined) out.developer_id = p.developerId ?? "";
  if (p.city !== undefined) out.city = p.city;
  if (p.category !== undefined) out.category = p.category;
  if (p.baths !== undefined) out.baths = String(p.baths);
  if (p.image !== undefined) out.image = p.image;
  if (p.description !== undefined) out.description = p.description;
  if (p.projectName !== undefined) out.project_name = p.projectName;
  if (p.reraNumber !== undefined) out.rera_number = p.reraNumber;
  if (p.phase !== undefined) out.phase = p.phase;
  if (p.carpetArea !== undefined) out.carpet_area = String(p.carpetArea);
  if (p.possession !== undefined) out.possession = p.possession;
  if (p.totalFloors !== undefined) out.total_floors = String(p.totalFloors);
  if (p.amenities !== undefined) out.amenities = JSON.stringify(p.amenities);
  if (p.paymentMilestones !== undefined) {
    out.payment_milestones_json = JSON.stringify(p.paymentMilestones);
  }
  if (p.floorPlan !== undefined) {
    out.floor_plan_json = JSON.stringify(p.floorPlan);
  }
  return out;
}

export function rowToVisit(
  r: Record<string, string>,
  idx = 0,
  clientToLeadMap?: Map<number, number>,
): VisitRow {
  const rawLeadId = numVal(r.lead_id, 0);
  const clientId = numVal(r.client_id, 0);
  const resolvedLeadId =
    rawLeadId > 0
      ? rawLeadId
      : (clientId > 0 ? clientToLeadMap?.get(clientId) : undefined) || clientId || 0;
  return {
    id: numVal(r.id, idx + 1),
    leadId: resolvedLeadId,
    propertyId: numVal(r.property_id, 0),
    scheduledAt: isoVal(r.visit_date || r.scheduled_at),
    status: r.status || "Scheduled",
    note: r.notes || r.note || "",
  };
}

export function rowToActivity(
  r: Record<string, string>,
  idx = 0,
  clientToLeadMap?: Map<number, number>,
): ActivityRow {
  const rawLeadId = numVal(r.lead_id, 0);
  const clientId = numVal(r.client_id, 0);
  const resolvedLeadId =
    rawLeadId > 0
      ? rawLeadId
      : (clientId > 0 ? clientToLeadMap?.get(clientId) : undefined) || clientId || 0;
  return {
    id: numVal(r.id, idx + 1),
    leadId: resolvedLeadId,
    kind: r.type || r.kind || "event",
    body: r.summary || r.body || "",
    status: r.status || "Recorded",
    externalId: r.external_id ? r.external_id : null,
    createdAt: isoVal(r.created_at),
  };
}

export function rowToStageChange(r: Record<string, string>, idx = 0): StageChangeRow {
  return {
    id: numVal(r.id, idx + 1),
    leadId: numVal(r.lead_id, 0),
    fromStage: r.from_stage || "",
    toStage: r.to_stage || "",
    reason: r.reason || "",
    actorId: intOrNull(r.actor_id),
    createdAt: isoVal(r.created_at),
    propertyId: intOrNull(r.property_id),
    unitId: intOrNull(r.unit_id),
    checklistJson: r.checklist_json || "",
    durationHours:
      r.duration_hours !== undefined && r.duration_hours !== ""
        ? numVal(r.duration_hours, 0)
        : null,
    note: r.note || "",
    nextFollowupAt: isoOrNull(r.next_followup_at),
  };
}

export function rowToAudit(r: Record<string, string>, idx = 0): AuditRow {
  return {
    id: numVal(r.id, idx + 1),
    actorId: intOrNull(r.actor_id),
    actorName: r.actor_name || "System",
    action: r.action || "",
    detail: r.detail || "",
    createdAt: isoVal(r.created_at),
  };
}

export function rowToTask(r: Record<string, string>, idx = 0): TaskRow {
  const id = numVal(r.id, idx + 1);
  return {
    id,
    code: r.code || `TASK-${new Date().getFullYear()}-${String(id).padStart(4, "0")}`,
    title: r.title || "",
    category: r.category || "Follow-up",
    priority: r.priority || "Normal",
    status: r.status || "Pending",
    assigneeId: intOrNull(r.assigned_to || r.assignee_id),
    clientId: intOrNull(r.client_id),
    relatedType: r.related_type || "",
    dueAt: isoOrNull(r.due_date || r.due_at),
    note: r.note || "",
    completedAt: isoOrNull(r.completed_at),
    createdById: intOrNull(r.created_by_id),
    createdAt: isoVal(r.created_at),
    relatedId: intOrNull(r.related_id),
  };
}

export function rowToDealTask(r: Record<string, string>, idx = 0): DealTaskRow {
  const id = numVal(r.id, idx + 1);
  const created = isoVal(r.created_at);
  return {
    id,
    code: r.code || `DEAL-${new Date().getFullYear()}-${String(id).padStart(4, "0")}`,
    leadId: numVal(r.lead_id, 0),
    clientId: intOrNull(r.client_id),
    assigneeId: intOrNull(r.assignee_id),
    stage: r.stage || "New",
    title: r.title || "",
    status: r.status || "Open",
    priority: r.priority || "Normal",
    dueAt: isoOrNull(r.due_at),
    note: r.note || "",
    createdById: intOrNull(r.created_by_id),
    createdAt: created,
    updatedAt: isoVal(r.updated_at, created),
  };
}

export function rowToQuotation(
  r: Record<string, string>,
  idx = 0,
): { quotation: QuotationRow; items: QuotationItemRow[] } {
  const id = numVal(r.id, idx + 1);
  const created = isoVal(r.created_at);
  const grandTotal = numVal(r.total_amount || r.grand_total, 0);
  const taxTotal = numVal(r.gst || r.tax_total, 0);
  const subtotal = numVal(r.subtotal, Math.max(0, grandTotal - taxTotal));
  const quotation: QuotationRow = {
    id,
    reference: r.reference || `EST-Q-${String(id).padStart(5, "0")}`,
    clientId: numVal(r.client_id, 0),
    propertyId: intOrNull(r.property_id),
    lenderId: intOrNull(r.lender_id),
    vertical: r.vertical || "Real estate",
    status: r.status || "Draft",
    propertyValue: numVal(r.property_value, 0),
    loanAmount: numVal(r.loan_amount, 0),
    subtotal,
    taxTotal,
    grandTotal,
    cashRequirement: numVal(r.cash_requirement, 0),
    invoiceNumber: r.invoice_number || "",
    invoiceId: intOrNull(r.invoice_id),
    commissionInvoiceId: intOrNull(r.commission_invoice_id),
    validUntil: isoOrNull(r.valid_until),
    note: r.note || "",
    createdById: intOrNull(r.created_by_id),
    createdAt: created,
    updatedAt: isoVal(r.updated_at, created),
    unitId: intOrNull(r.unit_id),
    basePrice: numVal(r.base_price, 0),
  };
  const rawItems = parseJson<Partial<QuotationItemRow>[]>(r.items_json, []);
  const items: QuotationItemRow[] = (Array.isArray(rawItems) ? rawItems : []).map(
    (item, i) => ({
      id: Number(item.id) || id * 1000 + i + 1,
      quotationId: id,
      category: String(item.category || "Other"),
      label: String(item.label || ""),
      detail: String(item.detail || ""),
      amount: Number(item.amount) || 0,
      gstBps: Number(item.gstBps) || 0,
      sortOrder: Number(item.sortOrder ?? i),
    }),
  );
  return { quotation, items };
}

export function rowToInvoice(
  r: Record<string, string>,
  idx = 0,
): { invoice: InvoiceRow; items: InvoiceItemRow[] } {
  const id = numVal(r.id, idx + 1);
  const issueDate = isoVal(r.issued_at || r.issue_date);
  const total = numVal(r.amount || r.total, 0);
  const taxTotal = numVal(r.tax_total, 0);
  const subtotal = numVal(r.subtotal, Math.max(0, total - taxTotal));
  const invoice: InvoiceRow = {
    id,
    number: r.invoice_number || r.number || `INV-${String(id).padStart(4, "0")}`,
    kind: r.kind || "Client",
    clientId: intOrNull(r.client_id),
    developerId: intOrNull(r.developer_id),
    quotationId: intOrNull(r.quotation_id),
    agreementId: intOrNull(r.agreement_id),
    billToName: r.bill_to_name || "",
    billToAddress: r.bill_to_address || "",
    billToGstin: r.bill_to_gstin || "",
    billToEmail: r.bill_to_email || "",
    issueDate,
    dueDate: isoOrNull(r.due_date),
    status: r.status || "Issued",
    subtotal,
    taxTotal,
    total,
    amountPaid: numVal(r.amount_paid, 0),
    notes: r.notes || "",
    template: r.template || "Classic",
    discount: numVal(r.discount, 0),
    roundOff: numVal(r.round_off, 0),
    poNumber: r.po_number || "",
    placeOfSupply: r.place_of_supply || "",
    paymentTerms: r.payment_terms || "",
    bankDetails: r.bank_details || "",
    customFields: r.custom_fields || "",
    currency: r.currency || "INR",
    sentAt: isoOrNull(r.sent_at),
    demo: boolVal(r.demo, false),
    createdById: intOrNull(r.created_by_id),
    createdAt: issueDate,
    updatedAt: isoVal(r.updated_at, issueDate),
  };
  const rawItems = parseJson<Partial<InvoiceItemRow>[]>(r.items_json, []);
  const items: InvoiceItemRow[] = (Array.isArray(rawItems) ? rawItems : []).map(
    (item, i) => ({
      id: Number(item.id) || id * 1000 + i + 1,
      invoiceId: id,
      description: String(item.description || ""),
      sac: String(item.sac || "997221"),
      quantity: Number(item.quantity ?? 1),
      rate: Number(item.rate ?? 0),
      amount: Number(item.amount ?? 0),
      gstBps: Number(item.gstBps ?? 1800),
      quotationId:
        item.quotationId !== undefined && item.quotationId !== null
          ? Number(item.quotationId)
          : null,
      sortOrder: Number(item.sortOrder ?? i),
    }),
  );
  return { invoice, items };
}

export function rowToReceipt(r: Record<string, string>, idx = 0): ReceiptRow {
  const receivedAt = isoVal(r.received_at);
  return {
    id: numVal(r.id, idx + 1),
    number: r.number || `RCPT-${String(idx + 1).padStart(4, "0")}`,
    invoiceId: numVal(r.invoice_id, 0),
    amount: numVal(r.amount, 0),
    tdsAmount: numVal(r.tds_amount, 0),
    receivedAt,
    mode: r.mode || "Bank transfer",
    reference: r.reference || "",
    notes: r.notes || "",
    demo: boolVal(r.demo, false),
    createdById: intOrNull(r.created_by_id),
    createdAt: isoVal(r.created_at, receivedAt),
    updatedAt: isoVal(r.updated_at, receivedAt),
  };
}

export function rowToDeveloper(r: Record<string, string>, idx = 0): DeveloperRow {
  const created = isoVal(r.created_at);
  return {
    id: numVal(r.id, idx + 1),
    name: r.name || "",
    legalName: r.legal_name || "",
    reraNumbers: r.rera_numbers || "",
    contactName: r.contact_name || "",
    phone: r.phone || "",
    email: r.email || "",
    website: r.website || "",
    city: r.city || "",
    color: r.color || "sage",
    active: boolVal(r.active, true),
    gstin: r.gstin || "",
    pan: r.pan || "",
    address: r.address || "",
    billingEmail: r.billing_email || "",
    notes: r.notes || "",
    partnerSince: isoOrNull(r.partner_since) ?? created,
    createdAt: created,
    district: r.district || "",
    pincode: r.pincode || "",
    dataSource: r.data_source || r.source || "",
    updatedAt: isoVal(r.updated_at, created),
    phones: r.phones || "",
    source: r.source || "",
    lastImportedAt: isoOrNull(r.last_imported_at) ?? "",
  };
}

export function rowToCommissionAgreement(
  r: Record<string, string>,
  idx = 0,
): CommissionAgreementRow {
  const created = isoVal(r.created_at);
  const rawTrigger = (r.payout_trigger || "").trim();
  const payoutTrigger =
    !rawTrigger || rawTrigger === "On registration"
      ? "On agreement registration"
      : rawTrigger;
  return {
    id: numVal(r.id, idx + 1),
    memberId: intOrNull(r.member_id),
    developerId: numVal(r.developer_id, 0),
    developerProject: r.developer_project || "",
    rateBps: numVal(r.rate_bps, 0),
    feeBps: numVal(r.fee_bps, 0),
    gstBps: numVal(r.gst_bps, 1800),
    status: r.status || "Active",
    effectiveFrom: isoVal(r.effective_from, created),
    validTo: isoOrNull(r.valid_to),
    basis: r.basis || "Agreement value",
    payoutTrigger,
    paymentTermsDays: numVal(r.payment_terms_days, 30),
    terms: r.terms || "",
    notes: r.notes || "",
    createdAt: created,
    updatedAt: isoVal(r.updated_at, created),
    mandateType: r.mandate_type || "Open",
    commissionType: r.commission_type || "Percentage",
    flatAmount: numVal(r.flat_amount, 0),
    slabsJson: r.slabs_json || "",
    tdsBps: numVal(r.tds_bps, 0),
    documentRef: r.document_ref || "",
    expiryAlertDays:
      r.expiry_alert_days !== undefined && r.expiry_alert_days !== ""
        ? numVal(r.expiry_alert_days, 30)
        : 30,
    agreementRef: r.agreement_ref || "",
    renewalNoticeDays:
      r.renewal_notice_days !== undefined && r.renewal_notice_days !== ""
        ? numVal(r.renewal_notice_days, 30)
        : 30,
    exclusive: boolVal(r.exclusive, false),
    documentUrl: r.document_url || "",
  };
}

export function rowToLoanProfile(
  r: Record<string, string>,
  idx = 0,
): LoanProfileRow {
  const created = isoVal(r.created_at);
  return {
    id: numVal(r.id, idx + 1),
    clientId: numVal(r.client_id, 0),
    vertical: r.vertical || "Real estate",
    purpose: r.purpose || "Home purchase",
    employment: r.employment || "Salaried",
    monthlyIncome: numVal(r.income || r.monthly_income, 0),
    coApplicantIncome: numVal(r.co_applicant_income, 0),
    existingEmi: numVal(r.existing_emi, 0),
    creditScore: numVal(r.credit_score, 0),
    age: numVal(r.age, 0),
    employmentMonths: numVal(r.employment_months, 0),
    requestedAmount: numVal(r.requested_amount, 0),
    propertyValue: numVal(r.property_value, 0),
    tenureYears: numVal(r.tenure_years, 20),
    city: r.city || "",
    propertyType: r.property_type || "Apartment",
    entityType: r.entity_type || "",
    businessName: r.business_name || "",
    annualTurnover: numVal(r.annual_turnover, 0),
    businessMonths: numVal(r.business_months, 0),
    commodity: r.commodity || "",
    collateralType: r.collateral_type || "",
    consent: boolVal(r.consent, false),
    notes: r.notes || "",
    updatedAt: isoVal(r.updated_at, created),
    createdAt: created,
  };
}

export function rowToLender(r: Record<string, string>, idx = 0): LenderRow {
  const now = new Date().toISOString();
  return {
    id: numVal(r.id, idx + 1),
    name: r.name || "",
    kind: r.kind || "Bank",
    product: r.product || "Home purchase loan",
    verticals: r.verticals || "Real estate",
    purposes: r.purposes || "Home purchase",
    minAnnualTurnover: numVal(r.min_annual_turnover, 0),
    minBusinessMonths: numVal(r.min_business_months, 0),
    commodities: r.commodities || "All commodities",
    collateralTypes: r.collateral_types || "All collateral",
    color: r.color || "sage",
    active: boolVal(r.active, true),
    demo: boolVal(r.demo, false),
    rateBps: numVal(r.rate_bps, 850),
    minCreditScore: numVal(r.min_credit_score, 700),
    minMonthlyIncome: numVal(r.min_monthly_income, 25000),
    maxFoir: numVal(r.max_foir, 50),
    maxLtv: numVal(r.max_ltv, 80),
    minAge: numVal(r.min_age, 21),
    maxAgeAtMaturity: numVal(r.max_age_at_maturity, 65),
    minEmploymentMonths: numVal(r.min_employment_months, 12),
    maxTenureYears: numVal(r.max_tenure_years, 30),
    minAmount: numVal(r.min_amount, 500000),
    maxAmount: numVal(r.max_amount, 50000000),
    feeBps: numVal(r.fee_bps, 50),
    employments: r.employments || "Salaried, Self-employed",
    propertyTypes: r.property_types || "Apartment, Villa, Townhouse",
    cities: r.cities || "All cities",
    requiredDocuments:
      r.required_documents ||
      "Identity proof, PAN card, Address proof, Bank statement, Property papers",
    contactName: r.contact_name || "",
    contactEmail: r.contact_email || "",
    turnaroundDays: numVal(r.turnaround_days, 7),
    notes: r.notes || "",
    reviewedAt: isoVal(r.reviewed_at, now),
    updatedAt: isoVal(r.updated_at, now),
  };
}

export function rowToLoanApplication(
  r: Record<string, string>,
  idx = 0,
): LoanApplicationRow {
  const created = isoVal(r.created_at);
  return {
    id: numVal(r.id, idx + 1),
    clientId: numVal(r.client_id, 0),
    lenderId: numVal(r.lender_id, 0),
    status: r.status || "Draft",
    reference: r.reference || "",
    requestedAmount: numVal(r.requested_amount, 0),
    sanctionedAmount: numVal(r.sanctioned_amount, 0),
    rateBps: numVal(r.rate_bps, 0),
    tenureYears: numVal(r.tenure_years, 20),
    notes: r.notes || "",
    createdById: intOrNull(r.created_by_id),
    createdAt: created,
    updatedAt: isoVal(r.updated_at, created),
  };
}

export function rowToVaultDocument(
  r: Record<string, string>,
  idx = 0,
): VaultDocumentRecord {
  const created = isoVal(r.created_at);
  return {
    id: numVal(r.id, idx + 1),
    clientId: numVal(r.client_id, 0),
    category: r.category || "",
    name: r.name || "",
    mimeType: r.mime_type || "application/pdf",
    size: numVal(r.size, 0),
    encrypted: boolVal(r.encrypted, true),
    checksum: r.checksum || "",
    demo: boolVal(r.demo, false),
    status: r.status || "Pending review",
    note: r.note || "",
    expiresAt: isoOrNull(r.expires_at),
    uploadedById: intOrNull(r.uploaded_by_id),
    reviewedById: intOrNull(r.reviewed_by_id),
    createdAt: created,
    updatedAt: isoVal(r.updated_at, created),
    chunkCount: numVal(r.chunk_count, 0),
  };
}

export function rowToPropertyPhoto(
  r: Record<string, string>,
  idx = 0,
): PropertyPhotoMeta & { chunkCount: number; uploadedById: number | null } {
  return {
    id: numVal(r.id, idx + 1),
    propertyId: numVal(r.property_id, 0),
    name: r.name || "",
    mimeType: r.mime_type || "image/jpeg",
    size: numVal(r.size, 0),
    caption: r.caption || "",
    sortOrder: numVal(r.sort_order, 0),
    isCover: boolVal(r.is_cover, false),
    uploadedById: intOrNull(r.uploaded_by_id),
    createdAt: isoVal(r.created_at),
    chunkCount: numVal(r.chunk_count, 0),
  };
}

export function rowToReraProject(
  r: Record<string, string>,
  idx = 0,
): ReraProjectRow {
  return {
    id: numVal(r.id, idx + 1),
    registrationNumber: r.registration_number || "",
    projectName: r.project_name || "",
    promoter: r.promoter || "",
    district: r.district || "",
    taluka: r.taluka || "",
    location: r.location || "",
    projectType: r.project_type || "Residential",
    registrationDate: isoOrNull(r.registration_date),
    status: r.status || "Registered",
    statusFlags: r.status_flags || "",
    sourceUrl: r.source_url || "",
    dataSource: r.data_source || "Configured feed",
    leadId: intOrNull(r.lead_id),
    createdAt: isoVal(r.created_at),
    pincode: r.pincode || "",
    area: r.area || "",
    promoterPhone: r.promoter_phone || "",
    promoterEmail: r.promoter_email || "",
    completionDate: r.completion_date || "",
    totalUnits: r.total_units || "",
    developerId: intOrNull(r.developer_id),
    projectStatus: r.project_status || "",
    importBatchId: r.import_batch_id || "",
    updatedAt: r.updated_at || "",
  };
}

// ============================================================================
// Settings & Singletons
// ============================================================================

export function parseSettingsMap(
  settingRows: Record<string, string>[],
): Map<string, Record<string, string>> {
  const map = new Map<string, Record<string, string>>();
  for (const r of settingRows) {
    const key = (r.key || "").trim();
    if (key) map.set(key, r);
  }
  return map;
}

export async function getSettingJson<T>(key: string, fallback: T): Promise<T> {
  if (!sheetsConfigured()) return fallback;
  const rows = await getRows("Settings");
  const found = rows.find((r) => (r.key || "").trim() === key);
  if (!found || !found.value) return fallback;
  return parseJson<T>(found.value, fallback);
}

export async function setSettingJson(key: string, value: unknown): Promise<void> {
  await withSheetLock(`settings:${key}`, async () => {
    const serialized = JSON.stringify(value);
    const updatedAt = new Date().toISOString();
    const updated = await updateRowByKey("Settings", "key", key, {
      key,
      value: serialized,
      updated_at: updatedAt,
    });
    if (!updated) {
      await appendRow("Settings", {
        key,
        value: serialized,
        updated_at: updatedAt,
      });
    }
  });
}

export function extractWorkspaceSettings(
  settingsMap: Map<string, Record<string, string>>,
): SettingsRow {
  const def = defaultWorkspaceSettings();
  const row = settingsMap.get("workspace_settings");
  if (!row?.value) return def;
  return { ...def, ...parseJson<Partial<SettingsRow>>(row.value, {}) };
}

export function extractBusinessProfile(
  settingsMap: Map<string, Record<string, string>>,
): BusinessRow {
  const def = defaultBusinessProfile();
  const row = settingsMap.get("business_profile");
  if (!row?.value) return def;
  return { ...def, ...parseJson<Partial<BusinessRow>>(row.value, {}) };
}

export function extractPermissionsMatrix(
  settingsMap: Map<string, Record<string, string>>,
): PermissionRow[] {
  const row = settingsMap.get("permissions_matrix");
  const stored = row?.value ? parseJson<Partial<Permission>[]>(row.value, []) : [];
  return ROLES.map((role) => {
    if (role === "Admin") return adminPermission();
    const base = defaultPermission(role);
    const match = Array.isArray(stored)
      ? stored.find((p) => p?.role === role)
      : undefined;
    if (!match) return base;
    const merged: PermissionRow = { ...base };
    for (const k of PERMISSION_KEYS) {
      const key = k as keyof Omit<Permission, "role">;
      if (typeof match[key] === "boolean") {
        merged[key] = match[key];
      }
    }
    return merged;
  });
}

export function extractIntegrations(
  settingsMap: Map<string, Record<string, string>>,
): IntegrationRow[] {
  const defaults = defaultIntegrations();
  const row = settingsMap.get("integrations");
  const stored = row?.value
    ? parseJson<Partial<IntegrationRow>[]>(row.value, [])
    : [];
  if (!Array.isArray(stored) || stored.length === 0) return defaults;
  const bySource = new Map<string, IntegrationRow>();
  for (const d of defaults) bySource.set(d.source, d);
  for (const s of stored) {
    if (s?.source) {
      const prev = bySource.get(s.source);
      bySource.set(s.source, {
        source: s.source,
        status: s.status ?? prev?.status ?? "Not connected",
        detail: s.detail ?? prev?.detail ?? "",
        verifyToken: s.verifyToken ?? prev?.verifyToken ?? "",
        updatedAt: s.updatedAt ?? prev?.updatedAt ?? new Date().toISOString(),
      });
    }
  }
  return Array.from(bySource.values());
}

export function extractInvoiceSettings(
  settingsMap: Map<string, Record<string, string>>,
): InvoiceSettingsRow {
  const def = defaultInvoiceSettings();
  const row = settingsMap.get("invoice_settings");
  if (!row?.value) return def;
  return { ...def, ...parseJson<Partial<InvoiceSettingsRow>>(row.value, {}) };
}

export async function getSettings(): Promise<SettingsRow> {
  if (!sheetsConfigured()) return defaultWorkspaceSettings();
  const rows = await getRows("Settings");
  return extractWorkspaceSettings(parseSettingsMap(rows));
}

export async function saveSettings(
  patch: Partial<SettingsRow>,
): Promise<SettingsRow> {
  const current = await getSettings();
  const next = { ...current, ...patch, id: 1 };
  await setSettingJson("workspace_settings", next);
  return next;
}

export async function getBusinessProfile(): Promise<BusinessRow> {
  if (!sheetsConfigured()) return defaultBusinessProfile();
  const rows = await getRows("Settings");
  return extractBusinessProfile(parseSettingsMap(rows));
}

export async function saveBusinessProfile(
  patch: Partial<BusinessRow>,
): Promise<BusinessRow> {
  const current = await getBusinessProfile();
  const next: BusinessRow = {
    ...current,
    ...patch,
    id: 1,
    updatedAt: new Date().toISOString(),
  };
  await setSettingJson("business_profile", next);
  return next;
}

export async function getPermissionsMatrix(): Promise<PermissionRow[]> {
  if (!sheetsConfigured()) return defaultPermissionsMatrix();
  const rows = await getRows("Settings");
  return extractPermissionsMatrix(parseSettingsMap(rows));
}

export async function savePermissionRole(
  perm: PermissionRow,
): Promise<PermissionRow[]> {
  const matrix = await getPermissionsMatrix();
  const next = matrix.map((p) => (p.role === perm.role ? perm : p));
  if (!next.some((p) => p.role === perm.role)) next.push(perm);
  await setSettingJson("permissions_matrix", next);
  return next;
}

export async function getIntegrations(): Promise<IntegrationRow[]> {
  if (!sheetsConfigured()) return defaultIntegrations();
  const rows = await getRows("Settings");
  return extractIntegrations(parseSettingsMap(rows));
}

export async function upsertIntegration(
  source: string,
  status: string,
  detail: string,
  verifyToken?: string,
): Promise<IntegrationRow[]> {
  const list = await getIntegrations();
  const now = new Date().toISOString();
  const idx = list.findIndex((i) => i.source === source);
  const existing = idx >= 0 ? list[idx] : undefined;
  const item: IntegrationRow = {
    source,
    status,
    detail,
    verifyToken: verifyToken ?? existing?.verifyToken ?? "",
    updatedAt: now,
  };
  if (idx >= 0) list[idx] = item;
  else list.push(item);
  await setSettingJson("integrations", list);
  return list;
}

export async function getInvoiceSettingsFromSheet(): Promise<InvoiceSettingsRow> {
  if (!sheetsConfigured()) return defaultInvoiceSettings();
  const rows = await getRows("Settings");
  return extractInvoiceSettings(parseSettingsMap(rows));
}

export async function saveInvoiceSettingsToSheet(
  patch: Partial<InvoiceSettingsRow>,
): Promise<InvoiceSettingsRow> {
  const current = await getInvoiceSettingsFromSheet();
  const next: InvoiceSettingsRow = {
    ...current,
    ...patch,
    id: 1,
    updatedAt: new Date().toISOString(),
  };
  await setSettingJson("invoice_settings", next);
  return next;
}

export async function getPartnerProfiles(): Promise<PartnerProfileRow[]> {
  return getSettingJson<PartnerProfileRow[]>("partner_profiles", []);
}

export async function upsertPartnerProfile(
  memberId: number,
  data: Omit<PartnerProfileRow, "id" | "memberId" | "updatedAt">,
): Promise<PartnerProfileRow> {
  const list = await getPartnerProfiles();
  const idx = list.findIndex((p) => p.memberId === memberId);
  const id =
    idx >= 0
      ? list[idx].id
      : Math.max(0, ...list.map((p) => p.id || 0)) + 1;
  const saved: PartnerProfileRow = {
    ...data,
    id,
    memberId,
    updatedAt: new Date().toISOString(),
  };
  if (idx >= 0) list[idx] = saved;
  else list.push(saved);
  await setSettingJson("partner_profiles", list);
  return saved;
}

export async function getFinanceEvents(): Promise<FinanceEventRow[]> {
  return getSettingJson<FinanceEventRow[]>("finance_events", []);
}

export async function addFinanceEvent(event: {
  clientId: number | null;
  actorId: number | null;
  actorName: string;
  kind: string;
  body: string;
}): Promise<FinanceEventRow> {
  const list = await getFinanceEvents();
  const id = Math.max(0, ...list.map((e) => e.id || 0)) + 1;
  const created: FinanceEventRow = {
    id,
    clientId: event.clientId,
    actorId: event.actorId,
    actorName: event.actorName,
    kind: event.kind,
    body: event.body,
    createdAt: new Date().toISOString(),
  };
  // Keep latest 180 events so JSON cell stays compact
  const next = [created, ...list].slice(0, 180);
  await setSettingJson("finance_events", next);
  return created;
}

export async function deleteFinanceEventsByClientId(
  clientId: number,
): Promise<void> {
  const list = await getFinanceEvents();
  const filtered = list.filter((e) => e.clientId !== clientId);
  if (filtered.length !== list.length) {
    await setSettingJson("finance_events", filtered);
  }
}

export async function getWorksheets(): Promise<WorksheetRow[]> {
  return getSettingJson<WorksheetRow[]>("worksheets", []);
}

export async function upsertWorksheet(
  workDate: string,
  summary: string,
  createdById: number | null,
): Promise<WorksheetRow> {
  const list = await getWorksheets();
  const idx = list.findIndex((w) => w.workDate === workDate);
  const id =
    idx >= 0
      ? list[idx].id
      : Math.max(0, ...list.map((w) => w.id || 0)) + 1;
  const saved: WorksheetRow = {
    id,
    workDate,
    summary,
    createdById,
    createdAt: idx >= 0 ? list[idx].createdAt : new Date().toISOString(),
  };
  if (idx >= 0) list[idx] = saved;
  else list.unshift(saved);
  await setSettingJson("worksheets", list.slice(0, 30));
  return saved;
}

export async function getWorksheetDeliveries(): Promise<
  WorksheetDeliveryRow[]
> {
  return getSettingJson<WorksheetDeliveryRow[]>("worksheet_deliveries", []);
}

export async function upsertWorksheetDelivery(
  worksheetId: number,
  memberId: number,
  status: string,
  body: string,
): Promise<WorksheetDeliveryRow> {
  const list = await getWorksheetDeliveries();
  const idx = list.findIndex(
    (d) => d.worksheetId === worksheetId && d.memberId === memberId,
  );
  const id =
    idx >= 0
      ? list[idx].id
      : Math.max(0, ...list.map((d) => d.id || 0)) + 1;
  const saved: WorksheetDeliveryRow = {
    id,
    worksheetId,
    memberId,
    status,
    body,
    createdAt: new Date().toISOString(),
  };
  if (idx >= 0) list[idx] = saved;
  else list.unshift(saved);
  await setSettingJson("worksheet_deliveries", list.slice(0, 120));
  return saved;
}

// ============================================================================
// Bootstrap: first administrator & default settings
// ============================================================================

/** First administrator, taken from the environment. Nothing is built into the code. */
function bootstrapAdminConfig() {
  const username = (process.env.CRM_ADMIN_USERNAME || "").trim();
  const password = process.env.CRM_ADMIN_PASSWORD || "";
  if (!/^[a-zA-Z0-9._-]{3,50}$/.test(username) || password.length < 10) return null;
  return { username, password };
}

export function needsAdminBootstrap(memberRows: Record<string, string>[]): boolean {
  return (
    !!bootstrapAdminConfig() &&
    !memberRows.some((r) => r.role === "Admin" && boolVal(r.active, true))
  );
}

/** Creates the first administrator only when the workspace has no active one. */
export async function ensureBootstrapAdmin(
  existingRows?: Record<string, string>[],
): Promise<void> {
  if (!sheetsConfigured()) return;
  if (existingRows && !needsAdminBootstrap(existingRows)) return;
  const config = bootstrapAdminConfig();
  if (!config) return;

  await withSheetLock("ensureBootstrapAdmin", async () => {
    await ensureSheetTabs();
    const rows = await getRows("Members");
    if (!needsAdminBootstrap(rows)) return;
    const username = config.username.toLowerCase();
    // Never take over an existing account that happens to share the username.
    if (rows.some((r) => (r.username || "").trim().toLowerCase() === username)) return;
    await appendRow("Members", {
      id: nextNumericId(rows),
      name: config.username,
      username: config.username,
      email: "",
      role: "Admin",
      active: "true",
      service_areas: "",
      whatsapp_number: "",
      password_hash: await hashPassword(config.password),
      title: "Workspace administrator",
      phone: "",
      color: "sage",
      monthly_target: "0",
      worksheet_opt_in: "false",
      created_at: new Date().toISOString(),
    });
  });
}

const REQUIRED_SETTING_KEYS = [
  "workspace_settings",
  "business_profile",
  "permissions_matrix",
  "invoice_settings",
  "integrations",
] as const;

export function needsDefaultSettings(
  settingRows: Record<string, string>[],
  lenderRows?: Record<string, string>[],
): boolean {
  const map = parseSettingsMap(settingRows);
  for (const key of REQUIRED_SETTING_KEYS) {
    if (!map.has(key) || !map.get(key)?.value) return true;
  }
  if (lenderRows && lenderRows.length === 0 && !map.has("lenders_seeded")) {
    return true;
  }
  return false;
}

export async function ensureDefaultSettings(
  existingSettingRows?: Record<string, string>[],
  existingLenderRows?: Record<string, string>[],
): Promise<void> {
  if (!sheetsConfigured()) return;
  if (
    existingSettingRows &&
    !needsDefaultSettings(existingSettingRows, existingLenderRows)
  ) {
    return;
  }

  await withSheetLock("ensureDefaultSettings", async () => {
    await ensureSheetTabs();
    const settingRows = await getRows("Settings");
    const map = parseSettingsMap(settingRows);
    const now = new Date().toISOString();
    const toAppend: Record<string, unknown>[] = [];

    const defaults: [string, unknown][] = [
      ["workspace_settings", defaultWorkspaceSettings()],
      ["business_profile", defaultBusinessProfile()],
      ["permissions_matrix", defaultPermissionsMatrix()],
      ["invoice_settings", defaultInvoiceSettings()],
      ["integrations", defaultIntegrations()],
    ];

    for (const [key, val] of defaults) {
      const existing = map.get(key);
      if (!existing) {
        toAppend.push({
          key,
          value: JSON.stringify(val),
          updated_at: now,
        });
      } else if (!existing.value) {
        await updateRowByKey("Settings", "key", key, {
          value: JSON.stringify(val),
          updated_at: now,
        });
      }
    }

    if (!map.has("lenders_seeded")) {
      const lenderRows = existingLenderRows ?? (await getRows("Lenders"));
      if (lenderRows.length === 0) {
        let nextId = 1;
        await appendRows(
          "Lenders",
          DEFAULT_LENDERS_SEED.map((l) =>
            lenderToSheetRecord({
              ...l,
              id: nextId++,
              reviewedAt: now,
              updatedAt: now,
            }),
          ),
        );
      }
      toAppend.push({
        key: "lenders_seeded",
        value: "true",
        updated_at: now,
      });
    }

    if (toAppend.length > 0) {
      await appendRows("Settings", toAppend);
    }
  });
}

// ============================================================================
// Members CRUD
// ============================================================================

export async function listMembersRaw(): Promise<MemberRow[]> {
  if (!sheetsConfigured()) return [];
  const rows = await getRows("Members");
  return rows.map((r, i) => rowToMember(r, i)).sort((a, b) => a.id - b.id);
}

export async function listMembers(): Promise<MemberRow[]> {
  const rows = await listMembersRaw();
  return rows.map(maskMember);
}

export async function findMemberById(id: number): Promise<MemberRow | null> {
  const rows = await listMembersRaw();
  return rows.find((m) => m.id === id) ?? null;
}

export async function findMemberByLogin(
  identifier: string,
): Promise<MemberRow | null> {
  const norm = identifier.trim().toLowerCase();
  if (!norm) return null;
  const rows = await listMembersRaw();
  return (
    rows.find(
      (m) =>
        (m.username && m.username.toLowerCase() === norm) ||
        (m.email && m.email.toLowerCase() === norm),
    ) ?? null
  );
}

export async function createMember(
  input: Omit<MemberRow, "id" | "createdAt"> & { createdAt?: string | null },
): Promise<MemberRow> {
  return withSheetLock("tab:Members", async () => {
    const rows = await getRows("Members");
    const id = nextNumericId(rows);
    const createdAt = input.createdAt ?? new Date().toISOString();
    const record: MemberRow = { ...input, id, createdAt };
    await appendRow("Members", memberToSheetRecord(record));
    return record;
  });
}

export async function updateMember(
  id: number,
  patch: Partial<MemberRow>,
): Promise<MemberRow | null> {
  return withSheetLock("tab:Members", async () => {
    const updated = await updateRowById(
      "Members",
      String(id),
      memberToSheetRecord(patch),
    );
    return updated ? rowToMember(updated) : null;
  });
}

export async function deleteMember(id: number): Promise<boolean> {
  return withSheetLock("tab:Members", async () => {
    return deleteRowById("Members", String(id));
  });
}

// ============================================================================
// Clients CRUD
// ============================================================================

export async function listClients(): Promise<ClientRow[]> {
  if (!sheetsConfigured()) return [];
  const rows = await getRows("Clients");
  return rows
    .map((r, i) => rowToClient(r, i))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function findClientById(id: number): Promise<ClientRow | null> {
  const rows = await listClients();
  return rows.find((c) => c.id === id) ?? null;
}

export async function findClientByPhoneOrEmail(
  phone: string,
  email: string,
): Promise<ClientRow | null> {
  const normPhone = phone.replace(/[^+\d]/g, "");
  const normEmail = email.trim().toLowerCase();
  if (!normPhone && !normEmail) return null;
  const rows = await listClients();
  if (normPhone) {
    const byPhone = rows.find((c) => samePhone(c.phone, normPhone));
    if (byPhone) return byPhone;
  }
  if (normEmail) {
    const byEmail = rows.find((c) => c.email.toLowerCase() === normEmail);
    if (byEmail) return byEmail;
  }
  return null;
}

export async function createClient(
  input: Omit<ClientRow, "id" | "createdAt" | "updatedAt"> & {
    createdAt?: string;
    updatedAt?: string;
  },
): Promise<ClientRow> {
  return withSheetLock("tab:Clients", async () => {
    const rows = await getRows("Clients");
    const id = nextNumericId(rows);
    const now = new Date().toISOString();
    const record: ClientRow = {
      ...input,
      id,
      createdAt: input.createdAt ?? now,
      updatedAt: input.updatedAt ?? now,
    };
    await appendRow("Clients", clientToSheetRecord(record));
    return record;
  });
}

export async function updateClient(
  id: number,
  patch: Partial<ClientRow>,
): Promise<ClientRow | null> {
  return withSheetLock("tab:Clients", async () => {
    const updated = await updateRowById(
      "Clients",
      String(id),
      clientToSheetRecord({
        ...patch,
        updatedAt: patch.updatedAt ?? new Date().toISOString(),
      }),
    );
    return updated ? rowToClient(updated) : null;
  });
}

export async function deleteClient(id: number): Promise<boolean> {
  const deleted = await withSheetLock("tab:Clients", async () => {
    return deleteRowById("Clients", String(id));
  });
  await deleteUnitInterestsByClientId(id);
  return deleted;
}

// ============================================================================
// Leads CRUD
// ============================================================================

export async function listLeads(fallbackMemberId = 1): Promise<LeadRow[]> {
  if (!sheetsConfigured()) return [];
  const rows = await getRows("Leads");
  return rows
    .map((r, i) => rowToLead(r, i, fallbackMemberId))
    .sort(
      (a, b) =>
        b.createdAt.localeCompare(a.createdAt) || b.id - a.id,
    );
}

export async function findLeadById(id: number): Promise<LeadRow | null> {
  const rows = await listLeads();
  return rows.find((l) => l.id === id) ?? null;
}

export async function findLeadByExternalId(
  externalId: string,
): Promise<LeadRow | null> {
  const key = externalId.trim();
  if (!key) return null;
  const rows = await listLeads();
  return rows.find((l) => l.externalId === key) ?? null;
}

export async function createLead(
  input: Omit<LeadRow, "id" | "createdAt"> & { createdAt?: string },
): Promise<LeadRow> {
  return withSheetLock("tab:Leads", async () => {
    const rows = await getRows("Leads");
    if (input.externalId) {
      const existing = rows.find(
        (r) => (r.external_id || "").trim() === input.externalId!.trim(),
      );
      if (existing) return rowToLead(existing);
    }
    const id = nextNumericId(rows);
    const record: LeadRow = {
      ...input,
      id,
      createdAt: input.createdAt ?? new Date().toISOString(),
    };
    await appendRow("Leads", leadToSheetRecord(record));
    return record;
  });
}

export async function createLeadIfNew(
  input: Omit<LeadRow, "id" | "createdAt"> & { createdAt?: string },
): Promise<LeadRow | null> {
  return withSheetLock("tab:Leads", async () => {
    const rows = await getRows("Leads");
    if (input.externalId) {
      const existing = rows.find(
        (r) => (r.external_id || "").trim() === input.externalId!.trim(),
      );
      if (existing) return null;
    }
    const id = nextNumericId(rows);
    const record: LeadRow = {
      ...input,
      id,
      createdAt: input.createdAt ?? new Date().toISOString(),
    };
    await appendRow("Leads", leadToSheetRecord(record));
    return record;
  });
}

export async function updateLead(
  id: number,
  patch: Partial<LeadRow>,
): Promise<LeadRow | null> {
  return withSheetLock("tab:Leads", async () => {
    const updated = await updateRowById(
      "Leads",
      String(id),
      leadToSheetRecord(patch),
    );
    return updated ? rowToLead(updated) : null;
  });
}

export async function deleteLead(id: number): Promise<boolean> {
  const deleted = await withSheetLock("tab:Leads", async () => {
    return deleteRowById("Leads", String(id));
  });
  await deleteUnitInterestsByLeadId(id);
  return deleted;
}

// ============================================================================
// Properties CRUD
// ============================================================================

export async function listProperties(): Promise<PropertyRow[]> {
  if (!sheetsConfigured()) return [];
  const rows = await getRows("Properties");
  return rows.map((r, i) => rowToProperty(r, i)).sort((a, b) => a.id - b.id);
}

export async function findPropertyById(
  id: number,
): Promise<PropertyRow | null> {
  const rows = await listProperties();
  return rows.find((p) => p.id === id) ?? null;
}

export async function createProperty(
  input: Omit<PropertyRow, "id">,
): Promise<PropertyRow> {
  return withSheetLock("tab:Properties", async () => {
    const rows = await getRows("Properties");
    const id = nextNumericId(rows);
    const record: PropertyRow = { ...input, id };
    await appendRow("Properties", {
      ...propertyToSheetRecord(record),
      created_at: new Date().toISOString(),
    });
    return record;
  });
}

export async function updateProperty(
  id: number,
  patch: Partial<PropertyRow>,
): Promise<PropertyRow | null> {
  return withSheetLock("tab:Properties", async () => {
    const updated = await updateRowById(
      "Properties",
      String(id),
      propertyToSheetRecord(patch),
    );
    return updated ? rowToProperty(updated) : null;
  });
}

export async function deleteProperty(id: number): Promise<boolean> {
  return withSheetLock("tab:Properties", async () => {
    return deleteRowById("Properties", String(id));
  });
}

// ============================================================================
// Visits CRUD
// ============================================================================

export async function listVisits(): Promise<VisitRow[]> {
  if (!sheetsConfigured()) return [];
  const rows = await getRows("Visits");
  return rows
    .map((r, i) => rowToVisit(r, i))
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
}

export async function findVisitById(id: number): Promise<VisitRow | null> {
  const rows = await listVisits();
  return rows.find((v) => v.id === id) ?? null;
}

export async function createVisit(
  input: Omit<VisitRow, "id"> & { clientId?: number | null; memberId?: number | null },
): Promise<VisitRow> {
  return withSheetLock("tab:Visits", async () => {
    const rows = await getRows("Visits");
    const id = nextNumericId(rows);
    const record: VisitRow = {
      id,
      leadId: input.leadId,
      propertyId: input.propertyId,
      scheduledAt: input.scheduledAt,
      status: input.status,
      note: input.note,
    };
    await appendRow("Visits", {
      id,
      client_id: input.clientId ?? "",
      property_id: input.propertyId,
      member_id: input.memberId ?? "",
      visit_date: input.scheduledAt,
      status: input.status,
      notes: input.note,
      created_at: new Date().toISOString(),
      lead_id: input.leadId,
    });
    return record;
  });
}

export async function updateVisit(
  id: number,
  patch: Partial<VisitRow>,
): Promise<VisitRow | null> {
  return withSheetLock("tab:Visits", async () => {
    const updates: Record<string, unknown> = {};
    if (patch.leadId !== undefined) updates.lead_id = patch.leadId;
    if (patch.propertyId !== undefined) updates.property_id = patch.propertyId;
    if (patch.scheduledAt !== undefined) updates.visit_date = patch.scheduledAt;
    if (patch.status !== undefined) updates.status = patch.status;
    if (patch.note !== undefined) updates.notes = patch.note;
    const updated = await updateRowById("Visits", String(id), updates);
    return updated ? rowToVisit(updated) : null;
  });
}

export async function deleteVisit(id: number): Promise<boolean> {
  return withSheetLock("tab:Visits", async () => {
    return deleteRowById("Visits", String(id));
  });
}

export async function deleteVisitsByLeadId(leadId: number): Promise<number> {
  return withSheetLock("tab:Visits", async () => {
    return deleteRowsWhere(
      "Visits",
      (r) => numVal(r.lead_id, 0) === leadId,
    );
  });
}

// ============================================================================
// Activities & StageChanges & Audit
// ============================================================================

export async function listActivities(): Promise<ActivityRow[]> {
  if (!sheetsConfigured()) return [];
  const rows = await getRows("Activities");
  return rows
    .map((r, i) => rowToActivity(r, i))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function createActivity(
  input: Omit<ActivityRow, "id" | "createdAt"> & {
    createdAt?: string;
    clientId?: number | null;
    memberId?: number | null;
  },
): Promise<ActivityRow> {
  return withSheetLock("tab:Activities", async () => {
    const rows = await getRows("Activities");
    if (input.externalId) {
      const existing = rows.find(
        (r) => (r.external_id || "").trim() === input.externalId!.trim(),
      );
      if (existing) return rowToActivity(existing);
    }
    const id = nextNumericId(rows);
    const createdAt = input.createdAt ?? new Date().toISOString();
    const record: ActivityRow = {
      id,
      leadId: input.leadId,
      kind: input.kind,
      body: input.body,
      status: input.status,
      externalId: input.externalId,
      createdAt,
    };
    await appendRow("Activities", {
      id,
      client_id: input.clientId ?? "",
      lead_id: input.leadId,
      member_id: input.memberId ?? "",
      type: input.kind,
      summary: input.body,
      created_at: createdAt,
      status: input.status,
      external_id: input.externalId ?? "",
    });
    return record;
  });
}

export async function createActivityIfNew(
  input: Omit<ActivityRow, "id" | "createdAt"> & {
    createdAt?: string;
    clientId?: number | null;
    memberId?: number | null;
  },
): Promise<ActivityRow | null> {
  return withSheetLock("tab:Activities", async () => {
    const rows = await getRows("Activities");
    if (input.externalId) {
      const existing = rows.find(
        (r) => (r.external_id || "").trim() === input.externalId!.trim(),
      );
      if (existing) return null;
    }
    const id = nextNumericId(rows);
    const createdAt = input.createdAt ?? new Date().toISOString();
    const record: ActivityRow = {
      id,
      leadId: input.leadId,
      kind: input.kind,
      body: input.body,
      status: input.status,
      externalId: input.externalId,
      createdAt,
    };
    await appendRow("Activities", {
      id,
      client_id: input.clientId ?? "",
      lead_id: input.leadId,
      member_id: input.memberId ?? "",
      type: input.kind,
      summary: input.body,
      created_at: createdAt,
      status: input.status,
      external_id: input.externalId ?? "",
    });
    return record;
  });
}

export async function deleteActivitiesByLeadId(leadId: number): Promise<number> {
  return withSheetLock("tab:Activities", async () => {
    return deleteRowsWhere(
      "Activities",
      (r) => numVal(r.lead_id, 0) === leadId,
    );
  });
}

export async function listStageChanges(): Promise<StageChangeRow[]> {
  if (!sheetsConfigured()) return [];
  const rows = await getRows("StageChanges");
  return rows
    .map((r, i) => rowToStageChange(r, i))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function createStageChange(
  input: Omit<StageChangeRow, "id" | "createdAt"> & { createdAt?: string },
): Promise<StageChangeRow> {
  return withSheetLock("tab:StageChanges", async () => {
    const rows = await getRows("StageChanges");
    const id = nextNumericId(rows);
    const createdAt = input.createdAt ?? new Date().toISOString();
    const record: StageChangeRow = { ...input, id, createdAt };
    await appendRow("StageChanges", {
      id,
      lead_id: input.leadId,
      from_stage: input.fromStage,
      to_stage: input.toStage,
      reason: input.reason,
      actor_id: input.actorId ?? "",
      created_at: createdAt,
      note: input.note ?? "",
      next_followup_at: input.nextFollowupAt ?? "",
      property_id: input.propertyId ?? "",
      unit_id: input.unitId ?? "",
      checklist_json: input.checklistJson ?? "",
      duration_hours:
        input.durationHours !== undefined && input.durationHours !== null
          ? String(input.durationHours)
          : "",
    });
    return record;
  });
}

export async function deleteStageChangesByLeadId(
  leadId: number,
): Promise<number> {
  return withSheetLock("tab:StageChanges", async () => {
    return deleteRowsWhere(
      "StageChanges",
      (r) => numVal(r.lead_id, 0) === leadId,
    );
  });
}

export async function listAudit(limit = 120): Promise<AuditRow[]> {
  if (!sheetsConfigured()) return [];
  const rows = await getRows("Audit");
  return rows
    .map((r, i) => rowToAudit(r, i))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, limit);
}

export async function addAudit(
  actorId: number | null,
  actorName: string,
  action: string,
  detail: string,
): Promise<AuditRow> {
  return withSheetLock("tab:Audit", async () => {
    const rows = await getRows("Audit");
    const id = nextNumericId(rows);
    const createdAt = new Date().toISOString();
    const record: AuditRow = {
      id,
      actorId,
      actorName,
      action,
      detail,
      createdAt,
    };
    await appendRow("Audit", {
      id,
      actor_id: actorId ?? "",
      actor_name: actorName,
      action,
      detail,
      created_at: createdAt,
    });
    return record;
  });
}

// ============================================================================
// Tasks & DealTasks CRUD
// ============================================================================

export async function listTasks(): Promise<TaskRow[]> {
  if (!sheetsConfigured()) return [];
  const rows = await getRows("Tasks");
  return rows
    .map((r, i) => rowToTask(r, i))
    .sort((a, b) => (a.dueAt || "").localeCompare(b.dueAt || ""));
}

export async function findTaskById(id: number): Promise<TaskRow | null> {
  const rows = await listTasks();
  return rows.find((t) => t.id === id) ?? null;
}

export async function createTask(
  input: Omit<TaskRow, "id" | "createdAt"> & { createdAt?: string },
): Promise<TaskRow> {
  return withSheetLock("tab:Tasks", async () => {
    const rows = await getRows("Tasks");
    const id = nextNumericId(rows);
    const createdAt = input.createdAt ?? new Date().toISOString();
    const record: TaskRow = { ...input, id, createdAt };
    await appendRow("Tasks", {
      id,
      title: record.title,
      client_id: record.clientId ?? "",
      assigned_to: record.assigneeId ?? "",
      due_date: record.dueAt ?? "",
      status: record.status,
      priority: record.priority,
      code: record.code,
      category: record.category,
      related_type: record.relatedType,
      note: record.note,
      completed_at: record.completedAt ?? "",
      created_by_id: record.createdById ?? "",
      created_at: createdAt,
      related_id: record.relatedId ?? "",
    });
    return record;
  });
}

export async function updateTask(
  id: number,
  patch: Partial<TaskRow>,
): Promise<TaskRow | null> {
  return withSheetLock("tab:Tasks", async () => {
    const updates: Record<string, unknown> = {};
    if (patch.title !== undefined) updates.title = patch.title;
    if (patch.clientId !== undefined) updates.client_id = patch.clientId ?? "";
    if (patch.assigneeId !== undefined) updates.assigned_to = patch.assigneeId ?? "";
    if (patch.dueAt !== undefined) updates.due_date = patch.dueAt ?? "";
    if (patch.status !== undefined) updates.status = patch.status;
    if (patch.priority !== undefined) updates.priority = patch.priority;
    if (patch.code !== undefined) updates.code = patch.code;
    if (patch.category !== undefined) updates.category = patch.category;
    if (patch.relatedType !== undefined) updates.related_type = patch.relatedType;
    if (patch.note !== undefined) updates.note = patch.note;
    if (patch.completedAt !== undefined) updates.completed_at = patch.completedAt ?? "";
    if (patch.relatedId !== undefined) updates.related_id = patch.relatedId ?? "";
    const updated = await updateRowById("Tasks", String(id), updates);
    return updated ? rowToTask(updated) : null;
  });
}

export async function deleteTask(id: number): Promise<boolean> {
  return withSheetLock("tab:Tasks", async () => {
    return deleteRowById("Tasks", String(id));
  });
}

export async function listDealTasks(): Promise<DealTaskRow[]> {
  if (!sheetsConfigured()) return [];
  const rows = await getRows("DealTasks");
  return rows
    .map((r, i) => rowToDealTask(r, i))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function findDealTaskById(
  id: number,
): Promise<DealTaskRow | null> {
  const rows = await listDealTasks();
  return rows.find((d) => d.id === id) ?? null;
}

export async function findDealTaskByLeadId(
  leadId: number,
): Promise<DealTaskRow | null> {
  const rows = await listDealTasks();
  return rows.find((d) => d.leadId === leadId) ?? null;
}

export async function createDealTask(
  input: Omit<DealTaskRow, "id" | "createdAt" | "updatedAt"> & {
    createdAt?: string;
    updatedAt?: string;
  },
): Promise<DealTaskRow> {
  return withSheetLock("tab:DealTasks", async () => {
    const rows = await getRows("DealTasks");
    const existing = rows.find((r) => numVal(r.lead_id, 0) === input.leadId);
    if (existing) return rowToDealTask(existing);
    const id = nextNumericId(rows);
    const now = new Date().toISOString();
    const record: DealTaskRow = {
      ...input,
      id,
      createdAt: input.createdAt ?? now,
      updatedAt: input.updatedAt ?? now,
    };
    await appendRow("DealTasks", {
      id,
      code: record.code,
      lead_id: record.leadId,
      client_id: record.clientId ?? "",
      assignee_id: record.assigneeId ?? "",
      stage: record.stage,
      title: record.title,
      status: record.status,
      priority: record.priority,
      due_at: record.dueAt ?? "",
      note: record.note,
      created_by_id: record.createdById ?? "",
      created_at: record.createdAt,
      updated_at: record.updatedAt,
    });
    return record;
  });
}

export async function updateDealTask(
  id: number,
  patch: Partial<DealTaskRow>,
): Promise<DealTaskRow | null> {
  return withSheetLock("tab:DealTasks", async () => {
    const updates: Record<string, unknown> = {
      updated_at: patch.updatedAt ?? new Date().toISOString(),
    };
    if (patch.clientId !== undefined) updates.client_id = patch.clientId ?? "";
    if (patch.assigneeId !== undefined) updates.assignee_id = patch.assigneeId ?? "";
    if (patch.stage !== undefined) updates.stage = patch.stage;
    if (patch.title !== undefined) updates.title = patch.title;
    if (patch.status !== undefined) updates.status = patch.status;
    if (patch.priority !== undefined) updates.priority = patch.priority;
    if (patch.dueAt !== undefined) updates.due_at = patch.dueAt ?? "";
    if (patch.note !== undefined) updates.note = patch.note;
    const updated = await updateRowById("DealTasks", String(id), updates);
    return updated ? rowToDealTask(updated) : null;
  });
}

export async function deleteDealTasksByLeadId(leadId: number): Promise<number> {
  return withSheetLock("tab:DealTasks", async () => {
    return deleteRowsWhere(
      "DealTasks",
      (r) => numVal(r.lead_id, 0) === leadId,
    );
  });
}

// ============================================================================
// Quotations & Invoices & Receipts CRUD
// ============================================================================

function quotationToSheetRecord(
  q: Partial<QuotationRow> & { id?: number },
  items?: QuotationItemRow[],
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (q.id !== undefined) out.id = q.id;
  if (q.clientId !== undefined) out.client_id = q.clientId;
  if (q.propertyId !== undefined) out.property_id = q.propertyId ?? "";
  if (q.grandTotal !== undefined) out.total_amount = String(q.grandTotal);
  if (q.taxTotal !== undefined) out.gst = String(q.taxTotal);
  if (q.status !== undefined) out.status = q.status;
  if (q.createdAt !== undefined) out.created_at = q.createdAt;
  if (q.reference !== undefined) out.reference = q.reference;
  if (q.lenderId !== undefined) out.lender_id = q.lenderId ?? "";
  if (q.vertical !== undefined) out.vertical = q.vertical;
  if (q.propertyValue !== undefined) out.property_value = String(q.propertyValue);
  if (q.loanAmount !== undefined) out.loan_amount = String(q.loanAmount);
  if (q.subtotal !== undefined) out.subtotal = String(q.subtotal);
  if (q.cashRequirement !== undefined) out.cash_requirement = String(q.cashRequirement);
  if (q.invoiceNumber !== undefined) out.invoice_number = q.invoiceNumber;
  if (q.invoiceId !== undefined) out.invoice_id = q.invoiceId ?? "";
  if (q.commissionInvoiceId !== undefined) {
    out.commission_invoice_id = q.commissionInvoiceId ?? "";
  }
  if (q.validUntil !== undefined) out.valid_until = q.validUntil ?? "";
  if (q.note !== undefined) out.note = q.note;
  if (q.createdById !== undefined) out.created_by_id = q.createdById ?? "";
  if (q.updatedAt !== undefined) out.updated_at = q.updatedAt;
  if (q.unitId !== undefined) out.unit_id = q.unitId ?? "";
  if (q.basePrice !== undefined) out.base_price = String(q.basePrice);
  if (items !== undefined) out.items_json = JSON.stringify(items);
  return out;
}

export async function listQuotations(): Promise<{
  quotations: QuotationRow[];
  quotationItems: QuotationItemRow[];
}> {
  if (!sheetsConfigured()) return { quotations: [], quotationItems: [] };
  const rows = await getRows("Quotations");
  const quotations: QuotationRow[] = [];
  const quotationItems: QuotationItemRow[] = [];
  rows.forEach((r, i) => {
    const parsed = rowToQuotation(r, i);
    quotations.push(parsed.quotation);
    quotationItems.push(...parsed.items);
  });
  quotations.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  quotationItems.sort((a, b) => a.sortOrder - b.sortOrder);
  return { quotations, quotationItems };
}

export async function findQuotationById(id: number): Promise<{
  quotation: QuotationRow;
  items: QuotationItemRow[];
} | null> {
  const { quotations, quotationItems } = await listQuotations();
  const quotation = quotations.find((q) => q.id === id);
  if (!quotation) return null;
  return {
    quotation,
    items: quotationItems.filter((i) => i.quotationId === id),
  };
}

export async function createQuotation(
  input: Omit<QuotationRow, "id" | "createdAt" | "updatedAt"> & {
    createdAt?: string;
    updatedAt?: string;
  },
  items: Omit<QuotationItemRow, "id" | "quotationId">[],
): Promise<{ quotation: QuotationRow; items: QuotationItemRow[] }> {
  return withSheetLock("tab:Quotations", async () => {
    const rows = await getRows("Quotations");
    const id = nextNumericId(rows);
    const now = new Date().toISOString();
    const quotation: QuotationRow = {
      ...input,
      id,
      createdAt: input.createdAt ?? now,
      updatedAt: input.updatedAt ?? now,
    };
    const fullItems: QuotationItemRow[] = items.map((item, idx) => ({
      ...item,
      id: id * 1000 + idx + 1,
      quotationId: id,
    }));
    await appendRow("Quotations", quotationToSheetRecord(quotation, fullItems));
    return { quotation, items: fullItems };
  });
}

export async function updateQuotation(
  id: number,
  patch: Partial<QuotationRow>,
  items?: QuotationItemRow[],
): Promise<QuotationRow | null> {
  return withSheetLock("tab:Quotations", async () => {
    const updated = await updateRowById(
      "Quotations",
      String(id),
      quotationToSheetRecord(
        { ...patch, updatedAt: patch.updatedAt ?? new Date().toISOString() },
        items,
      ),
    );
    return updated ? rowToQuotation(updated).quotation : null;
  });
}

export async function deleteQuotation(id: number): Promise<boolean> {
  return withSheetLock("tab:Quotations", async () => {
    return deleteRowById("Quotations", String(id));
  });
}

function invoiceToSheetRecord(
  inv: Partial<InvoiceRow> & { id?: number },
  items?: InvoiceItemRow[],
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (inv.id !== undefined) out.id = inv.id;
  if (inv.quotationId !== undefined) out.quotation_id = inv.quotationId ?? "";
  if (inv.number !== undefined) out.invoice_number = inv.number;
  if (inv.clientId !== undefined) out.client_id = inv.clientId ?? "";
  if (inv.total !== undefined) out.amount = String(inv.total);
  if (inv.status !== undefined) out.status = inv.status;
  if (inv.issueDate !== undefined) out.issued_at = inv.issueDate;
  if (inv.kind !== undefined) out.kind = inv.kind;
  if (inv.developerId !== undefined) out.developer_id = inv.developerId ?? "";
  if (inv.agreementId !== undefined) out.agreement_id = inv.agreementId ?? "";
  if (inv.billToName !== undefined) out.bill_to_name = inv.billToName;
  if (inv.billToAddress !== undefined) out.bill_to_address = inv.billToAddress;
  if (inv.billToGstin !== undefined) out.bill_to_gstin = inv.billToGstin;
  if (inv.billToEmail !== undefined) out.bill_to_email = inv.billToEmail;
  if (inv.dueDate !== undefined) out.due_date = inv.dueDate ?? "";
  if (inv.subtotal !== undefined) out.subtotal = String(inv.subtotal);
  if (inv.taxTotal !== undefined) out.tax_total = String(inv.taxTotal);
  if (inv.amountPaid !== undefined) out.amount_paid = String(inv.amountPaid);
  if (inv.notes !== undefined) out.notes = inv.notes;
  if (inv.template !== undefined) out.template = inv.template;
  if (inv.discount !== undefined) out.discount = String(inv.discount);
  if (inv.roundOff !== undefined) out.round_off = String(inv.roundOff);
  if (inv.poNumber !== undefined) out.po_number = inv.poNumber;
  if (inv.placeOfSupply !== undefined) out.place_of_supply = inv.placeOfSupply;
  if (inv.paymentTerms !== undefined) out.payment_terms = inv.paymentTerms;
  if (inv.bankDetails !== undefined) out.bank_details = inv.bankDetails;
  if (inv.customFields !== undefined) out.custom_fields = inv.customFields;
  if (inv.currency !== undefined) out.currency = inv.currency;
  if (inv.sentAt !== undefined) out.sent_at = inv.sentAt ?? "";
  if (inv.demo !== undefined) out.demo = String(inv.demo);
  if (inv.createdById !== undefined) out.created_by_id = inv.createdById ?? "";
  if (inv.updatedAt !== undefined) out.updated_at = inv.updatedAt;
  if (items !== undefined) out.items_json = JSON.stringify(items);
  return out;
}

export async function listInvoices(): Promise<{
  invoices: InvoiceRow[];
  invoiceItems: InvoiceItemRow[];
}> {
  if (!sheetsConfigured()) return { invoices: [], invoiceItems: [] };
  const rows = await getRows("Invoices");
  const invoices: InvoiceRow[] = [];
  const invoiceItems: InvoiceItemRow[] = [];
  rows.forEach((r, i) => {
    const parsed = rowToInvoice(r, i);
    invoices.push(parsed.invoice);
    invoiceItems.push(...parsed.items);
  });
  invoices.sort(
    (a, b) =>
      b.issueDate.localeCompare(a.issueDate) || b.id - a.id,
  );
  invoiceItems.sort((a, b) => a.sortOrder - b.sortOrder);
  return { invoices, invoiceItems };
}

export async function findInvoiceById(id: number): Promise<{
  invoice: InvoiceRow;
  items: InvoiceItemRow[];
} | null> {
  const { invoices, invoiceItems } = await listInvoices();
  const invoice = invoices.find((i) => i.id === id);
  if (!invoice) return null;
  return {
    invoice,
    items: invoiceItems.filter((i) => i.invoiceId === id),
  };
}

export async function findInvoiceByNumber(
  num: string,
): Promise<InvoiceRow | null> {
  const { invoices } = await listInvoices();
  return invoices.find((i) => i.number === num) ?? null;
}

export async function createInvoice(
  input: Omit<InvoiceRow, "id" | "createdAt" | "updatedAt"> & {
    createdAt?: string;
    updatedAt?: string;
  },
  items: Omit<InvoiceItemRow, "id" | "invoiceId">[],
): Promise<{ invoice: InvoiceRow; items: InvoiceItemRow[] }> {
  return withSheetLock("tab:Invoices", async () => {
    const rows = await getRows("Invoices");
    const id = nextNumericId(rows);
    const now = new Date().toISOString();
    const invoice: InvoiceRow = {
      ...input,
      id,
      createdAt: input.createdAt ?? now,
      updatedAt: input.updatedAt ?? now,
    };
    const fullItems: InvoiceItemRow[] = items.map((item, idx) => ({
      ...item,
      id: id * 1000 + idx + 1,
      invoiceId: id,
    }));
    await appendRow("Invoices", invoiceToSheetRecord(invoice, fullItems));
    return { invoice, items: fullItems };
  });
}

export async function updateInvoice(
  id: number,
  patch: Partial<InvoiceRow>,
  items?: InvoiceItemRow[],
): Promise<InvoiceRow | null> {
  return withSheetLock("tab:Invoices", async () => {
    const updated = await updateRowById(
      "Invoices",
      String(id),
      invoiceToSheetRecord(
        { ...patch, updatedAt: patch.updatedAt ?? new Date().toISOString() },
        items,
      ),
    );
    return updated ? rowToInvoice(updated).invoice : null;
  });
}

export async function deleteInvoice(id: number): Promise<boolean> {
  return withSheetLock("tab:Invoices", async () => {
    return deleteRowById("Invoices", String(id));
  });
}

export async function listReceipts(): Promise<ReceiptRow[]> {
  if (!sheetsConfigured()) return [];
  const rows = await getRows("Receipts");
  return rows
    .map((r, i) => rowToReceipt(r, i))
    .sort(
      (a, b) =>
        b.receivedAt.localeCompare(a.receivedAt) || b.id - a.id,
    );
}

export async function findReceiptById(id: number): Promise<ReceiptRow | null> {
  const rows = await listReceipts();
  return rows.find((r) => r.id === id) ?? null;
}

export async function listReceiptsByInvoiceId(
  invoiceId: number,
): Promise<ReceiptRow[]> {
  const rows = await listReceipts();
  return rows.filter((r) => r.invoiceId === invoiceId);
}

export async function createReceipt(
  input: Omit<ReceiptRow, "id" | "createdAt" | "updatedAt"> & {
    createdAt?: string;
    updatedAt?: string;
  },
): Promise<ReceiptRow> {
  return withSheetLock("tab:Receipts", async () => {
    const rows = await getRows("Receipts");
    const id = nextNumericId(rows);
    const now = new Date().toISOString();
    const record: ReceiptRow = {
      ...input,
      id,
      createdAt: input.createdAt ?? now,
      updatedAt: input.updatedAt ?? now,
    };
    await appendRow("Receipts", {
      id,
      number: record.number,
      invoice_id: record.invoiceId,
      amount: record.amount,
      tds_amount: record.tdsAmount,
      received_at: record.receivedAt,
      mode: record.mode,
      reference: record.reference,
      notes: record.notes,
      demo: String(record.demo),
      created_by_id: record.createdById ?? "",
      created_at: record.createdAt,
      updated_at: record.updatedAt,
    });
    return record;
  });
}

export async function deleteReceipt(id: number): Promise<boolean> {
  return withSheetLock("tab:Receipts", async () => {
    return deleteRowById("Receipts", String(id));
  });
}

// ============================================================================
// Developers & CommissionAgreements CRUD
// ============================================================================

function developerToSheetRecord(
  d: Partial<DeveloperRow> & { id?: number },
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (d.id !== undefined) out.id = d.id;
  if (d.name !== undefined) out.name = d.name;
  if (d.legalName !== undefined) out.legal_name = d.legalName;
  if (d.reraNumbers !== undefined) out.rera_numbers = d.reraNumbers;
  if (d.contactName !== undefined) out.contact_name = d.contactName;
  if (d.phone !== undefined) out.phone = d.phone;
  if (d.email !== undefined) out.email = d.email;
  if (d.website !== undefined) out.website = d.website;
  if (d.city !== undefined) out.city = d.city;
  if (d.color !== undefined) out.color = d.color;
  if (d.active !== undefined) out.active = String(d.active);
  if (d.gstin !== undefined) out.gstin = d.gstin;
  if (d.pan !== undefined) out.pan = d.pan;
  if (d.address !== undefined) out.address = d.address;
  if (d.billingEmail !== undefined) out.billing_email = d.billingEmail;
  if (d.notes !== undefined) out.notes = d.notes;
  if (d.partnerSince !== undefined) out.partner_since = d.partnerSince ?? "";
  if (d.createdAt !== undefined) out.created_at = d.createdAt;
  if (d.phones !== undefined) out.phones = d.phones;
  if (d.source !== undefined) out.source = d.source;
  if (d.lastImportedAt !== undefined) out.last_imported_at = d.lastImportedAt;
  if (d.district !== undefined) out.district = d.district;
  if (d.pincode !== undefined) out.pincode = d.pincode;
  if (d.dataSource !== undefined) out.data_source = d.dataSource;
  if (d.updatedAt !== undefined) out.updated_at = d.updatedAt;
  return out;
}

export async function listDevelopers(): Promise<DeveloperRow[]> {
  if (!sheetsConfigured()) return [];
  const rows = await getRows("Developers");
  return rows.map((r, i) => rowToDeveloper(r, i)).sort((a, b) => a.id - b.id);
}

export async function findDeveloperById(
  id: number,
): Promise<DeveloperRow | null> {
  const rows = await listDevelopers();
  return rows.find((d) => d.id === id) ?? null;
}

export async function createDeveloper(
  input: Omit<DeveloperRow, "id" | "createdAt"> & { createdAt?: string },
): Promise<DeveloperRow> {
  return withSheetLock("tab:Developers", async () => {
    const rows = await getRows("Developers");
    const id = nextNumericId(rows);
    const createdAt = input.createdAt ?? new Date().toISOString();
    const record: DeveloperRow = {
      ...input,
      id,
      createdAt,
      updatedAt: input.updatedAt ?? createdAt,
    };
    await appendRow("Developers", developerToSheetRecord(record));
    return record;
  });
}

export async function updateDeveloper(
  id: number,
  patch: Partial<DeveloperRow>,
): Promise<DeveloperRow | null> {
  return withSheetLock("tab:Developers", async () => {
    const updated = await updateRowById(
      "Developers",
      String(id),
      developerToSheetRecord({
        ...patch,
        updatedAt: patch.updatedAt ?? new Date().toISOString(),
      }),
    );
    return updated ? rowToDeveloper(updated) : null;
  });
}

export async function deleteDeveloper(id: number): Promise<boolean> {
  return withSheetLock("tab:Developers", async () => {
    return deleteRowById("Developers", String(id));
  });
}

function agreementToSheetRecord(
  a: Partial<CommissionAgreementRow> & { id?: number },
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (a.id !== undefined) out.id = a.id;
  if (a.memberId !== undefined) out.member_id = a.memberId ?? "";
  if (a.developerId !== undefined) out.developer_id = a.developerId;
  if (a.developerProject !== undefined) out.developer_project = a.developerProject;
  if (a.rateBps !== undefined) out.rate_bps = String(a.rateBps);
  if (a.feeBps !== undefined) out.fee_bps = String(a.feeBps);
  if (a.gstBps !== undefined) out.gst_bps = String(a.gstBps);
  if (a.status !== undefined) out.status = a.status;
  if (a.effectiveFrom !== undefined) out.effective_from = a.effectiveFrom;
  if (a.validTo !== undefined) out.valid_to = a.validTo ?? "";
  if (a.basis !== undefined) out.basis = a.basis;
  if (a.payoutTrigger !== undefined) {
    out.payout_trigger =
      a.payoutTrigger === "On registration"
        ? "On agreement registration"
        : a.payoutTrigger;
  }
  if (a.paymentTermsDays !== undefined) out.payment_terms_days = String(a.paymentTermsDays);
  if (a.terms !== undefined) out.terms = a.terms;
  if (a.notes !== undefined) out.notes = a.notes;
  if (a.createdAt !== undefined) out.created_at = a.createdAt;
  if (a.updatedAt !== undefined) out.updated_at = a.updatedAt;
  if (a.agreementRef !== undefined) out.agreement_ref = a.agreementRef;
  if (a.renewalNoticeDays !== undefined) out.renewal_notice_days = String(a.renewalNoticeDays);
  if (a.exclusive !== undefined) out.exclusive = String(a.exclusive);
  if (a.documentUrl !== undefined) out.document_url = a.documentUrl;
  if (a.mandateType !== undefined) out.mandate_type = a.mandateType;
  if (a.commissionType !== undefined) out.commission_type = a.commissionType;
  if (a.flatAmount !== undefined) out.flat_amount = String(a.flatAmount);
  if (a.slabsJson !== undefined) out.slabs_json = a.slabsJson;
  if (a.tdsBps !== undefined) out.tds_bps = String(a.tdsBps);
  if (a.documentRef !== undefined) out.document_ref = a.documentRef;
  if (a.expiryAlertDays !== undefined) out.expiry_alert_days = String(a.expiryAlertDays);
  return out;
}

export async function listCommissionAgreements(): Promise<
  CommissionAgreementRow[]
> {
  if (!sheetsConfigured()) return [];
  const rows = await getRows("CommissionAgreements");
  return rows
    .map((r, i) => rowToCommissionAgreement(r, i))
    .sort((a, b) => a.developerId - b.developerId || a.id - b.id);
}

export async function findCommissionAgreementById(
  id: number,
): Promise<CommissionAgreementRow | null> {
  const rows = await listCommissionAgreements();
  return rows.find((a) => a.id === id) ?? null;
}

export async function createCommissionAgreement(
  input: Omit<CommissionAgreementRow, "id" | "createdAt" | "updatedAt"> & {
    createdAt?: string;
    updatedAt?: string;
  },
): Promise<CommissionAgreementRow> {
  return withSheetLock("tab:CommissionAgreements", async () => {
    const rows = await getRows("CommissionAgreements");
    const id = nextNumericId(rows);
    const now = new Date().toISOString();
    const record: CommissionAgreementRow = {
      ...input,
      id,
      createdAt: input.createdAt ?? now,
      updatedAt: input.updatedAt ?? now,
    };
    await appendRow("CommissionAgreements", agreementToSheetRecord(record));
    return record;
  });
}

export async function updateCommissionAgreement(
  id: number,
  patch: Partial<CommissionAgreementRow>,
): Promise<CommissionAgreementRow | null> {
  return withSheetLock("tab:CommissionAgreements", async () => {
    const updated = await updateRowById(
      "CommissionAgreements",
      String(id),
      agreementToSheetRecord({
        ...patch,
        updatedAt: patch.updatedAt ?? new Date().toISOString(),
      }),
    );
    return updated ? rowToCommissionAgreement(updated) : null;
  });
}

export async function deleteCommissionAgreement(id: number): Promise<boolean> {
  return withSheetLock("tab:CommissionAgreements", async () => {
    return deleteRowById("CommissionAgreements", String(id));
  });
}

export async function deleteCommissionAgreementsByDeveloperId(
  developerId: number,
): Promise<number> {
  return withSheetLock("tab:CommissionAgreements", async () => {
    return deleteRowsWhere(
      "CommissionAgreements",
      (r) => numVal(r.developer_id, 0) === developerId,
    );
  });
}

// ============================================================================
// Lenders, LoanProfiles, LoanApplications CRUD
// ============================================================================

function lenderToSheetRecord(
  l: Partial<LenderRow> & { id?: number },
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (l.id !== undefined) out.id = l.id;
  if (l.name !== undefined) out.name = l.name;
  if (l.kind !== undefined) out.kind = l.kind;
  if (l.product !== undefined) out.product = l.product;
  if (l.verticals !== undefined) out.verticals = l.verticals;
  if (l.purposes !== undefined) out.purposes = l.purposes;
  if (l.color !== undefined) out.color = l.color;
  if (l.active !== undefined) out.active = String(l.active);
  if (l.demo !== undefined) out.demo = String(l.demo);
  if (l.rateBps !== undefined) out.rate_bps = String(l.rateBps);
  if (l.minCreditScore !== undefined) out.min_credit_score = String(l.minCreditScore);
  if (l.minMonthlyIncome !== undefined) out.min_monthly_income = String(l.minMonthlyIncome);
  if (l.maxFoir !== undefined) out.max_foir = String(l.maxFoir);
  if (l.maxLtv !== undefined) out.max_ltv = String(l.maxLtv);
  if (l.minAge !== undefined) out.min_age = String(l.minAge);
  if (l.maxAgeAtMaturity !== undefined) out.max_age_at_maturity = String(l.maxAgeAtMaturity);
  if (l.minEmploymentMonths !== undefined) out.min_employment_months = String(l.minEmploymentMonths);
  if (l.maxTenureYears !== undefined) out.max_tenure_years = String(l.maxTenureYears);
  if (l.minAmount !== undefined) out.min_amount = String(l.minAmount);
  if (l.maxAmount !== undefined) out.max_amount = String(l.maxAmount);
  if (l.feeBps !== undefined) out.fee_bps = String(l.feeBps);
  if (l.employments !== undefined) out.employments = l.employments;
  if (l.propertyTypes !== undefined) out.property_types = l.propertyTypes;
  if (l.cities !== undefined) out.cities = l.cities;
  if (l.requiredDocuments !== undefined) out.required_documents = l.requiredDocuments;
  if (l.contactName !== undefined) out.contact_name = l.contactName;
  if (l.contactEmail !== undefined) out.contact_email = l.contactEmail;
  if (l.turnaroundDays !== undefined) out.turnaround_days = String(l.turnaroundDays);
  if (l.notes !== undefined) out.notes = l.notes;
  if (l.reviewedAt !== undefined) out.reviewed_at = l.reviewedAt;
  if (l.updatedAt !== undefined) out.updated_at = l.updatedAt;
  if (l.minAnnualTurnover !== undefined) out.min_annual_turnover = String(l.minAnnualTurnover);
  if (l.minBusinessMonths !== undefined) out.min_business_months = String(l.minBusinessMonths);
  if (l.commodities !== undefined) out.commodities = l.commodities;
  if (l.collateralTypes !== undefined) out.collateral_types = l.collateralTypes;
  return out;
}

export async function listLenders(): Promise<LenderRow[]> {
  if (!sheetsConfigured()) return [];
  const rows = await getRows("Lenders");
  return rows.map((r, i) => rowToLender(r, i)).sort((a, b) => a.id - b.id);
}

export async function findLenderById(id: number): Promise<LenderRow | null> {
  const rows = await listLenders();
  return rows.find((l) => l.id === id) ?? null;
}

export async function createLender(
  input: Omit<LenderRow, "id" | "reviewedAt" | "updatedAt"> & {
    reviewedAt?: string;
    updatedAt?: string;
  },
): Promise<LenderRow> {
  return withSheetLock("tab:Lenders", async () => {
    const rows = await getRows("Lenders");
    const id = nextNumericId(rows);
    const now = new Date().toISOString();
    const record: LenderRow = {
      ...input,
      id,
      reviewedAt: input.reviewedAt ?? now,
      updatedAt: input.updatedAt ?? now,
    };
    await appendRow("Lenders", lenderToSheetRecord(record));
    return record;
  });
}

export async function updateLender(
  id: number,
  patch: Partial<LenderRow>,
): Promise<LenderRow | null> {
  return withSheetLock("tab:Lenders", async () => {
    const updated = await updateRowById(
      "Lenders",
      String(id),
      lenderToSheetRecord({
        ...patch,
        updatedAt: patch.updatedAt ?? new Date().toISOString(),
      }),
    );
    return updated ? rowToLender(updated) : null;
  });
}

export async function deleteLender(id: number): Promise<boolean> {
  return withSheetLock("tab:Lenders", async () => {
    return deleteRowById("Lenders", String(id));
  });
}

function loanProfileToSheetRecord(
  p: Partial<LoanProfileRow> & { id?: number },
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (p.id !== undefined) out.id = p.id;
  if (p.clientId !== undefined) out.client_id = p.clientId;
  if (p.requestedAmount !== undefined) out.requested_amount = String(p.requestedAmount);
  if (p.monthlyIncome !== undefined) out.income = String(p.monthlyIncome);
  if (p.creditScore !== undefined) out.credit_score = String(p.creditScore);
  if (p.vertical !== undefined) out.vertical = p.vertical;
  if (p.purpose !== undefined) out.purpose = p.purpose;
  if (p.employment !== undefined) out.employment = p.employment;
  if (p.coApplicantIncome !== undefined) out.co_applicant_income = String(p.coApplicantIncome);
  if (p.existingEmi !== undefined) out.existing_emi = String(p.existingEmi);
  if (p.age !== undefined) out.age = String(p.age);
  if (p.employmentMonths !== undefined) out.employment_months = String(p.employmentMonths);
  if (p.propertyValue !== undefined) out.property_value = String(p.propertyValue);
  if (p.tenureYears !== undefined) out.tenure_years = String(p.tenureYears);
  if (p.city !== undefined) out.city = p.city;
  if (p.propertyType !== undefined) out.property_type = p.propertyType;
  if (p.consent !== undefined) out.consent = String(p.consent);
  if (p.notes !== undefined) out.notes = p.notes;
  if (p.createdAt !== undefined) out.created_at = p.createdAt;
  if (p.updatedAt !== undefined) out.updated_at = p.updatedAt;
  if (p.entityType !== undefined) out.entity_type = p.entityType;
  if (p.businessName !== undefined) out.business_name = p.businessName;
  if (p.annualTurnover !== undefined) out.annual_turnover = String(p.annualTurnover);
  if (p.businessMonths !== undefined) out.business_months = String(p.businessMonths);
  if (p.commodity !== undefined) out.commodity = p.commodity;
  if (p.collateralType !== undefined) out.collateral_type = p.collateralType;
  return out;
}

export async function listLoanProfiles(): Promise<LoanProfileRow[]> {
  if (!sheetsConfigured()) return [];
  const rows = await getRows("LoanProfiles");
  return rows.map((r, i) => rowToLoanProfile(r, i));
}

export async function findLoanProfileByClientId(
  clientId: number,
): Promise<LoanProfileRow | null> {
  const rows = await listLoanProfiles();
  return rows.find((p) => p.clientId === clientId) ?? null;
}

export async function upsertLoanProfile(
  clientId: number,
  data: Partial<Omit<LoanProfileRow, "id" | "clientId">>,
): Promise<LoanProfileRow> {
  return withSheetLock("tab:LoanProfiles", async () => {
    const rows = await getRows("LoanProfiles");
    const existing = rows.find((r) => numVal(r.client_id, 0) === clientId);
    const now = new Date().toISOString();
    if (existing) {
      const updated = await updateRowById(
        "LoanProfiles",
        existing.id,
        loanProfileToSheetRecord({ ...data, clientId, updatedAt: now }),
      );
      return rowToLoanProfile(updated ?? existing);
    }
    const id = nextNumericId(rows);
    const record: LoanProfileRow = {
      id,
      clientId,
      vertical: data.vertical ?? "Real estate",
      purpose: data.purpose ?? "Home purchase",
      employment: data.employment ?? "Salaried",
      monthlyIncome: data.monthlyIncome ?? 0,
      coApplicantIncome: data.coApplicantIncome ?? 0,
      existingEmi: data.existingEmi ?? 0,
      creditScore: data.creditScore ?? 0,
      age: data.age ?? 0,
      employmentMonths: data.employmentMonths ?? 0,
      requestedAmount: data.requestedAmount ?? 0,
      propertyValue: data.propertyValue ?? 0,
      tenureYears: data.tenureYears ?? 20,
      city: data.city ?? "",
      propertyType: data.propertyType ?? "Apartment",
      entityType: data.entityType ?? "",
      businessName: data.businessName ?? "",
      annualTurnover: data.annualTurnover ?? 0,
      businessMonths: data.businessMonths ?? 0,
      commodity: data.commodity ?? "",
      collateralType: data.collateralType ?? "",
      consent: data.consent ?? false,
      notes: data.notes ?? "",
      createdAt: now,
      updatedAt: now,
    };
    await appendRow("LoanProfiles", loanProfileToSheetRecord(record));
    return record;
  });
}

export async function deleteLoanProfilesByClientId(
  clientId: number,
): Promise<number> {
  return withSheetLock("tab:LoanProfiles", async () => {
    return deleteRowsWhere(
      "LoanProfiles",
      (r) => numVal(r.client_id, 0) === clientId,
    );
  });
}

export async function listLoanApplications(): Promise<LoanApplicationRow[]> {
  if (!sheetsConfigured()) return [];
  const rows = await getRows("LoanApplications");
  return rows
    .map((r, i) => rowToLoanApplication(r, i))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function findLoanApplicationById(
  id: number,
): Promise<LoanApplicationRow | null> {
  const rows = await listLoanApplications();
  return rows.find((a) => a.id === id) ?? null;
}

export async function findLoanApplicationByClientAndLender(
  clientId: number,
  lenderId: number,
): Promise<LoanApplicationRow | null> {
  const rows = await listLoanApplications();
  return (
    rows.find((a) => a.clientId === clientId && a.lenderId === lenderId) ?? null
  );
}

export async function createLoanApplication(
  input: Omit<LoanApplicationRow, "id" | "createdAt" | "updatedAt"> & {
    createdAt?: string;
    updatedAt?: string;
  },
): Promise<LoanApplicationRow> {
  return withSheetLock("tab:LoanApplications", async () => {
    const rows = await getRows("LoanApplications");
    const id = nextNumericId(rows);
    const now = new Date().toISOString();
    const record: LoanApplicationRow = {
      ...input,
      id,
      createdAt: input.createdAt ?? now,
      updatedAt: input.updatedAt ?? now,
    };
    await appendRow("LoanApplications", {
      id,
      client_id: record.clientId,
      lender_id: record.lenderId,
      status: record.status,
      reference: record.reference,
      requested_amount: record.requestedAmount,
      sanctioned_amount: record.sanctionedAmount,
      rate_bps: record.rateBps,
      tenure_years: record.tenureYears,
      notes: record.notes,
      created_by_id: record.createdById ?? "",
      created_at: record.createdAt,
      updated_at: record.updatedAt,
    });
    return record;
  });
}

export async function updateLoanApplication(
  id: number,
  patch: Partial<LoanApplicationRow>,
): Promise<LoanApplicationRow | null> {
  return withSheetLock("tab:LoanApplications", async () => {
    const updates: Record<string, unknown> = {
      updated_at: patch.updatedAt ?? new Date().toISOString(),
    };
    if (patch.status !== undefined) updates.status = patch.status;
    if (patch.reference !== undefined) updates.reference = patch.reference;
    if (patch.requestedAmount !== undefined) {
      updates.requested_amount = patch.requestedAmount;
    }
    if (patch.sanctionedAmount !== undefined) {
      updates.sanctioned_amount = patch.sanctionedAmount;
    }
    if (patch.rateBps !== undefined) updates.rate_bps = patch.rateBps;
    if (patch.tenureYears !== undefined) updates.tenure_years = patch.tenureYears;
    if (patch.notes !== undefined) updates.notes = patch.notes;
    const updated = await updateRowById("LoanApplications", String(id), updates);
    return updated ? rowToLoanApplication(updated) : null;
  });
}

export async function deleteLoanApplication(id: number): Promise<boolean> {
  return withSheetLock("tab:LoanApplications", async () => {
    return deleteRowById("LoanApplications", String(id));
  });
}

export async function deleteLoanApplicationsByClientId(
  clientId: number,
): Promise<number> {
  return withSheetLock("tab:LoanApplications", async () => {
    return deleteRowsWhere(
      "LoanApplications",
      (r) => numVal(r.client_id, 0) === clientId,
    );
  });
}

// ============================================================================
// Chunked Blob Storage (VaultDocuments & PropertyPhotos + BlobChunks)
// ============================================================================

export function splitBlobPayload(payload: string): string[] {
  if (!payload) return [""];
  const chunks: string[] = [];
  for (let i = 0; i < payload.length; i += BLOB_CHUNK_SIZE) {
    chunks.push(payload.slice(i, i + BLOB_CHUNK_SIZE));
  }
  return chunks;
}

export async function writeBlobChunks(
  kind: "vault" | "photo",
  parentId: number,
  payload: string,
): Promise<number> {
  const parts = splitBlobPayload(payload);
  return withSheetLock("tab:BlobChunks", async () => {
    await deleteRowsWhere(
      "BlobChunks",
      (r) => r.kind === kind && numVal(r.parent_id, 0) === parentId,
    );
    const existing = await getRows("BlobChunks");
    let nextId = nextNumericId(existing);
    const rows = parts.map((data, chunkIndex) => ({
      id: nextId++,
      kind,
      parent_id: parentId,
      chunk_index: chunkIndex,
      data,
    }));
    await appendRows("BlobChunks", rows);
    return parts.length;
  });
}

export async function readBlobPayload(
  kind: "vault" | "photo",
  parentId: number,
): Promise<string> {
  const rows = await getRows("BlobChunks");
  return rows
    .filter((r) => r.kind === kind && numVal(r.parent_id, 0) === parentId)
    .sort((a, b) => numVal(a.chunk_index, 0) - numVal(b.chunk_index, 0))
    .map((r) => r.data || "")
    .join("");
}

export async function deleteBlobChunks(
  kind: "vault" | "photo",
  parentId: number,
): Promise<number> {
  return withSheetLock("tab:BlobChunks", async () => {
    return deleteRowsWhere(
      "BlobChunks",
      (r) => r.kind === kind && numVal(r.parent_id, 0) === parentId,
    );
  });
}

export async function listVaultDocuments(): Promise<VaultDocumentRecord[]> {
  if (!sheetsConfigured()) return [];
  const rows = await getRows("VaultDocuments");
  return rows
    .map((r, i) => rowToVaultDocument(r, i))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function findVaultDocumentById(
  id: number,
): Promise<VaultDocumentRecord | null> {
  const rows = await listVaultDocuments();
  return rows.find((d) => d.id === id) ?? null;
}

export async function getVaultDocumentPayload(id: number): Promise<string> {
  return readBlobPayload("vault", id);
}

export async function createVaultDocument(
  input: Omit<VaultDocumentRecord, "id" | "createdAt" | "updatedAt" | "chunkCount"> & {
    createdAt?: string;
    updatedAt?: string;
  },
  payload: string,
): Promise<VaultDocumentRecord> {
  return withSheetLock("tab:VaultDocuments", async () => {
    const rows = await getRows("VaultDocuments");
    const id = nextNumericId(rows);
    const chunkCount = await writeBlobChunks("vault", id, payload);
    const now = new Date().toISOString();
    const record: VaultDocumentRecord = {
      ...input,
      id,
      chunkCount,
      createdAt: input.createdAt ?? now,
      updatedAt: input.updatedAt ?? now,
    };
    await appendRow("VaultDocuments", {
      id,
      client_id: record.clientId,
      category: record.category,
      name: record.name,
      mime_type: record.mimeType,
      size: record.size,
      encrypted: String(record.encrypted),
      checksum: record.checksum,
      demo: String(record.demo),
      status: record.status,
      note: record.note,
      expires_at: record.expiresAt ?? "",
      uploaded_by_id: record.uploadedById ?? "",
      reviewed_by_id: record.reviewedById ?? "",
      created_at: record.createdAt,
      updated_at: record.updatedAt,
      chunk_count: chunkCount,
    });
    return record;
  });
}

export async function updateVaultDocument(
  id: number,
  patch: Partial<VaultDocumentRecord>,
): Promise<VaultDocumentRecord | null> {
  return withSheetLock("tab:VaultDocuments", async () => {
    const updates: Record<string, unknown> = {
      updated_at: patch.updatedAt ?? new Date().toISOString(),
    };
    if (patch.status !== undefined) updates.status = patch.status;
    if (patch.note !== undefined) updates.note = patch.note;
    if (patch.reviewedById !== undefined) updates.reviewed_by_id = patch.reviewedById ?? "";
    if (patch.expiresAt !== undefined) updates.expires_at = patch.expiresAt ?? "";
    const updated = await updateRowById("VaultDocuments", String(id), updates);
    return updated ? rowToVaultDocument(updated) : null;
  });
}

export async function deleteVaultDocument(id: number): Promise<boolean> {
  const deleted = await withSheetLock("tab:VaultDocuments", async () =>
    deleteRowById("VaultDocuments", String(id)),
  );
  await deleteBlobChunks("vault", id);
  return deleted;
}

export async function deleteVaultDocumentsByClientId(
  clientId: number,
): Promise<number> {
  const docs = (await listVaultDocuments()).filter((d) => d.clientId === clientId);
  if (docs.length === 0) return 0;
  const deleted = await withSheetLock("tab:VaultDocuments", async () =>
    deleteRowsWhere(
      "VaultDocuments",
      (r) => numVal(r.client_id, 0) === clientId,
    ),
  );
  const ids = new Set(docs.map((d) => d.id));
  await withSheetLock("tab:BlobChunks", async () =>
    deleteRowsWhere(
      "BlobChunks",
      (r) => r.kind === "vault" && ids.has(numVal(r.parent_id, 0)),
    ),
  );
  return deleted;
}

export async function listPropertyPhotos(): Promise<PropertyPhotoMeta[]> {
  if (!sheetsConfigured()) return [];
  const rows = await getRows("PropertyPhotos");
  return rows
    .map((r, i) => {
      const m = rowToPropertyPhoto(r, i);
      return {
        id: m.id,
        propertyId: m.propertyId,
        name: m.name,
        mimeType: m.mimeType,
        size: m.size,
        caption: m.caption,
        sortOrder: m.sortOrder,
        isCover: m.isCover,
        createdAt: m.createdAt,
      };
    })
    .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
}

export async function findPropertyPhotoById(
  id: number,
): Promise<PropertyPhotoMeta | null> {
  const rows = await listPropertyPhotos();
  return rows.find((p) => p.id === id) ?? null;
}

export async function getPropertyPhotoPayload(id: number): Promise<string> {
  return readBlobPayload("photo", id);
}

export async function createPropertyPhoto(
  input: Omit<PropertyPhotoMeta, "id" | "createdAt"> & {
    uploadedById?: number | null;
    createdAt?: string;
  },
  payload: string,
): Promise<PropertyPhotoMeta> {
  return withSheetLock("tab:PropertyPhotos", async () => {
    const rows = await getRows("PropertyPhotos");
    const id = nextNumericId(rows);
    const chunkCount = await writeBlobChunks("photo", id, payload);
    const createdAt = input.createdAt ?? new Date().toISOString();
    const record: PropertyPhotoMeta = {
      id,
      propertyId: input.propertyId,
      name: input.name,
      mimeType: input.mimeType,
      size: input.size,
      caption: input.caption,
      sortOrder: input.sortOrder,
      isCover: input.isCover,
      createdAt,
    };
    await appendRow("PropertyPhotos", {
      id,
      property_id: record.propertyId,
      name: record.name,
      mime_type: record.mimeType,
      size: record.size,
      caption: record.caption,
      sort_order: record.sortOrder,
      is_cover: String(record.isCover),
      uploaded_by_id: input.uploadedById ?? "",
      created_at: createdAt,
      chunk_count: chunkCount,
    });
    return record;
  });
}

export async function updatePropertyPhoto(
  id: number,
  patch: Partial<PropertyPhotoMeta>,
): Promise<PropertyPhotoMeta | null> {
  return withSheetLock("tab:PropertyPhotos", async () => {
    const updates: Record<string, unknown> = {};
    if (patch.caption !== undefined) updates.caption = patch.caption;
    if (patch.sortOrder !== undefined) updates.sort_order = patch.sortOrder;
    if (patch.isCover !== undefined) updates.is_cover = String(patch.isCover);
    const updated = await updateRowById("PropertyPhotos", String(id), updates);
    if (!updated) return null;
    const m = rowToPropertyPhoto(updated);
    return {
      id: m.id,
      propertyId: m.propertyId,
      name: m.name,
      mimeType: m.mimeType,
      size: m.size,
      caption: m.caption,
      sortOrder: m.sortOrder,
      isCover: m.isCover,
      createdAt: m.createdAt,
    };
  });
}

export async function deletePropertyPhoto(id: number): Promise<boolean> {
  const deleted = await withSheetLock("tab:PropertyPhotos", async () =>
    deleteRowById("PropertyPhotos", String(id)),
  );
  await deleteBlobChunks("photo", id);
  return deleted;
}

export async function deletePropertyPhotosByPropertyId(
  propertyId: number,
): Promise<number> {
  const photos = (await listPropertyPhotos()).filter(
    (p) => p.propertyId === propertyId,
  );
  if (photos.length === 0) return 0;
  const deleted = await withSheetLock("tab:PropertyPhotos", async () =>
    deleteRowsWhere(
      "PropertyPhotos",
      (r) => numVal(r.property_id, 0) === propertyId,
    ),
  );
  const ids = new Set(photos.map((p) => p.id));
  await withSheetLock("tab:BlobChunks", async () =>
    deleteRowsWhere(
      "BlobChunks",
      (r) => r.kind === "photo" && ids.has(numVal(r.parent_id, 0)),
    ),
  );
  return deleted;
}

// ============================================================================
// ReraProjects CRUD (Upsert by registrationNumber)
// ============================================================================

export async function listReraProjects(): Promise<ReraProjectRow[]> {
  if (!sheetsConfigured()) return [];
  const rows = await getRows("ReraProjects");
  return rows
    .map((r, i) => rowToReraProject(r, i))
    .sort((a, b) =>
      (b.registrationDate || "").localeCompare(a.registrationDate || ""),
    );
}

export async function batchUpsertReraProjects(
  records: ReraUpsertInput[],
  opts?: { importMode?: "merge" | "skip_existing"; importBatchId?: string },
): Promise<{ inserted: number; updated: number; skipped: number }> {
  return withSheetLock("tab:ReraProjects", async () => {
    const existingRows = await getRows("ReraProjects");
    const byReg = new Map<string, Record<string, string>>();
    for (const r of existingRows) {
      const reg = (r.registration_number || "").trim();
      if (reg) byReg.set(reg.toUpperCase(), r);
    }

    let nextId = nextNumericId(existingRows);
    const toInsert: Record<string, unknown>[] = [];
    const insertByReg = new Map<string, Record<string, unknown>>();
    const updatesByReg = new Map<string, { key: string; patch: Record<string, unknown> }>();
    let inserted = 0;
    let updated = 0;
    let skipped = 0;
    const now = new Date().toISOString();
    const importMode = opts?.importMode ?? "merge";

    for (const rec of records) {
      const reg = rec.registrationNumber.trim();
      if (!reg) continue;
      const regKey = reg.toUpperCase();
      const existing = byReg.get(regKey);
      const batchId = rec.importBatchId || opts?.importBatchId || "";

      if (existing) {
        if (importMode === "skip_existing") {
          skipped++;
          continue;
        }
        const patch: Record<string, unknown> = {
          updated_at: now,
        };
        if (rec.projectName) patch.project_name = rec.projectName;
        if (rec.promoter) patch.promoter = rec.promoter;
        if (rec.district) patch.district = rec.district;
        if (rec.taluka) patch.taluka = rec.taluka;
        if (rec.location || rec.taluka) patch.location = rec.location || rec.taluka;
        if (rec.projectType) patch.project_type = rec.projectType;
        if (rec.registrationDate) patch.registration_date = rec.registrationDate;
        if (rec.status) patch.status = rec.status;
        if (rec.statusFlags) patch.status_flags = rec.statusFlags;
        if (rec.sourceUrl) patch.source_url = rec.sourceUrl;
        if (rec.dataSource) patch.data_source = rec.dataSource;
        if (rec.pincode) patch.pincode = rec.pincode;
        if (rec.area) patch.area = rec.area;
        if (rec.promoterPhone) patch.promoter_phone = rec.promoterPhone;
        if (rec.promoterEmail) patch.promoter_email = rec.promoterEmail;
        if (rec.completionDate) patch.completion_date = rec.completionDate;
        if (rec.totalUnits) patch.total_units = rec.totalUnits;
        if (rec.developerId !== undefined && rec.developerId !== null) {
          patch.developer_id = rec.developerId;
        }
        if (rec.projectStatus) patch.project_status = rec.projectStatus;
        if (batchId) patch.import_batch_id = batchId;

        const prev = updatesByReg.get(regKey);
        updatesByReg.set(regKey, {
          key: existing.registration_number.trim(),
          patch: prev ? { ...prev.patch, ...patch } : patch,
        });
        updated++;
      } else if (insertByReg.has(regKey)) {
        if (importMode === "skip_existing") {
          skipped++;
          continue;
        }
        const pendingInsert = insertByReg.get(regKey)!;
        if (rec.projectName) pendingInsert.project_name = rec.projectName;
        if (rec.promoter) pendingInsert.promoter = rec.promoter;
        if (rec.district) pendingInsert.district = rec.district;
        if (rec.taluka) pendingInsert.taluka = rec.taluka;
        if (rec.location || rec.taluka) pendingInsert.location = rec.location || rec.taluka;
        if (rec.projectType) pendingInsert.project_type = rec.projectType;
        if (rec.registrationDate) pendingInsert.registration_date = rec.registrationDate;
        if (rec.status) pendingInsert.status = rec.status;
        if (rec.statusFlags) pendingInsert.status_flags = rec.statusFlags;
        if (rec.sourceUrl) pendingInsert.source_url = rec.sourceUrl;
        if (rec.dataSource) pendingInsert.data_source = rec.dataSource;
        if (rec.pincode) pendingInsert.pincode = rec.pincode;
        if (rec.area) pendingInsert.area = rec.area;
        if (rec.promoterPhone) pendingInsert.promoter_phone = rec.promoterPhone;
        if (rec.promoterEmail) pendingInsert.promoter_email = rec.promoterEmail;
        if (rec.completionDate) pendingInsert.completion_date = rec.completionDate;
        if (rec.totalUnits) pendingInsert.total_units = rec.totalUnits;
        if (rec.developerId !== undefined && rec.developerId !== null) {
          pendingInsert.developer_id = rec.developerId;
        }
        if (rec.projectStatus) pendingInsert.project_status = rec.projectStatus;
        if (batchId) pendingInsert.import_batch_id = batchId;
        pendingInsert.updated_at = now;
        updated++;
      } else {
        const id = nextId++;
        const rowData: Record<string, unknown> = {
          id,
          registration_number: reg,
          project_name: rec.projectName,
          promoter: rec.promoter || "",
          district: rec.district || "",
          taluka: rec.taluka || "",
          location: rec.location || rec.taluka || "",
          project_type: rec.projectType || "Registered project",
          registration_date: rec.registrationDate || "",
          status: rec.status || "Registered",
          status_flags: rec.statusFlags || "",
          source_url: rec.sourceUrl || "https://maharera.maharashtra.gov.in/",
          data_source: rec.dataSource || "Configured feed",
          lead_id: "",
          created_at: now,
          pincode: rec.pincode || "",
          area: rec.area || "",
          promoter_phone: rec.promoterPhone || "",
          promoter_email: rec.promoterEmail || "",
          completion_date: rec.completionDate || "",
          total_units: rec.totalUnits || "",
          developer_id: rec.developerId ?? "",
          import_batch_id: batchId,
          updated_at: now,
          project_status: rec.projectStatus || "",
        };
        toInsert.push(rowData);
        insertByReg.set(regKey, rowData);
        inserted++;
      }
    }

    if (updatesByReg.size > 0) {
      await batchUpdateRowsByKey(
        "ReraProjects",
        "registration_number",
        Array.from(updatesByReg.values()),
      );
    }
    if (toInsert.length > 0) {
      await appendRows("ReraProjects", toInsert);
    }

    return { inserted, updated, skipped };
  });
}

export async function upsertReraProjects(
  records: ReraUpsertInput[],
): Promise<{ inserted: number; updated: number; skipped?: number }> {
  return batchUpsertReraProjects(records);
}

export async function updateReraProject(
  id: number,
  patch: Partial<ReraProjectRow>,
): Promise<ReraProjectRow | null> {
  return withSheetLock("tab:ReraProjects", async () => {
    const updates: Record<string, unknown> = {
      updated_at: patch.updatedAt ?? new Date().toISOString(),
    };
    if (patch.leadId !== undefined) updates.lead_id = patch.leadId ?? "";
    if (patch.status !== undefined) updates.status = patch.status;
    if (patch.projectStatus !== undefined) updates.project_status = patch.projectStatus;
    if (patch.developerId !== undefined) updates.developer_id = patch.developerId ?? "";
    const updated = await updateRowById("ReraProjects", String(id), updates);
    return updated ? rowToReraProject(updated) : null;
  });
}

// ============================================================================
// Atomic Sequential Number & Code Allocators
// ============================================================================

function formatInvoicePattern(cfg: InvoiceSettingsRow, at: Date, seq: number): string {
  const yearPart =
    cfg.yearFormat === "None"
      ? ""
      : cfg.yearFormat === "Financial year"
        ? (() => {
            const y = at.getMonth() >= 3 ? at.getFullYear() : at.getFullYear() - 1;
            return `${String(y).slice(-2)}${String(y + 1).slice(-2)}`;
          })()
        : String(at.getFullYear());
  return [cfg.prefix, yearPart, String(seq).padStart(cfg.padding, "0")]
    .filter((p) => p !== "")
    .join(cfg.separator);
}

const taskCodeWatermark = new Map<string, number>();
const dealCodeWatermark = new Map<string, number>();
const sequenceNumberWatermark = new Map<string, number>();
const invoiceNumberWatermark = new Map<string, number>();

export async function allocateNextInvoiceNumber(at = new Date()): Promise<string> {
  return withSheetLock("seq:invoice", async () => {
    const cfg = await getInvoiceSettingsFromSheet();
    const { invoices } = await listInvoices();
    const used = new Set(invoices.map((i) => i.number));
    const wmKey = `${process.env.GOOGLE_SPREADSHEET_ID ?? ""}:${getSheetMetadataGeneration()}:${cfg.prefix}:${cfg.separator}:${cfg.yearFormat}:${at.getFullYear()}`;
    const watermark = invoiceNumberWatermark.get(wmKey) ?? 0;
    let seq = Math.max(cfg.nextNumber, watermark + 1);
    let candidate = formatInvoicePattern(cfg, at, seq);
    while (used.has(candidate)) {
      seq += 1;
      candidate = formatInvoicePattern(cfg, at, seq);
    }
    invoiceNumberWatermark.set(wmKey, seq);
    if (sheetsConfigured()) {
      await saveInvoiceSettingsToSheet({ nextNumber: seq + 1 });
    }
    return candidate;
  });
}

export async function allocateNextSequenceNumber(
  kind: "invoice" | "receipt",
  at = new Date(),
): Promise<string> {
  if (kind === "invoice") {
    return allocateNextInvoiceNumber(at);
  }
  return withSheetLock(`seq:${kind}`, async () => {
    const prefix = `RCPT-${at.getFullYear()}-`;
    const existing = (await listReceipts()).map((r) => r.number);
    const matching = existing
      .filter((n) => n.startsWith(prefix))
      .map((n) => Number(n.slice(prefix.length)))
      .filter((n) => Number.isFinite(n));
    const wmKey = `${process.env.GOOGLE_SPREADSHEET_ID ?? ""}:${getSheetMetadataGeneration()}:${kind}:${prefix}`;
    const watermark = sequenceNumberWatermark.get(wmKey) ?? 0;
    let seq = Math.max(matching.length ? Math.max(...matching) : 0, watermark) + 1;
    const used = new Set(existing);
    let candidate = `${prefix}${String(seq).padStart(4, "0")}`;
    while (used.has(candidate)) {
      seq += 1;
      candidate = `${prefix}${String(seq).padStart(4, "0")}`;
    }
    sequenceNumberWatermark.set(wmKey, seq);
    return candidate;
  });
}

export async function allocateNextTaskCode(at = new Date()): Promise<string> {
  return withSheetLock("seq:task", async () => {
    const year = at.getFullYear();
    const prefix = `TASK-${year}-`;
    const tasks = await listTasks();
    const used = new Set(tasks.map((t) => t.code));
    const maxInSheet = tasks
      .filter((t) => t.code.startsWith(prefix))
      .reduce((max, t) => {
        const n = Number(t.code.slice(prefix.length));
        return Number.isFinite(n) && n > max ? n : max;
      }, 0);
    const watermark = taskCodeWatermark.get(prefix) ?? 0;
    let seq = Math.max(maxInSheet, tasks.length, watermark) + 1;
    let code = `${prefix}${String(seq).padStart(4, "0")}`;
    while (used.has(code)) {
      seq += 1;
      code = `${prefix}${String(seq).padStart(4, "0")}`;
    }
    taskCodeWatermark.set(prefix, seq);
    return code;
  });
}

export async function allocateNextDealCode(at = new Date()): Promise<string> {
  return withSheetLock("seq:deal", async () => {
    const year = at.getFullYear();
    const prefix = `DEAL-${year}-`;
    const deals = await listDealTasks();
    const used = new Set(deals.map((d) => d.code));
    const maxInSheet = deals
      .filter((d) => d.code.startsWith(prefix))
      .reduce((max, d) => {
        const n = Number(d.code.slice(prefix.length));
        return Number.isFinite(n) && n > max ? n : max;
      }, 0);
    const watermark = dealCodeWatermark.get(prefix) ?? 0;
    let seq = Math.max(maxInSheet, deals.length, watermark) + 1;
    let code = `${prefix}${String(seq).padStart(4, "0")}`;
    while (used.has(code)) {
      seq += 1;
      code = `${prefix}${String(seq).padStart(4, "0")}`;
    }
    dealCodeWatermark.set(prefix, seq);
    return code;
  });
}

// ============================================================================
// FollowUps CRUD
// ============================================================================

export function rowToFollowUp(
  r: Record<string, string>,
  idx = 0,
): FollowUpRow {
  const created = isoVal(r.created_at);
  return {
    id: numVal(r.id, idx + 1),
    leadId: numVal(r.lead_id, 0),
    clientId: intOrNull(r.client_id),
    assigneeId: intOrNull(r.assignee_id),
    kind: r.kind || "Call",
    title: r.title || "",
    scheduledAt: isoVal(r.scheduled_at),
    remindBeforeMins:
      r.remind_before_mins !== undefined && r.remind_before_mins !== ""
        ? numVal(r.remind_before_mins, 30)
        : 30,
    status: r.status || "Scheduled",
    snoozedUntil: isoOrNull(r.snoozed_until),
    snoozeCount: numVal(r.snooze_count, 0),
    stageAtCreation: r.stage_at_creation || "",
    note: r.note || "",
    outcome: r.outcome || "",
    completedAt: isoOrNull(r.completed_at),
    createdById: intOrNull(r.created_by_id),
    createdAt: created,
    updatedAt: isoVal(r.updated_at, created),
  };
}

function followUpToSheetRecord(
  f: Partial<FollowUpRow> & { id?: number },
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (f.id !== undefined) out.id = f.id;
  if (f.leadId !== undefined) out.lead_id = f.leadId;
  if (f.clientId !== undefined) out.client_id = f.clientId ?? "";
  if (f.assigneeId !== undefined) out.assignee_id = f.assigneeId ?? "";
  if (f.kind !== undefined) out.kind = f.kind;
  if (f.title !== undefined) out.title = f.title;
  if (f.scheduledAt !== undefined) out.scheduled_at = f.scheduledAt;
  if (f.remindBeforeMins !== undefined) {
    out.remind_before_mins = String(f.remindBeforeMins);
  }
  if (f.status !== undefined) out.status = f.status;
  if (f.snoozedUntil !== undefined) out.snoozed_until = f.snoozedUntil ?? "";
  if (f.snoozeCount !== undefined) out.snooze_count = String(f.snoozeCount);
  if (f.stageAtCreation !== undefined) out.stage_at_creation = f.stageAtCreation;
  if (f.note !== undefined) out.note = f.note;
  if (f.outcome !== undefined) out.outcome = f.outcome;
  if (f.completedAt !== undefined) out.completed_at = f.completedAt ?? "";
  if (f.createdById !== undefined) out.created_by_id = f.createdById ?? "";
  if (f.createdAt !== undefined) out.created_at = f.createdAt;
  if (f.updatedAt !== undefined) out.updated_at = f.updatedAt;
  return out;
}

export async function listFollowUps(): Promise<FollowUpRow[]> {
  if (!sheetsConfigured()) return [];
  const rows = await getRows("FollowUps");
  return rows
    .map((r, i) => rowToFollowUp(r, i))
    .sort((a, b) =>
      (a.snoozedUntil || a.scheduledAt).localeCompare(
        b.snoozedUntil || b.scheduledAt,
      ),
    );
}

export async function findFollowUpById(
  id: number,
): Promise<FollowUpRow | null> {
  const rows = await listFollowUps();
  return rows.find((f) => f.id === id) ?? null;
}

export async function recomputeLeadNextFollowup(
  leadId: number,
): Promise<string> {
  if (!sheetsConfigured() || !leadId) return "";
  const [followUpRows, taskRows] = await Promise.all([
    getRows("FollowUps"),
    getRows("Tasks"),
  ]);

  const candidates: Array<{ ms: number; iso: string }> = [];
  for (const r of followUpRows) {
    if (numVal(r.lead_id, 0) !== leadId) continue;
    const status = (r.status || "Scheduled").trim();
    if (!["Scheduled", "Snoozed", "Missed"].includes(status)) continue;
    const rawIso =
      status === "Snoozed" && r.snoozed_until ? r.snoozed_until : r.scheduled_at;
    if (!rawIso) continue;
    const ms = Date.parse(rawIso);
    if (Number.isFinite(ms)) {
      candidates.push({ ms, iso: new Date(ms).toISOString() });
    }
  }

  for (const t of taskRows) {
    if (t.related_type !== "lead" || numVal(t.related_id, 0) !== leadId) continue;
    const status = (t.status || "").trim();
    if (!["Pending", "In progress"].includes(status)) continue;
    const rawIso = (t.due_date || "").trim();
    if (!rawIso) continue;
    const ms = Date.parse(rawIso);
    if (Number.isFinite(ms)) {
      candidates.push({ ms, iso: new Date(ms).toISOString() });
    }
  }

  candidates.sort((a, b) => a.ms - b.ms);
  const earliest = candidates[0]?.iso ?? "";
  await updateRowById("Leads", String(leadId), { next_followup_at: earliest });
  return earliest;
}

export async function createFollowUp(
  input: Omit<FollowUpRow, "id" | "createdAt" | "updatedAt"> & {
    createdAt?: string;
    updatedAt?: string;
  },
): Promise<FollowUpRow> {
  const record = await withSheetLock("tab:FollowUps", async () => {
    const rows = await getRows("FollowUps");
    const id = nextNumericId(rows);
    const now = new Date().toISOString();
    const created: FollowUpRow = {
      ...input,
      id,
      createdAt: input.createdAt ?? now,
      updatedAt: input.updatedAt ?? now,
    };
    await appendRow("FollowUps", followUpToSheetRecord(created));
    return created;
  });
  await recomputeLeadNextFollowup(record.leadId);
  return record;
}

export async function updateFollowUp(
  id: number,
  patch: Partial<FollowUpRow>,
): Promise<FollowUpRow | null> {
  const updated = await withSheetLock("tab:FollowUps", async () => {
    const saved = await updateRowById(
      "FollowUps",
      String(id),
      followUpToSheetRecord({
        ...patch,
        updatedAt: patch.updatedAt ?? new Date().toISOString(),
      }),
    );
    return saved ? rowToFollowUp(saved) : null;
  });
  if (updated) {
    await recomputeLeadNextFollowup(updated.leadId);
  }
  return updated;
}

export async function deleteFollowUpsByLeadId(leadId: number): Promise<number> {
  return withSheetLock("tab:FollowUps", async () => {
    return deleteRowsWhere(
      "FollowUps",
      (r) => numVal(r.lead_id, 0) === leadId,
    );
  });
}

export async function syncOpenFollowUpsAssignee(
  leadId: number,
  assigneeId: number | null,
): Promise<number> {
  return withSheetLock("tab:FollowUps", async () => {
    const rows = await getRows("FollowUps");
    const now = new Date().toISOString();
    const updates = new Map<string, Record<string, unknown>>();
    for (const r of rows) {
      if (numVal(r.lead_id, 0) !== leadId) continue;
      const status = (r.status || "Scheduled").trim();
      if (status !== "Scheduled" && status !== "Snoozed") continue;
      if (r.id) {
        updates.set(String(r.id), {
          assignee_id: assigneeId ?? "",
          updated_at: now,
        });
      }
    }
    if (updates.size === 0) return 0;
    return updateRowsByIds("FollowUps", updates);
  });
}

// ============================================================================
// Units CRUD & Atomic Lock-Versioned State Machine
// ============================================================================

export class UnitStoreError extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "UnitStoreError";
    this.status = status;
  }
}

export class UnitConflictError extends UnitStoreError {
  constructor(message: string) {
    super(message, 409);
    this.name = "UnitConflictError";
  }
}

export type SaveUnitInput = {
  id?: number;
  propertyId?: number;
  developerId?: number | null;
  agreementId?: number | null;
  unitNo?: string;
  tower?: string;
  floor?: string;
  config?: string;
  carpetSqft?: number;
  superBuiltupArea?: number;
  facing?: string;
  basePrice?: number;
  floorRise?: number;
  plcAmount?: number;
  otherCharges?: number;
  listPrice?: number;
  projectName?: string;
  reraNumber?: string;
  notes?: string;
  expectedLockVersion?: number;
  category?: string;
  type?: string;
  description?: string;
  amenities?: string[];
  paymentMilestones?: PaymentMilestone[];
};

export interface UnitDetailRow {
  id: number;
  unitId: number;
  category: string;
  type: string;
  description: string;
  amenities: string[];
  paymentMilestones: PaymentMilestone[];
  updatedAt: string;
}

export interface UnitInterestRecord {
  id: number;
  unitId: number;
  propertyId: number;
  clientId: number | null;
  leadId: number | null;
  memberId: number | null;
  status: "Interested" | "Withdrawn";
  note: string;
  createdAt: string;
  updatedAt: string;
}

export function rowToUnitDetail(
  r: Record<string, string>,
  idx = 0,
): UnitDetailRow {
  return {
    id: numVal(r.id, idx + 1),
    unitId: numVal(r.unit_id, 0),
    category: (r.category || "").trim(),
    type: (r.type || "").trim(),
    description: r.description || "",
    amenities: parseStringList(r.amenities),
    paymentMilestones: parsePaymentMilestones(r.payment_milestones_json),
    updatedAt: isoVal(r.updated_at),
  };
}

export async function listUnitDetails(): Promise<UnitDetailRow[]> {
  if (!sheetsConfigured()) return [];
  const rows = await getRows("UnitDetails");
  return rows.map((r, i) => rowToUnitDetail(r, i));
}

export async function findUnitDetailByUnitId(
  unitId: number,
): Promise<UnitDetailRow | null> {
  const rows = await listUnitDetails();
  return rows.find((d) => d.unitId === unitId) ?? null;
}

export async function upsertUnitDetail(
  unitId: number,
  patch: {
    category?: string;
    type?: string;
    description?: string;
    amenities?: string[];
    paymentMilestones?: PaymentMilestone[];
  },
): Promise<UnitDetailRow> {
  return withSheetLock("tab:UnitDetails", async () => {
    const rows = await getRows("UnitDetails");
    const existing = rows.find((r) => numVal(r.unit_id, 0) === unitId);
    const now = new Date().toISOString();
    if (existing) {
      const upd: Record<string, unknown> = { updated_at: now };
      if (patch.category !== undefined) upd.category = patch.category;
      if (patch.type !== undefined) upd.type = patch.type;
      if (patch.description !== undefined) upd.description = patch.description;
      if (patch.amenities !== undefined) {
        upd.amenities = JSON.stringify(patch.amenities);
      }
      if (patch.paymentMilestones !== undefined) {
        upd.payment_milestones_json = JSON.stringify(patch.paymentMilestones);
      }
      const saved = await updateRowById("UnitDetails", existing.id, upd);
      return rowToUnitDetail(saved ?? existing);
    }

    const id = nextNumericId(rows);
    const rec: Record<string, unknown> = {
      id,
      unit_id: unitId,
      category: patch.category ?? "",
      type: patch.type ?? "",
      description: patch.description ?? "",
      amenities: JSON.stringify(patch.amenities ?? []),
      payment_milestones_json: JSON.stringify(patch.paymentMilestones ?? []),
      updated_at: now,
    };
    await appendRow("UnitDetails", rec);
    return {
      id,
      unitId,
      category: patch.category ?? "",
      type: patch.type ?? "",
      description: patch.description ?? "",
      amenities: patch.amenities ?? [],
      paymentMilestones: patch.paymentMilestones ?? [],
      updatedAt: now,
    };
  });
}

export async function deleteUnitDetailsByUnitId(
  unitId: number,
): Promise<number> {
  return withSheetLock("tab:UnitDetails", async () => {
    return deleteRowsWhere(
      "UnitDetails",
      (r) => numVal(r.unit_id, 0) === unitId,
    );
  });
}

export function rowToUnitInterest(
  r: Record<string, string>,
  idx = 0,
): UnitInterestRecord {
  const created = isoVal(r.created_at);
  const rawStatus = (r.status || "Interested").trim();
  const status: "Interested" | "Withdrawn" =
    rawStatus === "Withdrawn" ? "Withdrawn" : "Interested";
  return {
    id: numVal(r.id, idx + 1),
    unitId: numVal(r.unit_id, 0),
    propertyId: numVal(r.property_id, 0),
    clientId: intOrNull(r.client_id),
    leadId: intOrNull(r.lead_id),
    memberId: intOrNull(r.member_id),
    status,
    note: r.note || "",
    createdAt: created,
    updatedAt: isoVal(r.updated_at, created),
  };
}

export async function listUnitInterests(): Promise<UnitInterestRecord[]> {
  if (!sheetsConfigured()) return [];
  const rows = await getRows("UnitInterests");
  return rows.map((r, i) => rowToUnitInterest(r, i));
}

function sameInterestBuyer(
  r: Record<string, string>,
  clientId: number | null,
  leadId: number | null,
  leadIds?: number[],
): boolean {
  const rowClientId = intOrNull(r.client_id);
  const rowLeadId = intOrNull(r.lead_id);
  if (clientId && rowClientId && clientId === rowClientId) return true;
  if (leadId && rowLeadId && leadId === rowLeadId) return true;
  if (leadIds && leadIds.length > 0 && rowLeadId && leadIds.includes(rowLeadId)) {
    return true;
  }
  return false;
}

export async function upsertUnitInterest(input: {
  unitId: number;
  propertyId: number;
  clientId: number | null;
  leadId: number | null;
  memberId: number | null;
  note?: string;
}): Promise<UnitInterestRecord> {
  return withSheetLock("tab:UnitInterests", async () => {
    const rows = await getRows("UnitInterests");
    const now = new Date().toISOString();
    const existing = rows.find(
      (r) =>
        numVal(r.unit_id, 0) === input.unitId &&
        sameInterestBuyer(r, input.clientId, input.leadId),
    );
    if (existing) {
      const upd: Record<string, unknown> = {
        property_id: input.propertyId,
        client_id: input.clientId ?? intOrNull(existing.client_id) ?? "",
        lead_id: input.leadId ?? intOrNull(existing.lead_id) ?? "",
        member_id: input.memberId ?? intOrNull(existing.member_id) ?? "",
        status: "Interested",
        updated_at: now,
      };
      if (input.note !== undefined) upd.note = input.note;
      const saved = await updateRowById("UnitInterests", existing.id, upd);
      return rowToUnitInterest(saved ?? existing);
    }

    const id = nextNumericId(rows);
    const record: UnitInterestRecord = {
      id,
      unitId: input.unitId,
      propertyId: input.propertyId,
      clientId: input.clientId,
      leadId: input.leadId,
      memberId: input.memberId,
      status: "Interested",
      note: input.note ?? "",
      createdAt: now,
      updatedAt: now,
    };
    await appendRow("UnitInterests", {
      id,
      unit_id: record.unitId,
      property_id: record.propertyId,
      client_id: record.clientId ?? "",
      lead_id: record.leadId ?? "",
      member_id: record.memberId ?? "",
      status: record.status,
      note: record.note,
      created_at: record.createdAt,
      updated_at: record.updatedAt,
    });
    return record;
  });
}

export async function removeUnitInterest(input: {
  unitId?: number;
  clientId?: number | null;
  leadId?: number | null;
  leadIds?: number[];
  interestId?: number;
}): Promise<number> {
  return withSheetLock("tab:UnitInterests", async () => {
    if (input.interestId && input.interestId > 0) {
      return deleteRowsWhere(
        "UnitInterests",
        (r) =>
          numVal(r.id, 0) === input.interestId &&
          (!input.unitId || numVal(r.unit_id, 0) === input.unitId),
      );
    }
    if (!input.unitId) return 0;
    return deleteRowsWhere(
      "UnitInterests",
      (r) =>
        numVal(r.unit_id, 0) === input.unitId &&
        sameInterestBuyer(
          r,
          input.clientId ?? null,
          input.leadId ?? null,
          input.leadIds,
        ),
    );
  });
}

export async function deleteUnitInterestsByUnitId(
  unitId: number,
): Promise<number> {
  return withSheetLock("tab:UnitInterests", async () => {
    return deleteRowsWhere(
      "UnitInterests",
      (r) => numVal(r.unit_id, 0) === unitId,
    );
  });
}

export async function deleteUnitInterestsByClientId(
  clientId: number,
): Promise<number> {
  return withSheetLock("tab:UnitInterests", async () => {
    return deleteRowsWhere(
      "UnitInterests",
      (r) => numVal(r.client_id, 0) === clientId,
    );
  });
}

export async function deleteUnitInterestsByLeadId(
  leadId: number,
): Promise<number> {
  return withSheetLock("tab:UnitInterests", async () => {
    return deleteRowsWhere(
      "UnitInterests",
      (r) => numVal(r.lead_id, 0) === leadId,
    );
  });
}

const INTERNAL_DEAL_CHECKLIST = [
  "Verify client identity and contact details",
  "Confirm budget, preferred location and configuration",
  "Share shortlisted inventory and record feedback",
  "Schedule and complete a site visit",
  "Prepare cost sheet / quotation and obtain approval",
  "Collect booking amount and share receipt",
  "Complete agreement, registration and handover",
];

async function openDealTaskForLead(
  lead: LeadRow,
  actorId?: number | null,
): Promise<{ dealTask: DealTaskRow; created: boolean }> {
  const existing = await findDealTaskByLeadId(lead.id);
  if (existing) return { dealTask: existing, created: false };
  const code = await allocateNextDealCode();
  const created = await createDealTask({
    code,
    leadId: lead.id,
    clientId: lead.clientId ?? null,
    assigneeId: lead.memberId,
    stage: lead.stage || "New",
    title: `Deal file — ${lead.name}`,
    status: "Open",
    priority: "Normal",
    dueAt: new Date(Date.now() + 14 * 86400000).toISOString(),
    note: INTERNAL_DEAL_CHECKLIST.map((t, i) => `${i + 1}. ${t}`).join("\n"),
    createdById: actorId ?? lead.memberId,
  });
  return { dealTask: created, created: true };
}

async function resolveOrCreateBuyerLead(input: {
  clientId?: number | null;
  leadId?: number | null;
  actorId?: number | null;
  autoCreateForClient: boolean;
}): Promise<{
  clientId: number | null;
  lead: LeadRow | null;
  createdLeadId?: number;
  createdDealTaskId?: number;
}> {
  if (input.leadId) {
    const lead = await findLeadById(input.leadId);
    if (!lead) throw new UnitStoreError("Buyer lead not found.", 404);
    const resolvedClientId = input.clientId ?? lead.clientId ?? null;
    if (resolvedClientId) {
      const client = await findClientById(resolvedClientId);
      if (!client) throw new UnitStoreError("Buyer client not found.", 404);
    }
    return { clientId: resolvedClientId, lead };
  }

  if (input.clientId) {
    const client = await findClientById(input.clientId);
    if (!client) throw new UnitStoreError("Buyer client not found.", 404);
    const leads = await listLeads(client.ownerId || input.actorId || 1);
    const existingLead = leads.find(
      (l) =>
        l.clientId === client.id &&
        normalizeStage(l.stage) !== "Cancelled",
    );
    if (existingLead) {
      return { clientId: client.id, lead: existingLead };
    }
    if (!input.autoCreateForClient) {
      return { clientId: client.id, lead: null };
    }
    const now = new Date().toISOString();
    const createdLead = await createLead({
      name: client.name,
      email: client.email,
      phone: client.phone,
      source: client.source || "Manual",
      stage: "New",
      budget: client.budget,
      location: client.location,
      beds: client.beds,
      area: client.area,
      memberId: client.ownerId || input.actorId || 1,
      color: client.color || "sage",
      clientId: client.id,
      unread: false,
      consent: client.consent,
      demo: client.demo,
      externalId: null,
      lastInboundAt: null,
      lastContactAt: now,
      lastFollowupAt: null,
      stageUpdatedAt: now,
    });
    const { dealTask, created: dealTaskCreated } = await openDealTaskForLead(
      createdLead,
      input.actorId,
    );
    return {
      clientId: client.id,
      lead: createdLead,
      createdLeadId: createdLead.id,
      ...(dealTaskCreated ? { createdDealTaskId: dealTask.id } : {}),
    };
  }

  return { clientId: null, lead: null };
}

function unitDuplicateKey(
  propertyId: number,
  tower: string,
  unitNo: string,
): string {
  return `${propertyId}::${tower.trim().toLowerCase()}::${unitNo.trim().toLowerCase()}`;
}

export async function listUnits(): Promise<UnitView[]> {
  if (!sheetsConfigured()) return [];
  const rows = await getRows("Units");
  return rows.map((r, i) => rowToUnit(r, i)).sort((a, b) => a.id - b.id);
}

export async function findUnitById(id: number): Promise<UnitView | null> {
  const rows = await listUnits();
  return rows.find((u) => u.id === id) ?? null;
}

export async function saveUnit(input: SaveUnitInput): Promise<UnitView> {
  const savedUnit = await withSheetLock("tab:Units", async () => {
    const rows = await getRows("Units");
    const now = new Date().toISOString();

    if (input.id !== undefined && input.id !== null && input.id > 0) {
      const cur = rows.find((r) => numVal(r.id, 0) === input.id);
      if (!cur) throw new UnitStoreError("Unit not found.", 404);

      const curVer = Math.max(1, numVal(cur.lock_version, 1));
      if (
        input.expectedLockVersion !== undefined &&
        input.expectedLockVersion !== null &&
        curVer !== input.expectedLockVersion
      ) {
        throw new UnitConflictError(
          `Unit was modified by another request (expected version ${input.expectedLockVersion}, found ${curVer}).`,
        );
      }

      const nextPropertyId = input.propertyId ?? numVal(cur.property_id, 0);
      const nextTower = input.tower !== undefined ? input.tower : (cur.tower || "");
      const nextUnitNo =
        input.unitNo !== undefined ? input.unitNo.trim() : (cur.unit_no || "").trim();
      if (!nextUnitNo) throw new UnitStoreError("Enter a unit number.", 400);

      const targetKey = unitDuplicateKey(nextPropertyId, nextTower, nextUnitNo);
      if (
        rows.some(
          (r) =>
            numVal(r.id, 0) !== input.id &&
            unitDuplicateKey(
              numVal(r.property_id, 0),
              r.tower || "",
              r.unit_no || "",
            ) === targetKey,
        )
      ) {
        throw new UnitConflictError(
          `Unit ${nextUnitNo}${nextTower ? ` (${nextTower})` : ""} already exists for this project.`,
        );
      }

      const upd: Record<string, unknown> = {
        lock_version: curVer + 1,
        updated_at: now,
      };
      if (input.propertyId !== undefined) upd.property_id = input.propertyId;
      if (input.developerId !== undefined) upd.developer_id = input.developerId ?? "";
      if (input.agreementId !== undefined) upd.agreement_id = input.agreementId ?? "";
      if (input.unitNo !== undefined) upd.unit_no = nextUnitNo;
      if (input.tower !== undefined) upd.tower = input.tower;
      if (input.floor !== undefined) upd.floor = input.floor;
      if (input.config !== undefined) upd.config = input.config;
      if (input.carpetSqft !== undefined) upd.carpet_sqft = input.carpetSqft;
      if (input.superBuiltupArea !== undefined) upd.super_builtup_area = input.superBuiltupArea;
      if (input.facing !== undefined) upd.facing = input.facing;
      if (input.basePrice !== undefined) upd.base_price = input.basePrice;
      if (input.floorRise !== undefined) upd.floor_rise = input.floorRise;
      if (input.plcAmount !== undefined) upd.plc_amount = input.plcAmount;
      if (input.otherCharges !== undefined) upd.other_charges = input.otherCharges;
      if (input.listPrice !== undefined) upd.list_price = input.listPrice;
      if (input.projectName !== undefined) upd.project_name = input.projectName;
      if (input.reraNumber !== undefined) upd.rera_number = input.reraNumber;
      if (input.notes !== undefined) upd.notes = input.notes;

      const saved = await updateRowById("Units", String(input.id), upd);
      return rowToUnit(saved ?? cur);
    }

    const propertyId = Number(input.propertyId ?? 0);
    if (!Number.isInteger(propertyId) || propertyId <= 0) {
      throw new UnitStoreError("Select a property project.", 400);
    }
    const unitNo = String(input.unitNo ?? "").trim();
    if (!unitNo) throw new UnitStoreError("Enter a unit number.", 400);

    const prop = (await getRows("Properties")).find(
      (r) => numVal(r.id, 0) === propertyId,
    );
    if (!prop) throw new UnitStoreError("Property not found.", 404);

    const tower = input.tower || "";
    const targetKey = unitDuplicateKey(propertyId, tower, unitNo);
    if (
      rows.some(
        (r) =>
          unitDuplicateKey(
            numVal(r.property_id, 0),
            r.tower || "",
            r.unit_no || "",
          ) === targetKey,
      )
    ) {
      throw new UnitConflictError(
        `Unit ${unitNo}${tower ? ` (${tower})` : ""} already exists for this project.`,
      );
    }

    const basePrice = Number(input.basePrice ?? 0) || 0;
    const floorRise = Number(input.floorRise ?? 0) || 0;
    const plcAmount = Number(input.plcAmount ?? 0) || 0;
    const otherCharges = Number(input.otherCharges ?? 0) || 0;
    const componentSum = basePrice + floorRise + plcAmount + otherCharges;
    const listPrice =
      input.listPrice !== undefined && input.listPrice > 0
        ? input.listPrice
        : componentSum > 0
          ? componentSum
          : 0;

    const id = nextNumericId(rows);
    const rec: Record<string, unknown> = {
      id,
      property_id: propertyId,
      developer_id: input.developerId ?? intOrNull(prop.developer_id) ?? "",
      agreement_id: input.agreementId ?? "",
      unit_no: unitNo,
      tower,
      floor: input.floor || "",
      config: input.config || "",
      carpet_sqft: input.carpetSqft || "",
      list_price: listPrice || "",
      status: "Available",
      buyer_lead_id: "",
      booked_at: "",
      sold_at: "",
      agreement_value: "",
      commission_status: "",
      commission_amount: "",
      notes: input.notes || "",
      created_at: now,
      updated_at: now,
      project_name: input.projectName || prop.project_name || prop.title || "",
      rera_number: input.reraNumber || prop.rera_number || "",
      super_builtup_area: input.superBuiltupArea || "",
      facing: input.facing || "",
      base_price: basePrice || "",
      floor_rise: floorRise || "",
      plc_amount: plcAmount || "",
      other_charges: otherCharges || "",
      client_id: "",
      quotation_id: "",
      hold_expires_at: "",
      collection_milestone: "None",
      collection_verified_at: "",
      collection_verified_by: "",
      lock_version: 1,
    };

    await appendRow("Units", rec);
    return rowToUnit(
      Object.fromEntries(
        Object.entries(rec).map(([k, v]) => [k, v === undefined || v === null ? "" : String(v)]),
      ),
    );
  });

  if (
    input.category !== undefined ||
    input.type !== undefined ||
    input.description !== undefined ||
    input.amenities !== undefined ||
    input.paymentMilestones !== undefined
  ) {
    const det = await upsertUnitDetail(savedUnit.id, {
      category: input.category,
      type: input.type,
      description: input.description,
      amenities: input.amenities,
      paymentMilestones: input.paymentMilestones,
    });
    return {
      ...savedUnit,
      ...(det.category ? { category: det.category } : {}),
      ...(det.type ? { type: det.type } : {}),
      ...(det.description ? { description: det.description } : {}),
      ...(det.amenities.length ? { amenities: det.amenities } : {}),
      ...(det.paymentMilestones.length
        ? { paymentMilestones: det.paymentMilestones }
        : {}),
    };
  }

  return savedUnit;
}

export async function bulkCreateUnitsSheet(
  propertyId: number,
  items: Array<Partial<SaveUnitInput> & { unitNo?: string }>,
): Promise<{
  created: number;
  failed: number;
  errors: Array<{ row: number; reason: string }>;
  units: UnitView[];
}> {
  return withSheetLock("tab:Units", async () => {
    const prop = (await getRows("Properties")).find(
      (r) => numVal(r.id, 0) === propertyId,
    );
    if (!prop) throw new UnitStoreError("Property not found.", 404);

    const rows = await getRows("Units");
    let nextId = nextNumericId(rows);
    const seenKeys = new Set(
      rows.map((r) =>
        unitDuplicateKey(
          numVal(r.property_id, 0),
          r.tower || "",
          r.unit_no || "",
        ),
      ),
    );
    const inserts: Record<string, unknown>[] = [];
    const createdUnits: UnitView[] = [];
    const errors: Array<{ row: number; reason: string }> = [];
    const now = new Date().toISOString();

    items.slice(0, 500).forEach((it, idx) => {
      const unitNo = String(it.unitNo ?? "").trim();
      if (!unitNo) {
        errors.push({ row: idx + 1, reason: "Missing unit number" });
        return;
      }
      const tower = String(it.tower ?? "").trim();
      const basePrice = Number(it.basePrice ?? 0) || 0;
      const floorRise = Number(it.floorRise ?? 0) || 0;
      const plcAmount = Number(it.plcAmount ?? 0) || 0;
      const otherCharges = Number(it.otherCharges ?? 0) || 0;
      const componentSum = basePrice + floorRise + plcAmount + otherCharges;
      const rawPrice =
        it.listPrice !== undefined && it.listPrice !== null
          ? Number(it.listPrice)
          : componentSum;
      if (!Number.isFinite(rawPrice) || rawPrice < 0) {
        errors.push({ row: idx + 1, reason: "Invalid price" });
        return;
      }
      const key = unitDuplicateKey(propertyId, tower, unitNo);
      if (seenKeys.has(key)) {
        errors.push({ row: idx + 1, reason: `Duplicate unit ${unitNo}` });
        return;
      }
      seenKeys.add(key);

      const id = nextId++;
      const rec: Record<string, unknown> = {
        id,
        property_id: propertyId,
        developer_id: it.developerId ?? intOrNull(prop.developer_id) ?? "",
        agreement_id: it.agreementId ?? "",
        unit_no: unitNo,
        tower,
        floor: it.floor || "",
        config: it.config || "",
        carpet_sqft: it.carpetSqft || "",
        list_price: rawPrice || "",
        status: "Available",
        buyer_lead_id: "",
        booked_at: "",
        sold_at: "",
        agreement_value: "",
        commission_status: "",
        commission_amount: "",
        notes: it.notes || "",
        created_at: now,
        updated_at: now,
        project_name: it.projectName || prop.project_name || prop.title || "",
        rera_number: it.reraNumber || prop.rera_number || "",
        super_builtup_area: it.superBuiltupArea || "",
        facing: it.facing || "",
        base_price: basePrice || "",
        floor_rise: floorRise || "",
        plc_amount: plcAmount || "",
        other_charges: otherCharges || "",
        client_id: "",
        quotation_id: "",
        hold_expires_at: "",
        collection_milestone: "None",
        collection_verified_at: "",
        collection_verified_by: "",
        lock_version: 1,
      };
      inserts.push(rec);
      createdUnits.push(
        rowToUnit(
          Object.fromEntries(
            Object.entries(rec).map(([k, v]) => [
              k,
              v === undefined || v === null ? "" : String(v),
            ]),
          ),
        ),
      );
    });

    if (inserts.length > 0) {
      await appendRows("Units", inserts);
    }
    return {
      created: inserts.length,
      failed: errors.length,
      errors,
      units: createdUnits,
    };
  });
}

async function bookUnitLocked(input: {
  unitId: number;
  leadId: number;
  clientId?: number | null;
  quotationId?: number | null;
  agreementValue?: number;
  expectedLockVersion?: number;
  actorId?: number | null;
}): Promise<UnitView> {
  const unitRows = await getRows("Units");
  const cur = unitRows.find((r) => numVal(r.id, 0) === input.unitId);
  if (!cur) throw new UnitStoreError("Unit not found.", 404);

  const status = (cur.status || "Available").trim();
  if (status !== "Available" && status !== "On hold") {
    throw new UnitConflictError(
      `Unit ${cur.unit_no || input.unitId} is already ${status}.`,
    );
  }

  const curVer = Math.max(1, numVal(cur.lock_version, 1));
  if (
    input.expectedLockVersion !== undefined &&
    input.expectedLockVersion !== null &&
    curVer !== input.expectedLockVersion
  ) {
    throw new UnitConflictError(
      `Unit lock version mismatch (expected ${input.expectedLockVersion}, found ${curVer}).`,
    );
  }

  const leadRows = await getRows("Leads");
  const leadRow = leadRows.find((l) => numVal(l.id, 0) === input.leadId);
  if (!leadRow) throw new UnitStoreError("Buyer lead not found.", 404);

  const propertyId = numVal(cur.property_id, 0);
  const propRow = (await getRows("Properties")).find(
    (p) => numVal(p.id, 0) === propertyId,
  );

  const resolvedClientId =
    input.clientId !== undefined && input.clientId !== null
      ? input.clientId
      : intOrNull(leadRow.client_id);

  const listPrice = numVal(cur.list_price, 0);
  const curAgVal = numVal(cur.agreement_value, 0);
  const propPrice = numVal(propRow?.price, 0);
  const agreementValue =
    input.agreementValue && input.agreementValue > 0
      ? input.agreementValue
      : curAgVal || listPrice || propPrice;
  const basePrice = numVal(cur.base_price, 0) || listPrice || agreementValue;

  let quotationId = input.quotationId ?? null;
  if (!quotationId) {
    const ref = `EST-Q-U${input.unitId}-${Date.now().toString(36).toUpperCase().slice(-5)}`;
    const { quotation } = await createQuotation(
      {
        reference: ref,
        clientId: resolvedClientId ?? 0,
        propertyId: propertyId > 0 ? propertyId : null,
        lenderId: null,
        vertical: "Real estate",
        status: "Accepted",
        propertyValue: agreementValue,
        loanAmount: 0,
        subtotal: agreementValue,
        taxTotal: 0,
        grandTotal: agreementValue,
        cashRequirement: agreementValue,
        invoiceNumber: "",
        invoiceId: null,
        commissionInvoiceId: null,
        validUntil: null,
        note: `Unit ${cur.unit_no || input.unitId} booking quotation`,
        createdById: input.actorId ?? null,
        unitId: input.unitId,
        basePrice,
      },
      [
        {
          category: "Property",
          label: "Agreement value",
          detail: `Unit ${cur.unit_no || input.unitId}`,
          amount: agreementValue,
          gstBps: 0,
          sortOrder: 0,
        },
      ],
    );
    quotationId = quotation.id;
  }

  const now = new Date().toISOString();
  const nextVer = curVer + 1;
  const savedUnit = await updateRowById("Units", String(input.unitId), {
    status: "Booked",
    buyer_lead_id: input.leadId,
    client_id: resolvedClientId ?? "",
    quotation_id: quotationId ?? "",
    booked_at: now,
    agreement_value: agreementValue,
    hold_expires_at: "",
    lock_version: nextVer,
    updated_at: now,
  });

  await updateRowById("Leads", String(input.leadId), {
    active_unit_id: input.unitId,
    unit_id: input.unitId,
    booking_date: now,
  });

  return rowToUnit(savedUnit ?? cur);
}

export async function bookUnitAtomic(input: {
  unitId: number;
  leadId: number;
  clientId?: number | null;
  quotationId?: number | null;
  agreementValue?: number;
  expectedLockVersion?: number;
  actorId?: number | null;
}): Promise<UnitView> {
  return withSheetLock("tab:Units", () => bookUnitLocked(input));
}

async function sellUnitLocked(input: {
  unitId: number;
  agreementValue?: number;
  expectedLockVersion?: number;
  actorId?: number | null;
}): Promise<UnitView> {
  const unitRows = await getRows("Units");
  const cur = unitRows.find((r) => numVal(r.id, 0) === input.unitId);
  if (!cur) throw new UnitStoreError("Unit not found.", 404);

  if ((cur.status || "").trim() !== "Booked") {
    throw new UnitConflictError(
      `Only a Booked unit can be marked Sold (current status: ${cur.status || "Available"}).`,
    );
  }

  const curVer = Math.max(1, numVal(cur.lock_version, 1));
  if (
    input.expectedLockVersion !== undefined &&
    input.expectedLockVersion !== null &&
    curVer !== input.expectedLockVersion
  ) {
    throw new UnitConflictError(
      `Unit lock version mismatch (expected ${input.expectedLockVersion}, found ${curVer}).`,
    );
  }

  const now = new Date().toISOString();
  const nextVer = curVer + 1;
  const upd: Record<string, unknown> = {
    status: "Sold",
    sold_at: now,
    lock_version: nextVer,
    updated_at: now,
  };
  if (input.agreementValue && input.agreementValue > 0) {
    upd.agreement_value = input.agreementValue;
  }

  const saved = await updateRowById("Units", String(input.unitId), upd);
  const buyerLeadId = intOrNull(cur.buyer_lead_id);
  if (buyerLeadId) {
    await updateRowById("Leads", String(buyerLeadId), {
      closed_at: now,
    });
  }

  return rowToUnit(saved ?? cur);
}

export async function sellUnitAtomic(input: {
  unitId: number;
  agreementValue?: number;
  expectedLockVersion?: number;
  actorId?: number | null;
}): Promise<UnitView> {
  return withSheetLock("tab:Units", () => sellUnitLocked(input));
}

async function releaseUnitLocked(input: {
  unitId: number;
  reason: string;
  expectedLockVersion?: number;
  actorId?: number | null;
  allowFromSold?: boolean;
}): Promise<UnitView> {
  const reason = String(input.reason ?? "").trim();
  if (reason.length < 5) {
    throw new UnitStoreError(
      "Release reason must be at least 5 characters.",
      400,
    );
  }

  const unitRows = await getRows("Units");
  const cur = unitRows.find((r) => numVal(r.id, 0) === input.unitId);
  if (!cur) throw new UnitStoreError("Unit not found.", 404);

  const curStatus = (cur.status || "").trim();
  if (curStatus !== "Booked" && !(input.allowFromSold && curStatus === "Sold")) {
    throw new UnitConflictError(
      `Only a Booked unit can be released (current status: ${cur.status || "Available"}).`,
    );
  }

  const curVer = Math.max(1, numVal(cur.lock_version, 1));
  if (
    input.expectedLockVersion !== undefined &&
    input.expectedLockVersion !== null &&
    curVer !== input.expectedLockVersion
  ) {
    throw new UnitConflictError(
      `Unit lock version mismatch (expected ${input.expectedLockVersion}, found ${curVer}).`,
    );
  }

  const quotationId = intOrNull(cur.quotation_id);
  const now = new Date().toISOString();

  if (quotationId) {
    const foundQuote = await findQuotationById(quotationId);
    if (foundQuote) {
      const { invoices } = await listInvoices();
      const linkedIds = [
        foundQuote.quotation.invoiceId,
        foundQuote.quotation.commissionInvoiceId,
      ].filter((x): x is number => typeof x === "number" && x > 0);

      const activeInvoice = invoices.find(
        (inv) => linkedIds.includes(inv.id) && inv.status !== "Cancelled",
      );
      if (activeInvoice) {
        throw new UnitConflictError(
          `Cannot release unit: linked quotation ${foundQuote.quotation.reference} has active invoice ${activeInvoice.number}. Cancel the invoice first.`,
        );
      }

      await updateQuotation(quotationId, {
        status: "Cancelled",
        updatedAt: now,
      });
    }
  }

  const nextVer = curVer + 1;
  const buyerLeadId = intOrNull(cur.buyer_lead_id);
  const clientId = intOrNull(cur.client_id);

  const saved = await updateRowById("Units", String(input.unitId), {
    status: "Available",
    buyer_lead_id: "",
    client_id: "",
    quotation_id: "",
    booked_at: "",
    sold_at: "",
    agreement_value: "",
    agreement_id: "",
    commission_status: "",
    commission_amount: "",
    hold_expires_at: "",
    collection_milestone: "None",
    collection_verified_at: "",
    collection_verified_by: "",
    lock_version: nextVer,
    updated_at: now,
  });

  if (buyerLeadId) {
    await updateRowById("Leads", String(buyerLeadId), {
      active_unit_id: "",
      unit_id: "",
      booking_date: "",
      closed_at: "",
    });
  }

  const actor = input.actorId ? await findMemberById(input.actorId) : null;
  await addAudit(
    input.actorId ?? null,
    actor?.name || "System",
    "Unit released",
    `Unit ${cur.unit_no || input.unitId} released back to Available. Reason: ${reason}`,
  );

  if (buyerLeadId) {
    await createActivity({
      leadId: buyerLeadId,
      clientId,
      memberId: input.actorId ?? null,
      kind: "event",
      body: `Unit ${cur.unit_no || input.unitId} booking released. Reason: ${reason}`,
      status: "Recorded",
      externalId: null,
    });
  }

  return rowToUnit(saved ?? cur);
}

export async function releaseUnitAtomic(input: {
  unitId: number;
  reason: string;
  expectedLockVersion?: number;
  actorId?: number | null;
}): Promise<UnitView> {
  return withSheetLock("tab:Units", () => releaseUnitLocked(input));
}

async function holdUnitLocked(input: {
  unitId: number;
  holdExpiresAt?: string;
  expectedLockVersion?: number;
  targetStatus?: "On hold" | "Available";
  buyerLeadId?: number | null;
  clientId?: number | null;
}): Promise<UnitView> {
  const unitRows = await getRows("Units");
  const cur = unitRows.find((r) => numVal(r.id, 0) === input.unitId);
  if (!cur) throw new UnitStoreError("Unit not found.", 404);

  const status = (cur.status || "Available").trim();
  if (status !== "Available" && status !== "On hold") {
    throw new UnitConflictError(
      `Cannot hold or unhold a unit with status ${status}.`,
    );
  }

  const curVer = Math.max(1, numVal(cur.lock_version, 1));
  if (
    input.expectedLockVersion !== undefined &&
    input.expectedLockVersion !== null &&
    curVer !== input.expectedLockVersion
  ) {
    throw new UnitConflictError(
      `Unit lock version mismatch (expected ${input.expectedLockVersion}, found ${curVer}).`,
    );
  }

  const nextStatus =
    input.targetStatus ?? (status === "Available" ? "On hold" : "Available");
  const now = new Date().toISOString();
  const upd: Record<string, unknown> = {
    status: nextStatus,
    hold_expires_at:
      nextStatus === "On hold" ? (input.holdExpiresAt || "") : "",
    lock_version: curVer + 1,
    updated_at: now,
  };
  if (nextStatus === "Available") {
    upd.buyer_lead_id = "";
    upd.client_id = "";
  } else {
    if (input.buyerLeadId !== undefined) {
      upd.buyer_lead_id = input.buyerLeadId ?? "";
    }
    if (input.clientId !== undefined) {
      upd.client_id = input.clientId ?? "";
    }
  }
  const saved = await updateRowById("Units", String(input.unitId), upd);

  return rowToUnit(saved ?? cur);
}

export async function holdUnitAtomic(input: {
  unitId: number;
  holdExpiresAt?: string;
  expectedLockVersion?: number;
}): Promise<UnitView> {
  return withSheetLock("tab:Units", () => holdUnitLocked(input));
}

async function isUnitOwnedByDifferentBuyer(
  curUnit: { clientId: number | null; buyerLeadId: number | null },
  input: { clientId?: number | null; leadId?: number | null },
): Promise<boolean> {
  const leadId = input.leadId ?? null;
  const clientId = input.clientId ?? null;

  if (leadId) {
    if (curUnit.buyerLeadId !== null && leadId !== curUnit.buyerLeadId) {
      return true;
    }
    if (curUnit.buyerLeadId === null && curUnit.clientId !== null) {
      const incomingLead = await findLeadById(leadId);
      if (!incomingLead || incomingLead.clientId !== curUnit.clientId) {
        return true;
      }
    }
  }

  if (clientId) {
    if (curUnit.clientId !== null && clientId !== curUnit.clientId) {
      return true;
    }
    if (curUnit.clientId === null && curUnit.buyerLeadId !== null) {
      const bookedLead = await findLeadById(curUnit.buyerLeadId);
      if (
        (!bookedLead || bookedLead.clientId !== clientId) &&
        (!leadId || leadId !== curUnit.buyerLeadId)
      ) {
        return true;
      }
    }
  }

  return false;
}

export async function syncUnitStatusAtomic(input: {
  unitId: number;
  status: UnitStatus;
  clientId?: number | null;
  leadId?: number | null;
  agreementValue?: number;
  holdExpiresAt?: string;
  reason?: string;
  expectedLockVersion?: number;
  actorId?: number | null;
  allowFromSold?: boolean;
}): Promise<UnitView> {
  return withSheetLock("tab:Units", async () => {
    const unitRows = await getRows("Units");
    const cur = unitRows.find((r) => numVal(r.id, 0) === input.unitId);
    if (!cur) throw new UnitStoreError("Unit not found.", 404);

    const curVer = Math.max(1, numVal(cur.lock_version, 1));
    if (
      input.expectedLockVersion !== undefined &&
      input.expectedLockVersion !== null &&
      curVer !== input.expectedLockVersion
    ) {
      throw new UnitConflictError(
        `Unit lock version mismatch (expected ${input.expectedLockVersion}, found ${curVer}).`,
      );
    }

    const curUnit = rowToUnit(cur);
    const curStatus = curUnit.status;
    const targetStatus = input.status;
    const now = new Date().toISOString();
    const actor = input.actorId ? await findMemberById(input.actorId) : null;

    if (targetStatus === "On hold") {
      if (curStatus === "Booked" || curStatus === "Sold") {
        throw new UnitConflictError(
          `Cannot place a ${curStatus} unit on hold.`,
        );
      }
      const { clientId: resolvedClientId, lead } =
        await resolveOrCreateBuyerLead({
          clientId: input.clientId,
          leadId: input.leadId,
          actorId: input.actorId,
          autoCreateForClient: false,
        });
      if (curStatus === "On hold") {
        const existingLeadId = curUnit.buyerLeadId;
        const existingClientId = curUnit.clientId;
        if (lead && existingLeadId && lead.id !== existingLeadId) {
          throw new UnitConflictError(
            `Unit ${curUnit.unitNo} is already on hold for another buyer.`,
          );
        }
        if (
          resolvedClientId &&
          existingClientId &&
          resolvedClientId !== existingClientId
        ) {
          throw new UnitConflictError(
            `Unit ${curUnit.unitNo} is already on hold for another buyer.`,
          );
        }
        if (resolvedClientId && existingLeadId) {
          const existingLead = await findLeadById(existingLeadId);
          if (!existingLead || existingLead.clientId !== resolvedClientId) {
            throw new UnitConflictError(
              `Unit ${curUnit.unitNo} is already on hold for another buyer.`,
            );
          }
        }
        if (lead && existingClientId && lead.clientId !== existingClientId) {
          throw new UnitConflictError(
            `Unit ${curUnit.unitNo} is already on hold for another buyer.`,
          );
        }
      }
      const saved = await holdUnitLocked({
        unitId: input.unitId,
        targetStatus: "On hold",
        holdExpiresAt: input.holdExpiresAt,
        buyerLeadId: lead?.id ?? curUnit.buyerLeadId ?? undefined,
        clientId: resolvedClientId ?? curUnit.clientId ?? undefined,
        expectedLockVersion: curVer,
      });
      await addAudit(
        input.actorId ?? null,
        actor?.name || "System",
        "Unit status synced",
        `Unit ${saved.unitNo} → On hold.`,
      );
      return saved;
    }

    if (targetStatus === "Booked") {
      if (curStatus === "Sold") {
        throw new UnitConflictError(
          `Unit ${curUnit.unitNo} is already Sold.`,
        );
      }
      if (!input.clientId && !input.leadId) {
        throw new UnitStoreError(
          "Select a buyer client or lead before booking a unit.",
          400,
        );
      }
      if (curStatus === "Booked") {
        const preCheck = await resolveOrCreateBuyerLead({
          clientId: input.clientId,
          leadId: input.leadId,
          actorId: input.actorId,
          autoCreateForClient: false,
        });
        let sameBuyer =
          (preCheck.lead !== null &&
            curUnit.buyerLeadId !== null &&
            curUnit.buyerLeadId === preCheck.lead.id) ||
          (preCheck.clientId !== null &&
            curUnit.clientId === preCheck.clientId);
        if (
          !sameBuyer &&
          preCheck.clientId !== null &&
          curUnit.clientId === null &&
          curUnit.buyerLeadId !== null
        ) {
          const bookedLead = await findLeadById(curUnit.buyerLeadId);
          if (bookedLead?.clientId === preCheck.clientId) {
            sameBuyer = true;
          }
        }
        if (!sameBuyer) {
          throw new UnitConflictError(
            `Unit ${curUnit.unitNo} is already booked for another buyer.`,
          );
        }
        return curUnit;
      }
      const { clientId: resolvedClientId, lead } =
        await resolveOrCreateBuyerLead({
          clientId: input.clientId,
          leadId: input.leadId,
          actorId: input.actorId,
          autoCreateForClient: true,
        });
      if (!lead) {
        throw new UnitStoreError("Could not resolve buyer lead for booking.", 400);
      }

      const booked = await bookUnitLocked({
        unitId: input.unitId,
        leadId: lead.id,
        clientId: resolvedClientId,
        agreementValue: input.agreementValue,
        expectedLockVersion: curVer,
        actorId: input.actorId,
      });

      const prevStage = normalizeStage(lead.stage);
      const bookedIdx = STAGES.indexOf("Booked");
      const prevIdx = STAGES.indexOf(prevStage as (typeof STAGES)[number]);
      if (
        prevStage === "On hold" ||
        (prevIdx !== -1 && prevIdx < bookedIdx)
      ) {
        await updateRowById("Leads", String(lead.id), {
          stage: "Booked",
          stage_updated_at: now,
        });
        await createStageChange({
          leadId: lead.id,
          fromStage: lead.stage,
          toStage: "Booked",
          reason: `Unit ${booked.unitNo} booked from Buyer Client workspace`,
          actorId: input.actorId ?? null,
          propertyId: booked.propertyId,
          unitId: booked.id,
        });
      }

      await createActivity({
        leadId: lead.id,
        clientId: resolvedClientId,
        memberId: input.actorId ?? null,
        kind: "event",
        body: `Unit ${booked.unitNo} booked for ${lead.name} by ${actor?.name || "System"}.`,
        status: "Recorded",
        externalId: null,
      });
      await addAudit(
        input.actorId ?? null,
        actor?.name || "System",
        "Unit status synced",
        `Unit ${booked.unitNo} → Booked for ${lead.name}.`,
      );
      return booked;
    }

    if (targetStatus === "Sold") {
      if (curStatus === "Sold") {
        if (await isUnitOwnedByDifferentBuyer(curUnit, input)) {
          throw new UnitConflictError(
            `Unit ${curUnit.unitNo} is already sold to another buyer.`,
          );
        }
        return curUnit;
      }

      if (curStatus === "Booked") {
        if (await isUnitOwnedByDifferentBuyer(curUnit, input)) {
          throw new UnitConflictError(
            `Unit ${curUnit.unitNo} is booked for another buyer.`,
          );
        }

        const sold = await sellUnitLocked({
          unitId: input.unitId,
          agreementValue: input.agreementValue,
          expectedLockVersion: curVer,
          actorId: input.actorId,
        });

        if (sold.buyerLeadId) {
          const lead = await findLeadById(sold.buyerLeadId);
          if (lead && normalizeStage(lead.stage) !== "Deal closed") {
            await updateRowById("Leads", String(lead.id), {
              stage: "Deal closed",
              stage_updated_at: now,
            });
            await createStageChange({
              leadId: lead.id,
              fromStage: lead.stage,
              toStage: "Deal closed",
              reason: `Unit ${sold.unitNo} marked Sold from Buyer Client workspace`,
              actorId: input.actorId ?? null,
              propertyId: sold.propertyId,
              unitId: sold.id,
            });
          }
          await createActivity({
            leadId: sold.buyerLeadId,
            clientId: sold.clientId,
            memberId: input.actorId ?? null,
            kind: "event",
            body: `Unit ${sold.unitNo} marked Sold by ${actor?.name || "System"}.`,
            status: "Recorded",
            externalId: null,
          });
        }
        await addAudit(
          input.actorId ?? null,
          actor?.name || "System",
          "Unit status synced",
          `Unit ${sold.unitNo} → Sold.`,
        );
        return sold;
      }

      // Direct Available / On hold -> Sold in a single lock & single lock_version increment
      if (!input.clientId && !input.leadId) {
        throw new UnitStoreError(
          "Select a buyer client or lead before marking a unit Sold.",
          400,
        );
      }
      const { clientId: resolvedClientId, lead } =
        await resolveOrCreateBuyerLead({
          clientId: input.clientId,
          leadId: input.leadId,
          actorId: input.actorId,
          autoCreateForClient: true,
        });
      if (!lead) {
        throw new UnitStoreError("Could not resolve buyer lead for sale.", 400);
      }

      const propertyId = numVal(cur.property_id, 0);
      const propRow = (await getRows("Properties")).find(
        (p) => numVal(p.id, 0) === propertyId,
      );
      const listPrice = numVal(cur.list_price, 0);
      const curAgVal = numVal(cur.agreement_value, 0);
      const propPrice = numVal(propRow?.price, 0);
      const agreementValue =
        input.agreementValue && input.agreementValue > 0
          ? input.agreementValue
          : curAgVal || listPrice || propPrice;
      const basePrice =
        numVal(cur.base_price, 0) || listPrice || agreementValue;

      const ref = `EST-Q-U${input.unitId}-${Date.now().toString(36).toUpperCase().slice(-5)}`;
      const { quotation } = await createQuotation(
        {
          reference: ref,
          clientId: resolvedClientId ?? 0,
          propertyId: propertyId > 0 ? propertyId : null,
          lenderId: null,
          vertical: "Real estate",
          status: "Accepted",
          propertyValue: agreementValue,
          loanAmount: 0,
          subtotal: agreementValue,
          taxTotal: 0,
          grandTotal: agreementValue,
          cashRequirement: agreementValue,
          invoiceNumber: "",
          invoiceId: null,
          commissionInvoiceId: null,
          validUntil: null,
          note: `Unit ${curUnit.unitNo || input.unitId} direct sale quotation`,
          createdById: input.actorId ?? null,
          unitId: input.unitId,
          basePrice,
        },
        [
          {
            category: "Property",
            label: "Agreement value",
            detail: `Unit ${curUnit.unitNo || input.unitId}`,
            amount: agreementValue,
            gstBps: 0,
            sortOrder: 0,
          },
        ],
      );

      const savedUnit = await updateRowById("Units", String(input.unitId), {
        status: "Sold",
        buyer_lead_id: lead.id,
        client_id: resolvedClientId ?? "",
        quotation_id: quotation.id,
        booked_at: now,
        sold_at: now,
        agreement_value: agreementValue,
        hold_expires_at: "",
        lock_version: curVer + 1,
        updated_at: now,
      });

      const prevStage = lead.stage;
      await updateRowById("Leads", String(lead.id), {
        active_unit_id: input.unitId,
        unit_id: input.unitId,
        booking_date: now,
        closed_at: now,
        stage: "Deal closed",
        stage_updated_at: now,
      });
      await createStageChange({
        leadId: lead.id,
        fromStage: prevStage,
        toStage: "Deal closed",
        reason: `Unit ${curUnit.unitNo} sold directly from Buyer Client workspace`,
        actorId: input.actorId ?? null,
        propertyId: propertyId > 0 ? propertyId : null,
        unitId: input.unitId,
      });
      await createActivity({
        leadId: lead.id,
        clientId: resolvedClientId,
        memberId: input.actorId ?? null,
        kind: "event",
        body: `Unit ${curUnit.unitNo} sold to ${lead.name} by ${actor?.name || "System"}.`,
        status: "Recorded",
        externalId: null,
      });
      await addAudit(
        input.actorId ?? null,
        actor?.name || "System",
        "Unit status synced",
        `Unit ${curUnit.unitNo} → Sold to ${lead.name}.`,
      );
      return rowToUnit(savedUnit ?? cur);
    }

    // targetStatus === "Available"
    if (curStatus === "Available") {
      return curUnit;
    }
    if (curStatus === "On hold") {
      const saved = await holdUnitLocked({
        unitId: input.unitId,
        targetStatus: "Available",
        expectedLockVersion: curVer,
      });
      await addAudit(
        input.actorId ?? null,
        actor?.name || "System",
        "Unit status synced",
        `Unit ${saved.unitNo} → Available (hold cleared).`,
      );
      return saved;
    }
    if (curStatus === "Booked") {
      const reason =
        (input.reason || "").trim() || "Released from Buyer Client workspace";
      return releaseUnitLocked({
        unitId: input.unitId,
        reason,
        expectedLockVersion: curVer,
        actorId: input.actorId,
      });
    }
    // curStatus === "Sold"
    if (!input.allowFromSold) {
      throw new UnitStoreError(
        "Only Master can reverse a Sold unit back to Available.",
        403,
      );
    }
    const reason = (input.reason || "").trim();
    if (reason.length < 5) {
      throw new UnitStoreError(
        "Reason for reversing a Sold unit must be at least 5 characters.",
        400,
      );
    }
    return releaseUnitLocked({
      unitId: input.unitId,
      reason,
      expectedLockVersion: curVer,
      actorId: input.actorId,
      allowFromSold: true,
    });
  });
}

export interface CreatePropertyWithUnitsInput {
  property: {
    name: string;
    projectName?: string;
    category: string;
    type: string;
    location: string;
    city: string;
    developerId?: number | null;
    reraNumber?: string;
    phase?: string;
    possession?: string;
    price: number;
    beds: number;
    baths: number;
    area: number;
    carpetArea: number;
    description: string;
    image: string;
    available: boolean;
    totalFloors: number;
    amenities: string[];
    paymentMilestones: PaymentMilestone[];
    floorPlan: FloorPlanEntry[];
  };
  units: Array<{
    unitNo: string;
    tower: string;
    floor: string;
    category: string;
    type: string;
    config: string;
    carpetSqft: number;
    superBuiltupArea: number;
    facing: string;
    basePrice: number;
    floorRise: number;
    plcAmount: number;
    otherCharges: number;
    listPrice: number;
    status: UnitStatus;
    description: string;
    amenities: string[];
    paymentMilestones: PaymentMilestone[];
    notes: string;
    buyerLeadId: number | null;
    clientId: number | null;
    agreementValue: number;
    holdExpiresAt: string;
  }>;
  actorId: number | null;
  actorName: string;
}

export async function createPropertyWithUnits(
  input: CreatePropertyWithUnitsInput,
): Promise<{ property: PropertyRow; units: UnitView[] }> {
  const { property: pIn, units: unitsIn, actorId, actorName } = input;
  if (!unitsIn.length || unitsIn.length > 500) {
    throw new UnitStoreError(
      "Provide between 1 and 500 units.",
      400,
    );
  }

  // Upfront duplicate check on (tower, unitNo)
  const seenKeys = new Set<string>();
  for (const u of unitsIn) {
    const key = `${u.tower.trim().toLowerCase()}::${u.unitNo.trim().toLowerCase()}`;
    if (seenKeys.has(key)) {
      throw new UnitConflictError(
        `Duplicate unit ${u.unitNo}${u.tower ? ` (${u.tower})` : ""} in property payload.`,
      );
    }
    seenKeys.add(key);
  }

  // Upfront buyer presence & existence validation before any sheet write
  for (const u of unitsIn) {
    if ((u.status === "Booked" || u.status === "Sold") && !u.buyerLeadId && !u.clientId) {
      throw new UnitStoreError(
        `Unit ${u.unitNo} is marked ${u.status} and requires a buyer client or lead.`,
        400,
      );
    }
    if (u.buyerLeadId) {
      const lead = await findLeadById(u.buyerLeadId);
      if (!lead) throw new UnitStoreError("Buyer lead not found.", 404);
    }
    if (u.clientId) {
      const client = await findClientById(u.clientId);
      if (!client) throw new UnitStoreError("Buyer client not found.", 404);
    }
  }

  return withSheetLock("tab:Properties", () =>
    withSheetLock("tab:Units", async () => {
      const now = new Date().toISOString();
      let createdPropertyId: number | null = null;
      const createdUnitIds: number[] = [];
      const createdDetailIds: number[] = [];
      const createdQuotationIds: number[] = [];
      const createdLeadIds: number[] = [];
      const createdDealTaskIds: number[] = [];

      try {
        // 0. Resolve/auto-create buyers inside try block so rollback cleans up any new Leads/DealTasks
        const leadCacheByClient = new Map<number, LeadRow>();
        const resolvedBuyers: Array<{
          clientId: number | null;
          lead: LeadRow | null;
        }> = [];

        for (const u of unitsIn) {
          if (u.status === "Booked" || u.status === "Sold") {
            if (!u.buyerLeadId && u.clientId && leadCacheByClient.has(u.clientId)) {
              resolvedBuyers.push({
                clientId: u.clientId,
                lead: leadCacheByClient.get(u.clientId)!,
              });
            } else {
              const resolved = await resolveOrCreateBuyerLead({
                clientId: u.clientId,
                leadId: u.buyerLeadId,
                actorId,
                autoCreateForClient: true,
              });
              if (resolved.createdLeadId) {
                createdLeadIds.push(resolved.createdLeadId);
              }
              if (resolved.createdDealTaskId) {
                createdDealTaskIds.push(resolved.createdDealTaskId);
              }
              if (!resolved.lead) {
                throw new UnitStoreError(
                  `Could not resolve buyer lead for unit ${u.unitNo}.`,
                  400,
                );
              }
              if (resolved.clientId) {
                leadCacheByClient.set(resolved.clientId, resolved.lead);
              }
              resolvedBuyers.push({
                clientId: resolved.clientId,
                lead: resolved.lead,
              });
            }
          } else if (u.status === "On hold" && (u.buyerLeadId || u.clientId)) {
            const resolved = await resolveOrCreateBuyerLead({
              clientId: u.clientId,
              leadId: u.buyerLeadId,
              actorId,
              autoCreateForClient: false,
            });
            resolvedBuyers.push({
              clientId: resolved.clientId,
              lead: resolved.lead,
            });
          } else {
            resolvedBuyers.push({ clientId: null, lead: null });
          }
        }
        // 1. Create Property row
        const propRows = await getRows("Properties");
        const propertyId = nextNumericId(propRows);
        const propertyRecord: PropertyRow = {
          id: propertyId,
          name: pIn.name,
          projectName: pIn.projectName || pIn.name,
          category: pIn.category,
          type: pIn.type,
          location: pIn.location,
          city: pIn.city,
          developerId: pIn.developerId ?? null,
          reraNumber: pIn.reraNumber || "",
          phase: pIn.phase || "",
          possession: pIn.possession || "",
          price: pIn.price,
          beds: pIn.beds,
          baths: pIn.baths,
          area: pIn.area,
          carpetArea: pIn.carpetArea,
          description: pIn.description,
          image: pIn.image,
          available: pIn.available,
          totalFloors: pIn.totalFloors,
          amenities: pIn.amenities,
          paymentMilestones: pIn.paymentMilestones,
          floorPlan: pIn.floorPlan,
        };
        await appendRow("Properties", {
          ...propertyToSheetRecord(propertyRecord),
          created_at: now,
        });
        createdPropertyId = propertyId;

        // 2. Prepare Units, UnitDetails, Quotations, StageChanges, Activities, Leads
        const [unitRows, detailRows, quoteRows, stageRows, activityRows] =
          await Promise.all([
            getRows("Units"),
            getRows("UnitDetails"),
            getRows("Quotations"),
            getRows("StageChanges"),
            getRows("Activities"),
          ]);

        let nextUnitId = nextNumericId(unitRows);
        let nextDetailId = nextNumericId(detailRows);
        let nextQuoteId = nextNumericId(quoteRows);
        let nextStageId = nextNumericId(stageRows);
        let nextActivityId = nextNumericId(activityRows);

        const unitInserts: Record<string, unknown>[] = [];
        const createdUnits: UnitView[] = [];
        const detailInserts: Record<string, unknown>[] = [];
        const quotationInserts: Record<string, unknown>[] = [];
        const stageInserts: Record<string, unknown>[] = [];
        const activityInserts: Record<string, unknown>[] = [];
        const leadUpdatesById = new Map<string, Record<string, unknown>>();

        unitsIn.forEach((u, idx) => {
          const unitId = nextUnitId++;
          createdUnitIds.push(unitId);

          const detailId = nextDetailId++;
          createdDetailIds.push(detailId);

          const buyer = resolvedBuyers[idx];
          const componentSum =
            u.basePrice + u.floorRise + u.plcAmount + u.otherCharges;
          const listPrice =
            u.listPrice > 0 ? u.listPrice : componentSum > 0 ? componentSum : pIn.price;
          const agreementValue =
            u.status === "Booked" || u.status === "Sold"
              ? u.agreementValue > 0
                ? u.agreementValue
                : listPrice
              : 0;

          let quotationId: number | null = null;
          if (u.status === "Booked" || u.status === "Sold") {
            quotationId = nextQuoteId++;
            createdQuotationIds.push(quotationId);
            const ref = `EST-Q-U${unitId}-${Date.now().toString(36).toUpperCase().slice(-5)}`;
            const qItems: QuotationItemRow[] = [
              {
                id: quotationId * 1000 + 1,
                quotationId,
                category: "Property",
                label: "Agreement value",
                detail: `Unit ${u.unitNo}`,
                amount: agreementValue,
                gstBps: 0,
                sortOrder: 0,
              },
            ];
            quotationInserts.push(
              quotationToSheetRecord(
                {
                  id: quotationId,
                  reference: ref,
                  clientId: buyer.clientId ?? 0,
                  propertyId,
                  lenderId: null,
                  vertical: "Real estate",
                  status: "Accepted",
                  propertyValue: agreementValue,
                  loanAmount: 0,
                  subtotal: agreementValue,
                  taxTotal: 0,
                  grandTotal: agreementValue,
                  cashRequirement: agreementValue,
                  invoiceNumber: "",
                  invoiceId: null,
                  commissionInvoiceId: null,
                  validUntil: null,
                  note: `Unit ${u.unitNo} initial ${u.status.toLowerCase()} quotation`,
                  createdById: actorId,
                  createdAt: now,
                  updatedAt: now,
                  unitId,
                  basePrice: u.basePrice || listPrice || agreementValue,
                },
                qItems,
              ),
            );

            if (buyer.lead) {
              const targetStage =
                u.status === "Sold" ? "Deal closed" : "Booked";
              leadUpdatesById.set(String(buyer.lead.id), {
                active_unit_id: unitId,
                unit_id: unitId,
                booking_date: now,
                ...(u.status === "Sold" ? { closed_at: now } : {}),
                stage: targetStage,
                stage_updated_at: now,
              });
              stageInserts.push({
                id: nextStageId++,
                lead_id: buyer.lead.id,
                from_stage: buyer.lead.stage,
                to_stage: targetStage,
                reason: `Unit ${u.unitNo} created as ${u.status}`,
                actor_id: actorId ?? "",
                created_at: now,
                note: "",
                next_followup_at: "",
                property_id: propertyId,
                unit_id: unitId,
                checklist_json: "",
                duration_hours: "",
              });
              activityInserts.push({
                id: nextActivityId++,
                client_id: buyer.clientId ?? "",
                lead_id: buyer.lead.id,
                member_id: actorId ?? "",
                type: "event",
                summary: `Unit ${u.unitNo} (${propertyRecord.projectName}) marked ${u.status} for ${buyer.lead.name} by ${actorName}.`,
                created_at: now,
                status: "Recorded",
                external_id: "",
              });
            }
          }

          const unitRec: Record<string, unknown> = {
            id: unitId,
            property_id: propertyId,
            developer_id: pIn.developerId ?? "",
            agreement_id: "",
            unit_no: u.unitNo,
            tower: u.tower,
            floor: u.floor,
            config: u.config,
            carpet_sqft: u.carpetSqft || "",
            list_price: listPrice || "",
            status: u.status,
            buyer_lead_id: buyer.lead?.id ?? "",
            booked_at:
              u.status === "Booked" || u.status === "Sold" ? now : "",
            sold_at: u.status === "Sold" ? now : "",
            agreement_value: agreementValue || "",
            commission_status: "",
            commission_amount: "",
            notes: u.notes || "",
            created_at: now,
            updated_at: now,
            project_name: propertyRecord.projectName,
            rera_number: propertyRecord.reraNumber,
            super_builtup_area: u.superBuiltupArea || "",
            facing: u.facing,
            base_price: u.basePrice || "",
            floor_rise: u.floorRise || "",
            plc_amount: u.plcAmount || "",
            other_charges: u.otherCharges || "",
            client_id: buyer.clientId ?? "",
            quotation_id: quotationId ?? "",
            hold_expires_at:
              u.status === "On hold" ? u.holdExpiresAt || "" : "",
            collection_milestone: "None",
            collection_verified_at: "",
            collection_verified_by: "",
            lock_version: 1,
          };
          unitInserts.push(unitRec);
          createdUnits.push({
            ...rowToUnit(
              Object.fromEntries(
                Object.entries(unitRec).map(([k, v]) => [
                  k,
                  v === undefined || v === null ? "" : String(v),
                ]),
              ),
            ),
            category: u.category || pIn.category,
            type: u.type || pIn.type,
            description: u.description || u.notes || pIn.description,
            amenities: u.amenities.length ? u.amenities : pIn.amenities,
            paymentMilestones: u.paymentMilestones.length
              ? u.paymentMilestones
              : pIn.paymentMilestones,
            interestedCount: 0,
            interestedBuyers: [],
          });

          detailInserts.push({
            id: detailId,
            unit_id: unitId,
            category: u.category || pIn.category,
            type: u.type || pIn.type,
            description: u.description || u.notes || "",
            amenities: JSON.stringify(
              u.amenities.length ? u.amenities : pIn.amenities,
            ),
            payment_milestones_json: JSON.stringify(
              u.paymentMilestones.length
                ? u.paymentMilestones
                : pIn.paymentMilestones,
            ),
            updated_at: now,
          });
        });

        await appendRows("Units", unitInserts);
        await withSheetLock("tab:UnitDetails", () =>
          appendRows("UnitDetails", detailInserts),
        );
        if (quotationInserts.length > 0) {
          await withSheetLock("tab:Quotations", () =>
            appendRows("Quotations", quotationInserts),
          );
        }
        if (stageInserts.length > 0) {
          await withSheetLock("tab:StageChanges", () =>
            appendRows("StageChanges", stageInserts),
          );
        }
        if (activityInserts.length > 0) {
          await withSheetLock("tab:Activities", () =>
            appendRows("Activities", activityInserts),
          );
        }
        if (leadUpdatesById.size > 0) {
          await updateRowsByIds("Leads", leadUpdatesById);
        }

        await addAudit(
          actorId,
          actorName,
          "Property & units created",
          `${propertyRecord.name} (#${propertyId}) created with ${createdUnits.length} units across ${pIn.totalFloors} floors.`,
        );

        return { property: propertyRecord, units: createdUnits };
      } catch (err) {
        // Best-effort rollback in reverse order
        if (createdQuotationIds.length > 0) {
          const qSet = new Set(createdQuotationIds);
          await deleteRowsWhere("Quotations", (r) =>
            qSet.has(numVal(r.id, 0)),
          ).catch(() => 0);
        }
        if (createdDetailIds.length > 0) {
          const dSet = new Set(createdDetailIds);
          await deleteRowsWhere("UnitDetails", (r) =>
            dSet.has(numVal(r.id, 0)),
          ).catch(() => 0);
        }
        if (createdUnitIds.length > 0) {
          const uSet = new Set(createdUnitIds);
          await deleteRowsWhere("Units", (r) =>
            uSet.has(numVal(r.id, 0)),
          ).catch(() => 0);
        }
        if (createdPropertyId !== null) {
          await deleteRowById("Properties", String(createdPropertyId)).catch(
            () => false,
          );
        }
        if (createdDealTaskIds.length > 0) {
          const dtSet = new Set(createdDealTaskIds);
          await withSheetLock("tab:DealTasks", () =>
            deleteRowsWhere("DealTasks", (r) => dtSet.has(numVal(r.id, 0))),
          ).catch(() => 0);
        }
        if (createdLeadIds.length > 0) {
          const lSet = new Set(createdLeadIds);
          await withSheetLock("tab:Leads", () =>
            deleteRowsWhere("Leads", (r) => lSet.has(numVal(r.id, 0))),
          ).catch(() => 0);
        }
        throw err;
      }
    }),
  );
}

export async function verifyUnitMilestoneAtomic(input: {
  unitId: number;
  milestone: string;
  expectedLockVersion?: number;
  actorId?: number | null;
}): Promise<UnitView> {
  if (
    !(UNIT_COLLECTION_MILESTONES as readonly string[]).includes(input.milestone)
  ) {
    throw new UnitStoreError("Choose a valid collection milestone.", 400);
  }

  return withSheetLock("tab:Units", async () => {
    const unitRows = await getRows("Units");
    const cur = unitRows.find((r) => numVal(r.id, 0) === input.unitId);
    if (!cur) throw new UnitStoreError("Unit not found.", 404);

    const curVer = Math.max(1, numVal(cur.lock_version, 1));
    if (
      input.expectedLockVersion !== undefined &&
      input.expectedLockVersion !== null &&
      curVer !== input.expectedLockVersion
    ) {
      throw new UnitConflictError(
        `Unit lock version mismatch (expected ${input.expectedLockVersion}, found ${curVer}).`,
      );
    }

    const now = new Date().toISOString();
    const saved = await updateRowById("Units", String(input.unitId), {
      collection_milestone: input.milestone,
      collection_verified_at: input.milestone === "None" ? "" : now,
      collection_verified_by:
        input.milestone === "None" ? "" : (input.actorId ?? ""),
      lock_version: curVer + 1,
      updated_at: now,
    });

    const actor = input.actorId ? await findMemberById(input.actorId) : null;
    await addAudit(
      input.actorId ?? null,
      actor?.name || "System",
      "Unit collection milestone verified",
      `Unit ${cur.unit_no || input.unitId} milestone set to ${input.milestone}.`,
    );

    return rowToUnit(saved ?? cur);
  });
}
