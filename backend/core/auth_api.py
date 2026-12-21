import hashlib
import hmac
import re
import secrets

from django.conf import settings
from django.core import signing
from django.contrib.auth.hashers import check_password, make_password
from django.db import IntegrityError
from django.views.decorators.csrf import csrf_exempt
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from .models import Employee, RoleAccess
from .supabase_storage import public_image_url

PERMISSION_FIELDS = [
    "can_view_dashboard",
    "can_view_spare_sets",
    "can_view_parts",
    "can_edit_parts",
    "can_delete_parts",
    "can_view_discontinued_parts",
    "can_manage_discontinued_parts",
    "can_adjust_stock",
    "can_receive_stock",
    "can_issue_stock",
    "can_select_issue_requester",
    "can_view_history",
    "can_edit_history",
    "can_delete_history",
    "can_view_safety_stock",
    "can_view_orders",
    "can_view_fast_orders",
    "can_view_po_balance",
    "can_view_order_status",
    "can_view_order_updates",
    "can_add_order",
    "can_add_fast_order_from_stock",
    "can_edit_order_info",
    "can_edit_order_date",
    "can_edit_purchase_info",
    "can_create_rfq",
    "can_receive_order",
    "can_cancel_order",
    "can_delete_order",
    "can_update_edit_data",
    "can_manage_order_projects",
    "can_view_order_step",
    "can_confirm_order_step",
    "can_create_order_from_quotation",
    "can_view_deleted_orders",
    "can_view_suppliers",
    "can_manage_suppliers",
    "can_add_supplier",
    "can_edit_supplier",
    "can_delete_supplier",
    "can_view_machines",
    "can_manage_machines",
    "can_add_machine",
    "can_edit_machine",
    "can_delete_machine",
    "can_view_employees",
    "can_add_employees",
    "can_edit_employees",
    "can_delete_employees",
    "can_view_tooling",
    "can_withdraw_tooling",
    "can_add_tooling",
    "can_edit_tooling",
    "can_delete_tooling",
    "can_delete_tooling_history",
    "can_view_tools",
    "can_add_tool",
    "can_edit_tool",
    "can_delete_tool",
    "can_view_tooling_keys",
    "can_edit_tooling_key_details",
    "can_edit_tooling_key_history",
    "can_delete_tooling_keys",
    "can_view_qr_withdraw",
    "can_view_cloth_rolls",
    "can_delete_cloth_roll_history",
    "can_add_qr_withdraw_item",
    "can_edit_qr_withdraw_item",
    "can_delete_qr_withdraw_item",
    "can_view_audit_log",
    "can_manage_roles",
]

TOKEN_SALT = "partsflow.employee.auth"
TOKEN_MAX_AGE = 60 * 60 * 8


def _credential_lookup_key(value):
    normalized = str(value or "").strip().lower().encode("utf-8")
    return hmac.new(settings.SECRET_KEY.encode("utf-8"), normalized, hashlib.sha256).hexdigest()


def _is_truthy(value):
    return str(value or "").strip().lower() in {"1", "true", "yes", "on"}

def permissions_for(employee):
    role_name = (employee.role or "").strip()
    # Fetch the role once. The previous active-role lookup followed by a
    # separate exists() check doubled role-table reads for disabled roles.
    role = RoleAccess.objects.filter(role_name__iexact=role_name).first()
    if role and role.active:
        permissions = {field: bool(getattr(role, field)) for field in PERMISSION_FIELDS}
        if permissions.get("can_delete_tooling_keys") or permissions.get("can_edit_tooling_key_details") or permissions.get("can_edit_tooling_key_history"):
            permissions["can_view_tooling_keys"] = True
        return permissions

    # A role that exists but has been disabled must not silently inherit the
    # legacy default permissions (or the ADMIN fallback). Fail closed instead.
    if role:
        return {field: False for field in PERMISSION_FIELDS}

    if role_name.lower() in {"admin", "administrator"}:
        return {field: True for field in PERMISSION_FIELDS}

    defaults = {field: False for field in PERMISSION_FIELDS}
    defaults.update(
        {
            "can_view_dashboard": True,
            "can_view_parts": True,
            "can_view_history": True,
            "can_view_safety_stock": True,
        }
    )
    return defaults

def create_auth_token(employee, remember_mobile=False):
    return signing.dumps(
        {
            "employee_id": str(employee.id),
            "remember_mobile": bool(remember_mobile),
        },
        salt=TOKEN_SALT,
        compress=True,
    )

def employee_from_bearer(request):
    authorization = str(request.META.get("HTTP_AUTHORIZATION", "")).strip()
    if not authorization:
        return None

    parts = authorization.split(" ", 1)
    if len(parts) != 2:
        return None

    scheme, token = parts
    if scheme.lower() != "bearer" or not token:
        return None

    try:
        data = signing.loads(
            token,
            salt=TOKEN_SALT,
        )
        if not data.get("remember_mobile"):
            data = signing.loads(
                token,
                salt=TOKEN_SALT,
                max_age=TOKEN_MAX_AGE,
            )
    except (signing.BadSignature, signing.SignatureExpired):
        return None

    employee_id = data.get("employee_id")
    if not employee_id:
        return None

    return Employee.objects.filter(id=employee_id, active=True).first()

def current_employee(request):
    employee = employee_from_bearer(request)
    if employee:
        return employee

    pk = request.session.get("partsflow_employee_id")
    if not pk:
        return None

    employee = Employee.objects.filter(id=pk, active=True).first()
    if not employee:
        request.session.flush()
    return employee

def require_permission(request, permission=None):
    employee = current_employee(request)
    if not employee:
        return None, Response({"detail": "กรุณาเข้าสู่ระบบ"}, status=401)

    if permission and not permissions_for(employee).get(permission):
        return None, Response({"detail": "คุณไม่มีสิทธิ์ใช้งานส่วนนี้"}, status=403)

    return employee, None

def payload(employee):
    return {
        "id": str(employee.id),
        "employee_code": employee.employee_code,
        "name": employee.name,
        "image_url": public_image_url(employee.image_path, provider=(getattr(employee, "image_storage", "supabase") or "supabase")) if employee.image_path else "",
        "email": employee.email or "",
        "role": employee.role or "",
        "department": employee.department or "",
        "permissions": permissions_for(employee),
    }

@csrf_exempt
@api_view(["POST"])
@permission_classes([AllowAny])
def login_view(request):
    code = str(request.data.get("employee_code", "")).strip()
    if not code:
        return Response({"detail": "กรุณากรอกรหัสเข้าสู่ระบบ"}, status=400)

    lookup_key = _credential_lookup_key(code)
    employee = Employee.objects.filter(login_credential_key=lookup_key, active=True).first()
    if employee:
        if not employee.login_credential_hash or not check_password(code, employee.login_credential_hash):
            return Response({"detail": "รหัสเข้าสู่ระบบไม่ถูกต้อง"}, status=401)
    else:
        # Existing employees continue using employee_code until they set a new credential.
        employee = Employee.objects.filter(
            employee_code__iexact=code,
            login_credential_key__isnull=True,
            active=True,
        ).first()
        if not employee:
            return Response(
                {"detail": "รหัสเข้าสู่ระบบไม่ถูกต้อง หรือบัญชีไม่ได้เปิดใช้งาน"},
                status=401,
            )

    request.session.cycle_key()
    request.session["partsflow_employee_id"] = str(employee.id)
    request.session.set_expiry(TOKEN_MAX_AGE)

    remember_mobile = _is_truthy(request.data.get("remember_mobile"))
    token = create_auth_token(employee, remember_mobile=remember_mobile)

    return Response(
        {
            "authenticated": True,
            "token": token,
            "remember_mobile": remember_mobile,
            "expires_in": None if remember_mobile else TOKEN_MAX_AGE,
            "employee": payload(employee),
        }
    )

@csrf_exempt
@api_view(["POST"])
@permission_classes([AllowAny])
def change_credential_view(request):
    employee = current_employee(request)
    if not employee:
        return Response({"detail": "กรุณาเข้าสู่ระบบ"}, status=401)

    current = str(request.data.get("current_credential", "")).strip()
    new = str(request.data.get("new_credential", "")).strip()
    if not current:
        return Response({"detail": "กรุณากรอกรหัสปัจจุบัน"}, status=400)

    if employee.login_credential_key:
        valid_current = check_password(current, employee.login_credential_hash)
    else:
        valid_current = secrets.compare_digest(current.lower(), employee.employee_code.lower())
    if not valid_current:
        return Response({"detail": "รหัสปัจจุบันไม่ถูกต้อง"}, status=400)

    if len(new) < 6 or len(new) > 80 or not re.fullmatch(r"[A-Za-z0-9]+", new):
        return Response({"detail": "รหัสใหม่ต้องมี 6-80 ตัว และใช้ได้เฉพาะตัวอักษรภาษาอังกฤษกับตัวเลข"}, status=400)

    lookup_key = _credential_lookup_key(new)
    # A credential must not collide with any employee code, including the owner's old code.
    if Employee.objects.filter(employee_code__iexact=new).exists():
        return Response({"detail": "รหัสใหม่นี้ซ้ำกับรหัสพนักงานที่มีอยู่ กรุณาใช้รหัสอื่น"}, status=400)
    if Employee.objects.filter(login_credential_key=lookup_key).exclude(pk=employee.pk).exists():
        return Response({"detail": "รหัสใหม่นี้มีผู้ใช้งานแล้ว กรุณาใช้รหัสอื่น"}, status=400)

    employee.login_credential_key = lookup_key
    employee.login_credential_hash = make_password(new)
    try:
        employee.save(update_fields=["login_credential_key", "login_credential_hash", "updated_at"])
    except IntegrityError:
        return Response({"detail": "รหัสใหม่นี้มีผู้ใช้งานแล้ว กรุณาใช้รหัสอื่น"}, status=400)

    return Response({"success": True, "detail": "เปลี่ยนรหัสเข้าสู่ระบบเรียบร้อยแล้ว"})


@api_view(["GET"])
@permission_classes([AllowAny])
def me_view(request):
    employee = current_employee(request)
    if not employee:
        return Response(
            {"authenticated": False, "employee": None},
            status=401,
        )

    data = {"authenticated": True, "employee": payload(employee)}
    if _is_truthy(request.query_params.get("remember_mobile")):
        data.update(
            {
                "token": create_auth_token(employee, remember_mobile=True),
                "remember_mobile": True,
                "expires_in": None,
            }
        )
    return Response(data)

@csrf_exempt
@api_view(["GET", "PATCH"])
@permission_classes([AllowAny])
def rfq_message_view(request):
    employee = current_employee(request)
    if not employee:
        return Response({"detail": "กรุณาเข้าสู่ระบบ"}, status=401)

    if request.method == "GET":
        return Response({"rfq_message": employee.rfq_message or ""})

    message = request.data.get("rfq_message", "")
    if not isinstance(message, str):
        return Response({"detail": "รูปแบบ RFQ Message ไม่ถูกต้อง"}, status=400)
    employee.rfq_message = message
    employee.save(update_fields=["rfq_message", "updated_at"])
    return Response({"rfq_message": employee.rfq_message})


@csrf_exempt
@api_view(["POST"])
@permission_classes([AllowAny])
def logout_view(request):
    request.session.flush()
    return Response({"authenticated": False})
