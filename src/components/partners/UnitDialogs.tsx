"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  KeyRound,
  Layers3,
  Lock,
  PauseCircle,
  Plus,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Upload,
} from "lucide-react";
import { useCRM } from "../context";
import { Modal } from "../ui";
import { dateLabel, money } from "@/lib/model";
import { UNIT_COLLECTION_MILESTONES } from "@/lib/operations-model";
import { inr } from "@/lib/finance-model";
import type { UnitView } from "@/lib/units-model";

export function effectiveUnitPrice(u: Pick<UnitView, "listPrice" | "basePrice" | "floorRise" | "plcAmount" | "otherCharges">) {
  const breakdown = (u.basePrice || 0) + (u.floorRise || 0) + (u.plcAmount || 0) + (u.otherCharges || 0);
  return u.listPrice > 0 ? u.listPrice : breakdown;
}

export function unitStatusTone(status: UnitView["status"]) {
  if (status === "Available") return "positive";
  if (status === "Booked") return "warning";
  if (status === "Sold") return "neutral-status";
  return "neutral-status";
}

export function UnitActionModal({
  unit,
  onClose,
}: {
  unit: UnitView;
  onClose: () => void;
}) {
  const { data, act, busy } = useCRM();
  const canManageInventory = data.permissions.manageInventory;
  const canBook =
    data.permissions.manageInventory ||
    data.permissions.bookVisits ||
    data.permissions.closeDeals;
  const canHold =
    data.permissions.manageInventory || data.permissions.bookVisits;
  const canSell =
    data.permissions.manageInventory || data.permissions.closeDeals;
  const canVerifyMilestone =
    data.permissions.manageCommission ||
    (data.permissions.manageBilling && data.permissions.viewFinancials);

  const prop = data.properties.find((p) => p.id === unit.propertyId);
  const buyerLead = unit.buyerLeadId
    ? data.leads.find((l) => l.id === unit.buyerLeadId)
    : undefined;
  const linkedQuotation = unit.quotationId
    ? data.operations.quotations.find((q) => q.id === unit.quotationId)
    : undefined;
  const linkedInvoice = linkedQuotation?.invoiceId
    ? data.operations.invoices.find((i) => i.id === linkedQuotation.invoiceId)
    : undefined;
  const linkedCommInvoice = linkedQuotation?.commissionInvoiceId
    ? data.operations.invoices.find(
        (i) => i.id === linkedQuotation.commissionInvoiceId,
      )
    : undefined;

  const openLeads = useMemo(
    () =>
      data.leads.filter(
        (l) => !["Deal closed", "Cancelled"].includes(l.stage),
      ),
    [data.leads],
  );

  const defaultMode =
    unit.status === "Available" || unit.status === "On hold"
      ? canBook
        ? "book"
        : "pricing"
      : "overview";
  const [mode, setMode] = useState<
    "overview" | "book" | "hold" | "pricing" | "sell" | "release" | "milestone"
  >(defaultMode);

  const [leadId, setLeadId] = useState("");
  const [agreementValue, setAgreementValue] = useState(
    String(unit.agreementValue || effectiveUnitPrice(unit) || ""),
  );
  const [holdExpiresAt, setHoldExpiresAt] = useState(
    unit.holdExpiresAt ? unit.holdExpiresAt.slice(0, 10) : "",
  );
  const [releaseReason, setReleaseReason] = useState("");
  const [milestone, setMilestone] = useState(unit.collectionMilestone || "None");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState("");

  const [pricing, setPricing] = useState({
    unitNo: unit.unitNo,
    tower: unit.tower,
    floor: unit.floor,
    config: unit.config,
    facing: unit.facing,
    carpetSqft: unit.carpetSqft ? String(unit.carpetSqft) : "",
    superBuiltupArea: unit.superBuiltupArea ? String(unit.superBuiltupArea) : "",
    basePrice: unit.basePrice ? String(unit.basePrice) : "",
    floorRise: unit.floorRise ? String(unit.floorRise) : "",
    plcAmount: unit.plcAmount ? String(unit.plcAmount) : "",
    otherCharges: unit.otherCharges ? String(unit.otherCharges) : "",
    listPrice: unit.listPrice ? String(unit.listPrice) : "",
    notes: unit.notes || "",
  });

  const pricingBreakdownSum =
    (Number(pricing.basePrice) || 0) +
    (Number(pricing.floorRise) || 0) +
    (Number(pricing.plcAmount) || 0) +
    (Number(pricing.otherCharges) || 0);

  const effective = effectiveUnitPrice(unit);

  async function runAction(
    action: string,
    payload: Record<string, unknown>,
    closeOnOk = true,
  ) {
    setError("");
    const res = await act(action, {
      ...payload,
      expectedLockVersion: unit.lockVersion,
    });
    if (res.ok) {
      if (closeOnOk) onClose();
    } else {
      setError(res.message || "Could not update unit.");
    }
  }

  return (
    <Modal
      title={`Unit ${unit.unitNo}${unit.tower ? ` · Tower ${unit.tower}` : ""}`}
      subtitle={`${prop?.projectName || prop?.name || unit.projectName || "Project"}${unit.floor ? ` · Floor ${unit.floor}` : ""}${unit.config ? ` · ${unit.config}` : ""}`}
      onClose={onClose}
      wide
    >
      <div className="modal-body form-body">
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(135px, 1fr))",
            gap: 10,
            padding: 12,
            borderRadius: 9,
            border: "1px solid #e1e8da",
            background: "#f7faf2",
            marginBottom: 14,
          }}
        >
          <div>
            <small style={{ display: "block", fontSize: 9, color: "#8a9981" }}>
              Status
            </small>
            <span
              className={`finance-status ${unitStatusTone(unit.status)}`}
              style={{ marginTop: 3 }}
            >
              <i />
              {unit.status}
            </span>
          </div>
          <div>
            <small style={{ display: "block", fontSize: 9, color: "#8a9981" }}>
              {unit.agreementValue ? "Agreement value" : "List price"}
            </small>
            <b style={{ fontSize: 13, color: "#4b7244" }}>
              {unit.agreementValue || effective
                ? inr(unit.agreementValue || effective)
                : "Not priced"}
            </b>
          </div>
          <div>
            <small style={{ display: "block", fontSize: 9, color: "#8a9981" }}>
              Area / Facing
            </small>
            <b style={{ fontSize: 11.5, color: "#5d7653" }}>
              {unit.carpetSqft ? `${unit.carpetSqft} sq ft` : "—"}
              {unit.facing ? ` · ${unit.facing}` : ""}
            </b>
          </div>
          <div>
            <small style={{ display: "block", fontSize: 9, color: "#8a9981" }}>
              Collection milestone
            </small>
            <b style={{ fontSize: 11.5, color: "#5d7653" }}>
              {unit.collectionMilestone || "None"}
            </b>
          </div>
          <div>
            <small style={{ display: "block", fontSize: 9, color: "#8a9981" }}>
              Lock version
            </small>
            <b style={{ fontSize: 11.5, color: "#6d8364" }}>
              <Lock size={11} style={{ verticalAlign: "middle", marginRight: 3 }} />
              v{unit.lockVersion}
            </b>
          </div>
        </div>

        {(unit.status === "Available" || unit.status === "On hold") && (
          <>
            <div className="editor-tabs" style={{ marginBottom: 14 }}>
              {canBook && (
                <button
                  type="button"
                  className={mode === "book" ? "active" : ""}
                  onClick={() => {
                    setError("");
                    setMode("book");
                  }}
                >
                  Book Unit for Lead
                </button>
              )}
              {canHold && (
                <button
                  type="button"
                  className={mode === "hold" ? "active" : ""}
                  onClick={() => {
                    setError("");
                    setMode("hold");
                  }}
                >
                  {unit.status === "On hold" ? "Release Hold" : "Put on Hold"}
                </button>
              )}
              {canManageInventory && (
                <button
                  type="button"
                  className={mode === "pricing" ? "active" : ""}
                  onClick={() => {
                    setError("");
                    setMode("pricing");
                  }}
                >
                  Edit Unit Pricing
                </button>
              )}
            </div>

            {mode === "book" && canBook && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!leadId) {
                    setError("Choose a buyer lead.");
                    return;
                  }
                  void runAction("unit.book", {
                    unitId: unit.id,
                    leadId: Number(leadId),
                    agreementValue: Number(agreementValue) || undefined,
                  });
                }}
              >
                <fieldset disabled={busy} className="form-grid">
                  <label className="field">
                    Buyer lead
                    <select
                      required
                      value={leadId}
                      onChange={(e) => setLeadId(e.target.value)}
                    >
                      <option value="">Choose buyer lead…</option>
                      {openLeads.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.name} · {l.stage}
                          {l.phone ? ` · ${l.phone}` : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    Agreement value (₹)
                    <input
                      type="number"
                      min="1"
                      placeholder={
                        effective ? String(effective) : "Enter agreement value"
                      }
                      value={agreementValue}
                      onChange={(e) => setAgreementValue(e.target.value)}
                    />
                    <small>
                      Defaults to {effective ? inr(effective) : "project price"} and auto-creates an accepted booking quotation.
                    </small>
                  </label>
                </fieldset>
                <div className="modal-footer" style={{ padding: "14px 0 0" }}>
                  <button
                    type="button"
                    className="btn secondary"
                    onClick={onClose}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="btn primary"
                    disabled={busy || !leadId}
                  >
                    <KeyRound size={14} />
                    Book Unit for Lead
                  </button>
                </div>
              </form>
            )}

            {mode === "hold" && canHold && (
              <div>
                {unit.status === "Available" ? (
                  <>
                    <p className="muted" style={{ marginBottom: 10 }}>
                      Placing unit {unit.unitNo} on hold prevents other advisors
                      from booking it while the buyer finalises token payment.
                    </p>
                    <label className="field" style={{ maxWidth: 280 }}>
                      Hold expiry date <small>Optional</small>
                      <input
                        type="date"
                        value={holdExpiresAt}
                        onChange={(e) => setHoldExpiresAt(e.target.value)}
                      />
                    </label>
                  </>
                ) : (
                  <p className="muted" style={{ marginBottom: 10 }}>
                    Unit {unit.unitNo} is currently on hold
                    {unit.holdExpiresAt
                      ? ` until ${dateLabel(unit.holdExpiresAt)}`
                      : ""}
                    . Release the hold to mark it Available again.
                  </p>
                )}
                <div className="modal-footer" style={{ padding: "14px 0 0" }}>
                  <button
                    type="button"
                    className="btn secondary"
                    onClick={onClose}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn primary"
                    disabled={busy}
                    onClick={() =>
                      runAction("unit.hold", {
                        unitId: unit.id,
                        holdExpiresAt:
                          unit.status === "Available" && holdExpiresAt
                            ? holdExpiresAt
                            : undefined,
                      })
                    }
                  >
                    <PauseCircle size={14} />
                    {unit.status === "On hold" ? "Release Hold" : "Put on Hold"}
                  </button>
                </div>
              </div>
            )}

            {mode === "pricing" && canManageInventory && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const computedList =
                    Number(pricing.listPrice) > 0
                      ? Number(pricing.listPrice)
                      : pricingBreakdownSum > 0
                        ? pricingBreakdownSum
                        : 0;
                  void runAction("unit.save", {
                    id: unit.id,
                    propertyId: unit.propertyId,
                    unitNo: pricing.unitNo,
                    tower: pricing.tower,
                    floor: pricing.floor,
                    config: pricing.config,
                    facing: pricing.facing,
                    carpetSqft: pricing.carpetSqft ? Number(pricing.carpetSqft) : 0,
                    superBuiltupArea: pricing.superBuiltupArea
                      ? Number(pricing.superBuiltupArea)
                      : 0,
                    basePrice: pricing.basePrice ? Number(pricing.basePrice) : 0,
                    floorRise: pricing.floorRise ? Number(pricing.floorRise) : 0,
                    plcAmount: pricing.plcAmount ? Number(pricing.plcAmount) : 0,
                    otherCharges: pricing.otherCharges
                      ? Number(pricing.otherCharges)
                      : 0,
                    listPrice: computedList,
                    notes: pricing.notes,
                  });
                }}
              >
                <fieldset disabled={busy} className="form-grid">
                  <label className="field">
                    Unit no *
                    <input
                      required
                      maxLength={40}
                      value={pricing.unitNo}
                      onChange={(e) =>
                        setPricing({ ...pricing, unitNo: e.target.value })
                      }
                    />
                  </label>
                  <label className="field">
                    Tower / Wing
                    <input
                      maxLength={40}
                      value={pricing.tower}
                      onChange={(e) =>
                        setPricing({ ...pricing, tower: e.target.value })
                      }
                    />
                  </label>
                  <label className="field">
                    Floor
                    <input
                      maxLength={20}
                      value={pricing.floor}
                      onChange={(e) =>
                        setPricing({ ...pricing, floor: e.target.value })
                      }
                    />
                  </label>
                  <label className="field">
                    Config
                    <input
                      maxLength={40}
                      placeholder="e.g. 2 BHK"
                      value={pricing.config}
                      onChange={(e) =>
                        setPricing({ ...pricing, config: e.target.value })
                      }
                    />
                  </label>
                  <label className="field">
                    Carpet area (sq ft)
                    <input
                      type="number"
                      min="0"
                      value={pricing.carpetSqft}
                      onChange={(e) =>
                        setPricing({ ...pricing, carpetSqft: e.target.value })
                      }
                    />
                  </label>
                  <label className="field">
                    Super built-up (sq ft)
                    <input
                      type="number"
                      min="0"
                      value={pricing.superBuiltupArea}
                      onChange={(e) =>
                        setPricing({
                          ...pricing,
                          superBuiltupArea: e.target.value,
                        })
                      }
                    />
                  </label>
                  <label className="field">
                    Facing
                    <input
                      maxLength={40}
                      placeholder="East / North-East"
                      value={pricing.facing}
                      onChange={(e) =>
                        setPricing({ ...pricing, facing: e.target.value })
                      }
                    />
                  </label>
                  <label className="field">
                    Base price (₹)
                    <input
                      type="number"
                      min="0"
                      value={pricing.basePrice}
                      onChange={(e) =>
                        setPricing({ ...pricing, basePrice: e.target.value })
                      }
                    />
                  </label>
                  <label className="field">
                    Floor rise (₹)
                    <input
                      type="number"
                      min="0"
                      value={pricing.floorRise}
                      onChange={(e) =>
                        setPricing({ ...pricing, floorRise: e.target.value })
                      }
                    />
                  </label>
                  <label className="field">
                    PLC amount (₹)
                    <input
                      type="number"
                      min="0"
                      value={pricing.plcAmount}
                      onChange={(e) =>
                        setPricing({ ...pricing, plcAmount: e.target.value })
                      }
                    />
                  </label>
                  <label className="field">
                    Other charges (₹)
                    <input
                      type="number"
                      min="0"
                      value={pricing.otherCharges}
                      onChange={(e) =>
                        setPricing({ ...pricing, otherCharges: e.target.value })
                      }
                    />
                  </label>
                  <label className="field">
                    List price (₹)
                    <input
                      type="number"
                      min="0"
                      placeholder={
                        pricingBreakdownSum > 0
                          ? String(pricingBreakdownSum)
                          : "Total price"
                      }
                      value={pricing.listPrice}
                      onChange={(e) =>
                        setPricing({ ...pricing, listPrice: e.target.value })
                      }
                    />
                    {pricingBreakdownSum > 0 && (
                      <small>
                        Component sum: {inr(pricingBreakdownSum)}
                      </small>
                    )}
                  </label>
                </fieldset>
                <label className="field">
                  Notes
                  <input
                    maxLength={500}
                    value={pricing.notes}
                    onChange={(e) =>
                      setPricing({ ...pricing, notes: e.target.value })
                    }
                  />
                </label>

                {confirmDelete && unit.status === "Available" && (
                  <div className="confirm-box" style={{ marginTop: 10 }}>
                    <b>Delete unit {unit.unitNo}?</b>
                    <p>This permanently removes the available unit from inventory.</p>
                    <button
                      type="button"
                      className="btn danger mini-btn"
                      disabled={busy}
                      onClick={() =>
                        runAction("unit.delete", { unitId: unit.id })
                      }
                    >
                      Confirm delete
                    </button>
                    <button
                      type="button"
                      className="text-action"
                      onClick={() => setConfirmDelete(false)}
                    >
                      Keep unit
                    </button>
                  </div>
                )}

                <div className="modal-footer" style={{ padding: "14px 0 0" }}>
                  {unit.status === "Available" && (
                    <button
                      type="button"
                      className="btn secondary danger-text"
                      disabled={busy}
                      onClick={() => setConfirmDelete(true)}
                    >
                      <Trash2 size={14} />
                      Delete unit
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn secondary"
                    onClick={onClose}
                  >
                    Cancel
                  </button>
                  <button type="submit" className="btn primary" disabled={busy}>
                    <CheckCircle2 size={14} />
                    Save pricing
                  </button>
                </div>
              </form>
            )}
          </>
        )}

        {(unit.status === "Booked" || unit.status === "Sold") && (
          <>
            <div
              className="partner-profile-grid"
              style={{ marginBottom: 14 }}
            >
              <div>
                <small>Buyer / Lead</small>
                <b>{buyerLead?.name || "—"}</b>
                {buyerLead?.phone && (
                  <small style={{ color: "#738768" }}>{buyerLead.phone}</small>
                )}
              </div>
              <div>
                <small>Booking date</small>
                <b>{unit.bookedAt ? dateLabel(unit.bookedAt) : "—"}</b>
                {unit.soldAt && (
                  <small style={{ color: "#4f7b48" }}>
                    Sold {dateLabel(unit.soldAt)}
                  </small>
                )}
              </div>
              <div>
                <small>Quotation &amp; Invoice</small>
                <b>
                  {linkedQuotation
                    ? `${linkedQuotation.reference} (${linkedQuotation.status})`
                    : "No quotation"}
                </b>
                <small style={{ color: "#738768" }}>
                  {linkedCommInvoice
                    ? `Comm inv: ${linkedCommInvoice.number} (${linkedCommInvoice.status})`
                    : linkedInvoice
                      ? `Client inv: ${linkedInvoice.number}`
                      : "Not yet invoiced"}
                </small>
              </div>
            </div>

            <div className="editor-tabs" style={{ marginBottom: 14 }}>
              <button
                type="button"
                className={mode === "overview" ? "active" : ""}
                onClick={() => {
                  setError("");
                  setMode("overview");
                }}
              >
                Overview
              </button>
              {canVerifyMilestone && (
                <button
                  type="button"
                  className={mode === "milestone" ? "active" : ""}
                  onClick={() => {
                    setError("");
                    setMode("milestone");
                  }}
                >
                  Verify Collection Milestone
                </button>
              )}
              {unit.status === "Booked" && canSell && (
                <button
                  type="button"
                  className={mode === "sell" ? "active" : ""}
                  onClick={() => {
                    setError("");
                    setMode("sell");
                  }}
                >
                  Mark Sold / Registered
                </button>
              )}
              {unit.status === "Booked" && canManageInventory && (
                <button
                  type="button"
                  className={mode === "release" ? "active" : ""}
                  onClick={() => {
                    setError("");
                    setMode("release");
                  }}
                >
                  Release Unit
                </button>
              )}
            </div>

            {mode === "overview" && (
              <div>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
                    gap: 10,
                    padding: 12,
                    border: "1px solid #e4ebdc",
                    borderRadius: 8,
                    background: "#fff",
                  }}
                >
                  <div>
                    <small style={{ fontSize: 9, color: "#8a9981" }}>
                      Base price
                    </small>
                    <div style={{ fontWeight: 600, color: "#58734d" }}>
                      {unit.basePrice ? inr(unit.basePrice) : "—"}
                    </div>
                  </div>
                  <div>
                    <small style={{ fontSize: 9, color: "#8a9981" }}>
                      Floor rise + PLC + Other
                    </small>
                    <div style={{ fontWeight: 600, color: "#58734d" }}>
                      {inr(
                        (unit.floorRise || 0) +
                          (unit.plcAmount || 0) +
                          (unit.otherCharges || 0),
                      )}
                    </div>
                  </div>
                  <div>
                    <small style={{ fontSize: 9, color: "#8a9981" }}>
                      Commission status
                    </small>
                    <div style={{ fontWeight: 600, color: "#58734d" }}>
                      {unit.commissionStatus || "Not yet invoiced"}
                      {unit.commissionAmount
                        ? ` · ${inr(unit.commissionAmount)}`
                        : ""}
                    </div>
                  </div>
                  <div>
                    <small style={{ fontSize: 9, color: "#8a9981" }}>
                      Milestone verified
                    </small>
                    <div style={{ fontWeight: 600, color: "#58734d" }}>
                      {unit.collectionMilestone || "None"}
                      {unit.collectionVerifiedAt
                        ? ` (${dateLabel(unit.collectionVerifiedAt)})`
                        : ""}
                    </div>
                  </div>
                </div>
                <div className="modal-footer" style={{ padding: "14px 0 0" }}>
                  <button
                    type="button"
                    className="btn secondary"
                    onClick={onClose}
                  >
                    Close
                  </button>
                </div>
              </div>
            )}

            {mode === "milestone" && canVerifyMilestone && (
              <div>
                <p className="muted" style={{ marginBottom: 10 }}>
                  Verify collection milestones to unlock payout triggers like{" "}
                  <b>On 10% collection</b> and <b>On full payment</b>.
                </p>
                <label className="field" style={{ maxWidth: 320 }}>
                  Collection milestone
                  <select
                    value={milestone}
                    onChange={(e) => setMilestone(e.target.value)}
                  >
                    {UNIT_COLLECTION_MILESTONES.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="modal-footer" style={{ padding: "14px 0 0" }}>
                  <button
                    type="button"
                    className="btn secondary"
                    onClick={onClose}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn primary"
                    disabled={busy}
                    onClick={() =>
                      runAction("unit.verifyMilestone", {
                        unitId: unit.id,
                        milestone,
                      })
                    }
                  >
                    <ShieldCheck size={14} />
                    Verify Collection Milestone
                  </button>
                </div>
              </div>
            )}

            {mode === "sell" && unit.status === "Booked" && canSell && (
              <div>
                <p className="muted" style={{ marginBottom: 10 }}>
                  Confirm agreement registration and mark unit {unit.unitNo} as{" "}
                  <b>Sold</b>.
                </p>
                <label className="field" style={{ maxWidth: 300 }}>
                  Final agreement value (₹)
                  <input
                    type="number"
                    min="1"
                    value={agreementValue}
                    onChange={(e) => setAgreementValue(e.target.value)}
                  />
                </label>
                <div className="modal-footer" style={{ padding: "14px 0 0" }}>
                  <button
                    type="button"
                    className="btn secondary"
                    onClick={onClose}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn primary"
                    disabled={busy}
                    onClick={() =>
                      runAction("unit.sell", {
                        unitId: unit.id,
                        agreementValue: Number(agreementValue) || undefined,
                      })
                    }
                  >
                    <CheckCircle2 size={14} />
                    Mark Sold / Registered
                  </button>
                </div>
              </div>
            )}

            {mode === "release" &&
              unit.status === "Booked" &&
              canManageInventory && (
                <div>
                  <div className="form-tip warn" style={{ marginBottom: 12 }}>
                    <AlertTriangle size={15} />
                    <span>
                      Releasing a booked unit cancels its linked quotation (unless
                      an active invoice exists) and resets the unit to{" "}
                      <b>Available</b>.
                    </span>
                  </div>
                  <label className="field">
                    Reason for release * <small>Minimum 5 characters</small>
                    <textarea
                      rows={3}
                      required
                      maxLength={500}
                      placeholder="e.g. Buyer withdrew due to loan rejection"
                      value={releaseReason}
                      onChange={(e) => setReleaseReason(e.target.value)}
                    />
                  </label>
                  <div className="modal-footer" style={{ padding: "14px 0 0" }}>
                    <button
                      type="button"
                      className="btn secondary"
                      onClick={onClose}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="btn danger"
                      disabled={busy || releaseReason.trim().length < 5}
                      onClick={() =>
                        runAction("unit.release", {
                          unitId: unit.id,
                          reason: releaseReason.trim(),
                        })
                      }
                    >
                      <RotateCcw size={14} />
                      Release Unit
                    </button>
                  </div>
                </div>
              )}
          </>
        )}

        {error && (
          <p className="form-error" role="alert" style={{ marginTop: 10 }}>
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}

export function AddUnitDialog({
  defaultPropertyId,
  allowedPropertyIds,
  onClose,
}: {
  defaultPropertyId?: number;
  allowedPropertyIds?: number[];
  onClose: () => void;
}) {
  const { data, act, busy } = useCRM();
  const props = useMemo(
    () =>
      allowedPropertyIds?.length
        ? data.properties.filter((p) => allowedPropertyIds.includes(p.id))
        : data.properties,
    [data.properties, allowedPropertyIds],
  );
  const [propertyId, setPropertyId] = useState(
    String(defaultPropertyId || props[0]?.id || ""),
  );
  const [form, setForm] = useState({
    unitNo: "",
    tower: "",
    floor: "",
    config: "",
    facing: "",
    carpetSqft: "",
    superBuiltupArea: "",
    basePrice: "",
    floorRise: "",
    plcAmount: "",
    otherCharges: "",
    listPrice: "",
    notes: "",
  });
  const [error, setError] = useState("");

  const componentSum =
    (Number(form.basePrice) || 0) +
    (Number(form.floorRise) || 0) +
    (Number(form.plcAmount) || 0) +
    (Number(form.otherCharges) || 0);

  return (
    <Modal
      title="Add unit"
      subtitle="Add a single unit to tower/floor inventory with optional price breakdown."
      onClose={onClose}
      wide
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setError("");
          const resolvedList =
            Number(form.listPrice) > 0
              ? Number(form.listPrice)
              : componentSum > 0
                ? componentSum
                : undefined;
          const r = await act("unit.save", {
            propertyId: Number(propertyId),
            unitNo: form.unitNo,
            tower: form.tower,
            floor: form.floor,
            config: form.config,
            facing: form.facing,
            carpetSqft: form.carpetSqft ? Number(form.carpetSqft) : undefined,
            superBuiltupArea: form.superBuiltupArea
              ? Number(form.superBuiltupArea)
              : undefined,
            basePrice: form.basePrice ? Number(form.basePrice) : undefined,
            floorRise: form.floorRise ? Number(form.floorRise) : undefined,
            plcAmount: form.plcAmount ? Number(form.plcAmount) : undefined,
            otherCharges: form.otherCharges
              ? Number(form.otherCharges)
              : undefined,
            listPrice: resolvedList,
            notes: form.notes,
          });
          if (r.ok) onClose();
          else setError(r.message || "Could not add unit.");
        }}
      >
        <div className="modal-body form-body">
          <fieldset disabled={busy} className="form-grid">
            <label className="field">
              Project / Property *
              <select
                required
                value={propertyId}
                onChange={(e) => setPropertyId(e.target.value)}
              >
                <option value="">Choose project…</option>
                {props.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.projectName || p.name} ({p.location})
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              Unit no *
              <input
                required
                maxLength={40}
                placeholder="e.g. A-101"
                value={form.unitNo}
                onChange={(e) => setForm({ ...form, unitNo: e.target.value })}
              />
            </label>
            <label className="field">
              Tower / Wing
              <input
                maxLength={40}
                placeholder="e.g. Tower A"
                value={form.tower}
                onChange={(e) => setForm({ ...form, tower: e.target.value })}
              />
            </label>
            <label className="field">
              Floor
              <input
                maxLength={20}
                placeholder="e.g. 1"
                value={form.floor}
                onChange={(e) => setForm({ ...form, floor: e.target.value })}
              />
            </label>
            <label className="field">
              Config
              <input
                maxLength={40}
                placeholder="e.g. 2 BHK"
                value={form.config}
                onChange={(e) => setForm({ ...form, config: e.target.value })}
              />
            </label>
            <label className="field">
              Facing
              <input
                maxLength={40}
                placeholder="e.g. East"
                value={form.facing}
                onChange={(e) => setForm({ ...form, facing: e.target.value })}
              />
            </label>
            <label className="field">
              Carpet area (sq ft)
              <input
                type="number"
                min="0"
                value={form.carpetSqft}
                onChange={(e) =>
                  setForm({ ...form, carpetSqft: e.target.value })
                }
              />
            </label>
            <label className="field">
              Super built-up (sq ft)
              <input
                type="number"
                min="0"
                value={form.superBuiltupArea}
                onChange={(e) =>
                  setForm({ ...form, superBuiltupArea: e.target.value })
                }
              />
            </label>
            <label className="field">
              Base price (₹)
              <input
                type="number"
                min="0"
                value={form.basePrice}
                onChange={(e) =>
                  setForm({ ...form, basePrice: e.target.value })
                }
              />
            </label>
            <label className="field">
              Floor rise (₹)
              <input
                type="number"
                min="0"
                value={form.floorRise}
                onChange={(e) =>
                  setForm({ ...form, floorRise: e.target.value })
                }
              />
            </label>
            <label className="field">
              PLC amount (₹)
              <input
                type="number"
                min="0"
                value={form.plcAmount}
                onChange={(e) =>
                  setForm({ ...form, plcAmount: e.target.value })
                }
              />
            </label>
            <label className="field">
              Other charges (₹)
              <input
                type="number"
                min="0"
                value={form.otherCharges}
                onChange={(e) =>
                  setForm({ ...form, otherCharges: e.target.value })
                }
              />
            </label>
            <label className="field">
              List price (₹)
              <input
                type="number"
                min="0"
                placeholder={
                  componentSum > 0 ? String(componentSum) : "Total price ₹"
                }
                value={form.listPrice}
                onChange={(e) =>
                  setForm({ ...form, listPrice: e.target.value })
                }
              />
              {componentSum > 0 && (
                <small>Component sum: {inr(componentSum)}</small>
              )}
            </label>
            <label className="field">
              Notes
              <input
                maxLength={500}
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
              />
            </label>
          </fieldset>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
        </div>
        <div className="modal-footer">
          <button type="button" className="btn secondary" onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            className="btn primary"
            disabled={busy || !propertyId || !form.unitNo.trim()}
          >
            <Plus size={14} />
            Add unit
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function BulkCreateUnitsDialog({
  defaultPropertyId,
  allowedPropertyIds,
  onClose,
}: {
  defaultPropertyId?: number;
  allowedPropertyIds?: number[];
  onClose: () => void;
}) {
  const { data, act, busy } = useCRM();
  const props = useMemo(
    () =>
      allowedPropertyIds?.length
        ? data.properties.filter((p) => allowedPropertyIds.includes(p.id))
        : data.properties,
    [data.properties, allowedPropertyIds],
  );
  const [propertyId, setPropertyId] = useState(
    String(defaultPropertyId || props[0]?.id || ""),
  );
  const [mode, setMode] = useState<"grid" | "csv">("grid");
  const [grid, setGrid] = useState({
    tower: "A",
    fromFloor: "1",
    toFloor: "5",
    unitsPerFloor: "4",
    config: "2 BHK",
    carpetSqft: "750",
    basePrice: "7500000",
    floorRisePerFloor: "50000",
    plcAmount: "0",
    otherCharges: "0",
    facing: "",
  });
  const [csvText, setCsvText] = useState("");
  const [error, setError] = useState("");

  const gridUnits = useMemo(() => {
    const f0 = Math.max(0, Math.min(200, Math.floor(Number(grid.fromFloor) || 0)));
    const f1 = Math.max(f0, Math.min(200, Math.floor(Number(grid.toFloor) || f0)));
    const per = Math.max(1, Math.min(26, Math.floor(Number(grid.unitsPerFloor) || 1)));
    const base = Math.max(0, Number(grid.basePrice) || 0);
    const rise = Math.max(0, Number(grid.floorRisePerFloor) || 0);
    const plc = Math.max(0, Number(grid.plcAmount) || 0);
    const other = Math.max(0, Number(grid.otherCharges) || 0);
    const carpet = Math.max(0, Number(grid.carpetSqft) || 0);
    const prefix = grid.tower.trim() ? `${grid.tower.trim()}-` : "";
    const out: Array<{
      unitNo: string;
      tower: string;
      floor: string;
      config: string;
      carpetSqft: number;
      facing: string;
      basePrice: number;
      floorRise: number;
      plcAmount: number;
      otherCharges: number;
      listPrice: number;
    }> = [];
    for (let fl = f0; fl <= f1 && out.length < 500; fl++) {
      const floorRise = Math.max(0, fl - f0) * rise;
      for (let u = 1; u <= per && out.length < 500; u++) {
        const unitSuffix = `${fl}${String(u).padStart(2, "0")}`;
        out.push({
          unitNo: `${prefix}${unitSuffix}`,
          tower: grid.tower.trim(),
          floor: String(fl),
          config: grid.config.trim(),
          carpetSqft: carpet,
          facing: grid.facing.trim(),
          basePrice: base,
          floorRise,
          plcAmount: plc,
          otherCharges: other,
          listPrice: base + floorRise + plc + other,
        });
      }
    }
    return out;
  }, [grid]);

  const parsedCsvUnits = useMemo(() => {
    const lines = csvText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (!lines.length) return [];
    const firstCols = lines[0].split(/[,\t]/).map((c) => c.trim().toLowerCase());
    const hasHeader =
      firstCols.includes("unitno") ||
      firstCols.includes("unit_no") ||
      firstCols.includes("unit no");
    const dataLines = hasHeader ? lines.slice(1) : lines;
    return dataLines.map((line) => {
      const cols = line.split(/[,\t]/).map((c) => c.trim());
      if (hasHeader) {
        const row: Record<string, string> = {};
        firstCols.forEach((h, idx) => {
          row[h] = cols[idx] ?? "";
        });
        const basePrice = Number(row.baseprice || row.base_price || 0) || 0;
        const floorRise = Number(row.floorrise || row.floor_rise || 0) || 0;
        const plcAmount = Number(row.plcamount || row.plc_amount || 0) || 0;
        const otherCharges =
          Number(row.othercharges || row.other_charges || 0) || 0;
        const listPrice =
          Number(row.listprice || row.list_price || row.price || 0) ||
          basePrice + floorRise + plcAmount + otherCharges;
        return {
          unitNo: row.unitno || row.unit_no || row["unit no"] || "",
          config: row.config || "",
          listPrice,
          tower: row.tower || "",
          floor: row.floor || "",
          basePrice,
          floorRise,
          plcAmount,
          otherCharges,
          carpetSqft: Number(row.carpetsqft || row.carpet_sqft || 0) || 0,
          facing: row.facing || "",
        };
      }
      const [
        unitNo = "",
        config = "",
        listPrice = "",
        tower = "",
        floor = "",
        basePrice = "",
        floorRise = "",
        plcAmount = "",
        otherCharges = "",
        carpetSqft = "",
        facing = "",
      ] = cols;
      return {
        unitNo,
        config,
        listPrice: Number(listPrice) || 0,
        tower,
        floor,
        basePrice: Number(basePrice) || 0,
        floorRise: Number(floorRise) || 0,
        plcAmount: Number(plcAmount) || 0,
        otherCharges: Number(otherCharges) || 0,
        carpetSqft: Number(carpetSqft) || 0,
        facing,
      };
    });
  }, [csvText]);

  const activeUnits = mode === "grid" ? gridUnits : parsedCsvUnits;

  return (
    <Modal
      title="Bulk Grid / CSV Create"
      subtitle="Generate an entire tower stacking grid at once, or paste CSV/TSV unit rows."
      onClose={onClose}
      wide
    >
      <div className="modal-body form-body">
        <div
          className="form-grid"
          style={{ marginBottom: 12, alignItems: "end" }}
        >
          <label className="field">
            Project / Property *
            <select
              required
              value={propertyId}
              onChange={(e) => setPropertyId(e.target.value)}
            >
              <option value="">Choose project…</option>
              {props.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.projectName || p.name} ({p.location})
                </option>
              ))}
            </select>
          </label>
          <div className="segmented-choice">
            <button
              type="button"
              className={mode === "grid" ? "active" : ""}
              onClick={() => setMode("grid")}
            >
              <Layers3 size={12} style={{ marginRight: 4, verticalAlign: "middle" }} />
              Tower Grid Generator
            </button>
            <button
              type="button"
              className={mode === "csv" ? "active" : ""}
              onClick={() => setMode("csv")}
            >
              <FileSpreadsheet
                size={12}
                style={{ marginRight: 4, verticalAlign: "middle" }}
              />
              CSV / TSV Paste
            </button>
          </div>
        </div>

        {mode === "grid" ? (
          <>
            <div className="form-grid">
              <label className="field">
                Tower / Wing
                <input
                  maxLength={40}
                  value={grid.tower}
                  onChange={(e) => setGrid({ ...grid, tower: e.target.value })}
                />
              </label>
              <label className="field">
                From floor
                <input
                  type="number"
                  min="0"
                  max="200"
                  value={grid.fromFloor}
                  onChange={(e) =>
                    setGrid({ ...grid, fromFloor: e.target.value })
                  }
                />
              </label>
              <label className="field">
                To floor
                <input
                  type="number"
                  min="0"
                  max="200"
                  value={grid.toFloor}
                  onChange={(e) => setGrid({ ...grid, toFloor: e.target.value })}
                />
              </label>
              <label className="field">
                Units per floor
                <input
                  type="number"
                  min="1"
                  max="26"
                  value={grid.unitsPerFloor}
                  onChange={(e) =>
                    setGrid({ ...grid, unitsPerFloor: e.target.value })
                  }
                />
              </label>
              <label className="field">
                Config
                <input
                  maxLength={40}
                  value={grid.config}
                  onChange={(e) => setGrid({ ...grid, config: e.target.value })}
                />
              </label>
              <label className="field">
                Carpet area (sq ft)
                <input
                  type="number"
                  min="0"
                  value={grid.carpetSqft}
                  onChange={(e) =>
                    setGrid({ ...grid, carpetSqft: e.target.value })
                  }
                />
              </label>
              <label className="field">
                Base price (₹)
                <input
                  type="number"
                  min="0"
                  value={grid.basePrice}
                  onChange={(e) =>
                    setGrid({ ...grid, basePrice: e.target.value })
                  }
                />
              </label>
              <label className="field">
                Floor rise per floor (₹)
                <input
                  type="number"
                  min="0"
                  value={grid.floorRisePerFloor}
                  onChange={(e) =>
                    setGrid({ ...grid, floorRisePerFloor: e.target.value })
                  }
                />
              </label>
              <label className="field">
                PLC amount (₹)
                <input
                  type="number"
                  min="0"
                  value={grid.plcAmount}
                  onChange={(e) =>
                    setGrid({ ...grid, plcAmount: e.target.value })
                  }
                />
              </label>
              <label className="field">
                Other charges (₹)
                <input
                  type="number"
                  min="0"
                  value={grid.otherCharges}
                  onChange={(e) =>
                    setGrid({ ...grid, otherCharges: e.target.value })
                  }
                />
              </label>
            </div>
            <div className="form-tip" style={{ marginTop: 10 }}>
              <Building2 size={15} />
              <span>
                Previewing <b>{gridUnits.length}</b> units:{" "}
                {gridUnits
                  .slice(0, 4)
                  .map((u) => `${u.unitNo} (${money(u.listPrice)})`)
                  .join(", ")}
                {gridUnits.length > 4 ? ` … +${gridUnits.length - 4} more` : ""}
              </span>
            </div>
          </>
        ) : (
          <div>
            <p className="muted" style={{ marginBottom: 8 }}>
              One unit per line (comma or tab separated):{" "}
              <code>unitNo, config, listPrice, tower, floor, basePrice, floorRise, plcAmount, otherCharges</code>
              . Header row optional; duplicates are safely skipped.
            </p>
            <textarea
              className="field-input"
              rows={7}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              placeholder={
                "A-101, 2 BHK, 8500000, A, 1, 8000000, 200000, 200000, 100000\nA-102, 2 BHK, 8600000, A, 1"
              }
            />
            <div className="muted" style={{ marginTop: 6, fontSize: 11 }}>
              <Clock size={12} style={{ verticalAlign: "middle", marginRight: 4 }} />
              Parsed {parsedCsvUnits.length} row{parsedCsvUnits.length === 1 ? "" : "s"}
            </div>
          </div>
        )}

        {error && (
          <p className="form-error" role="alert" style={{ marginTop: 10 }}>
            {error}
          </p>
        )}
      </div>
      <div className="modal-footer">
        <button type="button" className="btn secondary" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className="btn primary"
          disabled={busy || !propertyId || activeUnits.length === 0}
          onClick={async () => {
            setError("");
            const r = await act("unit.bulkCreate", {
              propertyId: Number(propertyId),
              units: activeUnits,
            });
            if (r.ok) onClose();
            else setError(r.message || "Could not create units.");
          }}
        >
          <Upload size={14} />
          Create {activeUnits.length} unit{activeUnits.length === 1 ? "" : "s"}
        </button>
      </div>
    </Modal>
  );
}
