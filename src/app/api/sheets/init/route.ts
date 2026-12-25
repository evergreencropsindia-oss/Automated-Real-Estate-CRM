import { resolveViewer } from "@/lib/access";
import { ensureSheetTabs, sheetsConfigured } from "@/lib/sheets-db";
import {
  ensureBootstrapAdmin,
  ensureDefaultSettings,
  findMemberById,
} from "@/lib/sheets-store";
import { NextRequest, NextResponse } from "next/server";

export async function POST(req: NextRequest) {
  const viewer = await resolveViewer(req.cookies);
  if (viewer === null) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 },
    );
  }
  const user = await findMemberById(viewer);
  if (!user || !user.active) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 },
    );
  }
  if (user.role !== "Admin") {
    return NextResponse.json(
      { error: "Administrator access required." },
      { status: 403 },
    );
  }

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
    await ensureBootstrapAdmin();
    await ensureDefaultSettings();
    return NextResponse.json({
      ok: true,
      createdTabs: result.created,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Failed to initialize Google Sheets.",
      },
      { status: 500 },
    );
  }
}
