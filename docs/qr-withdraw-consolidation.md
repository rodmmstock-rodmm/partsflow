# QR Withdraw consolidation migration

This SQL prepares the PartsFlow Supabase project to host the existing QR Withdraw database objects.

## Scope
- Creates the existing `public.items`, `public.withdrawals`, and `private.settings` shapes.
- Recreates the seven RPCs used by the standalone QR site and PartsFlow backend.
- Keeps the current RPC names and item code primary key, so printed QR URLs do not need to change.
- Preserves anonymous scan/withdraw behavior; admin RPCs still require the existing Admin Key.
- Enables RLS and removes direct browser table access. No table policies are added.

## Deliberately not included
- No production execution.
- No data rows or Admin Key are embedded in this repository.
- No Vercel/Render environment changes or deployment.
- No deletion or pausing of the old `qr-withdraw` Supabase project.

## Source snapshot observed on 2026-12-16
- `public.items`: 169 rows.
- `public.withdrawals`: 95 rows; maximum ID is 104 (IDs are not a row count).
- `private.settings`: 1 row. Its Admin Key is deliberately excluded from repository files and chat output.
- `withdrawals.id` is `GENERATED ALWAYS AS IDENTITY`; import must use `OVERRIDING SYSTEM VALUE`, then reset the identity sequence to the imported maximum ID.
- Source indexes include the primary keys, `withdrawals_created_at_idx`, and `withdrawals_code_idx`.

These are observed counts, not a completed backup. The export query has been read, but a durable restore-tested backup artifact has not yet been produced.

## Cutover requirements
1. Create and verify a separate, recoverable backup of all 169 item rows, all 95 current withdrawal rows, and the single settings row. Keep the Admin Key out of Git; transfer it through a secure secret channel.
2. Apply this SQL to a non-production/staging target first.
3. Import data preserving `items.code`, every `withdrawals.id` and timestamp, and `settings.id=1`. Because the identity is `GENERATED ALWAYS`, use `OVERRIDING SYSTEM VALUE`; then advance the identity sequence to the maximum imported ID.
4. Verify counts and representative rows against the backup; verify the Admin Key without displaying it.
5. Test anonymous scan, item lookup, withdrawal submission, admin item listing/edit/delete, and history access.
6. Update the standalone QR site's public Supabase URL and publishable/anon key, and update PartsFlow backend QR connection variables to the PartsFlow project. Keep the same Admin Key.
7. Cut over only after approval. Keep the old project available for rollback until all tests pass.

## Important
The original QR site is a standalone Vercel project with no connected Git repository visible in the available repository list. Its deployment source/config must be updated separately; this PR alone does not perform that cutover.
