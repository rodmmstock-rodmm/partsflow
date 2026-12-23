import os

from django.db import migrations


PREVIEW_FLAG = "PARTSFLOW_PREVIEW_MOCK"
SOURCE = "EXCEL_ORDER_2026"


def remove_repository_order_snapshot(apps, schema_editor):
    if os.getenv(PREVIEW_FLAG, "").strip() != "1":
        return

    OrderRecord = apps.get_model("core", "OrderRecord")
    AuditLog = apps.get_model("core", "AuditLog")

    imported_ids = list(
        OrderRecord.objects.filter(legacy_source=SOURCE).values_list("id", flat=True)
    )
    if imported_ids:
        AuditLog.objects.filter(
            action="ORDER_IMPORT_SOURCE",
            entity="OrderRecord",
            entity_id__in=[str(value) for value in imported_ids],
        ).delete()
        OrderRecord.objects.filter(id__in=imported_ids).delete()


class Migration(migrations.Migration):
    dependencies = [
        ("core", "0067_machinespareset_image"),
    ]

    operations = [
        migrations.RunPython(
            remove_repository_order_snapshot,
            migrations.RunPython.noop,
        ),
    ]
