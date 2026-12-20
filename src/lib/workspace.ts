import type { Workspace } from "./model";
import { ensureSheetTabs, sheetsConfigured } from "./sheets-db";
import {
  ensureAdminShahid,
  ensureDefaultSettings,
  listLeads,
  listMembersRaw,
  type LeadRow,
  type MemberRow,
} from "./sheets-store";
import { loadWorkspaceFromSheets } from "./sheets-workspace";

export async function ensureWorkspace(): Promise<void> {
  if (!sheetsConfigured()) return;
  await ensureSheetTabs();
  await Promise.all([ensureAdminShahid(), ensureDefaultSettings()]);
}

export async function loadWorkspace(memberId?: number): Promise<Workspace> {
  return loadWorkspaceFromSheets(memberId);
}

export async function getMember(memberId?: number): Promise<MemberRow> {
  const team = await listMembersRaw();
  const found =
    (memberId !== undefined ? team.find((m) => m.id === memberId) : undefined) ||
    team[0];
  if (found) return found;
  return {
    id: 1,
    name: "Shahid",
    username: "Shahid",
    email: "shahid@estateflow.local",
    role: "Admin",
    color: "sage",
    title: "Workspace administrator",
    phone: "",
    serviceAreas: "",
    active: true,
    monthlyTarget: 0,
    personalWhatsapp: "",
    worksheetOptIn: false,
    passwordHash: "",
    createdAt: new Date().toISOString(),
  };
}

export async function eligibleLeads(): Promise<LeadRow[]> {
  const leads = await listLeads();
  return leads.filter(
    (l) => l.consent && !["Deal closed", "Cancelled"].includes(l.stage),
  );
}
