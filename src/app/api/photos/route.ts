import { db } from "@/db";
import { properties, propertyPhotos } from "@/db/schema";
import { and, eq, sql } from "drizzle-orm";
import { NextRequest } from "next/server";
import { financeContext, financeFailure, guardOrigin, requireCondition, clean } from "@/lib/finance-service";
import { loadWorkspace } from "@/lib/workspace";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const MAX_FILES = 10;
const MAX_SIZE = 5 * 1024 * 1024;
const TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const SIG = (b: Buffer, type: string) => type === "image/png" ? b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) : type === "image/jpeg" ? b[0] === 255 && b[1] === 216 : b.subarray(0, 4).toString("ascii") === "RIFF" && b.subarray(8, 12).toString("ascii") === "WEBP";

export async function POST(req: NextRequest) {
  try {
    guardOrigin(req);
    const ctx = await financeContext(req);
    requireCondition(ctx.p.manageInventory || ctx.p.managePartnerProfile, "Your role cannot upload property photos.", 403);
    const contentLength = Number(req.headers.get("content-length") || 0);
    requireCondition(contentLength <= MAX_FILES * MAX_SIZE + 262144, "The upload is too large (10 files × 5 MB).", 413);
    const reader = req.body?.getReader();
    requireCondition(reader, "No upload received.");
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        requireCondition(size <= MAX_FILES * MAX_SIZE + 262144, "The upload is too large.", 413);
        chunks.push(value);
      }
    } finally { reader.releaseLock(); }
    const blob = new Response(new Uint8Array(Buffer.concat(chunks)), { headers: { "Content-Type": req.headers.get("content-type") || "" } });
    const form = await blob.formData();
    const propertyId = Number(form.get("propertyId") || 0);
    requireCondition(Number.isInteger(propertyId) && propertyId > 0, "Choose a property.");
    const [prop] = await db.select().from(properties).where(eq(properties.id, propertyId)).limit(1);
    requireCondition(prop, "Property not found.", 404);
    const files = form.getAll("photos").filter((f): f is File => f instanceof File);
    requireCondition(files.length > 0, "Choose at least one photo.");
    const [count] = await db.select({ n: sql<number>`count(*)::int` }).from(propertyPhotos).where(eq(propertyPhotos.propertyId, propertyId));
    const existing = Number(count?.n || 0);
    requireCondition(existing + files.length <= MAX_FILES, `A property can have at most ${MAX_FILES} photos. This one already has ${existing}; remove some before uploading more.`);
    const previews: string[] = [];
    await db.transaction(async (tx) => {
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        requireCondition(f.size > 0 && f.size <= MAX_SIZE, `${f.name}: each photo must be under 5 MB.`);
        const mime = TYPES[f.type];
        requireCondition(mime, `${f.name}: only JPG, PNG and WebP photos are supported.`);
        const bytes = Buffer.from(await f.arrayBuffer());
        requireCondition(SIG(bytes, f.type), `${f.name}: the file content is not a valid ${mime.toUpperCase()} image.`);
        const name = f.name.replace(/[\x00-\x1f<>:"/\\|?*]/g, "_").slice(0, 140);
        await tx.insert(propertyPhotos).values({
          propertyId, name, mimeType: f.type, size: bytes.length, payload: bytes.toString("base64"),
          caption: clean(form.get("caption"), 200) || "", sortOrder: existing + i, isCover: existing === 0 && i === 0,
          uploadedById: ctx.user.id,
        });
        previews.push(name);
      }
    });
    return Response.json({ ok: true, message: `${previews.length} photo${previews.length === 1 ? "" : "s"} uploaded to ${prop.name} (${existing + previews.length}/${MAX_FILES})`, data: await loadWorkspace(ctx.user.id) });
  } catch (e) { return financeFailure(e); }
}

export async function GET(req: NextRequest) {
  const id = Number(req.nextUrl.searchParams.get("id") || 0);
  if (!id) return Response.json({ error: "Missing photo id" }, { status: 400 });
  const [row] = await db.select().from(propertyPhotos).where(eq(propertyPhotos.id, id)).limit(1);
  if (!row) return Response.json({ error: "Photo not found" }, { status: 404 });
  return new Response(new Uint8Array(Buffer.from(row.payload, "base64")), { headers: { "Content-Type": row.mimeType, "Content-Disposition": `inline; filename="${encodeURIComponent(row.name)}"`, "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff" } });
}
