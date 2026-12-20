import { ensureSheetTabs, getRows, sheetsConfigured } from "@/lib/sheets-db";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!sheetsConfigured()) {
    return Response.json(
      { ok: false, error: "Google Sheets is not configured." },
      { status: 503 },
    );
  }
  try {
    await ensureSheetTabs();
    await getRows("Settings");
    return Response.json({ ok: true, backend: "google-sheets" });
  } catch (err) {
    return Response.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : "Google Sheets health check failed.",
      },
      { status: 503 },
    );
  }
}
