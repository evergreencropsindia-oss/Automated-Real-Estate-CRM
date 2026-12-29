import type { PaymentMilestone } from "./model";
import { UNIT_COLLECTION_MILESTONES } from "./operations-model";

export const UNIT_STATUSES = ["Available", "On hold", "Booked", "Sold"] as const;
export type UnitStatus = (typeof UNIT_STATUSES)[number];

export interface UnitInterest {
  id: number;
  unitId: number;
  propertyId: number;
  clientId: number | null;
  leadId: number | null;
  memberId: number | null;
  buyerName: string;
  buyerPhone: string;
  status: "Interested" | "Withdrawn";
  note: string;
  createdAt: string;
  updatedAt: string;
}

export interface UnitView {
  id: number;
  propertyId: number;
  developerId: number | null;
  agreementId: number | null;
  unitNo: string;
  tower: string;
  floor: string;
  config: string;
  carpetSqft: number;
  listPrice: number;
  status: UnitStatus;
  buyerLeadId: number | null;
  bookedAt: string;
  soldAt: string;
  agreementValue: number;
  commissionStatus: string;
  commissionAmount: number;
  notes: string;
  projectName: string;
  reraNumber: string;
  superBuiltupArea: number;
  facing: string;
  basePrice: number;
  floorRise: number;
  plcAmount: number;
  otherCharges: number;
  clientId: number | null;
  quotationId: number | null;
  holdExpiresAt: string;
  collectionMilestone: string;
  collectionVerifiedAt: string;
  collectionVerifiedBy: number | null;
  lockVersion: number;
  createdAt?: string;
  updatedAt?: string;
  category?: string;
  type?: string;
  description?: string;
  amenities?: string[];
  paymentMilestones?: PaymentMilestone[];
  interestedCount?: number;
  interestedBuyers?: UnitInterest[];
}

export const n = (v: string | undefined) => { const x = Number(String(v ?? "").replace(/,/g, "")); return Number.isFinite(x) ? x : 0; };
export const intOrNull = (v: string | undefined) => { const x = Number(v); return Number.isInteger(x) && x > 0 ? x : null; };

export function rowToUnit(r: Record<string, string>, idx = 0): UnitView {
  const rawStatus = (r.status || "").trim();
  const status = (UNIT_STATUSES as readonly string[]).includes(rawStatus) ? (rawStatus as UnitStatus) : "Available";
  const rawMilestone = (r.collection_milestone || "").trim();
  const collectionMilestone = (UNIT_COLLECTION_MILESTONES as readonly string[]).includes(rawMilestone)
    ? rawMilestone
    : "None";
  return {
    id: n(r.id) || idx + 1,
    propertyId: n(r.property_id),
    developerId: intOrNull(r.developer_id),
    agreementId: intOrNull(r.agreement_id),
    unitNo: r.unit_no || "",
    tower: r.tower || "",
    floor: r.floor || "",
    config: r.config || "",
    carpetSqft: n(r.carpet_sqft),
    listPrice: n(r.list_price),
    status,
    buyerLeadId: intOrNull(r.buyer_lead_id),
    bookedAt: r.booked_at || "",
    soldAt: r.sold_at || "",
    agreementValue: n(r.agreement_value),
    commissionStatus: r.commission_status || "",
    commissionAmount: n(r.commission_amount),
    notes: r.notes || "",
    projectName: r.project_name || "",
    reraNumber: r.rera_number || "",
    superBuiltupArea: n(r.super_builtup_area),
    facing: r.facing || "",
    basePrice: n(r.base_price),
    floorRise: n(r.floor_rise),
    plcAmount: n(r.plc_amount),
    otherCharges: n(r.other_charges),
    clientId: intOrNull(r.client_id),
    quotationId: intOrNull(r.quotation_id),
    holdExpiresAt: r.hold_expires_at || "",
    collectionMilestone,
    collectionVerifiedAt: r.collection_verified_at || "",
    collectionVerifiedBy: intOrNull(r.collection_verified_by),
    lockVersion: Math.max(1, n(r.lock_version) || 1),
    createdAt: r.created_at || "",
    updatedAt: r.updated_at || "",
  };
}

