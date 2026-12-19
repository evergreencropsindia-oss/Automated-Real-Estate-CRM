import { getRows, sheetsConfigured } from "@/lib/sheets-db";
import { adminPermission, defaultPermission } from "@/lib/permissions";
import type { Workspace } from "@/lib/model";

function num(v: string | undefined, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function bool(v: string | undefined, fallback = false): boolean {
  if (v === undefined || v === "") return fallback;
  return v === "true" || v === "1" || v === "yes";
}

export async function loadWorkspaceFromSheets(memberId?: number): Promise<Workspace> {
  const configured = sheetsConfigured();
  const [memberRows, clientRows, leadRows, propertyRows, visitRows, activityRows] = configured
    ? await Promise.all([
        getRows("Members"),
        getRows("Clients"),
        getRows("Leads"),
        getRows("Properties"),
        getRows("Visits"),
        getRows("Activities"),
      ])
    : [[], [], [], [], [], []];

  const defaultMember = {
    id: 1,
    name: "Admin",
    email: "admin@estateflow.local",
    role: "Admin" as const,
    active: true,
    serviceAreas: "",
    whatsappNumber: "",
    whatsappOptIn: false,
    passwordHash: "",
    createdAt: new Date(),
  };

  const team = memberRows.length
    ? memberRows.map((r, i) => ({
        id: num(r.id, i + 1),
        name: r.name || `Member ${i + 1}`,
        email: r.email || "",
        role: (r.role || "Admin") as "Admin" | "Staff" | "Channel Partner",
        active: bool(r.active, true),
        serviceAreas: r.service_areas || "",
        whatsappNumber: r.whatsapp_number || "",
        whatsappOptIn: false,
        passwordHash: "",
        createdAt: new Date(),
      }))
    : [defaultMember];

  const currentMember = team.find((m) => m.id === memberId) || team[0];
  const perms =
    currentMember.role === "Admin"
      ? adminPermission()
      : defaultPermission(currentMember.role);

  const clients = clientRows.map((r, i) => ({
    id: num(r.id, i + 1),
    name: r.name || "",
    phone: r.phone || "",
    email: r.email || "",
    ownerId: num(r.owner_id, currentMember.id),
    budget: num(r.budget, 0),
    location: r.location || "",
    bedrooms: num(r.bedrooms, 0),
    areaSqft: num(r.area_sqft, 0),
    stage: r.stage || "New",
    consent: bool(r.consent, true),
    notes: r.notes || "",
    tags: "",
    engagementScore: 0,
    source: "Google Sheets",
    createdAt: r.created_at ? new Date(r.created_at) : new Date(),
    updatedAt: r.created_at ? new Date(r.created_at) : new Date(),
  })) as unknown as Workspace["clients"];

  const leads = leadRows.map((r, i) => ({
    id: num(r.id, i + 1),
    clientId: num(r.client_id, 0) || null,
    name: r.name || "",
    phone: r.phone || "",
    email: r.email || "",
    source: r.source || "Website",
    stage: r.stage || "New",
    memberId: num(r.owner_id, currentMember.id),
    propertyInterest: r.property_interest || "",
    createdAt: r.created_at ? new Date(r.created_at) : new Date(),
  })) as unknown as Workspace["leads"];

  const properties = propertyRows.map((r, i) => ({
    id: num(r.id, i + 1),
    title: r.title || "",
    location: r.location || "",
    price: num(r.price, 0),
    bedrooms: num(r.bedrooms, 0),
    areaSqft: num(r.area_sqft, 0),
    type: r.type || "Apartment",
    status: r.status || "Available",
    developerId: num(r.developer_id, 0) || null,
    createdAt: r.created_at ? new Date(r.created_at) : new Date(),
  })) as unknown as Workspace["properties"];

  const visits = visitRows.map((r, i) => ({
    id: num(r.id, i + 1),
    clientId: num(r.client_id, 0) || null,
    propertyId: num(r.property_id, 0),
    memberId: num(r.member_id, currentMember.id),
    scheduledAt: r.visit_date ? new Date(r.visit_date) : new Date(),
    status: r.status || "Scheduled",
    notes: r.notes || "",
    createdAt: r.created_at ? new Date(r.created_at) : new Date(),
  })) as unknown as Workspace["visits"];

  const activities = activityRows.map((r, i) => ({
    id: num(r.id, i + 1),
    clientId: num(r.client_id, 0) || null,
    leadId: num(r.lead_id, 0) || null,
    memberId: num(r.member_id, currentMember.id),
    type: r.type || "Note",
    summary: r.summary || "",
    createdAt: r.created_at ? new Date(r.created_at) : new Date(),
  })) as unknown as Workspace["activities"];

  return {
    finance: {
      profiles: [],
      lenders: [],
      applications: [],
      documents: [],
      events: [],
      vaultReady: false,
      privateWorkspace: false,
    } as unknown as Workspace["finance"],
    operations: {
      quotations: [],
      quotationItems: [],
      tasks: [],
      dealTasks: [],
      propertyPhotos: [],
      invoiceSettings: null,
      worksheets: [],
      worksheetDeliveries: [],
      reraProjects: [],
      partnerProfiles: [],
      team: team as unknown as Workspace["members"],
      developers: [],
      commissionAgreements: [],
      invoices: [],
      invoiceItems: [],
      receipts: [],
      reraFeedConfigured: false,
      worksheetTemplate: false,
    } as unknown as Workspace["operations"],
    privateAccess: false,
    leads,
    clients,
    properties,
    visits,
    activities,
    stageChanges: [],
    members: team as unknown as Workspace["members"],
    currentMember: currentMember as unknown as Workspace["currentMember"],
    settings: {
      id: 1,
      workspaceName: "EstateFlow (Google Sheets)",
      followUpHours: 48,
      autoQualify: true,
      autoMatch: true,
    } as unknown as Workspace["settings"],
    permissions: perms as unknown as Workspace["permissions"],
    permissionsByRole: [perms] as unknown as Workspace["permissionsByRole"],
    business: {
      id: 1,
      name: "EstateFlow",
      whatsappNumber: "",
      city: "",
      serviceAreas: "",
      focus: "",
      workingHours: "",
      description: "",
      routingStrategy: "round_robin",
      completion: 0,
    } as unknown as Workspace["business"],
    integrations: [],
    audit: [],
    now: new Date().toISOString(),
    connections: {
      "Meta Ads": false,
      "Google Ads": false,
      Website: false,
      "Property portal": false,
      WhatsApp: false,
    },
  };
}
