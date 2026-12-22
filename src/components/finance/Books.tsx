"use client";
import { useMemo, useState } from "react";
import { AlertTriangle, ArrowDownToLine, BookOpenCheck, CircleDollarSign, Clock3, FilePenLine, FileText, HandCoins, Landmark, Plus, Printer, ReceiptIndianRupee, Save, Scale, Settings2, Trash2, Wallet } from "lucide-react";
import { useCRM } from "../context";
import { downloadExcel, Modal } from "../ui";
import { Heading, SearchBox } from "../WorkPages";
import { dateLabel } from "@/lib/model";
import { aging, daysOverdue, displayStatus, inr, isOverdue, outstanding, type Invoice } from "@/lib/finance-model";
import { withinPeriod } from "@/lib/operations-model";
import { CommissionInvoiceDialog, InvoiceEditor, InvoiceStatus, InvoiceView, ReceiptEditor, partyName } from "./FinanceDocs";
import { PrintButton } from "./PrintDocs";
import { invoicePrintDoc, printDocument, rupeesInWords, type PrintDoc } from "@/lib/print-doc";

const PERIODS = ["This month", "Last month", "This quarter", "This year", "All time"];
function Kpis({ items }: { items: { label: string; value: string; hint: string; tint: string; Icon: typeof Wallet }[] }) {
  return <div className="finance-kpis">{items.map(({ label, value, hint, tint, Icon }) => <div className="panel finance-kpi" key={label}><span className={`stat-icon ${tint}`}><Icon size={18} /></span><div><small>{label}</small><b>{value}</b><span>{hint}</span></div></div>)}</div>;
}
function useDocs() {
  const [view, setView] = useState<number | null>(null), [edit, setEdit] = useState<number | "new" | null>(null), [receipt, setReceipt] = useState<{ id?: number; invoiceId?: number } | null>(null), [commission, setCommission] = useState(false);
  const dialogs = <>
    {view !== null && <InvoiceView id={view} onClose={() => setView(null)} onEdit={() => { setEdit(view); setView(null); }} onReceipt={() => { setReceipt({ invoiceId: view }); setView(null); }} />}
    {edit !== null && <InvoiceEditor invoiceId={edit === "new" ? undefined : edit} onClose={() => setEdit(null)} />}
    {receipt && <ReceiptEditor receiptId={receipt.id} invoiceId={receipt.invoiceId} onClose={() => setReceipt(null)} />}
    {commission && <CommissionInvoiceDialog onClose={() => setCommission(false)} />}
  </>;
  return { setView, setEdit, setReceipt, setCommission, dialogs };
}

export function InvoicesPage() {
  const { data, act, busy, notify } = useCRM();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const docs = useDocs();
  const [tab, setTab] = useState("All"), [kind, setKind] = useState("All parties"), [q, setQ] = useState(""), [period, setPeriod] = useState("All time"), [confirm, setConfirm] = useState<Invoice | null>(null);
  const now = new Date(data.now);
  const list = data.operations.invoices.filter((i) => withinPeriod(i.issueDate, period, now));
  const rows = list.filter((i) => (tab === "All" || displayStatus(i, now) === tab) && (kind === "All parties" || i.kind === kind) && `${i.number} ${partyName(i, data)} ${i.billToName}`.toLowerCase().includes(q.toLowerCase()));
  const live = list.filter((i) => i.status !== "Cancelled" && i.status !== "Draft");
  const manage = data.permissions.manageBilling;
  return <div className="page-enter">
    <Heading title="Invoices" description="Client service invoices and developer commission invoices, with balances, edits and receipts in one ledger.">
      {manage && data.permissions.viewAllClients && <button className="btn secondary" onClick={() => docs.setCommission(true)}><HandCoins size={15} />Commission invoice</button>}
      {data.permissions.manageSettings && <button className="btn secondary invoice-settings-trigger" onClick={() => setSettingsOpen(true)}><Settings2 size={15} />Invoice settings</button>}
      {manage && <button className="btn primary" onClick={() => docs.setEdit("new")}><Plus size={16} />New invoice</button>}
    </Heading>
    <Kpis items={[
      { label: "Invoiced", value: inr(live.reduce((n, i) => n + i.total, 0)), hint: `${live.length} invoices in ${period.toLowerCase()}`, tint: "mint", Icon: FileText },
      { label: "Collected", value: inr(live.reduce((n, i) => n + i.amountPaid, 0)), hint: "Receipts incl. TDS credit", tint: "sky", Icon: CircleDollarSign },
      { label: "Outstanding", value: inr(live.reduce((n, i) => n + outstanding(i), 0)), hint: `${live.filter((i) => outstanding(i) > 0).length} open invoices`, tint: "apricot", Icon: Wallet },
      { label: "Overdue", value: inr(live.filter((i) => isOverdue(i, now)).reduce((n, i) => n + outstanding(i), 0)), hint: `${live.filter((i) => isOverdue(i, now)).length} past due date`, tint: "lilac", Icon: AlertTriangle },
    ]} />
    <section className="panel operations-table-panel">
      <div className="tabs">{["All", "Draft", "Issued", "Partially paid", "Paid", "Overdue", "Cancelled"].map((t) => <button key={t} className={tab === t ? "active" : ""} onClick={() => setTab(t)}>{t}<small>{t === "All" ? list.length : list.filter((i) => displayStatus(i, now) === t).length}</small></button>)}</div>
      <div className="table-toolbar"><SearchBox value={q} onChange={setQ} placeholder="Search invoice number or party..." /><div className="filter-group"><label className="select-wrap"><select aria-label="Invoice party" value={kind} onChange={(e) => setKind(e.target.value)}>{["All parties", "Client", "Developer commission"].map((k) => <option key={k}>{k}</option>)}</select></label><label className="select-wrap"><select aria-label="Invoice period" value={period} onChange={(e) => setPeriod(e.target.value)}>{PERIODS.map((k) => <option key={k}>{k}</option>)}</select></label><button className="btn secondary mini-btn" onClick={() => downloadExcel("estateflow-invoices","invoices")}><ArrowDownToLine size={13} />Excel</button></div></div>
      <div className="table-scroll"><table className="data-table finance-table"><thead><tr><th>Invoice</th><th>Party</th><th>Issued / due</th><th className="num">Total</th><th className="num">Received</th><th className="num">Balance</th><th>Status</th><th>Actions</th></tr></thead><tbody>
        {rows.map((i) => <tr key={i.id} className="clickable" onClick={() => docs.setView(i.id)}>
          <td><div className="quote-ref-cell"><span className={`notice-icon ${i.kind === "Client" ? "neutral" : "mint"}`}>{i.kind === "Client" ? <FileText size={16} /> : <Landmark size={16} />}</span><span><b>{i.number}</b><small>{i.kind === "Client" ? "Client services" : "Developer commission"}</small></span></div></td>
          <td>{partyName(i, data)}</td>
          <td className="muted nowrap">{dateLabel(i.issueDate)}<small className="cell-sub">{i.dueDate ? `Due ${dateLabel(i.dueDate)}${isOverdue(i, now) ? ` · ${daysOverdue(i, now)}d late` : ""}` : "No due date"}</small></td>
          <td className="num">{inr(i.total)}</td><td className="num">{inr(i.amountPaid)}</td><td className="num"><b>{inr(outstanding(i))}</b></td>
          <td><InvoiceStatus inv={i} /></td>
          <td onClick={(e) => e.stopPropagation()}><div className="row-actions">
            {manage && i.status !== "Cancelled" && <button className="icon-btn outlined" aria-label={`Edit ${i.number}`} title="Edit invoice" onClick={() => docs.setEdit(i.id)}><FilePenLine size={14} /></button>}
            {manage && outstanding(i) > 0 && <button className="icon-btn outlined" aria-label={`Record receipt for ${i.number}`} title="Record receipt" onClick={() => docs.setReceipt({ invoiceId: i.id })}><ReceiptIndianRupee size={14} /></button>}
            <button className="icon-btn outlined" aria-label={`Print ${i.number}`} title="Print invoice" onClick={() => {
              const items = data.operations.invoiceItems.filter((x) => x.invoiceId === i.id).map((x) => ({ description: x.description, sac: x.sac, quantity: x.quantity, rate: x.rate, amount: x.amount, gstBps: x.gstBps }));
              if (!printDocument(invoicePrintDoc(i, items, data.business, partyName(i, data), data.operations.invoiceSettings), data.business)) notify("Allow pop-ups to print this invoice.");
            }}><Printer size={14} /></button>
            {data.permissions.deleteFinance && <button className="icon-btn outlined danger-text" aria-label={`Delete ${i.number}`} title={i.amountPaid ? "Delete receipts first" : "Delete invoice"} disabled={data.operations.receipts.some((r) => r.invoiceId === i.id)} onClick={() => setConfirm(i)}><Trash2 size={14} /></button>}
          </div></td>
        </tr>)}
      </tbody></table></div>
      {!rows.length && <div className="finance-empty"><span><FileText size={25} /></span><h3>No invoices in this view</h3><p>Create an invoice, convert an accepted quotation, or raise a developer commission invoice.</p></div>}
    </section>
    {confirm && <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setConfirm(null)}><div className="modal confirm-modal" role="dialog" aria-modal="true" aria-label="Delete invoice"><div className="modal-body"><h3>Delete invoice {confirm.number}?</h3><p>This permanently removes the invoice and its lines. Linked quotations or commission bookings become available to invoice again. The deletion is recorded in the audit log.</p></div><div className="modal-footer"><button className="btn secondary" onClick={() => setConfirm(null)}>Keep invoice</button><button className="btn danger" disabled={busy} onClick={async () => { const r = await act("invoice.delete", { id: confirm.id }); if (r.ok) setConfirm(null); }}><Trash2 size={14} />Delete permanently</button></div></div></div>}
    {settingsOpen && <InvoiceSettings onClose={() => setSettingsOpen(false)} />}
    {docs.dialogs}
  </div>;
}

function InvoiceSettings({ onClose }: { onClose: () => void }) {
  const { data, act, busy, notify } = useCRM();
  const cfg = data.operations.invoiceSettings;
  const [error, setError] = useState(""), [preview, setPreview] = useState<string[]>([]);
  const defaults = {
    prefix: cfg?.prefix || "INV", separator: cfg?.separator ?? "-", yearFormat: cfg?.yearFormat || "Calendar",
    padding: cfg?.padding ?? 4, nextNumber: cfg?.nextNumber ?? 1, template: cfg?.template || "Classic",
    accent: cfg?.accent || "Emerald", footerNote: cfg?.footerNote || "Thank you for your business.",
    bankDetails: cfg?.bankDetails || "", paymentTerms: cfg?.paymentTerms || "", signatureName: cfg?.signatureName || "",
    showSignature: cfg?.showSignature ?? true, showTaxBreakup: cfg?.showTaxBreakup ?? true,
  };
  const [form, setForm] = useState(defaults);
  const fmt: Record<string, string> = { Classic: "Balanced corporate letterhead with green header rules and grey data cards", Modern: "Dark brand header band with tinted panels", Minimal: "Light borders and whiter tables for a clean look", Statement: "Higher-contrast rows and wider title", Emerald: "Green", Navy: "Blue", Terracotta: "Warm brown", Graphite: "Neutral grey" };
  const setValue = (k: string, v: unknown) => setForm({ ...form, [k]: v });
  const save = async (previewOnly = false) => {
    setError("");
    const r = await act("invoice.settings", { ...form, preview: previewOnly });
    if (!r.ok) { setError(r.message || "Could not save settings."); return; }
    if (previewOnly) { const res = await fetch("/api/billing", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "invoice.settings", payload: { ...form, preview: true } }) }); const j = await res.json(); setPreview(j.preview || []); }
    else { notify("Invoice numbering and template saved"); onClose(); }
  };
  return <Modal title="Invoice settings" subtitle="Number series, document style and print defaults." onClose={onClose} wide className="invoice-settings-modal">
    <div className="modal-body form-body"><fieldset disabled={busy}>
      <div className="finance-form-section"><span>01</span><div><h3>Invoice number series</h3><p>Applies to new client and commission invoices.</p></div></div>
      <div className="form-grid">
        <label className="field">Prefix<input value={form.prefix} maxLength={8} onChange={(e) => setValue("prefix", e.target.value.toUpperCase())} placeholder="INV" /></label>
        <label className="field">Separator<select value={form.separator} onChange={(e) => setValue("separator", e.target.value)}><option value="-">Hyphen (-)</option><option value="/">Slash (/)</option><option value="_">Underscore (_)</option><option value="">None</option></select></label>
        <label className="field">Year format<select value={form.yearFormat} onChange={(e) => setValue("yearFormat", e.target.value)}><option>Calendar</option><option>Financial year</option><option>None</option></select></label>
        <label className="field">Sequence padding<select value={String(form.padding)} onChange={(e) => setValue("padding", Number(e.target.value))}>{[2, 3, 4, 5, 6, 7, 8].map((n) => <option key={n} value={n}>{n} digits</option>)}</select></label>
        <label className="field">Next number<input type="number" min="1" value={form.nextNumber} onChange={(e) => setValue("nextNumber", Number(e.target.value))} /></label>
      </div>
      <div className="number-preview live">{["Preview", ...preview].map((x, i) => <span key={i} className={i === 0 ? "label" : ""}>{i === 0 ? "Sample" : x}</span>)}</div>
      <button type="button" className="btn secondary mini-btn" onClick={() => save(true)}>Preview next three numbers</button>
      <div className="finance-form-section"><span>02</span><div><h3>Document template & colour</h3><p>Used by every printed invoice and receipt.</p></div></div>
      <div className="template-picker">{["Classic", "Modern", "Minimal", "Statement"].map((t) => <label key={t} className={form.template === t ? "selected" : ""}><input type="radio" name="tmpl" checked={form.template === t} onChange={() => setValue("template", t)} /><b>{t}</b><small>{fmt[t]}</small></label>)}</div>
      <div className="accent-picker">{["Emerald", "Navy", "Terracotta", "Graphite"].map((a) => <button type="button" key={a} className={form.accent === a ? "selected" : ""} onClick={() => setValue("accent", a)} title={fmt[a]}><i className={`swatch sw-${a.toLowerCase()}`} />{a}</button>)}</div>
      <div className="finance-form-section"><span>03</span><div><h3>Print defaults</h3><p>Prefilled on new invoices; editable per document.</p></div></div>
      <div className="form-grid"><label className="field">Signatory name<input value={form.signatureName} maxLength={100} onChange={(e) => setValue("signatureName", e.target.value)} /></label><label className="field">Footer note<input value={form.footerNote} maxLength={300} onChange={(e) => setValue("footerNote", e.target.value)} /></label></div>
      <label className="field">Default payment terms<textarea rows={2} maxLength={600} value={form.paymentTerms} onChange={(e) => setValue("paymentTerms", e.target.value)} /></label>
      <label className="field">Default bank details<textarea rows={3} maxLength={600} value={form.bankDetails} onChange={(e) => setValue("bankDetails", e.target.value)} /></label>
      <div className="form-grid"><label className="checkbox-label"><input type="checkbox" checked={form.showSignature} onChange={(e) => setValue("showSignature", e.target.checked)} /><span>Show signature block</span></label><label className="checkbox-label"><input type="checkbox" checked={form.showTaxBreakup} onChange={(e) => setValue("showTaxBreakup", e.target.checked)} /><span>Show rate-wise GST breakup</span></label></div>
    </fieldset>{error && <p className="form-error" role="alert">{error}</p>}</div>
    <div className="modal-footer"><button className="btn secondary" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={() => save(false)}><Save size={14} />Save settings</button></div>
  </Modal>;
}

export function ReceiptsPage() {
  const { data, act, busy, notify } = useCRM();
  const docs = useDocs();
  const [q, setQ] = useState(""), [period, setPeriod] = useState("This year"), [mode, setMode] = useState("All modes");
  const now = new Date(data.now);
  const rows = data.operations.receipts.filter((r) => withinPeriod(r.receivedAt, period, now) && (mode === "All modes" || r.mode === mode)).filter((r) => { const inv = data.operations.invoices.find((i) => i.id === r.invoiceId); return `${r.number} ${r.reference} ${inv?.number} ${inv ? partyName(inv, data) : ""}`.toLowerCase().includes(q.toLowerCase()); });
  const total = rows.reduce((n, r) => n + r.amount, 0), tds = rows.reduce((n, r) => n + r.tdsAmount, 0);
  const days = rows.map((r) => { const inv = data.operations.invoices.find((i) => i.id === r.invoiceId); return inv ? Math.max(0, (Date.parse(r.receivedAt) - Date.parse(inv.issueDate)) / 86400000) : 0; });
  return <div className="page-enter">
    <Heading title="Receipts" description="Every payment received against client and developer invoices — editable, auditable and reconciled to balances.">
      {data.permissions.manageBilling && <button className="btn primary" onClick={() => docs.setReceipt({})}><Plus size={16} />Record receipt</button>}
    </Heading>
    <Kpis items={[
      { label: "Received", value: inr(total), hint: `${rows.length} receipts · ${period.toLowerCase()}`, tint: "mint", Icon: CircleDollarSign },
      { label: "TDS credit", value: inr(tds), hint: "Deducted at source by payers", tint: "lilac", Icon: Scale },
      { label: "Avg. days to collect", value: rows.length ? `${Math.round(days.reduce((n, d) => n + d, 0) / rows.length)} days` : "—", hint: "Invoice issue to receipt", tint: "apricot", Icon: Clock3 },
      { label: "Largest receipt", value: inr(Math.max(0, ...rows.map((r) => r.amount))), hint: "In the selected period", tint: "sky", Icon: Wallet },
    ]} />
    <section className="panel operations-table-panel">
      <div className="table-toolbar"><SearchBox value={q} onChange={setQ} placeholder="Search receipt, reference, invoice or party..." /><div className="filter-group"><label className="select-wrap"><select aria-label="Payment mode" value={mode} onChange={(e) => setMode(e.target.value)}>{["All modes", "Bank transfer", "UPI", "Cheque", "Cash", "Card", "Demand draft"].map((m) => <option key={m}>{m}</option>)}</select></label><label className="select-wrap"><select aria-label="Receipt period" value={period} onChange={(e) => setPeriod(e.target.value)}>{PERIODS.map((k) => <option key={k}>{k}</option>)}</select></label><button className="btn secondary mini-btn" onClick={() => downloadExcel("estateflow-receipts","receipts")}><ArrowDownToLine size={13} />Excel</button></div></div>
      <div className="table-scroll"><table className="data-table finance-table"><thead><tr><th>Receipt</th><th>Invoice / party</th><th>Received</th><th>Mode & reference</th><th className="num">Amount</th><th className="num">TDS</th><th>Actions</th></tr></thead><tbody>
        {rows.map((r) => { const inv = data.operations.invoices.find((i) => i.id === r.invoiceId); return <tr key={r.id}>
          <td><div className="quote-ref-cell"><span className="notice-icon mint"><ReceiptIndianRupee size={16} /></span><span><b>{r.number}</b><small>{r.notes || "Payment received"}</small></span></div></td>
          <td><button className="text-action" onClick={() => inv && docs.setView(inv.id)}>{inv?.number}</button><small className="cell-sub">{inv ? partyName(inv, data) : ""}</small></td>
          <td className="muted nowrap">{dateLabel(r.receivedAt)}</td>
          <td>{r.mode}<small className="cell-sub">{r.reference || "No reference"}</small></td>
          <td className="num"><b>{inr(r.amount)}</b></td><td className="num">{r.tdsAmount ? inr(r.tdsAmount) : "—"}</td>
          <td><div className="row-actions"><button className="icon-btn outlined" aria-label={`Print ${r.number}`} title="Print receipt" onClick={() => {
              const doc: PrintDoc = { kind: "receipt", number: r.number, title: "Payment Receipt", issuedOn: dateLabel(r.receivedAt), status: "Received", party: { name: inv?.billToName || (inv ? partyName(inv, data) : ""), address: inv?.billToAddress || "", gstin: inv?.billToGstin || "", email: inv?.billToEmail || "", label: "Received from" }, meta: [{ label: "Against invoice", value: inv?.number || "—" }, { label: "Payment mode", value: r.mode }, { label: "Reference", value: r.reference || "—" }], lines: [{ description: `Payment received against invoice ${inv?.number || ""}`, quantity: 1, rate: r.amount, amount: r.amount, gstBps: 0 }, ...(r.tdsAmount ? [{ description: "TDS deducted at source (credited towards settlement)", quantity: 1, rate: r.tdsAmount, amount: r.tdsAmount, gstBps: 0 }] : [])], subtotal: r.amount + r.tdsAmount, taxTotal: 0, total: r.amount + r.tdsAmount, balance: inv ? Math.max(0, inv.total - inv.amountPaid) : 0, amountInWords: rupeesInWords(r.amount + r.tdsAmount), notes: r.notes ? [r.notes] : [], terms: ["This receipt acknowledges payment received against the referenced invoice.", "TDS credit is shown separately and requires a TDS certificate for reconciliation."] };
              if (!printDocument(doc, data.business)) notify("Allow pop-ups to print this receipt.");
            }}><Printer size={14} /></button>{data.permissions.manageBilling && <button className="icon-btn outlined" aria-label={`Edit ${r.number}`} onClick={() => docs.setReceipt({ id: r.id })}><FilePenLine size={14} /></button>}{data.permissions.deleteFinance && <button className="icon-btn outlined danger-text" aria-label={`Delete ${r.number}`} disabled={busy} onClick={() => { if (window.confirm(`Delete receipt ${r.number}? The invoice balance will be recalculated.`)) void act("receipt.delete", { id: r.id }); }}><Trash2 size={14} /></button>}</div></td>
        </tr>; })}
      </tbody></table></div>
      {!rows.length && <div className="finance-empty"><span><ReceiptIndianRupee size={25} /></span><h3>No receipts in this view</h3><p>Record a payment against an issued invoice.</p></div>}
    </section>
    {docs.dialogs}
  </div>;
}

export function RecordsPage() {
  const { data } = useCRM();
  const docs = useDocs();
  const [party, setParty] = useState("All"), [period, setPeriod] = useState("This year");
  const now = useMemo(() => new Date(data.now), [data.now]);
  const invs = useMemo(
    () => data.operations.invoices.filter((i) => i.status !== "Cancelled" && i.status !== "Draft"),
    [data.operations.invoices],
  );
  const entries = useMemo(() => {
    const base = [
      ...invs.map((i) => ({ date: i.issueDate, type: "Invoice", ref: i.number, invoiceId: i.id, party: partyName(i, data), kind: i.kind, debit: i.total, credit: 0 })),
      ...data.operations.receipts.map((r) => { const i = data.operations.invoices.find((x) => x.id === r.invoiceId); return { date: r.receivedAt, type: r.tdsAmount ? "Receipt + TDS" : "Receipt", ref: r.number, invoiceId: r.invoiceId, party: i ? partyName(i, data) : "", kind: i?.kind || "Client", debit: 0, credit: r.amount + r.tdsAmount }; }),
    ].filter((e) => (party === "All" || e.kind === party) && withinPeriod(e.date, period, now)).sort((a, b) => a.date.localeCompare(b.date));
    return base.reduce<Array<(typeof base)[number] & { balance: number }>>((acc, e) => {
      const prev = acc.length ? acc[acc.length - 1].balance : 0;
      acc.push({ ...e, balance: prev + e.debit - e.credit });
      return acc;
    }, []);
  }, [data, party, period, invs, now]);
  const scoped = invs.filter((i) => party === "All" || i.kind === party);
  const ages = aging(scoped, now);
  const byParty = Object.values(scoped.reduce<Record<string, { party: string; kind: string; invoiced: number; received: number; open: number; oldest: number }>>((acc, i) => {
    const k = `${i.kind}:${partyName(i, data)}`; const a = acc[k] ||= { party: partyName(i, data), kind: i.kind, invoiced: 0, received: 0, open: 0, oldest: 0 };
    a.invoiced += i.total; a.received += i.amountPaid; a.open += outstanding(i); if (outstanding(i) > 0) a.oldest = Math.max(a.oldest, daysOverdue(i, now)); return acc;
  }, {})).sort((a, b) => b.open - a.open);
  const totalOpen = ages.reduce((n, a) => n + a.amount, 0);
  const dso = (() => { const sales = scoped.filter((i) => Date.parse(i.issueDate) > +now - 90 * 86400000).reduce((n, i) => n + i.total, 0); return sales ? Math.round(totalOpen / (sales / 90)) : 0; })();
  return <div className="page-enter">
    <Heading title="Finance records" description="The complete ledger of invoices and receipts, receivables aging and party-wise balances.">
      <button className="btn secondary" onClick={() => downloadExcel("estateflow-ledger","ledger")}><ArrowDownToLine size={15} />Export Excel</button>
    </Heading>
    <div className="records-filters"><div className="segmented-choice">{["All", "Client", "Developer commission"].map((k) => <button key={k} className={party === k ? "active" : ""} onClick={() => setParty(k)}>{k === "All" ? "All parties" : k === "Client" ? "Clients" : "Developers"}</button>)}</div><label className="select-wrap"><select aria-label="Ledger period" value={period} onChange={(e) => setPeriod(e.target.value)}>{PERIODS.map((k) => <option key={k}>{k}</option>)}</select></label></div>
    <Kpis items={[
      { label: "Total receivable", value: inr(totalOpen), hint: `${scoped.filter((i) => outstanding(i) > 0).length} open invoices`, tint: "apricot", Icon: Wallet },
      { label: "Overdue", value: inr(ages.filter((a) => a.bucket !== "Not due").reduce((n, a) => n + a.amount, 0)), hint: "Past due date", tint: "lilac", Icon: AlertTriangle },
      { label: "DSO (90 days)", value: dso ? `${dso} days` : "—", hint: "Days sales outstanding", tint: "sky", Icon: Clock3 },
      { label: "Collection rate", value: `${scoped.reduce((n, i) => n + i.total, 0) ? Math.round(scoped.reduce((n, i) => n + i.amountPaid, 0) / scoped.reduce((n, i) => n + i.total, 0) * 100) : 0}%`, hint: "Received ÷ invoiced", tint: "mint", Icon: BookOpenCheck },
    ]} />
    <div className="records-grid">
      <section className="panel aging-panel"><div className="panel-head"><div><h2>Receivables aging</h2><p>Outstanding balances by days past due.</p></div></div><div className="aging-bars">{ages.map((a) => <div key={a.bucket} className={`aging-row ${a.bucket === "90+ days" ? "critical" : a.bucket === "Not due" ? "fresh" : ""}`}><span>{a.bucket}<small>{a.count} invoices</small></span><div><i style={{ width: `${totalOpen ? a.amount / totalOpen * 100 : 0}%` }} /></div><b>{inr(a.amount)}</b></div>)}</div></section>
      <section className="panel"><div className="panel-head"><div><h2>Party-wise outstanding</h2><p>Who owes what, oldest dues first.</p></div></div><div className="table-scroll"><table className="data-table finance-table compact"><thead><tr><th>Party</th><th className="num">Invoiced</th><th className="num">Received</th><th className="num">Outstanding</th><th>Oldest overdue</th></tr></thead><tbody>{byParty.map((p) => <tr key={p.kind + p.party}><td><b>{p.party}</b><small className="cell-sub">{p.kind}</small></td><td className="num">{inr(p.invoiced)}</td><td className="num">{inr(p.received)}</td><td className="num"><b>{inr(p.open)}</b></td><td>{p.oldest > 0 ? <span className="finance-status negative"><i />{p.oldest} days</span> : <span className="finance-status positive"><i />Current</span>}</td></tr>)}</tbody></table></div>{!byParty.length && <p className="empty-inline">No issued invoices yet.</p>}</section>
    </div>
    <section className="panel operations-table-panel"><div className="panel-head"><div><h2>General ledger</h2><p>Invoices debit the party; receipts and TDS credit it. Running balance for the selected filters.</p></div><span className="soft-badge">{entries.length} entries</span></div>
      <div className="table-scroll"><table className="data-table finance-table"><thead><tr><th>Date</th><th>Entry</th><th>Party</th><th className="num">Debit</th><th className="num">Credit</th><th className="num">Balance</th></tr></thead><tbody>{entries.slice().reverse().map((e, i) => <tr key={e.ref + i} className="clickable" onClick={() => docs.setView(e.invoiceId)}><td className="muted nowrap">{dateLabel(e.date)}</td><td><b>{e.ref}</b><small className="cell-sub">{e.type}</small></td><td>{e.party}<small className="cell-sub">{e.kind}</small></td><td className="num">{e.debit ? inr(e.debit) : ""}</td><td className="num credit">{e.credit ? inr(e.credit) : ""}</td><td className="num"><b>{inr(e.balance)}</b></td></tr>)}</tbody></table></div>
      {!entries.length && <div className="finance-empty"><span><BookOpenCheck size={25} /></span><h3>No ledger entries</h3><p>Issued invoices and receipts appear here automatically.</p></div>}
    </section>
    {docs.dialogs}
  </div>;
}
