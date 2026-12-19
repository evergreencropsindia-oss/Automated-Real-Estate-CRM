import { db } from "@/db";
import { invoiceSettings, invoices } from "@/db/schema";
import { eq, like, sql } from "drizzle-orm";
import type { Exec } from "./finance-ledger";

export const TEMPLATES = ["Classic", "Modern", "Minimal", "Statement"] as const;
export const ACCENTS = ["Emerald", "Navy", "Terracotta", "Graphite"] as const;
export const YEAR_FORMATS = ["Calendar", "Financial year", "None"] as const;
export const DEFAULT_SETTINGS = {
  id: 1, prefix: "INV", separator: "-", includeYear: true, yearFormat: "Calendar" as string,
  padding: 4, nextNumber: 1, template: "Classic" as string, accent: "Emerald" as string,
  footerNote: "Thank you for your business.", bankDetails: "",
  paymentTerms: "Payment due within 15 days of invoice date.", signatureName: "",
  showSignature: true, showTaxBreakup: true, updatedAt: new Date().toISOString(),
};
export type InvoiceSettings = Omit<typeof invoiceSettings.$inferSelect, "id"> & { id: number };

export async function getInvoiceSettings(): Promise<InvoiceSettings> {
  const [row] = await db.select().from(invoiceSettings).where(eq(invoiceSettings.id, 1)).limit(1);
  return row || DEFAULT_SETTINGS;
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
  const parts = [cfg.prefix, yearPart(cfg, at), String(seq).padStart(cfg.padding, "0")].filter((p) => p !== "");
  return parts.join(cfg.separator);
}
/** Preview up to 3 upcoming numbers without consuming the sequence. */
export function previewNumbers(cfg: InvoiceSettings, at = new Date()) {
  return [0, 1, 2].map((i) => numberPattern(cfg, at, cfg.nextNumber + i));
}
/** Allocate the next number atomically. Must be called inside a transaction. */
export async function allocateInvoiceNumber(tx: Exec, at: Date) {
  await tx.execute(sql`select pg_advisory_xact_lock(851960)`);
  const [cfg] = await tx.select().from(invoiceSettings).where(eq(invoiceSettings.id, 1)).limit(1);
  const settings = cfg || DEFAULT_SETTINGS;
  let seq = settings.nextNumber;
  let number = numberPattern(settings as InvoiceSettings, at, seq);
  // Guard against collisions with manually imported / legacy numbers.
  for (let i = 0; i < 200; i++) {
    const [exists] = await tx.select({ id: invoices.id }).from(invoices).where(eq(invoices.number, number)).limit(1);
    if (!exists) break;
    seq += 1;
    number = numberPattern(settings as InvoiceSettings, at, seq);
  }
  await tx.insert(invoiceSettings).values({ ...DEFAULT_SETTINGS, ...settings, nextNumber: seq + 1, updatedAt: new Date().toISOString() })
    .onConflictDoUpdate({ target: invoiceSettings.id, set: { nextNumber: seq + 1, updatedAt: new Date().toISOString() } });
  return number;
}
export function validateSettings(p: Record<string, unknown>) {
  const prefix = String(p.prefix ?? "INV").trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
  if (!prefix) throw new Error("Enter a letter/number prefix such as INV or HR/2026.");
  const separator = ["-", "/", "_", ""].includes(String(p.separator)) ? String(p.separator) : "-";
  const padding = Math.max(2, Math.min(8, Math.round(Number(p.padding) || 4)));
  const nextNumber = Math.max(1, Math.min(9999999, Math.round(Number(p.nextNumber) || 1)));
  const yearFormat = YEAR_FORMATS.includes(p.yearFormat as never) ? String(p.yearFormat) : "Calendar";
  const template = TEMPLATES.includes(p.template as never) ? String(p.template) : "Classic";
  const accent = ACCENTS.includes(p.accent as never) ? String(p.accent) : "Emerald";
  return {
    prefix, separator, padding, nextNumber, yearFormat, template, accent,
    includeYear: yearFormat !== "None",
    footerNote: String(p.footerNote || "").slice(0, 300),
    bankDetails: String(p.bankDetails || "").slice(0, 600),
    paymentTerms: String(p.paymentTerms || "").slice(0, 600),
    signatureName: String(p.signatureName || "").slice(0, 100),
    showSignature: p.showSignature !== false,
    showTaxBreakup: p.showTaxBreakup !== false,
  };
}
