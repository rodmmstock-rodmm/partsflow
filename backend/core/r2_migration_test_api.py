"""One-image, admin-only migration probe for validating the R2 delivery path.

This endpoint is intentionally restricted to the approved GMNP00049 test record
and a 1 MiB hard limit. It never deletes or modifies the Supabase source object.
The provider flag is switched only after the R2 copy is downloaded and verified.
"""
import hashlib

import requests
from django.views.decorators.csrf import csrf_exempt
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from .auth_api import require_permission
from .models import Part
from .supabase_storage import (
    SupabaseStorageConfigError,
    SupabaseStorageRequestError,
    public_object_status,
    public_url_for_object,
    storage_object_path,
    upload_object,
)
from . import r2_storage


TEST_SKU_ALLOWLIST = {"GMNP00049"}
MAX_MIGRATION_BYTES = 1024 * 1024


@csrf_exempt
@api_view(["POST"])
@permission_classes([AllowAny])
def migrate_test_part_image_to_r2(request):
    actor, error = require_permission(request, "can_edit_parts")
    if error:
        return error
    if (actor.role or "").strip().lower() not in {"admin", "administrator"}:
        return Response({"detail": "เฉพาะ ADMIN เท่านั้นที่ทดสอบย้ายรูปได้"}, status=403)

    sku = str(request.data.get("sku") or "").strip().upper()
    if sku not in TEST_SKU_ALLOWLIST:
        return Response({"detail": "อนุญาตเฉพาะรายการทดสอบ GMNP00049"}, status=400)

    part = Part.objects.filter(sku=sku).first()
    if not part or not part.image_path:
        return Response({"detail": "ไม่พบรายการหรือไม่มีรูปภาพ"}, status=404)

    provider = (getattr(part, "image_storage", "supabase") or "supabase").strip().lower()
    if provider == "r2":
        return Response({"success": True, "already_migrated": True, "sku": sku})
    if provider != "supabase":
        return Response({"detail": "รูปนี้ไม่ได้เก็บอยู่ใน Supabase"}, status=409)

    object_path = storage_object_path(part.image_path)
    if not object_path:
        return Response({"detail": "Image path ไม่ใช่ path ที่รองรับ"}, status=400)

    try:
        source_url = public_url_for_object(
            object_path, with_version=False, provider="supabase"
        )
        with requests.get(
            source_url,
            stream=True,
            timeout=(10, 30),
            headers={"User-Agent": "PartsFlow-R2-Migration-Test/1.0"},
        ) as source:
            if source.status_code != 200:
                return Response(
                    {"detail": f"อ่านรูปต้นฉบับจาก Supabase ไม่สำเร็จ (HTTP {source.status_code})"},
                    status=502,
                )
            content_type = source.headers.get(
                "Content-Type", "application/octet-stream"
            ).split(";", 1)[0].strip().lower()
            if not content_type.startswith("image/"):
                return Response({"detail": "ไฟล์ต้นฉบับไม่ใช่รูปภาพ"}, status=415)
            declared_size = source.headers.get("Content-Length")
            if declared_size:
                try:
                    if int(declared_size) > MAX_MIGRATION_BYTES:
                        return Response({"detail": "รูปเกินขีดจำกัด 1 MiB"}, status=413)
                except ValueError:
                    pass

            chunks = []
            total = 0
            for chunk in source.iter_content(chunk_size=64 * 1024):
                if not chunk:
                    continue
                total += len(chunk)
                if total > MAX_MIGRATION_BYTES:
                    return Response({"detail": "รูปเกินขีดจำกัด 1 MiB"}, status=413)
                chunks.append(chunk)
            payload = b"".join(chunks)

        if not payload:
            return Response({"detail": "ไฟล์ต้นฉบับว่างเปล่า"}, status=502)

        source_sha256 = hashlib.sha256(payload).hexdigest()
        upload_result = upload_object(
            object_path,
            payload,
            content_type=content_type,
            upsert=False,
            provider="r2",
        )

        status_code = public_object_status(object_path, provider="r2")
        if status_code != 200:
            return Response(
                {"detail": f"ตรวจสอบไฟล์บน R2 ไม่สำเร็จ (HTTP {status_code})"},
                status=502,
            )

        r2_payload, r2_content_type = r2_storage.download_object(object_path)
        r2_sha256 = hashlib.sha256(r2_payload).hexdigest()
        if (
            len(r2_payload) != len(payload)
            or r2_sha256 != source_sha256
            or r2_content_type.lower() != content_type
        ):
            return Response(
                {"detail": "ไฟล์บน R2 ไม่ตรงกับต้นฉบับ จึงยังไม่เปลี่ยนแหล่งรูป"},
                status=502,
            )

        updated = Part.objects.filter(
            pk=part.pk,
            image_path=part.image_path,
            image_storage__in=["supabase", ""],
        ).update(image_storage="r2")
        if updated != 1:
            return Response(
                {"detail": "ข้อมูลรายการเปลี่ยนระหว่างทดสอบ จึงไม่เปลี่ยนแหล่งรูป"},
                status=409,
            )

        return Response({
            "success": True,
            "sku": sku,
            "provider": "r2",
            "object_path": object_path,
            "size_bytes": len(payload),
            "content_type": content_type,
            "sha256_match": True,
            "r2_upload": upload_result,
            "supabase_original_preserved": True,
        })
    except (SupabaseStorageConfigError, SupabaseStorageRequestError,
            r2_storage.R2StorageConfigError, r2_storage.R2StorageRequestError) as exc:
        return Response({"detail": str(exc)}, status=503)
    except requests.RequestException as exc:
        return Response({"detail": f"เชื่อมต่อ Supabase Storage ไม่สำเร็จ: {exc}"}, status=502)
