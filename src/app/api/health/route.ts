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
  } catch {
    return Response.json({ ok: false, error: "Google Sheets health check failed." }, { status: 503 });
  }
}
