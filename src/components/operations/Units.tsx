"use client";
import { useMemo, useState } from "react";
import { Building2, KeyRound, Plus, Trash2, Upload } from "lucide-react";
import { agreementState } from "@/lib/deal-rules";
import { money } from "@/lib/model";
import { useCRM } from "../context";
import { Heading } from "../WorkPages";

const COMM = ["Accrued", "Invoiced", "Received", "Not eligible"];
export default function UnitsPage() {
  const { data, act, busy } = useCRM();
  const units = data.operations.units;
  const props = data.properties;
  const [propertyId, setPropertyId] = useState<number>(props[0]?.id ?? 0);
  const [form, setForm] = useState({ unitNo: "", tower: "", floor: "", config: "", listPrice: "" });
  const [bulk, setBulk] = useState("");
  const [moving, setMoving] = useState<{ id: number; to: "Booked" | "Sold" | "Available" } | null>(null);
  const [buyer, setBuyer] = useState(""), [value, setValue] = useState(""), [reason, setReason] = useState("");
  const canCommission = data.permissions.manageCommission;
  const mine = useMemo(() => units.filter((u) => u.propertyId === propertyId), [units, propertyId]);
  const count = (s: string) => mine.filter((u) => u.status === s).length;
  const accrued = mine.filter((u) => ["Accrued", "Invoiced"].includes(u.commissionStatus)).reduce((n, u) => n + u.commissionAmount, 0);
  const prop = props.find((p) => p.id === propertyId);
  const agreement = data.operations.commissionAgreements.find((a) => a.developerId === prop?.developerId && a.status === "Active");
  const state = agreement ? agreementState({ status: agreement.status, effectiveFrom: agreement.effectiveFrom || "", validTo: agreement.validTo || "", renewalNoticeDays: 30 }) : null;
  const leadName = (id: number | null) => data.leads.find((l) => l.id === id)?.name || "—";
  const openLeads = data.leads.filter((l) => !["Deal closed", "Cancelled"].includes(l.stage));

  async function addBulk() {
    const lines = bulk.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const units = lines.map((l) => { const [unitNo, config, listPrice, tower, floor] = l.split(/[,\t]/).map((x) => x.trim()); return { unitNo, config, listPrice, tower, floor }; });
    const r = await act("unit.bulk", { propertyId, units });
    if (r.ok) setBulk("");
  }
  async function confirmMove() {
    if (!moving) return;
    const r = await act("unit.move", { id: moving.id, to: moving.to, buyerLeadId: buyer || undefined, agreementValue: value || undefined, reason });
    if (r.ok) { setMoving(null); setBuyer(""); setValue(""); setReason(""); }
  }
  return (
    <div className="page-enter">
      <Heading title="Unit inventory" description="Track every unit as Available, Booked or Sold, and see the commission each sale earns under your developer agreement." />
      {!props.length ? <div className="finance-empty"><span><Building2 size={25} /></span><h3>Add a project first</h3><p>Create a property in Property inventory, then add its units here.</p></div> : (
        <>
          <div className="rera-controls">
            <label className="select-wrap"><select aria-label="Project" value={propertyId} onChange={(e) => setPropertyId(Number(e.target.value))}>{props.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <span className="soft-badge green">{count("Available")} available</span><span className="soft-badge">{count("Booked")} booked</span><span className="soft-badge">{count("Sold")} sold</span>
            {canCommission && <span className="soft-badge">Commission {money(accrued)}</span>}
          </div>
          {canCommission && <p className="muted">{agreement ? `Agreement: ${(agreement.rateBps / 100).toFixed(2)}% of ${agreement.basis.toLowerCase()} · ${agreement.payoutTrigger} · ${state}` : "No active agreement for this developer — commission will not accrue until one is added in Developer partners."}</p>}
          <section className="panel operations-table-panel"><div className="table-scroll"><table className="data-table"><thead><tr><th>Unit</th><th>Config</th><th>Price</th><th>Status</th><th>Buyer</th>{canCommission && <th>Commission</th>}<th></th></tr></thead><tbody>
            {mine.map((u) => (
              <tr key={u.id}><td><b>{u.unitNo}</b><small>{[u.tower && `Tower ${u.tower}`, u.floor && `Floor ${u.floor}`].filter(Boolean).join(" · ")}</small></td><td>{u.config || "—"}</td><td>{u.listPrice ? money(u.listPrice) : "—"}</td>
                <td><span className={`finance-status ${u.status === "Available" ? "positive" : u.status === "Booked" ? "warning" : "neutral-status"}`}><i />{u.status}</span></td><td>{leadName(u.buyerLeadId)}</td>
                {canCommission && <td>{u.commissionAmount ? <><b>{money(u.commissionAmount)}</b><label className="select-wrap"><select aria-label={`Commission status for ${u.unitNo}`} value={u.commissionStatus} disabled={busy} onChange={(e) => e.target.value && act("unit.commission", { id: u.id, status: e.target.value })}><option value="">Not yet payable</option>{COMM.map((c) => <option key={c}>{c}</option>)}</select></label></> : "—"}</td>}
                <td className="nowrap">
                  {u.status === "Available" && <><button className="text-action" onClick={() => setMoving({ id: u.id, to: "Booked" })}><KeyRound size={12} />Book</button> <button className="icon-btn" aria-label={`Delete unit ${u.unitNo}`} disabled={busy} onClick={() => act("unit.delete", { id: u.id })}><Trash2 size={13} /></button></>}
                  {u.status === "Booked" && <><button className="text-action" onClick={() => { setValue(String(u.agreementValue || u.listPrice || "")); setMoving({ id: u.id, to: "Sold" }); }}>Mark sold</button> <button className="text-action" onClick={() => setMoving({ id: u.id, to: "Available" })}>Release</button></>}
                  {u.status === "Sold" && canCommission && <button className="text-action" onClick={() => setMoving({ id: u.id, to: "Booked" } as never)}>Reverse</button>}
                </td></tr>
            ))}
          </tbody></table></div>
          {!mine.length && <div className="finance-empty"><h3>No units yet</h3><p>Add units one by one below, or paste a list.</p></div>}</section>
          {moving && (
            <section className="panel rera-config" role="dialog" aria-label="Change unit status">
              <h3>{moving.to === "Booked" ? "Book unit" : moving.to === "Sold" ? "Mark unit sold" : "Release unit"}</h3>
              {moving.to === "Booked" && <label className="select-wrap"><select aria-label="Buyer lead" value={buyer} onChange={(e) => setBuyer(e.target.value)}><option value="">Choose buyer…</option>{openLeads.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>}
              {moving.to !== "Available" && <input className="field-input" inputMode="numeric" placeholder="Agreement value (₹)" value={value} onChange={(e) => setValue(e.target.value.replace(/\D/g, ""))} />}
              {moving.to === "Available" && <input className="field-input" placeholder="Reason for release" value={reason} onChange={(e) => setReason(e.target.value)} />}
              <div className="rera-controls"><button className="btn primary" disabled={busy || (moving.to === "Booked" && !buyer)} onClick={confirmMove}>Confirm</button><button className="btn secondary" onClick={() => setMoving(null)}>Cancel</button></div>
            </section>
          )}
          {data.permissions.manageInventory && (
            <div className="rera-config-grid">
              <section className="panel rera-config"><h3>Add a unit</h3>
                <div className="rera-controls">{(["unitNo", "tower", "floor", "config", "listPrice"] as const).map((k) => <input key={k} className="field-input" aria-label={k} placeholder={{ unitNo: "Unit no *", tower: "Tower", floor: "Floor", config: "e.g. 2 BHK", listPrice: "Price ₹" }[k]} value={form[k]} onChange={(e) => setForm({ ...form, [k]: k === "listPrice" ? e.target.value.replace(/\D/g, "") : e.target.value })} />)}</div>
                <button className="btn primary" disabled={busy || !form.unitNo.trim()} onClick={async () => { const r = await act("unit.create", { propertyId, ...form }); if (r.ok) setForm({ unitNo: "", tower: "", floor: "", config: "", listPrice: "" }); }}><Plus size={14} />Add unit</button></section>
              <section className="panel rera-config"><h3>Paste many units</h3><p className="muted">One per line: unit no, config, price, tower, floor. Duplicates and bad rows are skipped and counted.</p>
                <textarea className="field-input" rows={5} value={bulk} onChange={(e) => setBulk(e.target.value)} placeholder={"A-101, 2 BHK, 8500000, A, 1\nA-102, 2 BHK, 8600000, A, 1"} />
                <button className="btn secondary" disabled={busy || !bulk.trim()} onClick={addBulk}><Upload size={14} />Add units</button></section>
            </div>
          )}
        </>
      )}
    </div>
  );
}
