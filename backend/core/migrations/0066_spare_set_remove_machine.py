from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("core", "0065_normalize_stock_units"),
    ]

    operations = [
        migrations.RemoveConstraint(
            model_name="machinespareset",
            name="uniq_machine_spare_set",
        ),
        migrations.RemoveField(
            model_name="machinespareset",
            name="machine",
        ),
        migrations.AlterModelOptions(
            name="machinespareset",
            options={"ordering": []},
        ),
    ]
