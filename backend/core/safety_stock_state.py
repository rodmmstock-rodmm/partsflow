from django.utils import timezone

from .models import OrderRecord, Part, ToolingItem


def _has_active_part_order(part_id):
    return OrderRecord.objects.filter(part_id=part_id, is_deleted=False,
        procurement_phase=OrderRecord.PROCUREMENT_PURCHASE,
        lifecycle_status__in=[OrderRecord.LIFECYCLE_ACTIVE, OrderRecord.LIFECYCLE_WAIT_CONFIRM]).exists()


def _has_active_tooling_order(item_id):
    return OrderRecord.objects.filter(legacy_source="TOOLING_SAFETY_STOCK", legacy_id=str(item_id),
        is_deleted=False, procurement_phase=OrderRecord.PROCUREMENT_PURCHASE,
        lifecycle_status__in=[OrderRecord.LIFECYCLE_ACTIVE, OrderRecord.LIFECYCLE_WAIT_CONFIRM]).exists()


def sync_part_safety_stock_transition(part, before_qty, after_qty, *, force_entry=False):
    minimum = part.min_stock or 0
    low = bool(part.active and minimum > 0 and after_qty < minimum
               and not str(part.sku or "").upper().startswith(("M", "N")))
    if not low or _has_active_part_order(part.pk):
        if part.safety_stock_since is not None:
            Part.objects.filter(pk=part.pk).update(safety_stock_since=None)
            part.safety_stock_since = None
        return
    if (force_entry or before_qty >= minimum) and part.safety_stock_since is None:
        now = timezone.now()
        Part.objects.filter(pk=part.pk).update(safety_stock_since=now)
        part.safety_stock_since = now


def sync_tooling_safety_stock_transition(item, before_qty, after_qty, before_min, after_min, *, force_entry=False):
    low = bool(item.active and after_min > 0 and after_qty < after_min)
    if not low or _has_active_tooling_order(item.pk):
        if item.safety_stock_since is not None:
            ToolingItem.objects.filter(pk=item.pk).update(safety_stock_since=None)
            item.safety_stock_since = None
        return
    if (force_entry or before_min <= 0 or before_qty >= before_min) and item.safety_stock_since is None:
        now = timezone.now()
        ToolingItem.objects.filter(pk=item.pk).update(safety_stock_since=now)
        item.safety_stock_since = now


def clear_safety_stock_timestamp_for_order(order):
    if (order.is_deleted or order.procurement_phase != OrderRecord.PROCUREMENT_PURCHASE
            or order.lifecycle_status not in (OrderRecord.LIFECYCLE_ACTIVE, OrderRecord.LIFECYCLE_WAIT_CONFIRM)):
        return
    if order.legacy_source == "TOOLING_SAFETY_STOCK" and order.legacy_id:
        ToolingItem.objects.filter(pk=order.legacy_id).update(safety_stock_since=None)
    elif order.part_id:
        Part.objects.filter(pk=order.part_id).update(safety_stock_since=None)
