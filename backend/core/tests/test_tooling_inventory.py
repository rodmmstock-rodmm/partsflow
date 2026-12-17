from django.test import TestCase
from unittest.mock import patch
from django.utils import timezone
from django.urls import reverse
from rest_framework.test import APIClient

from core.models import Employee, Machine, OrderRecord, RoleAccess, ToolingItem, ToolingTransaction
from core.tooling_api import parse_whole_number


class ToolingQuantityValidationTests(TestCase):
    def test_accepts_whole_numbers_within_positive_integer_range(self):
        self.assertEqual(parse_whole_number(0), 0)
        self.assertEqual(parse_whole_number("12"), 12)
        self.assertEqual(parse_whole_number("12", allow_zero=False), 12)

    def test_rejects_invalid_or_unstorable_quantities(self):
        for value in (True, -1, "1.5", "1e2", "", None, 2147483648):
            with self.subTest(value=value):
                with self.assertRaises(ValueError):
                    parse_whole_number(value)

    def test_rejects_zero_for_withdrawals(self):
        with self.assertRaises(ValueError):
            parse_whole_number(0, allow_zero=False)


class ToolingSafetyStockPermissionTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.role = RoleAccess.objects.create(
            role_name="SAFETY_VIEWER",
            can_view_safety_stock=True,
            can_view_tooling=False,
        )
        self.employee = Employee.objects.create(
            employee_code="TEST-SAFETY-001",
            name="Safety Stock Viewer",
            role=self.role.role_name,
        )
        self.authenticate_as(self.employee)

    def authenticate_as(self, employee):
        session = self.client.session
        session["partsflow_employee_id"] = str(employee.id)
        session.save()

    def test_safety_stock_endpoint_returns_only_active_items_below_minimum(self):
        low = ToolingItem.objects.create(name="Below Min", detail="Model-X", location="MM-4-46-1", quantity=1, min_quantity=2, order_quantity=3)
        ToolingItem.objects.create(name="At Min", quantity=2, min_quantity=2)
        ToolingItem.objects.create(name="Inactive Low", quantity=0, min_quantity=1, active=False)

        response = self.client.get(reverse("web-tooling-safety-stock"))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["count"], 1)
        self.assertEqual([row["id"] for row in response.data["results"]], [str(low.id)])
        self.assertEqual(response.data["results"][0]["detail"], "Model-X")
        self.assertEqual(response.data["results"][0]["location"], "MM-4-46-1")
        self.assertEqual(response.data["results"][0]["order_quantity"], 3)

    def test_safety_stock_permission_does_not_grant_full_tooling_inventory(self):
        response = self.client.get(reverse("web-tooling-items"))
        self.assertEqual(response.status_code, 403)

    def test_safety_stock_hides_tooling_with_an_active_order(self):
        item = ToolingItem.objects.create(name="Already Ordered", quantity=0, min_quantity=2)
        OrderRecord.objects.create(
            order_number="TEST-TOOLING-SAFETY-ACTIVE",
            order_date=timezone.localdate(),
            job="SPARE",
            part_name=item.name,
            unit_text=item.unit or "-",
            amount=1,
            legacy_source="TOOLING_SAFETY_STOCK",
            legacy_id=str(item.id),
        )

        response = self.client.get(reverse("web-tooling-safety-stock"))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["count"], 0)


class ToolingWithdrawalTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.role = RoleAccess.objects.create(
            role_name="TOOLING_WITHDRAWER",
            can_withdraw_tooling=True,
            can_view_tooling=True,
        )
        self.actor = Employee.objects.create(
            employee_code="TEST-TOOLING-ACTOR",
            name="Tooling Actor",
            role=self.role.role_name,
        )
        self.requester = Employee.objects.create(
            employee_code="TEST-TOOLING-REQUESTER",
            name="Tooling Requester",
        )
        session = self.client.session
        session["partsflow_employee_id"] = str(self.actor.id)
        session.save()
        self.item = ToolingItem.objects.create(
            name="Test Tooling",
            quantity=3,
            min_quantity=1,
        )
        self.url = reverse("web-tooling-withdraw", kwargs={"pk": self.item.id})

    def test_withdrawal_decrements_stock_and_records_requester_and_actor(self):
        response = self.client.post(
            self.url,
            {
                "quantity": 2,
                "requester_id": str(self.requester.id),
                "reason": ToolingTransaction.REASON_DAMAGED, "vehicle_number": 1,
                "remark": "Test",
            },
            format="json",
        )

        self.assertEqual(response.status_code, 201)
        self.item.refresh_from_db()
        self.assertEqual(self.item.quantity, 1)
        tx = ToolingTransaction.objects.get()
        self.assertEqual(tx.quantity, 2)
        self.assertEqual(tx.requester_id, self.requester.id)
        self.assertEqual(tx.created_by_id, self.actor.id)
        self.assertEqual(tx.reason, ToolingTransaction.REASON_DAMAGED)
        self.assertEqual(tx.vehicle_number, 1)

    def test_withdrawal_cannot_make_stock_negative(self):
        response = self.client.post(
            self.url,
            {
                "quantity": 4,
                "requester_id": str(self.requester.id),
                "reason": ToolingTransaction.REASON_LOST, "vehicle_number": 1,
            },
            format="json",
        )

        self.assertEqual(response.status_code, 400)
        self.item.refresh_from_db()
        self.assertEqual(self.item.quantity, 3)

    def test_malformed_requester_id_returns_validation_error_not_server_error(self):
        response = self.client.post(
            self.url,
            {
                "quantity": 1,
                "requester_id": "not-a-uuid",
                "reason": ToolingTransaction.REASON_LOST, "vehicle_number": 1,
            },
            format="json",
        )

        self.assertEqual(response.status_code, 400)
        self.item.refresh_from_db()
        self.assertEqual(self.item.quantity, 3)

    def test_zero_withdrawal_is_rejected_by_api_without_changing_stock(self):
        response = self.client.post(
            self.url,
            {
                "quantity": 0,
                "requester_id": str(self.requester.id),
                "reason": ToolingTransaction.REASON_LOST, "vehicle_number": 1,
            },
            format="json",
        )

        self.assertEqual(response.status_code, 400)
        self.item.refresh_from_db()
        self.assertEqual(self.item.quantity, 3)
        self.assertEqual(ToolingTransaction.objects.count(), 0)

    def test_withdrawal_permission_is_required_even_with_tooling_view_permission(self):
        self.role.can_withdraw_tooling = False
        self.role.save(update_fields=["can_withdraw_tooling"])

        response = self.client.post(
            self.url,
            {
                "quantity": 1,
                "requester_id": str(self.requester.id),
                "reason": ToolingTransaction.REASON_LOST, "vehicle_number": 1,
            },
            format="json",
        )

        self.assertEqual(response.status_code, 403)
        self.item.refresh_from_db()
        self.assertEqual(self.item.quantity, 3)
        self.assertEqual(ToolingTransaction.objects.count(), 0)

    def test_unauthenticated_withdrawal_is_rejected(self):
        self.client.session.flush()

        response = self.client.post(
            self.url,
            {
                "quantity": 1,
                "requester_id": str(self.requester.id),
                "reason": ToolingTransaction.REASON_LOST, "vehicle_number": 1,
            },
            format="json",
        )

        self.assertEqual(response.status_code, 401)
        self.item.refresh_from_db()
        self.assertEqual(self.item.quantity, 3)
        self.assertEqual(ToolingTransaction.objects.count(), 0)

    def test_invalid_reason_is_rejected_without_changing_stock(self):
        response = self.client.post(
            self.url,
            {
                "quantity": 1,
                "requester_id": str(self.requester.id),
                "reason": "USED", "vehicle_number": 1,
            },
            format="json",
        )

        self.assertEqual(response.status_code, 400)
        self.item.refresh_from_db()
        self.assertEqual(self.item.quantity, 3)
        self.assertEqual(ToolingTransaction.objects.count(), 0)

    def test_inactive_requester_is_rejected_without_changing_stock(self):
        self.requester.active = False
        self.requester.save(update_fields=["active"])

        response = self.client.post(
            self.url,
            {
                "quantity": 1,
                "requester_id": str(self.requester.id),
                "reason": ToolingTransaction.REASON_LOST, "vehicle_number": 1,
            },
            format="json",
        )

        self.assertEqual(response.status_code, 400)
        self.item.refresh_from_db()
        self.assertEqual(self.item.quantity, 3)
        self.assertEqual(ToolingTransaction.objects.count(), 0)

    def test_inactive_tooling_item_cannot_be_withdrawn(self):
        self.item.active = False
        self.item.save(update_fields=["active"])

        response = self.client.post(
            self.url,
            {
                "quantity": 1,
                "requester_id": str(self.requester.id),
                "reason": ToolingTransaction.REASON_LOST, "vehicle_number": 1,
            },
            format="json",
        )

        self.assertEqual(response.status_code, 404)
        self.item.refresh_from_db()
        self.assertEqual(self.item.quantity, 3)
        self.assertEqual(ToolingTransaction.objects.count(), 0)
    
    def test_vehicle_number_must_be_between_one_and_thirteen(self):
        for invalid_number in (0, 14, "not-a-number"):
            with self.subTest(vehicle_number=invalid_number):
                response = self.client.post(
                    self.url,
                    {
                        "quantity": 1,
                        "requester_id": str(self.requester.id),
                        "reason": ToolingTransaction.REASON_LOST,
                        "vehicle_number": invalid_number,
                    },
                    format="json",
                )
                self.assertEqual(response.status_code, 400)
        self.item.refresh_from_db()
        self.assertEqual(self.item.quantity, 3)
        self.assertEqual(ToolingTransaction.objects.count(), 0)


class ToolingSafetyStockOrderTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.role = RoleAccess.objects.create(
            role_name="TOOLING_ORDER_CREATOR",
            can_add_order=True,
            can_receive_order=True,
        )
        self.actor = Employee.objects.create(
            employee_code="TEST-TOOLING-ORDER-ACTOR",
            name="Tooling Order Actor",
            role=self.role.role_name,
        )
        self.requester = Employee.objects.create(
            employee_code="TEST-TOOLING-ORDER-REQUESTER",
            name="Tooling Order Requester",
        )
        self.machine = Machine.objects.create(code="TEST-TOOLING-COMMON", name="Common")
        self.item = ToolingItem.objects.create(
            name="Torque Wrench",
            detail="1/2 inch",
            maker="Test Maker",
            quantity=1,
            min_quantity=3,
            unit="EA",
        )
        session = self.client.session
        session["partsflow_employee_id"] = str(self.actor.id)
        session.save()
        self.url = reverse("web-orders-batch")

    def payload(self):
        return {
            "job": "SPARE",
            "ordered_by_id": str(self.requester.id),
            "remark": "Safety Stock",
            "items": [{
                "item_type": "TOOLING",
                "tooling_item_id": str(self.item.id),
                "amount": 2,
                "machine_id": str(self.machine.id),
                "factory": "MM-4",
            }],
        }

    def test_tooling_is_created_in_shared_order_system_with_distinct_type(self):
        response = self.client.post(self.url, self.payload(), format="json")

        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data["created_count"], 1)
        row = response.data["results"][0]
        order = OrderRecord.objects.get(order_number=row["order_number"])
        self.assertIsNone(order.part_id)
        self.assertEqual(order.part_name, self.item.name)
        self.assertEqual(order.part_detail, self.item.detail)
        self.assertEqual(order.maker_text, self.item.maker)
        self.assertEqual(order.unit_text, self.item.unit)
        self.assertEqual(order.legacy_source, "TOOLING_SAFETY_STOCK")
        self.assertEqual(order.legacy_id, str(self.item.id))
        self.assertEqual(row["item_type"], "TOOLING")
        self.assertEqual(row["tooling_item_id"], str(self.item.id))
        self.assertEqual(row["tooling_id"], self.item.equipment_number)

    def test_order_creator_can_load_tooling_id_options_without_tooling_view_permission(self):
        response = self.client.get(reverse("web-orders-tooling-options"))

        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["count"], 1)
        self.assertEqual(response.data["results"][0]["id"], str(self.item.id))
        self.assertEqual(
            response.data["results"][0]["equipment_number"],
            self.item.equipment_number,
        )

    def test_regular_order_form_can_select_tooling_id_and_receive_stock(self):
        payload = {
            "factory": "MM-4",
            "machine_id": str(self.machine.id),
            "job": "SPARE",
            "tooling_item_id": str(self.item.id),
            "item_type": "TOOLING",
            "amount": 2,
            "ordered_by_id": str(self.requester.id),
        }
        response = self.client.post(reverse("web-orders"), payload, format="json")

        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data["tooling_item_id"], str(self.item.id))
        self.assertEqual(response.data["tooling_id"], self.item.equipment_number)
        self.assertEqual(response.data["item_type"], "TOOLING")
        self.assertEqual(response.data["part_name"], self.item.name)

        order_id = response.data["id"]
        receive = self.client.post(
            reverse("web-order-receive", kwargs={"pk": order_id}),
            {},
            format="json",
        )
        self.assertEqual(receive.status_code, 200, receive.data)
        self.item.refresh_from_db()
        self.assertEqual(self.item.quantity, 3)

    def test_tooling_with_existing_active_order_is_rejected(self):
        OrderRecord.objects.create(
            order_number="TEST-TOOLING-ORDER-EXISTING",
            order_date=timezone.localdate(),
            job="SPARE",
            part_name=self.item.name,
            part_detail=self.item.detail,
            maker_text=self.item.maker,
            unit_text=self.item.unit,
            amount=1,
            machine=self.machine,
            ordered_by=self.requester,
            legacy_source="TOOLING_SAFETY_STOCK",
            legacy_id=str(self.item.id),
        )

        response = self.client.post(self.url, self.payload(), format="json")

        self.assertEqual(response.status_code, 400)
        self.assertEqual(OrderRecord.objects.filter(legacy_source="TOOLING_SAFETY_STOCK").count(), 1)

    def test_receiving_tooling_order_increases_tooling_quantity(self):
        create_response = self.client.post(self.url, self.payload(), format="json")
        self.assertEqual(create_response.status_code, 201, create_response.data)
        order_id = create_response.data["results"][0]["id"]

        response = self.client.post(
            reverse("web-order-receive", kwargs={"pk": order_id}),
            {},
            format="json",
        )

        self.assertEqual(response.status_code, 200, response.data)
        self.item.refresh_from_db()
        self.assertEqual(self.item.quantity, 3)
        order = OrderRecord.objects.get(pk=order_id)
        self.assertIsNotNone(order.received_at)
        self.assertEqual(order.lifecycle_status, OrderRecord.LIFECYCLE_COMPLETED)

    def test_receiving_the_same_tooling_order_twice_does_not_double_add_quantity(self):
        create_response = self.client.post(self.url, self.payload(), format="json")
        self.assertEqual(create_response.status_code, 201, create_response.data)
        order_id = create_response.data["results"][0]["id"]
        receive_url = reverse("web-order-receive", kwargs={"pk": order_id})

        first_response = self.client.post(receive_url, {}, format="json")
        self.assertEqual(first_response.status_code, 200, first_response.data)
        self.item.refresh_from_db()
        self.assertEqual(self.item.quantity, 3)

        second_response = self.client.post(receive_url, {}, format="json")
        self.assertEqual(second_response.status_code, 400)
        self.item.refresh_from_db()
        self.assertEqual(self.item.quantity, 3)



class ToolingReceiveWithdrawHistoryTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.role = RoleAccess.objects.create(
            role_name="TOOLING_HISTORY_VIEWER",
            can_view_tooling=True,
        )
        self.actor = Employee.objects.create(
            employee_code="TEST-TOOLING-HISTORY-ACTOR",
            name="Receiver",
            role=self.role.role_name,
        )
        self.requester = Employee.objects.create(
            employee_code="TEST-TOOLING-HISTORY-REQUESTER",
            name="Order Requester",
        )
        self.item = ToolingItem.objects.create(
            name="History Tooling",
            quantity=5,
            unit="EA",
        )
        session = self.client.session
        session["partsflow_employee_id"] = str(self.actor.id)
        session.save()

    def test_history_includes_previously_received_tooling_order_and_withdrawal(self):
        ToolingTransaction.objects.create(
            item=self.item,
            quantity=1,
            requester=self.requester,
            requester_name=self.requester.name,
            reason=ToolingTransaction.REASON_LOST,
            vehicle_number=2,
            created_by=self.actor,
        )
        OrderRecord.objects.create(
            order_number="TEST-TOOLING-RECEIVED-001",
            order_date=timezone.localdate(),
            job="SPARE",
            part_name=self.item.name,
            unit_text=self.item.unit,
            amount=3,
            ordered_by=self.requester,
            completed_by_employee=self.actor,
            received_at=timezone.now(),
            stock_received=True,
            legacy_source="TOOLING_SAFETY_STOCK",
            legacy_id=str(self.item.id),
        )

        response = self.client.get(reverse("web-tooling-history"))

        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["count"], 2)
        receipt = next(row for row in response.data["results"] if row["source"] == "ORDER")
        withdrawal = next(row for row in response.data["results"] if row["source"] == "WITHDRAWAL")
        self.assertEqual(receipt["transaction_type"], "IN")
        self.assertEqual(receipt["transaction_label"], "รับเข้า")
        self.assertEqual(receipt["order_number"], "TEST-TOOLING-RECEIVED-001")
        self.assertEqual(receipt["quantity"], 3)
        self.assertEqual(withdrawal["transaction_type"], "OUT")
        self.assertEqual(withdrawal["transaction_label"], "เบิก")

    def test_receive_filter_returns_only_order_receipts(self):
        OrderRecord.objects.create(
            order_number="TEST-TOOLING-RECEIVED-002",
            order_date=timezone.localdate(),
            job="SPARE",
            part_name=self.item.name,
            unit_text=self.item.unit,
            amount=2,
            received_at=timezone.now(),
            stock_received=True,
            legacy_source="TOOLING_SAFETY_STOCK",
            legacy_id=str(self.item.id),
        )

        response = self.client.get(reverse("web-tooling-history"), {"reason": "RECEIVED"})

        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["count"], 1)
        self.assertEqual(response.data["results"][0]["source"], "ORDER")

class ToolingEquipmentNumberTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.role = RoleAccess.objects.create(
            role_name="TOOLING_NUMBER_ADMIN",
            can_view_tooling=True,
            can_add_tooling=True,
        )
        self.employee = Employee.objects.create(
            employee_code="TEST-TOOLING-NUMBER",
            name="Tooling Number Admin",
            role=self.role.role_name,
        )
        session = self.client.session
        session["partsflow_employee_id"] = str(self.employee.id)
        session.save()
        self.url = reverse("web-tooling-items")

    def test_create_uses_next_suggested_number_when_field_is_blank(self):
        ToolingItem.objects.create(name="Existing", equipment_number="GTOOL00007")
        response = self.client.post(
            self.url,
            {"name": "New equipment", "quantity": 0, "min_quantity": 0},
            format="json",
        )

        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data["equipment_number"], "GTOOL00008")

    def test_create_uses_user_entered_number_instead_of_suggestion(self):
        response = self.client.post(
            self.url,
            {
                "name": "Manual equipment",
                "equipment_number": "gtool00042",
                "quantity": 0,
                "min_quantity": 0,
            },
            format="json",
        )

        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data["equipment_number"], "GTOOL00042")

    def test_suggestion_uses_highest_number_including_inactive_items(self):
        ToolingItem.objects.create(
            name="Inactive equipment",
            equipment_number="GTOOL00019",
            active=False,
        )

        response = self.client.get(self.url)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["suggested_equipment_number"], "GTOOL00020")

    def test_duplicate_equipment_number_is_rejected(self):
        ToolingItem.objects.create(name="Existing", equipment_number="GTOOL00003")
        response = self.client.post(
            self.url,
            {
                "name": "Duplicate",
                "equipment_number": "GTOOL00003",
                "quantity": 0,
                "min_quantity": 0,
            },
            format="json",
        )

        self.assertEqual(response.status_code, 409)

    def test_invalid_equipment_number_format_is_rejected(self):
        response = self.client.post(
            self.url,
            {
                "name": "Invalid number",
                "equipment_number": "GTOOL123",
                "quantity": 0,
                "min_quantity": 0,
            },
            format="json",
        )

        self.assertEqual(response.status_code, 400)



class ToolingItemImageUploadTests(TestCase):
    def setUp(self):
        from django.core.files.uploadedfile import SimpleUploadedFile

        self.SimpleUploadedFile = SimpleUploadedFile
        self.client = APIClient()
        self.role = RoleAccess.objects.create(
            role_name="TOOLING_IMAGE_EDITOR",
            can_edit_tooling=True,
        )
        self.actor = Employee.objects.create(
            employee_code="TEST-TOOLING-IMAGE",
            name="Tooling Image Editor",
            role=self.role.role_name,
        )
        session = self.client.session
        session["partsflow_employee_id"] = str(self.actor.id)
        session.save()
        self.item = ToolingItem.objects.create(
            name="Image Test Item",
            equipment_number="GTOOL00991",
        )
        self.url = reverse("web-tooling-item-image", kwargs={"pk": self.item.id})

    @patch("core.tooling_api.upload_object")
    @patch("core.tooling_api.storage_object_path", return_value="tooling/test-image")
    @patch("core.tooling_api.storage_enabled", return_value=True)
    @patch("core.tooling_api.public_image_url", return_value="https://example.test/tooling.png")
    @patch("core.tooling_api.optimize_part_image", return_value=(b"optimized-image", "image/png"))
    def test_authorized_user_can_upload_and_retrieve_tooling_image(
        self, _optimize, _public_url, _enabled, _object_path, upload_object
    ):
        image = self.SimpleUploadedFile(
            "tooling.png",
            b"original-image",
            content_type="image/png",
        )
        response = self.client.post(self.url, {"image": image}, format="multipart")

        self.assertEqual(response.status_code, 200, response.data)
        self.item.refresh_from_db()
        self.assertTrue(self.item.image_path.startswith("DATA1_Images/Tooling/GTOOL00991/"))
        self.assertEqual(response.data["image_url"], "https://example.test/tooling.png")
        upload_object.assert_called_once()

    def test_upload_requires_tooling_edit_or_add_permission(self):
        self.role.can_edit_tooling = False
        self.role.save(update_fields=["can_edit_tooling"])

        image = self.SimpleUploadedFile(
            "tooling.png",
            b"original-image",
            content_type="image/png",
        )
        response = self.client.post(self.url, {"image": image}, format="multipart")

        self.assertEqual(response.status_code, 403)
        self.item.refresh_from_db()
        self.assertEqual(self.item.image_path, "")
