import { google } from "googleapis";
import { resetSheetMetadataCache } from "@/lib/sheets-db";

type SheetGrid = {
  sheetId: number;
  title: string;
  rows: string[][];
};

function colLetterToIndex(letters: string): number {
  let n = 0;
  for (const ch of letters.toUpperCase()) {
    n = n * 26 + (ch.charCodeAt(0) - 64);
  }
  return n - 1; // 0-based
}

function parseRange(range: string): {
  tab: string;
  rowStart: number; // 0-based
  rowEnd?: number; // 0-based inclusive
  colStart: number; // 0-based
  colEnd?: number; // 0-based inclusive
} {
  const bang = range.indexOf("!");
  const tab = bang === -1 ? range : range.slice(0, bang);
  const a1 = bang === -1 ? "A:ZZ" : range.slice(bang + 1);
  if (a1 === "1:1") {
    return { tab, rowStart: 0, rowEnd: 0, colStart: 0 };
  }
  const [startPart, endPart] = a1.split(":");
  const parseCell = (cell: string) => {
    const m = /^([A-Z]+)?(\d+)?$/i.exec(cell.trim());
    return {
      col: m?.[1] ? colLetterToIndex(m[1]) : undefined,
      row: m?.[2] ? Number(m[2]) - 1 : undefined,
    };
  };
  const s = parseCell(startPart);
  const e = endPart ? parseCell(endPart) : undefined;
  return {
    tab,
    rowStart: s.row ?? 0,
    rowEnd: e?.row,
    colStart: s.col ?? 0,
    colEnd: e?.col,
  };
}

export type MockSheetStore = {
  tabs: Map<string, SheetGrid>;
  reset: () => void;
  restore: () => void;
  seedTab: (title: string, headers: string[], rows: Record<string, unknown>[]) => void;
  readTab: (title: string) => Record<string, string>[];
};

export function installMockGoogleSheets(options?: {
  spreadsheetId?: string;
  serviceEmail?: string;
  privateKey?: string;
}): MockSheetStore {
  const spreadsheetId = options?.spreadsheetId ?? "mock-sheet-1Ak_-test";
  const serviceEmail =
    options?.serviceEmail ?? `mock-sa-${Date.now()}@test.iam.gserviceaccount.com`;
  const privateKey = options?.privateKey ?? "mock-private-key-not-real";

  delete process.env.DATABASE_URL;
  process.env.GOOGLE_SPREADSHEET_ID = spreadsheetId;
  process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL = serviceEmail;
  process.env.GOOGLE_PRIVATE_KEY = privateKey;
  resetSheetMetadataCache();

  const tabs = new Map<string, SheetGrid>();
  let nextSheetId = 100;

  const ensureTab = (title: string): SheetGrid => {
    let grid = tabs.get(title);
    if (!grid) {
      grid = { sheetId: nextSheetId++, title, rows: [] };
      tabs.set(title, grid);
    }
    return grid;
  };

  const writeMatrix = (range: string, values: unknown[][]) => {
    const parsed = parseRange(range);
    const grid = ensureTab(parsed.tab);
    for (let r = 0; r < values.length; r++) {
      const targetRow = parsed.rowStart + r;
      while (grid.rows.length <= targetRow) grid.rows.push([]);
      const row = grid.rows[targetRow];
      const src = values[r] ?? [];
      for (let c = 0; c < src.length; c++) {
        const targetCol = parsed.colStart + c;
        while (row.length <= targetCol) row.push("");
        row[targetCol] = src[c] !== undefined && src[c] !== null ? String(src[c]) : "";
      }
    }
  };

  const readMatrix = (range: string): string[][] => {
    const parsed = parseRange(range);
    const grid = tabs.get(parsed.tab);
    if (!grid || grid.rows.length === 0) return [];
    const lastRow =
      parsed.rowEnd !== undefined
        ? Math.min(parsed.rowEnd, grid.rows.length - 1)
        : grid.rows.length - 1;
    const out: string[][] = [];
    for (let r = parsed.rowStart; r <= lastRow; r++) {
      const row = grid.rows[r] ?? [];
      const endCol =
        parsed.colEnd !== undefined
          ? Math.min(parsed.colEnd, row.length - 1)
          : row.length - 1;
      out.push(endCol >= parsed.colStart ? row.slice(parsed.colStart, endCol + 1) : []);
    }
    return out;
  };

  const fakeSheetsClient = {
    spreadsheets: {
      get: async () => ({
        data: {
          sheets: Array.from(tabs.values()).map((t) => ({
            properties: { sheetId: t.sheetId, title: t.title },
          })),
        },
      }),
      batchUpdate: async ({
        requestBody,
      }: {
        requestBody: {
          requests: Array<{
            addSheet?: { properties: { title: string } };
            deleteDimension?: {
              range: {
                sheetId: number;
                dimension: string;
                startIndex: number;
                endIndex: number;
              };
            };
          }>;
        };
      }) => {
        const replies: Array<{
          addSheet?: { properties: { sheetId: number; title: string } };
        }> = [];
        for (const req of requestBody.requests ?? []) {
          if (req.addSheet) {
            const grid = ensureTab(req.addSheet.properties.title);
            replies.push({
              addSheet: {
                properties: { sheetId: grid.sheetId, title: grid.title },
              },
            });
          } else if (req.deleteDimension) {
            const { sheetId, startIndex, endIndex } = req.deleteDimension.range;
            const grid = Array.from(tabs.values()).find(
              (t) => t.sheetId === sheetId,
            );
            if (grid) {
              grid.rows.splice(startIndex, endIndex - startIndex);
            }
            replies.push({});
          }
        }
        return { data: { replies } };
      },
      values: {
        get: async ({ range }: { range: string }) => ({
          data: { values: readMatrix(range) },
        }),
        batchGet: async ({ ranges }: { ranges: string[] }) => ({
          data: {
            valueRanges: ranges.map((range) => ({
              range,
              values: readMatrix(range),
            })),
          },
        }),
        append: async ({
          range,
          requestBody,
        }: {
          range: string;
          requestBody: { values: unknown[][] };
        }) => {
          const parsed = parseRange(range);
          const grid = ensureTab(parsed.tab);
          for (const row of requestBody.values ?? []) {
            grid.rows.push(
              row.map((c) => (c !== undefined && c !== null ? String(c) : "")),
            );
          }
          return { data: {} };
        },
        update: async ({
          range,
          requestBody,
        }: {
          range: string;
          requestBody: { values: unknown[][] };
        }) => {
          writeMatrix(range, requestBody.values ?? []);
          return { data: {} };
        },
        batchUpdate: async ({
          requestBody,
        }: {
          requestBody: { data: Array<{ range: string; values: unknown[][] }> };
        }) => {
          for (const item of requestBody.data ?? []) {
            writeMatrix(item.range, item.values ?? []);
          }
          return { data: {} };
        },
      },
    },
  };

  const originalSheets = google.sheets;
  (google as unknown as { sheets: () => unknown }).sheets = () =>
    fakeSheetsClient;

  return {
    tabs,
    reset: () => {
      tabs.clear();
      nextSheetId = 100;
      resetSheetMetadataCache();
    },
    restore: () => {
      (google as unknown as { sheets: unknown }).sheets = originalSheets;
      resetSheetMetadataCache();
    },
    seedTab: (title, headers, rows) => {
      const grid = ensureTab(title);
      grid.rows = [
        [...headers],
        ...rows.map((r) =>
          headers.map((h) =>
            r[h] !== undefined && r[h] !== null ? String(r[h]) : "",
          ),
        ),
      ];
    },
    readTab: (title) => {
      const grid = tabs.get(title);
      if (!grid || grid.rows.length <= 1) return [];
      const headers = grid.rows[0];
      return grid.rows.slice(1).map((r) => {
        const rec: Record<string, string> = {};
        headers.forEach((h, i) => {
          if (h) rec[h] = r[i] ?? "";
        });
        return rec;
      });
    },
  };
}
