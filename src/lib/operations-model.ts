// EstateFlow is a real-estate-only workspace. Legacy multi-vertical exports remain
// as single-value aliases so persisted data and validation stay consistent.
export const VERTICALS = ["Real estate"] as const;
export type Vertical = (typeof VERTICALS)[number];
export const ENTITY_TYPES = ["Proprietorship", "Partnership", "LLP", "Private limited", "Company"] as const;
export const COMMODITIES = ["All commodities"] as const;
export const COLLATERALS = ["All collateral", "Property"] as const;
export const LOAN_PURPOSES = ["Home purchase", "Construction", "Balance transfer"] as const;
export const PURPOSE_VERTICAL: Record<string, Vertical> = Object.fromEntries(LOAN_PURPOSES.map((p) => [p, "Real estate"]));
export const VERTICAL_PURPOSES: Record<Vertical, string[]> = { "Real estate": [...LOAN_PURPOSES] };
export const VERTICAL_LABEL: Record<Vertical, string> = { "Real estate": "Property & home loans" };
export const formatVertical = (v: string) => v;

export const TASK_CATEGORIES = ["Follow-up", "Documentation", "Site visit", "Quotation", "Application", "Compliance", "Collection", "Other"] as const;
export const TASK_STATUSES = ["Pending", "In progress", "Completed", "Cancelled"] as const;
export const QUOTATION_STATUSES = ["Draft", "Shared", "Accepted", "Invoiced", "Expired", "Cancelled"] as const;
export const MAHARASHTRA_LOCATIONS = ["All Maharashtra", "Mumbai", "Mumbai Suburban", "Pune", "Thane", "Raigad", "Nashik", "Nagpur", "Palghar", "Solapur", "Aurangabad", "Kolhapur"] as const;
export const PARTNER_TYPES = ["Developer partner"] as const;

export const INVOICE_KINDS = ["Client", "Developer commission"] as const;
export const INVOICE_STATUSES = ["Draft", "Issued", "Partially paid", "Paid", "Cancelled"] as const;
export const RECEIPT_MODES = ["Bank transfer", "UPI", "Cheque", "Cash", "Card", "Demand draft"] as const;
export const AGREEMENT_BASES = ["Agreement value", "Basic sale price", "Net of taxes"] as const;
export const PAYOUT_TRIGGERS = ["On booking", "On agreement registration", "On 10% collection", "On full payment"] as const;
export const MANDATE_TYPES = ["Exclusive", "Sole", "Open", "Co-broking"] as const;
export const COMMISSION_TYPES = ["Percentage", "Flat", "Slab"] as const;
export const UNIT_COLLECTION_MILESTONES = ["None", "10% collected", "Full payment"] as const;
export const COMMISSION_STATUSES = ["Received", "Invoiced", "Accrued", "Pending milestone", "Not eligible"] as const;

export const periodStartForKey = (period: string, now = new Date()) => {
  if (period === "This month") return new Date(now.getFullYear(), now.getMonth(), 1);
  if (period === "Last month") return new Date(now.getFullYear(), now.getMonth() - 1, 1);
  if (period === "This quarter") return new Date(now.getFullYear(), Math.floor(now.getMonth() / 3) * 3, 1);
  if (period === "Last quarter") return new Date(now.getFullYear(), Math.floor(now.getMonth() / 3) * 3 - 3, 1);
  if (period === "This year") return new Date(now.getFullYear(), 0, 1);
  if (period === "Last 30 days") return new Date(+now - 30 * 86400000);
  if (period === "Last 90 days") return new Date(+now - 90 * 86400000);
  if (period === "This week") {
    const d = new Date(now);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    d.setHours(0, 0, 0, 0);
    return d;
  }
  return new Date(0);
};
export const periodEndForKey = (period: string, now = new Date()) =>
  period === "All time" ? new Date(8640000000000000)
  : period === "Last month" ? new Date(now.getFullYear(), now.getMonth(), 1)
  : period === "Last quarter" ? new Date(now.getFullYear(), Math.floor(now.getMonth() / 3) * 3, 1)
  : new Date(Math.max(
      now.getTime() + 1,
      new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime(),
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1),
    ));
export const withinPeriod = (iso: string, period: string, now = new Date()) => {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return false;
  if (period === "All time") return true;
  return t >= +periodStartForKey(period, now) && t < +periodEndForKey(period, now);
};
/** The equally long window immediately before the selected period, used for deltas. */
export const previousPeriodRange = (period: string, now = new Date()) => {
  const start = periodStartForKey(period, now);
  if (period === "All time") return null;
  if (period === "This month" || period === "Last month") return { start: new Date(start.getFullYear(), start.getMonth() - 1, 1), end: start };
  if (period === "This quarter" || period === "Last quarter") return { start: new Date(start.getFullYear(), start.getMonth() - 3, 1), end: start };
  if (period === "This year") return { start: new Date(start.getFullYear() - 1, 0, 1), end: new Date(start.getFullYear() - 1, now.getMonth(), now.getDate() + 1) };
  if (period === "Last 30 days") return { start: new Date(+start - 30 * 86400000), end: start };
  if (period === "Last 90 days") return { start: new Date(+start - 90 * 86400000), end: start };
  const span = +periodEndForKey(period, now) - +start;
  return { start: new Date(+start - span), end: start };
};
