from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("core", "0063_employee_login_credential")]
    operations = [
        migrations.AddField(model_name="part", name="safety_stock_since", field=models.DateTimeField(blank=True, null=True)),
        migrations.AddField(model_name="toolingitem", name="safety_stock_since", field=models.DateTimeField(blank=True, null=True)),
    ]
