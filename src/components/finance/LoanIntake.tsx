"use client";
import { useMemo, useState } from "react";
import { Landmark, ShieldCheck, Sparkles } from "lucide-react";
import { useCRM } from "../context";
import { EMPLOYMENTS, PROPERTY_TYPES, PURPOSES, type LoanProfile } from "@/lib/loan-model";
import { lenderMatches } from "@/lib/loan-eligibility";
import type { Client } from "@/lib/model";

export function loanFormData(f: Record<string, FormDataEntryValue>) {
  return {
    vertical: "Real estate",
    purpose: String(f.loan_purpose || "Home purchase"),
    employment: String(f.loan_employment || "Salaried"),
    monthlyIncome: Number(f.loan_monthlyIncome || 0),
    coApplicantIncome: Number(f.loan_coApplicantIncome || 0),
    existingEmi: Number(f.loan_existingEmi || 0),
    creditScore: Number(f.loan_creditScore || 0),
    age: Number(f.loan_age || 0),
    employmentMonths: Number(f.loan_employmentMonths || 0),
    requestedAmount: Math.round(Number(f.loan_requestedAmount || 0) * 100000),
    propertyValue: Math.round(Number(f.loan_propertyValue || 0) * 100000),
    tenureYears: Number(f.loan_tenureYears || 20),
    city: String(f.loan_city || ""),
    propertyType: String(f.loan_propertyType || "Apartment"),
    consent: f.loan_consent === "on",
    notes: String(f.loan_notes || ""),
  };
}
export function LoanIntakeFields({ profile, budget = 0, city = "" }: { profile?: LoanProfile; budget?: number; city?: string }) {
  const { data } = useCRM();
  const [values, setValues] = useState<Record<string, string>>({
    purpose: profile?.purpose || "Home purchase",
    employment: profile?.employment || "Salaried",
    monthlyIncome: profile?.monthlyIncome ? String(profile.monthlyIncome) : "",
    coApplicantIncome: profile?.coApplicantIncome ? String(profile.coApplicantIncome) : "",
    existingEmi: profile?.existingEmi ? String(profile.existingEmi) : "",
    creditScore: profile?.creditScore ? String(profile.creditScore) : "",
    age: profile?.age ? String(profile.age) : "",
    employmentMonths: profile?.employmentMonths ? String(profile.employmentMonths) : "",
    requestedAmount: profile?.requestedAmount ? String(profile.requestedAmount / 100000) : budget ? String(Math.round(budget * 0.75 / 1000) / 100) : "",
    propertyValue: profile?.propertyValue ? String(profile.propertyValue / 100000) : budget ? String(budget / 100000) : "",
    tenureYears: String(profile?.tenureYears || 20),
    city: profile?.city || city,
    propertyType: profile?.propertyType || "Apartment",
    notes: profile?.notes || "",
  });
  const [consent, setConsent] = useState(profile?.consent || false);
  const draft = useMemo(() => ({
    id: 0, clientId: 0, entityType: "", businessName: "", annualTurnover: 0, businessMonths: 0, commodity: "", collateralType: "",
    ...loanFormData(Object.fromEntries([...Object.entries(values).map(([k, v]) => [`loan_${k}`, v]), ["loan_consent", consent ? "on" : ""]])),
    createdAt: "", updatedAt: "",
  }) as LoanProfile, [values, consent]);
  const strong = lenderMatches(draft, data.finance.lenders).filter((m) => m.status === "Strong match").length;
  const input = (key: string, label: string, opts: { min?: number; max?: number; step?: string; placeholder?: string } = {}) => (
    <label className="field" key={key}>{label}
      <input name={`loan_${key}`} type="number" value={values[key]} min={opts.min ?? 0} max={opts.max ?? 20000000} step={opts.step || "1"} placeholder={opts.placeholder || "Not provided"} onChange={(e) => setValues({ ...values, [key]: e.target.value })} />
    </label>
  );
  const select = (key: string, label: string, options: readonly string[]) => (
    <label className="field" key={key}>{label}
      <select name={`loan_${key}`} value={values[key]} onChange={(e) => setValues({ ...values, [key]: e.target.value })}>{options.map((v) => <option key={v}>{v}</option>)}</select>
    </label>
  );
  return (
    <div className="loan-intake-fields">
      <div className="intake-live"><span><Sparkles size={15} /><b>{strong ? `${strong} preliminary lender ${strong === 1 ? "match" : "matches"}` : "Lender matching is ready"}</b></span><small>{strong ? "Based on the details entered below" : "Add income, credit, property and consent details to assess fit"}</small></div>
      <div className="form-grid">
        {input("requestedAmount", "Loan required (₹ lakh)", { max: 10000, step: "0.01", placeholder: "e.g. 60" })}
        {input("propertyValue", "Property value (₹ lakh)", { max: 20000, step: "0.01", placeholder: "e.g. 80" })}
        {input("monthlyIncome", "Net monthly income (₹)", { placeholder: "e.g. 120000" })}
        {input("existingEmi", "Existing monthly EMIs (₹)", { placeholder: "0" })}
        {input("creditScore", "Credit score (self-declared)", { min: 300, max: 900, placeholder: "300–900, or leave blank" })}
        {input("age", "Applicant age", { min: 18, max: 80, placeholder: "e.g. 32" })}
        {select("employment", "Employment type", EMPLOYMENTS)}
        {input("employmentMonths", "Total work history (months)", { max: 720, placeholder: "e.g. 36" })}
        {input("tenureYears", "Preferred tenure (years)", { min: 1, max: 30, placeholder: "20" })}
        {input("coApplicantIncome", "Co-applicant net income (₹ / month)", { placeholder: "Optional · 0" })}
        <label className="field">Property city<input name="loan_city" value={values.city} onChange={(e) => setValues({ ...values, city: e.target.value })} placeholder="Pune" maxLength={80} /></label>
        {select("propertyType", "Property type", PROPERTY_TYPES)}
        {select("purpose", "Loan purpose", PURPOSES)}
      </div>
      <label className="field">Loan advisor notes<textarea name="loan_notes" rows={2} maxLength={2000} value={values.notes} onChange={(e) => setValues({ ...values, notes: e.target.value })} placeholder="Employment details, existing lender, or special considerations..." /></label>
      <label className="checkbox-label loan-consent"><input type="checkbox" name="loan_consent" checked={consent} onChange={(e) => setConsent(e.target.checked)} /><span>The client consents to storing their financial details and assessing home-loan eligibility. This does not authorize a lender submission.</span></label>
      <div className="intake-security"><ShieldCheck size={13} />Self-declared details · No credit bureau pull · No automatic bank submission</div>
    </div>
  );
}
export function ClientLoanOption({ client }: { client?: Client }) {
  const { data } = useCRM();
  const [enabled, setEnabled] = useState(client?.homeLoan || false);
  if (!data.permissions.viewLoans || !data.permissions.manageLoans || !data.permissions.viewFinancials) return null;
  const profile = data.finance.profiles.find((p) => p.clientId === client?.id);
  return (
    <section className={`client-loan-option ${enabled ? "enabled" : ""}`}>
      <label className="loan-optin-header"><span className="large-icon mint"><Landmark size={19} /></span><span><b>Home-loan assistance</b><small>Match this client with suitable banks & financers</small></span><input name="homeLoan" type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} aria-label="Home loan required" /></label>
      {enabled && <LoanIntakeFields profile={profile} budget={client?.budget} city={data.business.city} />}
    </section>
  );
}
