import type { OperationsData } from "./operations-store";
import type {
  activities,
  stageChanges,
  audit,
  business,
  clients,
  integrations,
  leads,
  members,
  permissions,
  properties,
  settings,
  visits,
} from "@/db/schema";
import type { FinanceData } from "./loan-model";

export type Lead = typeof leads.$inferSelect;
export type Property = typeof properties.$inferSelect;
export type Visit = typeof visits.$inferSelect;
export type Activity = typeof activities.$inferSelect;
export type StageChange = typeof stageChanges.$inferSelect;
export type Member = typeof members.$inferSelect;
export type Settings = typeof settings.$inferSelect;
export type Client = typeof clients.$inferSelect;
export type BusinessProfile = typeof business.$inferSelect & {
  completion: number;
};
export type Integration = typeof integrations.$inferSelect;
export type AuditEntry = typeof audit.$inferSelect;
export type Permission = typeof permissions.$inferSelect;
export type Workspace = {
  leads: Lead[];
  properties: Property[];
  visits: Visit[];
  activities: Activity[];
  stageChanges: StageChange[];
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
  "New",
  "Contacted",
  "Interested",
  "Site visit",
  "Negotiation",
  "Booked",
  "Agreement",
  "Registration",
  "Deal closed",
  "Cancelled",
] as const;
/** Display names. Stored values stay stable so existing sheet data keeps working. */
export const STAGE_LABEL: Record<string, string> = { "Site visit": "First visit", Cancelled: "Lost / cancelled" };
export const stageLabel = (stage: string) => STAGE_LABEL[stage] || stage;
/** Win probability per open stage, used by dashboards and forecasts. */
export const STAGE_PROBABILITY: Record<string, number> = { New: 5, Contacted: 10, Interested: 25, "Site visit": 40, Negotiation: 60, Booked: 80, Agreement: 90, Registration: 95, "Deal closed": 100 };
/** Stages that represent a live opportunity. */
export const OPEN_STAGES = STAGES.filter((s) => s !== "Cancelled" && s !== "Deal closed");
export const STAGE_EXIT = ["Cancelled", "Deal closed"] as const;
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
    !["Deal closed", "Cancelled"].includes(lead.stage) &&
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
