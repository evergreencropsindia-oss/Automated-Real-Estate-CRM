# EstateFlow: UX, AI, automation, dashboards and roadmap

All items are **proposed**. No AI or LLM integration was found in the code; "qualification" today is pattern matching.

## 1. Accent colour (needs your approval)

Existing palette in [globals.css](../../src/app/globals.css): green `#167a54`, deep green `#126a49`, ink `#202824`, muted `#7c837f`, line `#e4e8e5`, background `#f7f8f7`, plus pale sage tints and lilac, peach and amber status colours.

| | |
|---|---|
| Name | Iris |
| HEX / RGB | `#5B4BC4` / 91, 75, 196 |
| Why | A cool contrast to the greens, in the same family as the existing lilac `#aaa0e1`; not currently used in the CSS |
| Contrast (calculated) | About 6.5:1 with white, 6.1:1 on `#f7f8f7`; passes AA for text |
| Use for | AI suggestions, match scores, "recommended next action", one selected highlight |
| Do not use for | Primary buttons, success/paid/available states, errors, large backgrounds, print documents |

Add it as `--accent-ai` only. Pair it with an icon or label so colour is not the only signal.

UX changes within the current design: progressive forms, inline validation, quick actions (call, WhatsApp, follow-up) on each row, confirm-before-delete with undo, "Move to" menu on Kanban cards, breadcrumbs on property and contact pages, loading and empty states.

## 2. AI features

Build these **after** the P0 fixes: an assistant on top of the current data scoping would repeat the leaks.

Approach: a server-side model API (for example Claude) with tool calls into the same permission-checked services the UI uses; no direct database access; structured output; human confirmation before any write or send. Cost below is relative, since volumes are unknown.

| Feature | Business problem | Data needed | Technology | Cost | Priority | Risk |
|---|---|---|---|---|---|---|
| Lead scoring | Whom to call first | Budget, timeline, last contact, visits, offers | **Rules**, with visible reasons | Nil | High | Biased if based on personal traits; do not use them |
| Property recommendation | Near matches missed | Requirements, units | Weighted **rules**; model only to phrase the reason | Nil–low | High | Stale availability: check at send time |
| Follow-up drafts | Writing takes time | Last activities | LLM draft, user sends | Low | High | Wrong facts; consent |
| Conversation summary | Notes are unstructured | Call/meeting notes | LLM to fields, user confirms | Low | High | Invented details: show source sentence |
| Property descriptions (English, Hindi, Marathi) | Marketing effort | Verified fields only | LLM | Low | Medium | Invented amenities: constrain and review |
| Natural-language search | Filters are slow | Units, leads | LLM to a fixed filter schema | Low | Medium | Never generate raw queries |
| Sales copilot | "What today?" | All scoped services | LLM with read tools | Medium | Medium | Leakage, prompt injection from lead text |
| Deal risk detection | Stalled deals | Stages, tasks, documents, payments | **Rules** | Nil | High | Alert fatigue |
| Analytics | Which source works | History | SQL; forecasts labelled as estimates | Nil | Medium | Too little data to predict |
| Document intelligence | Manual checking | Vault files | OCR plus classification, human verify | Medium–high | Low | Sends KYC to a third party; needs consent |
| Voice entry | Typing while travelling | Speech | Phone dictation into the summary feature | Low–medium | Low | Mixed-language errors |

"Agents": you do not need eight. Use scheduled rules for monitoring and one assistant with tools. Add a separate agent only when a workflow proves it needs one.

## 3. Rule-based automation

Common to all: one unique key per (rule, record, period) to prevent repeats; three retries then a visible failed item; every run logged; run by a platform cron.

| Trigger → condition | Action | Recipient | Approval | Benefit |
|---|---|---|---|---|
| Lead created | First-call task due in 30 min | Owner | No | Speed to lead |
| No activity N days, open lead | Draft follow-up, flag inactive | Owner | To send | No forgotten buyer |
| Follow-up overdue 24h | Escalate | Admin | No | Accountability |
| Phone matches existing contact | Attach enquiry, notify | Owner | Merge only | No duplicates |
| Visit tomorrow | Confirmation draft | Owner | To send | Fewer no-shows |
| Visit time passed, not closed | Ask for feedback | Owner | No | Captured intent |
| Hold past expiry | Release unit | Holder, Admin | No | Stock freed |
| Booking approved | Unit → Booked, reference, receipt, checklist | Buyer owner, Admin | Already approved | No manual sync |
| Document missing N days | Reminder | Owner | To send to client | Faster closure |
| Deal closed won | Commission entry, 7/30/180-day check-ins | Admin, owner | Payout needs approval | Money and referrals |
| Listing or agreement expiring | Renewal task | Owner | No | No lapsed mandate |
| Daily 8 am | Today summary | Each user | Opt-in | Clear start |

## 4. Dashboards (same layout and widgets)

Lead each with an action list, then numbers. Every number opens the filtered records.

| Dashboard | Show | Drop or demote |
|---|---|---|
| Master | Active organisations and users, usage, failed jobs, webhook errors, subscription revenue (after billing exists) | Vanity totals of leads across tenants |
| Admin | Today and overdue follow-ups, visits, offers awaiting reply, bookings pending approval, expiring holds, commission receivable and payable, conversion by source | Source donut as a headline item |
| Partner | My today list, my visits, my deals, commission earned and pending, newly available matching units | Company finance, other partners |

## 5. Roadmap

Estimates assume one experienced developer and are rough; they are not commitments.

| Stage | Contents | Estimate | Exit check |
|---|---|---|---|
| **0. Contain** (now) | Change the default password; remove it from code (C1); one role model (C2); strip partner data (C3); restrict booking and delete (C4, C5) | 1–2 weeks | Tests per role for every route |
| **1. Foundation** | PostgreSQL migration, file storage, cron, phone normalisation, audit log | 4–6 weeks | Reconciliation passes |
| **2. Core workflow** | Contact plus requirements, unified properties, one task list, visit feedback, duplicate warning | 4–6 weeks | A call logs in under 30 seconds |
| **3. Deal money** | Sellers and listings, offers, token and booking approval, partner commission | 4–6 weeks | Full resale deal end to end |
| **4. Intelligence** | Scoring, matching, risk rules, drafts, summaries, search | 3–5 weeks | Permission tests on every AI tool |
| **5. SaaS** | Organisations, subscriptions, onboarding, backups, monitoring, DPDP consent and retention | 6–8 weeks | Second tenant isolated |

## 6. Decisions I need from you

1. Is this for one brokerage, or will you sell it to several? This decides whether tenancy goes into stage 1 (recommended if there is any chance).
2. Which current Staff users should be full Admin?
3. Approve PostgreSQL as the store?
4. Is your main business developer inventory or resale? This sets the order of stages 2 and 3.
5. Approve the Iris accent?
6. Send the missing part of the prompt from section 16.
