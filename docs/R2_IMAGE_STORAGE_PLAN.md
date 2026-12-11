# PartsFlow Cloudflare R2 image storage

## Scope and safety
This integration is opt-in. Existing deployments continue to use Supabase
Storage unless `PARTSFLOW_IMAGE_STORAGE_PROVIDER=r2` is explicitly configured
for new uploads. Each image record stores its own `image_storage` provider.
Supabase Database/Auth remain unchanged apart from the additive image-provider
metadata migration. This PR does not migrate historical images, read or
download Supabase Storage objects, or delete source files.

## Private Worker gateway
R2 is accessed only through the separate `partsflow-r2-gateway-preview`
Cloudflare Worker and its bucket binding. The existing
`partsflow-image-cache` Worker is not changed. The R2 bucket remains private;
no public bucket or `r2.dev` access is enabled.

The backend uses:
- `R2_WORKER_URL`: HTTPS URL of the private Worker gateway.
- `R2_GATEWAY_SECRET`: shared secret stored only in backend Preview env and
  the Worker secret store; never in browser variables or source control.
- `R2_PRESIGNED_URL_TTL_SECONDS=3600`: short-lived signed GET lifetime.
- `PARTSFLOW_IMAGE_STORAGE_PROVIDER=r2`: selects R2 for new image uploads.
- Per-record `image_storage` selects the read provider for existing images.
  The migration adds this field to Part, ToolingItem, ToolEquipment and
  Employee with default `supabase`, preserving every existing image source.

Backend PUT/HEAD requests require the shared bearer secret. Browser GET URLs
are HMAC-signed and expire. Only `drive-source/` object keys are accepted;
uploads must be `image/*`. Responses are private and not shared-cacheable.

## Preview rollout
The Worker is deployed as `partsflow-r2-gateway-preview` and is separate from
the existing cache Worker. Its R2 binding targets only
`partsflow-image-backup`. The Vercel Preview branch has the non-secret
`R2_WORKER_URL` and URL TTL configured. The shared secret must be installed
in both the Worker secret store and the Vercel Preview environment before
turning on the provider flag.

Do not enable `PARTSFLOW_IMAGE_STORAGE_PROVIDER=r2` against a populated
Preview or Production dataset until Preview secrets and the target R2 gateway
have been validated. Enabling the provider affects new uploads only: existing
records continue reading from their stored provider (default `supabase`).
This allows Supabase and R2 images to coexist during a controlled migration.

## Object layout
The existing deterministic
`drive-source/<sha256-prefix>/<filename>` object key is retained so
Part.image_path values and current logical paths do not need to change. New
uploads keep the existing image optimizer. Non-upsert writes use the Worker
R2 conditional-write path to avoid replacing an existing object.

## Migration plan (separate approval required)
1. Reconcile referenced image records against the existing object inventory.
2. Estimate remaining Supabase Egress immediately before migration.
3. Obtain explicit user approval for the estimated Supabase reads/downloads.
4. Copy in bounded batches and verify object size and SHA-256 without deleting
   Supabase originals. Update an image record to `r2` only after its R2 object
   has been verified; unconverted records continue reading from Supabase.
5. Test image rendering, upload, edit, download, backup export and role
   permissions for Stock, Tooling, Gauge Control and employee profiles on
   Preview for desktop and mobile.
6. Only after approval, select R2 for new uploads and complete the per-record
   cutover. Keep Supabase originals available for rollback until a separately
   approved retirement.

## Billing guardrails
Use R2 Standard only. Cloudflare's published free tier includes 10 GB-month
storage, 1 million Class A operations, and 10 million Class B operations;
Internet egress is free. Usage above free allowances may be billed. Do not
enable paid add-ons or Infrequent Access for this project.
