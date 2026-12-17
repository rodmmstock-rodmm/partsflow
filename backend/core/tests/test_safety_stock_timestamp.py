from decimal import Decimal

from django.test import TestCase

from core.models import Part, ToolingItem
from core.safety_stock_state import (
    sync_part_safety_stock_transition,
    sync_tooling_safety_stock_transition,
)


class SafetyStockEntryTimestampTests(TestCase):
    def test_part_timestamp_is_stable_and_restarts_after_leaving_safety_stock(self):
        part = Part.objects.create(
            sku="SSTPART001", name="Timestamp test", min_stock=Decimal("5")
        )

        sync_part_safety_stock_transition(part, Decimal("5"), Decimal("4"))
        part.refresh_from_db()
        first_entry = part.safety_stock_since
        self.assertIsNotNone(first_entry)

        sync_part_safety_stock_transition(part, Decimal("4"), Decimal("3"))
        part.refresh_from_db()
        self.assertEqual(part.safety_stock_since, first_entry)

        sync_part_safety_stock_transition(part, Decimal("3"), Decimal("5"))
        part.refresh_from_db()
        self.assertIsNone(part.safety_stock_since)

        sync_part_safety_stock_transition(part, Decimal("5"), Decimal("2"))
        part.refresh_from_db()
        self.assertIsNotNone(part.safety_stock_since)
        self.assertGreater(part.safety_stock_since, first_entry)

    def test_tooling_timestamp_is_stable_and_restarts_after_leaving_safety_stock(self):
        item = ToolingItem.objects.create(
            name="Tooling timestamp test", quantity=5, min_quantity=5
        )

        sync_tooling_safety_stock_transition(item, 5, 4, 5, 5)
        item.refresh_from_db()
        first_entry = item.safety_stock_since
        self.assertIsNotNone(first_entry)

        sync_tooling_safety_stock_transition(item, 4, 3, 5, 5)
        item.refresh_from_db()
        self.assertEqual(item.safety_stock_since, first_entry)

        sync_tooling_safety_stock_transition(item, 3, 5, 5, 5)
        item.refresh_from_db()
        self.assertIsNone(item.safety_stock_since)

        sync_tooling_safety_stock_transition(item, 5, 2, 5, 5)
        item.refresh_from_db()
        self.assertIsNotNone(item.safety_stock_since)
        self.assertGreater(item.safety_stock_since, first_entry)
