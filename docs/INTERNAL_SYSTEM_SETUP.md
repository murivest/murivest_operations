# Internal system: dual email, targets, MURIVEST_MASTER and property portfolio

All changes live in `C:\xampp\htdocs\murivest_operations`. Existing visual components and the internal asset register are preserved. The Institutional Operations modules (documents, contracts, vendors, purchase orders, projects, compliance, help desk, expenses, time entries and board meetings) were removed from navigation, routes, UI components and the database schema; staff performance targets remain under **People & Admin**.

## 1. Apply database migrations

Apply the repository migrations in timestamp order, including:

1. `supabase/migrations/20261221000001_dual_email_institutional_features.sql`
2. `supabase/migrations/20261221000002_secure_aliases_storage_property_portfolio.sql`
3. `supabase/migrations/20261222000001_remove_institutional_modules.sql`
4. `supabase/migrations/20261222000002_restore_profile_notify_inquiry.sql`

Deploy `supabase/functions/send-email/index.ts` after the migrations. Run the usual SQL lint/type checks in CI where available.

The retained new tables include:

- `staff_login_aliases`, plus dual-recipient `email_queue` recipient metadata.
- Staff target definitions and actuals (`staff_targets`, `staff_target_progress`).
- `storage_connections`, service-only `storage_connection_credentials`, `storage_files`, `storage_permissions`, `storage_audit_logs` and `storage_sync_jobs`.
- `sanity_property_sources`, `imported_properties` and `property_import_runs`.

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

## 4. Sanity property import

Keep project IDs/tokens in server-only variables shown in `.env.example`. Three configured groups are supported directly: central portfolio, country listings and auction listings. Add more projects through the optional JSON setting without placing tokens in frontend variables.

An administrator with `properties.import` opens **Properties -> Property portfolio -> Import latest listings**. The importer:

- Queries all seven supplied schemas in the defined order: `opportunity`, `property`, `ukProperty`, `uaeProperty`, `sgProperty`, `usProperty`, `auctionProperty`.
- Imports only relevant property fields, Portable Text, finance/lease/fact metrics, media metadata and source-declared attribution; it excludes KYC/buyer payloads.
- Uses the actual project, dataset, type and document ID as the unique provenance key.
- Upserts current records and deactivates records no longer returned by that source.
- Never edits `public.properties` or source Sanity documents.
- Records source errors and import-run counts for diagnosis.

Staff can filter by country, off-market/auction, asset class, status, text and price range. Price ranges require one selected currency, preventing meaningless comparisons across different currencies. Details show all supplied descriptions, metrics, images, lease/fact/auction sections and provenance. Auction attribution uses `sellingParty`/`auctionHouse`; the supplied schemas do not contain a general listing-agent field, so the UI says when attribution was not supplied rather than inventing it.

## 5. Staff performance targets

**People & Admin -> Staff performance targets** is permission-gated by `targets.manage`. Management defines role-specific KPI categories, periods, values and units, and records actuals per employee. The dashboard displays only active targets whose period covers today and only the signed-in employee's actuals.

## 6. Local run and production build

The npm scripts call Vite's JavaScript entry with Node rather than using `node_modules/.bin/vite.exe`; this avoids Windows Device Guard blocking the generated executable shim:

```powershell
cd C:\xampp\htdocs\murivest_operations
bun install
npm run dev
```

Use the URL printed by Vite. Run `npm run build` and `node ./node_modules/typescript/bin/tsc --noEmit` before deployment. Do not bypass Device Guard or run untrusted binary shims.
