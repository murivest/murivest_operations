# Internal system: dual email, targets, MURIVEST_MASTER and property portfolio

All changes live in `C:\xampp\htdocs\murivest_operations`. Existing visual components and the internal asset register are preserved. The Institutional Operations modules (documents, contracts, vendors, purchase orders, projects, compliance, help desk, expenses, time entries and board meetings) were removed from navigation, routes, UI components and the database schema. The company email requests module was also retired. The expanded revenue attribution, commission, compensation, performance and career system lives under **Revenue & Performance** for management and **My Performance** for every employee.

## 1. Apply database migrations

Apply the repository migrations in timestamp order, including:

1. `supabase/migrations/20261221000001_dual_email_institutional_features.sql`
2. `supabase/migrations/20261221000002_secure_aliases_storage_property_portfolio.sql`
3. `supabase/migrations/20261222000001_remove_institutional_modules.sql`
4. `supabase/migrations/20261222000002_restore_profile_notify_inquiry.sql`
5. `supabase/migrations/20261222000003_remove_email_requests.sql` (retires company email requests and drops their permissions/table)
6. `supabase/migrations/20261222000004_revenue_performance_system.sql` (career levels, compensation, revenue sources, invoices/collections, deal revenue, commission ledger/payments, targets, scorecards, reviews, career progressions, compensation records, audit/approvals, RLS/RPCs)
7. `supabase/migrations/20261222000005_revenue_policy_and_deal_audit.sql`
8. `supabase/migrations/20261222000006_deal_stage_and_value_constraints.sql`
9. `supabase/migrations/20261222000007_seed_revenue_training_module.sql` (seeds training module M13)
10. `supabase/migrations/20261223000001_notifications_everywhere.sql` (universal email/app/device notifications; payment, claim, account and revenue workflow alerts)
11. `supabase/migrations/20261223000002_recurring_reminders_and_calendar.sql` (task recurrence, automatic next cycles, recurring outcome/task/target reminders, reminder dedupe log)
12. `supabase/migrations/20261227000001_property_portfolio_documents.sql` (per-property documents and synced document-library assets for the Properties tab)
13. `supabase/migrations/20261228000001_activity_based_inactivity_reminders.sql` (activity-based inactivity reminders using `profiles.last_active_at`)
14. `supabase/migrations/20261228000002_training_privacy_and_md_rank.sql` (per-user training privacy, leaderboard aggregate view, Managing Director highest rank)
15. `supabase/migrations/20261229000001_associate_commission_on_murivest_fee.sql` (Associate Capital Analyst commission on collected Murivest fee; ledger basis/base snapshot)
16. `supabase/migrations/20261230000001_operations_training_course.sql` (module video fields and seeded **Murivest Operations Training** course)
17. `supabase/migrations/20261230000002_training_leaderboard_grants.sql` (leaderboard view grants for authenticated and service_role)
18. `supabase/migrations/20261230000003_fix_leaderboard_rank_partition.sql` (keeps Managing Director out of analyst row-number partition)
19. `supabase/migrations/20270102000001_accounting_system.sql` (internal double-entry accounting system seeded from `Murivest_Group_Accounting.xlsx`: 188-account MV chart of accounts, 54 reporting classes, 19 analysis groups, FX register, workbook journals JV-001 to JV-005, journals/lines/approval/posting/reversal, validation checks, audit log, registers, fixed assets, budgets, period closes, RLS and `accounting.*` permissions)
20. `supabase/migrations/20270102000002_accounting_security_hardening.sql` (blocks direct posting/approval tampering through the data API, preserves posted-line immutability, and makes register upserts work with PostgREST)
21. `supabase/migrations/20270102000003_accounting_grants.sql` (authenticated table/sequence grants matching the RLS policies, service-role grants including `deals` for server reports, and TB snapshot write policy)
22. `supabase/migrations/20270103000001_managing_director_full_authority.sql` (Managing Director has every permission, bypasses permission checks, and may approve/post their own journals)
23. `supabase/migrations/20270104000001_accounting_enterprise_expansion.sql` (legal/KRA/BRS letterhead fields, journal rejection & resubmission, approval rules matrix, enriched append-only audit log, report access log, segregation of duties, trust negative-balance posting control, FX revaluation generator, trust beneficiary ledger view, bank/M-Pesa reconciliation, document vault, accounting alerts/notification log)
24. `supabase/migrations/20270104000002_bank_automatch_reference_optional.sql` (bank/M-Pesa auto-match ranks reference matches without blocking amount/account/date matches)

Deploy `supabase/functions/send-email/index.ts` after the migrations. Run the usual SQL lint/type checks in CI where available.

Staff sessions persist, so inactivity reminders no longer use sign-in time. The client activity tracker updates `profiles.last_active_at` when a signed-in user opens or interacts with the app (at most once per minute, while active), and `run_staff_login_checks()` measures 3-day / 7-day / 14-day / 21-day inactivity from `profiles.last_active_at` (falling back to `created_at` for legacy rows).

Training records are personal per user: `training_progress`, `training_assessments`, `training_course_quiz_results` and `training_course_lesson_progress` are readable only for the signed-in user's own rows (or by the Managing Director with `training.admin`); the public read policy on `training_progress` was removed. The firm `training_leaderboard` view is an aggregate-only security-definer view using roles from `user_roles`, awards 5 points per CRE Terms lesson (and the course's configured points for administrator courses), and assigns the Managing Director the highest rank, Principal, Capital & Investments. Client-side training progress/quiz storage keys are scoped by user id, and training query caches include the user id.

**Murivest Operations Training** (`/app/training/course/murivest-operations-training`) is seeded with eight operational modules (Jiji account setup, agent attribution and commission, Internal System guide, UK property publishing, Kenya property publishing, article publishing, online/social media posting, and client follow-up/reporting). Each module has one lesson (10 points on completion), a quiz section, and a module video field. Administrators paste the unlisted YouTube link on the course page for each module; lesson videos use privacy-enhanced `youtube-nocookie.com` embeds with `rel=0`, `modestbranding=1` and `iv_load_policy=3` to minimise suggested-video distractions. Bootstrap modules start with pending video placeholders until the unlisted links are added.

The retained/new tables include:

- `staff_login_aliases`, plus dual-recipient `email_queue` recipient metadata.
- `staff_targets` / `staff_target_progress` (existing role targets) and `employee_targets` (group, department and individual targets).
- `storage_connections`, service-only `storage_connection_credentials`, `storage_files`, `storage_permissions`, `storage_audit_logs` and `storage_sync_jobs`.
- `sanity_property_sources`, `imported_properties`, `imported_property_documents` and `property_import_runs`.
- `career_levels`, versioned `employee_compensation`, `revenue_sources`, `revenue_invoices`, `revenue_collections`, `deal_revenue`, `commission_ledger`, `commission_payments`, `performance_scorecards`, `performance_reviews`, `career_progressions`, `compensation_records`, `revenue_audit_logs` and `approval_requests`.
- Retired: `email_requests` and all `email_requests.*` permissions (removed from routes, navigation and database).

The OAuth attempts table and encrypted credentials table are deliberately not granted to `authenticated`. Imported properties and remote tokens cannot be edited through browser-side database clients.

## 2. Two staff email addresses with one password

1. In **Settings -> My profile**, or as the Managing Director / an administrator via **People & Admin -> Staff & roles -> Edit**, enter the optional secondary address (normally Gmail).
2. Validation normalises the address, prevents it matching a primary address and prevents cross-staff duplicates.
3. Sign in using either address and the existing primary Supabase Auth password.
4. Primary-email login still goes directly to Supabase. Alias login uses `/api/auth/alias-login`, resolves privately on the server, verifies the password with Supabase, and returns a normal session. It never publishes a primary/alias mapping.
5. Password changes remain one-account operations in Supabase. A reset initiated using a secondary alias goes to the primary address, matching Supabase Auth. The user-facing response is generic to prevent account discovery.
6. `queue_email_to_staff_both` queues a copy for each distinct staff address. The email worker treats both as staff-account messages, so turning off email notifications stops both ordinary copies; mandatory HR alerts retain their intended behaviour. External recipient messages continue to use the external-recipient path.

This does **not** create a second independent password or mailbox account. It adds a second login recipient pointing at the same staff identity.

Add the application origin and `/auth/reset-password` path to Supabase Auth redirect URLs (for example `http://localhost:3000/auth/reset-password` and `https://operations.murivest.com/auth/reset-password`) so password reset links return to the site.

## 3. Microsoft Entra application

Register an application in Microsoft Entra and add these redirect URIs to the **Web** platform:

- Local HTTP testing: `http://localhost:3000/api/microsoft/callback` (change the port if Vite reports another).
- Production: `https://operations.murivest.com/api/microsoft/callback`.

The redirect URI in `.env` must match the URI registered in Entra for the environment you are using. For local testing, add both the local URI in Entra and set `MICROSOFT_REDIRECT_URI` to the local URL; production keeps the production URL.

For a single organisation tenant, set `MICROSOFT_AUTHORITY=https://login.microsoftonline.com/YOUR_TENANT_ID`. For personal Microsoft accounts (the current OneDrive folder is under `C:\Users\MARK\OneDrive`), use `https://login.microsoftonline.com/consumers`. For approved personal and organisation accounts, `common` is supported if the app registration allows it.

Grant delegated Microsoft Graph permissions:

- `User.Read`
- `Files.ReadWrite` (use `Files.ReadWrite.All` only if the Entra registration requires the broader delegated permission)
- `offline_access` (requested as a scope for refresh tokens; it is not a Graph permission entry)

Configure admin consent where corporate policy requires it. Put the client ID and client secret in server-only environment variables. Generate a separate 32-byte encryption key, for example `openssl rand -base64 32`; do not reuse the client secret or a database key.

Set `MICROSOFT_ROOT_PATH=Desktop/MURIVEST_MASTER`. This is the path inside OneDrive relative to the drive root, which maps to the local synced folder `C:\Users\MARK\OneDrive\Desktop\MURIVEST_MASTER`; do not use a Windows absolute path. On first authorised access (and whenever the configured path changes) the backend resolves that path to the folder's item ID, stores it and restricts every subsequent item read and write to that folder tree. A missing or mis-typed root returns an error rather than falling back to the drive root or an invented folder tree.

### OAuth flow

- The UI starts an authenticated `POST /api/microsoft/connect`, which creates a short-lived, single-use server-side attempt, random state and PKCE verifier.
- The returned `GET /api/microsoft/connect` URL validates that attempt and redirects to Microsoft with state, PKCE challenge, OneDrive scopes and `offline_access`.
- `GET /api/microsoft/callback` validates the returned state and HTTP-only attempt cookie, exchanges the code using the client secret and PKCE verifier, loads `/me` and `/me/drive`, resolves the configured company folder, encrypts tokens, and records the safe connection metadata.
- Refresh tokens are rotated and re-encrypted when access tokens approach expiry. Raw tokens never go to the browser or client-readable tables.

### Graph API verification

After connection, test the Graph request directly from a secure backend/test console with a temporary access token - never in frontend code:

```http
GET https://graph.microsoft.com/v1.0/me/drive/root:/Desktop/MURIVEST_MASTER
Authorization: Bearer ACCESS_TOKEN
```

The app itself implements the corresponding live operations:

| Action | Graph operation used |
|---|---|
| List folder | `GET /me/drive/items/{id}/children` |
| Download/preview | `GET /me/drive/items/{id}/content` |
| Small upload | `PUT /me/drive/items/{parentId}:/{name}:/content` |
| Large upload | `POST .../createUploadSession`, then chunk `PUT`s |
| Create folder | `POST /me/drive/items/{parentId}/children` |
| Rename | `PATCH /me/drive/items/{id}` |
| Move | `PATCH /me/drive/items/{id}` with destination `parentReference.id` |
| Delete | `DELETE /me/drive/items/{id}` |

The text attachment is not an inventory and is not imported. Only live OneDrive responses populate the explorer. Staff with contribution rights can create real folders on demand.

## 4. Sanity property import and Studio

Keep project IDs/tokens in server-only variables shown in `.env.example`. Three configured groups are supported directly: central portfolio, country listings and auction listings. Add more projects through the optional JSON setting without placing tokens in frontend variables.

**Properties** in the sidebar, and `/app/properties`, now open on the read-only **Property portfolio** first; the internal asset register remains available on its tab. Signed-in staff access the **Sanity Studio** workspace on the operations site through `/studio` (also linked as **Sanity Studio** under Properties & Deals); it stays on `https://operations.murivest.com/studio` and lists the synchronized property documents and document library, with Import latest from Sanity for staff who have `properties.import`. `STUDIO_URL` points to the operations site Studio.

An administrator with `properties.import` opens **Properties -> Property portfolio -> Import latest listings**. The importer:

- Queries all seven supplied schemas in the defined order: `opportunity`, `property`, `ukProperty`, `uaeProperty`, `sgProperty`, `usProperty`, `auctionProperty`, plus the standalone document types `documentAsset`/`document`.
- Imports property fields, Portable Text or plain-text descriptions, prices and currencies, finance/lease/fact metrics, media metadata and source-declared broker/agent attribution; it excludes KYC/buyer payloads.
- Syncs attached property documents (brochures, business cases, floor plans, linked document assets) into `imported_properties.documents`, and standalone document-library files into `imported_property_documents`.
- Uses the actual project, dataset, type and document ID as the unique provenance key.
- Upserts current records and deactivates records and documents no longer returned by that source.
- Never edits `public.properties` or source Sanity documents.
- Records source errors and import-run counts for diagnosis. Server-side permission checks read the staff role and `role_permissions` directly rather than calling the authenticated-only `has_permission()` RPC.

Staff can filter by country, off-market/auction, asset class, status, text and price range. Price ranges require one selected currency, preventing meaningless comparisons across different currencies. Price bases such as "Price on Application" are preserved when no amount is published. The Properties tab shows document-library files and per-listing document links; detail pages show all supplied descriptions, metrics, images, property documents, lease/fact/auction sections and provenance. Auction attribution uses `sellingParty`/`auctionHouse`; broker/agent details are shown only when supplied by the source.

## 5. Revenue attribution, commission, compensation, performance & career system

Management navigation is under **Revenue & Performance** and employee navigation under **My Performance**. All dashboards read live Supabase data; no dashboard figures are hardcoded.

### Core financial separation

- **Company revenue** = eligible Murivest fee actually collected and verified (never the property transaction value). Partial collections recognise only the verified collected portion; refunds/reversals are new auditable entries. A completed deal or issued invoice is not collected revenue.
- **Employee attributed revenue** = verified collected eligible company revenue × approved attribution share. It is used for revenue-target tracking and contribution performance.
- **Employee commission** = the commission basis in the approved compensation agreement version applicable at the collection date × the approved commission rate. For the **Associate Capital Analyst**, the basis is the eligible collected **Murivest fee** (verified collected company revenue), not attributed revenue; attributed revenue is never used to calculate Associate commission. Other grades use the basis recorded in their agreement (attributed collected revenue by default). Commission ledger snapshots store `commission_basis` and `commission_base_kes` alongside attributed revenue.
- **Retained after employee commissions** = collected company revenue − employee commissions (before other operating expenses and taxes).
- Monetary calculations use integer minor-currency rounding in `src/lib/commission.ts` (`toMinor`/`fromMinor`/`roundMoney`) and immutable SQL snapshots in `commission_ledger`.

### Career grades & compensation

Seeded grade framework: Associate Capital Analyst (commission-only 3%, no fixed salary or retainer), Capital Analyst (3%, guideline KES 55,000–70,000), Senior Capital Analyst (5%, 75,000–100,000), Capital Manager (8%, 100,000–130,000), Senior Capital Manager (10%, 130,000–180,000), Principal, Capital & Investments (15%, KES 180,000+ negotiable). Actual salary is stored in each individual agreement. Agreements are versioned with effective dates; approved terms are immutable and historical commission entries keep their original rate/agreement version.

### Deal contribution & attribution

Six roles are preserved (origination 25%, investor acquisition 10%, client conversion 20%, deal execution 20%, negotiation 10%, closing 15% as starting guidance). Deal originators are permanently recorded. Approved schedules must total 100%, unless management explicitly records a firm-retained unallocated share. Approved allocations are immutable; changes go through `amend_deal_attribution()` with reason and audit history.

### Collections, approvals & payments

Finance records invoices and receipts in **Revenue Collection**, then verifies/disputes them. Verification creates proportional commission ledger snapshots (`verify_revenue_collection()`); reversals create negative auditable entries (`reverse_revenue_collection()`). Commission approval (`approve_commission_entry()`, self-approval blocked) and payment (`record_commission_payment()`, partial/full, reversal supported) are separate permissions. Only verified eligible collections matched to approved attribution and approved compensation generate commission.

### Targets, performance, career & payroll

- Targets & KPIs supports group, department and individual targets plus 100%-total scorecard weights per position; targets are suspended/archived instead of deleted.
- Employee Performance provides the management register and private employee profile view.
- Compensation & Payroll records fixed salary, bonuses, other compensation and deductions separately from commission and work-log earnings; Associates show "Not applicable — commission-based".
- Career Progression tracks documented reviews, recommendations, MD approval and effective date; promotion never automatically changes rates.
- Employee portal: My Overview, My Revenue Contribution, My Deals & Attribution, My Commission, My Targets, My Career Progress, My Wallet (separate categories) and My Statements (CSV/PDF print).
- RLS and security-definer RPCs isolate employee records, protect approved financial records, generate append-only `revenue_audit_logs` and prevent duplicate commission snapshots/payment references.

Training Academy includes **Module 13 - Revenue attribution, commission, compensation & career management**, and Module 1 has been revised to the current Associate terms: 3% commission-based with no fixed salary or retainer, calculated on the collected Murivest fee (attributed revenue is used only for revenue targets), plus versioned approval rules.

## 6. Universal notifications (email + in-app + device)

Every row inserted into `notifications` now automatically queues:
- an email to the staff member's primary address and every registered secondary alias, and
- a device push notification through `push_queue` and the `send-push` edge function.

Staff email delivery is unconditional: `email_notifications` can no longer block delivery, and the email opt-out was removed from the Settings notification tab. No blocking statement is shown in the UI. Deploy the updated `send-email` and notification-related edge functions.

Notifications cover payment recording and payment claims:
- Commission payments (`commission_payments`) notify the staff member and administrators when recorded or reversed.
- Work-log payment claims (`work_log_entries` inserts) notify the staff member and administrators.
- Revenue collections awaiting verification notify finance administrators; verified/disputed/reversed collections notify deal participants and administrators.
- Commission ledger eligibility, approval, rejection and reversal notify the staff member and commission administrators.
- Compensation records/agreements, targets, performance reviews, career/promotion decisions, deals, attribution submissions, invoices, revenue settings, approval requests, staff profile updates and role changes all generate in-app, email and device notifications.
- Existing notifications (tasks, inquiries, appointments, follow-ups, outcomes, training, contacts, social posting, interviews, wallet payments, etc.) automatically inherit email and device delivery through the central notification triggers.

## 7. Recurring tasks, outcomes, targets, reminders & calendar

- Tasks support recurrence: `none`, `daily`, `weekly`, `monthly`, `quarterly` or `annual`, with repeat interval and optional end date. Completing or reviewing a recurring task automatically creates the next occurrence with the next due date (linked via `recurrence_parent_id`) until the end date.
- Recurring outcome briefs automatically create the next cycle when the current cycle is verified as achieved, with the next due date calculated from the frequency.
- `run_recurring_reminders()` is called by `notification-cron` and scheduled every 15 minutes by pg_cron when available. It sends deduplicated notifications (which automatically queue email to both staff addresses, in-app alert and device push) for:
  - Tasks: due tomorrow, due today and overdue.
  - Outcomes: due tomorrow, due today and overdue, including recurring cycles.
  - Active targets (individual, department and group): period start, three days before period end, period end and overdue.
- Reminder dedupe is stored in `recurring_reminder_log` by source, kind and date, so repeated cron runs do not duplicate alerts.
- Tasks and outcomes have **Add to calendar** buttons that download `.ics` files for Outlook, Apple Calendar and Google Calendar. Recurring tasks/outcomes include an `RRULE` recurrence rule, and every calendar event includes `VALARM` reminders one day before and two hours before.

## 8. Local run and production build

The npm scripts call Vite's JavaScript entry with Node rather than using `node_modules/.bin/vite.exe`; this avoids Windows Device Guard blocking the generated executable shim:

```powershell
cd C:\xampp\htdocs\murivest_operations
bun install
npm run dev
```

Use the URL printed by Vite. Run `npm run build` and `node ./node_modules/typescript/bin/tsc --noEmit` before deployment. Do not bypass Device Guard or run untrusted binary shims.

## 9. Internal accounting system (`/app/admin/accounting`)

The internal accounting module digitises `Murivest_Group_Accounting.xlsx` with double-entry journals, KES reporting and report exports delivered to the OneDrive accounting folders under `08_FINANCE_AND_ACCOUNTING`.

- **Chart of accounts & classes:** seeded from the workbook `Key` sheet (`MV-xxxx` codes, reporting classes including sub-classes such as `I-0301G`, 19 analysis groups) and `Setup`/`FX` sheets. Trust bank accounts `MV-1002`/`MV-1003` and trust liabilities `MV-2006` to `MV-2010` are tagged so trust funds are never treated as revenue.
- **Journals:** manual and automated journals are Draft -> Pending Approval -> Posted, must balance (E1) and must have an approver different from the preparer. Posted journals are immutable; corrections use reversal + repost (reversals are restricted to `accounting.reverse`, held by the Managing Director). All changes are recorded in the append-only `accounting_audit_logs` table.
- **Validation checks:** `accounting_validation_checks()` returns E1 (unbalanced trial balance), E2 (missing reporting key/analysis group), E3 (account not in chart), E4 (blank reporting class), E5 (duplicate keys) plus warnings for unbalanced drafts, missing FX rates, unposted journals and negative trust balances.
- **FX:** monthly FX rates (KES per unit) convert every foreign currency line to KES; foreign lines without a rate fail validation.
- **Automation:** `/api/accounting/sync` can sync Sanity property records into `accounting_external_links` and the `properties` register without duplicates, and generate idempotent posted journals from approved commissions (`commission_ledger`), recorded/reversed commission payments (`commission_payments`), salary/bonus compensation accruals and payments (`compensation_records`), issued revenue invoices with optional VAT (`revenue_invoices`, posting receivable `MV-1020`, revenue and output VAT `MV-2011`), verified revenue collections (`revenue_collections`, settling `MV-1020` when linked to an invoice), operational register entries that carry `debit_account_code`/`credit_account_code` payload fields (expenses, lettings, rent collection, auctions, tax, distributions, other) and monthly fixed-asset depreciation (`accounting_depreciation_journal`). Idempotency keys prevent duplicate journals on re-runs.
- **Reports & OneDrive folders:** `/api/accounting/reports/export` builds PDF, Excel (`.xls`) or CSV files for the CFO dashboard, income statement, monthly income statement, balance sheet, cash flow, trial balances, general ledger, journal listing, budget vs actual, cost breakdown, commission statement, AR/AP aging, payroll, tax, bank/trust reconciliation, fixed assets, investor distributions, profitability, closing checklist and checks report. Downloads always work in the browser; when running on the local Windows/OneDrive host, files are written directly to `C:\Users\MARK\OneDrive\Desktop\MURIVEST_MASTER\08_FINANCE_AND_ACCOUNTING\<folder>` (override with `ACCOUNTING_REPORT_LOCAL_ROOT`); otherwise the server uploads to the connected Microsoft OneDrive account using `MICROSOFT_ROOT_PATH`. Folder mapping: `01_Company_Financials`, `02_PnL_Statements`, `03_Cashflow`, `04_Budgets`, `05_Cost_Breakdowns`, `06_Commissions`, `07_Invoices`, `08_Tax`, `09_Payroll`, `10_Investor_Distributions`, `11_Financial_Models`.
- **Permissions:** `accounting.view`, `accounting.create`, `accounting.approve`, `accounting.post`, `accounting.reverse`, `accounting.manage`, `accounting.reports`, `accounting.payroll`, `accounting.commission`, `accounting.audit`, `accounting.import`, `accounting.export`. **The Managing Director holds full administrative and CRUD authority over all accounting records and all inputted operational data**, including creating, editing, approving, posting, reversing and deleting unposted journals (including their own journals — the self-approval segregation restriction does not apply to the Managing Director), managing the chart of accounts, registers, fixed assets, budgets, FX rates, settings, period locks and reports. Posted journals remain immutable for audit integrity and are corrected via reversal + repost even by the Managing Director. Operations Administrator has accounting permissions except reversal; Secretariat, Country Office Manager and Senior Advisor have view/reports/export.
- **Locks & close:** month lock (`accounting_settings.month_locked_through`) and year lock block posting into closed periods; the Month Close tab records readiness checks and locks a period when closed.
- **KRA / BRS compliant PDF letterhead:** every PDF export now carries the Murivest logo and a letterhead with legal name, entity type, KRA PIN, BRS registration number, VAT registration, registered office, contacts and report control reference; every page footer repeats the company/PIN/BRS/confidentiality and page number. Excel/CSV exports include the same company, KRA PIN, BRS and compliance header lines. The standard compliance statement covers the Kenyan Companies Act 2015 (where applicable), IFRS for SMEs / accrual basis, KRA taxes (VAT 16%, PAYE, NSSF, SHIF, Affordable Housing Levy, withholding tax, corporate tax 30%), BRS records and real-estate trust/letting/auction policies. Legal details are editable in **Setup & FX → Legal & statutory letterhead**; values default to "Registration pending" until the actual KRA PIN/BRS numbers are entered. Reports log export access in `accounting_report_access_logs`.
- **Charts & analytics (`Charts & Analytics` tab):** drillable revenue donut (division/country/service line), commission donut (gross/30% deduction/net), expense composition donut, cash/trust rings and trust coverage radial, AR/AP/rent/commission aging rings and bars, radial progress rings (close, bank/trust reconciliation, budget, payroll, tax), gauges (reconciliation health, journal balance health, budget variance, cash runway), cash-flow and P&L waterfalls, budget-vs-actual bullets, monthly expense heatmap, profitability heatmap, cost treemap, Sankey cash/commission flow, KPI sparklines, period/division/country filters, saved views and comparison selector. Every chart shows as-at date, period, KES currency, source and freshness; has Chart/Table toggle, Explain-this-number lineage, PDF/Excel/CSV export, and click-through to filtered ledger lines with source document, property/Sanity, client and employee links.
- **Advanced controls:** journal rejection with reason and resubmission; segregation of duties (preparer ≠ approver ≠ poster, with MD override); approval rules matrix; trust bank negative-balance prevention at posting; trust beneficiary ledger view; FX revaluation draft journal generator (`MV-4091`/`MV-6706`); bank/M-Pesa/payment-gateway CSV statement import, auto-match and unmatched queue (`Bank Reconciliation` tab); document vault with SHA-256 hash and retention (`Document Vault` tab); accounting alert scan with Info/Warning/Critical severity, in-app/email/device push routing and acknowledgement (`Alerts & Logs` tab); immutable enriched audit trail with actor role/source/correlation ID; report access log; integration log.
