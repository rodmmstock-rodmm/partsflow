# QR Withdraw standalone site

This directory contains a source snapshot of the currently deployed QR Withdraw static site, copied from the Vercel production deployment on 2026-12-16.

## Compatibility requirements
- Keep the existing domain `qr-withdraw.vercel.app` and the existing path format `/<item-code>`. Printed QR codes use this URL format.
- The browser calls the existing RPC names: `get_item`, `withdraw`, `admin_items`, `admin_logs`, `admin_upsert_item`, and `admin_delete_item`.
- Public scanning and withdrawals do not require a user login. The Admin page still prompts for the existing Admin Key.
- `config.js` intentionally contains a placeholder key. Do not deploy this snapshot until the target schema/data are ready and the PartsFlow publishable/anon key is inserted.

## Deployment
Deploy this directory's `src` folder as the project root of the existing Vercel project. Preserve the current custom domain. First deploy to a preview URL and test all flows; assign the existing production domain only after explicit approval and successful end-to-end tests.

No production deployment or environment/domain setting was changed by adding this source snapshot.
