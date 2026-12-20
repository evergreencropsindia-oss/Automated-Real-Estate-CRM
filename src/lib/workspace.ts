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

let workspaceEnsureInFlight: Promise<void> | null = null;

export async function ensureWorkspace(): Promise<void> {
  if (!sheetsConfigured()) return;
  if (workspaceEnsureInFlight) return workspaceEnsureInFlight;

  workspaceEnsureInFlight = (async () => {
    const { alreadyEnsured } = await ensureSheetTabs();
    if (!alreadyEnsured) {
      await Promise.all([ensureAdminShahid(), ensureDefaultSettings()]);
    }
  })().finally(() => {
    workspaceEnsureInFlight = null;
  });

  return workspaceEnsureInFlight;
}

export async function loadWorkspace(memberId?: number): Promise<Workspace> {
  return loadWorkspaceFromSheets(memberId);
}

export async function getMember(memberId?: number): Promise<MemberRow> {
  const team = await listMembersRaw();
  if (memberId !== undefined && memberId !== null) {
    const found = team.find((m) => m.id === memberId);
    if (!found) {
      throw new Error("Member not found");
    }
    return found;
  }
  if (!team[0]) {
    throw new Error("Member not found");
  }
  return team[0];
}

export async function eligibleLeads(): Promise<LeadRow[]> {
  const leads = await listLeads();
  return leads.filter(
    (l) => l.consent && !["Deal closed", "Cancelled"].includes(l.stage),
  );
}
