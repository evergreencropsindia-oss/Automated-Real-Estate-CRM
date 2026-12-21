import { UNIT_STATUSES, type UnitStatus } from "./deal-rules";

export type UnitView = {
  id: number; propertyId: number; developerId: number | null; agreementId: number | null; unitNo: string; tower: string; floor: string;
  config: string; carpetSqft: number; listPrice: number; status: UnitStatus; buyerLeadId: number | null; bookedAt: string; soldAt: string;
  agreementValue: number; commissionStatus: string; commissionAmount: number; notes: string;
};

export const n = (v: string | undefined) => { const x = Number(String(v ?? "").replace(/,/g, "")); return Number.isFinite(x) ? x : 0; };
export const intOrNull = (v: string | undefined) => { const x = Number(v); return Number.isInteger(x) && x > 0 ? x : null; };

export function rowToUnit(r: Record<string, string>, idx = 0): UnitView {
  const status = (UNIT_STATUSES as readonly string[]).includes(r.status) ? (r.status as UnitStatus) : "Available";
  return {
    id: n(r.id) || idx + 1, propertyId: n(r.property_id), developerId: intOrNull(r.developer_id), agreementId: intOrNull(r.agreement_id),
    unitNo: r.unit_no || "", tower: r.tower || "", floor: r.floor || "", config: r.config || "", carpetSqft: n(r.carpet_sqft),
    listPrice: n(r.list_price), status, buyerLeadId: intOrNull(r.buyer_lead_id), bookedAt: r.booked_at || "", soldAt: r.sold_at || "",
    agreementValue: n(r.agreement_value), commissionStatus: r.commission_status || "", commissionAmount: n(r.commission_amount), notes: r.notes || "",
  };
}

