import assert from "node:assert/strict";
import { installMockGoogleSheets } from "./_mock-sheets";
import { SHEET_SCHEMAS } from "@/lib/sheets-db";
import { ensureWorkspace, loadWorkspace } from "@/lib/workspace";
import { withinPeriod } from "@/lib/operations-model";
import { buildReport } from "@/lib/report-engine";
import { reportCsv, REPORT_SECTIONS } from "@/lib/report-export";
import { agreementFor, aging, commissionLines, lineTotals, statusFor, type Agreement, type Invoice } from "@/lib/finance-model";

async function run() {
  // ---- Pure finance & period rules ----------------------------------------
  const futureSameDayIso = "2026-12-21T12:00:00.000Z";
  const earlyNow = new Date("2026-12-21T05:00:00.000Z");
  assert.equal(withinPeriod(futureSameDayIso, "All time", earlyNow), true);
  assert.equal(withinPeriod(futureSameDayIso, "This month", earlyNow), true);
  const t = lineTotals([{ description: "Advisory", quantity: 2, rate: 50000, gstBps: 1800 }, { description: "Exempt", quantity: 1, rate: 1000, gstBps: 0 }]);
  assert.equal(t.subtotal, 101000); assert.equal(t.taxTotal, 18000); assert.equal(t.total, 119000);
  assert.equal(statusFor(1000, 0, "Issued"), "Issued"); assert.equal(statusFor(1000, 400, "Issued"), "Partially paid"); assert.equal(statusFor(1000, 1000, "Issued"), "Paid"); assert.equal(statusFor(1000, 0, "Cancelled"), "Cancelled");
  const now = new Date("2026-12-13T00:00:00Z");
  const inv = (id: number, due: string, total: number, paid: number) => ({ id, number: `I${id}`, kind: "Client", status: paid >= total ? "Paid" : paid ? "Partially paid" : "Issued", total, amountPaid: paid, dueDate: due, issueDate: due } as Invoice);
  const ages = aging([inv(1, "2026-12-30T00:00:00Z", 100, 0), inv(2, "2026-11-20T00:00:00Z", 200, 50), inv(3, "2026-08-01T00:00:00Z", 300, 0), inv(4, "2026-12-01T00:00:00Z", 50, 50)], now);
  assert.equal(ages.find((a) => a.bucket === "Not due")!.amount, 100); assert.equal(ages.find((a) => a.bucket === "0–30 days")!.amount, 150); assert.equal(ages.find((a) => a.bucket === "90+ days")!.amount, 300);
  const base = { id: 1, memberId: null, developerId: 7, developerProject: "", rateBps: 200, feeBps: 0, gstBps: 1800, status: "Active", effectiveFrom: "2026-01-01T00:00:00Z", validTo: "2026-12-31T00:00:00Z", basis: "Agreement value", payoutTrigger: "On booking", paymentTermsDays: 30, terms: "", notes: "", createdAt: "", updatedAt: "" } as Agreement;
  const projectTerms = { ...base, id: 2, developerProject: "Olive", rateBps: 250 } as Agreement;
  assert.equal(agreementFor([base, projectTerms], 7, "Olive", "2026-06-01T00:00:00Z")!.id, 2, "project-specific terms win");
  assert.equal(agreementFor([base, projectTerms], 7, "Palm", "2026-06-01T00:00:00Z")!.id, 1, "developer-wide terms apply otherwise");
  assert.equal(agreementFor([base], 7, "Palm", "2027-02-01T00:00:00Z"), null, "expired agreement does not apply");
  assert.equal(agreementFor([{ ...base, status: "Paused" } as Agreement], 7, "Palm", "2026-06-01T00:00:00Z"), null, "paused agreement does not apply");
  const prop = { id: 9, name: "Unit", location: "Pune", city: "Pune", type: "Villa", price: 10000000, beds: 3, baths: 3, area: 2000, image: "", available: true, description: "", developerId: 7, projectName: "Olive", reraNumber: "", category: "Residential", carpetArea: 0, possession: "", phase: "" };
  const lines = commissionLines({ quotations: [{ id: 1, reference: "Q1", clientId: 1, propertyId: 9, status: "Accepted", propertyValue: 10000000, grandTotal: 11000000, createdAt: "2026-06-01T00:00:00Z", updatedAt: "2026-06-01T00:00:00Z" }], properties: [prop], agreements: [base, projectTerms], invoices: [] });
  assert.equal(lines[0].commission, 250000); assert.equal(lines[0].gst, 45000); assert.equal(lines[0].status, "Accrued");
  console.log("PASS: invoice totals, payment status, receivables aging, agreement precedence/validity and commission math");

  // ---- Workspace reports (isolated in-memory Google Sheets mock) ----------
  const mock = installMockGoogleSheets();
  try {
    const stamp = "2026-12-01T10:00:00.000Z";
    mock.seedTab("Members", SHEET_SCHEMAS.Members, [
      { id: 1, name: "Shahid", username: "Shahid", email: "shahid@estateflow.local", role: "Admin", active: true, created_at: stamp },
      { id: 2, name: "Priya Sharma", username: "priya", email: "priya@estateflow.local", role: "Staff", active: true, created_at: stamp },
    ]);
    mock.seedTab("Developers", SHEET_SCHEMAS.Developers, [
      { id: 1, name: "Cedar Homes", city: "Bengaluru", active: true, created_at: stamp },
      { id: 2, name: "Palm Builders", city: "Pune", active: true, created_at: stamp },
      { id: 3, name: "Skyline Realty", city: "Mumbai", active: true, created_at: stamp },
      { id: 4, name: "Olive Estates", city: "Pune", active: true, created_at: stamp },
    ]);
    mock.seedTab("Properties", SHEET_SCHEMAS.Properties, [
      { id: 1, title: "Cedar 101", location: "Whitefield", city: "Bengaluru", price: 12000000, bedrooms: 3, area_sqft: 1800, type: "Apartment", category: "Residential", available: true, developer_id: 1, project_name: "Cedar Crest", created_at: stamp },
      { id: 2, title: "Palm Villa 2", location: "Baner", city: "Pune", price: 22000000, bedrooms: 4, area_sqft: 2800, type: "Villa", category: "Residential", available: true, developer_id: 2, project_name: "Palm Grove", created_at: stamp },
      { id: 3, title: "Skyline 9A", location: "Bandra", city: "Mumbai", price: 35000000, bedrooms: 3, area_sqft: 2100, type: "Apartment", category: "Residential", available: true, developer_id: 3, project_name: "Skyline Tower", created_at: stamp },
      { id: 4, title: "Olive 402", location: "Wakad", city: "Pune", price: 9500000, bedrooms: 2, area_sqft: 1250, type: "Apartment", category: "Residential", available: true, developer_id: 4, project_name: "Olive Enclave", created_at: stamp },
      { id: 5, title: "Brookfield 12", location: "Hinjawadi", city: "Pune", price: 11000000, bedrooms: 3, area_sqft: 1500, type: "Apartment", category: "Residential", available: true, developer_id: 4, project_name: "Brookfield Park", created_at: stamp },
    ]);
    mock.seedTab("Clients", SHEET_SCHEMAS.Clients, [
      { id: 1, name: "Aarav Mehta", phone: "+919800000001", email: "aarav@example.com", owner_id: 2, budget: 15000000, location: "Baner", bedrooms: 3, area_sqft: 1800, stage: "Active", vertical: "Real estate", home_loan: true, consent: true, created_at: stamp, updated_at: stamp },
      { id: 2, name: "Neha Rao", phone: "+919800000002", email: "neha@example.com", owner_id: 1, budget: 25000000, location: "Whitefield", bedrooms: 4, area_sqft: 2600, stage: "Active", vertical: "Real estate", home_loan: false, consent: true, created_at: stamp, updated_at: stamp },
    ]);
    mock.seedTab("Leads", SHEET_SCHEMAS.Leads, [
      { id: 1, client_id: 1, name: "Aarav Mehta", phone: "+919800000001", email: "aarav@example.com", source: "Website", stage: "New", owner_id: 2, budget: 15000000, location: "Baner", beds: 3, area: 1800, consent: true, created_at: stamp },
      { id: 2, client_id: 2, name: "Neha Rao", phone: "+919800000002", email: "neha@example.com", source: "Meta Ads", stage: "Deal closed", owner_id: 1, budget: 25000000, location: "Whitefield", beds: 4, area: 2600, consent: true, created_at: stamp },
    ]);
    mock.seedTab("CommissionAgreements", SHEET_SCHEMAS.CommissionAgreements, [
      { id: 1, member_id: "", developer_id: 1, developer_project: "", rate_bps: 200, fee_bps: 0, gst_bps: 1800, status: "Active", effective_from: "2026-01-01T00:00:00Z", valid_to: "2026-12-31T23:59:59Z", basis: "Agreement value", payout_trigger: "On booking", payment_terms_days: 30, created_at: stamp, updated_at: stamp },
    ]);
    mock.seedTab("Quotations", SHEET_SCHEMAS.Quotations, [
      { id: 1, client_id: 1, property_id: 1, total_amount: 13200000, gst: 200000, status: "Accepted", reference: "EST-Q-001", vertical: "Real estate", property_value: 12000000, loan_amount: 8000000, subtotal: 13000000, cash_requirement: 5200000, created_at: stamp, updated_at: stamp, items_json: "[]" },
    ]);
    mock.seedTab("Invoices", SHEET_SCHEMAS.Invoices, [
      { id: 1, invoice_number: "INV-2026-0001", client_id: 1, amount: 118000, status: "Partially paid", issued_at: stamp, kind: "Client", bill_to_name: "Aarav Mehta", due_date: "2026-12-30T00:00:00Z", subtotal: 100000, tax_total: 18000, amount_paid: 50000, created_at: stamp, updated_at: stamp, items_json: "[]" },
      { id: 2, invoice_number: "INV-2026-0002", client_id: 2, amount: 59000, status: "Paid", issued_at: stamp, kind: "Client", bill_to_name: "Neha Rao", due_date: "2026-12-15T00:00:00Z", subtotal: 50000, tax_total: 9000, amount_paid: 59000, created_at: stamp, updated_at: stamp, items_json: "[]" },
    ]);
    mock.seedTab("Receipts", SHEET_SCHEMAS.Receipts, [
      { id: 1, number: "RCPT-2026-0001", invoice_id: 1, amount: 50000, tds_amount: 0, received_at: stamp, mode: "UPI", created_at: stamp, updated_at: stamp },
      { id: 2, number: "RCPT-2026-0002", invoice_id: 2, amount: 59000, tds_amount: 0, received_at: stamp, mode: "Bank transfer", created_at: stamp, updated_at: stamp },
    ]);
    mock.seedTab("LoanProfiles", SHEET_SCHEMAS.LoanProfiles, [
      { id: 1, client_id: 1, requested_amount: 8000000, income: 200000, credit_score: 780, status: "Ready", vertical: "Real estate", purpose: "Home purchase", employment: "Salaried", property_value: 12000000, tenure_years: 20, city: "Pune", property_type: "Apartment", consent: true, created_at: stamp, updated_at: stamp },
    ]);

    await ensureWorkspace();
    const admin = await loadWorkspace();
    assert(admin.members.every((m) => m.passwordHash === "" || m.passwordHash === "set"), "password hashes must never reach the client");
    assert(admin.finance.profiles.every((p) => p.vertical === "Real estate"), "only real-estate loan cases remain");
    assert(admin.clients.every((c) => c.vertical === "Real estate"), "only real-estate clients remain");
    assert(admin.operations.commissionAgreements.every((a) => a.memberId === null), "agreements are developer-level");
    const r = buildReport(admin, { period: "All time" });
    assert.equal(r.kpis.length, 8); assert(r.trend.length === 12); assert(r.funnel[0].count >= r.funnel[3].count);
    assert(r.developers.length >= 4); assert(r.projects.length >= 5);
    assert(r.forecast.every((f) => f.weighted === Math.round(f.value * f.probability / 100)));
    assert.equal(r.collections.aging.reduce((n, a) => n + a.amount, 0), r.collections.outstanding);
    assert(admin.operations.invoices.length >= 2 && admin.operations.receipts.length >= 2, "sample invoices and receipts exist");
    for (const s of REPORT_SECTIONS) assert(reportCsv(s, r, true).length > 20, `${s} export`);
    assert(reportCsv("commission", r, false).includes("Restricted") || r.commission.length === 0);
    console.log("PASS: real-estate-only data, developer agreements, advanced report sections and CSV exports");
    const staff = await loadWorkspace(2);
    const sr = buildReport(staff, { period: "All time", ownerId: 2 });
    assert.equal(sr.users.length, 1); assert.equal(sr.users[0].id, 2);
    console.log("PASS: staff report scope limited to own book");
  } finally {
    mock.restore();
  }
}
run().catch((e) => { console.error(e); process.exitCode = 1; });
