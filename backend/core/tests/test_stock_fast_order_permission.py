from unittest.mock import patch

from django.test import TestCase
from rest_framework.test import APIRequestFactory

from core.fast_order_api import fast_order_detail, fast_orders
from core.models import Employee, FastOrderPreset, Machine, Part


class StockFastOrderPermissionTests(TestCase):
    def setUp(self):
        self.factory = APIRequestFactory()
        self.actor = Employee.objects.create(
            employee_code="FAST-001",
            name="Fast Order User",
            role="STOCK_FAST_ORDER",
            active=True,
        )
        self.part = Part.objects.create(sku="FAST-PART-001", name="Fast Order Part")
        self.machine = Machine.objects.create(
            code="FAST-MACHINE-001",
            name="Machine preset",
            active=True,
        )
        self.general = FastOrderPreset.objects.create(
            factory="MM-4",
            amount=2,
            part=self.part,
            active=False,
        )
        self.machine_preset = FastOrderPreset.objects.create(
            factory="MM-11",
            amount=3,
            part=Part.objects.create(sku="FAST-PART-002", name="Machine Part"),
            machine=self.machine,
            active=True,
        )
        self.permissions = {
            "can_add_fast_order_from_stock": True,
            "can_add_order": False,
            "can_view_orders": False,
            "can_view_fast_orders": False,
        }

    def call_api(self, view, request):
        with (
            patch("core.fast_order_api.require_permission", return_value=(self.actor, None)),
            patch("core.auth_api.permissions_for", return_value=self.permissions),
        ):
            return view(request) if view is fast_orders else view(request, self.general.id)

    def test_stock_permission_lists_only_general_presets(self):
        request = self.factory.get("/api/fast-orders/?active=true")
        response = self.call_api(fast_orders, request)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["results"], [])

        request = self.factory.get("/api/fast-orders/?active=false")
        response = self.call_api(fast_orders, request)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            [row["id"] for row in response.data["results"]],
            [str(self.general.id)],
        )

    def test_fast_order_page_permission_is_read_only_and_independent(self):
        self.permissions["can_add_fast_order_from_stock"] = False
        self.permissions["can_view_fast_orders"] = True
        request = self.factory.get("/api/fast-orders/?active=true")
        response = self.call_api(fast_orders, request)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            [row["id"] for row in response.data["results"]],
            [str(self.machine_preset.id)],
        )

        request = self.factory.post(
            "/api/fast-orders/",
            {
                "part_id": str(self.part.id),
                "factory": "MM-4",
                "machine_id": "",
                "amount": 4,
            },
            format="json",
        )
        response = self.call_api(fast_orders, request)
        self.assertEqual(response.status_code, 403)

    def test_stock_permission_can_create_only_general_preset(self):
        new_part = Part.objects.create(sku="FAST-PART-003", name="New General Part")
        request = self.factory.post(
            "/api/fast-orders/",
            {
                "part_id": str(new_part.id),
                "factory": "MM-4",
                "machine_id": "",
                "amount": 4,
            },
            format="json",
        )
        response = self.call_api(fast_orders, request)

        self.assertEqual(response.status_code, 201)
        self.assertTrue(
            FastOrderPreset.objects.filter(
                part=new_part,
                factory="MM-4",
                machine__isnull=True,
                active=True,
            ).exists()
        )

        request = self.factory.post(
            "/api/fast-orders/",
            {
                "part_id": str(self.part.id),
                "factory": "MM-4",
                "machine_id": str(self.machine.id),
                "amount": 4,
            },
            format="json",
        )
        response = self.call_api(fast_orders, request)
        self.assertEqual(response.status_code, 403)

    def test_stock_permission_can_only_reactivate_general_preset(self):
        request = self.factory.patch(
            f"/api/fast-orders/{self.general.id}/",
            {"active": True},
            format="json",
        )
        response = self.call_api(fast_order_detail, request)
        self.assertEqual(response.status_code, 200)

        request = self.factory.patch(
            f"/api/fast-orders/{self.general.id}/",
            {"amount": 99},
            format="json",
        )
        response = self.call_api(fast_order_detail, request)
        self.assertEqual(response.status_code, 403)
        self.general.refresh_from_db()
        self.assertEqual(self.general.amount, 2)

    def test_stock_permission_cannot_change_machine_specific_preset(self):
        request = self.factory.patch(
            f"/api/fast-orders/{self.machine_preset.id}/",
            {"active": True},
            format="json",
        )
        with (
            patch("core.fast_order_api.require_permission", return_value=(self.actor, None)),
            patch("core.auth_api.permissions_for", return_value=self.permissions),
        ):
            response = fast_order_detail(request, self.machine_preset.id)

        self.assertEqual(response.status_code, 403)
