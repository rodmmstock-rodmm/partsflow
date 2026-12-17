from django.db import IntegrityError, transaction
from django.db.models import Q
from django.utils import timezone
from django.views.decorators.csrf import csrf_exempt
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from .audit_utils import audit
from .auth_api import require_permission
from .safety_stock_state import clear_safety_stock_timestamp_for_order
from .models import FastOrderPreset, Machine, OrderRecord, Part
from .order_api import (
    apply_order_info,
    generate_order_number,
    order_json,
    order_queryset,
)


def preset_queryset():
    return FastOrderPreset.objects.select_related(
        "part",
        "part__maker",
        "part__unit",
        "part__location",
        "machine",
        "created_by_employee",
    )


def preset_json(item):
    part = item.part
    return {
        "id": str(item.id),
        "factory": item.factory,
        "machine_id": str(item.machine_id) if item.machine_id else "",
        "machine_code": item.machine.code if item.machine_id else "",
        "machine_name": item.machine.name if item.machine_id else "",
        "part_id": str(item.part_id),
        "item_id": part.sku,
        "part_name": part.name,
        "part_detail": part.description or "",
        "maker": part.maker.name if part.maker else "",
        "amount": item.amount,
        "reorder_qty": float(part.reorder_qty or 0),
        "unit": part.unit.code if part.unit else "",
        "location": part.location.code if part.location else "",
        "remark": item.remark or "",
        "active": item.active,
        "created_by": (
            item.created_by_employee.name
            if item.created_by_employee else ""
        ),
    }


@csrf_exempt
@api_view(["GET", "POST"])
@permission_classes([AllowAny])
def fast_orders(request):
    actor, err = require_permission(request)
    if err:
        return err
    from .auth_api import permissions_for
    permissions = permissions_for(actor)
    can_stock_fast_order = bool(permissions.get("can_add_fast_order_from_stock"))
    if request.method == "GET":
        if not (permissions.get("can_view_fast_orders") or can_stock_fast_order):
            return Response({"detail": "คุณไม่มีสิทธิ์ใช้งานส่วนนี้"}, status=403)
    elif not (permissions.get("can_add_order") or can_stock_fast_order):
        return Response({"detail": "คุณไม่มีสิทธิ์ใช้งานส่วนนี้"}, status=403)

    if request.method == "GET":
        q = str(request.GET.get("q", "")).strip()
        active_raw = str(request.GET.get("active", "true")).strip().lower()
        active = active_raw not in {"false", "0", "no", "inactive"}

        qs = preset_queryset().filter(active=active)
        if can_stock_fast_order and not permissions.get("can_view_orders"):
            qs = qs.filter(machine__isnull=True)
        if q:
            qs = qs.filter(
                Q(part__sku__icontains=q) | Q(part__name__icontains=q)
            )

        return Response(
            {"results": [preset_json(x) for x in qs.order_by("part__sku")[:2000]]}
        )

    part_id = str(request.data.get("part_id") or "").strip()
    machine_id = str(request.data.get("machine_id") or "").strip()
    if can_stock_fast_order and not permissions.get("can_add_order") and machine_id:
        return Response({"detail": "สิทธิ์เพิ่ม Fast Order จาก Stock ใช้ได้เฉพาะรายการทั่วไป"}, status=403)
    factory = str(request.data.get("factory") or "MM-4").strip().upper()

    if factory not in {"MM-4", "MM-11"}:
        return Response({"detail": "Factory ไม่ถูกต้อง"}, status=400)

    part = Part.objects.filter(pk=part_id, active=True).first()
    if not part:
        return Response({"detail": "ไม่พบ Part ID ที่เลือก"}, status=400)

    try:
        amount = _parse_amount(request.data.get("amount"))
    except ValueError as exc:
        return Response({"detail": str(exc)}, status=400)

    # Machine is optional - general consumables (e.g. screws) aren't tied to
    # one specific machine.
    machine = None
    if machine_id:
        machine = Machine.objects.filter(pk=machine_id, active=True).first()
        if not machine:
            return Response({"detail": "ไม่พบ Machine ที่เลือก"}, status=400)

    try:
        item = FastOrderPreset.objects.create(
            factory=factory,
            amount=amount,
            machine=machine,
            part=part,
            remark=str(request.data.get("remark") or "").strip(),
            created_by_employee=actor,
        )
    except IntegrityError:
        return Response(
            {
                "detail":
                "Fast Order ของ Item / Machine / Factory นี้มีอยู่แล้ว"
            },
            status=400,
        )

    audit(actor, "CREATE_FAST_ORDER", "FastOrderPreset", item.id, preset_json(item))
    return Response(preset_json(preset_queryset().get(pk=item.pk)), status=201)


@csrf_exempt
@api_view(["PATCH", "DELETE"])
@permission_classes([AllowAny])
def fast_order_detail(request, pk):
    actor, err = require_permission(request)
    if err:
        return err
    from .auth_api import permissions_for
    permissions = permissions_for(actor)
    can_add_order = bool(permissions.get("can_add_order"))
    can_stock_fast_order = bool(permissions.get("can_add_fast_order_from_stock"))
    if not (can_add_order or can_stock_fast_order):
        return Response({"detail": "คุณไม่มีสิทธิ์ใช้งานส่วนนี้"}, status=403)

    item = preset_queryset().filter(pk=pk).first()
    if not item:
        return Response({"detail": "ไม่พบ Fast Order"}, status=404)

    if not can_add_order:
        if (
            request.method != "PATCH"
            or set(request.data.keys()) != {"active"}
            or request.data.get("active") is not True
            or item.machine_id is not None
        ):
            return Response(
                {"detail": "สิทธิ์นี้ใช้ได้เฉพาะเปิดใช้งาน Fast Order ทั่วไปจาก Stock"},
                status=403,
            )

    if request.method == "DELETE":
        item.active = False
        item.save(update_fields=["active", "updated_at"])
        audit(
            actor,
            "DELETE_FAST_ORDER",
            "FastOrderPreset",
            item.id,
            preset_json(item),
        )
        return Response({"ok": True})

    before = preset_json(item)

    if "amount" in request.data:
        try:
            item.amount = _parse_amount(request.data.get("amount"))
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=400)
    if "remark" in request.data:
        item.remark = str(request.data.get("remark") or "").strip()
    if "factory" in request.data:
        factory = str(request.data.get("factory") or "").strip().upper()
        if factory not in {"MM-4", "MM-11"}:
            return Response({"detail": "Factory ไม่ถูกต้อง"}, status=400)
        item.factory = factory
    if "part_id" in request.data:
        part = Part.objects.filter(
            pk=request.data.get("part_id"),
            active=True,
        ).first()
        if not part:
            return Response({"detail": "ไม่พบ Part ID ที่เลือก"}, status=400)
        item.part = part
    if "machine_id" in request.data:
        new_machine_id = str(request.data.get("machine_id") or "").strip()
        if not new_machine_id:
            item.machine = None
        else:
            machine = Machine.objects.filter(pk=new_machine_id, active=True).first()
            if not machine:
                return Response({"detail": "ไม่พบ Machine ที่เลือก"}, status=400)
            item.machine = machine
    if "active" in request.data:
        item.active = bool(request.data.get("active"))

    try:
        item.save()
    except IntegrityError:
        return Response(
            {
                "detail":
                "Fast Order ของ Item / Machine / Factory นี้มีอยู่แล้ว"
            },
            status=400,
        )

    after = preset_json(preset_queryset().get(pk=item.pk))
    audit(
        actor,
        "UPDATE_FAST_ORDER",
        "FastOrderPreset",
        item.id,
        {"before": before, "after": after},
    )
    return Response(after)


def _create_order_from_preset(preset, amount, machine_id, actor):
    """Create one real Order from a Fast Order preset. Caller controls the
    transaction/atomic scope so this can be used for a single order or
    looped for a bulk order without nesting savepoints per item."""
    order = OrderRecord(
        order_number=generate_order_number(),
        order_date=timezone.localdate(),
        recorded_by=actor,
        source_type="NORMAL",
        edit_workflow_enabled=True,
    )
    apply_order_info(
        order,
        {
            "date": timezone.localdate().isoformat(),
            "factory": preset.factory,
            "machine_id": machine_id,
            "job": "SPARE",
            "urgent_status": "",
            "pending_data_date": "",
            "part_id": str(preset.part_id),
            "amount": amount,
            "remark": preset.remark,
            "ordered_by_id": str(actor.id),
        },
        creating=True,
    )
    order.save()
    clear_safety_stock_timestamp_for_order(order)

    audit(
        actor,
        "FAST_ORDER_TO_NORMAL",
        "OrderRecord",
        order.id,
        {
            "fast_order_id": str(preset.id),
            "amount": amount,
            "job": "SPARE",
            "order_number": order.order_number,
        },
    )
    return order


def _parse_amount(raw):
    try:
        amount = int(raw or 0)
    except (TypeError, ValueError):
        raise ValueError("จำนวนต้องเป็นจำนวนเต็ม")
    if amount <= 0:
        raise ValueError("จำนวนต้องมากกว่า 0")
    return amount


@csrf_exempt
@api_view(["POST"])
@permission_classes([AllowAny])
def fast_order_create_normal(request, pk):
    """Create a Normal Order from a preset.

    User only supplies amount. JOB is always SPARE and Ordered By is the
    currently logged-in employee.
    """
    actor, err = require_permission(request, "can_add_order")
    if err:
        return err

    preset = preset_queryset().filter(pk=pk, active=True).first()
    if not preset:
        return Response({"detail": "ไม่พบ Fast Order หรือรายการถูกปิดใช้งาน"}, status=404)

    try:
        amount = _parse_amount(request.data.get("amount"))
    except ValueError as exc:
        return Response({"detail": str(exc)}, status=400)

    # A Fast Order preset for a general consumable (e.g. screws) carries no
    # machine of its own - the actual purchase order still needs one, so the
    # orderer picks it here at order time instead.
    machine_id = str(preset.machine_id) if preset.machine_id else str(request.data.get("machine_id") or "").strip()
    if not machine_id:
        return Response({"detail": "กรุณาเลือก Machine สำหรับ Order นี้"}, status=400)

    try:
        with transaction.atomic():
            order = _create_order_from_preset(preset, amount, machine_id, actor)
        return Response(
            order_json(order_queryset().get(pk=order.pk)),
            status=201,
        )
    except (ValueError, IntegrityError) as exc:
        return Response({"detail": str(exc)}, status=400)


@csrf_exempt
@api_view(["POST"])
@permission_classes([AllowAny])
def fast_orders_bulk_order(request):
    """Create Normal Orders from several presets in one go.

    Body: {"items": [{"id": <preset id>, "amount": <int>}, ...],
           "machine_id": <optional - used for any item whose own preset has
           no machine>}. All-or-nothing: if any item fails validation, no
           orders are created.
    """
    actor, err = require_permission(request, "can_add_order")
    if err:
        return err

    raw_items = request.data.get("items")
    if not isinstance(raw_items, list) or not raw_items:
        return Response({"detail": "กรุณาเลือกอย่างน้อย 1 รายการ"}, status=400)

    shared_machine_id = str(request.data.get("machine_id") or "").strip()

    parsed = []
    for raw in raw_items:
        preset_id = str((raw or {}).get("id") or "").strip()
        preset = preset_queryset().filter(pk=preset_id, active=True).first()
        if not preset:
            return Response({"detail": "ไม่พบ Fast Order บางรายการ หรือถูกปิดใช้งานแล้ว"}, status=404)

        try:
            amount = _parse_amount((raw or {}).get("amount"))
        except ValueError as exc:
            return Response(
                {"detail": f"{preset.part.sku}: {exc}"},
                status=400,
            )

        machine_id = str(preset.machine_id) if preset.machine_id else shared_machine_id
        if not machine_id:
            return Response(
                {"detail": f"กรุณาเลือก Machine สำหรับ {preset.part.sku} (ไม่มี Machine ผูกไว้)"},
                status=400,
            )

        parsed.append((preset, amount, machine_id))

    try:
        with transaction.atomic():
            created = [
                _create_order_from_preset(preset, amount, machine_id, actor)
                for preset, amount, machine_id in parsed
            ]
        orders = order_queryset().filter(pk__in=[o.pk for o in created])
        by_pk = {o.pk: o for o in orders}
        return Response(
            {
                "count": len(created),
                "results": [order_json(by_pk[o.pk]) for o in created],
            },
            status=201,
        )
    except (ValueError, IntegrityError) as exc:
        return Response({"detail": str(exc)}, status=400)
