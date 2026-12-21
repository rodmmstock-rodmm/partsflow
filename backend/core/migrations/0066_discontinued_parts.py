from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion
import uuid


def enable_admin_discontinued_permissions(apps, schema_editor):
    RoleAccess = apps.get_model("core", "RoleAccess")
    RoleAccess.objects.filter(role_name__iexact="admin").update(
        can_view_discontinued_parts=True,
        can_manage_discontinued_parts=True,
    )
    RoleAccess.objects.filter(role_name__iexact="administrator").update(
        can_view_discontinued_parts=True,
        can_manage_discontinued_parts=True,
    )


class Migration(migrations.Migration):
    dependencies = [
        ("core", "0065_normalize_stock_units"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.AddField(
            model_name="roleaccess",
            name="can_view_discontinued_parts",
            field=models.BooleanField(default=False),
        ),
        migrations.AddField(
            model_name="roleaccess",
            name="can_manage_discontinued_parts",
            field=models.BooleanField(default=False),
        ),
        migrations.CreateModel(
            name="PartDiscontinuation",
            fields=[
                ("id", models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False, serialize=False)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("marked_at", models.DateTimeField()),
                ("reason", models.TextField(blank=True)),
                ("source", models.CharField(max_length=250, blank=True)),
                ("notes", models.TextField(blank=True)),
                ("restored_at", models.DateTimeField(null=True, blank=True)),
                ("marked_by", models.ForeignKey(null=True, blank=True, on_delete=django.db.models.deletion.SET_NULL, related_name="marked_discontinuations", to="core.employee")),
                ("part", models.OneToOneField(on_delete=django.db.models.deletion.PROTECT, related_name="discontinuation", to="core.part")),
                ("restored_by", models.ForeignKey(null=True, blank=True, on_delete=django.db.models.deletion.SET_NULL, related_name="restored_discontinuations", to="core.employee")),
            ],
        ),
        migrations.CreateModel(
            name="PartDiscontinuationHistory",
            fields=[
                ("id", models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False, serialize=False)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("action", models.CharField(choices=[("MARKED", "Marked discontinued"), ("RESTORED", "Restored")], max_length=20)),
                ("reason", models.TextField(blank=True)),
                ("source", models.CharField(max_length=250, blank=True)),
                ("notes", models.TextField(blank=True)),
                ("actor", models.ForeignKey(null=True, blank=True, on_delete=django.db.models.deletion.SET_NULL, to="core.employee")),
                ("discontinuation", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="history", to="core.partdiscontinuation")),
            ],
            options={"ordering": ["-created_at"]},
        ),
        migrations.CreateModel(
            name="PartReplacementRelation",
            fields=[
                ("id", models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False, serialize=False)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("relation_type", models.CharField(choices=[("ALTERNATIVE", "Alternative option"), ("USED_TOGETHER", "Used together")], default="ALTERNATIVE", max_length=20)),
                ("notes", models.TextField(blank=True)),
                ("replacement_part", models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name="replaced_from_links", to="core.part")),
                ("source_part", models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name="replacement_links", to="core.part")),
            ],
            options={"ordering": ["replacement_part__sku"]},
        ),
        migrations.AddConstraint(
            model_name="partreplacementrelation",
            constraint=models.UniqueConstraint(fields=("source_part", "replacement_part"), name="uniq_part_replacement_pair"),
        ),
        migrations.AddConstraint(
            model_name="partreplacementrelation",
            constraint=models.CheckConstraint(condition=~models.Q(source_part=models.F("replacement_part")), name="part_replacement_not_self"),
        ),
        migrations.RunPython(enable_admin_discontinued_permissions, migrations.RunPython.noop),
    ]
