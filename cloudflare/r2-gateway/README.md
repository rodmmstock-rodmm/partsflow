# PartsFlow private R2 gateway (Preview)

This isolated Worker is a private application gateway to the existing
`partsflow-image-backup` R2 bucket. It is separate from the existing
`partsflow-image-cache` Worker and has no route/custom domain attached.

## Access model

- R2 remains private; no public bucket or `r2.dev` access is enabled.
- Backend PUT/HEAD/DELETE requests require the `PARTSFLOW_R2_GATEWAY_SECRET`
  bearer secret.
- Browser GET URLs are HMAC-signed and expire after the configured TTL.
- Only canonical `drive-source/<20-char-hash>/<filename>` object keys are accepted.
- Image uploads require an `image/*` content type.
- Responses are private and not shared-cacheable.

## Deployment

Deploy this Worker as `partsflow-r2-gateway-preview` with the R2 binding in
`wrangler.jsonc`. Set `PARTSFLOW_R2_GATEWAY_SECRET` as a Worker secret and
set `R2_WORKER_URL`, `R2_GATEWAY_SECRET`, and
`PARTSFLOW_IMAGE_STORAGE_PROVIDER=r2` only on the isolated PartsFlow Preview
branch after confirming the Preview dataset is isolated from production data.

Do not attach a production route or custom domain. Do not change the existing
`partsflow-image-cache` Worker. Historical Supabase image migration requires
a separate Egress estimate and explicit approval.
