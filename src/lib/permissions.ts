export interface Permission {
  role: string;
  viewAllClients: boolean;
  assignClients: boolean;
  exportData: boolean;
  manageInventory: boolean;
  bookVisits: boolean;
  messageClients: boolean;
  closeDeals: boolean;
  viewFinancials: boolean;
  manageTeam: boolean;
  manageSettings: boolean;
  manageBusiness: boolean;
  manageAccess: boolean;
  viewLoans: boolean;
  manageLoans: boolean;
  manageLenders: boolean;
  viewVault: boolean;
  uploadDocuments: boolean;
  reviewDocuments: boolean;
  manageBilling: boolean;
  manageTasks: boolean;
  sendWorksheet: boolean;
  manageRera: boolean;
  managePartnerProfile: boolean;
  viewReports: boolean;
  manageCommission: boolean;
  deleteFinance: boolean;
}
/** Stored values. They stay stable so existing sheet data keeps working. */
export const ROLES = ["Admin", "Staff", "Channel Partner"] as const;
export type Role = (typeof ROLES)[number];
/** Names shown on screen: the stored "Admin" is the Master, "Staff" is the Admin. */
export const ROLE_LABEL: Record<string, string> = { Admin: "Master", Staff: "Admin" };
export const roleLabel = (role: string) => ROLE_LABEL[role] || role;

export const PERMISSION_GROUPS: {
  label: string;
  items: { key: keyof Permission & string; label: string; hint: string }[];
}[] = [
  {
    label: "Clients & pipeline",
    items: [
      {
        key: "viewAllClients",
        label: "View all clients",
        hint: "See the full master client directory, not just assigned records.",
      },
      {
        key: "assignClients",
        label: "Assign & reassign clients",
        hint: "Move client ownership between advisors.",
      },
      {
        key: "exportData",
        label: "Export data",
        hint: "Download client and lead reports as CSV.",
      },
      {
        key: "closeDeals",
        label: "Close deals",
        hint: "Move opportunities into the Deal closed stage.",
      },
      {
        key: "viewFinancials",
        label: "View financials",
        hint: "See budgets, pipeline value, and revenue figures.",
      },
    ],
  },
  {
    label: "Daily operations",
    items: [
      {
        key: "bookVisits",
        label: "Book site visits",
        hint: "Schedule and update property walkthroughs.",
      },
      {
        key: "messageClients",
        label: "Message clients",
        hint: "Send WhatsApp messages and prepare follow-ups.",
      },
      {
        key: "manageInventory",
        label: "Manage inventory",
        hint: "Add and update properties in the inventory.",
      },
    ],
  },
  {
    label: "Home loans & documents",
    items: [
      {
        key: "viewLoans",
        label: "View home loans",
        hint: "View financial intake and lender matches for accessible clients. Also requires View financials.",
      },
      {
        key: "manageLoans",
        label: "Manage loan cases",
        hint: "Edit loan profiles and track financing applications.",
      },
      {
        key: "manageLenders",
        label: "Manage lender norms",
        hint: "Configure bank policies, rates, documents, and eligibility limits.",
      },
      {
        key: "viewVault",
        label: "View document vault",
        hint: "View and download documents belonging to accessible clients.",
      },
      {
        key: "uploadDocuments",
        label: "Upload documents",
        hint: "Add supporting files to accessible clients’ private vaults.",
      },
      {
        key: "reviewDocuments",
        label: "Verify documents",
        hint: "Verify files or request corrections with review notes.",
      },
    ],
  },
  {
    label: "Operations & growth",
    items: [
      { key: "manageBilling", label: "Manage quotations, invoices & receipts", hint: "Create quotations, raise and edit invoices, and record receipts." },
      { key: "deleteFinance", label: "Delete finance records", hint: "Permanently delete invoices and receipts (audited)." },
      { key: "manageTasks", label: "Manage tasks", hint: "Assign and complete pending work items." },
      { key: "sendWorksheet", label: "Send daily worksheets", hint: "Generate and dispatch team WhatsApp work sheets." },
      { key: "manageRera", label: "Manage RERA leads", hint: "Refresh registered-project feeds and create location leads." },
      { key: "managePartnerProfile", label: "Manage developer partners", hint: "Edit developer partner profiles and linked project inventory." },
      { key: "viewReports", label: "View reports", hint: "Open developer, user, commission and operations reports." },
      { key: "manageCommission", label: "Manage developer agreements", hint: "Set commission rates and agreement terms with developer partners." },
    ],
  },
  {
    label: "Workspace administration",
    items: [
      {
        key: "manageTeam",
        label: "Manage team",
        hint: "Invite team members and change their role.",
      },
      {
        key: "manageBusiness",
        label: "Manage business profile",
        hint: "Edit business details and auto-apply integrations.",
      },
      {
        key: "manageSettings",
        label: "Manage settings",
        hint: "Change workspace and follow-up settings.",
      },
      {
        key: "manageAccess",
        label: "Manage access",
        hint: "Change this permission matrix and view the audit log.",
      },
    ],
  },
];
export const PERMISSION_KEYS = PERMISSION_GROUPS.flatMap((g) =>
  g.items.map((i) => i.key),
);

const DEFAULT_MATRIX: Record<Role, Record<string, boolean>> = {
  Admin: Object.fromEntries(PERMISSION_KEYS.map((k) => [k, true])),
  Staff: {
    viewAllClients: false,
    assignClients: false,
    exportData: true,
    manageInventory: false,
    bookVisits: true,
    messageClients: true,
    closeDeals: true,
    viewFinancials: true,
    viewLoans: true,
    manageLoans: true,
    manageLenders: false,
    viewVault: true,
    uploadDocuments: true,
    reviewDocuments: false,
    manageTeam: false,
    manageSettings: false,
    manageBusiness: false,
    manageAccess: false,
    manageBilling: false,
    manageTasks: true,
    sendWorksheet: false,
    manageRera: false,
    managePartnerProfile: false,
    viewReports: true,
    manageCommission: false,
    deleteFinance: false,
  },
  "Channel Partner": {
    viewAllClients: false,
    assignClients: false,
    exportData: false,
    manageInventory: false,
    bookVisits: true,
    messageClients: true,
    closeDeals: false,
    viewFinancials: false,
    manageTeam: false,
    manageSettings: false,
    manageBusiness: false,
    manageAccess: false,
    manageBilling: false, manageTasks: false, sendWorksheet: false, manageRera: false, managePartnerProfile: false, viewReports: true, manageCommission: false, deleteFinance: false,
  },
};
export function defaultPermission(role: string): Permission {
  const base =
    DEFAULT_MATRIX[
      (ROLES as readonly string[]).includes(role) ? (role as Role) : "Channel Partner"
    ];
  return {
    role,
    ...Object.fromEntries(PERMISSION_KEYS.map((k) => [k, !!base[k]])),
  } as Permission;
}
export function adminPermission(role = "Admin"): Permission {
  return {
    role,
    ...Object.fromEntries(PERMISSION_KEYS.map((k) => [k, true])),
  } as Permission;
}
export function effectiveRolePermission(
  role: string,
  stored?: Permission | null,
): Permission {
  if (role === "Admin") return adminPermission(role);
  const base: Permission = stored ? { ...stored } : defaultPermission(role);
  if (role === "Channel Partner") {
    return {
      ...base,
      viewAllClients: false,
      assignClients: false,
      manageInventory: false,
      closeDeals: false,
      viewFinancials: false,
      manageCommission: false,
      deleteFinance: false,
      manageBilling: false,
      manageSettings: false,
      manageTeam: false,
      manageAccess: false,
      manageBusiness: false,
      manageRera: false,
      manageLenders: false,
      reviewDocuments: false,
      sendWorksheet: false,
    };
  }
  return base;
}
export const permissionLabel = (key: string) =>
  PERMISSION_GROUPS.flatMap((g) => g.items).find((i) => i.key === key)?.label ??
  key;
