import "dotenv/config";
import assert from "node:assert/strict";
import { pool } from "@/db";
import { loadWorkspace } from "@/lib/workspace";
import { buildReport } from "@/lib/report-engine";
import { reportCsv, REPORT_SECTIONS } from "@/lib/report-export";
import { agreementFor, aging, commissionLines, lineTotals, statusFor, type Agreement, type Invoice } from "@/lib/finance-model";

async function run() {
  // ---- Pure finance rules -------------------------------------------------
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

  // ---- Live workspace reports ----------------------------------------------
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
}
run().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => pool.end());
