import { resolveViewer } from "@/lib/access";
import { adminPermission, defaultPermission } from "@/lib/permissions";
import { listReraImports } from "@/lib/rera-import-store";
import {
  getRows,
  isSheetQuotaError,
  SHEET_QUOTA_ERROR_MESSAGE,
  sheetsConfigured,
  withSheetRequestCache,
} from "@/lib/sheets-db";
import {
  findMemberById,
  getPermissionsMatrix,
  rowToReraProject,
} from "@/lib/sheets-store";
import { ensureWorkspace } from "@/lib/workspace";
import { NextRequest } from "next/server";

export const dynamic = "force-dynamic";

const INACTIVE_STATUS_RE = /\b(completed|lapsed|revoked|cancelled)\b/i;

export async function GET(req: NextRequest) {
  return withSheetRequestCache(async () => {
    try {
      const viewer = await resolveViewer(req.cookies);
      if (viewer === null) {
        return Response.json(
          { error: "Please sign in to access MahaRERA projects." },
          { status: 401 },
        );
      }

      await ensureWorkspace();
      const user = await findMemberById(viewer);
      if (!user || !user.active) {
        return Response.json(
          { error: "This account is not active." },
          { status: 403 },
        );
      }

      const matrix =
        user.role === "Admin" ? [] : await getPermissionsMatrix();
      const perms =
        user.role === "Admin"
          ? adminPermission()
          : matrix.find((r) => r.role === user.role) ||
            defaultPermission(user.role);

      if (
        !perms.manageRera &&
        !perms.viewAllClients &&
        !perms.manageInventory
      ) {
        return Response.json(
          { error: "Your role cannot view MahaRERA projects." },
          { status: 403 },
        );
      }

      const [rawProjects, importLogs] = sheetsConfigured()
        ? await Promise.all([getRows("ReraProjects"), listReraImports()])
        : [[], []];

      const allProjects = rawProjects
        .map((r, i) => rowToReraProject(r, i))
        .sort(
          (a, b) =>
            (b.registrationDate || "").localeCompare(
              a.registrationDate || "",
            ) || b.id - a.id,
        );

      const sp = req.nextUrl.searchParams;
      const district = (sp.get("district") || "").trim();
      const taluka = (sp.get("taluka") || "").trim().toLowerCase();
      const area = (sp.get("area") || "").trim().toLowerCase();
      const pincode = (sp.get("pincode") || "").trim();
      const projectStatus = (sp.get("projectStatus") || "All").trim();
      const hasPhone = (sp.get("hasPhone") || "").trim().toLowerCase();
      const claimState = (sp.get("claimState") || "all").trim().toLowerCase();
      const q = (sp.get("q") || "").trim().toLowerCase();

      const matchesDistrict = (p: (typeof allProjects)[number]) =>
        !district ||
        district.toLowerCase() === "all maharashtra" ||
        p.district.trim().toLowerCase() === district.toLowerCase();

      const matchesTaluka = (p: (typeof allProjects)[number]) =>
        !taluka || p.taluka.toLowerCase().includes(taluka);

      const matchesArea = (p: (typeof allProjects)[number]) => {
        if (!area) return true;
        const hay = [p.area, p.location, p.taluka].map((x) => x.toLowerCase());
        return hay.some((x) => x.includes(area));
      };

      const districtSet = new Set<string>();
      const talukaSet = new Set<string>();
      const areaSet = new Set<string>();
      const pincodeSet = new Set<string>();
      for (const p of allProjects) {
        if (p.district.trim()) districtSet.add(p.district.trim());
        if (matchesDistrict(p)) {
          if (p.taluka.trim()) talukaSet.add(p.taluka.trim());
          if (matchesTaluka(p)) {
            if (p.area.trim()) areaSet.add(p.area.trim());
            if (matchesArea(p) && p.pincode.trim()) {
              pincodeSet.add(p.pincode.trim());
            }
          }
        }
      }

      const pageRaw = Number(sp.get("page") || 1);
      const pageSizeRaw = Number(sp.get("pageSize") || 50);
      const page =
        Number.isFinite(pageRaw) && pageRaw >= 1 ? Math.floor(pageRaw) : 1;
      const pageSize =
        Number.isFinite(pageSizeRaw) && pageSizeRaw >= 1
          ? Math.min(200, Math.floor(pageSizeRaw))
          : 50;

      const nowMs = Date.now();
      const thirtyDaysAgoMs = nowMs - 30 * 86400000;

      const filtered = allProjects.filter((p) => {
        if (
          district &&
          district.toLowerCase() !== "all maharashtra" &&
          p.district.trim().toLowerCase() !== district.toLowerCase()
        ) {
          return false;
        }
        if (taluka && !p.taluka.toLowerCase().includes(taluka)) {
          return false;
        }
        if (area) {
          const hay = [p.area, p.location, p.taluka].map((x) =>
            x.toLowerCase(),
          );
          if (!hay.some((x) => x.includes(area))) return false;
        }
        if (pincode && !p.pincode.startsWith(pincode)) {
          return false;
        }

        const psNorm = projectStatus.toLowerCase();
        if (psNorm && psNorm !== "all") {
          const statusText = `${p.projectStatus} ${p.status} ${p.statusFlags}`.toLowerCase();
          if (psNorm === "ongoing") {
            if (INACTIVE_STATUS_RE.test(statusText)) return false;
          } else if (psNorm === "new") {
            const regMs = p.registrationDate ? Date.parse(p.registrationDate) : NaN;
            const isRecent = Number.isFinite(regMs) && regMs >= thirtyDaysAgoMs;
            if (!isRecent && !statusText.includes("new")) return false;
          } else if (psNorm === "extended") {
            if (!statusText.includes("extend")) return false;
          } else if (psNorm === "completed") {
            if (!statusText.includes("completed")) return false;
          } else if (!statusText.includes(psNorm)) {
            return false;
          }
        }

        if (hasPhone === "true" && !p.promoterPhone.trim()) return false;
        if (hasPhone === "false" && p.promoterPhone.trim()) return false;

        if (claimState === "unclaimed" && p.leadId !== null) return false;
        if (claimState === "claimed" && p.leadId === null) return false;

        if (q) {
          const hay = [
            p.projectName,
            p.promoter,
            p.registrationNumber,
            p.promoterPhone,
            p.pincode,
            p.area,
            p.taluka,
            p.district,
          ]
            .join(" ")
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }

        return true;
      });

      const start = (page - 1) * pageSize;
      const items = filtered.slice(start, start + pageSize);

      return Response.json(
        {
          ok: true,
          total: allProjects.length,
          filteredCount: filtered.length,
          page,
          pageSize,
          items,
          facets: {
            districts: [...districtSet].sort((a, b) => a.localeCompare(b)),
            talukas: [...talukaSet].sort((a, b) => a.localeCompare(b)),
            areas: [...areaSet].sort((a, b) => a.localeCompare(b)),
            pincodes: [...pincodeSet].sort((a, b) => a.localeCompare(b)),
          },
          importLogs,
        },
        { headers: { "Cache-Control": "no-store" } },
      );
    } catch (error) {
      if (isSheetQuotaError(error)) {
        return Response.json(
          { error: SHEET_QUOTA_ERROR_MESSAGE },
          { status: 429 },
        );
      }
      return Response.json(
        { error: "Could not load MahaRERA projects." },
        { status: 500 },
      );
    }
  });
}
