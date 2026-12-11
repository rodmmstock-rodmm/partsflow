from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("core", "0059_part_default_purchase_unit"),
    ]

    operations = [
        migrations.AddField(
            model_name="part",
            name="image_storage",
            field=models.CharField(default="supabase", max_length=20),
        ),
        migrations.AddField(
            model_name="toolingitem",
            name="image_storage",
            field=models.CharField(default="supabase", max_length=20),
        ),
        migrations.AddField(
            model_name="toolequipment",
            name="image_storage",
            field=models.CharField(default="supabase", max_length=20),
        ),
        migrations.AddField(
            model_name="employee",
            name="image_storage",
            field=models.CharField(default="supabase", max_length=20),
        ),
    ]
