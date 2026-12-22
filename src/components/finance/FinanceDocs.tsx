"use client";
import { useMemo, useState } from "react";
import { Ban, CheckCheck, FilePenLine, HandCoins, Plus, Printer, ReceiptIndianRupee, Trash2, X } from "lucide-react";
import { useCRM } from "../context";
import { Modal } from "../ui";
import { dateLabel } from "@/lib/model";
import { RECEIPT_MODES } from "@/lib/operations-model";
import { invoicePrintDoc, printDocument, rupeesInWords, type PrintDoc } from "@/lib/print-doc";
import { commissionLines, displayStatus, inr, lineTotals, outstanding, type Invoice } from "@/lib/finance-model";

const today = () => new Date().toISOString().slice(0, 10);
const plusDays = (d: number) => new Date(Date.now() + d * 86400000).toISOString().slice(0, 10);
export const invoiceTone = (s: string) => s === "Paid" ? "positive" : s === "Overdue" || s === "Cancelled" ? "negative" : s === "Draft" ? "neutral-status" : "warning";
export function InvoiceStatus({ inv }: { inv: Invoice }) { const s = displayStatus(inv); return <span className={`finance-status ${invoiceTone(s)}`}><i />{s}</span>; }
export const partyName = (inv: Invoice, data: ReturnType<typeof useCRM>["data"]) => inv.kind === "Developer commission" ? data.operations.developers.find((d) => d.id === inv.developerId)?.name || inv.billToName : data.clients.find((c) => c.id === inv.clientId)?.name || inv.billToName;

type Line = { description: string; sac: string; quantity: string; rate: string; gstBps: string; quotationId?: number | null };
export function InvoiceEditor({ invoiceId, onClose }: { invoiceId?: number; onClose: () => void }) {
  const { data, act, busy } = useCRM();
  const inv = data.operations.invoices.find((i) => i.id === invoiceId);
  const existing = inv ? data.operations.invoiceItems.filter((i) => i.invoiceId === inv.id) : [];
  const [kind, setKind] = useState(inv?.kind || "Client");
  const [clientId, setClientId] = useState(String(inv?.clientId || ""));
  const [developerId, setDeveloperId] = useState(String(inv?.developerId || ""));
  const [bill, setBill] = useState({ billToName: inv?.billToName || "", billToEmail: inv?.billToEmail || "", billToAddress: inv?.billToAddress || "", billToGstin: inv?.billToGstin || "" });
  const [dates, setDates] = useState({ issueDate: inv ? inv.issueDate.slice(0, 10) : today(), dueDate: inv?.dueDate ? inv.dueDate.slice(0, 10) : plusDays(15) });
  const [status, setStatus] = useState(inv?.status === "Draft" ? "Draft" : "Issued");
  const [notes, setNotes] = useState(inv?.notes || "");
  const [tab, setTab] = useState("Basics");
  const [previewNumber, setPreviewNumber] = useState<string[]>([]);
  const [customNumber, setCustomNumber] = useState("");
  const cfg = data.operations.invoiceSettings;
  const [lines, setLines] = useState<Line[]>(existing.length ? existing.map((l) => ({ description: l.description, sac: l.sac, quantity: String(l.quantity), rate: String(l.rate), gstBps: String(l.gstBps), quotationId: l.quotationId })) : [{ description: "Property advisory & transaction services", sac: "997221", quantity: "1", rate: "", gstBps: "1800" }]);
  const [error, setError] = useState("");
  const calc = lineTotals(lines.map((l) => ({ description: l.description, quantity: Number(l.quantity || 0), rate: Number(l.rate || 0), gstBps: Number(l.gstBps || 0) })));
  const pickClient = (id: string) => { setClientId(id); const c = data.clients.find((x) => x.id === Number(id)); if (c) setBill({ ...bill, billToName: c.name, billToEmail: c.email }); };
  const pickDeveloper = (id: string) => { setDeveloperId(id); const d = data.operations.developers.find((x) => x.id === Number(id)); if (d) setBill({ billToName: d.legalName || d.name, billToEmail: d.billingEmail || d.email, billToAddress: d.address, billToGstin: d.gstin }); };
  const set = (i: number, k: keyof Line, v: string) => setLines(lines.map((l, j) => j === i ? { ...l, [k]: v } : l));
  return (
    <Modal title={inv ? `Edit invoice ${inv.number}` : "New invoice"} subtitle={inv?.amountPaid ? `₹${inv.amountPaid.toLocaleString("en-IN")} already received — the total cannot go below this.` : "Bill a client for services or a developer for commission."} onClose={onClose} wide className="invoice-editor-modal">
      <form onSubmit={async (e) => { e.preventDefault(); setError(""); const f = Object.fromEntries(new FormData(e.currentTarget));
        const r = await act("invoice.save", { ...f, id: inv?.id, kind, ...(customNumber ? { number: customNumber } : {}), clientId: kind === "Client" ? Number(clientId) : null, developerId: kind !== "Client" ? Number(developerId) : null, ...bill, ...dates, status, notes, lines: lines.map((l) => ({ ...l, quantity: Number(l.quantity || 0), rate: Number(l.rate || 0), gstBps: Number(l.gstBps || 0) })) }); if (r.ok) onClose(); else setError(r.message || "Could not save the invoice."); }}>
        <div className="modal-body form-body">
          <div className="editor-tabs">
            {["Basics", "Line items", "Advanced", "Numbering"].map((t) => (
              <button type="button" key={t} className={tab === t ? "active" : ""} onClick={() => setTab(t)}>{t}</button>
            ))}
          </div>
          <fieldset disabled={busy}>
            <div hidden={tab !== "Basics"} className="editor-section">
              {!inv?.amountPaid && data.permissions.viewAllClients && <div className="segmented-choice">{["Client", "Developer commission"].map((k) => <button type="button" key={k} className={kind === k ? "active" : ""} onClick={() => setKind(k)}>{k === "Client" ? "Client invoice" : "Developer commission"}</button>)}</div>}
              <div className="form-grid">
                {kind === "Client"
                  ? <label className="field">Client<select required value={clientId} onChange={(e) => pickClient(e.target.value)}><option value="">Choose a client</option>{data.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
                  : <label className="field">Developer partner<select required value={developerId} onChange={(e) => pickDeveloper(e.target.value)}><option value="">Choose a developer</option>{data.operations.developers.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>}
                <label className="field">Bill to (legal name)<input required maxLength={160} value={bill.billToName} onChange={(e) => setBill({ ...bill, billToName: e.target.value })} /></label>
                <label className="field">Billing email<input type="email" maxLength={200} value={bill.billToEmail} onChange={(e) => setBill({ ...bill, billToEmail: e.target.value })} /></label>
                <label className="field">GSTIN <small>Optional</small><input maxLength={15} value={bill.billToGstin} onChange={(e) => setBill({ ...bill, billToGstin: e.target.value.toUpperCase() })} placeholder="27AAAAA0000A1Z5" /></label>
                <label className="field">Issue date<input type="date" required value={dates.issueDate} onChange={(e) => setDates({ ...dates, issueDate: e.target.value })} /></label>
                <label className="field">Due date<input type="date" value={dates.dueDate} onChange={(e) => setDates({ ...dates, dueDate: e.target.value })} /></label>
              </div>
              <label className="field">Billing address<input maxLength={400} value={bill.billToAddress} onChange={(e) => setBill({ ...bill, billToAddress: e.target.value })} /></label>
              <div className="form-grid">
                {!inv?.amountPaid && <label className="field">Status<select value={status} onChange={(e) => setStatus(e.target.value)}><option value="Issued">Issued</option><option value="Draft">Draft (not yet sent)</option></select></label>}
                <label className="field">Notes / payment instructions<input value={notes} maxLength={2000} onChange={(e) => setNotes(e.target.value)} placeholder="References or a short note for the client" /></label>
              </div>
            </div>

            <div hidden={tab !== "Line items"} className="editor-section">
              <div className="line-editor">
                <div className="line-editor-head"><span>Description</span><span>SAC</span><span>Qty</span><span>Rate (₹)</span><span>GST</span><span>Amount</span><span /></div>
                {lines.map((l, i) => <div className="line-editor-row" key={i}>
                  <input aria-label={`Line ${i + 1} description`} required value={l.description} onChange={(e) => set(i, "description", e.target.value)} maxLength={300} />
                  <input aria-label={`Line ${i + 1} SAC`} value={l.sac} onChange={(e) => set(i, "sac", e.target.value)} maxLength={12} />
                  <input aria-label={`Line ${i + 1} quantity`} type="number" min="1" value={l.quantity} onChange={(e) => set(i, "quantity", e.target.value)} />
                  <input aria-label={`Line ${i + 1} rate`} type="number" min="0" required value={l.rate} onChange={(e) => set(i, "rate", e.target.value)} />
                  <select aria-label={`Line ${i + 1} GST`} value={l.gstBps} onChange={(e) => set(i, "gstBps", e.target.value)}>{[0, 500, 1200, 1800, 2800].map((g) => <option key={g} value={g}>{g / 100}%</option>)}</select>
                  <b>{inr(Number(l.quantity || 0) * Number(l.rate || 0))}</b>
                  <button type="button" className="icon-btn" aria-label={`Remove line ${i + 1}`} disabled={lines.length === 1} onClick={() => setLines(lines.filter((_, j) => j !== i))}><X size={14} /></button>
                </div>)}
                <button type="button" className="text-action" onClick={() => setLines([...lines, { description: "", sac: "997221", quantity: "1", rate: "", gstBps: "1800" }])}><Plus size={13} />Add line</button>
              </div>
              <div className="invoice-totals"><span>Taxable value<b>{inr(calc.subtotal)}</b></span><span>GST<b>{inr(calc.taxTotal)}</b></span><span className="grand">Before adjustments<b>{inr(calc.total)}</b></span></div>
            </div>

            <div hidden={tab !== "Advanced"} className="editor-section">
              <div className="form-grid">
                <label className="field">Template<select name="template" defaultValue={inv?.template || cfg?.template || "Classic"}>{["Classic", "Modern", "Minimal", "Statement"].map((x) => <option key={x}>{x}</option>)}</select><small>Changes the printed document layout.</small></label>
                <label className="field">Discount (₹)<input name="discount" type="number" min="0" defaultValue={inv?.discount || 0} /></label>
                <label className="field">Round off (₹, ±100)<input name="roundOff" type="number" min="-100" max="100" defaultValue={inv?.roundOff || 0} /></label>
                <label className="field">PO / reference no.<input name="poNumber" maxLength={60} defaultValue={inv?.poNumber || ""} /></label>
                <label className="field">Place of supply<input name="placeOfSupply" maxLength={80} defaultValue={inv?.placeOfSupply || data.business.city || ""} /></label>
                <label className="field">Currency<input name="currency" maxLength={8} defaultValue={inv?.currency || "INR"} /></label>
              </div>
              <label className="field">Payment terms<textarea name="paymentTerms" rows={2} maxLength={600} defaultValue={inv?.paymentTerms || cfg?.paymentTerms || ""} /></label>
              <label className="field">Bank details (appears on the printed invoice)<textarea name="bankDetails" rows={3} maxLength={600} defaultValue={inv?.bankDetails || cfg?.bankDetails || ""} placeholder={"Bank: ...\nA/c no: ...\nIFSC: ...\nUPI: ..."} /></label>
              <label className="field">Custom fields <small>One per line, “Label: value”</small><textarea name="customFields" rows={3} maxLength={600} defaultValue={inv?.customFields || ""} placeholder={"Booking ref: EST-Q-02401\nProject: Palm Grove Villas"} /></label>
              <label className="checkbox-label"><input name="sentAt" type="checkbox" defaultChecked={!inv} /><span>Mark as sent to the client</span></label>
            </div>

            <div hidden={tab !== "Numbering"} className="editor-section">
              <div className="numbering-info">
                <span className="numbering-icon">#</span>
                <div><b>{inv ? inv.number : "Automatic numbering"}</b><small>{inv ? "The number is locked once an invoice is created." : `Next available numbers under ${cfg?.prefix || "INV"}${cfg?.separator || "-"}${cfg?.yearFormat === "None" ? "" : "year"}${(cfg?.separator || "-")}sequence · manage this in Invoice settings.`}</small></div>
              </div>
              {!inv && <>
                <label className="field">Or enter a custom invoice number <small>Optional · letters, numbers, - / _</small><input value={customNumber} onChange={(e) => setCustomNumber(e.target.value.toUpperCase())} maxLength={40} placeholder="INV-2026-0042" /></label>
                <button type="button" className="btn secondary" onClick={async () => {
                  const r = await fetch("/api/billing", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "invoice.settings", payload: { preview: true } }) });
                  const j = await r.json(); setPreviewNumber(j.preview || []);
                }}>Preview next numbers</button>
                {previewNumber.length > 0 && <div className="number-preview">{previewNumber.map((n) => <span key={n}>{n}</span>)}</div>}
                <p className="form-tip-text">Numbers are allocated inside a database lock, so two users can never receive the same invoice number. Manual numbers are checked for duplicates.</p>
              </>}
              {cfg && <div className="numbering-config"><span>Prefix <b>{cfg.prefix}</b></span><span>Separator <b>{cfg.separator || "(none)"}</b></span><span>Padding <b>{cfg.padding}</b> digits</span><span>Next <b>{cfg.nextNumber}</b></span><span>Template <b>{cfg.template}</b></span><span>Accent <b>{cfg.accent}</b></span></div>}
              <button type="button" className="btn secondary" onClick={() => { const el = document.querySelector(".invoice-settings-trigger") as HTMLElement | null; el?.click(); }}>Open invoice settings</button>
            </div>
          </fieldset>
          {error && <p className="form-error" role="alert">{error}</p>}
        </div>
        <div className="modal-footer"><button type="button" className="btn secondary" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy}><CheckCheck size={14} />{inv ? "Save changes" : "Create invoice"}</button></div>
      </form>
    </Modal>
  );
}

export function ReceiptEditor({ receiptId, invoiceId, onClose }: { receiptId?: number; invoiceId?: number; onClose: () => void }) {
  const { data, act, busy } = useCRM();
  const rec = data.operations.receipts.find((r) => r.id === receiptId);
  const open = data.operations.invoices.filter((i) => (outstanding(i) > 0 || i.id === rec?.invoiceId || i.id === invoiceId) && !["Draft", "Cancelled"].includes(i.status));
  const [inv, setInv] = useState(String(rec?.invoiceId || invoiceId || open[0]?.id || ""));
  const target = data.operations.invoices.find((i) => i.id === Number(inv));
  const available = target ? outstanding(target) + (rec && rec.invoiceId === target.id ? rec.amount + rec.tdsAmount : 0) : 0;
  const [amount, setAmount] = useState(String(rec?.amount ?? (target ? outstanding(target) : "")));
  const [tds, setTds] = useState(String(rec?.tdsAmount ?? 0));
  const [error, setError] = useState("");
  return (
    <Modal title={rec ? `Edit receipt ${rec.number}` : "Record a receipt"} subtitle="Receipts reduce the invoice balance. TDS deducted by the payer counts towards settlement." onClose={onClose}>
      <form onSubmit={async (e) => { e.preventDefault(); setError(""); const f = Object.fromEntries(new FormData(e.currentTarget)); const r = await act("receipt.save", { ...f, id: rec?.id, invoiceId: Number(inv), amount: Number(amount), tdsAmount: Number(tds || 0) }); if (r.ok) onClose(); else setError(r.message || "Could not save the receipt."); }}>
        <div className="modal-body form-body"><fieldset disabled={busy}>
          <label className="field">Invoice<select required value={inv} onChange={(e) => { setInv(e.target.value); const t = data.operations.invoices.find((i) => i.id === Number(e.target.value)); if (t) setAmount(String(outstanding(t))); }}><option value="">Choose an invoice</option>{open.map((i) => <option key={i.id} value={i.id}>{i.number} · {partyName(i, data)} · balance {inr(outstanding(i))}</option>)}</select></label>
          {target && <div className="receipt-balance"><span>Invoice total<b>{inr(target.total)}</b></span><span>Available to settle<b>{inr(available)}</b></span></div>}
          <div className="form-grid">
            <label className="field">Amount received (₹)<input type="number" min="1" required value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
            <label className="field">TDS deducted (₹)<input type="number" min="0" value={tds} onChange={(e) => setTds(e.target.value)} /></label>
            <label className="field">Received on<input type="date" name="receivedAt" required defaultValue={rec ? rec.receivedAt.slice(0, 10) : today()} max={today()} /></label>
            <label className="field">Payment mode<select name="mode" defaultValue={rec?.mode || "Bank transfer"}>{RECEIPT_MODES.map((m) => <option key={m}>{m}</option>)}</select></label>
          </div>
          <label className="field">Reference (UTR / cheque no.)<input name="reference" defaultValue={rec?.reference} maxLength={120} /></label>
          <label className="field">Notes<input name="notes" defaultValue={rec?.notes} maxLength={1000} /></label>
        </fieldset>{error && <p className="form-error" role="alert">{error}</p>}</div>
        <div className="modal-footer"><button type="button" className="btn secondary" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy || !inv}><ReceiptIndianRupee size={14} />{rec ? "Save receipt" : "Record receipt"}</button></div>
      </form>
    </Modal>
  );
}

export function InvoiceView({ id, onClose, onEdit, onReceipt }: { id: number; onClose: () => void; onEdit: () => void; onReceipt: () => void }) {
  const { data, act, busy, notify } = useCRM();
  const [confirm, setConfirm] = useState<"" | "cancel" | "delete">("");
  const inv = data.operations.invoices.find((i) => i.id === id);
  if (!inv) return null;
  const items = data.operations.invoiceItems.filter((i) => i.invoiceId === inv.id);
  const recs = data.operations.receipts.filter((r) => r.invoiceId === inv.id);
  const b = data.business;
  return (
    <Modal title={`Invoice ${inv.number}`} subtitle={`${inv.kind} · ${partyName(inv, data)}`} onClose={onClose} wide className="invoice-view-modal">
      <div className="modal-body">
        <article className="print-doc invoice-doc">
          <header><div><h2>{b.legalName || b.name}</h2><p>{b.address}{b.city ? `, ${b.city}` : ""}</p><p>{b.email} · {b.phone}</p>{b.rera && <p>RERA: {b.rera}</p>}</div><div className="doc-title"><span>TAX INVOICE</span><b>{inv.number}</b><small>Issued {dateLabel(inv.issueDate)}{inv.dueDate ? ` · Due ${dateLabel(inv.dueDate)}` : ""}</small><InvoiceStatus inv={inv} /></div></header>
          <section className="doc-billto"><small>BILL TO</small><b>{inv.billToName}</b>{inv.billToAddress && <p>{inv.billToAddress}</p>}{inv.billToGstin && <p>GSTIN: {inv.billToGstin}</p>}{inv.billToEmail && <p>{inv.billToEmail}</p>}</section>
          <table className="doc-lines"><thead><tr><th>#</th><th>Description</th><th>SAC</th><th>Qty</th><th>Rate</th><th>GST</th><th>Amount</th></tr></thead><tbody>{items.map((l, i) => <tr key={l.id}><td>{i + 1}</td><td>{l.description}</td><td>{l.sac}</td><td>{l.quantity}</td><td>{inr(l.rate)}</td><td>{l.gstBps / 100}%</td><td>{inr(l.amount)}</td></tr>)}</tbody></table>
          <div className="doc-totals"><span>Taxable value<b>{inr(inv.subtotal)}</b></span><span>CGST + SGST / IGST<b>{inr(inv.taxTotal)}</b></span><span className="grand">Total<b>{inr(inv.total)}</b></span><span>Received (incl. TDS)<b>{inr(inv.amountPaid)}</b></span><span className="balance">Balance due<b>{inr(outstanding(inv))}</b></span></div>
          {inv.notes && <p className="doc-notes">{inv.notes}</p>}
          {recs.length > 0 && <section className="doc-receipts"><small>RECEIPTS</small>{recs.map((r) => <div key={r.id}><span>{r.number} · {dateLabel(r.receivedAt)} · {r.mode}{r.reference ? ` · ${r.reference}` : ""}</span><b>{inr(r.amount)}{r.tdsAmount ? ` + TDS ${inr(r.tdsAmount)}` : ""}</b><button className="text-action receipt-print" onClick={() => { const doc: PrintDoc = { kind: "receipt", number: r.number, title: "Payment Receipt", issuedOn: dateLabel(r.receivedAt), status: "Received", party: { name: inv.billToName || partyName(inv, data), address: inv.billToAddress, gstin: inv.billToGstin, email: inv.billToEmail, label: "Received from" }, meta: [{ label: "Against invoice", value: inv.number }, { label: "Payment mode", value: r.mode }, { label: "Reference", value: r.reference || "—" }], lines: [{ description: `Payment received against invoice ${inv.number}${r.tdsAmount ? " (amount credited)" : ""}`, quantity: 1, rate: r.amount, amount: r.amount, gstBps: 0 }, ...(r.tdsAmount ? [{ description: "TDS deducted at source (credited towards settlement)", quantity: 1, rate: r.tdsAmount, amount: r.tdsAmount, gstBps: 0 }] : [])], subtotal: r.amount + r.tdsAmount, taxTotal: 0, total: r.amount + r.tdsAmount, balance: Math.max(0, inv.total - inv.amountPaid), amountInWords: rupeesInWords(r.amount + r.tdsAmount), notes: r.notes ? [r.notes] : [], terms: ["This receipt acknowledges payment received against the referenced invoice.", "TDS credit is shown separately and requires a TDS certificate for reconciliation."] }; if (!printDocument(doc, data.business)) notify("Allow pop-ups to print this receipt."); }}>Print</button></div>)}</section>}
          <footer>This is a computer-generated invoice prepared in EstateFlow. Verify GST place of supply and tax treatment before issue.</footer>
        </article>
        {confirm && <div className="delete-document-confirm"><b>{confirm === "delete" ? "Permanently delete this invoice?" : "Cancel this invoice?"}</b><p>{confirm === "delete" ? "The invoice and its lines are removed; linked quotations or bookings become available to invoice again. This is recorded in the audit log." : "The invoice stays on record as Cancelled and linked bookings are released."}</p><button className="btn danger mini-btn" disabled={busy} onClick={async () => { const r = await act(confirm === "delete" ? "invoice.delete" : "invoice.cancel", { id: inv.id }); if (r.ok) confirm === "delete" ? onClose() : setConfirm(""); }}>{confirm === "delete" ? "Yes, delete" : "Yes, cancel invoice"}</button><button className="text-action" onClick={() => setConfirm("")}>Keep it</button></div>}
      </div>
      <div className="modal-footer invoice-actions">
        <button className="btn secondary" onClick={() => {
          if (!printDocument(invoicePrintDoc(inv, items.map((i) => ({ description: i.description, sac: i.sac, quantity: i.quantity, rate: i.rate, amount: i.amount, gstBps: i.gstBps })), data.business, partyName(inv, data), data.operations.invoiceSettings), data.business)) notify("Allow pop-ups to print this invoice.");
        }}><Printer size={14} />Print / PDF</button>
        {data.permissions.manageBilling && inv.status !== "Cancelled" && <button className="btn secondary" onClick={onEdit}><FilePenLine size={14} />Edit</button>}
        {data.permissions.manageBilling && inv.status !== "Cancelled" && inv.amountPaid === 0 && <button className="btn secondary" onClick={() => setConfirm("cancel")}><Ban size={14} />Cancel</button>}
        {data.permissions.deleteFinance && <button className="btn secondary danger-text" disabled={recs.length > 0} title={recs.length ? "Delete receipts first" : "Delete invoice"} onClick={() => setConfirm("delete")}><Trash2 size={14} />Delete</button>}
        {data.permissions.manageBilling && outstanding(inv) > 0 && <button className="btn primary" onClick={onReceipt}><ReceiptIndianRupee size={14} />Record receipt</button>}
      </div>
    </Modal>
  );
}

export function CommissionInvoiceDialog({ developerId, onClose }: { developerId?: number; onClose: () => void }) {
  const { data, act, busy } = useCRM();
  const [dev, setDev] = useState(String(developerId || data.operations.developers[0]?.id || ""));
  const allDevLines = useMemo(
    () =>
      commissionLines({
        quotations: data.operations.quotations,
        properties: data.properties,
        agreements: data.operations.commissionAgreements,
        invoices: data.operations.invoices,
        units: data.operations.units,
        leads: data.leads,
      }).filter((l) => l.developerId === Number(dev)),
    [data, dev],
  );
  const lines = useMemo(() => allDevLines.filter((l) => l.status === "Accrued"), [allDevLines]);
  const pendingLines = useMemo(() => allDevLines.filter((l) => l.status === "Pending milestone"), [allDevLines]);
  const [picked, setPicked] = useState<number[]>([]);
  const chosen = lines.filter((l) => picked.includes(l.quote.id));
  const [error, setError] = useState("");
  return (
    <Modal title="Raise a commission invoice" subtitle="Bill a developer partner for eligible units sold, at the agreed commission terms." onClose={onClose} wide>
      <div className="modal-body form-body">
        <label className="field">Developer partner<select value={dev} onChange={(e) => { setDev(e.target.value); setPicked([]); }}>{data.operations.developers.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
        <div className="commission-pick-list">
          {lines.map((l) => {
            const c = data.clients.find((x) => x.id === l.quote.clientId);
            const rateLabel = l.agreement?.commissionType === "Flat" ? "Flat" : `${(l.rateBps / 100).toFixed(2)}%`;
            return (
              <label key={l.quote.id} className={picked.includes(l.quote.id) ? "picked" : ""}>
                <input
                  type="checkbox"
                  checked={picked.includes(l.quote.id)}
                  onChange={(e) => setPicked(e.target.checked ? [...picked, l.quote.id] : picked.filter((x) => x !== l.quote.id))}
                />
                <span>
                  <b>
                    {l.property.projectName || l.property.name}
                    {l.unitNumber ? ` · Unit ${l.unitNumber}` : ""}
                  </b>
                  <small>
                    {l.quote.reference}
                    {c?.name ? ` · ${c.name}` : ""} · sale value {inr(l.saleValue)}
                  </small>
                  <small style={{ color: "#5f7d53" }}>
                    TDS {inr(l.tds)} · Net receivable {inr(l.netReceivable)}
                  </small>
                </span>
                <span className="pick-rate">
                  {rateLabel}
                  <small style={{ color: "#4e8056" }}>Eligible · {l.agreement?.payoutTrigger}</small>
                </span>
                <strong>{inr(l.commission)}</strong>
              </label>
            );
          })}
          {!lines.length && <p className="empty-inline">No accrued, un-invoiced bookings for this developer. Accepted sales with met payout triggers appear here.</p>}
          {pendingLines.length > 0 && (
            <div style={{ marginTop: 8, padding: "8px 10px", borderRadius: 7, background: "#fbf6ea", border: "1px solid #f0e2c4", fontSize: 11, color: "#91723a" }}>
              <b>{pendingLines.length} booking{pendingLines.length === 1 ? "" : "s"} pending milestone:</b>{" "}
              {pendingLines
                .map((l) => `${l.unitNumber ? `Unit ${l.unitNumber}` : l.quote.reference} (waiting for ${l.agreement?.payoutTrigger})`)
                .join(", ")}
            </div>
          )}
        </div>
        <div className="invoice-totals">
          <span>Commission<b>{inr(chosen.reduce((n, l) => n + l.commission, 0))}</b></span>
          <span>GST<b>{inr(chosen.reduce((n, l) => n + l.gst, 0))}</b></span>
          <span>Invoice total<b>{inr(chosen.reduce((n, l) => n + l.total, 0))}</b></span>
          <span>Expected TDS<b>{inr(chosen.reduce((n, l) => n + l.tds, 0))}</b></span>
          <span className="grand">Net receivable<b>{inr(chosen.reduce((n, l) => n + l.netReceivable, 0))}</b></span>
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
      </div>
      <div className="modal-footer"><button className="btn secondary" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy || !chosen.length} onClick={async () => { setError(""); const r = await act("invoice.commission", { developerId: Number(dev), quotationIds: picked }); if (r.ok) onClose(); else setError(r.message || "Could not raise the invoice."); }}><HandCoins size={14} />Raise invoice for {chosen.length} booking{chosen.length === 1 ? "" : "s"}</button></div>
    </Modal>
  );
}
