import hashlib
from decimal import Decimal
from unittest.mock import patch

from django.test import TestCase
from django.urls import reverse
from rest_framework.test import APIClient

from core.models import (
    Employee,
    Inventory,
    Location,
    Machine,
    MachineSpareSet,
    MachineSpareSetItem,
    Maker,
    Part,
    RoleAccess,
    StockTransaction,
    Unit,
)


class MachineSpareSetBulkIssueTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.role = RoleAccess.objects.create(
            role_name="SPARE_SET_ISSUER",
            can_issue_stock=True,
            can_edit_parts=True,
            can_view_dashboard=True,
            can_view_spare_sets=True,
        )
        self.actor = Employee.objects.create(
            employee_code="SPARE-ISSUER-01",
            name="Spare Set Issuer",
            role=self.role.role_name,
        )
        session = self.client.session
        session["partsflow_employee_id"] = str(self.actor.id)
        session.save()

        self.machine = Machine.objects.create(code="SPARE-MC-01", name="Spare Set Machine")
        self.location = Location.objects.create(
            code="SPARE-LOC-01", name="Spare Set Location", warehouse="MM-4"
        )
        self.maker = Maker.objects.create(name="Spare Set Maker")
        self.unit = Unit.objects.create(code="PCS", name="Pieces", active=True)
        self.spare_set = MachineSpareSet.objects.create(
            name="Routine Spare Set", created_by_employee=self.actor
        )
        self.other_machine = Machine.objects.create(code="SPARE-MC-02", name="Selected Issue Machine")
        self.part_a = self.create_part("SPARE-A-01", "Part A", "5")
        self.part_b = self.create_part("SPARE-B-01", "Part B", "4")
        self.item_a = MachineSpareSetItem.objects.create(
            spare_set=self.spare_set, part=self.part_a, quantity=1
        )
        self.item_b = MachineSpareSetItem.objects.create(
            spare_set=self.spare_set, part=self.part_b, quantity=1
        )
        self.url = reverse("web-spare-set-bulk-issue")

    def create_part(self, sku, name, stock):
        part = Part.objects.create(
            sku=sku,
            name=name,
            maker=self.maker,
            unit=self.unit,
            location=self.location,
            min_stock=Decimal("0"),
            active=True,
        )
        Inventory.objects.create(
            part=part, location=self.location, quantity=Decimal(stock)
        )
        return part

    def test_spare_set_list_returns_resolved_part_image_urls(self):
        self.part_a.image_path = "DATA1_Images/Stock/SPARE-A-01.jpg"
        self.part_a.image_storage = "r2"
        self.part_a.save(update_fields=["image_path", "image_storage"])

        signed_url = "https://images.example.test/signed/spare-a.jpg?sig=test"
        with patch("core.spare_set_api.storage_enabled", return_value=True), patch(
            "core.spare_set_api.public_image_url", return_value=signed_url
        ) as public_image_url:
            response = self.client.get(reverse("web-spare-sets"))

        self.assertEqual(response.status_code, 200)
        item = next(
            row
            for spare_set in response.data["results"]
            for row in spare_set["items"]
            if row["sku"] == "SPARE-A-01"
        )
        version = hashlib.sha256(
            self.part_a.image_path.strip().encode("utf-8")
        ).hexdigest()[:16]
        self.assertEqual(item["image_url"], signed_url)
        self.assertEqual(
            item["image_fallback_url"],
            f"/api/parts/{self.part_a.id}/image/?v={version}",
        )
        self.assertEqual(item["image_source"], "r2")
        public_image_url.assert_called_once_with(
            self.part_a.image_path, provider="r2"
        )

    def test_spare_set_image_upload_uses_configured_r2_provider(self):
        from django.core.files.uploadedfile import SimpleUploadedFile

        upload = SimpleUploadedFile(
            "set-photo.jpg", b"fake-image-bytes", content_type="image/jpeg"
        )
        with patch("core.spare_set_api.storage_enabled", return_value=True), patch(
            "core.spare_set_api.optimize_part_image",
            return_value=(b"optimized-image", "image/jpeg"),
        ), patch(
            "core.spare_set_api.storage_object_path",
            return_value="drive-source/0123456789abcdefabcd/set.jpg",
        ), patch("core.spare_set_api.upload_object") as upload_object, patch(
            "core.spare_set_api.public_image_url",
            return_value="https://images.example.test/set.jpg?sig=test",
        ):
            response = self.client.post(
                reverse("web-spare-set-image", kwargs={"pk": self.spare_set.id}),
                {"image": upload},
                format="multipart",
            )

        self.assertEqual(response.status_code, 200)
        self.spare_set.refresh_from_db()
        self.assertTrue(self.spare_set.image_path.startswith("DATA1_Images/SpareSets/"))
        self.assertEqual(self.spare_set.image_storage, "r2")
        self.assertEqual(response.data["image_url"], "https://images.example.test/set.jpg?sig=test")
        upload_object.assert_called_once()
        self.assertEqual(upload_object.call_args.kwargs["provider"], "r2")

    def test_spare_set_image_upload_accepts_heic_and_converts_to_jpeg(self):
        from django.core.files.uploadedfile import SimpleUploadedFile

        upload = SimpleUploadedFile(
            "set-photo.heic", b"fake-heic-bytes", content_type="image/heic"
        )
        with patch("core.spare_set_api.storage_enabled", return_value=True), patch(
            "core.spare_set_api.optimize_part_image",
            return_value=(b"converted-jpeg", "image/jpeg"),
        ) as optimize, patch(
            "core.spare_set_api.storage_object_path",
            return_value="drive-source/0123456789abcdefabcd/set.jpg",
        ), patch("core.spare_set_api.upload_object") as upload_object, patch(
            "core.spare_set_api.public_image_url",
            return_value="https://images.example.test/set.jpg?sig=test",
        ):
            response = self.client.post(
                reverse("web-spare-set-image", kwargs={"pk": self.spare_set.id}),
                {"image": upload},
                format="multipart",
            )

        self.assertEqual(response.status_code, 200)
        optimize.assert_called_once_with(b"fake-heic-bytes", "image/heic")
        self.assertEqual(upload_object.call_args.args[1], b"converted-jpeg")
        self.assertEqual(upload_object.call_args.kwargs["content_type"], "image/jpeg")
        self.assertTrue(self.spare_set.__class__.objects.get(pk=self.spare_set.pk).image_path.endswith(".jpg"))

    def test_spare_set_image_can_be_removed_without_deleting_set(self):
        self.spare_set.image_path = "DATA1_Images/SpareSets/example/set.jpg"
        self.spare_set.image_storage = "r2"
        self.spare_set.save(update_fields=["image_path", "image_storage"])
        response = self.client.delete(
            reverse("web-spare-set-image", kwargs={"pk": self.spare_set.id})
        )
        self.assertEqual(response.status_code, 200)
        self.spare_set.refresh_from_db()
        self.assertEqual(self.spare_set.image_path, "")
        self.assertEqual(self.spare_set.image_storage, "r2")
        self.assertTrue(MachineSpareSet.objects.filter(pk=self.spare_set.pk).exists())

    def test_bulk_issue_records_each_item_and_deducts_inventory(self):
        response = self.client.post(
            self.url,
            {
                "machine_id": str(self.other_machine.id),
                "items": [
                    {"set_item_id": str(self.item_a.id), "quantity": "2"},
                    {"set_item_id": str(self.item_b.id), "quantity": "3"},
                ],
                "note": "Machine maintenance",
            },
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["count"], 2)
        self.assertEqual(
            Inventory.objects.get(part=self.part_a).quantity, Decimal("3")
        )
        self.assertEqual(
            Inventory.objects.get(part=self.part_b).quantity, Decimal("1")
        )
        transactions = StockTransaction.objects.filter(
            transaction_type="ISSUE"
        ).order_by("part__sku")
        self.assertEqual(transactions.count(), 2)
        self.assertEqual(
            list(transactions.values_list("machine_id", flat=True)),
            [self.other_machine.id, self.other_machine.id],
        )
        self.assertEqual(
            list(transactions.values_list("recorded_by_employee_id", flat=True)),
            [self.actor.id, self.actor.id],
        )

    def test_insufficient_stock_rolls_back_the_entire_bulk_issue(self):
        response = self.client.post(
            self.url,
            {
                "machine_id": str(self.other_machine.id),
                "items": [
                    {"set_item_id": str(self.item_a.id), "quantity": "2"},
                    {"set_item_id": str(self.item_b.id), "quantity": "5"},
                ]
            },
            format="json",
        )

        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            Inventory.objects.get(part=self.part_a).quantity, Decimal("5")
        )
        self.assertEqual(
            Inventory.objects.get(part=self.part_b).quantity, Decimal("4")
        )
        self.assertFalse(
            StockTransaction.objects.filter(transaction_type="ISSUE").exists()
        )

    def test_rejects_duplicate_or_inactive_set_items(self):
        response = self.client.post(
            self.url,
            {
                "machine_id": str(self.other_machine.id),
                "items": [
                    {"set_item_id": str(self.item_a.id), "quantity": "1"},
                    {"set_item_id": str(self.item_a.id), "quantity": "1"},
                ]
            },
            format="json",
        )
        self.assertEqual(response.status_code, 400)
        self.assertFalse(
            StockTransaction.objects.filter(transaction_type="ISSUE").exists()
        )
