from django.db import migrations, models
import django.db.models.deletion
import uuid


class Migration(migrations.Migration):
    dependencies = [
        ("core", "0066_discontinued_parts"),
    ]

    operations = [
        migrations.CreateModel(
            name="PartReplacementHistory",
            fields=[
                ("id", models.UUIDField(primary_key=True, default=uuid.uuid4, serialize=False, editable=False)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("source_sku", models.CharField(max_length=100, blank=True)),
                ("source_name", models.CharField(max_length=300, blank=True)),
                ("replacement_sku", models.CharField(max_length=100, blank=True)),
                ("replacement_name", models.CharField(max_length=300, blank=True)),
                ("relation_type", models.CharField(
                    max_length=20,
                    choices=[("ALTERNATIVE", "Alternative option"), ("USED_TOGETHER", "Used together")],
                    default="ALTERNATIVE",
                )),
                ("action", models.CharField(
                    max_length=20,
                    choices=[
                        ("LINKED", "Linked replacement"),
                        ("UPDATED", "Updated replacement"),
                        ("UNLINKED", "Unlinked replacement"),
                    ],
                )),
                ("notes", models.TextField(blank=True)),
                ("actor", models.ForeignKey(null=True, blank=True, on_delete=django.db.models.deletion.SET_NULL, to="core.employee")),
                ("replacement_part", models.ForeignKey(null=True, blank=True, on_delete=django.db.models.deletion.SET_NULL, related_name="replacement_history_as_replacement", to="core.part")),
                ("source_part", models.ForeignKey(null=True, blank=True, on_delete=django.db.models.deletion.SET_NULL, related_name="replacement_history_as_source", to="core.part")),
            ],
            options={"ordering": ["-created_at"]},
        ),
    ]
