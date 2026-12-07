import uuid

from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [("core", "0057_roleaccess_fast_order_stock_permission")]

    operations = [
        migrations.AddField(model_name="orderrecord", name="stock_unit_conversion", field=models.DecimalField(decimal_places=4, default=1, max_digits=14)),
        migrations.AddField(model_name="orderrecord", name="stock_unit_text", field=models.CharField(blank=True, max_length=80)),
        migrations.AddField(model_name="orderrecord", name="received_purchase_quantity", field=models.PositiveIntegerField(default=0)),
        migrations.CreateModel(
            name="OrderReceipt",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("receipt_key", models.CharField(max_length=80)),
                ("purchase_quantity", models.PositiveIntegerField()),
                ("stock_quantity", models.DecimalField(decimal_places=2, default=0, max_digits=16)),
                ("order", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="receipts", to="core.orderrecord")),
                ("recorded_by_employee", models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="order_receipts", to="core.employee")),
            ],
            options={"ordering": ["created_at"]},
        ),
        migrations.AddConstraint(model_name="orderreceipt", constraint=models.UniqueConstraint(fields=("order", "receipt_key"), name="uniq_order_receipt_key")),
    ]
