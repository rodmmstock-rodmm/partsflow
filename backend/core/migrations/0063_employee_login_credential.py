from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("core", "0062_roleaccess_machine_spare_sets_permission")]

    operations = [
        migrations.AddField(
            model_name="employee",
            name="login_credential_key",
            field=models.CharField(blank=True, max_length=80, null=True, unique=True),
        ),
        migrations.AddField(
            model_name="employee",
            name="login_credential_hash",
            field=models.CharField(blank=True, default="", max_length=128),
        ),
    ]
