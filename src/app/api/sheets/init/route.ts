import { ensureSheetTabs, sheetsConfigured } from "@/lib/sheets-db";
import { NextResponse } from "next/server";

export async function POST() {
  if (!sheetsConfigured()) {
    return NextResponse.json(
      {
        error:
          "Google Sheets is not configured. Set GOOGLE_SPREADSHEET_ID, GOOGLE_SERVICE_ACCOUNT_EMAIL, and GOOGLE_PRIVATE_KEY in .env.",
      },
      { status: 503 },
    );
  }

  try {
    const result = await ensureSheetTabs();
    return NextResponse.json({
      ok: true,
      createdTabs: result.created,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : "Failed to initialize Google Sheets.",
      },
      { status: 500 },
    );
  }
}
