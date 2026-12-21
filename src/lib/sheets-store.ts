import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import type * as schema from "@/db/schema";
import { categoryOf } from "./model";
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
  deleteRowById,
  deleteRowsWhere,
  ensureSheetTabs,
  getRows,
  getSheetMetadataGeneration,
  sheetsConfigured,
  updateRowById,
  updateRowByKey,
  withSheetLock,
} from "./sheets-db";

const deriveScrypt = promisify(scrypt);

export const BLOB_CHUNK_SIZE = 40_000;

export type MemberRow = typeof schema.members.$inferSelect;
export type ClientRow = typeof schema.clients.$inferSelect;
export type LeadRow = typeof schema.leads.$inferSelect;
export type PropertyRow = typeof schema.properties.$inferSelect;
export type VisitRow = typeof schema.visits.$inferSelect;
export type ActivityRow = typeof schema.activities.$inferSelect;
export type StageChangeRow = typeof schema.stageChanges.$inferSelect;
export type SettingsRow = typeof schema.settings.$inferSelect;
export type BusinessRow = typeof schema.business.$inferSelect;
export type IntegrationRow = typeof schema.integrations.$inferSelect;
export type AuditRow = typeof schema.audit.$inferSelect;
export type PermissionRow = typeof schema.permissions.$inferSelect;
export type LoanProfileRow = typeof schema.loanProfiles.$inferSelect;
export type LenderRow = typeof schema.lenders.$inferSelect;
export type LoanApplicationRow = typeof schema.loanApplications.$inferSelect;
export type VaultDocumentMeta = Omit<
  typeof schema.vaultDocuments.$inferSelect,
  "payload" | "checksum"
>;
export type VaultDocumentRecord = VaultDocumentMeta & {
  checksum: string;
  chunkCount: number;
};
export type FinanceEventRow = typeof schema.financeEvents.$inferSelect;
export type DeveloperRow = typeof schema.developers.$inferSelect;
export type CommissionAgreementRow =
  typeof schema.commissionAgreements.$inferSelect;
export type QuotationRow = typeof schema.quotations.$inferSelect;
export type QuotationItemRow = typeof schema.quotationItems.$inferSelect;
export type InvoiceRow = typeof schema.invoices.$inferSelect;
export type InvoiceItemRow = typeof schema.invoiceItems.$inferSelect;
export type ReceiptRow = typeof schema.receipts.$inferSelect;
export type TaskRow = typeof schema.tasks.$inferSelect;
export type DealTaskRow = typeof schema.dealTasks.$inferSelect;
export type WorksheetRow = typeof schema.worksheets.$inferSelect;
export type WorksheetDeliveryRow =
  typeof schema.worksheetDeliveries.$inferSelect;
export type ReraProjectRow = typeof schema.reraProjects.$inferSelect & {
  pincode: string;
  area: string;
  promoterPhone: string;
  promoterEmail: string;
  completionDate: string;
  totalUnits: string;
  developerId: number | null;
};
export type PartnerProfileRow = typeof schema.partnerProfiles.$inferSelect;
export type PropertyPhotoMeta = Omit<
  typeof schema.propertyPhotos.$inferSelect,
  "payload" | "uploadedById"
>;
export type InvoiceSettingsRow = typeof schema.invoiceSettings.$inferSelect;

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

export function rowToLead(
  r: Record<string, string>,
  idx = 0,
  fallbackMemberId = 1,
): LeadRow {
  return {
    id: numVal(r.id, idx + 1),
    name: r.name || "",
    email: (r.email || "").trim().toLowerCase(),
    phone: r.phone || "",
    source: r.source || "Website",
    stage: r.stage || "New",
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
  return out;
}

export function rowToProperty(r: Record<string, string>, idx = 0): PropertyRow {
  const type = r.type || "Apartment";
  const hasExplicitAvailable = r.available !== undefined && r.available !== "";
  const available = hasExplicitAvailable
    ? boolVal(r.available, true)
    : (r.status || "Available") !== "On hold";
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
  };
}

export function rowToCommissionAgreement(
  r: Record<string, string>,
  idx = 0,
): CommissionAgreementRow {
  const created = isoVal(r.created_at);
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
    payoutTrigger: r.payout_trigger || "On registration",
    paymentTermsDays: numVal(r.payment_terms_days, 30),
    terms: r.terms || "",
    notes: r.notes || "",
    createdAt: created,
    updatedAt: isoVal(r.updated_at, created),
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
    const merged: Record<string, unknown> = { role };
    for (const k of PERMISSION_KEYS) {
      merged[k] = typeof match[k] === "boolean" ? match[k] : base[k];
    }
    return merged as PermissionRow;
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
// Bootstrap: Shahid Admin & Default Settings
// ============================================================================

export function needsShahidRepair(memberRows: Record<string, string>[]): boolean {
  const match = memberRows.find(
    (r) =>
      (r.username || "").trim().toLowerCase() === "shahid" ||
      (r.email || "").trim().toLowerCase() === "shahid@estateflow.local" ||
      (r.name || "").trim().toLowerCase() === "shahid",
  );
  if (!match) return true;
  if (!(match.username || "").trim()) return true;
  if (!/^[a-f0-9]{32}:[a-f0-9]{128}$/i.test(match.password_hash || "")) {
    return true;
  }
  if (match.role !== "Admin") return true;
  if (!boolVal(match.active, true)) return true;
  return false;
}

export async function ensureAdminShahid(
  existingRows?: Record<string, string>[],
): Promise<void> {
  if (!sheetsConfigured()) return;
  if (existingRows && !needsShahidRepair(existingRows)) return;

  await withSheetLock("ensureAdminShahid", async () => {
    await ensureSheetTabs();
    const rows = await getRows("Members");
    const match = rows.find(
      (r) =>
        (r.username || "").trim().toLowerCase() === "shahid" ||
        (r.email || "").trim().toLowerCase() === "shahid@estateflow.local" ||
        (r.name || "").trim().toLowerCase() === "shahid",
    );

    if (!match) {
      const id = nextNumericId(rows);
      const passwordHash = await hashPassword("Shahid@6588");
      await appendRow("Members", {
        id,
        name: "Shahid",
        username: "Shahid",
        email: "shahid@estateflow.local",
        role: "Admin",
        active: "true",
        service_areas: "",
        whatsapp_number: "",
        password_hash: passwordHash,
        title: "Workspace administrator",
        phone: "",
        color: "sage",
        monthly_target: "0",
        worksheet_opt_in: "false",
        created_at: new Date().toISOString(),
      });
      return;
    }

    const updates: Record<string, unknown> = {};
    if (!(match.username || "").trim()) updates.username = "Shahid";
    if (!(match.name || "").trim()) updates.name = "Shahid";
    if (!(match.email || "").trim()) updates.email = "shahid@estateflow.local";
    if (match.role !== "Admin") updates.role = "Admin";
    if (!boolVal(match.active, true)) updates.active = "true";
    if (!/^[a-f0-9]{32}:[a-f0-9]{128}$/i.test(match.password_hash || "")) {
      updates.password_hash = await hashPassword("Shahid@6588");
    }

    if (Object.keys(updates).length > 0 && match.id) {
      await updateRowById("Members", match.id, updates);
    }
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
    const byPhone = rows.find((c) => c.phone === normPhone);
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
  return withSheetLock("tab:Clients", async () => {
    return deleteRowById("Clients", String(id));
  });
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
  return withSheetLock("tab:Leads", async () => {
    return deleteRowById("Leads", String(id));
  });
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
    const record: DeveloperRow = { ...input, id, createdAt };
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
      developerToSheetRecord(patch),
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
  if (a.payoutTrigger !== undefined) out.payout_trigger = a.payoutTrigger;
  if (a.paymentTermsDays !== undefined) out.payment_terms_days = String(a.paymentTermsDays);
  if (a.terms !== undefined) out.terms = a.terms;
  if (a.notes !== undefined) out.notes = a.notes;
  if (a.createdAt !== undefined) out.created_at = a.createdAt;
  if (a.updatedAt !== undefined) out.updated_at = a.updatedAt;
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

export async function upsertReraProjects(
  records: ReraUpsertInput[],
): Promise<{ inserted: number; updated: number }> {
  return withSheetLock("tab:ReraProjects", async () => {
    const existingRows = await getRows("ReraProjects");
    const byReg = new Map<string, Record<string, string>>();
    for (const r of existingRows) {
      const reg = (r.registration_number || "").trim();
      if (reg) byReg.set(reg, r);
    }

    let nextId = nextNumericId(existingRows);
    const toInsert: Record<string, unknown>[] = [];
    let inserted = 0;
    let updated = 0;
    const now = new Date().toISOString();

    for (const rec of records) {
      const reg = rec.registrationNumber.trim();
      if (!reg) continue;
      const existing = byReg.get(reg);
      const rowData: Record<string, unknown> = {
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
      };
      if (existing) {
        await updateRowById("ReraProjects", existing.id, rowData);
        updated++;
      } else {
        const id = nextId++;
        toInsert.push({
          ...rowData,
          id,
          lead_id: "",
          created_at: now,
        });
        inserted++;
      }
    }

    if (toInsert.length > 0) {
      await appendRows("ReraProjects", toInsert);
    }

    return { inserted, updated };
  });
}

export async function updateReraProject(
  id: number,
  patch: Partial<ReraProjectRow>,
): Promise<ReraProjectRow | null> {
  return withSheetLock("tab:ReraProjects", async () => {
    const updates: Record<string, unknown> = {};
    if (patch.leadId !== undefined) updates.lead_id = patch.leadId ?? "";
    if (patch.status !== undefined) updates.status = patch.status;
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
