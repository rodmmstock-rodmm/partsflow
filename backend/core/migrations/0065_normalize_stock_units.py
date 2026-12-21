from django.db import migrations


def normalize_stock_unit_code(value):
    raw = str(value or "").strip()
    normalized = raw.upper()
    if normalized == "PCS":
        return "PCS"
    if normalized in {"ROL", "ROLL"}:
        return "ROL"
    return raw


def normalize_existing_units(apps, schema_editor):
    Unit = apps.get_model("core", "Unit")
    Part = apps.get_model("core", "Part")
    database = schema_editor.connection.alias

    for canonical in ("PCS", "ROL"):
        matches = list(
            Unit.objects.using(database)
            .filter(code__iregex=(r"^pcs$" if canonical == "PCS" else r"^(rol|roll)$"))
            .order_by("created_at", "id")
        )
        if not matches:
            continue

        target = next((item for item in matches if item.code == canonical), matches[0])
        target.code = canonical
        target.name = canonical
        target.active = any(item.active for item in matches)
        target.save(using=database, update_fields=["code", "name", "active", "updated_at"])

        for duplicate in matches:
            if duplicate.pk == target.pk:
                continue
            Part.objects.using(database).filter(unit_id=duplicate.pk).update(unit_id=target.pk)
            duplicate.delete(using=database)

    for part in Part.objects.using(database).exclude(default_purchase_unit="").iterator():
        normalized = normalize_stock_unit_code(part.default_purchase_unit)
        if normalized != part.default_purchase_unit:
            Part.objects.using(database).filter(pk=part.pk).update(default_purchase_unit=normalized)


class Migration(migrations.Migration):
    dependencies = [("core", "0064_safety_stock_since")]

    operations = [
        migrations.RunPython(normalize_existing_units, migrations.RunPython.noop),
    ]
