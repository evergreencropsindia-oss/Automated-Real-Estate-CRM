import { lineTotals, statusFor, type LineInput } from "./finance-model";
import {
  allocateNextSequenceNumber,
  findInvoiceById,
  listReceiptsByInvoiceId,
  updateInvoice,
  type InvoiceItemRow,
  type InvoiceRow,
} from "./sheets-store";

export async function nextNumber(
  kind: "invoice" | "receipt",
  at = new Date(),
): Promise<string> {
  return allocateNextSequenceNumber(kind, at);
}

export async function writeItems(
  invoiceId: number,
  lines: LineInput[],
): Promise<ReturnType<typeof lineTotals>> {
  const calc = lineTotals(lines);
  const items: InvoiceItemRow[] = calc.rows.map((r, i) => ({
    id: invoiceId * 1000 + i + 1,
    invoiceId,
    description: r.description,
    sac: r.sac || "997221",
    quantity: r.quantity,
    rate: r.rate,
    amount: r.amount,
    gstBps: r.gstBps,
    quotationId: r.quotationId ?? null,
    sortOrder: r.sortOrder,
  }));
  await updateInvoice(invoiceId, {}, items);
  return calc;
}

/** Recalculate paid amount (receipts + TDS credit) and derive payment status. */
export async function recalcInvoice(
  invoiceId: number,
): Promise<InvoiceRow | null> {
  const found = await findInvoiceById(invoiceId);
  if (!found) return null;
  const inv = found.invoice;
  const recs = await listReceiptsByInvoiceId(invoiceId);
  const paid = recs.reduce((sum, r) => sum + r.amount + r.tdsAmount, 0);
  const status = statusFor(
    inv.total,
    paid,
    inv.status === "Paid" || inv.status === "Partially paid"
      ? "Issued"
      : inv.status,
  );
  return updateInvoice(invoiceId, {
    amountPaid: paid,
    status,
    updatedAt: new Date().toISOString(),
  });
}
