from datetime import date, datetime, timedelta
from decimal import Decimal
from unittest.mock import patch

from django.core.cache import cache
from django.db import connection
from django.test import TestCase
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APIRequestFactory

from core.dashboard_api import dashboard
from core.models import (
    Employee,
    Inventory,
    Location,
    Machine,
    Maker,
    OrderRecord,
    Part,
    StockTransaction,
    Supplier,
    ToolingItem,
    Unit,
)
from core.stock_api import history_list
from core.web_api import options, parts_list, safety_stock


class ApiPaginationAndCacheTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.factory = APIRequestFactory()
        cls.employee = Employee.objects.create(
            employee_code="E001", name="Tester", active=True
        )
        cls.machine = Machine.objects.create(
            code="MC-01", name="Machine 1", active=True
        )
        cls.location = Location.objects.create(
            code="A-01", name="A-01", warehouse="MM-4", active=True
        )
        cls.maker = Maker.objects.create(name="Maker")
        cls.unit = Unit.objects.create(code="PCS", name="Pieces", active=True)
        cls.supplier = Supplier.objects.create(
            code="V001", name="Vendor", active=True
        )
        cls.part = Part.objects.create(
            sku="P-001",
            name="Paginated Part",
            description="Test description",
            maker=cls.maker,
            unit=cls.unit,
            default_supplier=cls.supplier,
            location=cls.location,
            min_stock=Decimal("10"),
            active=True,
        )
        Inventory.objects.create(
            part=cls.part, location=cls.location, quantity=Decimal("5")
        )
        now = timezone.now()
        StockTransaction.objects.bulk_create(
            [
                StockTransaction(
                    transaction_no=f"TX-{index:03d}",
                    part=cls.part,
                    location=cls.location,
                    transaction_type="ISSUE",
                    quantity=Decimal("1"),
                    machine=cls.machine,
                    employee=cls.employee,
                    recorded_by_employee=cls.employee,
                    transaction_date=now - timedelta(seconds=index),
                    remark=f"row {index}",
                    legacy_source="WEB",
                )
                for index in range(105)
            ]
        )

    def test_history_defaults_to_100_rows_without_n_plus_one_queries(self):
        request = self.factory.get("/api/history/", {"page": 1})
        with patch("core.stock_api.require_permission", return_value=(self.employee, None)):
            with CaptureQueriesContext(connection) as queries:
                response = history_list(request)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["count"], 105)
        self.assertEqual(response.data["page_size"], 100)
        self.assertEqual(len(response.data["results"]), 100)
        self.assertTrue(response.data["has_next"])
        self.assertLessEqual(len(queries), 3)
        self.assertEqual(response.data["results"][0]["maker"], "Maker")
        self.assertNotIsInstance(response.data["results"][0]["machine"], dict)

        request = self.factory.get("/api/history/", {"page": 2})
        with patch("core.stock_api.require_permission", return_value=(self.employee, None)):
            response = history_list(request)
        self.assertEqual(len(response.data["results"]), 5)
        self.assertFalse(response.data["has_next"])

    def test_history_filters_and_paginates_inside_selected_month(self):
        march_start = timezone.make_aware(datetime(2026, 3, 1, 8, 0))
        april_start = timezone.make_aware(datetime(2026, 4, 1, 8, 0))
        StockTransaction.objects.bulk_create(
            [
                StockTransaction(
                    transaction_no=f"MAR-{index:03d}",
                    part=self.part,
                    location=self.location,
                    transaction_type="RECEIVE",
                    quantity=Decimal("1"),
                    recorded_by_employee=self.employee,
                    transaction_date=march_start + timedelta(minutes=index),
                    legacy_source="WEB",
                )
                for index in range(101)
            ]
            + [
                StockTransaction(
                    transaction_no="APR-001",
                    part=self.part,
                    location=self.location,
                    transaction_type="RECEIVE",
                    quantity=Decimal("1"),
                    recorded_by_employee=self.employee,
                    transaction_date=april_start,
                    legacy_source="WEB",
                )
            ]
        )

        params = {
            "date_from": "2026-03-01",
            "date_to": "2026-03-31",
            "summary_year": "2026",
            "page": 1,
            "page_size": 500,
        }
        with patch("core.stock_api.require_permission", return_value=(self.employee, None)):
            first = history_list(self.factory.get("/api/history/", params))

        self.assertEqual(first.status_code, 200)
        self.assertEqual(first.data["count"], 101)
        self.assertEqual(first.data["page_size"], 100)
        self.assertEqual(len(first.data["results"]), 100)
        self.assertEqual(first.data["monthly_counts"][2], 101)
        self.assertEqual(first.data["monthly_counts"][3], 1)
        self.assertTrue(first.data["has_next"])

        params["page"] = 2
        with patch("core.stock_api.require_permission", return_value=(self.employee, None)):
            second = history_list(self.factory.get("/api/history/", params))
        self.assertEqual(len(second.data["results"]), 1)
        self.assertFalse(second.data["has_next"])

    def test_parts_list_is_paginated_and_flat(self):
        request = self.factory.get("/api/parts/", {"page": 1, "page_size": 50})
        with patch("core.web_api.require_permission", return_value=(self.employee, None)):
            with CaptureQueriesContext(connection) as queries:
                response = parts_list(request)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["count"], 1)
        self.assertEqual(response.data["results"][0]["maker_name"], "Maker")
        self.assertNotIn("maker", response.data["results"][0])
        self.assertLessEqual(len(queries), 2)
        count_sql = next(
            query["sql"] for query in queries if "COUNT(" in query["sql"].upper()
        )
        # Counting Parts must not execute the correlated active-order lookup
        # or aggregate inventory join; those annotations are only needed for
        # the page rows returned to the client.
        self.assertNotIn("core_orderrecord", count_sql.lower())
        self.assertNotIn("core_inventory", count_sql.lower())

    def test_options_is_cached_and_invalidated_after_option_change(self):
        cache.clear()
        request = self.factory.get("/api/options/")
        with patch("core.web_api.require_permission", return_value=(self.employee, None)):
            first = options(request)
            with CaptureQueriesContext(connection) as queries:
                second = options(request)

        self.assertEqual(first.data, second.data)
        self.assertEqual(len(queries), 0)

        self.machine.name = "Machine changed"
        self.machine.save(update_fields=["name", "updated_at"])
        with patch("core.web_api.require_permission", return_value=(self.employee, None)):
            with CaptureQueriesContext(connection) as queries:
                refreshed = options(request)
        self.assertGreater(len(queries), 0)
        refreshed_machine = next(
            machine for machine in refreshed.data["machines"]
            if machine["code"] == self.machine.code
        )
        self.assertEqual(refreshed_machine["name"], "Machine changed")

    def test_dashboard_counts_in_database_and_excludes_n_parts(self):
        ordered = Part.objects.create(
            sku="P-ORDERED",
            name="Ordered Part",
            location=self.location,
            min_stock=Decimal("5"),
            active=True,
        )
        Inventory.objects.create(
            part=ordered, location=self.location, quantity=Decimal("0")
        )
        no_count = Part.objects.create(
            sku="N-001",
            name="No Count Part",
            location=self.location,
            min_stock=Decimal("10"),
            active=True,
        )
        Inventory.objects.create(
            part=no_count, location=self.location, quantity=Decimal("0")
        )
        no_count_m = Part.objects.create(
            sku="M-001",
            name="M Prefix No Count Part",
            location=self.location,
            min_stock=Decimal("10"),
            active=True,
        )
        Inventory.objects.create(
            part=no_count_m, location=self.location, quantity=Decimal("0")
        )
        low_tooling = ToolingItem.objects.create(
            name="Low Tooling", quantity=0, min_quantity=2
        )
        ordered_tooling = ToolingItem.objects.create(
            name="Ordered Tooling", quantity=0, min_quantity=2
        )
        OrderRecord.objects.create(
            order_number="ORD-TOOLING-001",
            order_date=date.today(),
            part_name=ordered_tooling.name,
            unit_text="PCS",
            legacy_source="TOOLING_SAFETY_STOCK",
            legacy_id=str(ordered_tooling.id),
            procurement_phase=OrderRecord.PROCUREMENT_PURCHASE,
            lifecycle_status=OrderRecord.LIFECYCLE_ACTIVE,
            is_deleted=False,
        )
        OrderRecord.objects.create(
            order_number="ORD-001",
            order_date=date.today(),
            part=ordered,
            part_name=ordered.name,
            unit_text="PCS",
            procurement_phase=OrderRecord.PROCUREMENT_PURCHASE,
            lifecycle_status=OrderRecord.LIFECYCLE_ACTIVE,
            is_deleted=False,
        )

        request = self.factory.get("/api/dashboard/")
        with patch("core.dashboard_api.require_permission", return_value=(self.employee, None)):
            with CaptureQueriesContext(connection) as queries:
                response = dashboard(request)

        self.assertEqual(
            {
                key: response.data["kpi"][key]
                for key in ("parts", "safety_stock", "safety_stock_ordered")
            },
            {"parts": 4, "safety_stock": 2, "safety_stock_ordered": 2},
        )
        # Dashboard uses bounded aggregate/count queries plus two lightweight Tooling ID lookups.
        self.assertLessEqual(len(queries), 5)

    def test_safety_stock_filters_in_database_and_uses_latest_non_void_issue(self):
        latest_machine = Machine.objects.create(
            code="MC-02", name="Machine 2", active=True
        )
        # The existing fixture part is below Min Stock and has no open order.
        now = timezone.now()
        StockTransaction.objects.create(
            transaction_no="TX-LATEST-VALID",
            part=self.part,
            location=self.location,
            transaction_type="TRANSFER_OUT",
            quantity=Decimal("1"),
            machine=latest_machine,
            transaction_date=now + timedelta(minutes=2),
            legacy_source="WEB",
        )
        StockTransaction.objects.create(
            transaction_no="TX-LATEST-VOID",
            part=self.part,
            location=self.location,
            transaction_type="ISSUE",
            quantity=Decimal("1"),
            machine=self.machine,
            transaction_date=now + timedelta(minutes=3),
            is_void=True,
            legacy_source="WEB",
        )

        ordered = Part.objects.create(
            sku="P-ORDERED-SAFETY",
            name="Ordered Safety Part",
            location=self.location,
            min_stock=Decimal("10"),
            active=True,
        )
        Inventory.objects.create(
            part=ordered, location=self.location, quantity=Decimal("1")
        )
        OrderRecord.objects.create(
            order_number="ORD-SAFETY-ACTIVE",
            order_date=date.today(),
            part=ordered,
            part_name=ordered.name,
            unit_text="PCS",
            procurement_phase=OrderRecord.PROCUREMENT_PURCHASE,
            lifecycle_status=OrderRecord.LIFECYCLE_ACTIVE,
            is_deleted=False,
        )

        cancelled_order_part = Part.objects.create(
            sku="P-CANCELLED-ORDER",
            name="Cancelled Order Part",
            location=self.location,
            min_stock=Decimal("10"),
            active=True,
        )
        Inventory.objects.create(
            part=cancelled_order_part,
            location=self.location,
            quantity=Decimal("0"),
        )
        OrderRecord.objects.create(
            order_number="ORD-SAFETY-CANCELLED",
            order_date=date.today(),
            part=cancelled_order_part,
            part_name=cancelled_order_part.name,
            unit_text="PCS",
            procurement_phase=OrderRecord.PROCUREMENT_PURCHASE,
            lifecycle_status=OrderRecord.LIFECYCLE_CANCELLED,
            is_deleted=False,
        )

        wait_confirm_part = Part.objects.create(
            sku="P-WAIT-CONFIRM",
            name="Wait Confirm Part",
            location=self.location,
            min_stock=Decimal("10"),
            active=True,
        )
        Inventory.objects.create(
            part=wait_confirm_part,
            location=self.location,
            quantity=Decimal("0"),
        )
        OrderRecord.objects.create(
            order_number="ORD-SAFETY-WAIT-CONFIRM",
            order_date=date.today(),
            part=wait_confirm_part,
            part_name=wait_confirm_part.name,
            unit_text="PCS",
            procurement_phase=OrderRecord.PROCUREMENT_PURCHASE,
            lifecycle_status=OrderRecord.LIFECYCLE_WAIT_CONFIRM,
            is_deleted=False,
        )

        at_minimum = Part.objects.create(
            sku="P-AT-MIN",
            name="At Minimum",
            location=self.location,
            min_stock=Decimal("5"),
            active=True,
        )
        Inventory.objects.create(
            part=at_minimum, location=self.location, quantity=Decimal("5")
        )
        m_part = Part.objects.create(
            sku="M-SAFETY-001",
            name="M Prefix Part",
            location=self.location,
            min_stock=Decimal("10"),
            active=True,
        )
        Inventory.objects.create(
            part=m_part, location=self.location, quantity=Decimal("0")
        )
        n_part = Part.objects.create(
            sku="N-SAFETY-001",
            name="N Prefix Part",
            location=self.location,
            min_stock=Decimal("10"),
            active=True,
        )
        Inventory.objects.create(
            part=n_part, location=self.location, quantity=Decimal("0")
        )

        request = self.factory.get("/api/safety-stock/")
        with patch("core.web_api.require_permission", return_value=(self.employee, None)):
            with CaptureQueriesContext(connection) as queries:
                response = safety_stock(request)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["count"], 2)
        results_by_id = {row["id"]: row for row in response.data["results"]}
        result = results_by_id[str(self.part.id)]
        cancelled_result = results_by_id[str(cancelled_order_part.id)]
        self.assertEqual(result["last_machine"], latest_machine.code)
        self.assertEqual(result["last_machine_id"], str(latest_machine.id))
        self.assertEqual(result["last_machine_name"], latest_machine.name)
        self.assertEqual(result["order_qty"], float(self.part.reorder_qty or 0))
        # A cancelled purchase order must not suppress a Safety Stock row.
        self.assertEqual(cancelled_result["last_machine"], "")
        self.assertEqual(cancelled_result["last_machine_id"], "")
        self.assertEqual(cancelled_result["last_machine_name"], "")
        # Permission is mocked, so the optimized endpoint should need one SQL
        # query regardless of the number of parts and matching transactions.
        self.assertEqual(len(queries), 1)
