import "dotenv/config";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { NextRequest } from "next/server";
import { db, pool } from "@/db";
import { audit, invoices, members, quotations, receipts } from "@/db/schema";
import { eq, inArray, like } from "drizzle-orm";
import { POST as billing } from "@/app/api/billing/route";
import { POST as workspace } from "@/app/api/workspace/route";
import { authenticate } from "@/lib/access";
import { loadWorkspace } from "@/lib/workspace";
import { commissionLines } from "@/lib/finance-model";

const req = (path: string, body: unknown) => new NextRequest(`http://crm.test${path}`, { method: "POST", headers: { host: "crm.test", origin: "http://crm.test", "content-type": "application/json", cookie: "estateflow-view=1" }, body: JSON.stringify(body) });
const call = async (action: string, payload: Record<string, unknown>) => { const r = await billing(req("/api/billing", { action, payload })); return { status: r.status, body: await r.json() }; };

async function run() {
  if (process.env.CRM_AUTH_ACCOUNTS || process.env.CRM_PRIVATE_WORKSPACE === "true") throw new Error("Run only in the local sample workspace.");
  const data = await loadWorkspace(1);
  const client = data.clients[0];
  const created: number[] = [];
  const userEmail = `qa-user-${randomBytes(4).toString("hex")}@example.com`;
  try {
    let r = await call("invoice.save", { kind: "Client", clientId: client.id, billToName: client.name, issueDate: "2026-12-01", dueDate: "2026-12-15", lines: [{ description: "Advisory fee", quantity: 1, rate: 100000, gstBps: 1800 }] });
    assert.equal(r.status, 200, JSON.stringify(r.body)); const id = r.body.id as number; created.push(id);
    const [inv] = await db.select().from(invoices).where(eq(invoices.id, id));
    assert.equal(inv.total, 118000); assert.match(inv.number, /^INV-2026-\d{4}$/);
    r = await call("receipt.save", { invoiceId: id, amount: 50000, tdsAmount: 5000, mode: "UPI", receivedAt: "2026-12-05", reference: "QA-UTR" });
    assert.equal(r.status, 200, JSON.stringify(r.body)); const receiptId = r.body.id as number;
    let [after] = await db.select().from(invoices).where(eq(invoices.id, id));
    assert.equal(after.amountPaid, 55000); assert.equal(after.status, "Partially paid");
    r = await call("receipt.save", { invoiceId: id, amount: 70000, mode: "UPI" });
    assert.equal(r.status, 400, "over-receipt is rejected");
    r = await call("invoice.save", { id, kind: "Client", clientId: client.id, billToName: client.name, issueDate: "2026-12-01", lines: [{ description: "Advisory fee", quantity: 1, rate: 40000, gstBps: 1800 }] });
    assert.equal(r.status, 400, "cannot edit total below amount received");
    r = await call("invoice.save", { id, kind: "Client", clientId: client.id, billToName: `${client.name} (edited)`, issueDate: "2026-12-01", dueDate: "2026-12-20", lines: [{ description: "Advisory fee", quantity: 1, rate: 100000, gstBps: 1800 }, { description: "Documentation", quantity: 1, rate: 10000, gstBps: 1800 }] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    [after] = await db.select().from(invoices).where(eq(invoices.id, id));
    assert.equal(after.total, 129800); assert.equal(after.billToName, `${client.name} (edited)`);
    r = await call("invoice.delete", { id });
    assert.equal(r.status, 400, "delete blocked while receipts exist");
    r = await call("receipt.save", { id: receiptId, invoiceId: id, amount: 124800, tdsAmount: 5000, mode: "Bank transfer", receivedAt: "2026-12-06" });
    assert.equal(r.status, 200); [after] = await db.select().from(invoices).where(eq(invoices.id, id)); assert.equal(after.status, "Paid");
    r = await call("receipt.delete", { id: receiptId }); assert.equal(r.status, 200);
    [after] = await db.select().from(invoices).where(eq(invoices.id, id)); assert.equal(after.amountPaid, 0); assert.equal(after.status, "Issued");
    r = await call("invoice.delete", { id }); assert.equal(r.status, 200);
    assert.equal((await db.select().from(invoices).where(eq(invoices.id, id))).length, 0); created.pop();
    console.log("PASS: invoice create/edit, receipt + TDS allocation, over-receipt guard, edit floor, receipt edit/delete and audited invoice delete");

    const fresh = await loadWorkspace(1);
    const accrued = commissionLines({ quotations: fresh.operations.quotations, properties: fresh.properties, agreements: fresh.operations.commissionAgreements, invoices: fresh.operations.invoices }).filter((l) => l.status === "Accrued");
    if (accrued.length) {
      const target = accrued[0];
      r = await call("invoice.commission", { developerId: target.developerId, quotationIds: [target.quote.id] });
      assert.equal(r.status, 200, JSON.stringify(r.body)); const cid = r.body.id as number; created.push(cid);
      const [ci] = await db.select().from(invoices).where(eq(invoices.id, cid));
      assert.equal(ci.kind, "Developer commission"); assert.equal(ci.subtotal, target.commission);
      r = await call("invoice.commission", { developerId: target.developerId, quotationIds: [target.quote.id] });
      assert.equal(r.status, 400, "a booking cannot be commission-invoiced twice");
      r = await call("invoice.cancel", { id: cid }); assert.equal(r.status, 200);
      const [q] = await db.select().from(quotations).where(eq(quotations.id, target.quote.id)); assert.equal(q.commissionInvoiceId, null, "cancel releases the booking");
      console.log("PASS: developer commission invoice at agreed rate, duplicate guard and cancellation release");
    } else console.log("SKIP: no accrued commission bookings available in sample data");

    process.env.CRM_SESSION_SECRET = randomBytes(32).toString("hex");
    const wr = await workspace(req("/api/workspace", { action: "member.add", payload: { name: "QA User", email: userEmail, role: "Staff", title: "Advisor", phone: "+91 98765 43210", password: "SecurePass2026" } }));
    assert.equal(wr.status, 200, JSON.stringify(await wr.clone().json()));
    const weak = await workspace(req("/api/workspace", { action: "member.add", payload: { name: "Weak", email: `weak-${userEmail}`, role: "Staff", password: "short" } }));
    assert.equal(weak.status, 400, "weak password rejected");
    assert.equal(await authenticate(userEmail, "SecurePass2026"), userEmail);
    assert.equal(await authenticate(userEmail, "WrongPass2026"), null);
    const [u] = await db.select().from(members).where(eq(members.email, userEmail));
    assert(u.passwordHash.startsWith("") && u.passwordHash.includes(":") && !u.passwordHash.includes("SecurePass"));
    const view = await loadWorkspace(1); assert.equal(view.members.find((m) => m.email === userEmail)?.passwordHash, "set");
    const ed = await workspace(req("/api/workspace", { action: "member.edit", payload: { id: u.id, name: "QA User", role: "Staff", active: false } }));
    assert.equal(ed.status, 200); assert.equal(await authenticate(userEmail, "SecurePass2026"), null, "inactive users cannot sign in");
    console.log("PASS: add user with hashed password, weak-password guard, sign-in, hash never exposed, deactivate blocks sign-in");
  } finally {
    if (created.length) { await db.delete(receipts).where(inArray(receipts.invoiceId, created)); await db.update(quotations).set({ commissionInvoiceId: null }).where(inArray(quotations.commissionInvoiceId, created)); await db.delete(invoices).where(inArray(invoices.id, created)); }
    await db.delete(audit).where(like(audit.detail, "%QA User%"));
    await db.delete(members).where(eq(members.email, userEmail));
    delete process.env.CRM_SESSION_SECRET;
  }
}
run().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => pool.end());
