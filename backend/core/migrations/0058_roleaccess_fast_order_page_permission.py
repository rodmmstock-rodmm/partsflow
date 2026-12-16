from django.db import migrations, models


def preserve_existing_fast_order_access(apps, schema_editor):
    RoleAccess = apps.get_model("core", "RoleAccess")
    RoleAccess.objects.filter(can_view_orders=True).update(
        can_view_fast_orders=True
    )


class Migration(migrations.Migration):
    dependencies = [("core", "0057_roleaccess_fast_order_stock_permission")]

    operations = [
        migrations.AddField(
            model_name="roleaccess",
            name="can_view_fast_orders",
            field=models.BooleanField(default=False),
        ),
        migrations.RunPython(
            preserve_existing_fast_order_access,
            migrations.RunPython.noop,
        ),
    ]
