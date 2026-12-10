const OBJECT_PREFIX = "/objects/";
const KEY_PREFIX = "drive-source/";

function response(message, status, extra = {}) {
  return new Response(message, {
    status,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...extra,
    },
  });
}

function objectKey(pathname) {
  if (!pathname.startsWith(OBJECT_PREFIX)) return null;
  const raw = pathname.slice(OBJECT_PREFIX.length);
  let parts;
  try {
    parts = raw.split("/").map((part) => decodeURIComponent(part));
  } catch {
    return null;
  }
  if (
    parts.length < 3 ||
    parts[0] !== "drive-source" ||
    parts.some((part) =>
      !part ||
      part === "." ||
      part === ".." ||
      part.includes("/") ||
      part.includes("\\") ||
      /[\u0000-\u001f\u007f]/.test(part)
    )
  ) return null;
  return parts.join("/");
}

function constantTimeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function sign(secret, message) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const bytes = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message)));
  return Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
}

async function isValidSignedGet(url, key, secret) {
  const expires = Number(url.searchParams.get("expires"));
  const signature = url.searchParams.get("sig") || "";
  const now = Math.floor(Date.now() / 1000);
  if (!Number.isSafeInteger(expires) || expires <= now || expires > now + 604800) return false;
  const expected = await sign(secret, `GET\n${key}\n${expires}`);
  return constantTimeEqual(signature, expected);
}

function privateObjectResponse(object, method) {
  const headers = new Headers({
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "Cross-Origin-Resource-Policy": "cross-origin",
  });
  object.writeHttpMetadata(headers);
  headers.set("ETag", object.httpEtag);
  return new Response(method === "HEAD" ? null : object.body, {
    status: 200,
    headers,
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const key = objectKey(url.pathname);
    if (!key) return response("Not found", 404);
    if (!env.PARTSFLOW_IMAGES || !env.PARTSFLOW_R2_GATEWAY_SECRET) {
      return response("Storage gateway is not configured", 503);
    }

    if (request.method === "GET") {
      if (!(await isValidSignedGet(url, key, env.PARTSFLOW_R2_GATEWAY_SECRET))) {
        return response("Invalid or expired image URL", 403);
      }
      const object = await env.PARTSFLOW_IMAGES.get(key);
      if (!object) return response("Image not found", 404);
      return privateObjectResponse(object, "GET");
    }

    const authorization = request.headers.get("Authorization") || "";
    if (!constantTimeEqual(authorization, `Bearer ${env.PARTSFLOW_R2_GATEWAY_SECRET}`)) {
      return response("Unauthorized", 401);
    }

    if (request.method === "HEAD") {
      const object = await env.PARTSFLOW_IMAGES.head(key);
      return object ? new Response(null, { status: 200, headers: {
        "ETag": object.httpEtag,
        "Cache-Control": "private, no-store",
      } }) : response("Image not found", 404);
    }

    if (request.method === "PUT") {
      const contentType = (request.headers.get("Content-Type") || "").split(";", 1)[0].trim().toLowerCase();
      if (!contentType.startsWith("image/")) return response("Only image uploads are allowed", 415);
      const options = {
        httpMetadata: { contentType, cacheControl: "private, no-store" },
      };
      if (request.headers.get("If-None-Match") === "*") {
        options.onlyIf = { etagDoesNotMatch: "*" };
      }
      const object = await env.PARTSFLOW_IMAGES.put(key, request.body, options);
      if (!object) return response("Object already exists", 412);
      return Response.json({ status: 200, etag: object.httpEtag });
    }

    if (request.method === "DELETE") {
      await env.PARTSFLOW_IMAGES.delete(key);
      return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
    }

    return response("Method not allowed", 405, { Allow: "GET, HEAD, PUT, DELETE" });
  },
};
