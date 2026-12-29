# EstateFlow: target design

Everything here is **proposed** unless marked existing. Nothing has been implemented. Findings are in [01-findings.md](01-findings.md).

## 1. Unified property and unit management

### Current
- `Properties` is a flat listing with its own price, beds, area and `available` flag.
- `Units` points at a property and has its own price, area and status.
- The "Property inventory" page is hidden (`canOpen` returns `false`), yet "Unit inventory" tells the user to "Create a property in Property inventory" ([Units.tsx](../../src/components/operations/Units.tsx)). With zero properties this is a dead end from that page.
- Lead matching and visits use properties; booking uses units. Selling every unit does not mark the property unavailable.

### Recommended
One module, **Properties**. Two kinds in one table:
- `STANDALONE` (resale flat, plot, single shop): the system creates exactly one unit behind the scenes. The user never sees the word "unit".
- `PROJECT` (building, complex, plotted layout): many units with tower and floor.

Because every sellable thing is a unit, matching, visits, offers, booking and commission have one code path.

```mermaid
erDiagram
  CONTACT ||--o{ PROPERTY_OWNER : owns
  PROPERTY ||--o{ PROPERTY_OWNER : has
  DEVELOPER |o--o{ PROPERTY : builds
  PROPERTY ||--|{ UNIT : contains
  PROPERTY ||--o{ DOCUMENT : has
  UNIT ||--o{ DOCUMENT : has
  CONTACT ||--o{ REQUIREMENT : wants
  CONTACT ||--o{ LEAD : raises
  LEAD ||--o{ DEAL : becomes
  UNIT ||--o{ DEAL : subject_of
  UNIT ||--o{ VISIT : shown_in
  DEAL ||--o{ OFFER : negotiates
  DEAL |o--o| BOOKING : reserves
  BOOKING ||--o{ PAYMENT : receives
  BOOKING ||--o{ COMMISSION : earns
```

**Property level:** name, kind, category, location, developer, RERA number, amenities, photos, possession.
**Unit level:** number, tower, floor, configuration, carpet and built-up area, facing, furnishing, price parts, status.
**Listing terms** (standalone and resale): owner, asking price, negotiable floor price (restricted), exclusive or not, validity, commission terms.

### UI workflow (existing components and styles)
1. Properties page: current card grid. Each card shows "12 of 40 available".
2. "Add property": pick kind, then essentials only.
3. Property page tabs: Overview, Units, Interested buyers, Visits, Deals, Documents, Performance.
4. Units tab: existing `UnitMatrix` and table, filters, multi-select bulk update (price, status), CSV/Excel import with a preview of errors.

### Migration and compatibility
1. Back up the spreadsheet (copy it) and record row counts.
2. Import into PostgreSQL keeping old IDs.
3. Properties with units become `PROJECT`. Properties without units become `STANDALONE` with one generated unit copying price, area and availability.
4. Repoint visits and quotations to unit IDs; keep `property_id` for one release.
5. Old `/api` actions map to new services during that release.
6. **Rollback:** keep the sheet read-only and untouched until reconciliation passes; switch the storage flag back if it fails.

**Risks:** properties that are really several flats; `available=false` with no reason (map to "On hold" and review); visits on project properties have no unit (leave unit empty); photos need moving out of base64 rows.

## 2. Lifecycle coverage

Legend: **Done**, **Partial**, **Missing**, **Wrong** (exists but behaves incorrectly).

| Phase | Status | What exists | Gaps |
|---|---|---|---|
| 1 Lead generation | Partial | Meta, Google, website, portal, WhatsApp, RERA, manual | Referral has no referrer; no walk-in, partner or exhibition source in `SOURCES` |
| 2 Qualification | Partial | Budget, location, beds, area; WhatsApp regex extraction | Purpose, timeline, financing, priority |
| 3 Relationship | Partial | Activities, notes, call log, tags | Relationship strength, previous transactions, referrals |
| 4 Seller and property onboarding | **Missing** | "Seller" client type; property photos | Owner link, asking/floor price, agreement, validity, documents, verification |
| 5 Buyer requirements | Partial | One requirement per record | Multiple requirements, range, must-haves, history |
| 6 Matching | Partial | Exact filter | Score, reasons, units, alternatives |
| 7 Sharing | Partial | WhatsApp text | Shortlist compare, brochure PDF, share link, history |
| 8 Follow-ups | Partial, **duplicate** | Schedule, snooze, complete, missed | Merge systems; next-action hints |
| 9 Site visits | Partial | Book, complete, cancel | Reschedule, confirm, feedback, multi-property trip, unit |
| 10 Negotiation | **Missing** | Only a stage name | Offers, counter-offers, validity, approval |
| 11 Booking and token | **Wrong** | Unit booking, release | No token amount, receipt for token, refund; no approval; partners can book |
| 12 Documents | Partial | Encrypted vault for home-loan clients with consent | Seller, property and booking documents; versions; checklist per deal |
| 13 Closure | Partial | Deal closed, unit sold | Registration details, final price approval, payment completion |
| 14 Commission | Partial | Developer agreements, slabs, TDS, invoices, receipts | Seller and buyer brokerage, partner payout and sharing |
| 15 Post-sale | **Missing** | None | Check-ins, referrals, resale opportunity |

### What to ask when
| When | Mandatory | Optional or later |
|---|---|---|
| New lead | Phone (or email); name may be "Unknown" | Source (preselect last used) |
| Qualify | Buy or sell, locality, budget band | Configuration, timeline, loan, purpose |
| Before visit | Unit, date, time | Note |
| Booking | Unit, agreement value, token amount and mode | PAN and KYC documents |
| Closure | Final value, registration date | Feedback |

## 3. Pipelines

**Existing:** one `stage` on the lead mixes lead, deal and booking: New, Contacted, Interested, Site visit, Negotiation, Booked, Agreement, Registration, Deal closed, On hold, Cancelled. Forward jumps of any size are allowed ([deal-rules.ts](../../src/lib/deal-rules.ts)). Forecast probabilities differ between code (`STAGE_PROBABILITY`) and README.

**Proposed:** three connected records. One buyer may have several deals.

### Lead: New → Contacted → Qualified → Closed
Outcomes: On hold, Not interested, Invalid, Lost. "Matched", "shared" and "visit done" are **events** shown as badges, not stages to drag through.

### Deal: Interested → Visit done → Offer → Negotiation → Offer accepted → Token pending → Booked → Documentation → Registration → Closed won
| Transition | Who | Required | Automatic |
|---|---|---|---|
| to Visit done | Owner | Completed visit with feedback | Next follow-up |
| to Offer | Owner or partner | Amount, validity | Expiry reminder |
| to Offer accepted | Admin | Seller confirmation | Token task |
| to Booked | Admin approves | Token payment recorded | Unit → Booked, receipt |
| to Documentation | Owner | Checklist created | Missing-document reminders |
| to Closed won | Admin | Registration details | Unit → Sold, commission accrued, post-sale tasks |
| to Closed lost or Cancelled | Owner; Admin if booked | Lost reason | Release unit, refund task |
| Reopen Closed won | Master | Reason | Audit, commission reversal |

### Unit: Available → Held → Booked → Sold
Extra states: Blocked, Under verification, Unavailable. "Booking cancelled" is a history event, not a unit state.

Rules: one active booking per unit (database unique index); holds have owner and expiry; Sold never returns to Available except by Master with reason; every change writes history.

## 4. Roles and permissions

**Existing:** Admin (full), Staff (limited, not editable), Channel Partner. See findings C2 to C5.

**Proposed:** Master (platform owner), Admin (runs one business), Channel Partner. Your current `Staff` users become **Admin with restricted permissions**; decide person by person during migration, since mapping them automatically to full Admin would escalate access.

Key: ✔ all records, **O** own or assigned only, **A** needs approval, — none.

### Permission matrix (M / Admin / Partner)
| Module | View | Create | Edit | Delete | Archive | Assign |
|---|---|---|---|---|---|---|
| Organisations, plans | ✔/—/— | ✔/—/— | ✔/—/— | ✔/—/— | ✔/—/— | ✔/—/— |
| Users and partners | ✔/✔/O | ✔/✔/— | ✔/✔/O | ✔/—/— | ✔/✔/— | ✔/✔/— |
| Contacts, leads | ✔/✔/O | ✔/✔/✔ | ✔/✔/O | ✔/—/— | ✔/✔/— | ✔/✔/— |
| Properties, units | ✔/✔/approved only | ✔/✔/A | ✔/✔/— | ✔/—/— | ✔/✔/— | ✔/✔/— |
| Seller details, floor price | ✔/✔/— | ✔/✔/— | ✔/✔/— | ✔/—/— | ✔/✔/— | — |
| Visits, follow-ups | ✔/✔/O | ✔/✔/O | ✔/✔/O | ✔/✔/— | ✔/✔/— | ✔/✔/— |
| Deals, offers | ✔/✔/O | ✔/✔/O | ✔/✔/O | —/—/— | ✔/✔/— | ✔/✔/— |
| Bookings, payments | ✔/✔/O | ✔/✔/A | ✔/A/— | —/—/— | ✔/—/— | — |
| Commission | ✔/✔/O | ✔/✔/— | ✔/A/— | —/—/— | — | — |
| Documents | ✔/✔/O | ✔/✔/O | ✔/✔/— | ✔/—/— | ✔/✔/— | — |

| Action | Master | Admin | Partner |
|---|---|---|---|
| Approve / reject booking, listing, discount | ✔ | ✔ | — |
| Export | ✔ | ✔ (logged) | — |
| Share property | ✔ | ✔ | approved properties |
| Upload | ✔ | ✔ | own leads |
| Download documents | ✔ | ✔ (logged) | own uploads |
| Manage settings | platform | own business | own profile |

**Enforcement:** one `authorize(user, action, record)` function used by every route and every read; organisation ID on every row; field-level stripping; no user can grant a permission they lack; append-only audit log.

## 5. Database

### Existing
About 30 spreadsheet tabs listed in `SHEET_SCHEMAS` ([sheets-db.ts](../../src/lib/sheets-db.ts)). All values are text. No constraints or indexes. [schema.ts](../../src/db/schema.ts) holds an older PostgreSQL design that the app no longer reads; compare it field by field before reuse.

### Proposed tables
`organizations, users, role_permissions, contacts, contact_roles, requirements, properties, property_owners, units, leads, deals, deal_stage_history, offers, bookings, payments, visits, tasks, activities, shortlists, documents, commission_rules, commission_entries, quotations, invoices, receipts, notifications, audit_log`, plus the existing loan and RERA tables. No separate buyer, seller or channel-partner tables.

**Buyer and seller as one Contact:** a resale seller is often the next buyer, so one record with roles avoids duplicates. The cost is that seller-only data (floor price) needs its own restricted table; hence `property_owners`.

### Constraints and indexes
- Unique `(org_id, phone_e164)` on contacts.
- Unique `(property_id, tower, unit_no)`.
- Unique `unit_id` on bookings where status is active.
- Unique `(org_id, invoice_number)`; unique `(source, external_id)` on leads.
- Indexes: `(org_id, owner_id, stage)` leads; `(assignee_id, status, due_at)` tasks; `(org_id, status, price)` units; `(unit_id, scheduled_at)` visits; `(contact_id, created_at)` activities.
- Money as integer rupees; timestamps `timestamptz`; `created_at, updated_at, created_by, archived_at` everywhere.

### Migration and rollback
1. Put a repository interface in front of the store.
2. Create the schema with versioned Drizzle migrations.
3. Write an importer with a dry run that reports duplicates, orphans and bad values.
4. You review duplicate merges; nothing merges automatically.
5. Freeze writes, import, reconcile counts and money totals, switch.
6. Rollback: point the flag back to Sheets; writes made after switching must be re-exported, so keep the first window short.
