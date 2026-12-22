import assert from "node:assert/strict";
import { randomBytes, randomUUID, scryptSync } from "node:crypto";
import { installMockGoogleSheets } from "./_mock-sheets";
import { authenticate, issueSession, resolveViewer } from "@/lib/access";
import { capture, followupLead, receiveReply } from "@/lib/automation";
import { DAY, matches } from "@/lib/model";
import { SHEET_SCHEMAS, updateRowById } from "@/lib/sheets-db";
import {
  findLeadById,
  listActivities,
  listProperties,
} from "@/lib/sheets-store";
import { ensureWorkspace } from "@/lib/workspace";

async function run() {
  const prevAuthAccounts = process.env.CRM_AUTH_ACCOUNTS;
  const prevSessionSecret = process.env.CRM_SESSION_SECRET;
  const prevWhatsappToken = process.env.WHATSAPP_TOKEN;
  const prevWebhookSecret = process.env.LEAD_WEBHOOK_SECRET;
  const prevMetaToken = process.env.META_ACCESS_TOKEN;
  const prevGoogleLeadKey = process.env.GOOGLE_LEAD_KEY;

  delete process.env.CRM_AUTH_ACCOUNTS;
  delete process.env.WHATSAPP_TOKEN;
  delete process.env.LEAD_WEBHOOK_SECRET;
  delete process.env.META_ACCESS_TOKEN;
  delete process.env.GOOGLE_LEAD_KEY;

  const mock = installMockGoogleSheets();
  try {
    assert.equal(process.env.DATABASE_URL, undefined);

    // Seed sample inventory via mock.seedTab before ensureWorkspace()
    mock.seedTab("Properties", SHEET_SCHEMAS.Properties, [
      {
        id: 1,
        title: "Palm Grove Villas",
        location: "Whitefield",
        city: "Bengaluru",
        category: "Residential",
        type: "Villa",
        price: 18500000,
        bedrooms: 3,
        baths: 3,
        area_sqft: 2200,
        available: "true",
        status: "Available",
        created_at: new Date().toISOString(),
      },
      {
        id: 2,
        title: "Cedar Studio",
        location: "Indiranagar",
        city: "Bengaluru",
        category: "Residential",
        type: "Apartment",
        price: 9500000,
        bedrooms: 1,
        baths: 1,
        area: 750,
        area_sqft: 750,
        available: "true",
        status: "Available",
        created_at: new Date().toISOString(),
      },
    ]);
    await ensureWorkspace();

    const memberEmail = `qa-${randomUUID()}@example.com`;
    const record = {
      name: "Automation test",
      email: "automation-fixture@example.com",
      phone: "+15550109997",
      source: "Website",
      externalId: `test-fixture:${randomUUID()}`,
      demo: true,
      consent: true,
    };

    const lead = await capture(record);
    assert(lead, "capture() must create a lead");
    assert.equal(await capture(record), null);
    console.log(
      "PASS: duplicate provider delivery does not create another lead",
    );

    const key = `test-inbound:${randomUUID()}`;
    await receiveReply(
      lead,
      "3 BHK in Whitefield, budget ₹2 crore and minimum 2,000 sqft.",
      key,
    );
    const updated = await findLeadById(lead.id);
    assert(updated);
    assert.equal(updated.budget, 20000000);
    assert.equal(updated.beds, 3);
    assert.equal(updated.area, 2000);
    assert.equal(updated.location, "Whitefield");
    assert.equal(updated.stage, "Interested");

    const matched = matches(updated, await listProperties());
    assert(matched.some((p) => p.name === "Palm Grove Villas"));

    const log = (await listActivities()).filter((a) => a.leadId === lead.id);
    assert(
      log.some(
        (a) =>
          a.kind === "outbound" &&
          a.status === "Draft" &&
          a.body.includes("Palm Grove Villas"),
      ),
    );
    assert.equal(
      await receiveReply(updated, "duplicate", key),
      "Already processed",
    );
    console.log(
      "PASS: WhatsApp qualification, exact matching, shortlist, and message idempotency",
    );

    const stamp = new Date(Date.now() - 3 * DAY).toISOString();
    await updateRowById("Leads", String(lead.id), {
      last_inbound_at: stamp,
      last_contact_at: stamp,
      last_followup_at: "",
    });
    const quiet = await findLeadById(lead.id);
    assert(quiet);
    assert.equal(await followupLead(quiet, true), "Draft");

    const sent = await findLeadById(lead.id);
    assert(sent);
    assert.equal(await followupLead(sent, true), "Not due");

    await receiveReply(sent, "STOP", `optout:${randomUUID()}`);
    const stopped = await findLeadById(lead.id);
    assert(stopped);
    assert.equal(stopped.consent, false);
    console.log(
      "PASS: two-day follow-up eligibility, duplicate prevention, and opt-out",
    );

    const pw = randomBytes(24).toString("hex");
    const salt = randomBytes(16).toString("hex");
    process.env.CRM_AUTH_ACCOUNTS = JSON.stringify([
      {
        name: "QA private member",
        email: memberEmail,
        role: "Staff",
        passwordHash: `${salt}:${scryptSync(pw, salt, 64).toString("hex")}`,
      },
    ]);
    process.env.CRM_SESSION_SECRET = randomBytes(32).toString("hex");

    assert.equal(await authenticate(memberEmail, "not-the-password"), null);
    assert.equal(await authenticate(memberEmail, pw), memberEmail);
    assert.equal(await resolveViewer({ get: () => undefined }), null);

    const token = issueSession(memberEmail);
    assert.equal(
      await resolveViewer({ get: () => ({ value: `${token}tampered` }) }),
      null,
    );
    const memberId = await resolveViewer({ get: () => ({ value: token }) });
    assert(memberId);
    console.log(
      "PASS: private authentication, role-bound signed sessions, and tamper rejection",
    );
  } finally {
    mock.restore();
    if (prevAuthAccounts === undefined) delete process.env.CRM_AUTH_ACCOUNTS;
    else process.env.CRM_AUTH_ACCOUNTS = prevAuthAccounts;
    if (prevSessionSecret === undefined) delete process.env.CRM_SESSION_SECRET;
    else process.env.CRM_SESSION_SECRET = prevSessionSecret;
    if (prevWhatsappToken === undefined) delete process.env.WHATSAPP_TOKEN;
    else process.env.WHATSAPP_TOKEN = prevWhatsappToken;
    if (prevWebhookSecret === undefined) delete process.env.LEAD_WEBHOOK_SECRET;
    else process.env.LEAD_WEBHOOK_SECRET = prevWebhookSecret;
    if (prevMetaToken === undefined) delete process.env.META_ACCESS_TOKEN;
    else process.env.META_ACCESS_TOKEN = prevMetaToken;
    if (prevGoogleLeadKey === undefined) delete process.env.GOOGLE_LEAD_KEY;
    else process.env.GOOGLE_LEAD_KEY = prevGoogleLeadKey;
  }
}

run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
