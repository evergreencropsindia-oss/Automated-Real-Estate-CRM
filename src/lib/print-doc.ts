import { inr, type Invoice } from "./finance-model";
import type { BusinessProfile } from "./model";

export type PrintLine = { description: string; sac?: string; hsn?: string; quantity: number; rate: number; amount: number; gstBps: number };
export type PrintDoc = {
  kind: "invoice" | "quotation" | "receipt" | "credit-note";
  number: string;
  title: string;
  issuedOn: string;
  dueOn?: string;
  status?: string;
  party: { name: string; address?: string; gstin?: string; email?: string; phone?: string; label?: string };
  meta?: { label: string; value: string }[];
  lines: PrintLine[];
  subtotal: number;
  taxTotal: number;
  total: number;
  advance?: number;
  balance?: number;
  words?: string;
  notes?: string[];
  terms?: string[];
  amountInWords?: string;
  template?: string;
  accent?: string;
  discount?: number;
  roundOff?: number;
  poNumber?: string;
  placeOfSupply?: string;
  bankDetails?: string;
  paymentTerms?: string;
  customFields?: { label: string; value: string }[];
  footerNote?: string;
  signatureName?: string;
  showSignature?: boolean;
  showTaxBreakup?: boolean;
};

const esc = (v: string | number | undefined | null) =>
  String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Indian numbering words, e.g. 12,34,567 → "Twelve Lakh Thirty Four Thousand Five Hundred Sixty Seven" */
export function rupeesInWords(n: number) {
  const units = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
  const tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
  const two = (x: number) => (x < 20 ? units[x] : `${tens[Math.floor(x / 10)]}${x % 10 ? " " + units[x % 10] : ""}`);
  const three = (x: number) => `${x >= 100 ? units[Math.floor(x / 100)] + " Hundred" + (x % 100 ? " " : "") : ""}${two(x % 100)}`.trim();
  const value = Math.round(Math.abs(n));
  const crore = Math.floor(value / 1e7), lakh = Math.floor((value % 1e7) / 1e5), thousand = Math.floor((value % 1e5) / 1e3), rest = value % 1e3;
  const parts = [
    crore ? `${three(crore)} Crore` : "",
    lakh ? `${three(lakh)} Lakh` : "",
    thousand ? `${three(thousand)} Thousand` : "",
    rest ? three(rest) : "",
  ].filter(Boolean);
  const paise = Math.round((Math.abs(n) - value) * 100);
  const main = parts.length ? parts.join(" ") : "Zero";
  return `Rupees ${main}${paise ? ` and ${two(paise)} Paise` : ""} Only`;
}

const PALETTE: Record<string, [string, string, string]> = {
  Emerald: ["#167a54", "#1f4a2e", "#eaf5e9"],
  Navy: ["#2c5580", "#1e3554", "#e9f0f7"],
  Terracotta: ["#b3694d", "#6b3a2b", "#faeee8"],
  Graphite: ["#4c5a50", "#2b362f", "#eef1ec"],
};
const STYLES = `
:root{--green:#167a54;--deep:#1f4a2e;--tint:#eaf5e9;--ink:#22301f;--muted:#6f7f68;--line:#dde5d6;--soft:#f4f8f0}
*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
html,body{margin:0;padding:0;background:#eceee9;font:12.5px/1.5 "Segoe UI",system-ui,-apple-system,Arial,sans-serif;color:var(--ink)}
.sheet{width:210mm;min-height:297mm;margin:14px auto;background:#fff;box-shadow:0 6px 28px rgba(20,40,20,.16);display:flex;flex-direction:column}
.pad{padding:16mm 14mm 12mm}
header.letterhead{display:flex;justify-content:space-between;gap:16px;align-items:flex-start;padding-bottom:12px;border-bottom:2.5px solid var(--green)}
.brand h1{margin:0;font-size:19px;letter-spacing:-.3px;color:var(--deep);font-weight:700}
.brand p{margin:2px 0;font-size:10.5px;color:var(--muted);line-height:1.5}
.brand .ids{margin-top:6px;font-size:9.5px;color:var(--muted);letter-spacing:.2px}
.brand .ids b{color:var(--deep);font-weight:600}
.doc-head{text-align:right}
.doc-head .kicker{display:block;font-size:8.5px;letter-spacing:2px;text-transform:uppercase;color:var(--green);font-weight:700}
.doc-head h2{margin:2px 0 4px;font-size:22px;letter-spacing:-.4px;color:var(--deep);font-weight:700;text-transform:uppercase}
.doc-head .no{font-size:12.5px;font-weight:700;color:var(--ink);font-variant-numeric:tabular-nums}
.badge{display:inline-block;margin-top:6px;padding:3px 9px;border-radius:12px;font-size:9px;font-weight:700;letter-spacing:.6px;text-transform:uppercase;border:1px solid}
.badge.paid,.badge.accepted{background:#e8f5e9;color:#2e7d46;border-color:#cbe7cf}
.badge.issued,.badge.shared,.badge.partially{background:#fdf4e3;color:#a9762a;border-color:#f0e2c2}
.badge.overdue,.badge.cancelled,.badge.expired{background:#fdecea;color:#b0483c;border-color:#f4d7d2}
.badge.draft{background:#eef1ec;color:#6b7a63;border-color:#dde3d8}
.grid2{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin:14px 0 4px}
.card{border:1px solid var(--line);border-radius:7px;padding:10px 12px;background:var(--soft)}
.card .lbl{display:block;font-size:8.5px;letter-spacing:1.2px;text-transform:uppercase;color:var(--green);font-weight:700;margin-bottom:5px}
.card .nm{font-size:13.5px;font-weight:700;color:var(--deep);line-height:1.35}
.card .row{font-size:10.5px;color:var(--muted);margin-top:2px;line-height:1.5}
.card .row b{color:var(--ink);font-weight:600}
table.lines{width:100%;border-collapse:collapse;margin-top:12px;font-size:11px}
table.lines th{background:var(--deep);color:#fff;font-size:9px;letter-spacing:.7px;text-transform:uppercase;font-weight:600;padding:8px 7px;text-align:left;border:1px solid var(--deep)}
table.lines th.r,table.lines td.r{text-align:right}
table.lines th.c,table.lines td.c{text-align:center}
table.lines td{padding:8px 7px;border:1px solid var(--line);vertical-align:top;color:var(--ink)}
table.lines tbody tr:nth-child(even){background:#fbfdf9}
table.lines tfoot td{background:var(--soft);font-weight:700;border:1px solid var(--line)}
.totals{display:flex;justify-content:flex-end;margin-top:12px}
.totals table{border-collapse:collapse;min-width:290px;font-size:11.5px}
.totals td{padding:6px 10px;border-bottom:1px solid var(--line)}
.totals td:first-child{color:var(--muted)}
.totals td:last-child{text-align:right;font-variant-numeric:tabular-nums;font-weight:600;min-width:120px}
.totals tr.grand td{border-top:2px solid var(--deep);border-bottom:2px solid var(--deep);background:#eef6ea;font-size:14px;color:var(--deep);font-weight:800;padding:9px 10px}
.totals tr.balance td{background:#fdf4e3;color:#a9762a;font-weight:700}
.words{margin-top:10px;border:1px dashed var(--line);border-radius:6px;padding:8px 11px;font-size:10.5px;color:var(--muted);background:#fff}
.words b{color:var(--deep)}
.cols2{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:14px}
.block h3{margin:0 0 6px;font-size:9px;letter-spacing:1.2px;text-transform:uppercase;color:var(--green);font-weight:700}
.block p,.block li{font-size:10px;color:var(--muted);line-height:1.65;margin:0 0 3px}
.block ol{margin:0;padding-left:16px}
.sign{display:flex;justify-content:space-between;align-items:flex-end;gap:20px;margin-top:26px}
.sign .box{width:44%;text-align:center}
.sign .line{border-top:1px solid #b9c4b2;padding-top:6px;font-size:10px;color:var(--muted)}
.sign .box.right .line{font-weight:600;color:var(--deep)}
footer.foot{margin-top:auto;border-top:1px solid var(--line);padding:9px 0 0;display:flex;justify-content:space-between;gap:12px;font-size:8.5px;color:#94a18c}
.watermark{position:relative}
.watermark.cancelled::after{content:"CANCELLED";position:absolute;top:44%;left:50%;transform:translate(-50%,-50%) rotate(-24deg);font-size:74px;font-weight:800;letter-spacing:8px;color:rgba(176,72,60,.13);pointer-events:none;white-space:nowrap}
.toolbar{position:sticky;top:0;z-index:5;display:flex;align-items:center;gap:9px;justify-content:center;padding:10px;background:#243b28;color:#dcead8;font-size:11.5px}
.toolbar button{background:#fff;color:#243b28;border:0;border-radius:6px;padding:7px 14px;font-size:11.5px;font-weight:700;cursor:pointer}
.toolbar button.ghost{background:transparent;color:#dcead8;border:1px solid #4a6a50}
.toolbar span{opacity:.75}
.modern header.letterhead{background:var(--deep);color:#fff;margin:-16mm -14mm 0;padding:14mm 14mm 9mm;border-bottom:6px solid var(--green)}
.modern header.letterhead .brand h1,.modern header.letterhead .brand p,.modern header.letterhead .brand .ids,.modern header.letterhead .brand .ids b{color:#fff}
.modern header.letterhead .doc-head h2,.modern header.letterhead .doc-head .no{color:#fff}
.modern header.letterhead .doc-head .kicker{color:#bfe0cb}
.modern .card{background:var(--tint);border-color:var(--line)}
.modern table.lines th{background:var(--green)}
.minimal header.letterhead{border-bottom:1px solid var(--line)}
.minimal .card{border:0;border-top:2px solid var(--green);border-radius:0;background:#fff;padding-left:0;padding-right:0}
.minimal table.lines th{background:#fff;color:var(--deep);border:0;border-bottom:2px solid var(--green)}
.minimal .totals tr.grand td{background:#fff}
.statement .doc-head h2{letter-spacing:1px;font-size:18px}
.statement table.lines td{padding:10px 8px}
.extra-meta{display:flex;flex-wrap:wrap;gap:5px 18px;padding:9px 17px;border-top:1px solid var(--line);font-size:9.6px;color:var(--muted);background:var(--soft)}
.extra-meta span b{color:var(--ink);font-weight:600}
.bank{padding:0 17px 10px}
.qr{display:inline-block;width:62px;height:62px;border:1px solid var(--line);background:repeating-linear-gradient(45deg,var(--deep) 0 3px,#fff 3px 6px);border-radius:4px}
@media print{
  html,body{background:#fff}
  .toolbar{display:none!important}
  .sheet{width:auto;min-height:0;margin:0;box-shadow:none}
  .pad{padding:12mm 12mm 10mm}
  @page{size:A4;margin:10mm}
  table.lines thead{display:table-header-group}
  table.lines tr,.card,.totals,.grid2,.cols2,.sign{break-inside:avoid;page-break-inside:avoid}
  .sign{margin-top:18px}
}
`;

const badgeClass = (status = "") => {
  const s = status.toLowerCase();
  if (["paid", "accepted", "received", "invoiced", "sanctioned"].some((k) => s.includes(k))) return s.includes("partially") ? "partially" : s.includes("invoiced") ? "issued" : "paid";
  if (["overdue", "cancelled", "expired", "declined"].some((k) => s.includes(k))) return s.replace(" ", "");
  if (["draft"].some((k) => s.includes(k))) return "draft";
  return "issued";
};

export function renderPrintHtml(doc: PrintDoc, business: BusinessProfile) {
  const [green, deep, tint] = PALETTE[doc.accent || "Emerald"] || PALETTE.Emerald;
  const gstRows = [...new Set(doc.lines.map((l) => l.gstBps))].filter((g) => g > 0).sort((a, b) => a - b);
  const perRate = gstRows.map((g) => ({ g, value: doc.lines.reduce((n, l) => (l.gstBps === g ? n + Math.round((l.amount * g) / 10000) : n), 0) }));
  const cancelled = /cancel/i.test(doc.status || "");
  const line = (l: PrintLine, i: number) => `<tr>
      <td class="c">${i + 1}</td>
      <td>${esc(l.description)}${l.sac || l.hsn ? `<div class="row" style="font-size:9.5px;color:#7f8d78">${l.hsn ? "HSN" : "SAC"}: ${esc(l.sac || l.hsn)}</div>` : ""}</td>
      <td class="c">${esc(l.quantity)}</td>
      <td class="r">${inr(l.rate)}</td>
      <td class="c">${l.gstBps ? (l.gstBps / 100).toFixed(2) + "%" : "—"}</td>
      <td class="r">${inr(l.amount)}</td>
      <td class="r">${l.gstBps ? inr(Math.round((l.amount * l.gstBps) / 10000)) : "—"}</td>
    </tr>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>${esc(doc.number)} · ${esc(doc.title)}</title><style>${STYLES}</style></head>
<body>
<div class="toolbar"><button onclick="window.print()">Print / Save as PDF</button><button class="ghost" onclick="window.close()">Close</button><span>${esc(doc.title)} ${esc(doc.number)} — A4, print-ready</span></div>
<div class="sheet ${esc((doc.template || "Classic").toLowerCase())}" style="--green:${green};--deep:${deep};--tint:${tint}"><div class="pad">
  <header class="letterhead">
    <div class="brand">
      <h1>${esc(business.legalName || business.name || "EstateFlow")}</h1>
      ${business.address || business.city ? `<p>${esc([business.address, business.city].filter(Boolean).join(", "))}</p>` : ""}
      ${business.email || business.phone ? `<p>${esc([business.email, business.phone].filter(Boolean).join("  ·  "))}</p>` : ""}
      ${business.website ? `<p>${esc(business.website)}</p>` : ""}
      <div class="ids">${business.rera ? `RERA: <b>${esc(business.rera)}</b>` : ""}</div>
    </div>
    <div class="doc-head">
      <span class="kicker">${esc(business.name || "EstateFlow")}</span>
      <h2>${esc(doc.title)}</h2>
      <div class="no">${esc(doc.number)}</div>
      ${doc.status ? `<div class="badge ${badgeClass(doc.status)}">${esc(doc.status)}</div>` : ""}
    </div>
  </header>

  <div class="grid2">
    <div class="card">
      <span class="lbl">${esc(doc.party.label || (doc.kind === "invoice" ? "Billed to" : "Prepared for"))}</span>
      <div class="nm">${esc(doc.party.name)}</div>
      ${doc.party.address ? `<div class="row">${esc(doc.party.address)}</div>` : ""}
      ${doc.party.gstin ? `<div class="row">GSTIN: <b>${esc(doc.party.gstin)}</b></div>` : ""}
      ${doc.party.email || doc.party.phone ? `<div class="row">${esc([doc.party.email, doc.party.phone].filter(Boolean).join("  ·  "))}</div>` : ""}
    </div>
    <div class="card">
      <span class="lbl">Document details</span>
      <div class="row">${esc(doc.kind === "quotation" ? "Quotation date" : "Issue date")}: <b>${esc(doc.issuedOn)}</b></div>
      ${doc.dueOn ? `<div class="row">Due date: <b>${esc(doc.dueOn)}</b></div>` : ""}
      ${(doc.meta || []).map((m) => `<div class="row">${esc(m.label)}: <b>${esc(m.value)}</b></div>`).join("")}
      <div class="row">Place of supply: <b>${esc(doc.placeOfSupply || business.city || "—")}</b></div>
      ${doc.poNumber ? `<div class="row">PO / reference: <b>${esc(doc.poNumber)}</b></div>` : ""}
    </div>
  </div>

  ${(doc.customFields?.length || doc.poNumber) ? `<div class="extra-meta">${doc.poNumber ? `<span>PO / reference: <b>${esc(doc.poNumber)}</b></span>` : ""}${(doc.customFields || []).map((f) => `<span>${esc(f.label)}: <b>${esc(f.value)}</b></span>`).join("")}</div>` : ""}

  <div class="watermark ${cancelled ? "cancelled" : ""}">
    <table class="lines">
      <thead><tr><th class="c" style="width:5%">#</th><th style="width:38%">Description of service</th><th class="c" style="width:7%">Qty</th><th class="r" style="width:14%">Rate</th><th class="c" style="width:8%">GST</th><th class="r" style="width:14%">Taxable value</th><th class="r" style="width:14%">GST amount</th></tr></thead>
      <tbody>${doc.lines.map(line).join("")}</tbody>
      <tfoot><tr><td colspan="5" class="r">Total taxable value</td><td class="r">${inr(doc.subtotal)}</td><td class="r">${inr(doc.taxTotal)}</td></tr></tfoot>
    </table>
  </div>

  <div class="totals"><table>
    <tr><td>Taxable value</td><td>${inr(doc.subtotal)}</td></tr>
    ${doc.discount ? `<tr><td>Discount</td><td>(${inr(doc.discount)})</td></tr>` : ""}
    ${(doc.showTaxBreakup !== false) ? perRate.map((r) => `<tr><td>GST @ ${(r.g / 100).toFixed(2)}%</td><td>${inr(r.value)}</td></tr>`).join("") : `<tr><td>GST</td><td>${inr(doc.taxTotal)}</td></tr>`}
    ${doc.roundOff ? `<tr><td>Round off</td><td>${doc.roundOff > 0 ? "+" : ""}${inr(doc.roundOff)}</td></tr>` : ""}
    ${doc.advance ? `<tr><td>Amount received</td><td>(${inr(doc.advance)})</td></tr>` : ""}
    <tr class="grand"><td>${doc.kind === "quotation" ? "Total estimated cost" : "Total amount payable"}</td><td>${inr(doc.total)}</td></tr>
    ${doc.balance ? `<tr class="balance"><td>Balance due</td><td>${inr(doc.balance)}</td></tr>` : ""}
  </table></div>

  ${doc.amountInWords ? `<div class="words"><b>Amount in words:</b> ${esc(doc.amountInWords)}</div>` : ""}

  <div class="cols2">
    <div class="block">${doc.notes?.length ? `<h3>Notes</h3>${doc.notes.map((n) => `<p>${esc(n)}</p>`).join("")}` : ""}${doc.bankDetails ? `<h3 style="margin-top:10px">Bank details</h3><p style="white-space:pre-line">${esc(doc.bankDetails)}</p>` : ""}</div>
    ${(doc.terms?.length || doc.paymentTerms) ? `<div class="block"><h3>Terms &amp; conditions</h3>${doc.paymentTerms ? `<p>${esc(doc.paymentTerms)}</p>` : ""}<ol>${(doc.terms || []).map((t) => `<li>${esc(t)}</li>`).join("")}</ol></div>` : ""}
  </div>

  ${doc.showSignature === false ? "" : `<div class="sign">
    <div class="box"><div class="line">Received by (signature &amp; date)</div></div>
    <div class="box right"><div class="line">For ${esc(business.legalName || business.name || "EstateFlow")}<br/>${doc.signatureName ? `<b>${esc(doc.signatureName)}</b><br/>` : ""}<span style="font-weight:400;color:#6f7f68">Authorised signatory</span></div></div>
  </div>`}

  <footer class="foot">
    <span>${esc(doc.footerNote || business.name || "EstateFlow")} · ${esc(doc.title)} ${esc(doc.number)}</span>
    <span>Computer-generated document — valid without a physical signature</span>
    <span>Page 1 of 1</span>
  </footer>
</div></div>
<script>window.addEventListener("load",function(){setTimeout(function(){try{window.focus();window.print()}catch(e){}},380)});</script>
</body></html>`;
}

/** Open the print-ready document in a new window. Returns false if pop-ups are blocked. */
export function printDocument(doc: PrintDoc, business: BusinessProfile) {
  const win = window.open("", "_blank", "width=1000,height=1200");
  if (!win) return false;
  win.document.open();
  win.document.write(renderPrintHtml(doc, business));
  win.document.close();
  return true;
}

const DATE = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "—");

export function invoicePrintDoc(
  inv: Invoice,
  items: { description: string; sac: string; quantity: number; rate: number; amount: number; gstBps: number }[],
  business: BusinessProfile,
  partyName: string,
  cfg?: Partial<PrintDoc> | null,
): PrintDoc {
  const isComm = inv.kind === "Developer commission";
  const customFields = (inv.customFields || "").split("\n").map((l) => l.trim()).filter(Boolean).map((l) => { const i = l.indexOf(":"); return i > 0 ? { label: l.slice(0, i).trim(), value: l.slice(i + 1).trim() } : { label: "Note", value: l }; }).slice(0, 8);
  return {
    ...cfg,
    kind: "invoice",
    number: inv.number,
    title: isComm ? "Tax Invoice — Commission" : "Tax Invoice",
    issuedOn: DATE(inv.issueDate),
    dueOn: DATE(inv.dueDate),
    status: inv.status,
    party: { name: inv.billToName || partyName, address: inv.billToAddress || business.address, gstin: inv.billToGstin, email: inv.billToEmail, label: isComm ? "Billed to (developer partner)" : "Billed to (client)" },
    meta: [{ label: "Invoice type", value: isComm ? "Developer commission" : "Client services" }],
    lines: items.map((i) => ({ ...i })),
    subtotal: inv.subtotal,
    taxTotal: inv.taxTotal,
    total: inv.total,
    advance: inv.amountPaid,
    balance: Math.max(0, inv.total - inv.amountPaid),
    amountInWords: rupeesInWords(inv.total),
    notes: inv.notes ? [inv.notes] : [],
    customFields,
    template: cfg?.template || inv.template || "Classic",
    accent: cfg?.accent,
    discount: inv.discount || 0,
    roundOff: inv.roundOff || 0,
    poNumber: inv.poNumber || "",
    placeOfSupply: inv.placeOfSupply || "",
    bankDetails: inv.bankDetails || cfg?.bankDetails || "",
    paymentTerms: inv.paymentTerms || cfg?.paymentTerms || "",
    footerNote: cfg?.footerNote,
    signatureName: cfg?.signatureName,
    showSignature: cfg?.showSignature,
    showTaxBreakup: cfg?.showTaxBreakup,
    terms: [
      `Payment is due by ${DATE(inv.dueDate)}.`,
      "Statutory charges, property consideration and lender fees are payable directly by the buyer and are not part of this invoice.",
      "TDS, where deducted at source, must be deposited and the certificate shared for reconciliation.",
      "This is an operational billing record. Confirm GST place of supply and tax treatment with your accountant.",
    ],
  };
}
