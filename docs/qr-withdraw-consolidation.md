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

## Cutover requirements
1. Create and verify a separate, recoverable backup of all 169 item rows, all current withdrawal rows, and the single settings row. Keep the Admin Key out of Git.
2. Apply this SQL to a non-production/staging target first.
3. Import data preserving `items.code`, every `withdrawals.id` and timestamp, and `settings.id=1`. After importing explicit withdrawal IDs, advance the identity sequence to the maximum ID.
4. Verify counts and representative rows against the backup; verify the Admin Key without displaying it.
5. Test anonymous scan, item lookup, withdrawal submission, admin item listing/edit/delete, and history access.
6. Update the standalone QR site's public Supabase URL and publishable/anon key, and update PartsFlow backend QR connection variables to the PartsFlow project. Keep the same Admin Key.
7. Cut over only after approval. Keep the old project available for rollback until all tests pass.

## Important
The original QR site is a standalone Vercel project with no connected Git repository visible in the available repository list. Its deployment source/config must be updated separately; this PR alone does not perform that cutover.
