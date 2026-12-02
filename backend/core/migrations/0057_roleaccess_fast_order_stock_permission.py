from django.db import migrations, models


def enable_for_admin_roles(apps, schema_editor):
    RoleAccess = apps.get_model("core", "RoleAccess")
    RoleAccess.objects.filter(role_name__iexact="admin").update(
        can_add_fast_order_from_stock=True
    )
    RoleAccess.objects.filter(role_name__iexact="administrator").update(
        can_add_fast_order_from_stock=True
    )


class Migration(migrations.Migration):
    dependencies = [("core", "0056_tooling_vehicle_key_phase")]

    operations = [
        migrations.AddField(
            model_name="roleaccess",
            name="can_add_fast_order_from_stock",
            field=models.BooleanField(default=False),
        ),
        migrations.RunPython(enable_for_admin_roles, migrations.RunPython.noop),
    ]
