from django.db import migrations, models


def preserve_existing_spare_set_access(apps, schema_editor):
    RoleAccess = apps.get_model("core", "RoleAccess")
    # Keep existing access unchanged for roles that could already open this page.
    RoleAccess.objects.filter(can_view_dashboard=True).update(can_view_spare_sets=True)


class Migration(migrations.Migration):
    dependencies = [("core", "0061_merge_fast_order_permission_and_image_storage")]

    operations = [
        migrations.AddField(
            model_name="roleaccess",
            name="can_view_spare_sets",
            field=models.BooleanField(default=False),
        ),
        migrations.RunPython(preserve_existing_spare_set_access, migrations.RunPython.noop),
    ]
