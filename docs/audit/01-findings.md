# EstateFlow CRM audit: findings

Date: 25 December 2026. Branch `main`, commit `0b81ddf`.

Companion files: [02-target-design.md](02-target-design.md) (unification, lifecycle, pipelines, permissions, database) and [03-ux-ai-roadmap.md](03-ux-ai-roadmap.md) (design, AI, automation, dashboards, roadmap).

## 0. Scope and limits

**Method:** static reading of source, type-check, lint, and mock-backed tests. No application code, data or configuration was changed.

**Check results:**
- Type-check: passes.
- Lint: 16 warnings, no errors.
- Tests (mocked Google Sheets): 11 of 12 files that ran pass. `tests/sheets-edge-cases.ts` **fails** at "Demoting an inactive second Admin via member.update must succeed": the request sends role `Staff`, which `member.update` no longer accepts. This reproduces finding C2.
- PostgreSQL-based and browser tests were not run.

**Not verified:**
- The running application was not opened. Starting it launches a background worker ([instrumentation.ts](../../src/instrumentation.ts)) that writes to your live Google Sheet and can send WhatsApp messages. All usability findings come from code.
- `.env`, the live spreadsheet and customer records were not read. Deployment host, real data volume and configured providers are unknown.
- `npm audit`, load testing and penetration testing were not run.
- Large UI files (developer partners, RERA import, home loans, reports) were sampled, not read line by line.
- The pasted prompt stops at "# 16. REAL-W". Sections 16 onward were never received.

**Labels:** *Verified* = read in code. *Inferred* = follows from code, not reproduced. *Proposed* = a recommendation.

## 1. Verdict

| Perspective | Verdict |
|---|---|
| Business | Strong breadth for a developer-inventory broker (units, commission agreements, invoicing, home loans, RERA). Weak on the resale mediator's core: sellers, offers, tokens, post-sale. |
| Human behaviour | Too many places for the same job (follow-ups, tasks, deal tasks; clients, leads). Half of font-size rules are 10px or smaller. |
| Technical | **Not ready for real customer data.** Default admin password in source, broken roles, data leaks to channel partners, non-transactional storage. |
| Commercial | Not yet sellable as SaaS: single workspace, no tenants, no subscriptions, Google Sheets as database. |

## 2. Critical findings (fix before further features)

| # | Finding (Verified) | Evidence | Business impact | Solution | Priority |
|---|---|---|---|---|---|
| C1 | A default administrator with a fixed password is hard-coded, re-created if missing, and cannot be deleted or renamed in the app. | `ensureAdminShahid`, [sheets-store.ts:1839](../../src/lib/sheets-store.ts#L1839); guards at [workspace/route.ts:1234](../../src/app/api/workspace/route.ts#L1234) and [:1368](../../src/app/api/workspace/route.ts#L1368) | Anyone who sees the code, or its git history, can sign in with full access. | Change that account's password now. Remove the literal; bootstrap from a one-time environment variable and force a change at first login. | P0 |
| C2 | The role rename is half applied. Storage accepts `Admin`, `Staff`, `Channel Partner`; the permission system lists `Master`, `Admin`, `Channel Partner`. | [permissions.ts:30](../../src/lib/permissions.ts#L30) vs [sheets-store.ts:700](../../src/lib/sheets-store.ts#L700) | See C2a to C2d. | One canonical set (`MASTER`, `ADMIN`, `PARTNER`), a data migration, one permission resolver. | P0 |
| C2a | "Admin" is still the all-powerful role everywhere on the server. The permission matrix forces it to full access. | [workspace/route.ts:226](../../src/app/api/workspace/route.ts#L226), [AccessControl.tsx:329](../../src/components/AccessControl.tsx#L329) | Choosing "Admin" in the Team access dropdown for a former Staff user gives them **full control**. | As C2. | P0 |
| C2b | "Master" is offered in the Team access dropdown, but saving it is read back as `Staff`. | `member.update` accepts `ROLES`, [workspace/route.ts:1315](../../src/app/api/workspace/route.ts#L1315); `rowToMember` coerces | Promoting someone to Master silently demotes them. A Staff user's dropdown shows "Master". Setting `Staff` is rejected (failing test). | As C2. | P0 |
| C2c | The "Users & team" page requires role `Master`, which no user can ever have. | [CRM.tsx `canOpen`](../../src/components/CRM.tsx#L268) | Nobody can reach the add, edit or password-reset screen. | As C2. | P0 |
| C2d | The "Master" matrix column has no effect, and Staff permissions cannot be edited at all. | `extractPermissionsMatrix`, [sheets-store.ts:1534](../../src/lib/sheets-store.ts#L1534) | The access screen does not do what it shows. | As C2. | P0 |
| C3 | Channel partners receive data they should not see: every developer (GSTIN, PAN), every commission agreement, all units with other buyers' IDs and agreement values, all team contact details, and budgets despite `viewFinancials = false`. The UI hides some of it; the API sends it. | [sheets-workspace.ts](../../src/lib/sheets-workspace.ts) (`units`, `developers`, `commissionAgreements`, `leads`, `members`); `viewReports: true` for partners, [permissions.ts:208](../../src/lib/permissions.ts#L208) | A partner can read your margins and competitors' deals from the browser's network tab. | Scope and strip fields on the server per role. | P0 |
| C4 | Channel partners can book a unit, and hold or un-hold **any** unit, because booking rights are tied to `bookVisits`. Holds record no owner. Booking also creates an `Accepted` quotation. | [units/route.ts `unit.hold`, `unit.book`](../../src/app/api/units/route.ts); `holdUnitAtomic`, `bookUnitAtomic` | A partner can release a colleague's hold or take inventory without approval. | Separate `unit.hold`, `unit.book`, `booking.approve` permissions; store holder and expiry; require approval. | P0 |
| C5 | Deleting a client or lead needs no delete permission. Client deletion also removes loan profiles, applications and vault documents. | `client.delete`, `lead.delete`, [workspace/route.ts:1605](../../src/app/api/workspace/route.ts#L1605) | Any user can permanently destroy their book, including KYC files. No undo. | Archive (soft delete) by default; hard delete for Master only. | P0 |
| C6 | Google Sheets is the live database. Locks exist only inside one server process; there are no transactions, unique keys or foreign keys. IDs are "highest + 1". | [sheets-db.ts `withSheetLock`](../../src/lib/sheets-db.ts#L896), `nextNumericId` | *Inferred:* with two server instances (normal on serverless), duplicate IDs, double bookings and duplicate invoice numbers are possible. A failure halfway leaves partial data. | Move to PostgreSQL. A Drizzle schema already exists but the app does not use it. | P0 |
| C7 | Every workspace load reads every tab except file blobs, and the browser re-polls every 60 seconds per open tab. | `WORKSPACE_TABS`, [sheets-workspace.ts](../../src/lib/sheets-workspace.ts); [CRM.tsx:212](../../src/components/CRM.tsx#L212) | *Inferred:* slows as data grows and hits Sheets rate limits with a few users. | Solved by C6, with per-page queries and pagination. | P1 |
| C8 | Finance events, worksheets and partner profiles are stored as one JSON string in one cell. Photos and documents are stored as base64 rows. | `setSettingJson`, `addFinanceEvent` (keeps only 180), `writeBlobChunks` | Sheets caps a cell at 50,000 characters, so saves can start failing. The download history of sensitive documents is discarded after 180 events. | Real tables; object storage for files. | P0 for audit history, P1 otherwise |
| C9 | README describes PostgreSQL, sample mode and role switching. None matches the code (`privateAccessEnabled()` returns `true`; storage is Sheets). | [README.md](../../README.md), [access.ts:30](../../src/lib/access.ts#L30) | Whoever deploys or maintains this will be misled. Four test or cleanup scripts still import the unused PostgreSQL client. | Rewrite after C6; delete stale scripts. | P2 |

## 3. High and medium findings (Verified unless marked)

| # | Finding | Evidence | Impact | Solution | Priority |
|---|---|---|---|---|---|
| H1 | Manual "Add lead" does no duplicate check; the same person can be entered repeatedly. | `lead.add`, [workspace/route.ts:281](../../src/app/api/workspace/route.ts#L281) | Two advisors chase one buyer. | Look up phone while typing; offer "open existing" or "new enquiry". | P1 |
| H2 | Phone numbers are not normalised. `+919876543210` and `9876543210` are different people. | `findClientByPhoneOrEmail` | Duplicate clients, especially from WhatsApp. | Store E.164 with default country +91; unique index. | P1 |
| H3 | Client edit and lead requirement edit do not update each other. | `client.update`, `lead.requirements` | Matching uses stale budget or location. | One requirement record (see design). | P1 |
| H4 | Two unit APIs with different rules. The UI uses `/api/units`; `/api/operations` still accepts `unit.*`. Only the older one blocks a buyer holding two booked units. | [operations/route.ts:1354](../../src/app/api/operations/route.ts#L1354), [deal-store.ts `moveUnit`](../../src/lib/deal-store.ts#L135) | Rules differ by entry point. | Keep one service; delete the other actions. | P1 |
| H5 | Hold expiry is saved but never enforced. | `holdExpiresAt`: no comparison found | Stock stays blocked forever. | Scheduled release plus warning. | P1 |
| H6 | Deleting a property does not check its units, visits or quotations. | `property.delete`, `deleteProperty` | Orphaned units and broken history. | Block, or archive. | P1 |
| H7 | Follow-up automation relies on an in-process timer; no cron configuration exists in the repo. | [instrumentation.ts](../../src/instrumentation.ts) | *Inferred:* on serverless hosting, reminders do not run unless an external scheduler was set up. | Configure a platform cron for the three automation endpoints. | P1 |
| H8 | A visit "Completed" captures no feedback, interest level or next step. The sheet has an `outcome` column that is never read. | `visit.status`; `rowToVisit` | The most valuable sales information is lost. | Completion form: interest, objection, next follow-up. | P1 |
| H9 | Visit conflicts check the property only, not the advisor or buyer. A 30-minute window on a whole project blocks parallel visits. | `visit.book` | Double-booked advisor; false conflicts on large projects. | Check advisor and buyer; warn on property. | P2 |
| H10 | Matching is all-or-nothing, works on properties not units, and shows no score or reason. | `matches`, [model.ts:358](../../src/lib/model.ts#L358) | Near matches (₹2L over budget) are never suggested. | Weighted score with explanation. | P1 |
| H11 | Login throttling is held in process memory. The session secret falls back to a value derived from the Google private key. Sessions last 12 hours and cannot be revoked by password change. | [session/route.ts](../../src/app/api/session/route.ts), [access.ts:34](../../src/lib/access.ts#L34) | Weak brute-force protection across instances. | Require `CRM_SESSION_SECRET`; shared rate limit; session version per user. | P1 |
| H12 | Times in activity history are written in UTC; "today" is computed in server time. | `followup.schedule`, `visit.book` | Indian users see times 5.5 hours off. | Store UTC, display `Asia/Kolkata`. | P2 |
| H13 | `/api/health` is public and returns raw backend error text. | [health/route.ts](../../src/app/api/health/route.ts) | Leaks configuration detail. | Generic message. | P3 |
| H14 | Client "score" is typed by hand (default 50 or 52). | `client.add`, `linkClientForLead` | Looks intelligent, means nothing. | Compute it, with reasons. | P2 |
| H15 | A bulk assign log reports the number requested, not the number changed. | `client.bulkAssign` | Misleading audit trail. | Log updated IDs. | P3 |

**What works well:** signed webhooks with constant-time comparison; idempotent lead capture by external ID; consent and STOP handling; AES-256-GCM document encryption with checksum; unit release blocks on live invoices and cancels the quotation; mandatory reason on stage moves; drafts are never reported as sent.

## 4. Human behaviour and usability

| Current workflow | Why it hurts | Real-life example | Improvement | Benefit | Priority |
|---|---|---|---|---|---|
| Clients and Lead inbox are separate lists of the same people. | Broker must know which one to open. | Ramesh calls; broker edits budget on the lead, but the client record still shows the old one. | One person page with enquiries as tabs. | One place to look. | P1 |
| Follow-ups, Pending tasks, Deal task IDs, lead `next_followup_at`, and inactivity reminders. | Five "what should I do" lists. | Follow-up marked done but the matching task stays open (tasks are matched by identical timestamp). | One Today list from one table. | Nothing missed. | P1 |
| Add lead, then add requirements, then link client. | Extra steps during a phone call. | Caller gives name and number while broker is driving. | Name or phone only; everything else later. | Faster capture. | P1 |
| Moving a stage requires a typed note. | Friction causes skipped updates or "ok". | Advisor moves 20 leads after an exhibition. | Reason chips, typing optional for forward moves. | Honest pipeline. | P2 |
| Kanban uses HTML5 drag and drop. | It generally does not work on touch screens. | At a site, the card will not move. | "Move to" menu on the card. | Mobile use. | P1 |
| Property form shows about 17 fields. | Slow for a resale flat. | Owner gives only area, locality, price. | Essentials first; rest under "More details". | Listings get entered. | P2 |
| Property requires a ready price and built-up area. | Sellers often have not fixed a price. | "Bhav baad mein batayenge." | Allow "price on request". | No fake numbers. | P2 |
| City defaults to Pune or Bengaluru. | Wrong silently. | A Nashik listing saved under Pune. | Default from business profile; remember last used. | Clean data. | P3 |
| Clients are assigned by owner; a deleted or deactivated owner leaves clients unassigned. | Lost buyers. | Partner leaves; their buyers vanish from everyone's list but Admin's. | Force reassignment on deactivation. | No lost relationship. | P1 |
| No duplicate warning on lead entry. | Accidental duplicates. | Same buyer from a portal and a walk-in. | Live phone lookup. | No double chasing. | P1 |
| No seller record linked to a property. | The broker loses track of owners. | Buyer asks to negotiate; who owns the flat and what is their floor price? | Owner link and listing terms on the property. | Core mediator need. | P1 |
| 505 of 1,018 font-size rules are 10px or less; muted text `#7c837f` on white is about 3.9:1. | Hard to read outdoors. | Price unreadable in sunlight. | Minimum 12px; darken muted text slightly. | Readability. | P2 |
| Technical words: "Deal task ID", "lock version", "norms", "slab". | Confusion. | Error: "Unit lock version mismatch". | "Someone else just updated this unit. Reload." | Fewer support calls. | P3 |

Information that should fill itself: visit form from the lead's shortlist; follow-up assignee from the owner; agreement value from the unit price; developer from the property; city from the business profile.

## 5. Duplicate and unnecessary data

| Module | Field | Issue | Action | Source of truth |
|---|---|---|---|---|
| Lead | name, phone, email | Copied from Client | Reference `contact_id` | Contact |
| Lead, Client | budget, location, beds, area | Two copies that drift | Move to Buyer Requirement (many per contact) | Requirement |
| Lead, Client | consent | Two flags; STOP updates only the lead | One flag with history. **Treat as P0 for messaging compliance** | Contact |
| Client | `stage` column in Sheets | Duplicates lead stage | Drop | Lead/Deal |
| Lead | owner, Client owner | Synced by loops | Contact has owner; lead may override | Contact |
| Lead | `property_interest`, `shortlisted_property_ids`, `unit_id`, `active_unit_id` | Four overlapping links | Shortlist table; booking holds the unit | Shortlist, Booking |
| Lead | `next_followup_at` | Cache of FollowUps | Compute by query | FollowUp |
| Property, Unit | price, area, status/available | Both are sellable | Unit is the only sellable item | Unit |
| Property | `status` and `available` | Two columns for one fact | Derive from units | Unit |
| Unit, Property | `project_name`, `rera_number`, `developer_id` | Copied onto each unit | Read through parent | Property |
| Unit | `list_price` and base + floor rise + PLC + other | Can disagree | Compute total from parts | Unit |
| Quotation, Invoice | bill-to, items, tax | **Keep**: historical snapshot | No change | Document itself |
| Unit | `agreement_value`, commission amount | **Keep** as snapshot, move to Booking | Booking, Commission ledger |
| Member | `phone`, `whatsapp_number` | Often identical | "Same as phone" checkbox | Member |
| Tasks, DealTasks, FollowUps | title, assignee, due, status | Three task systems | Merge into Task with a type | Task |

## Status after the fix pass (25 December 2026, branch `fix/access-and-safety`)

The findings above describe commit `0b81ddf`, before these fixes. Line numbers refer to that version.

| Finding | Status |
|---|---|
| C1 default administrator | Removed from code. **The existing account in your spreadsheet keeps its old password: change it** |
| C2, C2a to C2d roles | Fixed by keeping the stored values and renaming them on screen; no data migration |
| C3 partner data | Partly fixed: commission agreements, developer tax details and other buyers on units are no longer sent. Budgets and team contact details still are |
| C4 partner booking | Fixed for partners. Holds still record no owner, and there is no approval step |
| C5 delete | Clients and leads: Master only. Still a hard delete, not an archive |
| H1, H2 duplicates | Same number with or without country code is matched; duplicate open leads are refused. Stored format unchanged |
| H6 property delete | Blocked while units or scheduled visits exist |
| H12 time zone | New activity entries use IST; "today" on the server is unchanged |
| H13 health endpoint | Fixed |
| Everything else, including C6 to C9 | Open |

Also fixed: CSV formula injection, and sharing a property whose units are all taken.
All 13 mock-backed test files pass, including the new [access-rules.ts](../../tests/access-rules.ts).
