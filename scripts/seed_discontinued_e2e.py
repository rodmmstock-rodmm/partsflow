"""Seed the isolated SQLite database for Discontinued Part browser E2E tests."""
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BACKEND = ROOT / "backend"
sys.path.insert(0, str(BACKEND))
os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")

import django  # noqa: E402

django.setup()

from django.utils import timezone  # noqa: E402
from core.models import (  # noqa: E402
    Employee,
    Part,
    PartDiscontinuation,
    PartDiscontinuationHistory,
    PartReplacementHistory,
    PartReplacementRelation,
    RoleAccess,
)

role, _ = RoleAccess.objects.update_or_create(
    role_name="DISCONTINUED_UI_TEST",
    defaults={
        "active": True,
        "can_view_dashboard": True,
        "can_view_parts": True,
        "can_view_discontinued_parts": True,
        "can_manage_discontinued_parts": True,
    },
)
employee, _ = Employee.objects.update_or_create(
    employee_code="UI-DISCONTINUED-001",
    defaults={
        "name": "Discontinued UI Tester",
        "role": role.role_name,
        "department": "QA",
        "active": True,
    },
)
part, _ = Part.objects.update_or_create(
    sku="E2E-DISC-001",
    defaults={"name": "E2E Discontinued Part", "active": True},
)
replacement, _ = Part.objects.update_or_create(
    sku="E2E-DISC-002",
    defaults={"name": "E2E Replacement Part", "active": True},
)
record, _ = PartDiscontinuation.objects.update_or_create(
    part=part,
    defaults={
        "marked_at": timezone.now(),
        "marked_by": employee,
        "reason": "E2E manufacturer confirmation",
        "source": "E2E manufacturer notice",
        "notes": "Isolated browser fixture",
        "restored_at": None,
        "restored_by": None,
    },
)
PartDiscontinuationHistory.objects.get_or_create(
    discontinuation=record,
    action=PartDiscontinuationHistory.ACTION_MARKED,
    defaults={
        "actor": employee,
        "reason": record.reason,
        "source": record.source,
        "notes": record.notes,
    },
)
link, _ = PartReplacementRelation.objects.update_or_create(
    source_part=part,
    replacement_part=replacement,
    defaults={
        "relation_type": PartReplacementRelation.ALTERNATIVE,
        "notes": "E2E replacement link",
    },
)
PartReplacementHistory.objects.get_or_create(
    source_part=part,
    replacement_part=replacement,
    action=PartReplacementHistory.ACTION_LINKED,
    defaults={
        "actor": employee,
        "source_sku": part.sku,
        "source_name": part.name,
        "replacement_sku": replacement.sku,
        "replacement_name": replacement.name,
        "relation_type": link.relation_type,
        "notes": link.notes,
    },
)
print("Seeded isolated Discontinued Part E2E fixtures.")
