import { db } from "@/db";
import { invoiceItems, invoices, receipts } from "@/db/schema";
import { eq, like, desc, sql } from "drizzle-orm";
import { lineTotals, statusFor, type LineInput } from "./finance-model";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type Exec = Tx | typeof db;

export async function nextNumber(tx: Exec, kind: "invoice" | "receipt", at = new Date()) {
  const prefix = `${kind === "invoice" ? "INV" : "RCPT"}-${at.getFullYear()}-`;
  await tx.execute(sql`select pg_advisory_xact_lock(${kind === "invoice" ? 851960 : 851961})`);
  const table = kind === "invoice" ? invoices : receipts;
  const [last] = await tx.select({ number: table.number }).from(table).where(like(table.number, `${prefix}%`)).orderBy(desc(table.number)).limit(1);
  const n = last ? Number(last.number.slice(prefix.length)) + 1 : 1;
  return `${prefix}${String(n).padStart(4, "0")}`;
}
export async function writeItems(tx: Exec, invoiceId: number, lines: LineInput[]) {
  const calc = lineTotals(lines);
  await tx.delete(invoiceItems).where(eq(invoiceItems.invoiceId, invoiceId));
  if (calc.rows.length) await tx.insert(invoiceItems).values(calc.rows.map((r) => ({ invoiceId, description: r.description, sac: r.sac || "997221", quantity: r.quantity, rate: r.rate, amount: r.amount, gstBps: r.gstBps, quotationId: r.quotationId ?? null, sortOrder: r.sortOrder })));
  return calc;
}
/** Recalculate paid amount (receipts + TDS credit) and derive payment status. */
export async function recalcInvoice(tx: Exec, invoiceId: number) {
  const [inv] = await tx.select().from(invoices).where(eq(invoices.id, invoiceId)).limit(1);
  if (!inv) return null;
  const [sum] = await tx.select({ paid: sql<number>`coalesce(sum(${receipts.amount} + ${receipts.tdsAmount}),0)::int` }).from(receipts).where(eq(receipts.invoiceId, invoiceId));
  const paid = Number(sum?.paid || 0);
  const status = statusFor(inv.total, paid, inv.status === "Paid" || inv.status === "Partially paid" ? "Issued" : inv.status);
  const [saved] = await tx.update(invoices).set({ amountPaid: paid, status, updatedAt: new Date().toISOString() }).where(eq(invoices.id, invoiceId)).returning();
  return saved;
}
