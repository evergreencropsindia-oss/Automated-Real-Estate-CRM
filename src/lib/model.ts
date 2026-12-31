import type { OperationsData } from "./operations-store";
import type { FinanceData } from "./loan-model";
import type { Permission } from "./permissions";

export type { Permission };

export interface Lead {
  id: number;
  name: string;
  email: string;
  phone: string;
  source: string;
  stage: string;
  budget: number;
  location: string;
  beds: number;
  area: number;
  memberId: number;
  color: string;
  clientId: number | null;
  unread: boolean;
  consent: boolean;
  demo: boolean;
  externalId: string | null;
  createdAt: string;
  lastInboundAt: string | null;
  lastContactAt: string | null;
  lastFollowupAt: string | null;
  stageUpdatedAt?: string | null;
  shortlistedPropertyIds?: number[];
  activeUnitId?: number | null;
  nextFollowupAt?: string | null;
  lostReason?: string;
  unitId?: number | null;
  bookingDate?: string | null;
  closedAt?: string | null;
}

export interface PaymentMilestone {
  label: string;
  percentage: number;
  dueStage: string;
}

export interface FloorPlanEntry {
  floor: string;
  tower?: string;
  unitCount: number;
}

export interface Property {
  id: number;
  name: string;
  location: string;
  city: string;
  type: string;
  category: string;
  price: number;
  beds: number;
  baths: number;
  area: number;
  image: string;
  available: boolean;
  description: string;
  developerId: number | null;
  projectName: string;
  reraNumber: string;
  phase: string;
  carpetArea: number;
  possession: string;
  totalFloors?: number;
  amenities?: string[];
  paymentMilestones?: PaymentMilestone[];
  floorPlan?: FloorPlanEntry[];
}

export interface Visit {
  id: number;
  leadId: number;
  propertyId: number;
  scheduledAt: string;
  status: string;
  note: string;
}

export interface Activity {
  id: number;
  leadId: number;
  kind: string;
  body: string;
  status: string;
  externalId: string | null;
  createdAt: string;
}

export interface StageChange {
  id: number;
  leadId: number;
  fromStage: string;
  toStage: string;
  reason: string;
  actorId: number | null;
  createdAt: string;
  propertyId?: number | null;
  unitId?: number | null;
  checklistJson?: string;
  durationHours?: number | null;
  note?: string;
  nextFollowupAt?: string | null;
}

export interface Member {
  id: number;
  name: string;
  username: string;
  email: string;
  role: string;
  color: string;
  title: string;
  phone: string;
  serviceAreas: string;
  active: boolean;
  monthlyTarget: number;
  personalWhatsapp: string;
  worksheetOptIn: boolean;
  passwordHash: string;
  createdAt: string | null;
}

export interface Settings {
  id: number;
  financeInitialized: boolean;
  verticalsInitialized: boolean;
  realEstateOnly: boolean;
  partnersV2: boolean;
  name: string;
  qualify: boolean;
  matching: boolean;
  followup: boolean;
  followupDays: number;
  followupText: string;
}

export interface Client {
  id: number;
  name: string;
  email: string;
  phone: string;
  company: string;
  clientType: string;
  vertical: string;
  homeLoan: boolean;
  status: string;
  source: string;
  ownerId: number | null;
  createdById: number | null;
  budget: number;
  location: string;
  beds: number;
  area: number;
  tags: string;
  notes: string;
  consent: boolean;
  score: number;
  color: string;
  demo: boolean;
  lastContactAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BusinessProfile {
  id: number;
  name: string;
  legalName: string;
  businessType: string;
  rera: string;
  phone: string;
  whatsapp: string;
  email: string;
  website: string;
  address: string;
  city: string;
  serviceAreas: string;
  primaryFocus: string;
  about: string;
  hours: string;
  assignmentStrategy: string;
  autoAssign: boolean;
  whatsappStatus: string;
  whatsappVerifyToken: string;
  whatsappWelcome: string;
  whatsappFollowup: string;
  updatedAt: string;
  completion: number;
}

export interface Integration {
  source: string;
  status: string;
  detail: string;
  verifyToken: string;
  updatedAt: string;
}

export interface AuditEntry {
  id: number;
  actorId: number | null;
  actorName: string;
  action: string;
  detail: string;
  createdAt: string;
}

export interface FollowUp {
  id: number;
  leadId: number;
  clientId: number | null;
  assigneeId: number | null;
  kind: string;
  title: string;
  scheduledAt: string;
  remindBeforeMins: number;
  status: string;
  snoozedUntil: string | null;
  snoozeCount: number;
  stageAtCreation: string;
  note: string;
  outcome: string;
  completedAt: string | null;
  createdById: number | null;
  createdAt: string;
  updatedAt: string;
}

export type Workspace = {
  leads: Lead[];
  properties: Property[];
  visits: Visit[];
  activities: Activity[];
  stageChanges: StageChange[];
  followUps: FollowUp[];
  members: Member[];
  settings: Settings;
  clients: Client[];
  business: BusinessProfile;
  integrations: Integration[];
  audit: AuditEntry[];
  permissions: Permission;
  permissionsByRole: Permission[];
  currentMember: Member;
  now: string;
  privateAccess: boolean;
  finance: FinanceData;
  operations: OperationsData;
  connections: Record<string, boolean>;
};
export const STAGES = [
  "New Leads",
  "Qualified",
  "Site Visit Schedule",
  "Site Visited",
  "Follow up",
  "Negotiation",
  "Booked",
  "Under Home Loan Finance",
  "Deal Closed",
  "Deal Cancel",
] as const;
export const BUYER_STAGES = STAGES;
export const ACTIVE_BUYER_STAGES = STAGES.filter((s) => s !== "Deal Cancel");
/** Display names. Stored values stay stable so existing sheet data keeps working. */
export const STAGE_LABEL: Record<string, string> = { Booked: "Yes/No (Booked)" };
export const stageLabel = (stage: string) => STAGE_LABEL[stage] || stage;
/** Canonicalize display aliases and legacy stored stage names to the current stage list. */
export function normalizeStage(raw: string): string {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return "New Leads";
  const lower = trimmed.toLowerCase();
  // Legacy pipeline (pre-rename) aliases, kept so existing sheet data keeps working.
  if (lower === "new") return "New Leads";
  if (lower === "contacted" || lower === "interested") return "Qualified";
  if (lower === "first visit" || lower === "site visit" || lower === "revisit & shortlist") return "Site Visited";
  if (lower === "negotiation & offer") return "Negotiation";
  if (lower === "booking & token" || lower === "booked") return "Booked";
  if (lower === "loan & documentation" || lower === "agreement" || lower === "agreement & registration" || lower === "registration") return "Under Home Loan Finance";
  if (lower === "deal closed" && trimmed !== "Deal Closed") return "Deal Closed";
  if (lower === "on hold") return "Follow up";
  if (lower === "lost / cancelled" || lower === "lost/cancelled" || lower === "cancelled") return "Deal Cancel";
  const matched = STAGES.find((s) => s.toLowerCase() === lower);
  return matched ?? trimmed;
}
const VISIT_OR_BEYOND_STAGES = new Set([
  "Site Visited",
  "Follow up",
  "Negotiation",
  "Booked",
  "Under Home Loan Finance",
  "Deal Closed",
]);
export function isVisitOrBeyond(stage: string): boolean {
  return VISIT_OR_BEYOND_STAGES.has(normalizeStage(stage));
}
/** Win probability per open stage, used by dashboards and forecasts. */
export const STAGE_PROBABILITY: Record<string, number> = { "New Leads": 5, Qualified: 20, "Site Visit Schedule": 35, "Site Visited": 45, "Follow up": 55, Negotiation: 65, Booked: 80, "Under Home Loan Finance": 92, "Deal Closed": 100 };
/** Stages that represent a live opportunity. */
export const OPEN_STAGES = STAGES.filter((s) => s !== "Deal Closed" && s !== "Deal Cancel");
export const STAGE_EXIT = ["Deal Cancel", "Deal Closed"] as const;

export const FOLLOWUP_KINDS = ["Call", "WhatsApp", "Site visit", "Document check", "Payment follow-up", "Custom"] as const;
export const FOLLOWUP_STATUSES = ["Scheduled", "Snoozed", "Completed", "Missed", "Cancelled"] as const;
export type FollowupAlertState = "missed" | "overdue" | "due_soon" | "today" | "upcoming" | "closed";

export function followupAlertState(
  f: Pick<FollowUp, "status" | "scheduledAt" | "snoozedUntil" | "remindBeforeMins">,
  now: Date | number = new Date(),
): FollowupAlertState {
  if (f.status === "Completed" || f.status === "Cancelled") return "closed";
  if (f.status === "Missed") return "missed";
  const effectiveIso = f.status === "Snoozed" && f.snoozedUntil ? f.snoozedUntil : f.scheduledAt;
  const effectiveMs = Date.parse(effectiveIso);
  if (!Number.isFinite(effectiveMs)) return "closed";
  const nowMs = now instanceof Date ? now.getTime() : Number(now);
  if (effectiveMs < nowMs) return "overdue";
  const remindMs = Math.max(0, Number(f.remindBeforeMins) || 0) * 60_000;
  if (remindMs > 0 && effectiveMs - nowMs <= remindMs) return "due_soon";
  const startOfToday = new Date(nowMs);
  startOfToday.setHours(0, 0, 0, 0);
  if (effectiveMs < startOfToday.getTime() + DAY) return "today";
  return "upcoming";
}
export const computeFollowupStatus = followupAlertState;
export const PROPERTY_CATEGORIES = [
  "Residential",
  "Commercial",
  "Plot / Land",
  "Industrial",
  "Retail",
  "Hospitality",
] as const;
export const CATEGORY_TYPES: Record<string, readonly string[]> = {
  Residential: ["Apartment", "Villa", "Townhouse", "Studio", "Penthouse", "Row house"],
  Commercial: ["Office space", "Showroom", "Co-working", "Commercial floor"],
  "Plot / Land": ["Residential plot", "Commercial plot", "Agricultural land", "Warehouse land"],
  Industrial: ["Factory", "Warehouse", "Industrial shed", "Cold storage"],
  Retail: ["Shop", "Mall unit", "High-street retail", "Food court unit"],
  Hospitality: ["Hotel", "Resort", "Serviced apartment"],
};
export const categoryOf = (type: string) =>
  (Object.entries(CATEGORY_TYPES).find(([, types]) => types.includes(type))?.[0] as string) || "Residential";
export const SOURCES = [
  "Meta Ads",
  "Google Ads",
  "Website",
  "Property portal",
  "RERA Maharashtra",
] as const;
export const COLORS = ["violet", "peach", "blue", "sage", "rose", "sand"];
export const SOURCE_COLORS = ["#15936b", "#71c8ac", "#aaa0e1", "#efc979", "#a789bd"];
export const DAY = 86400000;
export const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((n) => n[0])
    .join("")
    .toUpperCase();
export const money = (price: number) =>
  !price
    ? "Not specified"
    : price >= 10000000
      ? `₹${Number((price / 10000000).toFixed(2))} Cr`
      : `₹${Number((price / 100000).toFixed(1))} L`;
export const stageClass = (stage: string) =>
  stage.toLowerCase().replaceAll(" ", "-");
export function matches(lead: Lead, inventory: Property[]) {
  return inventory
    .filter(
      (p) =>
        p.available &&
        (!lead.budget || p.price <= lead.budget) &&
        (!lead.location ||
          `${p.location} ${p.city}`
            .toLowerCase()
            .includes(lead.location.toLowerCase())) &&
        (!lead.beds || p.beds === lead.beds) &&
        (!lead.area || p.area >= lead.area),
    )
    .sort((a, b) => b.price - a.price);
}
export function due(lead: Lead, days = 2, now = Date.now()) {
  const last = Math.max(
    Date.parse(lead.lastContactAt || lead.createdAt),
    Date.parse(lead.lastInboundAt || lead.createdAt),
  );
  return (
    !["Deal Closed", "Deal Cancel"].includes(normalizeStage(lead.stage)) &&
    lead.consent &&
    !!lead.phone &&
    now - last >= days * DAY &&
    (!lead.lastFollowupAt || Date.parse(lead.lastFollowupAt) < last)
  );
}
export function relativeDay(value: string, now = new Date()) {
  const d = new Date(value);
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const day = new Date(d);
  day.setHours(0, 0, 0, 0);
  const diff = Math.round((+day - +today) / DAY);
  return diff === 0
    ? "Today"
    : diff === 1
      ? "Tomorrow"
      : diff === -1
        ? "Yesterday"
        : d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}
export const timeLabel = (value: string) =>
  new Date(value).toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });
export const dateLabel = (value: string) =>
  new Date(value).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
export function periodStart(period: string, now: Date) {
  if (period === "This month")
    return new Date(now.getFullYear(), now.getMonth(), 1);
  if (period === "Last month")
    return new Date(now.getFullYear(), now.getMonth() - 1, 1);
  if (period === "This week") {
    const x = new Date(now);
    x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
    x.setHours(0, 0, 0, 0);
    return x;
  }
  return new Date(0);
}
