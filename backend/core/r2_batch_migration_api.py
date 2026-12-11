"""Admin-only resumable batch migration of referenced images to private R2.

The migration ledger lives as a private JSON object in R2, not in Supabase.
Supabase originals are streamed once, never deleted, and each copy is verified
by byte length, SHA-256, and content type before the owning row is switched.
"""
from __future__ import annotations

import hashlib
import json
from collections import OrderedDict

import requests
from django.views.decorators.csrf import csrf_exempt
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from . import r2_storage
from .auth_api import require_permission
from .models import Employee, Part, ToolEquipment, ToolingItem
from .supabase_storage import (
    SupabaseStorageConfigError,
    public_url_for_object,
    storage_object_path,
)

# User-approved upper bound: 723.84 MiB. One already-migrated image is skipped.
MAX_TOTAL_SOURCE_BYTES = 759001251
MAX_BATCH_SOURCE_BYTES = 32 * 1024 * 1024
MAX_BATCH_OBJECTS = 30
LEDGER_KEY = "drive-source/_partsflow_migration_state/batch-ledger-v1.json"


def _manifest():
    """Create a stable, de-duplicated manifest of currently referenced images."""
    grouped = OrderedDict()
    sources = (
        ("parts", Part, "sku"),
        ("tooling_items", ToolingItem, "equipment_number"),
        ("tool_equipment", ToolEquipment, "code"),
        ("employees", Employee, "employee_code"),
    )
    for model_key, model, label_field in sources:
        rows = model.objects.exclude(image_path="").order_by("pk").values_list(
            "pk", "image_path", "image_storage", label_field
        )
        for pk, image_path, provider, label in rows:
            object_path = storage_object_path(image_path)
            if not object_path:
                continue
            entry = grouped.setdefault(object_path, {
                "object_path": object_path,
                "refs": [],
                "labels": [],
            })
            entry["refs"].append({
                "model": model_key,
                "pk": str(pk),
                "image_path": image_path,
                "provider": (provider or "supabase").strip().lower(),
            })
            entry["labels"].append(str(label or pk))
    return [
        item for item in grouped.values()
        if any(ref["provider"] != "r2" for ref in item["refs"])
    ]


def _read_ledger():
    status = r2_storage.head_object_status(LEDGER_KEY)
    if status == 404:
        ledger = {
            "version": 1,
            "manifest": _manifest(),
            "cursor": 0,
            "bytes_reserved": 0,
            "objects_verified": 0,
            "objects_failed": 0,
            "last_result": None,
            "complete": False,
        }
        _write_ledger(ledger)
        return ledger
    if status != 200:
        raise r2_storage.R2StorageRequestError(
            f"อ่านสถานะ migration จาก R2 ไม่สำเร็จ (HTTP {status})"
        )
    payload, _content_type = r2_storage.download_object(LEDGER_KEY)
    ledger = json.loads(payload.decode("utf-8"))
    if ledger.get("version") != 1 or not isinstance(ledger.get("manifest"), list):
        raise ValueError("Migration ledger มีรูปแบบไม่ถูกต้อง")
    # A worker restart after reserving Content-Length but before completing
    # verification is treated as a failed item. Keep the full reservation and
    # advance, so a retry cannot silently spend the same Egress twice.
    if ledger.get("pending"):
        ledger["objects_failed"] = int(ledger.get("objects_failed", 0)) + 1
        ledger["cursor"] = min(
            int(ledger.get("cursor", 0)) + 1, len(ledger["manifest"])
        )
        ledger["last_result"] = {
            "object_path": ledger["pending"].get("object_path", ""),
            "status": "failed_after_restart",
            "detail": "งานหยุดระหว่างถ่ายโอน จึงกันวงเงินตามขนาดเต็มไว้และข้ามไฟล์นี้",
        }
        ledger["pending"] = None
        _write_ledger(ledger)
    return ledger


def _write_ledger(ledger):
    payload = json.dumps(
        ledger, ensure_ascii=False, separators=(",", ":")
    ).encode("utf-8")
    r2_storage.upload_object(
        LEDGER_KEY, payload, content_type="application/json",
        upsert=True, timeout=30,
    )


def _model_for(key):
    return {
        "parts": Part,
        "tooling_items": ToolingItem,
        "tool_equipment": ToolEquipment,
        "employees": Employee,
    }[key]


def _set_refs_to_r2(refs):
    updated = 0
    for ref in refs:
        model = _model_for(ref["model"])
        changed = model.objects.filter(
            pk=ref["pk"],
            image_path=ref["image_path"],
        ).exclude(image_storage="r2").update(image_storage="r2")
        updated += changed
    return updated


def _has_current_supabase_refs(entry):
    for ref in entry["refs"]:
        model = _model_for(ref["model"])
        if model.objects.filter(
            pk=ref["pk"], image_path=ref["image_path"]
        ).exclude(image_storage="r2").exists():
            return True
    return False


def _migrate_one(entry, ledger, batch_bytes=0):
    object_path = entry["object_path"]
    source_url = public_url_for_object(
        object_path, with_version=False, provider="supabase"
    )
    with requests.get(
        source_url,
        stream=True,
        timeout=(10, 45),
        headers={"User-Agent": "PartsFlow-R2-Batch-Migration/1.0"},
    ) as source:
        if source.status_code != 200:
            raise RuntimeError(f"Supabase HTTP {source.status_code}")
        content_type = source.headers.get(
            "Content-Type", "application/octet-stream"
        ).split(";", 1)[0].strip().lower()
        if not content_type.startswith("image/"):
            raise RuntimeError("ต้นฉบับไม่ใช่ไฟล์รูปภาพ")
        length_header = source.headers.get("Content-Length")
        if not length_header or not str(length_header).isdigit():
            raise RuntimeError("ไม่มี Content-Length จึงหยุดเพื่อป้องกัน Egress เกินวงเงิน")
        declared_size = int(length_header)
        if declared_size <= 0:
            raise RuntimeError("ขนาดไฟล์ต้นฉบับไม่ถูกต้อง")

        already_reserved = int(ledger.get("bytes_reserved", 0))
        if already_reserved + declared_size > MAX_TOTAL_SOURCE_BYTES:
            return {"budget_stop": True, "declared_size": declared_size}
        if batch_bytes and batch_bytes + declared_size > MAX_BATCH_SOURCE_BYTES:
            return {"batch_stop": True, "declared_size": declared_size}

        # Reserve the full declared size before reading any body bytes. If the
        # worker restarts mid-transfer, the budget remains conservatively safe.
        ledger["bytes_reserved"] = already_reserved + declared_size
        ledger["pending"] = {
            "object_path": object_path,
            "declared_size": declared_size,
        }
        _write_ledger(ledger)

        chunks = []
        actual_size = 0
        digest = hashlib.sha256()
        for chunk in source.iter_content(chunk_size=64 * 1024):
            if not chunk:
                continue
            actual_size += len(chunk)
            if actual_size > declared_size:
                raise RuntimeError("ข้อมูลที่ดาวน์โหลดมากกว่าขนาดที่แจ้ง")
            digest.update(chunk)
            chunks.append(chunk)
        payload = b"".join(chunks)

    if actual_size != declared_size or not payload:
        raise RuntimeError("ขนาดไฟล์ที่ดาวน์โหลดไม่ตรงกับ Content-Length")

    source_sha = digest.hexdigest()
    r2_storage.upload_object(
        object_path, payload, content_type=content_type,
        upsert=False, timeout=120,
    )
    r2_payload, r2_content_type = r2_storage.download_object(object_path)
    r2_sha = hashlib.sha256(r2_payload).hexdigest()
    if (
        len(r2_payload) != actual_size
        or r2_sha != source_sha
        or r2_content_type.lower() != content_type
    ):
        raise RuntimeError("ไฟล์ R2 ไม่ตรงกับต้นฉบับ (ขนาด/SHA-256/Content-Type)")

    updated = _set_refs_to_r2(entry["refs"])
    ledger["objects_verified"] = int(ledger.get("objects_verified", 0)) + 1
    ledger["pending"] = None
    return {
        "verified": True,
        "size_bytes": actual_size,
        "sha256_match": True,
        "refs_updated": updated,
    }


@csrf_exempt
@api_view(["POST"])
@permission_classes([AllowAny])
def migrate_r2_image_batch(request):
    actor, error = require_permission(request, "can_edit_parts")
    if error:
        return error
    if (actor.role or "").strip().lower() not in {"admin", "administrator"}:
        return Response({"detail": "เฉพาะ ADMIN เท่านั้นที่ย้ายรูปเป็นชุดได้"}, status=403)

    try:
        ledger = _read_ledger()
        if ledger.get("complete"):
            return Response({
                "success": True, "complete": True,
                "cursor": ledger["cursor"],
                "total_objects": len(ledger["manifest"]),
                "bytes_reserved": ledger["bytes_reserved"],
                "objects_verified": ledger["objects_verified"],
                "objects_failed": ledger["objects_failed"],
            })

        start_cursor = int(ledger.get("cursor", 0))
        batch_bytes = 0
        batch_count = 0
        results = []
        while (
            ledger["cursor"] < len(ledger["manifest"])
            and batch_count < MAX_BATCH_OBJECTS
        ):
            entry = ledger["manifest"][ledger["cursor"]]
            try:
                if not _has_current_supabase_refs(entry):
                    skipped = {
                        "object_path": entry["object_path"],
                        "status": "no_longer_referenced",
                    }
                    results.append(skipped)
                    ledger["cursor"] += 1
                    ledger["last_result"] = skipped
                    _write_ledger(ledger)
                    batch_count += 1
                    continue
                result = _migrate_one(entry, ledger, batch_bytes=batch_bytes)
                if result.get("budget_stop"):
                    results.append({
                        "object_path": entry["object_path"],
                        "status": "stopped_budget",
                        "declared_size": result["declared_size"],
                    })
                    break
                if result.get("batch_stop"):
                    results.append({
                        "object_path": entry["object_path"],
                        "status": "deferred_to_next_batch",
                        "declared_size": result["declared_size"],
                    })
                    break
                batch_bytes += result["size_bytes"]
                results.append({
                    "object_path": entry["object_path"],
                    "status": "verified",
                    "size_bytes": result["size_bytes"],
                    "refs_updated": result["refs_updated"],
                })
                ledger["cursor"] += 1
                ledger["last_result"] = results[-1]
                ledger["pending"] = None
                _write_ledger(ledger)
                batch_count += 1
            except Exception as exc:
                # If a transfer began, its declared size was reserved already.
                ledger["objects_failed"] = int(ledger.get("objects_failed", 0)) + 1
                ledger["cursor"] += 1
                ledger["pending"] = None
                failure = {
                    "object_path": entry["object_path"],
                    "status": "failed",
                    "detail": str(exc)[:240],
                }
                results.append(failure)
                ledger["last_result"] = failure
                _write_ledger(ledger)
                batch_count += 1

            if batch_bytes >= MAX_BATCH_SOURCE_BYTES:
                break

        ledger["complete"] = ledger["cursor"] >= len(ledger["manifest"])
        _write_ledger(ledger)
        return Response({
            "success": True,
            "complete": ledger["complete"],
            "cursor": ledger["cursor"],
            "total_objects": len(ledger["manifest"]),
            "batch_objects": batch_count,
            "batch_bytes": batch_bytes,
            "bytes_reserved": ledger["bytes_reserved"],
            "budget_limit_bytes": MAX_TOTAL_SOURCE_BYTES,
            "objects_verified": ledger["objects_verified"],
            "objects_failed": ledger["objects_failed"],
            "results": results,
            "budget_stopped": any(x["status"] == "stopped_budget" for x in results),
            "started_at_cursor": start_cursor,
        })
    except (
        SupabaseStorageConfigError,
        r2_storage.R2StorageConfigError,
        r2_storage.R2StorageRequestError,
    ) as exc:
        return Response({"detail": str(exc)}, status=503)
    except (ValueError, KeyError, TypeError) as exc:
        return Response({"detail": f"Migration state invalid: {exc}"}, status=500)
