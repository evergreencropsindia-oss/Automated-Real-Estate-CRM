import { setCommissionStatus } from "@/lib/deal-store";
import {
  clean,
  financeContext,
  financeFailure,
  guardOrigin,
  numberInput,
  requireCondition,
} from "@/lib/finance-service";
import {
  CATEGORY_TYPES,
  normalizeStage,
  PROPERTY_CATEGORIES,
  STAGES,
  type FloorPlanEntry,
  type PaymentMilestone,
} from "@/lib/model";
import { UNIT_COLLECTION_MILESTONES } from "@/lib/operations-model";
import {
  deleteRowById,
  getRows,
  isSheetQuotaError,
  SHEET_QUOTA_ERROR_MESSAGE,
  withSheetLock,
  withSheetRequestCache,
} from "@/lib/sheets-db";
import {
  addAudit,
  bookUnitAtomic,
  bulkCreateUnitsSheet,
  createActivity,
  createPropertyWithUnits,
  createStageChange,
  deleteUnitDetailsByUnitId,
  deleteUnitInterestsByUnitId,
  findClientById,
  findDeveloperById,
  findLeadById,
  findUnitById,
  holdUnitAtomic,
  listLeads,
  listUnitInterests,
  releaseUnitAtomic,
  removeUnitInterest,
  saveUnit,
  sellUnitAtomic,
  syncUnitStatusAtomic,
  UnitConflictError,
  UnitStoreError,
  updateLead,
  upsertUnitInterest,
  verifyUnitMilestoneAtomic,
} from "@/lib/sheets-store";
import { computeUnitListPrice, resolvePropertyImage } from "@/lib/unit-wizard";
import { rowToUnit, UNIT_STATUSES, type UnitStatus, type UnitView } from "@/lib/units-model";
import { loadWorkspace } from "@/lib/workspace";
import { NextRequest } from "next/server";

export const dynamic = "force-dynamic";

function optionalPositiveInt(v: unknown, label: string): number | undefined {
  if (v === undefined || v === null || v === "") return undefined;
  return numberInput(v, label, 1);
}

function optionalAmount(
  v: unknown,
  label: string,
  min = 0,
  max = 10_000_000_000,
): number | undefined {
  if (v === undefined || v === null || v === "") return undefined;
  const normalized =
    typeof v === "string" ? v.replace(/,/g, "").trim() : v;
  if (normalized === "") return undefined;
  return numberInput(normalized, label, min, max);
}

function parseAmenitiesInput(raw: unknown): string[] | undefined {
  if (raw === undefined) return undefined;
  if (Array.isArray(raw)) {
    return Array.from(
      new Set(raw.map((x) => clean(x, 80)).filter(Boolean)),
    ).slice(0, 50);
  }
  if (typeof raw === "string") {
    return Array.from(
      new Set(
        raw
          .split(",")
          .map((x) => clean(x, 80))
          .filter(Boolean),
      ),
    ).slice(0, 50);
  }
  return undefined;
}

function parseMilestonesInput(raw: unknown): PaymentMilestone[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) return undefined;
  return raw
    .filter((x): x is Record<string, unknown> => !!x && typeof x === "object")
    .slice(0, 30)
    .map((x) => ({
      label: clean(x.label, 120),
      percentage: Math.min(100, Math.max(0, Number(x.percentage) || 0)),
      dueStage: clean(x.dueStage, 120),
    }))
    .filter((m) => m.label.length > 0 || m.percentage > 0);
}

function parseFloorPlanInput(raw: unknown): FloorPlanEntry[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) return undefined;
  return raw
    .filter((x): x is Record<string, unknown> => !!x && typeof x === "object")
    .slice(0, 100)
    .map((x) => ({
      floor: clean(x.floor, 20),
      ...(clean(x.tower, 40) ? { tower: clean(x.tower, 40) } : {}),
      unitCount: Math.min(50, Math.max(0, Math.floor(Number(x.unitCount) || 0))),
    }))
    .filter((f) => f.floor.length > 0);
}

function parseOptionalDateIso(raw: unknown, label: string): string | undefined {
  const s = clean(raw, 40);
  if (!s) return undefined;
  const parsed = new Date(s.length === 10 ? `${s}T23:59:59Z` : s);
  requireCondition(Number.isFinite(+parsed), `${label} must be a valid date.`);
  return parsed.toISOString();
}

const CHANNEL_PARTNER_BLOCKED_ACTIONS = new Set([
  "property.createWithUnits",
  "unit.save",
  "unit.create",
  "unit.update",
  "unit.bulkCreate",
  "unit.bulk",
  "unit.hold",
  "unit.book",
  "unit.sell",
  "unit.release",
  "unit.syncStatus",
  "unit.delete",
  "unit.verifyMilestone",
  "unit.commission",
]);

export async function POST(req: NextRequest) {
  return withSheetRequestCache(async () => {
    try {
      guardOrigin(req);
      const ctx = await financeContext(req);
      const canViewAllClients =
        ctx.p.viewAllClients && ctx.user.role !== "Channel Partner";
      const { action, payload: p = {} } = (await req.json()) as {
        action?: string;
        payload?: Record<string, unknown>;
      };

      if (
        ctx.user.role === "Channel Partner" &&
        action &&
        CHANNEL_PARTNER_BLOCKED_ACTIONS.has(action)
      ) {
        requireCondition(
          false,
          "Channel Partners cannot modify unit inventory, holds, bookings, sales, or commissions.",
          403,
        );
      }

      const log = (actionName: string, detail: string) =>
        addAudit(ctx.user.id, ctx.user.name, actionName, detail);

      let id: number | undefined;
      let unit: UnitView | undefined;
      let message = "Unit updated";

      if (action === "property.createWithUnits") {
        ctx.allow("manageInventory");
        const propIn =
          p.property && typeof p.property === "object"
            ? (p.property as Record<string, unknown>)
            : null;
        requireCondition(propIn, "Property details are required.");
        const unitsRaw = Array.isArray(p.units)
          ? (p.units as Array<Record<string, unknown>>)
          : null;
        requireCondition(
          unitsRaw && unitsRaw.length >= 1 && unitsRaw.length <= 500,
          "Provide between 1 and 500 units.",
        );

        const propName = clean(propIn.name, 120);
        const propLocation = clean(propIn.location, 100);
        const propCity = clean(propIn.city, 100);
        requireCondition(propName.length > 0, "Property name is required.");
        requireCondition(propLocation.length > 0, "Location is required.");
        requireCondition(propCity.length > 0, "City is required.");

        const propCategory = clean(propIn.category, 60) || "Residential";
        requireCondition(
          (PROPERTY_CATEGORIES as readonly string[]).includes(propCategory),
          "Choose a valid property category.",
        );
        const validPropTypes = CATEGORY_TYPES[propCategory] ?? [];
        const propType = clean(propIn.type, 60) || validPropTypes[0] || "Apartment";
        requireCondition(
          validPropTypes.includes(propType),
          "Choose a valid property type.",
        );

        const totalFloors = numberInput(
          propIn.totalFloors,
          "Total floors",
          1,
          100,
        );
        const developerId = optionalPositiveInt(
          propIn.developerId,
          "Developer",
        ) ?? null;
        if (developerId) {
          const dev = await findDeveloperById(developerId);
          requireCondition(dev, "Choose a valid developer partner.");
        }

        const propAmenities = parseAmenitiesInput(propIn.amenities) ?? [];
        const propMilestones =
          parseMilestonesInput(propIn.paymentMilestones) ?? [];
        const floorPlan = parseFloorPlanInput(propIn.floorPlan) ?? [];

        const seenKeys = new Set<string>();
        const validatedUnits = [] as Array<{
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
        }>;

        for (let idx = 0; idx < unitsRaw.length; idx++) {
          const u = unitsRaw[idx];
          const unitNo = clean(u.unitNo, 40);
          requireCondition(
            unitNo.length > 0,
            `Row ${idx + 1}: enter a unit number.`,
          );
          const tower = clean(u.tower, 40);
          const dupKey = `${tower.toLowerCase()}::${unitNo.toLowerCase()}`;
          requireCondition(
            !seenKeys.has(dupKey),
            `Duplicate unit ${unitNo}${tower ? ` (${tower})` : ""}.`,
          );
          seenKeys.add(dupKey);

          const unitCat = clean(u.category, 60) || propCategory;
          requireCondition(
            (PROPERTY_CATEGORIES as readonly string[]).includes(unitCat),
            `Unit ${unitNo}: choose a valid category.`,
          );
          const validUnitTypes = CATEGORY_TYPES[unitCat] ?? [];
          const unitType =
            clean(u.type, 60) ||
            (unitCat === propCategory ? propType : validUnitTypes[0] || "Apartment");
          requireCondition(
            validUnitTypes.includes(unitType),
            `Unit ${unitNo}: choose a valid type for ${unitCat}.`,
          );

          const rawStatus = clean(u.status, 30) || "Available";
          requireCondition(
            (UNIT_STATUSES as readonly string[]).includes(rawStatus),
            `Unit ${unitNo}: invalid status.`,
          );
          const status = rawStatus as UnitStatus;

          const carpetSqft =
            optionalAmount(u.carpetSqft, `Unit ${unitNo} carpet area`, 0, 1_000_000) ?? 0;
          const superBuiltupArea =
            optionalAmount(
              u.superBuiltupArea,
              `Unit ${unitNo} built-up area`,
              0,
              1_000_000,
            ) ?? 0;
          const basePrice =
            optionalAmount(u.basePrice, `Unit ${unitNo} base price`, 0) ?? 0;
          const floorRise =
            optionalAmount(u.floorRise, `Unit ${unitNo} floor rise`, 0) ?? 0;
          const plcAmount =
            optionalAmount(u.plcAmount, `Unit ${unitNo} PLC amount`, 0) ?? 0;
          const otherCharges =
            optionalAmount(u.otherCharges, `Unit ${unitNo} other charges`, 0) ?? 0;
          const computedPrice = computeUnitListPrice({
            basePrice,
            floorRise,
            plcAmount,
            otherCharges,
          });
          const explicitListPrice = optionalAmount(
            u.listPrice,
            `Unit ${unitNo} list price`,
            0,
          );
          const listPrice =
            explicitListPrice !== undefined && explicitListPrice > 0
              ? explicitListPrice
              : computedPrice;

          const buyerLeadId =
            optionalPositiveInt(u.buyerLeadId, `Unit ${unitNo} buyer lead`) ?? null;
          const clientId =
            optionalPositiveInt(u.clientId, `Unit ${unitNo} buyer client`) ?? null;

          if (status === "Booked" || status === "Sold") {
            requireCondition(
              buyerLeadId || clientId,
              `Unit ${unitNo} (${status}) requires a buyer client or lead.`,
            );
          }
          if (clientId) {
            const client = await findClientById(clientId);
            requireCondition(
              client,
              `Unit ${unitNo}: buyer client not found.`,
              404,
            );
            requireCondition(
              canViewAllClients || client.ownerId === ctx.user.id,
              `Unit ${unitNo}: buyer client is outside your scope.`,
              403,
            );
          }
          if (buyerLeadId) {
            const lead = await findLeadById(buyerLeadId);
            requireCondition(
              lead,
              `Unit ${unitNo}: buyer lead not found.`,
              404,
            );
            requireCondition(
              canViewAllClients || lead.memberId === ctx.user.id,
              `Unit ${unitNo}: buyer lead is outside your scope.`,
              403,
            );
          }

          const agreementValue =
            optionalAmount(
              u.agreementValue,
              `Unit ${unitNo} agreement value`,
              0,
            ) ?? 0;
          const holdExpiresAt =
            parseOptionalDateIso(
              u.holdExpiresAt,
              `Unit ${unitNo} hold expiry`,
            ) ?? "";

          validatedUnits.push({
            unitNo,
            tower,
            floor: clean(u.floor, 20) || "1",
            category: unitCat,
            type: unitType,
            config: clean(u.config, 40),
            carpetSqft,
            superBuiltupArea,
            facing: clean(u.facing, 40),
            basePrice,
            floorRise,
            plcAmount,
            otherCharges,
            listPrice,
            status,
            description: clean(u.description, 1000),
            amenities: parseAmenitiesInput(u.amenities) ?? propAmenities,
            paymentMilestones:
              parseMilestonesInput(u.paymentMilestones) ?? propMilestones,
            notes: clean(u.notes, 500),
            buyerLeadId,
            clientId,
            agreementValue,
            holdExpiresAt,
          });
        }

        const explicitPrice = optionalAmount(propIn.price, "Price", 0);
        const positivePrices = validatedUnits
          .map((u) => u.listPrice)
          .filter((v) => v > 0);
        const propPrice =
          explicitPrice !== undefined && explicitPrice > 0
            ? explicitPrice
            : positivePrices.length > 0
              ? Math.min(...positivePrices)
              : 0;

        const explicitArea = optionalAmount(
          propIn.area,
          "Area",
          0,
          1_000_000,
        );
        const positiveAreas = validatedUnits
          .map((u) => u.superBuiltupArea || u.carpetSqft)
          .filter((v) => v > 0);
        const propArea =
          explicitArea !== undefined && explicitArea > 0
            ? explicitArea
            : positiveAreas.length > 0
              ? Math.round(
                  positiveAreas.reduce((a, b) => a + b, 0) /
                    positiveAreas.length,
                )
              : 0;

        const explicitCarpet = optionalAmount(
          propIn.carpetArea,
          "Carpet area",
          0,
          1_000_000,
        );
        const positiveCarpets = validatedUnits
          .map((u) => u.carpetSqft)
          .filter((v) => v > 0);
        const propCarpet =
          explicitCarpet !== undefined && explicitCarpet > 0
            ? explicitCarpet
            : positiveCarpets.length > 0
              ? Math.round(
                  positiveCarpets.reduce((a, b) => a + b, 0) /
                    positiveCarpets.length,
                )
              : 0;

        const result = await createPropertyWithUnits({
          property: {
            name: propName,
            projectName: clean(propIn.projectName, 160) || propName,
            category: propCategory,
            type: propType,
            location: propLocation,
            city: propCity,
            developerId,
            reraNumber: clean(propIn.reraNumber, 60).toUpperCase(),
            phase: clean(propIn.phase, 60),
            possession: clean(propIn.possession, 60),
            price: propPrice,
            beds: optionalAmount(propIn.beds, "Bedrooms", 0, 30) ?? 0,
            baths: optionalAmount(propIn.baths, "Bathrooms", 0, 30) ?? 2,
            area: propArea,
            carpetArea: propCarpet,
            description: clean(propIn.description, 1500),
            image: resolvePropertyImage(propIn.image, "/images/cedar.jpg"),
            available:
              propIn.available === undefined ? true : propIn.available === true,
            totalFloors,
            amenities: propAmenities,
            paymentMilestones: propMilestones,
            floorPlan:
              floorPlan.length > 0
                ? floorPlan
                : Array.from(
                    validatedUnits
                      .reduce((acc, u) => {
                        const k = `${u.tower}::${u.floor}`;
                        const cur = acc.get(k) ?? {
                          floor: u.floor,
                          ...(u.tower ? { tower: u.tower } : {}),
                          unitCount: 0,
                        };
                        cur.unitCount += 1;
                        acc.set(k, cur);
                        return acc;
                      }, new Map<string, FloorPlanEntry>())
                      .values(),
                  ),
          },
          units: validatedUnits,
          actorId: ctx.user.id,
          actorName: ctx.user.name,
        });

        return Response.json({
          ok: true,
          id: result.property.id,
          propertyId: result.property.id,
          createdUnits: result.units.length,
          property: result.property,
          message: `${result.property.name} created with ${result.units.length} units`,
          data: await loadWorkspace(ctx.user.id),
        });
      } else if (
        action === "unit.save" ||
        action === "unit.create" ||
        action === "unit.update"
      ) {
        ctx.allow("manageInventory");
        const existingId = optionalPositiveInt(p.id ?? p.unitId, "Unit");
        const propertyId = optionalPositiveInt(p.propertyId, "Property");
        if (!existingId) {
          requireCondition(propertyId, "Select a property project.");
        }

        const unitNo =
          p.unitNo !== undefined ? clean(p.unitNo, 40) : undefined;
        if (!existingId || p.unitNo !== undefined) {
          requireCondition(unitNo && unitNo.length > 0, "Enter a unit number.");
        }

        const carpetSqft = optionalAmount(
          p.carpetSqft,
          "Carpet area",
          0,
          1_000_000,
        );
        const superBuiltupArea = optionalAmount(
          p.superBuiltupArea,
          "Super built-up area",
          0,
          1_000_000,
        );
        const basePrice = optionalAmount(p.basePrice, "Base price");
        const floorRise = optionalAmount(p.floorRise, "Floor rise");
        const plcAmount = optionalAmount(p.plcAmount, "PLC amount");
        const otherCharges = optionalAmount(p.otherCharges, "Other charges");
        const listPrice =
          optionalAmount(p.listPrice, "List price") ??
          optionalAmount(p.agreementValue, "Agreement value");
        const expectedLockVersion = optionalPositiveInt(
          p.expectedLockVersion,
          "Lock version",
        );

        const developerId =
          p.developerId !== undefined
            ? p.developerId
              ? numberInput(p.developerId, "Developer", 1)
              : null
            : undefined;
        const agreementId =
          p.agreementId !== undefined
            ? p.agreementId
              ? numberInput(p.agreementId, "Agreement", 1)
              : null
            : undefined;

        const category =
          p.category !== undefined ? clean(p.category, 60) : undefined;
        if (category) {
          requireCondition(
            (PROPERTY_CATEGORIES as readonly string[]).includes(category),
            "Choose a valid category.",
          );
        }
        const type = p.type !== undefined ? clean(p.type, 60) : undefined;
        const description =
          p.description !== undefined ? clean(p.description, 1000) : undefined;
        const amenities = parseAmenitiesInput(p.amenities);
        const paymentMilestones = parseMilestonesInput(p.paymentMilestones);

        unit = await saveUnit({
          id: existingId,
          propertyId,
          developerId,
          agreementId,
          unitNo,
          tower: p.tower !== undefined ? clean(p.tower, 40) : undefined,
          floor: p.floor !== undefined ? clean(p.floor, 20) : undefined,
          config: p.config !== undefined ? clean(p.config, 40) : undefined,
          carpetSqft,
          superBuiltupArea,
          facing: p.facing !== undefined ? clean(p.facing, 40) : undefined,
          basePrice,
          floorRise,
          plcAmount,
          otherCharges,
          listPrice,
          projectName:
            p.projectName !== undefined ? clean(p.projectName, 160) : undefined,
          reraNumber:
            p.reraNumber !== undefined
              ? clean(p.reraNumber, 60).toUpperCase()
              : undefined,
          notes: p.notes !== undefined ? clean(p.notes, 500) : undefined,
          expectedLockVersion,
          category,
          type,
          description,
          amenities,
          paymentMilestones,
        });
        id = unit.id;
        await log(
          existingId ? "Unit updated" : "Unit added",
          `Unit ${unit.unitNo} ${existingId ? "updated" : "added"}.`,
        );
        message = existingId
          ? `Unit ${unit.unitNo} updated`
          : `Unit ${unit.unitNo} added`;
      } else if (action === "unit.bulkCreate" || action === "unit.bulk") {
        ctx.allow("manageInventory");
        const propertyId = numberInput(p.propertyId, "Project", 1);
        requireCondition(
          Array.isArray(p.units) && p.units.length > 0,
          "Add at least one unit.",
        );
        const items = (p.units as Array<Record<string, unknown>>).map((x) => {
          const basePrice = optionalAmount(x.basePrice, "Base price");
          const floorRise = optionalAmount(x.floorRise, "Floor rise");
          const plcAmount = optionalAmount(x.plcAmount, "PLC amount");
          const otherCharges = optionalAmount(x.otherCharges, "Other charges");
          const listPrice =
            optionalAmount(x.listPrice, "Price") ??
            optionalAmount(x.agreementValue, "Agreement value");
          return {
            unitNo: clean(x.unitNo, 40),
            tower: clean(x.tower, 40),
            floor: clean(x.floor, 20),
            config: clean(x.config, 40),
            facing: clean(x.facing, 40),
            carpetSqft: optionalAmount(x.carpetSqft, "Carpet area", 0, 1_000_000),
            superBuiltupArea: optionalAmount(
              x.superBuiltupArea,
              "Super built-up area",
              0,
              1_000_000,
            ),
            basePrice,
            floorRise,
            plcAmount,
            otherCharges,
            listPrice,
            notes: clean(x.notes, 500),
          };
        });
        const bulk = await bulkCreateUnitsSheet(propertyId, items);
        await log(
          "Units imported",
          `${bulk.created} created, ${bulk.failed} failed.`,
        );
        return Response.json({
          ok: true,
          id: propertyId,
          bulk,
          message: `${bulk.created} units added, ${bulk.failed} skipped`,
          data: await loadWorkspace(ctx.user.id),
        });
      } else if (action === "unit.hold") {
        requireCondition(
          ctx.p.manageInventory || ctx.p.closeDeals,
          "Your role cannot place or release unit holds.",
          403,
        );
        const unitId = numberInput(p.unitId ?? p.id, "Unit", 1);
        const holdExpiresAt = parseOptionalDateIso(
          p.holdExpiresAt,
          "Hold expiry",
        );
        const expectedLockVersion = optionalPositiveInt(
          p.expectedLockVersion,
          "Lock version",
        );
        unit = await holdUnitAtomic({
          unitId,
          holdExpiresAt,
          expectedLockVersion,
        });
        id = unit.id;
        await log(
          "Unit hold updated",
          `Unit ${unit.unitNo} → ${unit.status}.`,
        );
        message =
          unit.status === "On hold"
            ? `Unit ${unit.unitNo} placed on hold`
            : `Hold removed from unit ${unit.unitNo}`;
      } else if (action === "unit.book") {
        requireCondition(
          ctx.p.manageInventory || ctx.p.closeDeals,
          "Your role cannot book units.",
          403,
        );
        const unitId = numberInput(p.unitId ?? p.id, "Unit", 1);
        const leadId = numberInput(p.leadId ?? p.buyerLeadId, "Buyer lead", 1);
        const lead = await findLeadById(leadId);
        requireCondition(lead, "Buyer lead not found.", 404);
        requireCondition(
          canViewAllClients || lead.memberId === ctx.user.id,
          "That buyer lead is outside your scope.",
          403,
        );
        const clientId = lead.clientId;
        const quotationId = optionalPositiveInt(p.quotationId, "Quotation");
        const agreementValue = optionalAmount(
          p.agreementValue,
          "Agreement value",
          1,
        );
        const expectedLockVersion = optionalPositiveInt(
          p.expectedLockVersion,
          "Lock version",
        );

        unit = await bookUnitAtomic({
          unitId,
          leadId,
          clientId,
          quotationId,
          agreementValue,
          expectedLockVersion,
          actorId: ctx.user.id,
        });
        id = unit.id;

        const now = new Date().toISOString();
        const prevStage = normalizeStage(lead.stage);
        const bookedIdx = STAGES.indexOf("Booked");
        const prevIdx = STAGES.indexOf(prevStage as (typeof STAGES)[number]);
        if (
          prevStage === "On hold" ||
          (prevIdx !== -1 && prevIdx < bookedIdx)
        ) {
          await updateLead(lead.id, {
            stage: "Booked",
            stageUpdatedAt: now,
          });
          await createStageChange({
            leadId: lead.id,
            fromStage: lead.stage,
            toStage: "Booked",
            reason: `Unit ${unit.unitNo} booked`,
            actorId: ctx.user.id,
            propertyId: unit.propertyId,
            unitId: unit.id,
          });
        }

        await createActivity({
          leadId: lead.id,
          clientId: lead.clientId,
          memberId: ctx.user.id,
          kind: "event",
          body: `Unit ${unit.unitNo} booked for ${lead.name} by ${ctx.user.name}.`,
          status: "Recorded",
          externalId: null,
        });
        await log(
          "Unit booked",
          `Unit ${unit.unitNo} booked for ${lead.name}.`,
        );
        message = `Unit ${unit.unitNo} booked`;
      } else if (action === "unit.sell") {
        requireCondition(
          ctx.p.manageInventory || ctx.p.closeDeals,
          "Your role cannot mark units as sold.",
          403,
        );
        const unitId = numberInput(p.unitId ?? p.id, "Unit", 1);
        const agreementValue = optionalAmount(
          p.agreementValue,
          "Agreement value",
          1,
        );
        const expectedLockVersion = optionalPositiveInt(
          p.expectedLockVersion,
          "Lock version",
        );

        unit = await sellUnitAtomic({
          unitId,
          agreementValue,
          expectedLockVersion,
          actorId: ctx.user.id,
        });
        id = unit.id;
        await log("Unit sold", `Unit ${unit.unitNo} marked Sold.`);
        message = `Unit ${unit.unitNo} marked Sold`;
      } else if (action === "unit.release") {
        ctx.allow("manageInventory");
        const unitId = numberInput(p.unitId ?? p.id, "Unit", 1);
        const reason = clean(p.reason, 500);
        requireCondition(
          reason.trim().length >= 5,
          "Release reason must be at least 5 characters.",
        );
        const expectedLockVersion = optionalPositiveInt(
          p.expectedLockVersion,
          "Lock version",
        );

        unit = await releaseUnitAtomic({
          unitId,
          reason,
          expectedLockVersion,
          actorId: ctx.user.id,
        });
        id = unit.id;
        message = `Unit ${unit.unitNo} released back to Available`;
      } else if (action === "unit.syncStatus") {
        const unitId = numberInput(p.unitId ?? p.id, "Unit", 1);
        const rawStatus = clean(p.status, 30);
        requireCondition(
          (UNIT_STATUSES as readonly string[]).includes(rawStatus),
          "Choose a valid unit status (Available, On hold, Booked, or Sold).",
        );
        const targetStatus = rawStatus as UnitStatus;

        const existingUnit = await findUnitById(unitId);
        requireCondition(existingUnit, "Unit not found.", 404);

        const allowFromSold =
          ctx.p.manageCommission || ctx.user.role === "Admin";
        if (targetStatus === "Available" && existingUnit.status === "Sold") {
          requireCondition(
            allowFromSold,
            "Only Master can reverse a Sold unit back to Available.",
            403,
          );
          requireCondition(
            clean(p.reason, 500).trim().length >= 5,
            "Release reason must be at least 5 characters.",
          );
        } else {
          requireCondition(
            ctx.p.manageInventory || ctx.p.closeDeals,
            "Your role cannot update primary unit status.",
            403,
          );
        }

        const clientId =
          optionalPositiveInt(p.clientId, "Buyer client") ?? null;
        const leadId =
          optionalPositiveInt(p.leadId ?? p.buyerLeadId, "Buyer lead") ?? null;

        if (clientId) {
          const client = await findClientById(clientId);
          requireCondition(client, "Buyer client not found.", 404);
          requireCondition(
            canViewAllClients || client.ownerId === ctx.user.id,
            "That buyer client is outside your scope.",
            403,
          );
        }
        if (leadId) {
          const lead = await findLeadById(leadId);
          requireCondition(lead, "Buyer lead not found.", 404);
          requireCondition(
            canViewAllClients || lead.memberId === ctx.user.id,
            "That buyer lead is outside your scope.",
            403,
          );
        }

        const agreementValue = optionalAmount(
          p.agreementValue,
          "Agreement value",
          1,
        );
        const holdExpiresAt = parseOptionalDateIso(
          p.holdExpiresAt,
          "Hold expiry",
        );
        const expectedLockVersion = optionalPositiveInt(
          p.expectedLockVersion,
          "Lock version",
        );

        unit = await syncUnitStatusAtomic({
          unitId,
          status: targetStatus,
          clientId,
          leadId,
          agreementValue,
          holdExpiresAt,
          reason: p.reason !== undefined ? clean(p.reason, 500) : undefined,
          expectedLockVersion,
          actorId: ctx.user.id,
          allowFromSold,
        });
        id = unit.id;
        message = `Unit ${unit.unitNo} synced to ${unit.status}`;
      } else if (action === "unit.interest.set") {
        requireCondition(
          ctx.p.manageInventory ||
            ctx.p.closeDeals ||
            ctx.p.bookVisits ||
            canViewAllClients,
          "Your role cannot mark unit interest.",
          403,
        );
        const unitId = numberInput(p.unitId ?? p.id, "Unit", 1);
        const existingUnit = await findUnitById(unitId);
        requireCondition(existingUnit, "Unit not found.", 404);

        let clientId =
          optionalPositiveInt(p.clientId, "Buyer client") ?? null;
        let leadId =
          optionalPositiveInt(p.leadId ?? p.buyerLeadId, "Buyer lead") ?? null;
        requireCondition(
          clientId || leadId,
          "Select a buyer client or lead to mark Interested.",
        );

        let buyerMemberId: number | null = ctx.user.id;
        let buyerLabel = "Buyer";

        if (clientId) {
          const client = await findClientById(clientId);
          requireCondition(client, "Buyer client not found.", 404);
          requireCondition(
            canViewAllClients || client.ownerId === ctx.user.id,
            "That buyer client is outside your scope.",
            403,
          );
          buyerMemberId = client.ownerId ?? ctx.user.id;
          buyerLabel = client.name;
        }
        if (leadId) {
          const lead = await findLeadById(leadId);
          requireCondition(lead, "Buyer lead not found.", 404);
          requireCondition(
            canViewAllClients || lead.memberId === ctx.user.id,
            "That buyer lead is outside your scope.",
            403,
          );
          if (!clientId) clientId = lead.clientId;
          buyerMemberId = lead.memberId || buyerMemberId;
          buyerLabel = lead.name;
        } else if (clientId) {
          const openLead = (await listLeads(ctx.user.id)).find(
            (l) =>
              l.clientId === clientId &&
              normalizeStage(l.stage) !== "Cancelled",
          );
          if (openLead) leadId = openLead.id;
        }

        const interest = await upsertUnitInterest({
          unitId,
          propertyId: existingUnit.propertyId,
          clientId,
          leadId,
          memberId: buyerMemberId,
          note: clean(p.note, 300),
        });

        if (leadId) {
          await createActivity({
            leadId,
            clientId,
            memberId: ctx.user.id,
            kind: "event",
            body: `${buyerLabel} marked Interested on unit ${existingUnit.unitNo} (${existingUnit.projectName || `Property #${existingUnit.propertyId}`}).`,
            status: "Recorded",
            externalId: null,
          });
        }
        await log(
          "Unit interest recorded",
          `${buyerLabel} marked Interested on unit ${existingUnit.unitNo}.`,
        );

        const interestedCount = (await listUnitInterests()).filter(
          (i) => i.unitId === unitId && i.status === "Interested",
        ).length;

        return Response.json({
          ok: true,
          id: interest.id,
          unitId,
          interestedCount,
          message: `${buyerLabel} marked Interested on unit ${existingUnit.unitNo}`,
          data: await loadWorkspace(ctx.user.id),
        });
      } else if (action === "unit.interest.remove") {
        requireCondition(
          ctx.p.manageInventory ||
            ctx.p.closeDeals ||
            ctx.p.bookVisits ||
            canViewAllClients,
          "Your role cannot remove unit interest.",
          403,
        );
        const interestId = optionalPositiveInt(p.interestId, "Interest");
        let unitId = optionalPositiveInt(p.unitId ?? p.id, "Unit");
        let clientId =
          optionalPositiveInt(p.clientId, "Buyer client") ?? null;
        let leadId =
          optionalPositiveInt(p.leadId ?? p.buyerLeadId, "Buyer lead") ?? null;
        let clientLeadIds: number[] | undefined;

        if (interestId) {
          const entry = (await listUnitInterests()).find(
            (i) => i.id === interestId,
          );
          requireCondition(entry, "Unit interest record not found.", 404);
          unitId = unitId ?? entry.unitId;
          clientId = clientId ?? entry.clientId;
          leadId = leadId ?? entry.leadId;

          let inScope = canViewAllClients;
          if (!inScope) {
            if (entry.clientId !== null || entry.leadId !== null) {
              if (entry.clientId !== null) {
                const client = await findClientById(entry.clientId);
                if (client && client.ownerId === ctx.user.id) inScope = true;
              }
              if (!inScope && entry.leadId !== null) {
                const lead = await findLeadById(entry.leadId);
                if (lead && lead.memberId === ctx.user.id) inScope = true;
              }
            } else {
              inScope = entry.memberId === ctx.user.id;
            }
          }
          requireCondition(
            inScope,
            "That buyer interest is outside your scope.",
            403,
          );
        } else {
          requireCondition(unitId, "Unit is required.");
          requireCondition(
            clientId || leadId,
            "Specify a buyer client, lead, or interestId to remove.",
          );
          if (clientId) {
            const client = await findClientById(clientId);
            requireCondition(client, "Buyer client not found.", 404);
            requireCondition(
              canViewAllClients || client.ownerId === ctx.user.id,
              "That buyer client is outside your scope.",
              403,
            );
            if (!leadId) {
              clientLeadIds = (await listLeads(ctx.user.id))
                .filter(
                  (l) =>
                    l.clientId === clientId &&
                    (canViewAllClients || l.memberId === ctx.user.id),
                )
                .map((l) => l.id);
            }
          }
          if (leadId) {
            const lead = await findLeadById(leadId);
            requireCondition(lead, "Buyer lead not found.", 404);
            requireCondition(
              canViewAllClients || lead.memberId === ctx.user.id,
              "That buyer lead is outside your scope.",
              403,
            );
            if (!clientId && lead.clientId) {
              clientId = lead.clientId;
            }
          }
        }

        await removeUnitInterest({
          unitId,
          clientId,
          leadId,
          leadIds: clientLeadIds,
          interestId,
        });
        await log(
          "Unit interest removed",
          `Removed Interested mark on unit #${unitId}.`,
        );

        const interestedCount = (await listUnitInterests()).filter(
          (i) => i.unitId === unitId && i.status === "Interested",
        ).length;

        return Response.json({
          ok: true,
          unitId,
          interestedCount,
          message: "Interest removed from unit",
          data: await loadWorkspace(ctx.user.id),
        });
      } else if (action === "unit.verifyMilestone") {
        requireCondition(
          ctx.p.manageCommission ||
            (ctx.p.manageBilling && ctx.p.viewFinancials),
          "Your role cannot verify unit collection milestones.",
          403,
        );
        const unitId = numberInput(p.unitId ?? p.id, "Unit", 1);
        const milestone = clean(p.milestone, 40);
        requireCondition(
          (UNIT_COLLECTION_MILESTONES as readonly string[]).includes(milestone),
          "Choose a valid collection milestone (None, 10% collected, or Full payment).",
        );
        const expectedLockVersion = optionalPositiveInt(
          p.expectedLockVersion,
          "Lock version",
        );

        unit = await verifyUnitMilestoneAtomic({
          unitId,
          milestone,
          expectedLockVersion,
          actorId: ctx.user.id,
        });
        id = unit.id;
        message = `Unit ${unit.unitNo} collection milestone set to ${unit.collectionMilestone}`;
      } else if (action === "unit.delete") {
        ctx.allow("manageInventory");
        const unitId = numberInput(p.unitId ?? p.id, "Unit", 1);
        const expectedLockVersion = optionalPositiveInt(
          p.expectedLockVersion,
          "Lock version",
        );
        const deletedUnit = await withSheetLock("tab:Units", async () => {
          const rows = await getRows("Units");
          const cur = rows.find((r, i) => rowToUnit(r, i).id === unitId);
          requireCondition(cur, "Unit not found.", 404);
          const curUnit = rowToUnit(cur);
          if (curUnit.status !== "Available") {
            throw new UnitConflictError(
              "Only available units can be deleted. Release the booking first.",
            );
          }
          if (
            expectedLockVersion !== undefined &&
            curUnit.lockVersion !== expectedLockVersion
          ) {
            throw new UnitConflictError(
              `Unit lock version mismatch (expected ${expectedLockVersion}, found ${curUnit.lockVersion}).`,
            );
          }
          await Promise.all([
            deleteUnitDetailsByUnitId(unitId),
            deleteUnitInterestsByUnitId(unitId),
          ]);
          await deleteRowById("Units", String(unitId));
          return curUnit;
        });
        id = unitId;
        await log("Unit deleted", `Unit ${deletedUnit.unitNo} deleted.`);
        message = `Unit ${deletedUnit.unitNo} deleted`;
      } else if (action === "unit.commission") {
        ctx.allow("manageCommission");
        const unitId = numberInput(p.unitId ?? p.id, "Unit", 1);
        unit = await setCommissionStatus(unitId, clean(p.status, 30));
        id = unit.id;
        await log(
          "Unit commission updated",
          `Unit ${unit.unitNo} → ${unit.commissionStatus}.`,
        );
        message = `Commission marked ${unit.commissionStatus}`;
      } else {
        requireCondition(false, "Unknown unit action.");
      }

      return Response.json({
        ok: true,
        id,
        unit,
        message,
        data: await loadWorkspace(ctx.user.id),
      });
    } catch (error) {
      if (isSheetQuotaError(error)) {
        return Response.json(
          { error: SHEET_QUOTA_ERROR_MESSAGE },
          { status: 429 },
        );
      }
      if (error instanceof UnitStoreError) {
        return Response.json(
          { error: error.message },
          { status: error.status },
        );
      }
      return financeFailure(error);
    }
  });
}
