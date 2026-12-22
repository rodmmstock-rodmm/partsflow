import hashlib
from decimal import Decimal, InvalidOperation

from django.db import IntegrityError, transaction
from django.db.models import DecimalField, Q, Sum, Value
from django.db.models.functions import Coalesce
from django.views.decorators.csrf import csrf_exempt
from django.utils import timezone
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from .audit_utils import audit
from .auth_api import require_permission
from .drive_images import is_drive_relative_path
from .models import Employee, Machine, MachineSpareSet, MachineSpareSetItem, Part, StockTransaction
from .image_optimizer import optimize_part_image
from .supabase_storage import (
    SupabaseStorageConfigError, SupabaseStorageRequestError,
    public_image_url, storage_enabled,
    storage_object_path, upload_object,
)
from .auth_api import permissions_for
from .stock_api import add_stock_to_first_row, get_employee, is_no_count_part, locked_inventory, stock_total, tx_no, tx_reference_id

QTY_FIELD = DecimalField(max_digits=18, decimal_places=2)
ZERO = Decimal("0")


def as_positive_decimal(value, label="จำนวน"):
    try:
        result = Decimal(str(value))
    except (InvalidOperation, TypeError, ValueError):
        raise ValueError(f"{label} ไม่ถูกต้อง")
    if result <= 0:
        raise ValueError(f"{label} ต้องมากกว่า 0")
    return result


def stock_map_for(part_ids):
    if not part_ids:
        return {}
    rows = (
        Part.objects.filter(id__in=part_ids)
        .annotate(
            stock_qty=Coalesce(
                Sum("inventory__quantity"),
                Value(ZERO),
                output_field=QTY_FIELD,
            )
        )
        .values("id", "stock_qty")
    )
    return {row["id"]: Decimal(row["stock_qty"] or ZERO) for row in rows}


def part_image_payload(part):
    """Match the image URL contract used by the Stock PartListSerializer."""
    raw = part.image_path or ""
    if not is_drive_relative_path(raw):
        return {
            "image_url": raw,
            "image_fallback_url": "",
            "image_source": "url" if raw else "",
        }

    version = hashlib.sha256(raw.strip().encode("utf-8")).hexdigest()[:16]
    drive_fallback = f"/api/parts/{part.id}/image/?v={version}"
    provider = getattr(part, "image_storage", "supabase") or "supabase"
    storage_url = public_image_url(raw, provider=provider) if storage_enabled(provider) else ""
    return {
        "image_url": storage_url or drive_fallback,
        "image_fallback_url": drive_fallback if storage_url else "",
        "image_source": provider if storage_url else "drive",
    }


def spare_set_json(spare_set):
    items = list(
        spare_set.items.select_related(
            "part", "part__maker", "part__unit", "part__location"
        ).order_by("part__sku")
    )
    stock_map = stock_map_for([item.part_id for item in items])

    ready_item_count = 0
    shortage_item_count = 0
    available_set_counts = []
    item_rows = []

    for item in items:
        required_qty = Decimal(item.quantity or ZERO)
        stock_qty = Decimal(stock_map.get(item.part_id, ZERO))
        shortage_qty = max(required_qty - stock_qty, ZERO)
        enough_for_one_set = required_qty > ZERO and stock_qty >= required_qty
        available_sets = (
            max(int(stock_qty // required_qty), 0)
            if required_qty > ZERO
            else 0
        )

        if enough_for_one_set:
            ready_item_count += 1
        else:
            shortage_item_count += 1

        if required_qty > ZERO:
            available_set_counts.append(available_sets)

        item_rows.append(
            {
                "id": str(item.id),
                "part_id": str(item.part_id),
                "sku": item.part.sku,
                "name": item.part.name,
                "image_path": item.part.image_path or "",
                **part_image_payload(item.part),
                "description": item.part.description or "",
                "maker_name": item.part.maker.name if item.part.maker else "",
                "unit_code": item.part.unit.code if item.part.unit else "",
                "location_code": item.part.location.code if item.part.location else "",
                "quantity": float(required_qty),
                "stock_qty": float(stock_qty),
                "shortage_qty": float(shortage_qty),
                "enough_for_one_set": enough_for_one_set,
                "available_sets": available_sets,
                "active": item.part.active,
                "remark": item.remark or "",
            }
        )

    item_count = len(items)
    if item_count == 0:
        readiness_status = "EMPTY"
        readiness_percent = 0.0
        available_sets = 0
    else:
        readiness_status = "READY" if shortage_item_count == 0 else "SHORTAGE"
        readiness_percent = round((ready_item_count / item_count) * 100, 1)
        available_sets = min(available_set_counts) if available_set_counts else 0

    return {
        "id": str(spare_set.id),
        "name": spare_set.name,
        "description": spare_set.description or "",
        "image_path": spare_set.image_path or "",
        "image_url": public_image_url(
            spare_set.image_path, provider=spare_set.image_storage
        ) if spare_set.image_path else "",
        "active": spare_set.active,
        "created_by": (
            spare_set.created_by_employee.name
            if spare_set.created_by_employee else ""
        ),
        "created_at": spare_set.created_at.isoformat(),
        "updated_at": spare_set.updated_at.isoformat(),
        "item_count": item_count,
        "ready_item_count": ready_item_count,
        "shortage_item_count": shortage_item_count,
        "readiness_status": readiness_status,
        "readiness_percent": readiness_percent,
        "available_sets": available_sets,
        "items": item_rows,
    }


def parse_items(items_data):
    if items_data is None:
        return None
    if not isinstance(items_data, list):
        raise ValueError("items ต้องเป็นรายการ")

    parsed = []
    seen = set()
    for index, raw in enumerate(items_data, start=1):
        raw = raw or {}
        part_id = str(raw.get("part_id") or "").strip()
        if not part_id:
            raise ValueError(f"รายการที่ {index}: กรุณาเลือกอะไหล่")
        if part_id in seen:
            raise ValueError(f"รายการที่ {index}: มีอะไหล่ซ้ำใน Set")
        part = Part.objects.filter(pk=part_id).first()
        if not part:
            raise ValueError(f"รายการที่ {index}: ไม่พบอะไหล่")
        quantity = as_positive_decimal(raw.get("quantity", 1), f"จำนวนรายการที่ {index}")
        parsed.append({"part": part, "quantity": quantity, "remark": str(raw.get("remark") or "").strip()})
        seen.add(part_id)
    return parsed


def replace_items(spare_set, parsed_items):
    if parsed_items is None:
        return
    spare_set.items.all().delete()
    MachineSpareSetItem.objects.bulk_create([
        MachineSpareSetItem(spare_set=spare_set, part=row["part"], quantity=row["quantity"], remark=row["remark"])
        for row in parsed_items
    ])


@csrf_exempt
@api_view(["GET", "POST"])
@permission_classes([AllowAny])
def spare_sets(request):
    permission = "can_view_spare_sets" if request.method == "GET" else "can_edit_parts"
    actor, err = require_permission(request, permission)
    if err:
        return err
    if request.method == "GET":
        q = str(request.GET.get("q", "")).strip()
        active_raw = str(request.GET.get("active", "true")).strip().lower()
        is_active = active_raw not in {"0", "false", "inactive", "no"}
        qs = MachineSpareSet.objects.select_related("created_by_employee").filter(active=is_active)
        if q:
            qs = qs.filter(Q(name__icontains=q) | Q(description__icontains=q) | Q(items__part__sku__icontains=q) | Q(items__part__name__icontains=q)).distinct()
        qs = qs.order_by("name")[:1000]
        return Response({"results": [spare_set_json(x) for x in qs]})
    name = str(request.data.get("name") or "").strip()
    if not name:
        return Response({"detail": "กรุณาระบุชื่อ Set"}, status=400)
    try:
        parsed_items = parse_items(request.data.get("items", []))
        with transaction.atomic():
            spare_set = MachineSpareSet.objects.create(name=name, description=str(request.data.get("description") or "").strip(), active=bool(request.data.get("active", True)), created_by_employee=actor)
            replace_items(spare_set, parsed_items)
            result = spare_set_json(MachineSpareSet.objects.select_related("created_by_employee").get(pk=spare_set.pk))
            audit(actor, "CREATE", "MachineSpareSet", spare_set.id, result)
        return Response(result, status=201)
    except (ValueError, IntegrityError) as exc:
        return Response({"detail": "มีชื่อ Set นี้อยู่แล้ว" if isinstance(exc, IntegrityError) else str(exc)}, status=400)


@csrf_exempt
@api_view(["GET", "PATCH", "DELETE"])
@permission_classes([AllowAny])
def spare_set_detail(request, pk):
    permission = "can_view_spare_sets" if request.method == "GET" else "can_edit_parts"
    actor, err = require_permission(request, permission)
    if err:
        return err
    spare_set = MachineSpareSet.objects.select_related("created_by_employee").filter(pk=pk).first()
    if not spare_set:
        return Response({"detail": "ไม่พบ Machine Spare Set"}, status=404)
    if request.method == "GET":
        return Response(spare_set_json(spare_set))
    before = spare_set_json(spare_set)
    if request.method == "DELETE":
        set_id = spare_set.id
        spare_set.delete()
        audit(actor, "DELETE", "MachineSpareSet", set_id, before)
        return Response({"ok": True})
    try:
        with transaction.atomic():
            if "name" in request.data:
                name = str(request.data.get("name") or "").strip()
                if not name:
                    raise ValueError("กรุณาระบุชื่อ Set")
                spare_set.name = name
            if "description" in request.data:
                spare_set.description = str(request.data.get("description") or "").strip()
            if "active" in request.data:
                spare_set.active = bool(request.data.get("active"))
            parsed_items = parse_items(request.data.get("items")) if "items" in request.data else None
            spare_set.save()
            replace_items(spare_set, parsed_items)
            result = spare_set_json(MachineSpareSet.objects.select_related("created_by_employee").get(pk=spare_set.pk))
            audit(actor, "UPDATE", "MachineSpareSet", spare_set.id, {"before": before, "after": result})
        return Response(result)
    except (ValueError, IntegrityError) as exc:
        return Response({"detail": "มีชื่อ Set นี้อยู่แล้ว" if isinstance(exc, IntegrityError) else str(exc)}, status=400)


@csrf_exempt
@api_view(["POST", "DELETE"])
@permission_classes([AllowAny])
def spare_set_image(request, pk):
    actor, err = require_permission(request, "can_edit_parts")
    if err:
        return err
    spare_set = MachineSpareSet.objects.filter(pk=pk).first()
    if not spare_set:
        return Response({"detail": "ไม่พบ Spare Set"}, status=404)

    if request.method == "DELETE":
        previous = {"image_path": spare_set.image_path, "image_storage": spare_set.image_storage}
        spare_set.image_path = ""
        spare_set.save(update_fields=["image_path", "updated_at"])
        audit(actor, "UPDATE", "MachineSpareSet", spare_set.id, {"image_removed": previous})
        return Response(spare_set_json(spare_set))

    upload_provider = "r2"
    if not storage_enabled(upload_provider):
        return Response({"detail": "Image storage provider ยังไม่ได้เปิดใช้งานหรือกำหนดค่าไม่ครบ"}, status=503)
    upload = request.FILES.get("image")
    if not upload:
        return Response({"detail": "กรุณาเลือกรูปภาพ"}, status=400)
    content_type = str(getattr(upload, "content_type", "") or "").lower().split(";", 1)[0].strip()
    if content_type not in {"image/jpeg", "image/jpg", "image/png", "image/webp", "image/gif", "image/heic", "image/heif", "image/heic-sequence", "image/heif-sequence"}:
        return Response({"detail": "รองรับเฉพาะ JPG, PNG, WEBP, GIF และ HEIC/HEIF"}, status=400)
    original = upload.read()
    limit = 5 if content_type == "image/gif" else 10
    if not original or len(original) > limit * 1024 * 1024:
        return Response({"detail": f"รูปภาพต้องมีขนาดมากกว่า 0 และไม่เกิน {limit} MB"}, status=400)
    try:
        optimized, optimized_type = optimize_part_image(original, content_type)
        digest = hashlib.sha256(optimized).hexdigest()
        extension = {
            "image/jpeg": ".jpg", "image/jpg": ".jpg", "image/png": ".png",
            "image/webp": ".webp", "image/gif": ".gif",
        }.get(optimized_type, ".jpg")
        logical_path = f"DATA1_Images/SpareSets/{spare_set.id}/{digest[:24]}{extension}"
        upload_object(
            storage_object_path(logical_path), optimized,
            content_type=optimized_type, upsert=False, provider=upload_provider,
        )
    except (ValueError, SupabaseStorageConfigError) as exc:
        return Response({"detail": str(exc)}, status=400)
    except SupabaseStorageRequestError as exc:
        return Response({"detail": str(exc)}, status=502)

    previous = {"image_path": spare_set.image_path, "image_storage": spare_set.image_storage}
    spare_set.image_path = logical_path
    spare_set.image_storage = upload_provider
    spare_set.save(update_fields=["image_path", "image_storage", "updated_at"])
    audit(actor, "UPDATE", "MachineSpareSet", spare_set.id, {
        "image_upload": {"size": len(optimized), "sha256": digest, "previous": previous}
    })
    return Response(spare_set_json(spare_set))


@csrf_exempt
@api_view(["POST"])
@permission_classes([AllowAny])
def spare_set_bulk_issue(request):
    recorder, err = require_permission(request, "can_issue_stock")
    if err:
        return err

    rows_data = request.data.get("items")
    if not isinstance(rows_data, list) or not rows_data:
        return Response({"detail": "กรุณาเลือกรายการอะไหล่ที่ต้องการเบิก"}, status=400)

    can_select_requester = permissions_for(recorder).get("can_select_issue_requester", False)
    machine_id = str(request.data.get("machine_id") or "").strip()
    machine = Machine.objects.filter(pk=machine_id, active=True).first()
    if not machine:
        return Response({"detail": "กรุณาเลือกเครื่องจักรที่จะนำอะไหล่ไปใช้"}, status=400)

    requested_requester_id = str(request.data.get("requester_id") or "").strip()
    if can_select_requester:
        try:
            requester = get_employee(requested_requester_id)
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=400)
    else:
        if requested_requester_id and requested_requester_id != str(recorder.id):
            return Response({"detail": "คุณไม่มีสิทธิ์เลือกชื่อผู้เบิกแทนผู้อื่น"}, status=403)
        requester = recorder

    parsed = []
    seen = set()
    try:
        for index, raw in enumerate(rows_data, start=1):
            raw = raw or {}
            item_id = str(raw.get("set_item_id") or "").strip()
            if not item_id or item_id in seen:
                raise ValueError(f"รายการที่ {index}: ข้อมูลรายการไม่ถูกต้องหรือซ้ำกัน")
            qty = as_positive_decimal(raw.get("quantity"), f"จำนวนเบิกรายการที่ {index}")
            item = MachineSpareSetItem.objects.select_related(
                "part", "spare_set"
            ).filter(pk=item_id, spare_set__active=True).first()
            if not item:
                raise ValueError(f"รายการที่ {index}: ไม่พบรายการอะไหล่ใน Machine Spare Set")
            parsed.append((item, qty))
            seen.add(item_id)

        with transaction.atomic():
            results = []
            for item, qty in parsed:
                inventory_rows = locked_inventory(item.part)
                if is_no_count_part(item.part):
                    before = after = stock_total(inventory_rows)
                else:
                    before, after = add_stock_to_first_row(inventory_rows, -qty)
                ref_id = tx_reference_id()
                tx = StockTransaction.objects.create(
                    legacy_source="WEB",
                    legacy_id=ref_id,
                    transaction_no=tx_no("ISS"),
                    part=item.part,
                    location=item.part.location,
                    transaction_type="ISSUE",
                    quantity=qty,
                    machine=machine,
                    employee=requester,
                    recorded_by_employee=recorder,
                    reference_type="WEB",
                    reference_id=ref_id,
                    transaction_date=timezone.now(),
                    remark=str(request.data.get("note") or "").strip(),
                    created_by=None,
                )
                audit(recorder, "ISSUE_STOCK", "StockTransaction", tx.id, {
                    "source": "MachineSpareSet",
                    "spare_set": item.spare_set.name,
                    "part": item.part.sku,
                    "quantity": str(qty),
                    "stock_before": str(before),
                    "stock_after": str(after),
                    "requester": requester.employee_code,
                    "machine": machine.code,
                })
                results.append({
                    "transaction_id": str(tx.id),
                    "part_id": item.part.sku,
                    "quantity": float(qty),
                    "stock_before": float(before),
                    "stock_after": float(after),
                })
        return Response({"success": True, "count": len(results), "results": results})
    except ValueError as exc:
        return Response({"detail": str(exc)}, status=400)
