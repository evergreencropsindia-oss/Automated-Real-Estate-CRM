import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { installMockGoogleSheets } from "./_mock-sheets";
import { issueSession } from "@/lib/access";
import { ensureWorkspace, loadWorkspace } from "@/lib/workspace";
import { POST as workspacePost } from "@/app/api/workspace/route";
import { POST as unitsPost } from "@/app/api/units/route";

async function call(handler: (req: NextRequest) => Promise<Response>, who: string, action: string, payload: Record<string, unknown>) {
  const res = await handler(
    new NextRequest("https://crm.test/api", {
      method: "POST",
      headers: { host: "crm.test", origin: "https://crm.test", "content-type": "application/json", cookie: `estateflow-session=${issueSession(who)}` },
      body: JSON.stringify({ action, payload }),
    }),
  );
  return { status: res.status, body: await res.json() };
}

async function run() {
  const mock = installMockGoogleSheets();
  try {
    await ensureWorkspace();
    const partner = await call(workspacePost, "Shahid", "member.add", { name: "Partner One", username: "cp.one", role: "Channel Partner", password: "Password123", active: true });
    assert.equal(partner.status, 200);

    const lead = await call(workspacePost, "cp.one", "lead.add", { name: "Buyer", phone: "+919810000123" });
    assert.equal(lead.status, 200);

    const again = await call(workspacePost, "Shahid", "lead.add", { name: "Buyer again", phone: "9810000123" });
    assert.equal(again.status, 400, "same phone without country code must be refused");

    const del = await call(workspacePost, "cp.one", "lead.delete", { id: lead.body.id });
    assert.equal(del.status, 400, "partners cannot delete leads");

    const book = await call(unitsPost, "cp.one", "unit.book", { unitId: 1, leadId: lead.body.id });
    assert.equal(book.status, 403, "partners cannot book units");

    const hold = await call(unitsPost, "cp.one", "unit.hold", { unitId: 1 });
    assert.equal(hold.status, 403, "partners cannot hold units");

    const view = await loadWorkspace(partner.body.id as number);
    assert.equal(view.operations.commissionAgreements.length, 0);
    assert.ok(view.operations.developers.every((d) => !d.gstin && !d.pan));
    console.log("PASS: Channel Partner access rules and duplicate lead refusal");
  } finally {
    mock.restore();
  }
}

run().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
