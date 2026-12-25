import { normalizeStage, type Workspace } from "./model";
import {
  ensureSheetTabs,
  getSheetMetadataGeneration,
  sheetsConfigured,
} from "./sheets-db";
import {
  ensureBootstrapAdmin,
  ensureDefaultSettings,
  listLeads,
  listMembersRaw,
  type LeadRow,
  type MemberRow,
} from "./sheets-store";
import { loadWorkspaceFromSheets } from "./sheets-workspace";

let workspaceEnsureInFlight: Promise<void> | null = null;
let workspaceBootstrapped = false;
let bootstrappedKey = "";

function currentBootstrapKey(): string {
  return `${process.env.GOOGLE_SPREADSHEET_ID ?? ""}::${getSheetMetadataGeneration()}`;
}

export async function ensureWorkspace(): Promise<void> {
  if (!sheetsConfigured()) return;
  const initialKey = currentBootstrapKey();
  if (workspaceBootstrapped && bootstrappedKey === initialKey) {
    return;
  }
  if (workspaceEnsureInFlight) return workspaceEnsureInFlight;

  workspaceEnsureInFlight = (async () => {
    await ensureSheetTabs();
    const postTabsKey = currentBootstrapKey();
    await Promise.all([ensureBootstrapAdmin(), ensureDefaultSettings()]);
    if (currentBootstrapKey() === postTabsKey) {
      workspaceBootstrapped = true;
      bootstrappedKey = postTabsKey;
    } else {
      workspaceBootstrapped = false;
    }
  })().finally(() => {
    workspaceEnsureInFlight = null;
  });

  return workspaceEnsureInFlight;
}

export async function loadWorkspace(
  memberId?: number,
  options?: { includeAllRera?: boolean },
): Promise<Workspace> {
  return loadWorkspaceFromSheets(memberId, options);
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
    (l) =>
      l.consent &&
      !["Deal closed", "Cancelled", "On hold"].includes(normalizeStage(l.stage)),
  );
}
