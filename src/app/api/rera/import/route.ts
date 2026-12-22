import {
  clean,
  financeContext,
  financeFailure,
  FinanceError,
  guardOrigin,
  requireCondition,
} from "@/lib/finance-service";
import { importReraFileBuffer } from "@/lib/rera-import-store";
import {
  isSheetQuotaError,
  SHEET_QUOTA_ERROR_MESSAGE,
  withSheetRequestCache,
} from "@/lib/sheets-db";
import { addAudit } from "@/lib/sheets-store";
import { loadWorkspace } from "@/lib/workspace";
import { NextRequest } from "next/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_UPLOAD_BYTES = Math.floor(3.5 * 1024 * 1024);

export async function POST(req: NextRequest) {
  return withSheetRequestCache(async () => {
    try {
      guardOrigin(req);
      const ctx = await financeContext(req);
      ctx.allow("manageRera");

      const contentType = req.headers.get("content-type") || "";
      requireCondition(
        contentType.toLowerCase().includes("multipart/form-data"),
        "Upload must be sent as multipart/form-data.",
        400,
      );

      let form: FormData;
      try {
        form = await req.formData();
      } catch {
        throw new FinanceError("Invalid multipart form payload.", 400);
      }

      const fileEntry = form.get("file");
      requireCondition(
        fileEntry &&
          typeof fileEntry === "object" &&
          "arrayBuffer" in fileEntry &&
          typeof (fileEntry as File).arrayBuffer === "function",
        "Attach a .csv or .xlsx file in the 'file' field.",
        400,
      );

      const file = fileEntry as File;
      const fileName = clean(file.name, 180) || "upload";
      if (file.size > MAX_UPLOAD_BYTES) {
        return Response.json(
          {
            error:
              "File exceeds the 3.5 MB upload limit. Split it by district and upload in parts.",
          },
          { status: 413 },
        );
      }
      requireCondition(file.size > 0, "The uploaded file is empty.", 400);

      const lower = fileName.toLowerCase();
      requireCondition(
        !/\.xls$/.test(lower),
        "Legacy .xls binary files are not supported directly; export as .csv or re-save as .xlsx in Excel/Google Sheets.",
        400,
      );
      requireCondition(
        lower.endsWith(".csv") ||
          lower.endsWith(".txt") ||
          lower.endsWith(".xlsx"),
        "Unsupported file type. Upload a .csv or .xlsx file.",
        400,
      );

      const dryRun =
        req.nextUrl.searchParams.get("dryRun") === "true" ||
        String(form.get("dryRun") ?? "").trim().toLowerCase() === "true";

      const rawMode = String(form.get("importMode") ?? "").trim();
      const importMode =
        rawMode === "skip_existing" ? "skip_existing" : "merge";

      const syncDevelopersRaw = String(form.get("syncDevelopers") ?? "true")
        .trim()
        .toLowerCase();
      const syncDevelopers = syncDevelopersRaw !== "false";

      const ongoingOnly =
        String(form.get("ongoingOnly") ?? "")
          .trim()
          .toLowerCase() === "true";

      const area = clean(form.get("area"), 80);
      const pincode = clean(form.get("pincode"), 6);
      requireCondition(
        !pincode || /^[1-9]\d{2,5}$/.test(pincode),
        "Pincode filter must be 3 to 6 digits.",
        400,
      );
      const defaultDistrict = clean(form.get("defaultDistrict"), 80);

      const buffer = Buffer.from(await file.arrayBuffer());
      if (buffer.byteLength > MAX_UPLOAD_BYTES) {
        return Response.json(
          {
            error:
              "File exceeds the 3.5 MB upload limit. Split it by district and upload in parts.",
          },
          { status: 413 },
        );
      }

      let result;
      try {
        result = await importReraFileBuffer({
          buffer,
          fileName,
          defaultDistrict,
          area,
          pincode,
          importMode,
          syncDevelopers,
          ongoingOnly,
          dryRun,
          userId: ctx.user.id,
          userName: ctx.user.name,
        });
      } catch (err) {
        if (isSheetQuotaError(err)) throw err;
        throw new FinanceError(
          err instanceof Error ? err.message : "Could not process RERA file.",
          400,
        );
      }

      if (result.dryRun) {
        return Response.json({
          ok: true,
          ...result,
        });
      }

      await addAudit(
        ctx.user.id,
        ctx.user.name,
        "MahaRERA file imported",
        `${fileName} (${importMode}): ${result.summary.inserted} new, ${result.summary.merged} merged, ${result.summary.skipped} skipped, ${result.summary.failed} failed.`,
      );

      return Response.json({
        ok: true,
        batchId: result.batchId,
        summary: result.summary,
        errorCsv: result.errorCsv,
        data: await loadWorkspace(ctx.user.id),
      });
    } catch (error) {
      if (isSheetQuotaError(error)) {
        return Response.json(
          { error: SHEET_QUOTA_ERROR_MESSAGE },
          { status: 429 },
        );
      }
      return financeFailure(error);
    }
  });
}
