import { privateAccessEnabled } from "./access";
import type { FinanceData, VaultDocument } from "./loan-model";
import type { Permission } from "./permissions";
import {
  ensureDefaultSettings,
  getFinanceEvents,
  listLenders,
  listLoanApplications,
  listLoanProfiles,
  listVaultDocuments,
} from "./sheets-store";
import { vaultConfigured } from "./vault";

export async function ensureFinance() {
  await ensureDefaultSettings();
}

export async function loadFinance(
  clientIds: number[],
  p: Permission,
): Promise<FinanceData> {
  const idSet = new Set(clientIds);
  const canLoans = p.viewLoans && p.viewFinancials;

  const [profiles, bankRows, applications, rawDocs, rawEvents] =
    await Promise.all([
      canLoans
        ? listLoanProfiles().then((rows) =>
            rows.filter((r) => idSet.has(r.clientId)),
          )
        : Promise.resolve([]),
      canLoans || p.manageLenders ? listLenders() : Promise.resolve([]),
      canLoans
        ? listLoanApplications().then((rows) =>
            rows.filter((r) => idSet.has(r.clientId)),
          )
        : Promise.resolve([]),
      p.viewVault
        ? listVaultDocuments().then((rows) =>
            rows.filter((d) => idSet.has(d.clientId)),
          )
        : Promise.resolve([]),
      canLoans || p.viewVault
        ? getFinanceEvents().then((rows) =>
            rows
              .filter((e) => e.clientId !== null && idSet.has(e.clientId))
              .slice(0, 180),
          )
        : Promise.resolve([]),
    ]);

  const documents: VaultDocument[] = rawDocs.map(
    ({ checksum: _c, chunkCount: _cc, ...safe }) => safe,
  );

  return {
    profiles,
    lenders: bankRows,
    applications,
    documents,
    events: rawEvents,
    vaultReady: vaultConfigured() && privateAccessEnabled(),
    privateWorkspace: privateAccessEnabled(),
  };
}
