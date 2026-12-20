"use client";
import { useMemo, useState } from "react";
import { FileSpreadsheet, ArrowUpRight, BadgeCheck, Building2, CalendarRange, FilePenLine, FileSignature, Handshake, HandCoins, Landmark, Link2, Mail, MapPin, Pause, Phone, Play, Plus, Receipt, Search, ShieldCheck, Trash2, Wallet } from "lucide-react";
import { useCRM } from "../context";
import { Modal, downloadExcel } from "../ui";
import { Heading } from "../WorkPages";
import { dateLabel, money } from "@/lib/model";
import { AGREEMENT_BASES, PAYOUT_TRIGGERS } from "@/lib/operations-model";
import { developerLedger, inr, type Agreement, type Developer } from "@/lib/finance-model";
import { CommissionInvoiceDialog, InvoiceStatus, InvoiceView } from "../finance/FinanceDocs";

const toneFor = (s: string) => s === "Received" ? "positive" : s === "Invoiced" ? "warning" : s === "Accrued" ? "neutral-status" : "negative";
export default function DeveloperPartners() {
  const { data } = useCRM();
  const [q, setQ] = useState(""), [open, setOpen] = useState<number | null>(null), [editDev, setEditDev] = useState<number | "new" | null>(null);
  const input = { quotations: data.operations.quotations, properties: data.properties, agreements: data.operations.commissionAgreements, invoices: data.operations.invoices, receipts: data.operations.receipts };
  const rows = data.operations.developers.map((d) => ({ dev: d, led: developerLedger(d.id, input), terms: data.operations.commissionAgreements.filter((a) => a.developerId === d.id && a.status === "Active") })).filter((r) => `${r.dev.name} ${r.dev.legalName} ${r.dev.city}`.toLowerCase().includes(q.toLowerCase()));
  const totals = rows.reduce((t, r) => ({ sale: t.sale + r.led.saleValue, accrued: t.accrued + r.led.accrued, received: t.received + r.led.received, outstanding: t.outstanding + r.led.outstanding + r.led.uninvoiced }), { sale: 0, accrued: 0, received: 0, outstanding: 0 });
  const canEdit = data.permissions.managePartnerProfile || data.permissions.manageCommission || data.permissions.manageInventory;
  return <div className="page-enter">
    <Heading title="Developer partners" description="The developers whose inventory we sell — agreement terms, commission rates, projects and earnings in one place.">
      {data.permissions.exportData && <button className="btn secondary" onClick={() => downloadExcel("estateflow-developer-partners", "developers").then(() => undefined, (e) => console.error(e))}><FileSpreadsheet size={15} />Export Excel</button>}
      {data.permissions.exportData && <button className="btn secondary" onClick={() => downloadExcel("estateflow-agreements", "agreements")}><FileSignature size={15} />Agreements</button>}
      {data.permissions.exportData && <button className="btn secondary" onClick={() => downloadExcel("estateflow-commission", "commission")}><HandCoins size={15} />Commission</button>}
      {canEdit && <button className="btn primary" onClick={() => setEditDev("new")}><Plus size={16} />Add developer partner</button>}
    </Heading>
    <section className="partner-hero dev-hero"><span className="partner-monogram"><Handshake size={26} /></span><div><span className="finance-eyebrow"><i />DEVELOPER PARTNERSHIPS</span><h2>Sell their inventory. Earn on agreed terms.</h2><p>Each partner has commission terms by project, a basis (agreement value or basic price), a payout trigger and payment terms. Accepted sales accrue commission automatically and can be invoiced in a click.</p></div></section>
    <div className="finance-kpis">{[
      { label: "Developer partners", value: String(rows.length), hint: `${rows.reduce((n, r) => n + r.terms.length, 0)} active agreements`, tint: "mint", Icon: Handshake },
      { label: "Inventory sold", value: money(totals.sale), hint: "Sale value of accepted bookings", tint: "sky", Icon: Building2 },
      { label: "Commission earned", value: inr(totals.accrued), hint: "Incl. GST at agreed rates", tint: "lilac", Icon: HandCoins },
      { label: "Yet to collect", value: inr(totals.outstanding), hint: `${inr(totals.received)} received so far`, tint: "apricot", Icon: Wallet },
    ].map(({ label, value, hint, tint, Icon }) => <div className="panel finance-kpi" key={label}><span className={`stat-icon ${tint}`}><Icon size={18} /></span><div><small>{label}</small><b>{value}</b><span>{hint}</span></div></div>)}</div>
    <label className="search-box partner-search"><Search size={15} /><input aria-label="Search developers" placeholder="Search developer partners..." value={q} onChange={(e) => setQ(e.target.value)} /></label>
    <div className="developer-grid">{rows.map(({ dev, led, terms }) => <button key={dev.id} className={`panel developer-card ${dev.active ? "" : "inactive"}`} onClick={() => setOpen(dev.id)}>
      <div className="developer-card-head"><span className={`lender-mark ${dev.color}`}>{dev.name.split(" ").slice(0, 2).map((s) => s[0]).join("")}</span><span><b>{dev.name}</b><small>{dev.legalName || "Legal name not set"}</small></span><ArrowUpRight size={15} /></div>
      <div className="developer-terms">{terms.length ? terms.map((t) => <span key={t.id}><b>{(t.rateBps / 100).toFixed(2)}%</b>{t.developerProject || "All projects"}</span>) : <span className="no-terms">No active agreement</span>}</div>
      <div className="developer-stats"><span><small>Projects</small><b>{led.projects}</b></span><span><small>Units sold</small><b>{led.soldUnits}/{led.units}</b></span><span><small>Sell-through</small><b>{led.sellThrough}%</b></span></div>
      <div className="developer-money"><span><small>Earned</small><b>{inr(led.accrued)}</b></span><span><small>Received</small><b>{inr(led.received)}</b></span><span><small>Outstanding</small><b className={led.outstanding + led.uninvoiced ? "warn" : ""}>{inr(led.outstanding + led.uninvoiced)}</b></span></div>
      <div className="developer-progress"><i style={{ width: `${led.accrued ? Math.min(100, led.received / led.accrued * 100) : 0}%` }} /></div>
    </button>)}</div>
    {!rows.length && <div className="panel finance-empty"><span><Handshake size={25} /></span><h3>No developer partners yet</h3><p>Add the developers whose projects you sell, then define commission terms.</p></div>}
    {open !== null && <PartnerDetail id={open} onClose={() => setOpen(null)} onEdit={() => { setEditDev(open); setOpen(null); }} />}
    {editDev !== null && <DeveloperEditor developer={editDev === "new" ? undefined : data.operations.developers.find((d) => d.id === editDev)} onClose={() => setEditDev(null)} />}
  </div>;
}

function PartnerDetail({ id, onClose, onEdit }: { id: number; onClose: () => void; onEdit: () => void }) {
  const { data, act, busy } = useCRM();
  const [tab, setTab] = useState("Agreement terms"), [agreement, setAgreement] = useState<number | "new" | null>(null), [invoice, setInvoice] = useState(false), [viewInv, setViewInv] = useState<number | null>(null), [link, setLink] = useState(""), [confirmDeleteDev, setConfirmDeleteDev] = useState(false), [confirmDeleteAgreement, setConfirmDeleteAgreement] = useState<number | null>(null);
  const dev = data.operations.developers.find((d) => d.id === id);
  const led = useMemo(
    () =>
      developerLedger(id, {
        quotations: data.operations.quotations,
        properties: data.properties,
        agreements: data.operations.commissionAgreements,
        invoices: data.operations.invoices,
        receipts: data.operations.receipts,
      }),
    [data.operations.quotations, data.properties, data.operations.commissionAgreements, data.operations.invoices, data.operations.receipts, id],
  );
  if (!dev) return null;
  if (agreement !== null) return <AgreementEditor developer={dev} agreement={agreement === "new" ? undefined : data.operations.commissionAgreements.find((a) => a.id === agreement)} onClose={() => setAgreement(null)} />;
  if (invoice) return <CommissionInvoiceDialog developerId={id} onClose={() => setInvoice(false)} />;
  if (viewInv !== null) return <InvoiceView id={viewInv} onClose={() => setViewInv(null)} onEdit={() => setViewInv(null)} onReceipt={() => setViewInv(null)} />;
  const agreements = data.operations.commissionAgreements.filter((a) => a.developerId === id).sort((a, b) => Number(b.status === "Active") - Number(a.status === "Active"));
  const props = data.properties.filter((p) => p.developerId === id);
  const unlinked = data.properties.filter((p) => !p.developerId);
  return <Modal title={dev.name} subtitle={`${dev.legalName || "Developer partner"} · partner since ${dev.partnerSince ? dateLabel(dev.partnerSince) : "—"}`} onClose={onClose} wide className="partner-detail-modal">
    <div className="partner-detail-top">
      <div className="partner-contact">{dev.contactName && <span><BadgeCheck size={13} />{dev.contactName}</span>}{dev.phone && <a href={`tel:${dev.phone}`}><Phone size={13} />{dev.phone}</a>}{(dev.billingEmail || dev.email) && <a href={`mailto:${dev.billingEmail || dev.email}`}><Mail size={13} />{dev.billingEmail || dev.email}</a>}{dev.address && <span><MapPin size={13} />{dev.address}</span>}</div>
      <div className="partner-ids"><span>GSTIN <b>{dev.gstin || "—"}</b></span><span>PAN <b>{dev.pan || "—"}</b></span><span>RERA <b>{dev.reraNumbers || "—"}</b></span></div>
    </div>
    <div className="loan-case-summary partner-summary"><span><small>Units sold</small><b>{led.soldUnits} of {led.units}</b></span><span><small>Sale value</small><b>{money(led.saleValue)}</b></span><span><small>Commission earned</small><b>{inr(led.accrued)}</b></span><span><small>Received</small><b className="text-green">{inr(led.received)}</b></span><span><small>Invoiced, unpaid</small><b>{inr(led.outstanding)}</b></span><span><small>Not yet invoiced</small><b>{inr(led.uninvoiced)}</b></span></div>
    <div className="tabs finance-case-tabs">{["Agreement terms", "Commission ledger", "Projects & inventory", "Profile"].map((t) => <button key={t} className={tab === t ? "active" : ""} onClick={() => setTab(t)}>{t}{t === "Agreement terms" && <small>{agreements.filter((a) => a.status === "Active").length}</small>}{t === "Commission ledger" && <small>{led.lines.length}</small>}</button>)}</div>
    <div className="finance-case-body">
      {tab === "Agreement terms" && <>
        <div className="case-document-actions"><p><FileSignature size={13} />Project-specific terms override developer-wide terms for that project. Only one active agreement may cover a scope and date range.</p>{data.permissions.manageCommission && <button className="btn primary mini-btn" onClick={() => setAgreement("new")}><Plus size={12} />New agreement</button>}</div>
        <div className="agreement-cards">{agreements.map((a) => <div key={a.id} className={`agreement-card ${a.status === "Active" ? "" : "paused"}`}>
          <div className="agreement-card-head"><span className="agreement-rate-big">{(a.rateBps / 100).toFixed(2)}%<small>of {a.basis.toLowerCase()}</small></span><span><b>{a.developerProject || "All projects"}</b><small><CalendarRange size={11} />{dateLabel(a.effectiveFrom)} – {a.validTo ? dateLabel(a.validTo) : "open-ended"}</small></span><span className={`finance-status ${a.status === "Active" ? "positive" : "warning"}`}><i />{a.status}</span></div>
          <div className="agreement-facts"><span><small>Payable</small><b>{a.payoutTrigger}</b></span><span><small>Payment terms</small><b>{a.paymentTermsDays} days</b></span><span><small>GST</small><b>{a.gstBps / 100}%</b></span></div>
          {a.terms && <p className="agreement-terms-text">{a.terms}</p>}
          {data.permissions.manageCommission && <div className="agreement-actions"><button className="btn secondary mini-btn" onClick={() => setAgreement(a.id)}><FilePenLine size={12} />Edit terms</button><button className="btn secondary mini-btn" disabled={busy} onClick={() => act("agreement.status", { id: a.id, status: a.status === "Active" ? "Paused" : "Active" })}>{a.status === "Active" ? <><Pause size={12} />Pause</> : <><Play size={12} />Activate</>}</button><button className="btn secondary mini-btn danger-text" disabled={busy} onClick={() => setConfirmDeleteAgreement(a.id)}><Trash2 size={12} />Delete</button></div>}
          {confirmDeleteAgreement === a.id && (
            <div className="confirm-box">
              <b>Delete this commission agreement?</b>
              <p>This permanently removes the agreement terms for {a.developerProject || "all projects"}.</p>
              <button
                className="btn danger mini-btn"
                disabled={busy}
                onClick={async () => {
                  const r = await act("agreement.delete", { id: a.id });
                  if (r.ok) setConfirmDeleteAgreement(null);
                }}
              >
                Confirm delete
              </button>
              <button className="text-action" onClick={() => setConfirmDeleteAgreement(null)}>
                Keep agreement
              </button>
            </div>
          )}
        </div>)}</div>
        {!agreements.length && <p className="empty-inline">No agreement yet. Add the commission terms you have agreed with {dev.name}.</p>}
      </>}
      {tab === "Commission ledger" && <>
        <div className="case-document-actions"><p><HandCoins size={13} />Accepted sales of this developer’s inventory, valued at the agreed terms in force on the booking date.</p>{data.permissions.manageBilling && data.permissions.viewAllClients && <button className="btn primary mini-btn" disabled={!led.lines.some((l) => l.status === "Accrued")} onClick={() => setInvoice(true)}><Receipt size={12} />Raise commission invoice</button>}</div>
        <div className="table-scroll"><table className="data-table finance-table compact"><thead><tr><th>Booking</th><th>Project / unit</th><th className="num">Sale value</th><th className="num">Rate</th><th className="num">Commission + GST</th><th>Status</th></tr></thead><tbody>{led.lines.map((l) => { const c = data.clients.find((x) => x.id === l.quote.clientId); return <tr key={l.quote.id}><td><b>{l.quote.reference}</b><small className="cell-sub">{c?.name}</small></td><td>{l.property.projectName || l.property.name}<small className="cell-sub">{l.property.phase || l.property.location}</small></td><td className="num">{inr(l.saleValue)}</td><td className="num">{l.agreement ? `${(l.rateBps / 100).toFixed(2)}%` : "—"}</td><td className="num"><b>{inr(l.total)}</b></td><td>{l.invoiceId ? <button className={`finance-status ${toneFor(l.status)} as-link`} onClick={() => setViewInv(l.invoiceId!)}><i />{l.status}</button> : <span className={`finance-status ${toneFor(l.status)}`}><i />{l.status === "Not eligible" ? "No agreement" : l.status}</span>}</td></tr>; })}</tbody></table></div>
        {!led.lines.length && <p className="empty-inline">No accepted sales yet. Commission accrues automatically once a quotation for this developer’s inventory is marked Accepted or Invoiced — open Quotations to convert one.</p>}
        {led.invoices.length > 0 && <><h4 className="sub-heading">Commission invoices</h4>{led.invoices.map((i) => <button key={i.id} className="case-application-row" onClick={() => setViewInv(i.id)}><span className="notice-icon mint"><Landmark size={15} /></span><span><b>{i.number}</b><small>{dateLabel(i.issueDate)} · {inr(i.total)} · received {inr(i.amountPaid)}</small></span><InvoiceStatus inv={i} /><ArrowUpRight size={14} /></button>)}</>}
      </>}
      {tab === "Projects & inventory" && <>
        <div className="table-scroll"><table className="data-table finance-table compact"><thead><tr><th>Project / unit</th><th>Phase & RERA</th><th>Location</th><th className="num">Price</th><th>Status</th>{(data.permissions.managePartnerProfile || data.permissions.manageInventory) && <th />}</tr></thead><tbody>{props.map((p) => { const sold = led.lines.some((l) => l.property.id === p.id); return <tr key={p.id}><td><b>{p.projectName || p.name}</b><small className="cell-sub">{p.type} · {p.beds} BHK · {p.area.toLocaleString()} sq ft</small></td><td>{p.phase || "—"}<small className="cell-sub">{p.reraNumber || "RERA not set"}</small></td><td>{p.location}</td><td className="num">{money(p.price)}</td><td><span className={`finance-status ${sold ? "positive" : p.available ? "neutral-status" : "warning"}`}><i />{sold ? "Sold" : p.available ? "Available" : "On hold"}</span></td>{(data.permissions.managePartnerProfile || data.permissions.manageInventory) && <td><button className="text-action" disabled={busy} onClick={() => act("property.link", { propertyId: p.id, developerId: null, projectName: p.projectName, phase: p.phase, reraNumber: p.reraNumber })}>Unlink</button></td>}</tr>; })}</tbody></table></div>
        {!props.length && <p className="empty-inline">No inventory linked to this developer yet.</p>}
        {(data.permissions.managePartnerProfile || data.permissions.manageInventory) && unlinked.length > 0 && <div className="link-inventory"><Link2 size={14} /><select aria-label="Inventory to link" value={link} onChange={(e) => setLink(e.target.value)}><option value="">Link unassigned inventory…</option>{unlinked.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.location} · {money(p.price)}</option>)}</select><button className="btn secondary mini-btn" disabled={!link || busy} onClick={async () => { const p = unlinked.find((x) => x.id === Number(link)); const r = await act("property.link", { propertyId: Number(link), developerId: id, projectName: p?.projectName || p?.name }); if (r.ok) setLink(""); }}>Link</button></div>}
      </>}
      {tab === "Profile" && <div className="partner-profile-grid">{[["Developer", dev.name], ["Legal entity", dev.legalName], ["GSTIN", dev.gstin], ["PAN", dev.pan], ["RERA registrations", dev.reraNumbers], ["Contact person", dev.contactName], ["Phone", dev.phone], ["Email", dev.email], ["Billing email", dev.billingEmail], ["Website", dev.website], ["City", dev.city], ["Registered address", dev.address], ["Internal notes", dev.notes]].map(([k, v]) => <div key={k}><small>{k}</small><b>{v || "—"}</b></div>)}</div>}
    </div>
    {confirmDeleteDev && (
      <div className="confirm-box" style={{ margin: "0 22px 14px" }}>
        <b>Delete developer partner {dev.name}?</b>
        <p>This removes the developer partner and its unlinked agreements. Partners with linked inventory or active commission invoices cannot be deleted.</p>
        <button
          className="btn danger mini-btn"
          disabled={busy}
          onClick={async () => {
            const r = await act("developer.delete", { id: dev.id });
            if (r.ok) onClose();
          }}
        >
          Confirm delete
        </button>
        <button className="text-action" onClick={() => setConfirmDeleteDev(false)}>
          Keep partner
        </button>
      </div>
    )}
    <div className="modal-footer"><button className="btn secondary" onClick={onClose}>Close</button>{(data.permissions.managePartnerProfile || data.permissions.manageCommission || data.permissions.manageInventory) && <><button className="btn secondary danger-text" disabled={busy} onClick={() => setConfirmDeleteDev(true)}><Trash2 size={14} />Delete partner</button><button className="btn primary" onClick={onEdit}><FilePenLine size={14} />Edit profile</button></>}</div>
  </Modal>;
}

function DeveloperEditor({ developer, onClose }: { developer?: Developer; onClose: () => void }) {
  const { data, act, busy } = useCRM();
  const [error, setError] = useState("");
  const [rate, setRate] = useState("2.00");
  const [withTerms, setWithTerms] = useState(!developer);
  const d = developer;
  const f = (name: keyof Developer, label: string, opts: { required?: boolean; type?: string; max?: number; placeholder?: string } = {}) => <label className="field" key={name}>{label}<input name={name} type={opts.type || "text"} required={opts.required} maxLength={opts.max || 200} defaultValue={String(d?.[name] ?? "")} placeholder={opts.placeholder} /></label>;
  const projects = [...new Set(data.properties.filter((p) => p.developerId === developer?.id).map((p) => p.projectName || p.name))];
  const sample = 10000000 * Number(rate || 0) / 100;
  return <Modal title={d ? `Edit ${d.name}` : "Add developer partner"} subtitle="Company identity, billing details and the commission terms you have agreed." onClose={onClose} wide>
    <form onSubmit={async (e) => {
      e.preventDefault(); setError("");
      const v = Object.fromEntries(new FormData(e.currentTarget));
      const dev = await act("developer.save", { ...v, id: d?.id, active: v.active === "on" });
      if (!dev.ok) { setError(dev.message || "Could not save the developer."); return; }
      if (withTerms) {
        const ag = await act("agreement.save", { ...v, developerId: dev.id, rateBps: Math.round(Number(rate) * 100), gstBps: Math.round(Number(v.gstPercent || 18) * 100), paymentTermsDays: Number(v.paymentTermsDays || 30) });
        if (!ag.ok) { setError(ag.message || "Developer saved, but the agreement could not be saved."); return; }
      }
      onClose();
    }}>
      <div className="modal-body form-body"><fieldset disabled={busy}>
        <div className="finance-form-section"><span>01</span><div><h3>Developer identity</h3><p>Company details used on commission invoices.</p></div></div>
        <div className="form-grid">{f("name", "Developer / brand name", { required: true, max: 120 })}{f("legalName", "Legal entity name", { max: 150 })}{f("gstin", "GSTIN", { max: 15, placeholder: "27AAAAA0000A1Z5" })}{f("pan", "PAN", { max: 10, placeholder: "AAAAA0000A" })}{f("reraNumbers", "RERA registration numbers", { max: 300 })}{f("city", "City", { max: 100 })}{f("contactName", "Contact person", { max: 100 })}{f("phone", "Phone", { max: 30 })}{f("email", "Contact email", { type: "email" })}{f("billingEmail", "Billing / accounts email", { type: "email" })}{f("website", "Website")}</div>
        {f("address", "Registered / billing address", { max: 400 })}
        <label className="field">Internal notes<textarea name="notes" rows={2} maxLength={1500} defaultValue={d?.notes} /></label>
        <label className="checkbox-label"><input type="checkbox" name="active" defaultChecked={d?.active ?? true} />Active partner</label>

        <div className="finance-form-section"><span>02</span><div><h3>Agreed commission on sales</h3><p>The rate applied to every unit of this developer’s inventory you sell.</p></div></div>
        <label className="checkbox-label terms-toggle"><input type="checkbox" checked={withTerms} onChange={(e) => setWithTerms(e.target.checked)} /><span>Set commission terms now{d ? " (adds another agreement)" : ""}</span></label>
        {withTerms && <>
          <div className="form-grid">
            <label className="field">Project scope<select name="developerProject" defaultValue="">{projects.length ? <>
              <option value="">All projects (developer-wide)</option>{projects.map((p) => <option key={p}>{p}</option>)}</>
              : <><option value="">All projects (developer-wide)</option><option value="Project-specific…">Project-specific (add after linking inventory)</option></>}</select><small>Link inventory first to pick a single project.</small></label>
            <label className="field">Commission rate (%)<input type="number" step="0.01" min="0.01" max="20" required value={rate} onChange={(e) => setRate(e.target.value)} /></label>
            <label className="field">Commission basis<select name="basis">{AGREEMENT_BASES.map((b) => <option key={b}>{b}</option>)}</select></label>
            <label className="field">Payable when<select name="payoutTrigger">{PAYOUT_TRIGGERS.map((b) => <option key={b}>{b}</option>)}</select></label>
            <label className="field">Payment terms (days)<input type="number" name="paymentTermsDays" min="0" max="180" defaultValue={30} /></label>
            <label className="field">GST on commission (%)<input type="number" name="gstPercent" step="0.01" min="0" max="28" defaultValue={18} /></label>
            <label className="field">Valid from<input type="date" name="effectiveFrom" required defaultValue={new Date().toISOString().slice(0, 10)} /></label>
            <label className="field">Valid until <small>Optional</small><input type="date" name="validTo" /></label>
          </div>
          <label className="field">Agreement terms<textarea name="terms" rows={3} maxLength={3000} placeholder="Commission slabs, exclusions, clawback on cancellation, documents required with the invoice..." /></label>
          <div className="form-tip"><HandCoins size={15} />Example: a ₹1 Cr sale earns {inr(sample)} commission + {inr(sample * 0.18)} GST at these terms. Add more agreements later for project-specific rates.</div>
        </>}
      </fieldset>{error && <p className="form-error" role="alert">{error}</p>}</div>
      <div className="modal-footer"><button type="button" className="btn secondary" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy}><FileSignature size={14} />{d ? "Save developer" : "Add developer & terms"}</button></div>
    </form>
  </Modal>;
}
function AgreementEditor({ developer, agreement, onClose }: { developer: Developer; agreement?: Agreement; onClose: () => void }) {
  const { data, act, busy } = useCRM();
  const [error, setError] = useState(""), [rate, setRate] = useState(agreement ? (agreement.rateBps / 100).toFixed(2) : "2.00");
  const [scope, setScope] = useState(agreement?.developerProject || "");
  const projects = [...new Set(data.properties.filter((p) => p.developerId === developer.id).map((p) => p.projectName || p.name))];
  const clash = !agreement && data.operations.commissionAgreements.find((a) => a.status === "Active" && a.developerId === developer.id && a.developerProject === scope);
  const sample = 10000000 * Number(rate || 0) / 100;
  return <Modal title={agreement ? "Edit agreement terms" : `New agreement with ${developer.name}`} subtitle="These terms decide the commission earned on every unit of this developer’s inventory you sell." onClose={onClose} wide>
    <form onSubmit={async (e) => { e.preventDefault(); setError(""); const v = Object.fromEntries(new FormData(e.currentTarget)); const r = await act("agreement.save", { ...v, id: agreement?.id, developerId: developer.id, supersede: v.supersede === "on", rateBps: Math.round(Number(rate) * 100), gstBps: Math.round(Number(v.gstPercent || 18) * 100), paymentTermsDays: Number(v.paymentTermsDays || 0) }); if (r.ok) onClose(); else setError(r.message || "Could not save the agreement."); }}>
      <div className="modal-body form-body"><fieldset disabled={busy}>
        <div className="form-grid">
          <label className="field">Project scope<select name="developerProject" value={scope} onChange={(e) => setScope(e.target.value)}><option value="">All projects (developer-wide)</option>{projects.map((p) => <option key={p}>{p}</option>)}</select></label>
          <label className="field">Commission rate (%)<input type="number" step="0.01" min="0.01" max="20" required value={rate} onChange={(e) => setRate(e.target.value)} /></label>
          <label className="field">Commission basis<select name="basis" defaultValue={agreement?.basis || "Agreement value"}>{AGREEMENT_BASES.map((b) => <option key={b}>{b}</option>)}</select></label>
          <label className="field">Payable when<select name="payoutTrigger" defaultValue={agreement?.payoutTrigger || "On agreement registration"}>{PAYOUT_TRIGGERS.map((b) => <option key={b}>{b}</option>)}</select></label>
          <label className="field">Payment terms (days)<input type="number" name="paymentTermsDays" min="0" max="180" defaultValue={agreement?.paymentTermsDays ?? 30} /></label>
          <label className="field">GST on commission (%)<input type="number" name="gstPercent" step="0.01" min="0" max="28" defaultValue={agreement ? agreement.gstBps / 100 : 18} /></label>
          <label className="field">Valid from<input type="date" name="effectiveFrom" required defaultValue={(agreement?.effectiveFrom || new Date().toISOString()).slice(0, 10)} /></label>
          <label className="field">Valid until <small>Optional</small><input type="date" name="validTo" defaultValue={agreement?.validTo?.slice(0, 10) || ""} /></label>
          <label className="field">Status<select name="status" defaultValue={agreement?.status || "Active"}><option>Active</option><option>Paused</option></select></label>
        </div>
        <label className="field">Agreement terms<textarea name="terms" rows={4} maxLength={3000} defaultValue={agreement?.terms} placeholder="Commission slabs, exclusions, cancellation clawback, documents required with the invoice..." /></label>
        {clash && (
          <div className="form-tip warn">
            <ShieldCheck size={15} />
            <span><b>An active {clash.rateBps / 100}% agreement already covers {scope || "all projects"} for these dates.</b> Tick the option below to replace it — the old agreement is paused and kept for history, so earlier bookings stay valued at the rate that applied when they were sold.</span>
          </div>
        )}
        {clash && <label className="checkbox-label"><input type="checkbox" name="supersede" defaultChecked /><span>Replace the existing {(clash.rateBps / 100).toFixed(2)}% agreement (it will be paused, not deleted)</span></label>}
        <div className="form-tip"><HandCoins size={15} />Example: a ₹1 Cr sale earns {inr(sample)} commission + {inr(sample * 0.18)} GST at these terms.</div>
      </fieldset>{error && <p className="form-error" role="alert">{error}</p>}</div>
      <div className="modal-footer"><button type="button" className="btn secondary" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy}><FileSignature size={14} />Save agreement</button></div>
    </form>
  </Modal>;
}
