from decimal import Decimal
from django.utils import timezone

from django.db.models import CharField, Count, DecimalField, Exists, F, OuterRef, Q, Subquery, Sum, Value
from django.db.models.functions import Cast, Coalesce, Replace
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from .auth_api import require_permission
from .models import Inventory, OrderRecord, Part, ToolingItem

QTY_FIELD = DecimalField(max_digits=18, decimal_places=2)


@api_view(["GET"])
@permission_classes([AllowAny])
def dashboard(request):
    _, err = require_permission(request, "can_view_dashboard")
    if err:
        return err

    # Keep the calculation in Postgres. The previous implementation sent every
    # active Part row to Render and counted it in Python, which multiplied DB
    # egress on every dashboard refresh.
    inventory_total = (
        Inventory.objects.filter(part_id=OuterRef("pk"))
        .order_by()
        .values("part_id")
        .annotate(total=Sum("quantity"))
        .values("total")[:1]
    )
    active_order = OrderRecord.objects.filter(
        part_id=OuterRef("pk"),
        is_deleted=False,
        procurement_phase=OrderRecord.PROCUREMENT_PURCHASE,
        lifecycle_status__in=[
            OrderRecord.LIFECYCLE_ACTIVE,
            OrderRecord.LIFECYCLE_WAIT_CONFIRM,
        ],
    )
    low_parts = (
        Part.objects.filter(active=True, min_stock__gt=0)
        .exclude(sku__istartswith="N")
        .exclude(sku__istartswith="M")
        .annotate(
            stock_qty=Coalesce(
                Subquery(inventory_total, output_field=QTY_FIELD),
                Value(Decimal("0")),
                output_field=QTY_FIELD,
            ),
            active_ordering=Exists(active_order),
        )
        .filter(stock_qty__lt=F("min_stock"))
    )

    active_tooling_order = OrderRecord.objects.annotate(
        normalized_legacy_id=Replace("legacy_id", Value("-"), Value(""))
    ).filter(
        legacy_source="TOOLING_SAFETY_STOCK",
        normalized_legacy_id=Replace(Cast(OuterRef("pk"), output_field=CharField()), Value("-"), Value("")),
        is_deleted=False,
        procurement_phase=OrderRecord.PROCUREMENT_PURCHASE,
        lifecycle_status__in=[
            OrderRecord.LIFECYCLE_ACTIVE,
            OrderRecord.LIFECYCLE_WAIT_CONFIRM,
        ],
    )
    low_tooling = ToolingItem.objects.filter(
        active=True, quantity__lt=F("min_quantity")
    ).annotate(active_ordering=Exists(active_tooling_order))
    part_counts = low_parts.aggregate(
        unordered=Count("pk", filter=Q(active_ordering=False)),
        ordered=Count("pk", filter=Q(active_ordering=True)),
    )
    tooling_counts = low_tooling.aggregate(
        unordered=Count("pk", filter=Q(active_ordering=False)),
        ordered=Count("pk", filter=Q(active_ordering=True)),
    )

    today = timezone.localdate()
    month_start = today.replace(day=1)
    month_end = today.replace(year=today.year + 1, month=1, day=1) if today.month == 12 else today.replace(month=today.month + 1, day=1)
    monthly_spend = OrderRecord.objects.filter(
        is_deleted=False,
        cancel_status=False,
        lifecycle_status__in=[OrderRecord.LIFECYCLE_ACTIVE, OrderRecord.LIFECYCLE_COMPLETED],
        procurement_phase=OrderRecord.PROCUREMENT_PURCHASE,
        status__in=[OrderRecord.STATUS_ITEM, OrderRecord.STATUS_COMPLETE],
        order_date__gte=month_start,
        order_date__lt=month_end,
        currency__iexact="THB",
    ).aggregate(total=Coalesce(Sum("price_total"), Value(Decimal("0"))))["total"]

    return Response(
        {
            "kpi": {
                "parts": Part.objects.filter(active=True).count(),
                "safety_stock": part_counts["unordered"] + tooling_counts["unordered"],
                "safety_stock_ordered": part_counts["ordered"] + tooling_counts["ordered"],
                "monthly_purchase_spend": str(monthly_spend or Decimal("0")),
                "spend_month": month_start.strftime("%Y-%m"),
            }
        }
    )
