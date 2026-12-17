from unittest.mock import patch

from django.test import TestCase
from django.urls import reverse
from rest_framework.test import APIClient, APIRequestFactory

from core.models import Employee, Inventory, Machine, Maker, Part, RoleAccess, Unit, OrderRecord, OrderReceipt
from core.web_api import part_detail
from core.order_audit_api import order_detail_by_number


class PerOrderPurchaseUnitTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        role = RoleAccess.objects.create(role_name="PER_ORDER_UNIT_TEST", can_add_order=True, can_receive_order=True, can_view_safety_stock=True, can_cancel_order=True)
        self.actor = Employee.objects.create(employee_code="PER-UNIT-ACTOR", name="Purchase Unit Actor", role=role.role_name)
        self.requester = Employee.objects.create(employee_code="PER-UNIT-REQUESTER", name="Purchase Unit Requester")
        self.machine = Machine.objects.create(code="PER-UNIT-MACHINE", name="Test Machine")
        self.unit = Unit.objects.create(code="PCS", name="Pieces")
        self.maker = Maker.objects.create(name="Per Order Unit Maker")
        self.part = Part.objects.create(sku="PER-UNIT-001", name="Test Part", description="Test", unit=self.unit, maker=self.maker, min_stock=20)
        self.inventory = Inventory.objects.create(part=self.part, quantity=10)
        session = self.client.session
        session["partsflow_employee_id"] = str(self.actor.id)
        session.save()

    def create_order(self):
        response = self.client.post(reverse("web-orders-batch"), {
            "job": "SPARE", "ordered_by_id": str(self.requester.id),
            "items": [{
                "item_type": "PART", "part_id": str(self.part.id),
                "part_name": self.part.name, "part_detail": self.part.description,
                "maker": self.maker.name, "unit": "BOX", "stock_unit_conversion": 20,
                "amount": 2, "machine_id": str(self.machine.id), "factory": "MM-4",
            }],
        }, format="json")
        self.assertEqual(response.status_code, 201, response.data)
        return OrderRecord.objects.get(pk=response.data["results"][0]["id"])

    def test_partial_receipt_accumulates_stock_and_duplicate_key_is_idempotent(self):
        order = self.create_order()
        url = reverse("web-order-receive", kwargs={"pk": order.pk})
        first = self.client.post(url, {"receive_quantity": 1, "receipt_key": "first-delivery"}, format="json")
        self.assertEqual(first.status_code, 200, first.data)
        order.refresh_from_db()
        self.inventory.refresh_from_db()
        self.assertEqual(self.inventory.quantity, 30)
        self.assertEqual(order.received_purchase_quantity, 1)
        self.assertEqual(order.lifecycle_status, OrderRecord.LIFECYCLE_ACTIVE)
        cancel = self.client.post(reverse("web-order-cancel", kwargs={"pk": order.pk}), {"cancel": True}, format="json")
        self.assertEqual(cancel.status_code, 400, cancel.data)
        duplicate = self.client.post(url, {"receive_quantity": 1, "receipt_key": "first-delivery"}, format="json")
        self.assertEqual(duplicate.status_code, 200, duplicate.data)
        self.inventory.refresh_from_db()
        self.assertEqual(self.inventory.quantity, 30)
        second = self.client.post(url, {"receive_quantity": 1, "receipt_key": "second-delivery"}, format="json")
        self.assertEqual(second.status_code, 200, second.data)
        order.refresh_from_db()
        self.inventory.refresh_from_db()
        self.assertEqual(self.inventory.quantity, 50)
        self.assertEqual(order.received_purchase_quantity, 2)
        self.assertEqual(order.lifecycle_status, OrderRecord.LIFECYCLE_COMPLETED)
        receipts = list(OrderReceipt.objects.filter(order=order).order_by("created_at"))
        self.assertEqual(len(receipts), 2)
        self.assertEqual([receipt.purchase_quantity for receipt in receipts], [1, 1])
        self.assertTrue(all(receipt.created_at for receipt in receipts))

    def test_over_receipt_is_rejected_without_changing_stock(self):
        order = self.create_order()
        response = self.client.post(reverse("web-order-receive", kwargs={"pk": order.pk}), {"receive_quantity": 3, "receipt_key": "too-much"}, format="json")
        self.assertEqual(response.status_code, 400)
        self.inventory.refresh_from_db()
        self.assertEqual(self.inventory.quantity, 10)

    def test_matching_stock_and_purchase_unit_is_received_one_to_one(self):
        box = Unit.objects.create(code="BOX", name="Box")
        part = Part.objects.create(sku="PER-UNIT-BOX", name="Box Part", description="Test", unit=box, maker=self.maker, min_stock=5)
        inventory = Inventory.objects.create(part=part, quantity=10)
        response = self.client.post(reverse("web-orders-batch"), {
            "job": "SPARE", "ordered_by_id": str(self.requester.id),
            "items": [{
                "item_type": "PART", "part_id": str(part.id),
                "part_name": part.name, "part_detail": part.description,
                "maker": self.maker.name, "unit": "BOX",
                # A client accidentally sending 20 must not cause BOX -> 20 BOX.
                "stock_unit_conversion": 20, "amount": 2,
                "machine_id": str(self.machine.id), "factory": "MM-4",
            }],
        }, format="json")
        self.assertEqual(response.status_code, 201, response.data)
        order = OrderRecord.objects.get(pk=response.data["results"][0]["id"])
        self.assertEqual(order.stock_unit_conversion, 1)
        self.assertEqual(order.unit_text, "BOX")
        self.assertEqual(order.stock_unit_text, "BOX")
        received = self.client.post(
            reverse("web-order-receive", kwargs={"pk": order.pk}),
            {"receipt_key": "same-unit-box", "receive_quantity": 2},
            format="json",
        )
        self.assertEqual(received.status_code, 200, received.data)
        inventory.refresh_from_db()
        self.assertEqual(inventory.quantity, 12)

    def test_part_default_purchase_unit_is_saved_and_matching_unit_forces_one_to_one(self):
        order = self.create_order()
        factory = APIRequestFactory()
        request = factory.patch(
            f"/api/parts/{self.part.id}/",
            {
                "default_purchase_unit": "BOX",
                "default_purchase_unit_conversion": "24",
            },
            format="json",
        )
        with patch("core.web_api.require_permission", return_value=(self.actor, None)):
            response = part_detail(request, pk=str(self.part.id))
        self.assertEqual(response.status_code, 200, response.data)
        self.part.refresh_from_db()
        self.assertEqual(self.part.default_purchase_unit, "BOX")
        self.assertEqual(str(self.part.default_purchase_unit_conversion), "24.0000")
        self.assertEqual(response.data["default_purchase_unit"], "BOX")
        self.assertEqual(str(order.stock_unit_conversion), "20.0000")

        request = factory.patch(
            f"/api/parts/{self.part.id}/",
            {
                "default_purchase_unit": " pcs ",
                "default_purchase_unit_conversion": "99",
            },
            format="json",
        )
        with patch("core.web_api.require_permission", return_value=(self.actor, None)):
            response = part_detail(request, pk=str(self.part.id))
        self.assertEqual(response.status_code, 200, response.data)
        self.part.refresh_from_db()
        self.assertEqual(self.part.default_purchase_unit, "pcs")
        self.assertEqual(str(self.part.default_purchase_unit_conversion), "1.0000")
        self.assertEqual(str(order.stock_unit_conversion), "20.0000")


    def test_fractional_purchase_unit_conversion_is_rejected_for_orders(self):
        response = self.client.post(reverse("web-orders-batch"), {
            "job": "SPARE", "ordered_by_id": str(self.requester.id),
            "items": [{
                "item_type": "PART", "part_id": str(self.part.id),
                "part_name": self.part.name, "part_detail": self.part.description,
                "maker": self.maker.name, "unit": "BOX",
                "stock_unit_conversion": "20.5", "amount": 2,
                "machine_id": str(self.machine.id), "factory": "MM-4",
            }],
        }, format="json")
        self.assertEqual(response.status_code, 400, response.data)
        self.assertFalse(OrderRecord.objects.filter(part=self.part).exists())

    def test_fractional_default_purchase_unit_conversion_is_rejected(self):
        factory = APIRequestFactory()
        request = factory.patch(
            f"/api/parts/{self.part.id}/",
            {
                "default_purchase_unit": "BOX",
                "default_purchase_unit_conversion": "20.5",
            },
            format="json",
        )
        with patch("core.web_api.require_permission", return_value=(self.actor, None)):
            response = part_detail(request, pk=str(self.part.id))
        self.assertEqual(response.status_code, 400, response.data)
        self.part.refresh_from_db()
        self.assertEqual(str(self.part.default_purchase_unit_conversion), "1.0000")

    def test_order_detail_endpoint_returns_receipt_history(self):
        order = self.create_order()
        request_factory = APIRequestFactory()

        with patch("core.order_audit_api.require_permission", return_value=(self.actor, None)), patch(
            "core.order_audit_api.permissions_for",
            return_value={"can_view_audit_log": False},
        ):
            response = order_detail_by_number(
                request_factory.get("/api/orders/detail-by-number/"),
                order.order_number,
            )

        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["receipt_history"], [])
        self.assertEqual(response.data["first_received_at"], "")

        received = self.client.post(
            reverse("web-order-receive", kwargs={"pk": order.pk}),
            {"receive_quantity": 1, "receipt_key": "detail-regression"},
            format="json",
        )
        self.assertEqual(received.status_code, 200, received.data)

        with patch("core.order_audit_api.require_permission", return_value=(self.actor, None)), patch(
            "core.order_audit_api.permissions_for",
            return_value={"can_view_audit_log": False},
        ):
            response = order_detail_by_number(
                request_factory.get("/api/orders/detail-by-number/"),
                order.order_number,
            )

        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(len(response.data["receipt_history"]), 1)
        self.assertEqual(response.data["receipt_history"][0]["purchase_quantity"], 1)
        self.assertTrue(response.data["first_received_at"])
\n