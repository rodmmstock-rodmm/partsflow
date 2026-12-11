"""Authenticated download endpoint for Stock part images."""

import re
from pathlib import PurePosixPath

import requests
from django.http import HttpResponse
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from .auth_api import require_permission
from .drive_images import (
    DriveImageConfigError,
    DriveImageNotFound,
    download_drive_file,
    is_drive_relative_path,
    resolve_drive_file,
)
from .models import Part
from .supabase_storage import (
    public_url_for_object,
    storage_enabled,
    storage_object_path,
)


@api_view(["GET"])
@permission_classes([AllowAny])
def download_part_image(request, pk):
    _, error = require_permission(request, "can_view_parts")
    if error:
        return error

    part = Part.objects.filter(pk=pk, active=True).only(
        "id", "sku", "image_path", "image_storage"
    ).first()
    if not part or not part.image_path:
        return Response({"detail": "ไม่พบรูปอะไหล่"}, status=404)

    if not is_drive_relative_path(part.image_path):
        return Response({"detail": "ไม่รองรับแหล่งที่มาของรูปนี้"}, status=404)

    payload = None
    content_type = ""

    # Prefer the existing Supabase delivery copy. Fall back to the original
    # Drive source if the cached Storage object is unavailable.
    provider = (getattr(part, "image_storage", "supabase") or "supabase") or "supabase"
    if storage_enabled(provider):
        try:
            object_path = storage_object_path(part.image_path)
            response = requests.get(
                public_url_for_object(object_path, provider=provider),
                timeout=30,
                headers={"User-Agent": "PartsFlow-Backend/1.0"},
            )
            if response.status_code == 200 and response.headers.get(
                "Content-Type", ""
            ).lower().startswith("image/"):
                payload = response.content
                content_type = response.headers.get(
                    "Content-Type", "application/octet-stream"
                ).split(";", 1)[0]
        except requests.RequestException:
            payload = None

    if payload is None:
        try:
            file_id, content_type, _source_filename = resolve_drive_file(
                part.image_path
            )
            payload = download_drive_file(file_id)
        except DriveImageNotFound as exc:
            return Response({"detail": str(exc)}, status=404)
        except DriveImageConfigError as exc:
            return Response({"detail": str(exc)}, status=503)
        except Exception:
            return Response(
                {"detail": "ไม่สามารถดาวน์โหลดรูปอะไหล่ได้"},
                status=502,
            )

    extension = PurePosixPath(part.image_path).suffix.lower()
    if not re.fullmatch(r"\.[a-z0-9]{1,8}", extension):
        extension = {
            "image/jpeg": ".jpg",
            "image/png": ".png",
            "image/webp": ".webp",
            "image/gif": ".gif",
            "image/heic": ".heic",
        }.get(content_type.lower(), ".jpg")

    safe_sku = re.sub(r"[^A-Za-z0-9._-]+", "_", str(part.sku or "").strip())
    filename = f"{safe_sku or 'part'}{extension}"

    result = HttpResponse(payload, content_type=content_type or "application/octet-stream")
    result["Content-Disposition"] = f'attachment; filename="{filename}"'
    result["Cache-Control"] = "private, no-store"
    return result
