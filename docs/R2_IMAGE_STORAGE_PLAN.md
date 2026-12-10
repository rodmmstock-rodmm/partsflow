# PartsFlow Cloudflare R2 image storage

## Scope and safety

This integration is opt-in. Existing deployments continue to use Supabase Storage
unless `PARTSFLOW_IMAGE_STORAGE_PROVIDER=r2` is explicitly configured. Supabase
Database/Auth remain unchanged. This PR does not migrate historical images, read
or download Supabase Storage objects, change Production settings, or delete
source files.

## R2 configuration

The provider flag switches **both image reads and image uploads** to R2. Do not
set it on a populated Preview or Production environment until every required
historical image has been copied to R2 and verified. Otherwise existing image
URLs will point at objects that do not exist yet. Use an isolated Preview data
set for early live testing, or wait until the separately approved migration.

Configure these values only in a non-production Preview environment after the
R2 bucket contains the images required by that Preview data set:

- `PARTSFLOW_IMAGE_STORAGE_PROVIDER=r2`
- `R2_ACCOUNT_ID`
- `R2_ACCESS_KEY_ID`
- `R2_SECRET_ACCESS_KEY`
- `R2_BUCKET=partsflow-image-backup`
- `R2_PRESIGNED_URL_TTL_SECONDS=3600` (optional; maximum 7 days)

Create a narrowly scoped R2 API token for the target bucket. Store credentials
as backend secrets; never add them to source control or browser environment
variables. The bucket remains private. Image URLs are short-lived SigV4
presigned GET URLs, and uploads are performed by the authenticated backend.

## Object layout

The existing deterministic `drive-source/<sha256-prefix>/<filename>` object
key is retained so Part.image_path values and current logical paths do not need
to change. New uploads keep the existing image optimizer and content type.
Non-upsert writes use R2's `If-None-Match: *` conditional write to avoid
silently replacing an existing object.

## Migration plan (separate approval required)

1. Reconcile referenced image records against the existing object inventory.
2. Estimate the remaining Supabase Egress immediately before migration.
3. Obtain explicit user approval for the estimated Supabase reads/downloads.
4. Copy in bounded batches and verify object size and SHA-256 without deleting
   Supabase originals.
5. Test image rendering, upload, edit, download, and role permissions on
   Preview for desktop and mobile.
6. Only after approval, enable R2 as Production image storage. Keep Supabase
   originals available for rollback until a separately approved retirement.

## Billing guardrails

Use R2 Standard only. Cloudflare's published free tier includes 10 GB-month
storage, 1 million Class A operations, and 10 million Class B operations;
Internet egress is free. Usage above free allowances may be billed. Do not
enable paid add-ons or Infrequent Access for this project.
