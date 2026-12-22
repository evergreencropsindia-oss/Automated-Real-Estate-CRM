import { setCommissionStatus } from "@/lib/deal-store";
import {
  clean,
  financeContext,
  financeFailure,
  guardOrigin,
  numberInput,
  requireCondition,
} from "@/lib/finance-service";
import { normalizeStage, STAGES } from "@/lib/model";
import { UNIT_COLLECTION_MILESTONES } from "@/lib/operations-model";
import {
  deleteRowById,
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
  createStageChange,
  findLeadById,
  findUnitById,
  holdUnitAtomic,
  releaseUnitAtomic,
  saveUnit,
  sellUnitAtomic,
  UnitConflictError,
  UnitStoreError,
  updateLead,
  verifyUnitMilestoneAtomic,
} from "@/lib/sheets-store";
import { type UnitView } from "@/lib/units-model";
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

export async function POST(req: NextRequest) {
  return withSheetRequestCache(async () => {
    try {
      guardOrigin(req);
      const ctx = await financeContext(req);
      const { action, payload: p = {} } = (await req.json()) as {
        action?: string;
        payload?: Record<string, unknown>;
      };

      const log = (actionName: string, detail: string) =>
        addAudit(ctx.user.id, ctx.user.name, actionName, detail);

      let id: number | undefined;
      let unit: UnitView | undefined;
      let message = "Unit updated";

      if (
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
          ctx.p.manageInventory || ctx.p.bookVisits,
          "Your role cannot place or release unit holds.",
          403,
        );
        const unitId = numberInput(p.unitId ?? p.id, "Unit", 1);
        const rawExp = clean(p.holdExpiresAt, 40);
        let holdExpiresAt: string | undefined;
        if (rawExp) {
          const parsed = new Date(rawExp.length === 10 ? `${rawExp}T23:59:59Z` : rawExp);
          requireCondition(
            Number.isFinite(+parsed),
            "Hold expiry must be a valid date.",
          );
          holdExpiresAt = parsed.toISOString();
        }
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
          ctx.p.manageInventory || ctx.p.bookVisits || ctx.p.closeDeals,
          "Your role cannot book units.",
          403,
        );
        const unitId = numberInput(p.unitId ?? p.id, "Unit", 1);
        const leadId = numberInput(p.leadId ?? p.buyerLeadId, "Buyer lead", 1);
        const lead = await findLeadById(leadId);
        requireCondition(lead, "Buyer lead not found.", 404);
        requireCondition(
          ctx.p.viewAllClients || lead.memberId === ctx.user.id,
          "That buyer lead is outside your scope.",
          403,
        );
        const clientId =
          optionalPositiveInt(p.clientId, "Client") ?? lead.clientId;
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
        const existing = await findUnitById(unitId);
        requireCondition(existing, "Unit not found.", 404);
        if (existing.status !== "Available") {
          throw new UnitConflictError(
            "Only available units can be deleted. Release the booking first.",
          );
        }
        const expectedLockVersion = optionalPositiveInt(
          p.expectedLockVersion,
          "Lock version",
        );
        if (
          expectedLockVersion !== undefined &&
          existing.lockVersion !== expectedLockVersion
        ) {
          throw new UnitConflictError(
            `Unit lock version mismatch (expected ${expectedLockVersion}, found ${existing.lockVersion}).`,
          );
        }
        await withSheetLock("tab:Units", () =>
          deleteRowById("Units", String(unitId)),
        );
        id = unitId;
        await log("Unit deleted", `Unit ${existing.unitNo} deleted.`);
        message = `Unit ${existing.unitNo} deleted`;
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
