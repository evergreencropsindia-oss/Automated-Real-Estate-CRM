import { resolveViewer } from "@/lib/access";
import {
  clean,
  financeContext,
  financeFailure,
  guardOrigin,
  requireCondition,
} from "@/lib/finance-service";
import {
  createPropertyPhoto,
  findPropertyById,
  findPropertyPhotoById,
  getPropertyPhotoPayload,
  listPropertyPhotos,
} from "@/lib/sheets-store";
import { loadWorkspace } from "@/lib/workspace";
import { NextRequest } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_FILES = 10;
// Stay safely below Vercel's 4.5 MB serverless request body cap.
const MAX_TOTAL_UPLOAD = Math.floor(3.5 * 1024 * 1024);
const TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};
const SIG = (b: Buffer, type: string) =>
  type === "image/png"
    ? b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    : type === "image/jpeg"
      ? b[0] === 255 && b[1] === 216
      : b.subarray(0, 4).toString("ascii") === "RIFF" &&
        b.subarray(8, 12).toString("ascii") === "WEBP";

export async function POST(req: NextRequest) {
  try {
    guardOrigin(req);
    const ctx = await financeContext(req);
    requireCondition(
      ctx.p.manageInventory || ctx.p.managePartnerProfile,
      "Your role cannot upload property photos.",
      403,
    );
    const contentLength = Number(req.headers.get("content-length") || 0);
    requireCondition(
      contentLength <= MAX_TOTAL_UPLOAD,
      "The upload is too large. Maximum total upload size is 3.5 MB.",
      413,
    );
    const reader = req.body?.getReader();
    requireCondition(reader, "No upload received.");
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        requireCondition(
          size <= MAX_TOTAL_UPLOAD,
          "The upload is too large. Maximum total upload size is 3.5 MB.",
          413,
        );
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    const blob = new Response(new Uint8Array(Buffer.concat(chunks)), {
      headers: { "Content-Type": req.headers.get("content-type") || "" },
    });
    const form = await blob.formData();
    const propertyId = Number(form.get("propertyId") || 0);
    requireCondition(
      Number.isInteger(propertyId) && propertyId > 0,
      "Choose a property.",
    );
    const prop = await findPropertyById(propertyId);
    requireCondition(prop, "Property not found.", 404);
    const files = form
      .getAll("photos")
      .filter((f): f is File => f instanceof File);
    requireCondition(files.length > 0, "Choose at least one photo.");
    const existing = (await listPropertyPhotos()).filter(
      (p) => p.propertyId === propertyId,
    ).length;
    requireCondition(
      existing + files.length <= MAX_FILES,
      `A property can have at most ${MAX_FILES} photos. This one already has ${existing}; remove some before uploading more.`,
    );

    const validated: {
      name: string;
      mimeType: string;
      bytes: Buffer;
      caption: string;
      sortOrder: number;
      isCover: boolean;
    }[] = [];
    const caption = clean(form.get("caption"), 200) || "";
    let totalBytes = 0;
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      totalBytes += f.size;
      requireCondition(
        f.size > 0 && f.size <= MAX_TOTAL_UPLOAD && totalBytes <= MAX_TOTAL_UPLOAD,
        `${f.name}: total photo upload must be under 3.5 MB.`,
        413,
      );
      const mime = TYPES[f.type];
      requireCondition(
        mime,
        `${f.name}: only JPG, PNG and WebP photos are supported.`,
      );
      const bytes = Buffer.from(await f.arrayBuffer());
      requireCondition(
        SIG(bytes, f.type),
        `${f.name}: the file content is not a valid ${mime.toUpperCase()} image.`,
      );
      const name = f.name.replace(/[\x00-\x1f<>:"/\\|?*]/g, "_").slice(0, 140);
      validated.push({
        name,
        mimeType: f.type,
        bytes,
        caption,
        sortOrder: existing + i,
        isCover: existing === 0 && i === 0,
      });
    }

    const previews: string[] = [];
    for (const item of validated) {
      await createPropertyPhoto(
        {
          propertyId,
          name: item.name,
          mimeType: item.mimeType,
          size: item.bytes.length,
          caption: item.caption,
          sortOrder: item.sortOrder,
          isCover: item.isCover,
          uploadedById: ctx.user.id,
        },
        item.bytes.toString("base64"),
      );
      previews.push(item.name);
    }

    return Response.json({
      ok: true,
      message: `${previews.length} photo${previews.length === 1 ? "" : "s"} uploaded to ${prop.name} (${existing + previews.length}/${MAX_FILES})`,
      data: await loadWorkspace(ctx.user.id),
    });
  } catch (e) {
    return financeFailure(e);
  }
}

export async function GET(req: NextRequest) {
  const viewer = await resolveViewer(req.cookies);
  if (viewer === null) {
    return Response.json({ error: "Please sign in." }, { status: 401 });
  }
  const id = Number(req.nextUrl.searchParams.get("id") || 0);
  if (!id) {
    return Response.json({ error: "Missing photo id" }, { status: 400 });
  }
  const row = await findPropertyPhotoById(id);
  if (!row) {
    return Response.json({ error: "Photo not found" }, { status: 404 });
  }
  const payload = await getPropertyPhotoPayload(id);
  if (!payload) {
    return Response.json({ error: "Photo content not found" }, { status: 404 });
  }
  return new Response(new Uint8Array(Buffer.from(payload, "base64")), {
    headers: {
      "Content-Type": row.mimeType,
      "Content-Disposition": `inline; filename="${encodeURIComponent(row.name)}"`,
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
