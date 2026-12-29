import type { FloorPlanEntry, PaymentMilestone } from "./model";
import type { UnitStatus } from "./units-model";

export interface FloorDraft {
  floorIndex: number;
  floor: string;
  tower: string;
  unitCount: number;
}

export interface UnitDefaults {
  category: string;
  type: string;
  config?: string;
  carpetSqft?: number;
  superBuiltupArea?: number;
  facing?: string;
  basePrice?: number;
  floorRise?: number;
  floorRisePerFloor?: number;
  plcAmount?: number;
  otherCharges?: number;
  status?: UnitStatus;
  description?: string;
  amenities?: string[];
  paymentMilestones?: PaymentMilestone[];
}

export interface UnitDraft {
  key: string;
  floorIndex: number;
  unitIndex: number;
  unitNo: string;
  tower: string;
  floor: string;
  category: string;
  type: string;
  config: string;
  carpetSqft: number;
  superBuiltupArea: number;
  facing: string;
  basePrice: number;
  floorRise: number;
  plcAmount: number;
  otherCharges: number;
  listPrice: number;
  status: UnitStatus;
  description: string;
  amenities: string[];
  paymentMilestones: PaymentMilestone[];
  notes: string;
  buyerLeadId: number | null;
  clientId: number | null;
  agreementValue: number;
  holdExpiresAt: string;
}

export const PROPERTY_PRESET_IMAGES = [
  "palm-grove",
  "skyline",
  "cedar",
  "parkside",
  "olive",
  "brookfield",
] as const;

export function resolvePropertyImage(
  raw: unknown,
  fallback = "/images/cedar.jpg",
): string {
  const s = String(raw ?? "").trim().slice(0, 300);
  if (!s) return fallback;
  if ((PROPERTY_PRESET_IMAGES as readonly string[]).includes(s)) {
    return `/images/${s}.jpg`;
  }
  if (s.startsWith("/images/") || s.startsWith("/api/photos")) return s;
  return fallback;
}

export const DEFAULT_AMENITY_OPTIONS = [
  "Clubhouse",
  "Swimming pool",
  "Gymnasium",
  "Landscaped garden",
  "24x7 security",
  "Covered parking",
  "Power backup",
  "Children's play area",
  "EV charging",
  "Rainwater harvesting",
] as const;

export const DEFAULT_PAYMENT_MILESTONES: PaymentMilestone[] = [
  { label: "Booking token", percentage: 10, dueStage: "On booking" },
  { label: "Agreement execution", percentage: 20, dueStage: "On agreement" },
  { label: "Plinth & slab progress", percentage: 40, dueStage: "During construction" },
  { label: "Possession & registration", percentage: 30, dueStage: "On possession" },
];

export const UNIT_FACING_OPTIONS = [
  "North",
  "East",
  "West",
  "South",
  "North-East",
  "North-West",
  "South-East",
  "South-West",
] as const;

export function computeUnitListPrice(pricing: {
  basePrice?: number;
  floorRise?: number;
  plcAmount?: number;
  otherCharges?: number;
}): number {
  const base = Math.max(0, Number(pricing.basePrice) || 0);
  const rise = Math.max(0, Number(pricing.floorRise) || 0);
  const plc = Math.max(0, Number(pricing.plcAmount) || 0);
  const other = Math.max(0, Number(pricing.otherCharges) || 0);
  return Math.round(base + rise + plc + other);
}

export function defaultUnitNo(
  tower: string,
  floor: string,
  unitIndex1Based: number,
): string {
  const t = tower.trim();
  const f = floor.trim() || "1";
  const seq = String(Math.max(1, unitIndex1Based)).padStart(2, "0");
  if (f.toUpperCase() === "G") {
    return t ? `${t}-G${seq}` : `G-${seq}`;
  }
  const prefix = t ? `${t}-` : "";
  if (/^\d+$/.test(f)) {
    return `${prefix}${f}${seq}`;
  }
  return `${prefix}${f}-${seq}`;
}

export function generateFloorRows(
  totalFloors: number,
  existingFloors: FloorDraft[] = [],
  startFromGround = false,
  defaultTower = "",
  defaultUnitCount = 2,
): FloorDraft[] {
  const raw = Number(totalFloors);
  const clamped = Number.isFinite(raw)
    ? Math.min(100, Math.max(1, Math.round(raw)))
    : 1;
  const fallbackCount = Math.min(
    50,
    Math.max(0, Math.floor(Number(defaultUnitCount) || 0)),
  );
  const byIdx = new Map<number, FloorDraft>();
  for (const fl of existingFloors) {
    byIdx.set(fl.floorIndex, fl);
  }

  const out: FloorDraft[] = [];
  for (let i = 0; i < clamped; i++) {
    const prev = byIdx.get(i);
    const label = startFromGround
      ? i === 0
        ? "G"
        : String(i)
      : String(i + 1);
    const unitCount =
      prev !== undefined
        ? Math.min(50, Math.max(0, Math.floor(Number(prev.unitCount) || 0)))
        : fallbackCount;
    out.push({
      floorIndex: i,
      floor: label,
      tower: prev !== undefined ? prev.tower : defaultTower,
      unitCount,
    });
  }
  return out;
}

export function generateFloorUnits(
  floor: FloorDraft,
  defaults: UnitDefaults,
  existingUnits: UnitDraft[] = [],
): UnitDraft[] {
  const count = Math.min(
    50,
    Math.max(0, Math.floor(Number(floor.unitCount) || 0)),
  );
  const existingByKey = new Map<string, UnitDraft>();
  for (const u of existingUnits) {
    existingByKey.set(u.key, u);
  }

  const out: UnitDraft[] = [];
  for (let u = 0; u < count; u++) {
    const key = `${floor.floorIndex}::${u}`;
    const prev = existingByKey.get(key);
    if (prev) {
      const prevAutoNo = defaultUnitNo(prev.tower, prev.floor, u + 1);
      const nextUnitNo =
        !prev.unitNo || prev.unitNo === prevAutoNo
          ? defaultUnitNo(floor.tower, floor.floor, u + 1)
          : prev.unitNo;
      out.push({
        ...prev,
        key,
        floorIndex: floor.floorIndex,
        unitIndex: u,
        floor: floor.floor,
        tower: floor.tower,
        unitNo: nextUnitNo,
      });
      continue;
    }

    const basePrice = Math.max(0, Number(defaults.basePrice) || 0);
    const floorRise =
      defaults.floorRise !== undefined
        ? Math.max(0, Number(defaults.floorRise) || 0)
        : Math.max(0, (Number(defaults.floorRisePerFloor) || 0) * floor.floorIndex);
    const plcAmount = Math.max(0, Number(defaults.plcAmount) || 0);
    const otherCharges = Math.max(0, Number(defaults.otherCharges) || 0);
    const listPrice = computeUnitListPrice({
      basePrice,
      floorRise,
      plcAmount,
      otherCharges,
    });

    out.push({
      key,
      floorIndex: floor.floorIndex,
      unitIndex: u,
      unitNo: defaultUnitNo(floor.tower, floor.floor, u + 1),
      tower: floor.tower,
      floor: floor.floor,
      category: defaults.category || "Residential",
      type: defaults.type || "Apartment",
      config: defaults.config || "",
      carpetSqft: Math.max(0, Number(defaults.carpetSqft) || 0),
      superBuiltupArea: Math.max(0, Number(defaults.superBuiltupArea) || 0),
      facing: defaults.facing || "East",
      basePrice,
      floorRise,
      plcAmount,
      otherCharges,
      listPrice,
      status: defaults.status || "Available",
      description: defaults.description || "",
      amenities: [...(defaults.amenities || [])],
      paymentMilestones: (defaults.paymentMilestones || []).map((m) => ({
        ...m,
      })),
      notes: "",
      buyerLeadId: null,
      clientId: null,
      agreementValue: listPrice,
      holdExpiresAt: "",
    });
  }
  return out;
}

export function generateAllUnits(
  floors: FloorDraft[],
  defaults: UnitDefaults,
  existingUnits: UnitDraft[] = [],
): UnitDraft[] {
  return floors.flatMap((fl) => generateFloorUnits(fl, defaults, existingUnits));
}

export function floorsToFloorPlan(floors: FloorDraft[]): FloorPlanEntry[] {
  return floors.map((fl) => ({
    floor: fl.floor,
    ...(fl.tower.trim() ? { tower: fl.tower.trim() } : {}),
    unitCount: Math.min(50, Math.max(0, Math.floor(Number(fl.unitCount) || 0))),
  }));
}
