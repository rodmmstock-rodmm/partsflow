from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("core", "0066_spare_set_remove_machine"),
    ]

    operations = [
        migrations.AddField(
            model_name="machinespareset",
            name="image_path",
            field=models.CharField(blank=True, max_length=500),
        ),
        migrations.AddField(
            model_name="machinespareset",
            name="image_storage",
            field=models.CharField(default="supabase", max_length=20),
        ),
    ]
