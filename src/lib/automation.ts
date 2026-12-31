import { getBusiness, linkClientForLead, nextOwner } from "./business";
import { openDealTask } from "./deal-task";
import { COLORS, DAY, due, matches, money, normalizeStage, type Lead } from "./model";
import { sheetsConfigured, updateRowById } from "./sheets-db";
import {
  createActivity,
  createActivityIfNew,
  createLeadIfNew,
  findMemberById,
  getSettings,
  listFollowUps,
  listLeads,
  listMembersRaw,
  listProperties,
  updateFollowUp,
  updateLead,
} from "./sheets-store";
import { ensureWorkspace } from "./workspace";

export const graphVersion = () => process.env.META_GRAPH_VERSION || "v23.0";

export async function sendWhatsApp(
  lead: Lead,
  body: string,
  kind = "outbound",
  dedupe?: string,
  template?: string,
): Promise<string> {
  const record = await createActivityIfNew({
    leadId: lead.id,
    clientId: lead.clientId,
    memberId: lead.memberId,
    kind,
    body,
    status: "Preparing",
    externalId: dedupe ?? null,
  });
  if (!record) return "Already processed";

  let status = "Draft";
  const withinSession =
    !!lead.lastInboundAt && Date.now() - Date.parse(lead.lastInboundAt) < DAY;
  if (
    !lead.demo &&
    lead.phone &&
    (lead.consent || withinSession) &&
    process.env.WHATSAPP_TOKEN &&
    process.env.WHATSAPP_PHONE_ID &&
    (withinSession || template)
  ) {
    try {
      const message = withinSession
        ? { type: "text", text: { body } }
        : {
            type: "template",
            template: {
              name: template,
              language: {
                code: process.env.WHATSAPP_TEMPLATE_LANGUAGE || "en_US",
              },
              components: [
                {
                  type: "body",
                  parameters: [{ type: "text", text: lead.name.split(" ")[0] }],
                },
              ],
            },
          };
      const res = await fetch(
        `https://graph.facebook.com/${graphVersion()}/${process.env.WHATSAPP_PHONE_ID}/messages`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            messaging_product: "whatsapp",
            to: lead.phone.replace(/\D/g, ""),
            ...message,
          }),
          signal: AbortSignal.timeout(15000),
        },
      );
      status = res.ok ? "Sent" : "Failed";
    } catch {
      status = "Failed";
    }
  }

  await updateRowById("Activities", String(record.id), { status });
  if (status === "Sent") {
    await updateLead(lead.id, { lastContactAt: new Date().toISOString() });
  }
  return status;
}

export async function receiveReply(
  lead: Lead,
  body: string,
  externalId: string,
): Promise<string> {
  const saved = await createActivityIfNew({
    leadId: lead.id,
    clientId: lead.clientId,
    memberId: lead.memberId,
    kind: "inbound",
    body,
    externalId,
    status: "Received",
  });
  if (!saved) return "Already processed";

  const prefs = await getSettings();
  const stamp = new Date().toISOString();
  if (/^(stop|unsubscribe|opt out)\b/i.test(body.trim())) {
    await updateLead(lead.id, { consent: false, lastInboundAt: stamp });
    await createActivity({
      leadId: lead.id,
      clientId: lead.clientId,
      memberId: lead.memberId,
      kind: "event",
      body: "Contact opted out. Automated follow-ups are disabled for this lead.",
      status: "Recorded",
      externalId: null,
    });
    return "Opt-out saved";
  }

  const updates: Partial<Lead> = {
    lastInboundAt: stamp,
    unread: true,
    lastFollowupAt: null,
  };
  if (/^(yes|start|opt in)\b/i.test(body.trim())) updates.consent = true;
  if (!prefs.qualify) {
    await updateLead(lead.id, updates);
    return "Reply recorded";
  }

  const catalog = await listProperties();
  const budget = body.match(
    /(?:₹\s*|rs\.?\s*|inr\s*)?(\d+(?:\.\d+)?)\s*(crores?|cr\b|lakhs?|lacs?|l\b)/i,
  );
  const rawBudget = body.match(/(?:budget[\s:₹]*(?:is\s+)?|₹\s*)([\d,]{5,})/i);
  if (budget) {
    updates.budget = Math.min(
      2000000000,
      Math.round(Number(budget[1]) * (/^c/i.test(budget[2]) ? 1e7 : 1e5)),
    );
  } else if (rawBudget) {
    updates.budget = Math.min(
      2000000000,
      Number(rawBudget[1].replaceAll(",", "")),
    );
  }
  const area = body.match(/([\d,]+)\s*(?:sq\.?\s*ft|square feet|sqft)/i);
  if (area) {
    updates.area = Math.min(1000000, Number(area[1].replaceAll(",", "")));
  }
  const rooms = body.match(/(\d+)\s*(?:bhk|bed(?:room)?s?)/i);
  if (rooms) updates.beds = Math.min(30, Number(rooms[1]));
  const place = [...new Set(catalog.flatMap((p) => [p.location, p.city]))].find(
    (p) => p && body.toLowerCase().includes(p.toLowerCase()),
  );
  const namedPlace = body.match(
    /(?:location\s*:\s*|located in\s+|looking in\s+)([A-Za-z][A-Za-z\s-]{1,45})(?:[,.!\n]|$)/i,
  );
  if (place || namedPlace) updates.location = place || namedPlace![1].trim();
  const profile = { ...lead, ...updates };
  if (
    profile.budget &&
    profile.location &&
    profile.beds &&
    lead.stage === "New Leads"
  ) {
    updates.stage = "Qualified";
  }

  const updated = (await updateLead(lead.id, updates)) ?? {
    ...lead,
    ...updates,
  };
  let response = "";
  if (!updated.budget) {
    response = `Thanks, ${lead.name.split(" ")[0]}! What budget do you have in mind? For example, ₹90 lakh or ₹1.5 crore.`;
  } else if (!updated.location) {
    response = `Got it — ${money(updated.budget)}. Which neighborhood would you prefer? Reply with “Location: Whitefield”, for example.`;
  } else if (!updated.beds) {
    response = `How many bedrooms do you need in ${updated.location}? You can also add a minimum area, like “3 BHK, 1500 sqft”.`;
  } else if (prefs.matching) {
    const found = matches(updated, catalog).slice(0, 3);
    response = found.length
      ? `Here are homes that match your requirements:\n\n${found.map((p, i) => `${i + 1}. ${p.name} — ${money(p.price)}\n${p.beds} BHK · ${p.area.toLocaleString()} sq ft · ${p.location}`).join("\n\n")}\n\nWhich home would you like to visit? Your advisor can arrange a convenient time.`
      : "Your requirements are saved. We don’t have an exact match right now; your advisor will help you explore alternatives.";
  } else {
    response =
      "Your property requirements are saved. Your advisor will be in touch with the next steps.";
  }
  return sendWhatsApp(updated, response, "outbound", `reply:${externalId}`);
}

export async function followupLead(
  lead: Lead,
  manual = false,
): Promise<string> {
  const prefs = await getSettings();
  if (!prefs.followup && !manual) return "Paused";
  if (!due(lead, prefs.followupDays)) return "Not due";
  const anchor = Math.max(
    Date.parse(lead.lastContactAt || lead.createdAt),
    Date.parse(lead.lastInboundAt || lead.createdAt),
  );
  const status = await sendWhatsApp(
    lead,
    prefs.followupText.replaceAll("{name}", lead.name.split(" ")[0]),
    "followup",
    `followup:${lead.id}:${anchor}`,
    process.env.WHATSAPP_FOLLOWUP_TEMPLATE,
  );
  if (status !== "Failed") {
    await updateLead(lead.id, { lastFollowupAt: new Date().toISOString() });
  }
  return status;
}

export async function runScheduledFollowupReminders(
  now = new Date(),
): Promise<{ reminded: number; missed: number }> {
  if (!sheetsConfigured()) return { reminded: 0, missed: 0 };
  const [followUps, leads, members] = await Promise.all([
    listFollowUps(),
    listLeads(),
    listMembersRaw(),
  ]);
  const leadById = new Map(leads.map((l) => [l.id, l]));
  const memberById = new Map(members.map((m) => [m.id, m]));
  let reminded = 0;
  let missed = 0;
  const nowMs = +now;

  for (const f of followUps) {
    if (f.status !== "Scheduled" && f.status !== "Snoozed") continue;
    const effectiveAt =
      f.status === "Snoozed" && f.snoozedUntil
        ? f.snoozedUntil
        : f.snoozedUntil || f.scheduledAt;
    const effectiveMs = Date.parse(effectiveAt);
    if (!Number.isFinite(effectiveMs)) continue;

    if (effectiveMs < nowMs - DAY) {
      await updateFollowUp(f.id, { status: "Missed" });
      missed++;
      continue;
    }

    const remindBeforeMs = Math.max(0, f.remindBeforeMins ?? 15) * 60_000;
    if (effectiveMs - remindBeforeMs <= nowMs) {
      const lead = leadById.get(f.leadId);
      if (!lead) continue;
      const dedupeKey = `rem:${f.id}:${effectiveAt}`;
      const created = await createActivityIfNew({
        leadId: lead.id,
        clientId: lead.clientId,
        memberId: f.assigneeId ?? lead.memberId,
        kind: "followup",
        body: `Follow-up reminder: ${f.kind} — ${f.title} (${effectiveAt})`,
        status: "Reminder",
        externalId: dedupeKey,
      });
      if (!created) continue;
      reminded++;

      const withinSession =
        !!lead.lastInboundAt && nowMs - Date.parse(lead.lastInboundAt) < DAY;
      if (
        f.kind === "WhatsApp" &&
        !lead.demo &&
        lead.consent &&
        lead.phone &&
        (process.env.WHATSAPP_FOLLOWUP_TEMPLATE || withinSession)
      ) {
        await sendWhatsApp(
          lead,
          `Hi ${lead.name.split(" ")[0]}, reminder regarding: ${f.title}.`,
          "followup",
          `rem-wa:${f.id}:${effectiveAt}`,
          process.env.WHATSAPP_FOLLOWUP_TEMPLATE,
        );
      }

      const assignee = memberById.get(f.assigneeId ?? lead.memberId);
      if (
        assignee?.personalWhatsapp &&
        assignee.worksheetOptIn &&
        process.env.WHATSAPP_TOKEN &&
        process.env.WHATSAPP_PHONE_ID &&
        process.env.WHATSAPP_FOLLOWUP_TEMPLATE
      ) {
        const phone = assignee.personalWhatsapp.replace(/\D/g, "");
        if (/^\d{8,16}$/.test(phone)) {
          try {
            await fetch(
              `https://graph.facebook.com/${graphVersion()}/${process.env.WHATSAPP_PHONE_ID}/messages`,
              {
                method: "POST",
                headers: {
                  Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`,
                  "Content-Type": "application/json",
                },
                body: JSON.stringify({
                  messaging_product: "whatsapp",
                  to: phone,
                  type: "template",
                  template: {
                    name: process.env.WHATSAPP_FOLLOWUP_TEMPLATE,
                    language: {
                      code: process.env.WHATSAPP_TEMPLATE_LANGUAGE || "en_US",
                    },
                    components: [
                      {
                        type: "body",
                        parameters: [{ type: "text", text: assignee.name.split(" ")[0] }],
                      },
                    ],
                  },
                }),
                signal: AbortSignal.timeout(15000),
              },
            );
          } catch {
            // Advisor reminder is best-effort
          }
        }
      }
    }
  }

  return { reminded, missed };
}

export async function runFollowups(): Promise<{
  processed: number;
  reminded: number;
  missed: number;
}> {
  if (!sheetsConfigured()) return { processed: 0, reminded: 0, missed: 0 };
  await ensureWorkspace();
  const prefs = await getSettings();
  let processed = 0;
  if (prefs.followup) {
    const candidates = (await listLeads()).filter(
      (l) =>
        l.consent &&
        !l.demo &&
        !["Deal Closed", "Deal Cancel"].includes(normalizeStage(l.stage)),
    );
    for (const lead of candidates
      .filter((l) => due(l, prefs.followupDays))
      .slice(0, 40)) {
      await followupLead(lead);
      processed++;
    }
  }
  const reminders = await runScheduledFollowupReminders();
  return { processed, ...reminders };
}

export async function capture(input: {
  name: string;
  email?: string;
  phone?: string;
  source: string;
  externalId: string;
  memberId?: number;
  consent?: boolean;
  demo?: boolean;
  location?: string;
  budget?: number;
  beds?: number;
  area?: number;
}): Promise<Lead | null> {
  await ensureWorkspace();
  const profile = await getBusiness();
  const owner = input.memberId
    ? await findMemberById(input.memberId)
    : await nextOwner(input.location || "");
  const roster = await listMembersRaw();
  const placeholder = roster[0];
  const memberId = owner?.id || placeholder?.id;
  if (!memberId) return null;

  const phone = (input.phone || "").replace(/[^+\d]/g, "").slice(0, 20);
  const email = (input.email || "").slice(0, 250);
  const master = await linkClientForLead({
    name: input.name,
    email,
    phone,
    source: input.source,
    consent: input.consent,
    ownerId: owner?.id ?? memberId,
    location: input.location,
    budget: input.budget,
    beds: input.beds,
    area: input.area,
    demo: input.demo,
  });

  const lead = await createLeadIfNew({
    name: input.name.slice(0, 120),
    email,
    phone,
    source: input.source,
    stage: "New Leads",
    budget: Math.max(0, Number(input.budget) || 0),
    location: input.location || "",
    beds: Math.max(0, Number(input.beds) || 0),
    area: Math.max(0, Number(input.area) || 0),
    memberId,
    color: COLORS[Math.floor(Math.random() * COLORS.length)],
    clientId: master?.id ?? null,
    unread: true,
    consent: input.consent === true,
    demo: input.demo === true,
    externalId: input.externalId,
    lastInboundAt: null,
    lastContactAt: null,
    lastFollowupAt: null,
  });
  if (!lead) return null;

  await createActivity({
    leadId: lead.id,
    clientId: master?.id ?? null,
    memberId,
    kind: "event",
    body: `Lead captured from ${input.source}. Matched to master client #${master?.id ?? "new"}.`,
    status: "Recorded",
    externalId: null,
  });
  await openDealTask(lead, memberId);

  const prefs = await getSettings();
  if (prefs.qualify && lead.consent && lead.phone) {
    await sendWhatsApp(
      lead,
      (
        profile?.whatsappWelcome ||
        `Hi {name}, thanks for your property enquiry at ${profile?.name || "our agency"}! What budget, preferred location, and home size do you have in mind?`
      ).replaceAll("{name}", lead.name.split(" ")[0]),
      "outbound",
      `welcome:${lead.id}`,
      process.env.WHATSAPP_WELCOME_TEMPLATE,
    );
  }
  return lead;
}
