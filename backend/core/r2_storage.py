"""Private Cloudflare R2 storage through a narrowly scoped Worker binding.

The Worker owns the R2 bucket binding. The backend authenticates server-side
PUT/HEAD requests with a shared secret and signs short-lived browser GET URLs.
No S3 API credentials or public bucket access are required.
"""
from __future__ import annotations

from datetime import datetime, timezone
import hashlib
import hmac
import os
from urllib.parse import quote, urlencode, urlsplit

import requests


class R2StorageConfigError(RuntimeError):
    pass


class R2StorageRequestError(RuntimeError):
    pass


def _env(name: str, default: str = "") -> str:
    return str(os.getenv(name, default) or "").strip()


def _config() -> tuple[str, str]:
    base = _env("R2_WORKER_URL").rstrip("/")
    secret = _env("R2_GATEWAY_SECRET")
    if not base or not secret:
        missing = [
            name for name, value in (
                ("R2_WORKER_URL", base),
                ("R2_GATEWAY_SECRET", secret),
            ) if not value
        ]
        raise R2StorageConfigError("ยังไม่ได้กำหนดค่า R2 Worker: " + ", ".join(missing))
    parsed = urlsplit(base)
    if parsed.scheme != "https" or not parsed.netloc or parsed.username or parsed.password or parsed.query or parsed.fragment:
        raise R2StorageConfigError("R2_WORKER_URL ต้องเป็น HTTPS URL ที่ถูกต้อง")
    return base, secret


def is_configured() -> bool:
    try:
        _config()
    except R2StorageConfigError:
        return False
    return True


def _key_path(object_path: str) -> str:
    key = str(object_path or "").lstrip("/")
    parts = key.split("/")
    if (
        not key
        or not key.startswith("drive-source/")
        or any(part in {"", ".", ".."} for part in parts)
        or any(chr(92) in part or any(ord(char) < 32 or ord(char) == 127 for char in part) for part in parts)
    ):
        raise R2StorageConfigError("R2 object path ไม่ถูกต้อง")
    return "/objects/" + quote(key, safe="/-_.~")


def _url(object_path: str) -> str:
    base, _secret = _config()
    return base + _key_path(object_path)


def _auth_headers(content_type: str = "") -> dict[str, str]:
    _base, secret = _config()
    headers = {"Authorization": f"Bearer {secret}"}
    if content_type:
        headers["Content-Type"] = content_type
    return headers


def _signature(secret: str, message: str) -> str:
    return hmac.new(secret.encode("utf-8"), message.encode("utf-8"), hashlib.sha256).hexdigest()


def presigned_get_url(object_path: str, *, expires_seconds: int | None = None) -> str:
    """Create a short-lived, HMAC-authenticated URL for a private R2 object."""
    base, secret = _config()
    path = _key_path(object_path)
    ttl = (
        int(_env("R2_PRESIGNED_URL_TTL_SECONDS", "3600"))
        if expires_seconds is None else int(expires_seconds)
    )
    if ttl < 1 or ttl > 604800:
        raise R2StorageConfigError("R2 presigned URL TTL ต้องอยู่ระหว่าง 1–604800 วินาที")
    expires = int(datetime.now(timezone.utc).timestamp()) + ttl
    key = str(object_path or "").lstrip("/")
    signature = _signature(secret, f"GET\\n{key}\\n{expires}")
    return f"{base}{path}?{urlencode({'expires': expires, 'sig': signature})}"


def head_object_status(object_path: str, timeout: int = 12) -> int:
    try:
        response = requests.head(
            _url(object_path), headers=_auth_headers(), timeout=timeout
        )
    except requests.RequestException as exc:
        raise R2StorageRequestError(f"เชื่อมต่อ Cloudflare R2 ไม่สำเร็จ: {exc}") from exc
    return response.status_code


def upload_object(
    object_path: str,
    payload: bytes,
    *,
    content_type: str = "application/octet-stream",
    upsert: bool = False,
    timeout: int = 90,
) -> dict:
    headers = _auth_headers(content_type)
    if not upsert:
        headers["If-None-Match"] = "*"
    try:
        response = requests.put(
            _url(object_path), data=payload, headers=headers, timeout=timeout
        )
    except requests.RequestException as exc:
        raise R2StorageRequestError(f"Upload ไป Cloudflare R2 ไม่สำเร็จ: {exc}") from exc
    if response.status_code in {200, 201, 204}:
        try:
            data = response.json()
        except ValueError:
            data = {}
        return {"status": response.status_code, **data}
    if response.status_code in {409, 412} and not upsert:
        return {"status": response.status_code, "already_exists": True}
    message = str(getattr(response, "text", "") or "").strip()[:500]
    raise R2StorageRequestError(
        f"Cloudflare R2 upload HTTP {response.status_code}: {message}"
    )


def download_object(object_path: str, timeout: int = 30) -> tuple[bytes, str]:
    try:
        response = requests.get(presigned_get_url(object_path), timeout=timeout)
    except requests.RequestException as exc:
        raise R2StorageRequestError(f"ดาวน์โหลดจาก Cloudflare R2 ไม่สำเร็จ: {exc}") from exc
    if response.status_code != 200:
        raise R2StorageRequestError(f"Cloudflare R2 download HTTP {response.status_code}")
    content_type = response.headers.get("Content-Type", "application/octet-stream").split(";", 1)[0]
    return response.content, content_type
