import {
  allocateNextInvoiceNumber,
  defaultInvoiceSettings,
  getInvoiceSettingsFromSheet,
  type InvoiceSettingsRow,
} from "./sheets-store";

export const TEMPLATES = ["Classic", "Modern", "Minimal", "Statement"] as const;
export const ACCENTS = ["Emerald", "Navy", "Terracotta", "Graphite"] as const;
export const YEAR_FORMATS = ["Calendar", "Financial year", "None"] as const;

export const DEFAULT_SETTINGS = defaultInvoiceSettings();

export type InvoiceSettings = Omit<InvoiceSettingsRow, "id"> & { id: number };

export async function getInvoiceSettings(): Promise<InvoiceSettings> {
  return getInvoiceSettingsFromSheet();
}

export function yearPart(cfg: InvoiceSettings, at: Date) {
  if (cfg.yearFormat === "None") return "";
  if (cfg.yearFormat === "Financial year") {
    const y = at.getMonth() >= 3 ? at.getFullYear() : at.getFullYear() - 1;
    return `${String(y).slice(-2)}${String(y + 1).slice(-2)}`;
  }
  return String(at.getFullYear());
}

export function numberPattern(cfg: InvoiceSettings, at: Date, seq: number) {
  const parts = [
    cfg.prefix,
    yearPart(cfg, at),
    String(seq).padStart(cfg.padding, "0"),
  ].filter((p) => p !== "");
  return parts.join(cfg.separator);
}

/** Preview up to 3 upcoming numbers without consuming the sequence. */
export function previewNumbers(cfg: InvoiceSettings, at = new Date()) {
  return [0, 1, 2].map((i) => numberPattern(cfg, at, cfg.nextNumber + i));
}

/** Allocate the next number atomically via Google Sheets lock. */
export async function allocateInvoiceNumber(at: Date): Promise<string> {
  return allocateNextInvoiceNumber(at);
}

export function validateSettings(p: Record<string, unknown>) {
  const prefix = String(p.prefix ?? "INV")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 8);
  if (!prefix) {
    throw new Error(
      "Enter a letter/number prefix such as INV or HR/2026.",
    );
  }
  const separator = ["-", "/", "_", ""].includes(String(p.separator))
    ? String(p.separator)
    : "-";
  const padding = Math.max(2, Math.min(8, Math.round(Number(p.padding) || 4)));
  const nextNumber = Math.max(
    1,
    Math.min(9999999, Math.round(Number(p.nextNumber) || 1)),
  );
  const yearFormat = YEAR_FORMATS.includes(p.yearFormat as never)
    ? String(p.yearFormat)
    : "Calendar";
  const template = TEMPLATES.includes(p.template as never)
    ? String(p.template)
    : "Classic";
  const accent = ACCENTS.includes(p.accent as never)
    ? String(p.accent)
    : "Emerald";
  return {
    prefix,
    separator,
    padding,
    nextNumber,
    yearFormat,
    template,
    accent,
    includeYear: yearFormat !== "None",
    footerNote: String(p.footerNote || "").slice(0, 300),
    bankDetails: String(p.bankDetails || "").slice(0, 600),
    paymentTerms: String(p.paymentTerms || "").slice(0, 600),
    signatureName: String(p.signatureName || "").slice(0, 100),
    showSignature: p.showSignature !== false,
    showTaxBreakup: p.showTaxBreakup !== false,
  };
}
