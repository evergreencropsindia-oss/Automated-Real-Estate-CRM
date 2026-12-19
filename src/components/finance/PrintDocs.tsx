import { useState } from "react";
import { Printer } from "lucide-react";
import { printDocument, rupeesInWords } from "@/lib/print-doc";
import { money, dateLabel, type Workspace } from "@/lib/model";

const DATE = (iso?: string | null) => (iso ? dateLabel(iso) : "—");

/** Print-ready property cost sheet, opened in its own A4 window. */
export function useQuotationPrint(data: Workspace, notify: (s: string) => void) {
  const [busyId, setBusyId] = useState<number | null>(null);
  const print = (quoteId: number) => {
    const q = data.operations.quotations.find((x) => x.id === quoteId);
    if (!q) return;
    setBusyId(quoteId);
    const client = data.clients.find((c) => c.id === q.clientId);
    const property = data.properties.find((p) => p.id === q.propertyId);
    const lender = data.finance.lenders.find((l) => l.id === q.lenderId);
    const lines = data.operations.quotationItems.filter((i) => i.quotationId === q.id);
    const doc = printDocument(
      {
        kind: "quotation",
        number: q.reference,
        title: "Cost Sheet & Quotation",
        issuedOn: DATE(q.createdAt),
        dueOn: DATE(q.validUntil),
        status: q.status,
        party: {
          name: client?.name || "Client",
          address: client?.location ? `${client.location}${data.business.city ? `, ${data.business.city}` : ""}` : "",
          email: client?.email,
          phone: client?.phone,
          label: "Prepared for",
        },
        meta: [
          { label: "Property", value: property ? `${property.projectName || property.name}, ${property.location}` : "—" },
          ...(property?.reraNumber ? [{ label: "RERA no.", value: property.reraNumber }] : []),
          ...(property ? [{ label: "Configuration", value: `${property.category} · ${property.type} · ${property.area.toLocaleString()} sq ft` }] : []),
          ...(lender ? [{ label: "Indicative lender", value: `${lender.name} (${(lender.rateBps / 100).toFixed(2)}% p.a.)` }] : []),
          { label: "Expected loan", value: q.loanAmount ? money(q.loanAmount) : "—" },
        ],
        lines: lines.map((l) => ({ description: `${l.label}${l.detail && l.detail !== l.label ? ` — ${l.detail}` : ""}`, quantity: 1, rate: l.amount, amount: l.amount, gstBps: l.gstBps })),
        subtotal: q.subtotal,
        taxTotal: q.taxTotal,
        total: q.grandTotal,
        balance: q.cashRequirement,
        amountInWords: rupeesInWords(q.grandTotal),
        notes: q.note ? [q.note] : [],
        terms: [
          `This estimate is valid until ${DATE(q.validUntil)}.`,
          "Stamp duty, metro surcharge and registration charges are indicative, based on current rates and ready-reckoner / circle-rate values. Actuals are decided by the registration authority and may include gender or first-buyer concessions.",
          "GST applies to professional and lender service estimates only; statutory charges and property consideration are shown without GST.",
          "Lender processing fees follow the selected lender's published policy and exclude insurance, legal, valuation and franking charges unless listed above.",
          "Estimated cash requirement assumes the loan is sanctioned and disbursed in full; a lower sanction increases the buyer's contribution.",
          "This is a cost estimate, not an invoice, offer of finance or a commitment to sell.",
        ],
      },
      data.business,
    );
    if (!print) notify("Allow pop-ups to print this quotation.");
    setBusyId(null);
  };
  return { print, busyId };
}

export function PrintButton({ onClick, busy, label = "Print / save PDF" }: { onClick: () => void; busy?: boolean; label?: string }) {
  return (
    <button className="btn secondary" onClick={onClick} disabled={busy}>
      <Printer size={14} />
      {label}
    </button>
  );
}
