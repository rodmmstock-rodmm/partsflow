"""Private Cloudflare R2 object storage using the S3-compatible API.

This module deliberately uses the Python standard library plus the existing
requests dependency. It does not require boto3 or expose R2 credentials to
clients. Browser reads use short-lived SigV4 presigned GET URLs.
"""
from __future__ import annotations

from datetime import datetime, timezone
import hashlib
import hmac
import os
from urllib.parse import quote

import requests


class R2StorageConfigError(RuntimeError):
    pass


class R2StorageRequestError(RuntimeError):
    pass


def _env(name: str, default: str = "") -> str:
    return str(os.getenv(name, default) or "").strip()


def _config() -> tuple[str, str, str, str]:
    account_id = _env("R2_ACCOUNT_ID")
    access_key = _env("R2_ACCESS_KEY_ID")
    secret_key = _env("R2_SECRET_ACCESS_KEY")
    bucket = _env("R2_BUCKET", "partsflow-image-backup")
    missing = [
        name for name, value in (
            ("R2_ACCOUNT_ID", account_id),
            ("R2_ACCESS_KEY_ID", access_key),
            ("R2_SECRET_ACCESS_KEY", secret_key),
            ("R2_BUCKET", bucket),
        ) if not value
    ]
    if missing:
        raise R2StorageConfigError(
            "ยังไม่ได้กำหนดค่า R2: " + ", ".join(missing)
        )
    if not account_id.isalnum():
        raise R2StorageConfigError("R2_ACCOUNT_ID ไม่ถูกต้อง")
    return account_id, access_key, secret_key, bucket


def is_configured() -> bool:
    try:
        _config()
    except R2StorageConfigError:
        return False
    return True


def _sha256(value: bytes) -> str:
    return hashlib.sha256(value).hexdigest()


def _hmac(key: bytes, value: str) -> bytes:
    return hmac.new(key, value.encode("utf-8"), hashlib.sha256).digest()


def _signing_key(secret_key: str, date_stamp: str) -> bytes:
    key_date = _hmac(("AWS4" + secret_key).encode("utf-8"), date_stamp)
    key_region = _hmac(key_date, "auto")
    key_service = _hmac(key_region, "s3")
    return _hmac(key_service, "aws4_request")


def _object_url(object_path: str) -> tuple[str, str, str]:
    account_id, access_key, secret_key, bucket = _config()
    key = str(object_path or "").lstrip("/")
    if not key or any(part in {"", ".", ".."} for part in key.split("/")):
        raise R2StorageConfigError("R2 object path ไม่ถูกต้อง")
    host = f"{account_id}.r2.cloudflarestorage.com"
    path = "/" + quote(bucket, safe="-_.~") + "/" + quote(key, safe="/-_.~")
    return f"https://{host}{path}", host, path


def _authorization(method: str, url: str, headers: dict[str, str], payload: bytes = b"") -> dict[str, str]:
    account_id, access_key, secret_key, bucket = _config()
    now = datetime.now(timezone.utc)
    amz_date = now.strftime("%Y%m%dT%H%M%SZ")
    date_stamp = now.strftime("%Y%m%d")
    parsed_host = url.split("/", 3)[2]
    normalized = {k.lower().strip(): " ".join(str(v).strip().split()) for k, v in headers.items()}
    normalized["host"] = parsed_host
    normalized["x-amz-content-sha256"] = _sha256(payload)
    normalized["x-amz-date"] = amz_date
    signed_names = ";".join(sorted(normalized))
    canonical_headers = "".join(f"{name}:{normalized[name]}\n" for name in sorted(normalized))
    path = "/" + url.split("/", 3)[3] if len(url.split("/", 3)) > 3 else "/"
    canonical_request = "\n".join([
        method,
        path,
        "",
        canonical_headers,
        signed_names,
        normalized["x-amz-content-sha256"],
    ])
    scope = f"{date_stamp}/auto/s3/aws4_request"
    string_to_sign = "\n".join([
        "AWS4-HMAC-SHA256",
        amz_date,
        scope,
        _sha256(canonical_request.encode("utf-8")),
    ])
    signature = hmac.new(
        _signing_key(secret_key, date_stamp),
        string_to_sign.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()
    auth = (
        "AWS4-HMAC-SHA256 "
        f"Credential={access_key}/{scope}, "
        f"SignedHeaders={signed_names}, Signature={signature}"
    )
    return {
        **{k: v for k, v in headers.items()},
        "Host": parsed_host,
        "x-amz-content-sha256": normalized["x-amz-content-sha256"],
        "x-amz-date": amz_date,
        "Authorization": auth,
    }


def presigned_get_url(object_path: str, *, expires_seconds: int | None = None) -> str:
    """Create a short-lived URL for a private R2 object."""
    account_id, access_key, secret_key, bucket = _config()
    url, host, path = _object_url(object_path)
    ttl = (
        int(_env("R2_PRESIGNED_URL_TTL_SECONDS", "3600"))
        if expires_seconds is None else int(expires_seconds)
    )
    if ttl < 1 or ttl > 604800:
        raise R2StorageConfigError("R2 presigned URL TTL ต้องอยู่ระหว่าง 1–604800 วินาที")
    now = datetime.now(timezone.utc)
    amz_date = now.strftime("%Y%m%dT%H%M%SZ")
    date_stamp = now.strftime("%Y%m%d")
    scope = f"{date_stamp}/auto/s3/aws4_request"
    params = {
        "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
        "X-Amz-Credential": f"{access_key}/{scope}",
        "X-Amz-Date": amz_date,
        "X-Amz-Expires": str(ttl),
        "X-Amz-SignedHeaders": "host",
    }
    canonical_query = "&".join(
        f"{quote(k, safe='-_.~')}={quote(v, safe='-_.~')}"
        for k, v in sorted(params.items())
    )
    canonical_request = "\n".join([
        "GET",
        path,
        canonical_query,
        f"host:{host}\n",
        "host",
        "UNSIGNED-PAYLOAD",
    ])
    string_to_sign = "\n".join([
        "AWS4-HMAC-SHA256",
        amz_date,
        scope,
        _sha256(canonical_request.encode("utf-8")),
    ])
    signature = hmac.new(
        _signing_key(secret_key, date_stamp),
        string_to_sign.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()
    return f"{url}?{canonical_query}&X-Amz-Signature={signature}"


def _signed_request(method: str, object_path: str, *, payload: bytes = b"",
                    content_type: str = "application/octet-stream",
                    if_none_match: str = "", timeout: int = 90):
    url, _host, _path = _object_url(object_path)
    headers = {
        "Content-Type": content_type,
        "Cache-Control": "private, max-age=300",
    }
    if if_none_match:
        headers["If-None-Match"] = if_none_match
    signed = _authorization(method, url, headers, payload)
    try:
        return requests.request(method, url, data=payload if method == "PUT" else None,
                                headers=signed, timeout=timeout)
    except requests.RequestException as exc:
        raise R2StorageRequestError(f"เชื่อมต่อ Cloudflare R2 ไม่สำเร็จ: {exc}") from exc


def head_object_status(object_path: str, timeout: int = 12) -> int:
    response = _signed_request("HEAD", object_path, timeout=timeout)
    return response.status_code


def upload_object(object_path: str, payload: bytes, *,
                  content_type: str = "application/octet-stream",
                  upsert: bool = False, timeout: int = 90) -> dict:
    response = _signed_request(
        "PUT", object_path, payload=payload, content_type=content_type,
        if_none_match="" if upsert else "*", timeout=timeout,
    )
    if response.status_code in {200, 201, 204}:
        return {"status": response.status_code, "etag": response.headers.get("ETag", "")}
    if response.status_code in {409, 412} and not upsert:
        return {"status": response.status_code, "already_exists": True}
    message = response.text.strip()[:500]
    raise R2StorageRequestError(
        f"Cloudflare R2 upload HTTP {response.status_code}: {message}"
    )


def download_object(object_path: str, timeout: int = 30) -> tuple[bytes, str]:
    try:
        response = requests.get(presigned_get_url(object_path), timeout=timeout)
    except requests.RequestException as exc:
        raise R2StorageRequestError(f"ดาวน์โหลดจาก Cloudflare R2 ไม่สำเร็จ: {exc}") from exc
    if response.status_code != 200:
        raise R2StorageRequestError(
            f"Cloudflare R2 download HTTP {response.status_code}"
        )
    content_type = response.headers.get("Content-Type", "application/octet-stream").split(";", 1)[0]
    return response.content, content_type
