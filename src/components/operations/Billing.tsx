"use client";
import { useState } from "react";
import {
  ArrowRight, ArrowUpRight, BadgeCheck, ChevronRight, FileSpreadsheet, FileText, IndianRupee, Plus, Printer, ReceiptText, Wallet,
} from "lucide-react";
import { dateLabel, money } from "@/lib/model";
import { QUOTATION_STATUSES } from "@/lib/operations-model";
import { buildQuotation } from "@/lib/quotation";
import { useCRM } from "../context";
import { Avatar, Modal, downloadExcel } from "../ui";
import { useQuotationPrint } from "../finance/PrintDocs";
import { Heading, SearchBox } from "../WorkPages";
export default function BillingPage() {
  const {data,act,busy,notify}=useCRM();const { print: qPrint } = useQuotationPrint(data, notify);const [q,setQ]=useState(""),[tab,setTab]=useState("All"),[newOpen,setNewOpen]=useState(false),[detail,setDetail]=useState<number|null>(null);
  const quotes=data.operations.quotations,items=data.operations.quotationItems;
  const rows=quotes.filter(quote=>{
    const c=data.clients.find(c=>c.id===quote.clientId);
    return (tab==="All"||quote.status===tab)&&`${quote.reference} ${c?.name} ${quote.invoiceNumber}`.toLowerCase().includes(q.toLowerCase());
  });
  const quote=data.operations.quotations.find(x=>x.id===detail),client=data.clients.find(c=>c.id===quote?.clientId),property=data.properties.find(p=>p.id===quote?.propertyId),lender=data.finance.lenders.find(l=>l.id===quote?.lenderId);
  const lines=quote?items.filter(i=>i.quotationId===quote.id):[];
  const draftValue=quotes.filter(x=>x.status==="Draft"||x.status==="Shared").reduce((n,x)=>n+x.grandTotal,0);
  const invoiced=quotes.filter(x=>x.status==="Invoiced").reduce((n,x)=>n+x.grandTotal,0);
  const printQuotation = () => {
    if (!quote) return;
    const win = window.open("", "_blank", "width=900,height=1000");
    if (!win) { notify("Allow pop-ups to print this quotation."); return; }
    const rows = lines.map((l, i) => `<tr><td>${i + 1}</td><td>${l.label}</td><td>${l.category}</td><td>${l.detail}</td><td class="r">${money(l.amount)}</td><td class="r">${l.gstBps ? `${l.gstBps / 100}%` : "—"}</td><td class="r">${money(Math.round(l.amount * l.gstBps / 10000))}</td></tr>`).join("");
    win.document.write(`<!doctype html><html><head><title>${quote.reference}</title><meta charset="utf-8"/><style>
      *{box-sizing:border-box}body{font:13px/1.55 -apple-system,Segoe UI,Roboto,Arial;color:#2f4632;margin:0;padding:34px}
      .doc{max-width:820px;margin:0 auto;border:1px solid #dfe6d8;border-radius:10px;padding:26px}
      header{display:flex;justify-content:space-between;gap:20px;padding-bottom:14px;border-bottom:1px solid #e6ecdf}
      h2{margin:0;font-size:19px;color:#3f6a45}h1{margin:0;font-size:22px;color:#2c5434}
      .muted{color:#8b9a82;font-size:11px}.r{text-align:right}
      .title{text-align:right}.title span{display:block;font-size:10px;letter-spacing:1.5px;color:#9aac8c;font-weight:700}
      table{width:100%;border-collapse:collapse;margin-top:16px;font-size:12px}
      th{text-align:left;background:#f2f7ec;border-bottom:1px solid #dfe7d5;padding:8px;font-size:10px;text-transform:uppercase;letter-spacing:.4px;color:#6f8a60}
      td{padding:9px 8px;border-bottom:1px solid #eef2e9}
      .totals{margin-top:14px;display:flex;flex-direction:column;align-items:flex-end;gap:6px;font-size:12px}
      .totals div{display:flex;justify-content:space-between;min-width:300px;gap:30px}
      .grand{font-weight:700;border-top:1px solid #dfe6d5;padding-top:6px;font-size:15px}
      .box{margin-top:14px;background:#f8faf4;border:1px solid #e6ecdf;border-radius:8px;padding:12px;font-size:11px;color:#6f8468;line-height:1.65}
      footer{margin-top:18px;padding-top:10px;border-top:1px dashed #dfe6d5;font-size:10px;color:#a0ac96}
      @media print{body{padding:0}.doc{border:0}}
    </style></head><body><div class="doc">
      <header><div><h1>${data.business.legalName || data.business.name}</h1><p class="muted">${data.business.address}${data.business.city ? `, ${data.business.city}` : ""}</p><p class="muted">${data.business.email} · ${data.business.phone}</p>${data.business.rera ? `<p class="muted">RERA: ${data.business.rera}</p>` : ""}</div>
      <div class="title"><span>PROPERTY COST SHEET</span><h2>${quote.reference}</h2><p class="muted">Issued ${dateLabel(quote.createdAt)} · Valid until ${quote.validUntil ? dateLabel(quote.validUntil) : "—"}</p><p class="muted">Status: ${quote.status}</p></div></header>
      <p><strong>Prepared for:</strong> ${client?.name || ""} ${client?.phone ? `· ${client.phone}` : ""} ${client?.email ? `· ${client.email}` : ""}</p>
      <p><strong>Property:</strong> ${property?.name || ""} ${property ? `· ${property.location}, ${property.city} · ${property.beds} BHK · ${property.area.toLocaleString()} sq ft` : ""} ${property?.reraNumber ? `· RERA ${property.reraNumber}` : ""}</p>
      <table><thead><tr><th>#</th><th>Component</th><th>Type</th><th>Basis</th><th class="r">Amount</th><th class="r">GST</th><th class="r">GST amount</th></tr></thead><tbody>${rows}</tbody></table>
      <div class="totals">
        <div><span>Property consideration</span><span>${money(quote.propertyValue)}</span></div>
        <div><span>Charges before GST</span><span>${money(quote.subtotal - quote.propertyValue)}</span></div>
        <div><span>GST on services</span><span>${money(quote.taxTotal)}</span></div>
        <div class="grand"><span>Total estimated cost</span><span>${money(quote.grandTotal)}</span></div>
        <div><span>Less expected loan</span><span>${money(quote.loanAmount)}</span></div>
        <div class="grand"><span>Estimated cash requirement</span><span>${money(quote.cashRequirement)}</span></div>
      </div>
      ${quote.note ? `<div class="box">${quote.note}</div>` : ""}
      <div class="box">Stamp duty, registration and surcharge are indicative estimates based on current rates and ready-reckoner values; actuals may differ. GST applies to service estimates only. This is a cost estimate, not an invoice or an offer of finance.</div>
      <footer>Generated by EstateFlow · ${new Date().toLocaleString("en-IN")}</footer>
    </div><script>window.onload=()=>window.print()</script></body></html>`);
    win.document.close();
  };
    return <div className="page-enter"><Heading title="Quotations" description="Property-linked cost sheets with statutory charges, fees and the client’s cash requirement — convert accepted quotes into invoices.">{data.permissions.exportData&&<button className="btn secondary" onClick={()=>downloadExcel("estateflow-quotations","quotations").then(()=>notify("Quotations exported to Excel"),(e)=>notify(e.message))}><FileSpreadsheet size={15}/>Export Excel</button>}{data.permissions.manageBilling&&<button className="btn primary" onClick={()=>setNewOpen(true)}><Plus size={16}/>New quotation</button>}</Heading>
    <div className="finance-kpis">{[
      {label:"Quotations",value:String(quotes.length),hint:"Across accessible clients",Icon:ReceiptText,tint:"mint"},
      {label:"Open estimate value",value:money(draftValue),hint:"Draft and shared quotes",Icon:FileSpreadsheet,tint:"lilac"},
      {label:"Invoiced value",value:money(invoiced),hint:"Accepted billing records",Icon:BadgeCheck,tint:"sky"},
      {label:"Avg. client cash need",value:money(quotes.length?quotes.reduce((n,x)=>n+x.cashRequirement,0)/quotes.length:0),hint:"After loan proceeds",Icon:Wallet,tint:"apricot"},
    ].map(({label,value,hint,Icon,tint})=><div className="panel finance-kpi" key={label}><span className={`stat-icon ${tint}`}><Icon size={18}/></span><div><small>{label}</small><b>{value}</b><span>{hint}</span></div></div>)}</div>
    <section className="panel operations-table-panel"><div className="tabs">{["All","Draft","Shared","Accepted","Invoiced"].map(t=><button key={t} className={tab===t?"active":""} onClick={()=>setTab(t)}>{t}<small>{t==="All"?quotes.length:quotes.filter(x=>x.status===t).length}</small></button>)}</div><div className="table-toolbar"><SearchBox value={q} onChange={setQ} placeholder="Search quotation, client, or invoice..."/><span className="operations-hint"><IndianRupee size={13}/>Estimates based on selected property and lender policy</span></div>
      <div className="table-scroll"><table className="data-table"><thead><tr><th>Quotation</th><th>Client</th><th>Property / lender</th><th>Estimate</th><th>Cash required</th><th>Status</th><th/></tr></thead><tbody>{rows.map(quote=>{const c=data.clients.find(c=>c.id===quote.clientId),p=data.properties.find(p=>p.id===quote.propertyId),l=data.finance.lenders.find(l=>l.id===quote.lenderId);return <tr key={quote.id} className="clickable" onClick={()=>setDetail(quote.id)}><td><div className="quote-ref-cell"><span className="notice-icon neutral"><FileText size={17}/></span><span><b>{quote.reference}</b><small>{dateLabel(quote.createdAt)}{quote.invoiceNumber?` · Invoice ${quote.invoiceNumber}`:""}</small></span></div></td><td><span className="owner-chip"><Avatar name={c?.name||"Client"} color={c?.color} size={23}/>{c?.name}</span></td><td><span className="requirement-cell"><b>{p?.name||"Property quotation"}</b><small>{l?.name||"No lender selected"}</small></span></td><td><b className="quote-amount">{money(quote.grandTotal)}</b><small className="quote-tax">incl. {money(quote.taxTotal)} GST</small></td><td>{money(quote.cashRequirement)}</td><td><span className={`finance-status ${["Accepted","Invoiced"].includes(quote.status)?"positive":["Expired","Cancelled"].includes(quote.status)?"negative":"warning"}`}><i/>{quote.status}</span></td><td><ChevronRight size={14} className="row-arrow"/></td></tr>;})}</tbody></table></div>{!rows.length&&<div className="finance-empty"><span><ReceiptText size={25}/></span><h3>No quotations in this view</h3><p>Create a property-linked cost sheet or choose another status.</p></div>}
    </section>
    {newOpen&&<NewQuotation onClose={()=>setNewOpen(false)}/>}
    {quote&&<Modal title={quote.reference} subtitle={`${client?.name||"Client"} · Issued ${dateLabel(quote.createdAt)}`} onClose={()=>setDetail(null)} wide className="quote-detail-modal"><div className="modal-body"><div className="quote-detail-top"><div><span className="small-eyebrow">ESTIMATED TOTAL EXPENSES</span><h2>{money(quote.grandTotal)}</h2><p>{property?.name||"Property quotation"} · {lender?.name||"No lender selected"}</p></div><span className="finance-status positive"><i/>{quote.status}</span></div><div className="quote-summary-grid"><span><small>Property / facility</small><b>{money(quote.propertyValue)}</b></span><span><small>Loan proceeds</small><b>{money(quote.loanAmount)}</b></span><span><small>Charges before GST</small><b>{money(quote.subtotal-quote.propertyValue)}</b></span><span><small>Estimated GST</small><b>{money(quote.taxTotal)}</b></span></div><div className="quote-lines"><div className="quote-lines-head"><span>Expense component</span><span>Basis</span><span>Amount</span></div>{lines.map(line=><div key={line.id}><span><b>{line.label}</b><small>{line.category}{line.gstBps?` · ${line.gstBps/100}% GST + ${money(Math.round(line.amount*line.gstBps/10000))}`:""}</small></span><span>{line.detail}</span><strong>{money(line.amount)}</strong></div>)}</div><div className="quote-total-row"><span>Estimated cash requirement after loan disbursement</span><b>{money(quote.cashRequirement)}</b></div><div className="quote-assumptions"><b>Estimation notes</b><p>{quote.note||"No additional advisor note."}</p><p>Stamp duty, registration and surcharge figures are indicative and depend on current rates, ready-reckoner value, and applicable concessions. GST appears on service estimates only. Verify with a qualified professional before issuing a formal invoice.</p></div></div><div className="modal-footer"><button className="btn secondary" onClick={() => qPrint(quote.id)}><Printer size={14}/>Print / save PDF</button>{data.permissions.manageBilling&&<select aria-label="Update quotation status" className="inline-select" value={quote.status} disabled={busy} onChange={e=>{act("quotation.status",{id:quote.id,status:e.target.value});setDetail(null);}}>{QUOTATION_STATUSES.filter(s=>s!=="Invoiced"||quote.status==="Invoiced").map(s=><option key={s}>{s}</option>)}</select>}{data.permissions.manageBilling&&["Shared","Accepted"].includes(quote.status)&&<button className="btn primary" disabled={busy} onClick={async()=>{const r=await act("invoice.fromQuotation",{quotationId:quote.id});if(r.ok)setDetail(null);}}><ReceiptText size={14}/>Convert to invoice</button>}<button className="btn secondary" onClick={()=>setDetail(null)}>Done</button></div></Modal>}
  </div>;
}
function NewQuotation({onClose}:{onClose:()=>void}) {
  const {data,act,busy}=useCRM();const [error,setError]=useState("");const [clientId,setClientId]=useState(""),[propertyId,setPropertyId]=useState(""),[lenderId,setLenderId]=useState(""),[vertical]=useState("Real estate");
  const property=data.properties.find(p=>p.id===Number(propertyId)),lender=data.finance.lenders.find(l=>l.id===Number(lenderId));
  const preview=buildQuotation({vertical:vertical as never,property,lender,state:"Maharashtra",loanAmount:property?property.price*.75:0});
  return <Modal title="Create a property quotation" subtitle="Expenses are calculated from the selected property, state, and lender norms." onClose={onClose} wide><form onSubmit={async e=>{e.preventDefault();setError("");const f=Object.fromEntries(new FormData(e.currentTarget));const r=await act("quotation.create",{...f,clientId:Number(f.clientId),propertyId:f.propertyId?Number(f.propertyId):null,lenderId:f.lenderId?Number(f.lenderId):null,loanAmount:Number(f.loanAmount||0),advisoryFeeBps:Number(f.advisoryFeeBps||50),includeBrokerage:f.includeBrokerage==="on"});if(r.ok)onClose();else setError(r.message||"Could not create the quotation.");}}><div className="modal-body form-body"><div className="form-grid"><label className="field">Client<select required name="clientId" value={clientId} onChange={e=>setClientId(e.target.value)}><option value="">Choose a client</option>{data.clients.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label><input type="hidden" name="vertical" value="Real estate"/><label className="field">Property<select name="propertyId" value={propertyId} onChange={e=>setPropertyId(e.target.value)}><option value="">Use financing intake value</option>{data.properties.map(p=><option key={p.id} value={p.id}>{p.name} · {money(p.price)}</option>)}</select></label><label className="field">Lender policy<select name="lenderId" value={lenderId} onChange={e=>setLenderId(e.target.value)}><option value="">No lender selected</option>{data.finance.lenders.filter(l=>l.active).map(l=><option key={l.id} value={l.id}>{l.name} · {(l.feeBps/100).toFixed(2)}% fee</option>)}</select></label><label className="field">Loan amount (₹ lakh)<input type="number" name="loanAmount" min="0" step="0.01" placeholder="Uses 75% of property value when blank" defaultValue={property?(property.price*.75/100000).toFixed(2):""}/></label><label className="field">State for stamp duty<select name="state"><option>Maharashtra</option><option>Karnataka</option></select></label><label className="field">Advisory fee (basis points)<input type="number" name="advisoryFeeBps" min="0" max="500" defaultValue="50"/></label></div><label className="checkbox-label"><input name="includeBrokerage" type="checkbox" defaultChecked/>Include 1% brokerage / facilitation estimate</label><label className="field">Advisor note<textarea name="note" rows={2} maxLength={2000} placeholder="Any assumptions or exclusions for this client..."/></label><div className="quotation-preview"><span><small>LIVE ESTIMATE</small><b>{money(preview.grandTotal)}</b></span><span><small>Charge lines</small><b>{preview.lines.length}</b></span><span><small>Est. GST</small><b>{money(preview.taxTotal)}</b></span><span><small>Cash needed</small><b>{money(preview.cashRequirement)}</b></span></div>{error&&<p className="form-error" role="alert">{error}</p>}</div><div className="modal-footer"><button type="button" className="btn secondary" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy}><Plus size={14}/>Create quotation</button></div></form></Modal>;
}
