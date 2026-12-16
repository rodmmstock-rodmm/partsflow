# QR Withdraw consolidation migration

This SQL prepares the PartsFlow Supabase project to host the existing QR Withdraw database objects.

## Scope
- Creates the existing `public.items`, `public.withdrawals`, and `private.settings` shapes.
- Recreates the seven RPCs used by the standalone QR site and PartsFlow backend.
- Keeps the current RPC names and item code primary key, so printed QR URLs do not need to change.
- Preserves anonymous scan/withdraw behavior; admin RPCs still require the existing Admin Key.
- Enables RLS and removes direct browser table access. No table policies are added.

## Deliberately not included
- No production SQL execution or data import.
- No data rows or Admin Key are embedded in this repository.
- No Vercel/Render environment changes or deployment.
- No deletion or pausing of the old `qr-withdraw` Supabase project.
- No Supabase Staging/Development Branch will be created; the migration plan uses offline review and a tightly controlled, explicitly approved production cutover.

## Source snapshot observed on 2026-12-16
- `public.items`: 169 rows.
- `public.withdrawals`: 95 rows; maximum ID is 104 (IDs are not a row count).
- `private.settings`: 1 row. Its Admin Key is deliberately excluded from repository files and chat output.
- `withdrawals.id` is `GENERATED ALWAYS AS IDENTITY`; import must use `OVERRIDING SYSTEM VALUE`, then reset the identity sequence to the imported maximum ID.
- Source indexes include the primary keys, `withdrawals_created_at_idx`, and `withdrawals_code_idx`.

These are observed counts, not a completed backup. A durable restore-tested backup artifact has not yet been produced.

## Offline code review (2026-12-16)
- The standalone browser client calls the same six public RPC names defined by the migration: `get_item`, `withdraw`, `admin_items`, `admin_logs`, `admin_upsert_item`, and `admin_delete_item`.
- The PartsFlow backend client calls the four admin RPCs with the expected `p_key` parameter and uses the existing `QR_WITHDRAW_SUPABASE_URL`, `QR_WITHDRAW_ANON_KEY`, and `QR_WITHDRAW_ADMIN_KEY` environment variable names.
- The QR site still builds direct item URLs from its current origin and item code; the intended `https://qr-withdraw.vercel.app/<item-code>` route can therefore be retained.
- The static site config contains a placeholder publishable/anon key, not a deployable credential.
- Review limitation: the new table column constraints have not yet been compared with the original database DDL and actual source values. Do not assume all source rows will import until that comparison is completed. In particular, confirm column types, nullability, maximum lengths, numeric precision, timestamps, and identity behavior.
- Review limitation: code inspection is not a browser/runtime test. Camera scanning, photo scanning, QR route rewrites, anonymous withdrawal, admin CRUD, and mobile behavior remain untested.

## Source schema and value comparison (2026-12-16)
- Read-only inspection was approved with a maximum Egress budget of 0.55 MB. The returned table data payload was 39,933 bytes (about 0.039 MB), excluding `private.settings.admin_key`; schema/definition metadata was also read within the approved scope.
- Source nullability and types match the proposed tables: required text/timestamp/numeric columns are NOT NULL; `withdrawals.id` is bigint GENERATED ALWAYS AS IDENTITY; `qty` is numeric.
- Source constraints and indexes match the proposed migration: item code/name/spec length checks; withdrawal qty/requester/process checks; primary keys; and the two withdrawal indexes.
- Value checks across all 169 items and 95 withdrawals found no NULL or blank required values. Maximum observed lengths: item code 29, item name 29, item spec 14; withdrawal spec 7, requester 18, process 17. Withdrawal quantity range is 1–40. All are within the migration constraints.
- The migration enables RLS on `private.settings`, whereas the source currently has RLS disabled. This is an intentional security hardening; keep direct table access revoked and verify that Admin RPCs continue to work after cutover.
- The identity sequence must be advanced after importing explicit withdrawal IDs (maximum observed ID 104). The current migration file only creates the identity column; the data-import procedure must explicitly reset the sequence after importing.
- Limitation: the row payload returned by the inspection tool was truncated in the assistant's display, so it is not a durable backup and has not been restore-tested. No source rows have been imported.

## No-Staging migration plan
1. Complete offline review of the SQL, RPC signatures, browser client, and backend integration. No Supabase data access is required for this step.
2. Before any database access, present the expected Egress estimate and obtain explicit approval. Create a durable backup of all 169 item rows, all 95 current withdrawal rows, and the single settings row. Keep the Admin Key out of Git and chat; have the user enter it directly into the secure Supabase SQL/secret interface.
3. Compare the backup against the source counts and verify that it can be restored locally or from a generated SQL/CSV artifact before touching PartsFlow. Compare source DDL and actual values with the proposed target schema, including maximum text lengths and numeric ranges.
4. Only after separate explicit approval, apply the reviewed schema and import to PartsFlow Production in a controlled maintenance window. Use a transaction where supported; preserve all item codes, withdrawal IDs and timestamps, and `settings.id=1`. Because the identity is `GENERATED ALWAYS`, import with `OVERRIDING SYSTEM VALUE`, then advance the identity sequence to the imported maximum ID.
5. Verify row counts and representative records against the backup. Verify the Admin Key without printing or logging it.
6. Perform tightly scoped smoke tests with explicit approval. Avoid leaving test withdrawal records in the real history; use a transaction and roll it back if the SQL execution environment supports it. If safe rollback testing cannot be guaranteed, stop and request a decision rather than creating test records.
7. Only after the database is verified and separately approved, update the standalone QR site's public Supabase URL and publishable/anon key, and update PartsFlow backend QR connection variables. Keep the same Admin Key and the existing `https://qr-withdraw.vercel.app/<item-code>` URL format.
8. Deploy the standalone site only after preview review and explicit approval to assign the existing production domain. Keep the old project active and unchanged for rollback until the new path is verified.

## No-Staging trade-off
Without a separate Staging database, end-to-end testing against a fully isolated copy is not available. This reduces recurring cost but increases production-cutover risk. The migration must therefore stop at each approval gate, preserve a verified backup, minimize writes, and retain the old project as the rollback target.

## Important
The original QR site is a standalone Vercel project with no connected Git repository visible in the available repository list. Its deployment source/config must be updated separately; this PR alone does not perform that cutover.
