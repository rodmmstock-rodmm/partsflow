from django.db import IntegrityError, transaction
from django.db.models import Q
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from django.views.decorators.csrf import csrf_exempt
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from .audit_utils import audit
from .auth_api import require_permission
from .models import Employee, ToolingVehicleKey, ToolingVehicleKeyLoan
from .supabase_storage import public_image_url


def employee_json(employee):
    return {
        "id": str(employee.id),
        "name": employee.name,
        "image_url": public_image_url(employee.image_path, provider=(getattr(employee, "image_storage", "supabase") or "supabase")) if employee.image_path else "",
    }


def _employees(employee_ids):
    if not isinstance(employee_ids, list):
        return None
    ids = [str(value) for value in employee_ids if str(value).strip()]
    try:
        employees = list(Employee.objects.filter(id__in=ids, active=True).order_by("name"))
    except (TypeError, ValueError):
        return None
    return employees if len(employees) == len(set(ids)) else None


def loan_json(loan):
    return {
        "id": str(loan.id),
        "key_id": str(loan.key_id),
        "vehicle_number": loan.key.vehicle_number,
        "key_label": loan.key.label,
        "borrower_employee_id": str(loan.borrower_employee_id or ""),
        "borrower_name": loan.borrower_name,
        "borrower_image_url": public_image_url(loan.borrower_employee.image_path, provider=(getattr(loan.borrower_employee, "image_storage", "supabase") or "supabase")) if loan.borrower_employee and loan.borrower_employee.image_path else "",
        "borrowed_at": loan.borrowed_at.isoformat() if loan.borrowed_at else "",
        "returned_by_employee_id": str(loan.returned_by_employee_id or ""),
        "returned_by_name": loan.returned_by_name,
        "returned_by_image_url": public_image_url(loan.returned_by_employee.image_path, provider=(getattr(loan.returned_by_employee, "image_storage", "supabase") or "supabase")) if loan.returned_by_employee and loan.returned_by_employee.image_path else "",
        "returned_at": loan.returned_at.isoformat() if loan.returned_at else "",
        "borrow_remark": loan.borrow_remark,
        "return_remark": loan.return_remark,
        "is_outstanding": loan.returned_at is None,
    }


def key_json(key):
    current = (
        key.loans.filter(returned_at__isnull=True, is_deleted=False)
        .select_related("borrower_employee")
        .order_by("-borrowed_at")
        .first()
    )
    return {
        "id": str(key.id),
        "vehicle_number": key.vehicle_number,
        "label": key.label or f"กุญแจรถเครื่องมือ {key.vehicle_number}",
        "phase": key.phase or "",
        "remark": key.remark,
        "active": key.active,
        "managers": [employee_json(employee) for employee in key.managers.all().order_by("name")],
        "manager_employee_ids": [str(employee_id) for employee_id in key.managers.values_list("id", flat=True)],
        "status": "BORROWED" if current else "AVAILABLE",
        "current_loan": loan_json(current) if current else None,
    }


def _employee(employee_id):
    if not employee_id:
        return None
    return Employee.objects.filter(id=employee_id, active=True).first()


@csrf_exempt
@api_view(["GET", "POST"])
@permission_classes([AllowAny])
def keys_list(request):
    permission = "can_view_tooling_keys" if request.method == "GET" else "can_edit_tooling_key_details"
    actor, err = require_permission(request, permission)
    if err:
        return err

    if request.method == "GET":
        include_inactive = request.GET.get("include_inactive") == "true"
        q = str(request.GET.get("q", "")).strip()
        qs = ToolingVehicleKey.objects.all().order_by("vehicle_number")
        if not include_inactive:
            qs = qs.filter(active=True)
        if q:
            search = Q(label__icontains=q) | Q(remark__icontains=q)
            if q.isdigit():
                search |= Q(vehicle_number=int(q))
            qs = qs.filter(search)
        employees = [
            employee_json(e)
            for e in Employee.objects.filter(active=True).order_by("name")[:1000]
        ]
        return Response({"results": [key_json(k) for k in qs[:1000]], "employees": employees})

    try:
        vehicle_number = int(request.data.get("vehicle_number"))
        if vehicle_number < 1 or vehicle_number > 999:
            raise ValueError()
    except (TypeError, ValueError):
        return Response({"detail": "หมายเลขรถต้องเป็นตัวเลขตั้งแต่ 1 ถึง 999"}, status=400)

    label = str(request.data.get("label") or "").strip() or f"กุญแจรถเครื่องมือ {vehicle_number}"
    phase = str(request.data.get("phase") or "").strip()
    if phase and phase not in {"4", "11"}:
        return Response({"detail": "Phase ต้องเป็น 4 หรือ 11 เท่านั้น"}, status=400)

    key = ToolingVehicleKey(
        vehicle_number=vehicle_number,
        phase=phase or None,
        label=label,
        remark=str(request.data.get("remark") or "").strip(),
        active=True,
    )
    try:
        key.save()
    except IntegrityError:
        return Response({"detail": "มีรายการกุญแจของรถหมายเลขนี้แล้ว"}, status=409)
    if "manager_employee_ids" in request.data:
        managers = _employees(request.data.get("manager_employee_ids"))
        if managers is None:
            key.delete()
            return Response({"detail": "รายชื่อผู้ดูแลไม่ถูกต้อง หรือมีพนักงานที่ไม่ได้ปฏิบัติงาน"}, status=400)
        key.managers.set(managers)
    audit(actor, "CREATE", "ToolingVehicleKey", key.id, {"after": key_json(key)})
    return Response(key_json(key), status=201)


@csrf_exempt
@api_view(["PATCH", "DELETE"])
@permission_classes([AllowAny])
def key_detail(request, pk):
    permission = "can_delete_tooling_keys" if request.method == "DELETE" else "can_edit_tooling_key_details"
    actor, err = require_permission(request, permission)
    if err:
        return err
    key = ToolingVehicleKey.objects.filter(pk=pk).first()
    if not key:
        return Response({"detail": "ไม่พบรายการกุญแจ"}, status=404)

    if request.method == "DELETE":
        if key.loans.filter(returned_at__isnull=True, is_deleted=False).exists():
            return Response({"detail": "กุญแจยังถูกยืมอยู่ ไม่สามารถลบได้"}, status=409)
        before = key_json(key)
        key.active = False
        key.save(update_fields=["active", "updated_at"])
        audit(actor, "ARCHIVE", "ToolingVehicleKey", key.id, {"before": before})
        return Response({"success": True})

    before = key_json(key)
    if request.data.get("active") is False and key.loans.filter(returned_at__isnull=True, is_deleted=False).exists():
        return Response({"detail": "ไม่สามารถปิดใช้งานกุญแจที่ยังถูกยืมอยู่ได้"}, status=409)
    if "vehicle_number" in request.data:
        try:
            number = int(request.data.get("vehicle_number"))
            if number < 1 or number > 999:
                raise ValueError()
        except (TypeError, ValueError):
            return Response({"detail": "หมายเลขรถต้องเป็นตัวเลขตั้งแต่ 1 ถึง 999"}, status=400)
        if number != key.vehicle_number and key.loans.exists():
            return Response(
                {"detail": "ไม่สามารถเปลี่ยนหมายเลขรถได้ เนื่องจากมีประวัติการยืม-คืนแล้ว เพื่อรักษาความถูกต้องของประวัติ"},
                status=409,
            )
        key.vehicle_number = number
    if "label" in request.data:
        key.label = str(request.data.get("label") or "").strip()
    if "phase" in request.data:
        phase = str(request.data.get("phase") or "").strip()
        if phase and phase not in {"4", "11"}:
            return Response({"detail": "Phase ต้องเป็น 4 หรือ 11 เท่านั้น"}, status=400)
        key.phase = phase or None
    if "remark" in request.data:
        key.remark = str(request.data.get("remark") or "").strip()
    if "active" in request.data:
        key.active = bool(request.data.get("active"))
    managers = None
    if "manager_employee_ids" in request.data:
        managers = _employees(request.data.get("manager_employee_ids"))
        if managers is None:
            return Response({"detail": "รายชื่อผู้ดูแลไม่ถูกต้อง หรือมีพนักงานที่ไม่ได้ปฏิบัติงาน"}, status=400)
    try:
        key.save()
    except IntegrityError:
        return Response({"detail": "หมายเลขรถนี้มีรายการกุญแจแล้ว"}, status=409)
    if managers is not None:
        key.managers.set(managers)
    audit(actor, "UPDATE", "ToolingVehicleKey", key.id, {"before": before, "after": key_json(key)})
    return Response(key_json(key))


@csrf_exempt
@api_view(["POST"])
@permission_classes([AllowAny])
def borrow_key(request, pk):
    actor, err = require_permission(request, "can_view_tooling_keys")
    if err:
        return err
    borrower = _employee(str(request.data.get("borrower_employee_id") or "").strip())
    if not borrower:
        return Response({"detail": "กรุณาเลือกชื่อผู้ยืมที่ยังปฏิบัติงานอยู่"}, status=400)

    try:
        with transaction.atomic():
            key = ToolingVehicleKey.objects.select_for_update().filter(pk=pk, active=True).first()
            if not key:
                return Response({"detail": "ไม่พบรายการกุญแจ หรือรายการถูกปิดใช้งาน"}, status=404)
            if key.loans.filter(returned_at__isnull=True, is_deleted=False).exists():
                return Response({"detail": "กุญแจดอกนี้ถูกยืมอยู่แล้ว"}, status=409)
            loan = ToolingVehicleKeyLoan.objects.create(
                key=key,
                borrower_employee=borrower,
                borrower_name=borrower.name,
                borrow_remark=str(request.data.get("remark") or "").strip(),
                created_by_employee=actor,
            )
    except IntegrityError:
        return Response({"detail": "กุญแจดอกนี้ถูกยืมไปแล้ว กรุณารีเฟรชข้อมูล"}, status=409)

    loan = ToolingVehicleKeyLoan.objects.select_related("key", "borrower_employee", "returned_by_employee").get(pk=loan.pk)
    audit(actor, "BORROW", "ToolingVehicleKey", key.id, {"loan_id": str(loan.id), "borrower": borrower.name})
    return Response({"key": key_json(key), "loan": loan_json(loan)}, status=201)


@csrf_exempt
@api_view(["POST"])
@permission_classes([AllowAny])
def return_key(request, pk):
    actor, err = require_permission(request, "can_view_tooling_keys")
    if err:
        return err
    with transaction.atomic():
        key = ToolingVehicleKey.objects.select_for_update().filter(pk=pk, active=True).first()
        if not key:
            return Response({"detail": "ไม่พบรายการกุญแจ หรือรายการถูกปิดใช้งาน"}, status=404)
        loan = (
            ToolingVehicleKeyLoan.objects.select_for_update()
            .filter(key=key, returned_at__isnull=True, is_deleted=False)
            .order_by("-borrowed_at")
            .first()
        )
        if not loan:
            return Response({"detail": "กุญแจดอกนี้ไม่ได้อยู่ระหว่างการยืม"}, status=409)
        loan.returned_by_employee = actor
        loan.returned_by_name = actor.name
        loan.returned_at = timezone.now()
        loan.return_remark = str(request.data.get("remark") or "").strip()
        loan.updated_by_employee = actor
        loan.save(update_fields=["returned_by_employee", "returned_by_name", "returned_at", "return_remark", "updated_by_employee", "updated_at"])

    loan = ToolingVehicleKeyLoan.objects.select_related("key", "borrower_employee", "returned_by_employee").get(pk=loan.pk)
    audit(actor, "RETURN", "ToolingVehicleKey", key.id, {"loan_id": str(loan.id), "returned_by": actor.name})
    return Response({"key": key_json(key), "loan": loan_json(loan)})


@csrf_exempt
@api_view(["GET"])
@permission_classes([AllowAny])
def key_history(request):
    _, err = require_permission(request, "can_view_tooling_keys")
    if err:
        return err
    q = str(request.GET.get("q", "")).strip()
    outstanding = request.GET.get("outstanding") == "true"
    qs = ToolingVehicleKeyLoan.objects.filter(is_deleted=False).select_related(
        "key", "borrower_employee", "returned_by_employee"
    )
    if outstanding:
        qs = qs.filter(returned_at__isnull=True)
    if q:
        search = (
            Q(key__label__icontains=q)
            | Q(borrower_name__icontains=q)
            | Q(returned_by_name__icontains=q)
        )
        if q.isdigit():
            search |= Q(key__vehicle_number=int(q))
        qs = qs.filter(search)
    return Response({"results": [loan_json(loan) for loan in qs[:1000]]})


@csrf_exempt
@api_view(["PATCH", "DELETE"])
@permission_classes([AllowAny])
def key_history_detail(request, pk):
    permission = "can_delete_tooling_keys" if request.method == "DELETE" else "can_edit_tooling_key_history"
    actor, err = require_permission(request, permission)
    if err:
        return err
    loan = ToolingVehicleKeyLoan.objects.select_related("key", "borrower_employee", "returned_by_employee").filter(pk=pk, is_deleted=False).first()
    if not loan:
        return Response({"detail": "ไม่พบประวัติการยืม-คืน"}, status=404)

    if request.method == "DELETE":
        if loan.returned_at is None:
            return Response({"detail": "ไม่สามารถลบรายการที่ยังไม่คืนกุญแจได้"}, status=409)
        before = loan_json(loan)
        loan.is_deleted = True
        loan.updated_by_employee = actor
        loan.save(update_fields=["is_deleted", "updated_by_employee", "updated_at"])
        audit(actor, "DELETE", "ToolingVehicleKeyLoan", loan.id, {"before": before})
        return Response({"success": True})

    before = loan_json(loan)
    data = request.data
    if "borrower_employee_id" in data:
        borrower = _employee(str(data.get("borrower_employee_id") or "").strip())
        if not borrower:
            return Response({"detail": "ไม่พบพนักงานผู้ยืมที่ยังปฏิบัติงานอยู่"}, status=400)
        loan.borrower_employee = borrower
        loan.borrower_name = borrower.name
    if "borrowed_at" in data:
        value = parse_datetime(str(data.get("borrowed_at") or ""))
        if not value:
            return Response({"detail": "วันเวลาที่ยืมไม่ถูกต้อง"}, status=400)
        loan.borrowed_at = timezone.make_aware(value) if timezone.is_naive(value) else value
    if "returned_at" in data:
        raw = str(data.get("returned_at") or "").strip()
        value = parse_datetime(raw) if raw else None
        if raw and not value:
            return Response({"detail": "วันเวลาที่คืนไม่ถูกต้อง"}, status=400)
        loan.returned_at = (timezone.make_aware(value) if timezone.is_naive(value) else value) if value else None
        if value is None:
            loan.returned_by_employee = None
            loan.returned_by_name = ""
        elif not loan.returned_by_employee_id:
            loan.returned_by_employee = actor
            loan.returned_by_name = actor.name
    if loan.returned_at and loan.borrowed_at and loan.returned_at < loan.borrowed_at:
        return Response({"detail": "วันเวลาคืนต้องไม่อยู่ก่อนวันเวลาที่ยืม"}, status=400)
    if "returned_by_employee_id" in data:
        supplied_id = str(data.get("returned_by_employee_id") or "").strip()
        if not loan.returned_at:
            loan.returned_by_employee = None
            loan.returned_by_name = ""
        elif supplied_id:
            returner = _employee(supplied_id)
            if not returner:
                return Response({"detail": "ไม่พบพนักงานผู้คืนที่ยังปฏิบัติงานอยู่"}, status=400)
            loan.returned_by_employee = returner
            loan.returned_by_name = returner.name
        else:
            loan.returned_by_employee = actor
            loan.returned_by_name = actor.name
    elif "returned_by_name" in data:
        # Backward compatibility for clients still sending a display name: only
        # accept an unambiguous active employee match, never a free-text mismatch.
        supplied_name = str(data.get("returned_by_name") or "").strip()
        if not supplied_name and not loan.returned_at:
            loan.returned_by_employee = None
            loan.returned_by_name = ""
        elif supplied_name:
            matches = Employee.objects.filter(active=True, name__iexact=supplied_name)
            if matches.count() != 1:
                return Response({"detail": "กรุณาเลือกผู้คืนจากรายชื่อพนักงาน"}, status=400)
            returner = matches.first()
            if not loan.returned_at:
                return Response({"detail": "ต้องระบุวันเวลาที่คืนก่อนเลือกผู้คืน"}, status=400)
            loan.returned_by_employee = returner
            loan.returned_by_name = returner.name
        else:
            loan.returned_by_employee = actor
            loan.returned_by_name = actor.name
    if "borrow_remark" in data:
        loan.borrow_remark = str(data.get("borrow_remark") or "").strip()
    if "return_remark" in data:
        loan.return_remark = str(data.get("return_remark") or "").strip()
    loan.updated_by_employee = actor
    try:
        with transaction.atomic():
            loan.save()
    except IntegrityError:
        return Response({"detail": "แก้ไขไม่ได้ เนื่องจากรถคันนี้มีรายการยืมที่ยังไม่คืนอยู่แล้ว"}, status=409)

    loan = ToolingVehicleKeyLoan.objects.select_related("key", "borrower_employee", "returned_by_employee").get(pk=loan.pk)
    audit(actor, "UPDATE", "ToolingVehicleKeyLoan", loan.id, {"before": before, "after": loan_json(loan)})
    return Response(loan_json(loan))
