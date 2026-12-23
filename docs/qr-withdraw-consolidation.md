# QR Withdraw consolidation migration

This SQL prepares the PartsFlow Supabase project to host the existing QR Withdraw database objects.

## Scope
- Creates the existing `public.items`, `public.withdrawals`, and `private.settings` shapes.
- Defines six public RPCs used by the standalone QR site and PartsFlow backend, plus the private `private.is_admin` helper.
- Keeps the current RPC names and item-code primary key, so printed QR URLs do not need to change.
- Preserves anonymous scan/withdraw behavior; admin RPCs still require the existing Admin Key.
- Enables RLS and removes direct browser table access. No table policies are added.
- Performs a fail-closed preflight for existing target tables and RPC signatures; it stops rather than reusing or replacing existing objects.
- Revokes privileges only on the three QR tables created by this script; it does not change schema-wide `private` privileges or unrelated PartsFlow objects.

## Deliberately not included
- No production SQL execution or data import.
- No data rows or Admin Key are embedded in this repository.
- No Vercel/Render environment changes or deployment.
- No deletion or pausing of the old `qr-withdraw` Supabase project.
- No Supabase Staging/Development Branch will be created; the migration plan uses offline review and a tightly controlled, explicitly approved production cutover.

## Latest source snapshot verified on 2026-12-22
- `public.items`: 169 rows.
- `public.withdrawals`: 102 rows; minimum ID 9 and maximum ID 111. IDs are not a row count and contain gaps.
- `private.settings`: 1 row (confirmed by a read-only query that selected only `id`; the Admin Key value was not read).
- `withdrawals.id` is `GENERATED ALWAYS AS IDENTITY`; import must use `OVERRIDING SYSTEM VALUE`, then reset the identity sequence to the imported maximum ID.
- Source indexes include the primary keys, `withdrawals_created_at_idx`, and `withdrawals_code_idx`.

These are observed counts. On 2026-12-23, a separate raw-source backup archive was created from the read-only source snapshot and stored in the user's private ChatGPT Library at `/QR Withdraw Backups/qr_withdraw_source_backup_2026-12-23.zip`. The archive contains all 169 raw item rows (including the exact malformed row), all 102 withdrawal rows, a separate normalized target-import item CSV, and a manifest with SHA-256 checksums. The ZIP was reopened and integrity-checked; each member's size and SHA-256 matched the manifest. Archive SHA-256: `ec03fd767e595d1672d6706b6e18f315f4dc66d270bcd98540ade698aa2709aa`. This is a private owner-library artifact and is intentionally not committed to this public repository.

## Admin Key handling — mandatory manual step
- The Admin Key is a secret. Never retrieve it through ChatGPT, paste it into chat, GitHub, an issue/PR, a CSV, a generated artifact, application logs, or a migration file.
- Do not ask an assistant or automation to read, export, or transfer the key.
- When the target `private.settings` table has been created, the owner must transfer the existing key directly between the old and target Supabase dashboards using an owner-controlled secure session and password manager as needed. Insert exactly one row with `id = 1` and the existing key; do not generate a replacement unless the owner explicitly decides to rotate it.
- Prefer the Supabase Dashboard Table Editor for the `private.settings` table. If the dashboard cannot expose the private schema/table, stop and agree on a secure owner-operated method before proceeding; do not fall back to sending the key through chat or committing a SQL statement containing it.
- Verify only that the row exists and that admin authentication succeeds. Never display, query-return, screenshot, log, or otherwise expose the key value during verification.
- The source key remains unchanged and the old project remains active until cutover and rollback readiness are confirmed.

## Automated PostgreSQL validation
- Added `.github/workflows/qr-withdraw-sql-validation.yml`, which starts an isolated PostgreSQL 16 service in GitHub Actions and applies the migration without connecting to either Supabase project.
- The workflow checks the anonymous public RPC path, Admin Key acceptance/rejection using a synthetic CI-only value, direct table privilege isolation, import of explicit identity IDs with gaps, identity sequence reset, and fail-closed behavior on a second migration attempt.
- The workflow also has a separate CSV restore rehearsal job for the checked-in candidate snapshot. This remains an isolated test, not a restore of a separately preserved raw-source backup and not a Production schema inspection.

## SQL safety review (2026-12-22)
- Hardened the migration after review: it now aborts before creating objects if any target table or QR RPC signature already exists in PartsFlow. This avoids silently reusing tables or replacing existing functions.
- Removed the schema-wide `REVOKE` on `private`; only the QR tables created by this migration have direct table privileges revoked. This avoids changing access to unrelated objects in the shared `private` schema.
- Index creation now fails visibly on a name collision rather than silently skipping an index.
- This is a static code-level safeguard only. The preflight has not been run against the target database; the actual target schema remains unverified until a separately approved inspection.

## Offline code review (2026-12-22)
- The standalone browser client calls the six public RPC names defined by the migration: `get_item`, `withdraw`, `admin_items`, `admin_logs`, `admin_upsert_item`, and `admin_delete_item`.
- The PartsFlow backend client calls the admin RPCs with the expected `p_key` parameter and uses the existing `QR_WITHDRAW_SUPABASE_URL`, `QR_WITHDRAW_ANON_KEY`, and `QR_WITHDRAW_ADMIN_KEY` environment variable names.
- The QR site builds direct item URLs from its current origin and item code; the intended `https://qr-withdraw.vercel.app/<item-code>` route can therefore be retained.
- The static site config contains a placeholder publishable/anon key, not a deployable credential.
- Code inspection is not a browser/runtime test. Camera scanning, photo scanning, QR route rewrites, anonymous withdrawal, admin CRUD, and mobile behavior remain untested.

## Source schema and value comparison (2026-12-22)
- Read-only source inspection was previously approved with a maximum Egress budget of 0.55 MB. The earlier 39,933-byte payload related to the then-current snapshot and is not a current complete backup.
- Latest read-only validation confirms the source column types/nullability and proposed table constraints are compatible. Required values across all 169 items and 102 withdrawals passed the latest NULL/blank checks, and observed values are within the proposed length and quantity constraints.
- `withdrawals.id` is bigint `GENERATED ALWAYS AS IDENTITY`; `qty` is numeric. Source primary keys and the two withdrawal indexes match the proposed migration.
- The migration enables RLS on `private.settings`, whereas the source currently has RLS disabled. This is intentional security hardening; keep direct table access revoked and verify Admin RPC behavior after cutover.
- The identity sequence must be advanced after importing explicit withdrawal IDs (latest observed maximum ID 111). The migration file only creates the identity column; the data-import procedure must explicitly reset the sequence after importing.
- The latest direct comparison against the live source identified one malformed `public.items` row that requires explicit normalization for target import. Exact raw values are intentionally excluded from this public repository and must be preserved only in the owner-controlled private backup; the normalized target row remains distinguishable from the raw source record.
- The 2026-12-23 raw-source backup is now preserved separately in the user's private Library, with the malformed row retained byte-for-value in the raw CSV and the normalized target row stored separately. Its ZIP and member checksums were verified. The raw-source archive itself has not yet been run through a separate isolated restore rehearsal; the checked-in normalized candidate snapshot has passed the PostgreSQL 16 restore rehearsal. No source rows have been imported into PartsFlow Production.

## No-Staging migration plan
1. Complete offline review of the SQL, RPC signatures, browser client, and backend integration. No Supabase data access is required for this step.
2. Use the checked-in item and withdrawal CSV exports on `main` as the starting candidate snapshot; PR #273 has been merged and both files were re-fetched and structurally re-validated afterward. Verify every row, column, ID, timestamp, numeric value, and item reference against the source before treating the exports as a backup. The CSV exports do not contain `private.settings`.
3. Completed 2026-12-23: read-only source capture of all 169 raw item rows and 102 withdrawal rows (approved Egress estimate <=0.55 MB). The private Library archive and checksums are recorded above. The raw anomaly is preserved separately from the normalized target-import row. Keep the Admin Key out of Git and chat; transfer it only through the owner-operated manual procedure above after the target table exists.
4. Compare the backup against the source counts and verify that it can be restored locally or from a generated SQL/CSV artifact before touching PartsFlow. Preserve all IDs, timestamps, numeric values, and text exactly.
5. Only after separate explicit approval, apply the reviewed schema and import to PartsFlow Production in a controlled maintenance window. Use a transaction where supported; preserve all item codes, withdrawal IDs and timestamps, and `settings.id=1`. Because the identity is `GENERATED ALWAYS`, import with `OVERRIDING SYSTEM VALUE`, then advance the identity sequence to the imported maximum ID.
6. Verify row counts and representative records against the backup. Verify the Admin Key without printing or logging it.
7. Perform tightly scoped smoke tests with explicit approval. Avoid leaving test withdrawal records in the real history; use a transaction and roll it back if the SQL execution environment supports it. If safe rollback testing cannot be guaranteed, stop and request a decision rather than creating test records.
8. Only after the database is verified and separately approved, update the standalone QR site's public Supabase URL and publishable/anon key, and update PartsFlow backend QR connection variables. Keep the same Admin Key and the existing `https://qr-withdraw.vercel.app/<item-code>` URL format.
9. Deploy the standalone site only after preview review and explicit approval to assign the existing production domain. Keep the old project active and unchanged for rollback until the new path is verified.

## CSV snapshot validation (2026-12-22, offline GitHub file review)
- PR #273 was squash-merged into `main` on 2026-12-22. Merge commit: `17bb1b5e1c7ff36f8f74c1daccf4cde5b8a4b9f1`.
- Re-fetched both CSV files from `main` after the merge and re-validated them offline. `items_rows.csv`: 169 data rows, 4 columns per row, no duplicate item codes; corrected `NSCREW00126` row is `NSCREW00126,HEXAGON SCREW,M6X25,2026-09-26 06:58:02.040396+00`. `withdrawals_rows.csv`: 102 data rows, 8 columns per row, no duplicate withdrawal IDs.
- Cross-checks after merge: all 102 withdrawal item codes exist in the candidate item master; all quantities are positive numeric values; no malformed row widths. The candidate CSV is target-normalized for the one malformed raw source item row described above, so it is not an exact raw-source backup.
- The files on `main` are now the validated candidate snapshot. These checks establish CSV structural consistency only, not a durable backup or proof that the exports are a point-in-time transactionally consistent database backup. The candidate CSVs subsequently passed the isolated PostgreSQL 16 restore rehearsal described below.
- The checked-in candidate CSVs passed an isolated restore rehearsal on 2026-12-22 (PostgreSQL 16): migration applied, 169 items and 102 withdrawals restored, all withdrawal item references resolved, quantities were positive, the normalized `NSCREW00126` target row matched the expected values, ID range 9–111 was preserved, and the next generated identity was 112. The workflow explicitly treats `\\N` as NULL so blank CSV fields remain empty strings. This does not replace a durable raw-source backup: before production import, preserve and verify the exact source rows separately, including the malformed raw source row, and keep `private.settings.admin_key` outside the artifact.

## No-Staging trade-off
Without a separate Staging database, end-to-end testing against a fully isolated copy is not available. This reduces recurring cost but increases production-cutover risk. The migration must therefore stop at each approval gate, preserve a verified backup, minimize writes, and retain the old project as the rollback target.

## Important
The original QR site is a standalone Vercel project with no connected Git repository visible in the available repository list. Its deployment source/config must be updated separately; this PR alone does not perform that cutover.
