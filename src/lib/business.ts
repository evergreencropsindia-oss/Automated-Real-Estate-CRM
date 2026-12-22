import { randomBytes } from "node:crypto";
import { normalizeStage } from "./model";
import {
  createClient,
  findClientByPhoneOrEmail,
  getBusinessProfile,
  listLeads,
  listMembersRaw,
  saveBusinessProfile,
  saveSettings,
  updateClient,
  upsertIntegration,
  type BusinessRow,
  type ClientRow,
  type MemberRow,
} from "./sheets-store";

export const ASSIGNMENT_STRATEGIES = [
  "Round robin",
  "Location match",
  "Manual queue",
] as const;
export const CLIENT_TYPES = ["Buyer", "Investor", "Tenant", "Seller"] as const;
export const CLIENT_STATUS = ["Active", "Nurturing", "Archived"] as const;

export async function getBusiness(): Promise<BusinessRow> {
  return getBusinessProfile();
}

export function businessCompletion(
  b: Partial<BusinessRow> | undefined | null,
): number {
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

export function whatsappConfigFrom(b: {
  name: string;
  city: string;
  serviceAreas: string;
  primaryFocus: string;
  followupDays?: number;
}) {
  const areas = b.serviceAreas
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 3);
  const areaText =
    areas.length > 1
      ? `${areas.slice(0, -1).join(", ")} or ${areas.at(-1)}`
      : areas[0] || b.city || "your preferred area";
  return {
    welcome: `Hi {name}! Thank you for contacting ${b.name}. To help find the right ${b.primaryFocus.toLowerCase()}, could you share your budget, preferred area (${areaText}), and required bedrooms?`,
    followup: `Hi {name}, ${b.name} here. Are you still exploring homes in ${b.city || "the city"}? Reply with your ideal area or budget and we’ll shortlist matching properties for you.`,
  };
}

export function enrichedBusiness(b: BusinessRow) {
  return { ...b, completion: businessCompletion(b) };
}

export async function applyWhatsAppFromProfile(
  profile: Omit<
    BusinessRow,
    | "id"
    | "whatsappStatus"
    | "whatsappVerifyToken"
    | "whatsappWelcome"
    | "whatsappFollowup"
    | "updatedAt"
  > &
    Partial<
      Pick<
        BusinessRow,
        | "whatsappStatus"
        | "whatsappVerifyToken"
        | "whatsappWelcome"
        | "whatsappFollowup"
        | "updatedAt"
      >
    >,
  _actorName: string,
) {
  const existing = await getBusiness();
  const verifyToken =
    existing?.whatsappVerifyToken || randomBytes(18).toString("hex");
  const copy = whatsappConfigFrom({
    name: profile.name || "our team",
    city: profile.city || "",
    serviceAreas: profile.serviceAreas || "",
    primaryFocus: profile.primaryFocus || "home",
  });
  const credentialsReady = !!(
    process.env.WHATSAPP_TOKEN &&
    process.env.WHATSAPP_PHONE_ID &&
    process.env.META_APP_SECRET &&
    process.env.META_VERIFY_TOKEN
  );

  const saved = await saveBusinessProfile({
    ...profile,
    whatsappVerifyToken: verifyToken,
    whatsappWelcome: copy.welcome,
    whatsappFollowup: copy.followup,
    whatsappStatus: credentialsReady ? "Connected" : "Auto-configured",
  });

  const status = credentialsReady ? "Connected" : "Ready for credentials";
  for (const [source, detail] of [
    [
      "WhatsApp",
      `Auto-applied from ${saved.name}'s business profile. Qualification, matching and follow-up enabled.`,
    ],
    [
      "Meta Ads",
      `Page and verify token configured for ${saved.name}. Add the Meta app credentials to receive live leads.`,
    ],
  ] as const) {
    await upsertIntegration(source, status, detail, verifyToken);
  }

  await saveSettings({
    name: saved.name,
    followup: true,
    qualify: true,
    matching: true,
    followupText: copy.followup,
  });

  return {
    business: saved,
    verifyToken,
    credentialsReady,
    welcome: copy.welcome,
    followup: copy.followup,
  };
}

export async function linkClientForLead(input: {
  name: string;
  email?: string;
  phone?: string;
  source?: string;
  consent?: boolean;
  ownerId?: number | null;
  location?: string;
  budget?: number;
  beds?: number;
  area?: number;
  color?: string;
  demo?: boolean;
}): Promise<ClientRow> {
  const phone = (input.phone || "").replace(/[^+\d]/g, "");
  const email = (input.email || "").trim().toLowerCase();
  const found = await findClientByPhoneOrEmail(phone, email);
  if (found) {
    const updated = await updateClient(found.id, {
      name: found.name || input.name,
      email: found.email || email,
      phone: found.phone || phone,
      consent: found.consent || !!input.consent,
      budget: found.budget || Math.max(0, Number(input.budget) || 0),
      location: found.location || input.location || "",
      beds: found.beds || Math.max(0, Number(input.beds) || 0),
      area: found.area || Math.max(0, Number(input.area) || 0),
      lastContactAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    return updated ?? found;
  }

  return createClient({
    name: input.name.slice(0, 120),
    email: email.slice(0, 250),
    phone: phone.slice(0, 20),
    company: "",
    clientType: "Buyer",
    vertical: "Real estate",
    homeLoan: false,
    status: "Active",
    source: input.source || "Manual",
    ownerId: input.ownerId ?? null,
    createdById: input.ownerId ?? null,
    budget: Math.max(0, Number(input.budget) || 0),
    location: input.location || "",
    beds: Math.max(0, Number(input.beds) || 0),
    area: Math.max(0, Number(input.area) || 0),
    tags: "",
    notes: "",
    consent: !!input.consent,
    score: 52,
    color: input.color || "sage",
    demo: !!input.demo,
    lastContactAt: new Date().toISOString(),
  });
}

export async function assignableTeam(location = ""): Promise<MemberRow[]> {
  const roster = (await listMembersRaw()).filter(
    (m) => m.active && m.role !== "",
  );
  const advisors = roster.filter((m) => m.role !== "Admin");
  if (!advisors.length) return roster.slice(0, 1);

  const b = await getBusiness();
  if (b?.assignmentStrategy === "Manual queue") return [];
  if (b?.assignmentStrategy === "Location match" && location) {
    const local = advisors.filter((m) =>
      m.serviceAreas.toLowerCase().includes(location.toLowerCase()),
    );
    if (local.length) return local;
  }

  const allLeads = await listLeads();
  const counts = new Map<number, number>();
  for (const lead of allLeads) {
    if (!["Deal closed", "Cancelled", "On hold"].includes(normalizeStage(lead.stage))) {
      counts.set(lead.memberId, (counts.get(lead.memberId) ?? 0) + 1);
    }
  }

  return [...advisors].sort(
    (a, b) => (counts.get(a.id) || 0) - (counts.get(b.id) || 0) || a.id - b.id,
  );
}

export async function nextOwner(location = ""): Promise<MemberRow | undefined> {
  const b = await getBusiness();
  const team = await assignableTeam(location);
  const roster = await listMembersRaw();
  if (!b?.autoAssign && b) {
    return roster.find((m) => m.role === "Admin") || roster[0];
  }
  return team[0] || roster[0];
}
