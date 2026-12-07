from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("core", "0058_order_purchase_unit_receipts")]

    operations = [
        migrations.AddField(
            model_name="part",
            name="default_purchase_unit",
            field=models.CharField(blank=True, default="", max_length=30),
        ),
        migrations.AddField(
            model_name="part",
            name="default_purchase_unit_conversion",
            field=models.DecimalField(decimal_places=4, default=1, max_digits=14),
        ),
    ]
