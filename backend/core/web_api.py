from decimal import Decimal, InvalidOperation
from uuid import UUID
import hashlib
import re

from django.db import IntegrityError
from django.db.models import Count, DecimalField, Exists, F, Max, OuterRef, Prefetch, Q, Subquery, Sum, Value, ProtectedError
from django.db.models.functions import Coalesce
from django.http import HttpResponse
from django.utils import timezone
from django.views.decorators.csrf import csrf_exempt
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from .audit_utils import audit
from .auth_api import require_permission
from .cache_utils import get_cached_options, set_cached_options
from .drive_images import (
    DriveImageConfigError,
    DriveImageNotFound,
    download_drive_file,
    is_drive_relative_path,
    resolve_drive_file,
)
from .drive_image_backup import backup_web_upload
from .image_optimizer import optimize_part_image
from .supabase_storage import (
    SupabaseStorageConfigError,
    SupabaseStorageRequestError,
    image_storage_provider,
    public_image_url,
    storage_enabled,
    storage_object_path,
    upload_object,
)
from .models import (
    Employee,
    Inventory,
    JobType,
    Location,
    Machine,
    MachineSpareSetItem,
    Maker,
    OrderRecord,
    Part,
    PartDiscontinuation,
    PartReplacementHistory,
    PartMachine,
    PartSupplier,
    StockTransaction,
    Supplier,
    SupplierContact,
    Unit,
)
from .pagination import PartListPagination, StandardPageNumberPagination
from .serializers import (
    PART_LIST_ONLY_FIELDS,
    PartDetailSerializer,
    PartListSerializer,
)

QTY_FIELD = DecimalField(max_digits=18, decimal_places=2)


@api_view(["GET"])
@permission_classes([AllowAny])
def health_check(request):
    """Read-only readiness/diagnostic probe for CI smoke tests and uptime
    monitors.

    Replaces the old /api/production-check/ + /api/production-repair/
    pair, which was removed for exposing a hardcoded repair key once the
    repo went public. This endpoint is intentionally read-only - it can
    report status but cannot modify anything, so there is nothing here
    worth protecting with a secret key.
    """
    from django.db import connection
    from django.db.migrations.recorder import MigrationRecorder

    try:
        Employee.objects.exists()
        db_ok = True
    except Exception:
        db_ok = False

    applied = set(
        MigrationRecorder.Migration.objects.filter(app="core").values_list(
            "name", flat=True
        )
    )
    table_names = connection.introspection.table_names()

    return Response(
        {
            "status": "ok" if db_ok else "degraded",
            "database_vendor": connection.vendor,
            "migration_0014_applied": any(
                name.startswith("0014_") for name in applied
            ),
            "migration_0016_applied": any(
                name.startswith("0016_") for name in applied
            ),
            "rfq_tables_present": all(
                t in table_names
                for t in ["core_orderrfq", "core_orderrfqitem", "core_pobalance"]
            ),
            "imported_order_count": OrderRecord.objects.filter(
                legacy_source="EXCEL_ORDER_2026"
            ).count(),
        },
        status=200 if db_ok else 503,
    )


def image_path_version(value):
    """Stable cache version that changes only when image_path changes."""
    raw = str(value or "").strip().encode("utf-8")
    return hashlib.sha256(raw).hexdigest()[:16] if raw else ""


def dec(value, default="0"):
    try:
        return Decimal(str(value if value not in (None, "") else default))
    except (InvalidOperation, TypeError, ValueError):
        raise ValueError("ค่าตัวเลขไม่ถูกต้อง")


def warehouse_code(part):
    raw = (part.location.warehouse if part.location else "") or ""
    raw = raw.strip().upper()
    if raw in {"MM-11", "PHASE11", "PHASE 11"}:
        return "MM-11"
    return "MM-4"


def warehouse_label(code):
    return "Phase11" if code == "MM-11" else "Phase4"


def image_payload(part):
    raw = part.image_path or ""
    if not is_drive_relative_path(raw):
        return {
            "image_url": raw,
            "image_fallback_url": "",
            "image_source": "url" if raw else "",
        }

    drive_fallback = (
        f"/api/parts/{part.id}/image/"
        f"?v={image_path_version(raw)}"
    )

    provider = getattr(part, "image_storage", "supabase") or "supabase"
    storage_url = (
        public_image_url(raw, provider=provider)
        if storage_enabled(provider)
        else ""
    )

    return {
        "image_url": storage_url or drive_fallback,
        "image_fallback_url": drive_fallback if storage_url else "",
        "image_source": provider if storage_url else "drive",
    }


def part_stock_status(part, stock_qty):
    """Dashboard status priority: M/N-prefix > Ordering > Out > Low > Normal."""
    if str(part.sku or "").strip().upper().startswith(("M", "N")):
        return {"stock_status": "normal", "stock_status_label": "ปกติ"}
    if bool(getattr(part, "active_ordering", False)):
        return {"stock_status": "ordering_now", "stock_status_label": "กำลังสั่ง"}
    stock = Decimal(str(stock_qty or 0))
    minimum = Decimal(str(part.min_stock or 0))
    if stock <= 0:
        return {"stock_status": "out_of_stock", "stock_status_label": "หมดในสต๊อก"}
    if minimum > 0 and stock < minimum:
        return {"stock_status": "low_stock", "stock_status_label": "ควรสั่งซื้อ"}
    return {"stock_status": "normal", "stock_status_label": "ปกติ"}


def part_json(part):
    return PartListSerializer(part).data


def extend_part_detail_data(part, data):

    inventory_rows = list(
        part.inventory.select_related("location").order_by("location__code")
    )
    discontinuation = PartDiscontinuation.objects.filter(part=part).select_related("marked_by", "restored_by").first()
    data["discontinued"] = bool(discontinuation and discontinuation.is_discontinued)
    data["discontinuation"] = ({
        "marked_at": discontinuation.marked_at.isoformat(),
        "marked_by": discontinuation.marked_by.name if discontinuation.marked_by else "",
        "reason": discontinuation.reason,
        "source": discontinuation.source,
        "notes": discontinuation.notes,
        "restored_at": discontinuation.restored_at.isoformat() if discontinuation.restored_at else "",
        "restored_by": discontinuation.restored_by.name if discontinuation.restored_by else "",
    } if discontinuation else None)
    if discontinuation:
        data["discontinuation_history"] = [
            {
                "action": item.action,
                "created_at": item.created_at.isoformat(),
                "actor": item.actor.name if item.actor else "",
                "reason": item.reason,
                "source": item.source,
                "notes": item.notes,
            }
            for item in discontinuation.history.select_related("actor").all()
        ]
    else:
        data["discontinuation_history"] = []
    data["replacement_parts"] = [
        {"id": str(link.replacement_part_id), "sku": link.replacement_part.sku,
         "name": link.replacement_part.name, "relation_type": link.relation_type, "notes": link.notes}
        for link in part.replacement_links.select_related("replacement_part").all()
    ]
    data["replaced_from_parts"] = [
        {"id": str(link.source_part_id), "sku": link.source_part.sku,
         "name": link.source_part.name, "relation_type": link.relation_type, "notes": link.notes}
        for link in part.replaced_from_links.select_related("source_part").all()
    ]
    data["replacement_history"] = [
        {
            "action": item.action,
            "created_at": item.created_at.isoformat(),
            "actor": item.actor.name if item.actor else "",
            "source_part_id": str(item.source_part_id) if item.source_part_id else "",
            "source_sku": item.source_sku,
            "source_name": item.source_name,
            "replacement_part_id": str(item.replacement_part_id) if item.replacement_part_id else "",
            "replacement_sku": item.replacement_sku,
            "replacement_name": item.replacement_name,
            "relation_type": item.relation_type,
            "notes": item.notes,
        }
        for item in PartReplacementHistory.objects.filter(
            Q(source_part=part) | Q(replacement_part=part)
        ).select_related("actor", "source_part", "replacement_part")
    ]
    data["inventory_locations"] = [
        {
            "id": str(row.id),
            "location_id": str(row.location_id) if row.location_id else "",
            "location_code": row.location.code if row.location else "",
            "warehouse": (row.location.warehouse or "") if row.location else "",
            "quantity": float(row.quantity or 0),
            "updated_at": timezone.localtime(row.updated_at).isoformat(),
        }
        for row in inventory_rows
    ]

    # Keep manually linked machines and add every machine that has actually
    # issued this part. The union is built at read time so edited/voided stock
    # history is reflected immediately without duplicating PartMachine rows.
    machine_links = PartMachine.objects.select_related("machine").filter(part=part)
    machine_rows = {}
    for link in machine_links:
        machine_rows[link.machine_id] = {
            "id": str(link.id),
            "machine_id": str(link.machine_id),
            "code": link.machine.code,
            "name": link.machine.name,
            "location": link.machine.location or "",
            "quantity_per_machine": float(link.quantity_per_machine or 0),
            "is_critical": link.is_critical,
            "position": link.position or "",
            "remark": link.remark or "",
            "linked": True,
            "from_issue_history": False,
            "issue_count": 0,
            "total_issued": 0.0,
            "last_issued_at": "",
        }

    issued_machines = (
        part.transactions.filter(
            is_void=False,
            transaction_type__in=["ISSUE", "OUT"],
            machine__isnull=False,
        )
        .values(
            "machine_id",
            "machine__code",
            "machine__name",
            "machine__location",
        )
        .annotate(
            issue_count=Count("id"),
            total_issued=Coalesce(
                Sum("quantity"),
                Value(Decimal("0")),
                output_field=QTY_FIELD,
            ),
            last_issued_at=Max("transaction_date"),
        )
    )
    for issued in issued_machines:
        machine_id = issued["machine_id"]
        history = {
            "from_issue_history": True,
            "issue_count": issued["issue_count"],
            "total_issued": float(issued["total_issued"] or 0),
            "last_issued_at": (
                timezone.localtime(issued["last_issued_at"]).isoformat()
                if issued["last_issued_at"]
                else ""
            ),
        }
        if machine_id in machine_rows:
            machine_rows[machine_id].update(history)
            continue
        machine_rows[machine_id] = {
            "id": f"history-{machine_id}",
            "machine_id": str(machine_id),
            "code": issued["machine__code"],
            "name": issued["machine__name"],
            "location": issued["machine__location"] or "",
            "quantity_per_machine": None,
            "is_critical": False,
            "position": "",
            "remark": "",
            "linked": False,
            **history,
        }

    data["machines"] = sorted(
        machine_rows.values(),
        key=lambda row: str(row["code"] or "").casefold(),
    )

    supplier_links = PartSupplier.objects.select_related("supplier").filter(
        part=part
    ).order_by("-is_preferred", "supplier__code")
    data["suppliers"] = [
        {
            "id": str(link.id),
            "supplier_id": str(link.supplier_id),
            "code": link.supplier.code,
            "name": link.supplier.name,
            "supplier_part_no": link.supplier_part_no or "",
            "unit_price": float(link.unit_price or 0),
            "currency": link.currency or "THB",
            "lead_time_days": link.lead_time_days or 0,
            "minimum_order_qty": float(link.minimum_order_qty or 0),
            "is_preferred": link.is_preferred,
            "last_quoted_at": link.last_quoted_at.isoformat() if link.last_quoted_at else "",
        }
        for link in supplier_links
    ]

    spare_set_links = (
        MachineSpareSetItem.objects
        .select_related("spare_set", "spare_set__machine")
        .filter(part=part, spare_set__active=True)
        .order_by("spare_set__machine__code", "spare_set__name")
    )
    data["spare_sets"] = [
        {
            "id": str(link.spare_set_id),
            "name": link.spare_set.name,
            "machine_code": link.spare_set.machine.code,
            "machine_name": link.spare_set.machine.name,
            "quantity": float(link.quantity or 0),
            "remark": link.remark or "",
        }
        for link in spare_set_links
    ]

    txs = (
        part.transactions.filter(is_void=False)
        .select_related("machine", "employee", "recorded_by_employee", "location")
        .order_by("-transaction_date")[:30]
    )
    data["recent_transactions"] = [
        {
            "id": str(tx.id),
            "transaction_no": tx.transaction_no,
            "transaction_type": tx.transaction_type,
            "quantity": float(tx.quantity or 0),
            "transaction_date": timezone.localtime(tx.transaction_date).isoformat(),
            "machine_code": tx.machine.code if tx.machine else "",
            "machine_name": tx.machine.name if tx.machine else "",
            "employee": tx.employee.name if tx.employee else "",
            "recorded_by": tx.recorded_by_employee.name if tx.recorded_by_employee else "",
            "location_code": tx.location.code if tx.location else "",
            "remark": tx.remark or "",
        }
        for tx in txs
    ]

    orders = (
        OrderRecord.objects.filter(
            part=part,
            is_deleted=False,
            procurement_phase=OrderRecord.PROCUREMENT_PURCHASE,
        )
        .select_related("machine", "vendor", "ordered_by")
        .order_by("-order_date", "-created_at")[:30]
    )
    data["recent_orders"] = [
        {
            "id": str(order.id),
            "order_number": order.order_number,
            "date": order.order_date.isoformat(),
            "factory": order.factory,
            "machine_code": order.machine.code if order.machine else "",
            "machine_name": order.machine.name if order.machine else "",
            "job": order.job,
            "amount": order.amount,
            "status": (
                OrderRecord.STATUS_CONFIRM
                if order.lifecycle_status == OrderRecord.LIFECYCLE_WAIT_CONFIRM
                else order.status
            ),
            "lifecycle_status": order.lifecycle_status,
            "po_number": order.po_number or "",
            "vendor_name": order.vendor.name if order.vendor else "",
            "due_date": order.due_date.isoformat() if order.due_date else "",
            "ordered_by": order.ordered_by.name if order.ordered_by else "",
        }
        for order in orders
    ]

    return data


def part_detail_json(part):
    return PartDetailSerializer(part).data


def base_parts():
    active_order = OrderRecord.objects.filter(
        part_id=OuterRef("pk"),
        is_deleted=False,
        procurement_phase=OrderRecord.PROCUREMENT_PURCHASE,
        lifecycle_status__in=[
            OrderRecord.LIFECYCLE_ACTIVE,
            OrderRecord.LIFECYCLE_WAIT_CONFIRM,
        ],
    )
    return (
        Part.objects.select_related("maker", "unit", "default_supplier", "location")
        .annotate(
            stock_qty=Coalesce(
                Sum("inventory__quantity"), Value(Decimal("0")), output_field=QTY_FIELD
            ),
            active_ordering=Exists(active_order),
            discontinued_flag=Exists(PartDiscontinuation.objects.filter(part_id=OuterRef("pk"), restored_at__isnull=True)),
        )
    )


@csrf_exempt
@api_view(["GET", "POST"])
@permission_classes([AllowAny])
def parts_list(request):
    permission = "can_view_parts" if request.method == "GET" else "can_edit_parts"
    actor, err = require_permission(request, permission)
    if err:
        return err

    if request.method == "GET":
        q = str(request.GET.get("q", "")).strip()
        warehouse = str(request.GET.get("warehouse", "")).strip().upper()
        active_raw = str(request.GET.get("active", "true")).strip().lower()
        is_active = active_raw not in {"0", "false", "inactive", "no"}

        qs = base_parts().only(*PART_LIST_ONLY_FIELDS).filter(active=is_active)
        count_qs = Part.objects.filter(active=is_active)

        if q:
            search_filter = (
                Q(sku__icontains=q)
                | Q(name__icontains=q)
                | Q(description__icontains=q)
                | Q(maker__name__icontains=q)
                | Q(location__code__icontains=q)
                | Q(remark__icontains=q)
            )
            qs = qs.filter(search_filter)
            count_qs = count_qs.filter(search_filter)

        # warehouse_code() maps MM-11 explicitly and treats every other
        # warehouse value as MM-4. Apply the same rule in SQL so filtering
        # happens before pagination.
        phase11 = (
            Q(location__warehouse__iexact="MM-11")
            | Q(location__warehouse__iexact="PHASE11")
            | Q(location__warehouse__iexact="PHASE 11")
        )
        if warehouse == "MM-11":
            qs = qs.filter(phase11)
            count_qs = count_qs.filter(phase11)
        elif warehouse == "MM-4":
            qs = qs.exclude(phase11)
            count_qs = count_qs.exclude(phase11)

        qs = qs.order_by("sku")
        # Django's Paginator reads count from the queryset. Attach a separate
        # filter-equivalent queryset so the count avoids the stock/order joins.
        qs.partsflow_count_queryset = count_qs
        paginator = PartListPagination()
        page_rows = paginator.paginate_queryset(qs, request)
        rows = PartListSerializer(page_rows, many=True).data
        return paginator.get_paginated_response(rows)

    return create_part(actor, request.data)


def normalize_warehouse(value):
    raw = str(value or "").strip().upper()
    if raw in {"MM-11", "PHASE11", "PHASE 11"}:
        return "MM-11"
    return "MM-4"


def normalize_stock_unit_code(value):
    raw = str(value or "").strip()
    normalized = raw.upper()
    if normalized == "PCS":
        return "PCS"
    if normalized in {"ROL", "ROLL"}:
        return "ROL"
    return raw


def resolve_part_relations(data, part=None):
    maker_name = str(data.get("maker_name", "")).strip()
    unit_code = normalize_stock_unit_code(data.get("unit_code", ""))
    location_code = str(data.get("location_code", "")).strip()

    maker = None
    unit = None
    if maker_name:
        maker, _ = Maker.objects.get_or_create(
            name=maker_name,
            defaults={"legacy_source": "WEB", "legacy_id": maker_name},
        )
    if unit_code:
        unit = Unit.objects.filter(code__iexact=unit_code, active=True).first()
        if unit is None:
            raise ValueError("UNIT นี้ไม่มีในรายการ กรุณาเลือกจาก Dropdown")

    supplier = Supplier.objects.filter(pk=data.get("supplier_id")).first() if data.get("supplier_id") else None

    location = None
    if location_code:
        location = Location.objects.filter(code__iexact=location_code).first()
        explicit_warehouse = data.get("warehouse")
        if location is None:
            current_wh = part.location.warehouse if part and part.location_id and part.location else ""
            warehouse = normalize_warehouse(explicit_warehouse or current_wh or "MM-4")
            location = Location.objects.create(
                code=location_code,
                name=location_code,
                warehouse=warehouse,
                active=True,
                legacy_source="WEB",
                legacy_id=location_code,
            )
        elif explicit_warehouse:
            # The person explicitly picked a warehouse for this location in
            # the form (even though it already exists) - honour it, so a
            # location that was mis-classified earlier can be corrected here.
            normalized = normalize_warehouse(explicit_warehouse)
            if location.warehouse != normalized:
                location.warehouse = normalized
                location.save(update_fields=["warehouse"])
    elif data.get("location_id"):
        location = Location.objects.filter(pk=data.get("location_id")).first()

    return maker, unit, supplier, location


def apply_part_fields(part, data):
    maker, unit, supplier, location = resolve_part_relations(data, part)
    part.sku = str(data.get("sku", part.sku if part.pk else "")).strip()
    part.name = str(data.get("name", part.name if part.pk else "")).strip()
    part.description = str(data.get("description", part.description if part.pk else "")).strip()
    if "maker_name" in data:
        part.maker = maker
    if "unit_code" in data:
        part.unit = unit
    if "supplier_id" in data:
        part.default_supplier = supplier
    if "location_id" in data or "location_code" in data:
        part.location = location
    if "image_path" in data:
        part.image_path = str(data.get("image_path") or "").strip()
    for field in ["min_stock", "max_stock", "reorder_qty", "last_purchase_price"]:
        if field in data:
            setattr(part, field, dec(data.get(field)))
    if "default_purchase_unit" in data:
        part.default_purchase_unit = str(data.get("default_purchase_unit") or "").strip()
    if "default_purchase_unit_conversion" in data:
        conversion = dec(data.get("default_purchase_unit_conversion"), default="1")
        if conversion <= 0:
            raise ValueError("อัตราแปลงหน่วยต้องมากกว่า 0")
        if conversion != conversion.to_integral_value():
            raise ValueError("จำนวนหน่วย Stock ต่อ 1 หน่วยจัดซื้อต้องเป็นจำนวนเต็ม")
        part.default_purchase_unit_conversion = conversion
    purchase_unit = part.default_purchase_unit.strip()
    stock_unit = (part.unit.code if part.unit_id else "").strip()
    if not purchase_unit or purchase_unit.casefold() == stock_unit.casefold():
        part.default_purchase_unit_conversion = Decimal("1")
    for field in ["vendor_lead_time_days", "purchasing_lead_time_days"]:
        if field in data:
            setattr(part, field, max(0, int(data.get(field) or 0)))
    part.total_lead_time_days = int(part.vendor_lead_time_days or 0) + int(part.purchasing_lead_time_days or 0)
    if "critical" in data:
        part.critical = bool(data.get("critical"))
    if "active" in data:
        part.active = bool(data.get("active"))
    if "remark" in data:
        part.remark = str(data.get("remark") or "").strip()
    if not part.sku or not part.name:
        raise ValueError("Part ID และ Part Name จำเป็นต้องใส่")


def create_part(actor, data):
    try:
        part = Part(legacy_source="WEB")
        apply_part_fields(part, data)
        part.legacy_id = part.sku
        if part.min_stock > 0 and not str(part.sku or "").upper().startswith(("M", "N")):
            from django.utils import timezone
            part.safety_stock_since = timezone.now()
        part.save()
        Inventory.objects.create(
            part=part,
            location=part.location,
            quantity=Decimal("0"),
            legacy_source="WEB",
            legacy_id=f"WEB:{part.sku}",
        )
        audit(actor, "CREATE", "Part", part.id, part_json(base_parts().get(pk=part.pk)))
        return Response(part_json(base_parts().get(pk=part.pk)), status=201)
    except (ValueError, IntegrityError) as exc:
        return Response({"detail": str(exc)}, status=400)


@csrf_exempt
@api_view(["GET", "PATCH", "DELETE"])
@permission_classes([AllowAny])
def part_detail(request, pk):
    permission = (
        "can_view_parts" if request.method == "GET"
        else "can_delete_parts" if request.method == "DELETE"
        else "can_edit_parts"
    )
    actor, err = require_permission(request, permission)
    if err:
        return err
    part = Part.objects.filter(pk=pk).first()
    if not part:
        return Response({"detail": "ไม่พบอะไหล่"}, status=404)
    if request.method == "GET":
        return Response(part_detail_json(base_parts().get(pk=pk)))
    if request.method == "DELETE":
        if part.active:
            return Response(
                {"detail": "ลบได้เฉพาะอะไหล่ที่ปิดใช้งาน (Inactive) แล้วเท่านั้น กรุณาปิดใช้งานก่อน"},
                status=400,
            )
        # A Part almost always has an Inventory row (created alongside the
        # Part) even when its quantity is 0 - that row's mere existence
        # must not block deletion. Check the actual total quantity instead.
        total_qty = Inventory.objects.filter(part=part).aggregate(
            total=Sum("quantity")
        )["total"] or 0
        if total_qty:
            return Response(
                {
                    "detail": f"ไม่สามารถลบได้ เนื่องจากยังมี Stock คงเหลือรวม {total_qty} หน่วย กรุณาปรับ Stock ให้เป็น 0 ก่อน"
                },
                status=400,
            )
        if StockTransaction.objects.filter(part=part).exists():
            return Response(
                {
                    "detail": "ไม่สามารถลบได้ เนื่องจากมีประวัติ Stock Transaction ผูกอยู่ (เก็บไว้เพื่อรักษาประวัติการเบิก-รับ)"
                },
                status=400,
            )
        snapshot = {"sku": part.sku, "name": part.name}
        # Zero-quantity Inventory rows are just "no stock here" pointers,
        # safe to clear now that we've confirmed there's really no stock.
        Inventory.objects.filter(part=part).delete()
        try:
            part.delete()
        except ProtectedError:
            return Response(
                {"detail": "ไม่สามารถลบได้ เนื่องจากยังมีข้อมูลอื่นผูกอยู่กับอะไหล่นี้"},
                status=400,
            )
        audit(actor, "DELETE", "Part", pk, snapshot)
        return Response({"ok": True})
    before = part_json(base_parts().get(pk=pk))
    try:
        old_minimum = part.min_stock
        current_stock = part.inventory.aggregate(total=Sum("quantity"))["total"] or 0
        apply_part_fields(part, request.data)
        part.save()
        if old_minimum != part.min_stock:
            from .safety_stock_state import sync_part_safety_stock_transition
            was_low = old_minimum > 0 and current_stock < old_minimum
            is_low = part.min_stock > 0 and current_stock < part.min_stock
            sync_part_safety_stock_transition(
                part, current_stock, current_stock,
                force_entry=(not was_low and is_low),
            )
        # Keep the first inventory location aligned only when there is exactly one inventory row.
        inv = list(Inventory.objects.filter(part=part).order_by("pk"))
        if len(inv) == 1 and inv[0].location_id != part.location_id:
            inv[0].location = part.location
            inv[0].save(update_fields=["location", "updated_at"])
        after = part_json(base_parts().get(pk=pk))
        audit(actor, "UPDATE", "Part", part.id, {"before": before, "after": after})
        return Response(after)
    except (ValueError, IntegrityError) as exc:
        return Response({"detail": str(exc)}, status=400)


PART_IMAGE_MAX_BYTES = 10 * 1024 * 1024

PART_IMAGE_EXTENSIONS = {
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/gif": ".gif",
    "image/heic": ".jpg",
    "image/heif": ".jpg",
    "image/heic-sequence": ".jpg",
    "image/heif-sequence": ".jpg",
}


def _safe_part_image_folder(value):
    safe = re.sub(r"[^A-Za-z0-9._-]+", "_", str(value or "").strip())
    return safe[:80] or "part"


@csrf_exempt
@api_view(["GET", "POST"])
@permission_classes([AllowAny])
def part_image(request, pk):
    permission = "can_edit_parts" if request.method == "POST" else "can_view_parts"
    actor, err = require_permission(request, permission)
    if err:
        return err

    part = Part.objects.filter(pk=pk, active=True).only(
        "id", "sku", "image_path", "image_storage"
    ).first()
    if not part:
        return Response({"detail": "ไม่พบอะไหล่"}, status=404)

    # ------------------------------------------------------------------
    # POST: upload to Supabase Storage for web delivery, then attempt a
    # verified secondary copy in Google Drive. Part.image_path remains a
    # logical DATA1_Images/... path rather than a vendor-specific public URL.
    # ------------------------------------------------------------------
    if request.method == "POST":
        upload_provider = image_storage_provider()
        if not storage_enabled(upload_provider):
            return Response(
                {
                    "detail":
                    "Supabase image storage ยังไม่ได้เปิดใช้งาน "
                    "(SUPABASE_IMAGE_STORAGE_ENABLED=true)"
                },
                status=503,
            )

        upload = request.FILES.get("image")
        if not upload:
            return Response({"detail": "กรุณาเลือกไฟล์รูปภาพ"}, status=400)

        content_type = str(
            getattr(upload, "content_type", "") or ""
        ).lower().split(";", 1)[0].strip()

        extension = PART_IMAGE_EXTENSIONS.get(content_type)
        if not extension:
            return Response(
                {
                    "detail":
                    "รองรับเฉพาะ JPG, PNG, WEBP และ GIF"
                },
                status=400,
            )

        size = int(getattr(upload, "size", 0) or 0)
        if size <= 0:
            return Response({"detail": "ไฟล์รูปภาพว่างเปล่า"}, status=400)
        if size > PART_IMAGE_MAX_BYTES:
            return Response(
                {"detail": "รูปภาพต้องมีขนาดไม่เกิน 10 MB"},
                status=400,
            )

        original_payload = upload.read()
        original_size = len(original_payload)
        try:
            payload, content_type = optimize_part_image(original_payload, content_type)
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=400)
        digest = hashlib.sha256(payload).hexdigest()

        sku_folder = _safe_part_image_folder(part.sku)
        # Keep the filename recognizable as the Part ID while retaining
        # a digest-versioned folder so every upload has a distinct Storage
        # object and CDN URL. Previous images remain untouched.
        logical_path = (
            f"DATA1_Images/WebUploads/"
            f"{sku_folder}/{digest[:24]}/{sku_folder}{extension}"
        )
        object_path = storage_object_path(logical_path)

        try:
            upload_object(
                object_path,
                payload,
                content_type=content_type,
                upsert=False,
                provider=upload_provider,
            )
        except SupabaseStorageConfigError as exc:
            return Response({"detail": str(exc)}, status=503)
        except SupabaseStorageRequestError as exc:
            return Response({"detail": str(exc)}, status=502)
        except Exception:
            return Response(
                {"detail": "อัปโหลดรูปไปยัง Image Storage ไม่สำเร็จ"},
                status=502,
            )

        # The configured image provider is the delivery path. Google Drive is a secondary,
        # verified backup; failure must not make the new image unusable.
        backup_result = {"status": "pending", "verified": False}
        try:
            backup_result = backup_web_upload(
                sku_folder=sku_folder,
                filename=f"{sku_folder}{extension}",
                payload=payload,
                content_type=content_type,
            )
        except DriveImageConfigError as exc:
            backup_result = {
                "status": "pending",
                "verified": False,
                "detail": str(exc)[:300],
            }
        except Exception:
            backup_result = {
                "status": "pending",
                "verified": False,
                "detail": "สำรอง Google Drive ไม่สำเร็จ ต้องตรวจสอบและลองใหม่",
            }

        before = part_json(base_parts().get(pk=pk))
        part.image_path = logical_path
        part.image_storage = upload_provider
        part.save()
        after = part_json(base_parts().get(pk=pk))

        audit(
            actor,
            "UPDATE",
            "Part",
            part.id,
            {
                "before": before,
                "after": after,
                "image_upload": {
                    "filename": str(getattr(upload, "name", "") or ""),
                    "content_type": content_type,
                    "size": len(payload),
                    "original_size": original_size,
                    "optimized_size": len(payload),
                    "saved_bytes": max(0, original_size - len(payload)),
                    "sha256": digest,
                    "storage_object": object_path,
                    "drive_backup": backup_result,
                },
            },
        )

        after['image_backup'] = backup_result
        return Response(after)

    # ------------------------------------------------------------------
    # GET: existing Google Drive fallback.
    # Normal image traffic uses the direct Supabase URL returned by
    # part_json(); this endpoint is only the backup/fallback path.
    # ------------------------------------------------------------------
    if not part.image_path:
        return Response({"detail": "ไม่พบรูปอะไหล่"}, status=404)

    if not is_drive_relative_path(part.image_path):
        return Response(
            {"detail": "รายการนี้ไม่ได้ใช้ Google Drive relative path"},
            status=404,
        )

    try:
        file_id, mime_type, filename = resolve_drive_file(part.image_path)
        payload = download_drive_file(file_id)
    except DriveImageNotFound as exc:
        return Response({"detail": str(exc)}, status=404)
    except DriveImageConfigError as exc:
        return Response({"detail": str(exc)}, status=503)
    except Exception:
        return Response(
            {"detail": "ไม่สามารถอ่านรูปจาก Google Drive ได้"},
            status=502,
        )

    response = HttpResponse(
        payload,
        content_type=mime_type or "application/octet-stream",
    )
    response["Content-Disposition"] = (
        f'inline; filename="{filename.replace(chr(34), "")}"'
    )
    response["Cache-Control"] = (
        "public, max-age=31536000, immutable"
    )
    return response


@api_view(["GET"])
@permission_classes([AllowAny])
def inventory_list(request):
    _, err = require_permission(request, "can_view_parts")
    if err:
        return err
    qs = Inventory.objects.select_related("part", "part__unit", "location").order_by("part__sku")
    return Response(
        {
            "results": [
                {
                    "id": str(x.id),
                    "part_id": str(x.part_id),
                    "sku": x.part.sku,
                    "name": x.part.name,
                    "location": x.location.code if x.location else "",
                    "quantity": float(x.quantity or 0),
                    "unit": x.part.unit.code if x.part.unit else "",
                }
                for x in qs[:5000]
            ]
        }
    )


def supplier_json(item):
    return {
        "id": str(item.id),
        "code": item.code,
        "name": item.name,
        "contact": item.contact or "",
        "phone": item.phone or "",
        "email": item.email or "",
        "lead_time_days": item.lead_time_days or 0,
        "active": item.active,
        "remark": item.remark or "",
        "contacts": [
            {
                "id": str(c.id),
                "name": c.name,
                "role": c.role,
                "phone": c.phone,
                "email": c.email,
                "remark": c.remark,
            }
            for c in item.contacts.all()
        ],
    }


@csrf_exempt
@api_view(["GET", "POST"])
@permission_classes([AllowAny])
def suppliers_list(request):
    permission = "can_view_suppliers" if request.method == "GET" else "can_add_supplier"
    actor, err = require_permission(request, permission)
    if err:
        return err
    if request.method == "GET":
        q = str(request.GET.get("q", "")).strip()
        qs = Supplier.objects.all().prefetch_related("contacts").order_by("code")
        if q:
            qs = qs.filter(Q(code__icontains=q) | Q(name__icontains=q))
        return Response({"results": [supplier_json(x) for x in qs[:2000]]})
    code = str(request.data.get("code", "")).strip()
    name = str(request.data.get("name", "")).strip()
    if not code or not name:
        return Response({"detail": "Vendor Code และ Vendor Name จำเป็นต้องใส่"}, status=400)
    try:
        item = Supplier.objects.create(
            code=code,
            name=name,
            contact=str(request.data.get("contact", "")).strip(),
            phone=str(request.data.get("phone", "")).strip(),
            email=str(request.data.get("email", "")).strip(),
            rfq_message=str(request.data.get("rfq_message", "")),
            lead_time_days=max(0, int(request.data.get("lead_time_days") or 0)),
            active=bool(request.data.get("active", True)),
            remark=str(request.data.get("remark", "")).strip(),
            legacy_source="WEB",
            legacy_id=code,
        )
        audit(actor, "CREATE", "Supplier", item.id, supplier_json(item))
        return Response(supplier_json(item), status=201)
    except IntegrityError:
        return Response({"detail": "Vendor Code นี้มีอยู่แล้ว"}, status=400)


@csrf_exempt
@api_view(["PATCH", "DELETE"])
@permission_classes([AllowAny])
def supplier_detail(request, pk):
    actor, err = require_permission(
        request, "can_delete_supplier" if request.method == "DELETE" else "can_edit_supplier"
    )
    if err:
        return err
    item = Supplier.objects.filter(pk=pk).first()
    if not item:
        return Response({"detail": "ไม่พบ Vendor"}, status=404)
    before = supplier_json(item)
    if request.method == "DELETE":
        item.active = False
        item.save(update_fields=["active", "updated_at"])
        audit(actor, "DELETE", "Supplier", item.id, before)
        return Response({"success": True})
    for field in ["code", "name", "contact", "phone", "email", "remark"]:
        if field in request.data:
            setattr(item, field, str(request.data.get(field) or "").strip())
    if "rfq_message" in request.data:
        item.rfq_message = str(request.data.get("rfq_message") or "")
    if "lead_time_days" in request.data:
        item.lead_time_days = max(0, int(request.data.get("lead_time_days") or 0))
    if "active" in request.data:
        item.active = bool(request.data.get("active"))
    try:
        item.save()
    except IntegrityError:
        return Response({"detail": "Vendor Code นี้มีอยู่แล้ว"}, status=400)
    audit(actor, "UPDATE", "Supplier", item.id, {"before": before, "after": supplier_json(item)})
    return Response(supplier_json(item))


@csrf_exempt
@api_view(["POST"])
@permission_classes([AllowAny])
def supplier_contacts_list(request, pk):
    actor, err = require_permission(request, "can_edit_supplier")
    if err:
        return err
    supplier = Supplier.objects.filter(pk=pk).first()
    if not supplier:
        return Response({"detail": "ไม่พบ Vendor"}, status=404)
    contact = SupplierContact.objects.create(
        supplier=supplier,
        name=str(request.data.get("name", "")).strip(),
        role=str(request.data.get("role", "")).strip(),
        phone=str(request.data.get("phone", "")).strip(),
        email=str(request.data.get("email", "")).strip(),
        remark=str(request.data.get("remark", "")).strip(),
    )
    audit(actor, "CREATE", "SupplierContact", contact.id, {"supplier_id": str(supplier.id)})
    return Response(supplier_json(supplier), status=201)


@csrf_exempt
@api_view(["PATCH", "DELETE"])
@permission_classes([AllowAny])
def supplier_contact_detail(request, pk, contact_pk):
    actor, err = require_permission(request, "can_edit_supplier")
    if err:
        return err
    contact = SupplierContact.objects.filter(pk=contact_pk, supplier_id=pk).select_related("supplier").first()
    if not contact:
        return Response({"detail": "ไม่พบ Contact"}, status=404)
    supplier = contact.supplier
    if request.method == "DELETE":
        contact.delete()
        audit(actor, "DELETE", "SupplierContact", contact_pk, {"supplier_id": str(supplier.id)})
        return Response(supplier_json(supplier))
    for field in ["name", "role", "phone", "email", "remark"]:
        if field in request.data:
            setattr(contact, field, str(request.data.get(field) or "").strip())
    contact.save()
    audit(actor, "UPDATE", "SupplierContact", contact.id, {"supplier_id": str(supplier.id)})
    return Response(supplier_json(supplier))


def machine_json(item):
    return {
        "id": str(item.id),
        "code": item.code,
        "name": item.name,
        "dept_code": item.dept_code or "",
        "work_code": item.work_code or "",
        "location": item.location or "",
        "machine_type": item.machine_type or "",
        "active": item.active,
        "remark": item.remark or "",
    }


@csrf_exempt
@api_view(["GET", "POST"])
@permission_classes([AllowAny])
def machines_list(request):
    permission = "can_view_machines" if request.method == "GET" else "can_add_machine"
    actor, err = require_permission(request, permission)
    if err:
        return err
    if request.method == "GET":
        q = str(request.GET.get("q", "")).strip()
        qs = Machine.objects.all().order_by("code")
        if q:
            qs = qs.filter(
                Q(code__icontains=q)
                | Q(name__icontains=q)
                | Q(dept_code__icontains=q)
                | Q(work_code__icontains=q)
            )
        return Response({"results": [machine_json(x) for x in qs[:3000]]})
    code = str(request.data.get("code", "")).strip()
    name = str(request.data.get("name", "")).strip() or code
    if not code:
        return Response({"detail": "Machine Code จำเป็นต้องใส่"}, status=400)
    try:
        item = Machine.objects.create(
            code=code,
            name=name,
            dept_code=str(request.data.get("dept_code", "")).strip(),
            work_code=str(request.data.get("work_code", "")).strip(),
            location=str(request.data.get("location", "")).strip(),
            machine_type=str(request.data.get("machine_type", "")).strip(),
            active=bool(request.data.get("active", True)),
            remark=str(request.data.get("remark", "")).strip(),
            legacy_source="WEB",
            legacy_id=code,
        )
        audit(actor, "CREATE", "Machine", item.id, machine_json(item))
        return Response(machine_json(item), status=201)
    except IntegrityError:
        return Response({"detail": "Machine Code นี้มีอยู่แล้ว"}, status=400)


@csrf_exempt
@api_view(["PATCH", "DELETE"])
@permission_classes([AllowAny])
def machine_detail(request, pk):
    actor, err = require_permission(
        request, "can_delete_machine" if request.method == "DELETE" else "can_edit_machine"
    )
    if err:
        return err
    item = Machine.objects.filter(pk=pk).first()
    if not item:
        return Response({"detail": "ไม่พบเครื่องจักร"}, status=404)
    before = machine_json(item)
    if request.method == "DELETE":
        item.active = False
        item.save(update_fields=["active", "updated_at"])
        audit(actor, "DELETE", "Machine", item.id, before)
        return Response({"success": True})
    for field in ["code", "name", "dept_code", "work_code", "location", "machine_type", "remark"]:
        if field in request.data:
            setattr(item, field, str(request.data.get(field) or "").strip())
    if "active" in request.data:
        item.active = bool(request.data.get("active"))
    try:
        item.save()
    except IntegrityError:
        return Response({"detail": "Machine Code นี้มีอยู่แล้ว"}, status=400)
    audit(actor, "UPDATE", "Machine", item.id, {"before": before, "after": machine_json(item)})
    return Response(machine_json(item))


@api_view(["GET"])
@permission_classes([AllowAny])
def options(request):
    _, err = require_permission(request)
    if err:
        return err

    cached = get_cached_options()
    if cached is not None:
        return Response(cached)

    defaults = ["SPARE", "REPAIR", "MODIFY", "AUTOMATION", "PM", "GENERAL"]
    for code in defaults:
        JobType.objects.get_or_create(code=code, defaults={"name": code})

    employees = Employee.objects.filter(active=True).only(
        "id", "employee_code", "name", "department", "role", "active"
    ).order_by("employee_code")
    machines = Machine.objects.filter(active=True).only(
        "id", "code", "name", "dept_code", "work_code", "location",
        "machine_type", "active", "remark"
    ).order_by("code")
    contact_rows = SupplierContact.objects.only(
        "id", "supplier_id", "name", "role", "phone", "email", "remark",
        "created_at"
    ).order_by("created_at")
    vendors = Supplier.objects.filter(active=True).only(
        "id", "code", "name", "contact", "phone", "email",
        "lead_time_days", "active", "remark", "rfq_message"
    ).prefetch_related(Prefetch("contacts", queryset=contact_rows)).order_by("code")
    locations = Location.objects.filter(active=True).only(
        "id", "code", "name", "warehouse", "active"
    ).order_by("code")
    units = Unit.objects.filter(active=True).only(
        "id", "code", "name", "active"
    ).order_by("code")
    jobs = JobType.objects.filter(active=True).only(
        "id", "code", "active"
    ).order_by("code")

    payload = {
        "employees": [
            {
                "id": str(e.id),
                "employee_code": e.employee_code,
                "name": e.name,
                "department": e.department or "",
                "role": e.role or "",
            }
            for e in employees
        ],
        "machines": [machine_json(x) for x in machines],
        "vendors": [supplier_json(x) for x in vendors],
        "locations": [
            {
                "id": str(x.id),
                "code": x.code,
                "name": x.name or "",
                "warehouse": x.warehouse or "MM-4",
            }
            for x in locations
        ],
        "units": [
            {"id": str(x.id), "code": x.code, "name": x.name}
            for x in units
        ],
        "jobs": [x.code for x in jobs],
        "warehouses": [
            {"value": "MM-4", "label": "Phase4"},
            {"value": "MM-11", "label": "Phase11"},
        ],
    }
    set_cached_options(payload)
    return Response(payload)


@api_view(["GET"])
@permission_classes([AllowAny])
def safety_stock(request):
    _, err = require_permission(request, "can_view_safety_stock")
    if err:
        return err

    # Keep the existing eligibility rules, but let PostgreSQL filter parts
    # before they cross the database connection and resolve related data in
    # one query instead of issuing one transaction query per result row.
    latest_issue = StockTransaction.objects.filter(
        part_id=OuterRef("pk"),
        is_void=False,
        transaction_type__in=["OUT", "ISSUE", "TRANSFER_OUT"],
    ).order_by("-transaction_date")

    parts = (
        base_parts()
        .filter(
            active=True,
            min_stock__gt=0,
            stock_qty__lt=F("min_stock"),
        )
        .exclude(sku__istartswith="N")
        .exclude(sku__istartswith="M")
        .annotate(
            last_machine_code=Subquery(latest_issue.values("machine__code")[:1]),
            last_machine_id=Subquery(latest_issue.values("machine_id")[:1]),
            last_machine_name=Subquery(latest_issue.values("machine__name")[:1]),
        )
        .filter(active_ordering=False)
        .order_by("sku")
    )

    rows = [
        {
            **part_json(part),
            "last_machine": part.last_machine_code or "",
            "last_machine_id": str(UUID(str(part.last_machine_id))) if part.last_machine_id else "",
            "last_machine_name": part.last_machine_name or "",
            "order_qty": float(part.reorder_qty or 0),
        }
        for part in parts
    ]
    return Response({"count": len(rows), "results": rows})
