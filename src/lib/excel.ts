import ExcelJS from "exceljs";

export type Col = { header: string; key: string; width?: number; num?: "money" | "int" | "pct" | "text" | "date" };
export type Sheet = { name: string; title: string; subtitle?: string; columns: Col[]; rows: Record<string, string | number | null | undefined>[]; totals?: Record<string, string | number | null | undefined>; notes?: string[] };

const GREEN = { argb: "FF167A54" };
const LIGHT = { argb: "FFEDF5E9" };
const edge = (color = "FFDCE5D8"): ExcelJS.Border => ({ style: "thin", color: { argb: color } });
const BORDER: ExcelJS.Borders = { top: edge(), left: edge(), bottom: edge(), right: edge(), diagonal: edge() };

/** Format a JS number into a cell value in rupees (Excel-safe, no formula injection). */
export const moneyCell = (n: number | null | undefined) => (typeof n === "number" && Number.isFinite(n) ? Math.round(n) : null);

export async function buildWorkbook(meta: { company: string; report: string; scope: string; generatedBy: string; financial: boolean }, sheets: Sheet[]) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "EstateFlow CRM";
  wb.created = new Date();
  wb.properties.date1904 = false;
  for (const sheet of sheets) {
    const ws = wb.addWorksheet(sheet.name.slice(0, 30), {
      views: [{ state: "frozen", ySplit: 4, xSplit: 1 }],
      pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 } },
    });
    ws.columns = sheet.columns.map((c) => ({ key: c.key, width: c.width || Math.max(12, Math.min(38, c.header.length + 6)) }));

    // Title block
    ws.mergeCells(1, 1, 1, Math.max(1, sheet.columns.length));
    const t = ws.getCell(1, 1);
    t.value = sheet.title;
    t.font = { bold: true, size: 15, color: { argb: "FFFFFFFF" }, name: "Calibri" };
    t.fill = { type: "pattern", pattern: "solid", fgColor: GREEN } as ExcelJS.Fill;
    t.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
    ws.getRow(1).height = 26;

    ws.mergeCells(2, 1, 2, Math.max(1, sheet.columns.length));
    const sub = ws.getCell(2, 1);
    sub.value = [sheet.subtitle || meta.scope, `${meta.company} · generated ${new Date().toLocaleString("en-IN")} by ${meta.generatedBy}`].filter(Boolean).join("  ·  ");
    sub.font = { size: 10, color: { argb: "FF6B7F66" }, italic: true };
    sub.fill = { type: "pattern", pattern: "solid", fgColor: LIGHT } as ExcelJS.Fill;
    sub.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
    ws.getRow(2).height = 18;
    ws.getRow(3).height = 6;

    // Header row (row 4)
    const header = ws.getRow(4);
    sheet.columns.forEach((c, i) => {
      const cell = header.getCell(i + 1);
      cell.value = c.header;
      cell.font = { bold: true, size: 10.5, color: { argb: "FF1F4A2E" }, name: "Calibri" };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE7F1E2" } } as ExcelJS.Fill;
      cell.alignment = { vertical: "middle", horizontal: c.num ? "right" : "left", wrapText: true, indent: c.num ? 0 : 1 };
      cell.border = { ...BORDER, bottom: edge("FFB9CDB4") };
    });
    header.height = 30;

    // Data
    sheet.rows.forEach((r, ri) => {
      const row = ws.getRow(5 + ri);
      sheet.columns.forEach((c, ci) => {
        const cell = row.getCell(ci + 1);
        const raw = r[c.key];
        const text = typeof raw === "string" ? raw.replace(/^[=+\-@\t\r]/, "'") : raw;
        cell.value = text === undefined || text === null ? "" : (text as string | number);
        cell.border = BORDER;
        cell.font = { size: 10, color: { argb: "FF3F553C" }, name: "Calibri" };
        if (c.num === "money") {
          cell.numFmt = meta.financial ? '#,##,0' : "General";
          cell.alignment = { horizontal: "right" };
          if (!meta.financial) cell.value = "Restricted";
        } else if (c.num === "int") { cell.numFmt = "#,##0"; cell.alignment = { horizontal: "right" }; }
        else if (c.num === "pct") { cell.numFmt = '0"%"'; cell.alignment = { horizontal: "right" }; }
        else if (c.num === "date") { cell.numFmt = "dd-mmm-yyyy"; cell.alignment = { horizontal: "center" }; }
        else { cell.alignment = { vertical: "top", wrapText: true, horizontal: "left", indent: 1 }; }
        if (ri % 2 === 1) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFAFCF7" } } as ExcelJS.Fill;
      });
    });

    // Totals row
    if (sheet.totals && sheet.rows.length) {
      const row = ws.getRow(5 + sheet.rows.length);
      sheet.columns.forEach((c, i) => {
        const cell = row.getCell(i + 1);
        cell.value = i === 0 ? "TOTAL" : (sheet.totals?.[c.key] ?? "");
        cell.font = { bold: true, size: 10.5, color: { argb: "FF1F4A2E" } };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE7F1E2" } } as ExcelJS.Fill;
        cell.border = { ...BORDER, top: edge("FFB9CDB4") };
        if (c.num === "money" && typeof cell.value === "number") { cell.numFmt = meta.financial ? '#,##,0' : "General"; cell.alignment = { horizontal: "right" }; if (!meta.financial) cell.value = "Restricted"; }
        else if (c.num) cell.alignment = { horizontal: "right" };
      });
      row.height = 20;
    }

    if (sheet.notes?.length) {
      const start = 5 + sheet.rows.length + (sheet.totals ? 1 : 0) + 1;
      sheet.notes.forEach((n, i) => {
        const row = ws.getRow(start + i);
        row.getCell(1).value = n;
        row.getCell(1).font = { size: 9, italic: true, color: { argb: "FF8E9E86" } };
      });
    }
    if (sheet.rows.length) ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: sheet.columns.length } };
  }
  const buffer = await wb.xlsx.writeBuffer();
  return Buffer.from(buffer);
}
export function workbookResponse(buffer: Buffer, filename: string) {
  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename}.xlsx"; filename*=UTF-8''${encodeURIComponent(filename + ".xlsx")}`,
      "Content-Length": String(buffer.length),
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
