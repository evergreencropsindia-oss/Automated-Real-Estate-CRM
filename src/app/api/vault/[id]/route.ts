import { privateAccessEnabled } from "@/lib/access";
import {
  financeContext,
  financeEvent,
  financeFailure,
  numberInput,
  requireCondition,
} from "@/lib/finance-service";
import {
  findVaultDocumentById,
  getVaultDocumentPayload,
} from "@/lib/sheets-store";
import { checksum, decryptFile, vaultConfigured } from "@/lib/vault";
import { NextRequest } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await financeContext(req);
    ctx.allow("viewVault");
    const { id } = await context.params;
    const doc = await findVaultDocumentById(numberInput(id, "Document", 1));
    requireCondition(doc, "Document not found.", 404);
    await ctx.client(doc.clientId);
    requireCondition(
      doc.demo || privateAccessEnabled(),
      "A private workspace is required for this document.",
      403,
    );
    requireCondition(
      !doc.encrypted || vaultConfigured(),
      "The vault encryption key is unavailable. Contact your administrator.",
      503,
    );
    const payload = await getVaultDocumentPayload(doc.id);
    requireCondition(
      payload,
      "Document content is missing. Contact an administrator.",
      404,
    );
    const bytes = doc.encrypted
      ? decryptFile(payload)
      : Buffer.from(payload, "base64");
    requireCondition(
      checksum(bytes) === doc.checksum,
      "Document integrity check failed. Contact an administrator.",
      500,
    );
    await financeEvent(
      doc.clientId,
      ctx.user,
      "download",
      `${doc.category} downloaded from the ${doc.demo ? "sample" : "private"} vault.`,
    );
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type": doc.mimeType,
        "Content-Disposition": `attachment; filename="document-${doc.id}.${doc.mimeType === "application/pdf" ? "pdf" : doc.mimeType === "image/png" ? "png" : "jpg"}"; filename*=UTF-8''${encodeURIComponent(doc.name)}`,
        "Content-Length": String(bytes.length),
        "Cache-Control": "no-store, private",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "Referrer-Policy": "no-referrer",
      },
    });
  } catch (error) {
    return financeFailure(error);
  }
}
