from django.test import TestCase
from django.urls import reverse
from rest_framework.test import APIClient

from core.auth_api import permissions_for
from core.models import (
    Employee,
    Part,
    PartDiscontinuation,
    PartDiscontinuationHistory,
    PartReplacementHistory,
    PartReplacementRelation,
    RoleAccess,
)


class DiscontinuedPartWorkflowTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.role = RoleAccess.objects.create(
            role_name="DISCONTINUED_TEST",
            can_view_parts=True,
            can_view_discontinued_parts=True,
            can_manage_discontinued_parts=True,
        )
        self.employee = Employee.objects.create(
            employee_code="TEST-DISCONTINUED",
            name="Discontinued Tester",
            role=self.role.role_name,
        )
        session = self.client.session
        session["partsflow_employee_id"] = str(self.employee.id)
        session.save()
        self.original = Part.objects.create(sku="TEST-DISC-001", name="Original part")
        self.replacement_a = Part.objects.create(sku="TEST-DISC-002", name="Replacement A")
        self.replacement_b = Part.objects.create(sku="TEST-DISC-003", name="Replacement B")

    def test_mark_and_restore_keeps_history_without_changing_active_flag(self):
        response = self.client.post(
            reverse("web-part-discontinuation", kwargs={"pk": self.original.id}),
            {"reason": "Manufacturer discontinued", "source": "Manufacturer notice", "notes": "Verified"},
            format="json",
        )
        self.assertEqual(response.status_code, 201)
        self.assertTrue(response.data["discontinued"])
        self.original.refresh_from_db()
        self.assertTrue(self.original.active)

        response = self.client.delete(
            reverse("web-part-discontinuation", kwargs={"pk": self.original.id}),
            format="json",
        )
        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.data["discontinued"])
        self.assertEqual(
            list(PartDiscontinuationHistory.objects.filter(discontinuation__part=self.original).values_list("action", flat=True)),
            ["RESTORED", "MARKED"],
        )
        self.assertTrue(Part.objects.filter(pk=self.original.pk, active=True).exists())

    def test_replacement_supports_multiple_options_and_reverse_lookup(self):
        response_a = self.client.post(
            reverse("web-part-replacements", kwargs={"pk": self.original.id}),
            {"replacement_part_id": str(self.replacement_a.id), "relation_type": "ALTERNATIVE"},
            format="json",
        )
        response_b = self.client.post(
            reverse("web-part-replacements", kwargs={"pk": self.original.id}),
            {"replacement_part_id": str(self.replacement_b.id), "relation_type": "USED_TOGETHER"},
            format="json",
        )
        self.assertEqual(response_a.status_code, 201)
        self.assertEqual(response_b.status_code, 201)
        self.assertEqual(PartReplacementRelation.objects.filter(source_part=self.original).count(), 2)

        reverse_lookup = self.client.get(
            reverse("web-part-replacements", kwargs={"pk": self.replacement_a.id})
        )
        self.assertEqual(reverse_lookup.status_code, 200)
        self.assertEqual(reverse_lookup.data["replaced_from"][0]["sku"], self.original.sku)

    def test_replacement_link_update_and_unlink_are_preserved_in_history(self):
        marked = self.client.post(
            reverse("web-part-discontinuation", kwargs={"pk": self.original.id}),
            {"reason": "Manufacturer confirmed discontinuation"},
            format="json",
        )
        self.assertEqual(marked.status_code, 201)
        url = reverse("web-part-replacements", kwargs={"pk": self.original.id})
        created = self.client.post(
            url,
            {"replacement_part_id": str(self.replacement_a.id), "relation_type": "ALTERNATIVE", "notes": "First link"},
            format="json",
        )
        self.assertEqual(created.status_code, 201)

        updated = self.client.post(
            url,
            {"replacement_part_id": str(self.replacement_a.id), "relation_type": "USED_TOGETHER", "notes": "Updated link"},
            format="json",
        )
        self.assertEqual(updated.status_code, 200)

        removed = self.client.delete(
            url + f"?replacement_part_id={self.replacement_a.id}",
            format="json",
        )
        self.assertEqual(removed.status_code, 200)
        self.assertFalse(PartReplacementRelation.objects.filter(source_part=self.original).exists())

        detail = self.client.get(
            reverse("web-discontinued-part-detail", kwargs={"pk": self.original.id})
        )
        self.assertEqual(detail.status_code, 200)
        self.assertEqual(
            [item["action"] for item in detail.data["replacement_history"]],
            ["UNLINKED", "UPDATED", "LINKED"],
        )
        self.assertEqual(detail.data["replacement_history"][0]["replacement_sku"], self.replacement_a.sku)
        self.assertEqual(PartReplacementHistory.objects.filter(source_part=self.original).count(), 3)

        part_detail = self.client.get(
            reverse("web-part-detail", kwargs={"pk": self.original.id})
        )
        self.assertEqual(part_detail.status_code, 200)
        self.assertEqual(part_detail.data["replacement_history"][0]["action"], "UNLINKED")

    def test_cannot_link_part_to_itself(self):
        response = self.client.post(
            reverse("web-part-replacements", kwargs={"pk": self.original.id}),
            {"replacement_part_id": str(self.original.id), "relation_type": "ALTERNATIVE"},
            format="json",
        )
        self.assertEqual(response.status_code, 400)

    def test_view_and_manage_permissions_are_enforced_separately(self):
        self.role.can_manage_discontinued_parts = False
        self.role.save(update_fields=["can_manage_discontinued_parts"])
        response = self.client.post(
            reverse("web-part-discontinuation", kwargs={"pk": self.original.id}),
            {"reason": "No longer manufactured"},
            format="json",
        )
        self.assertEqual(response.status_code, 403)
        self.assertFalse(PartDiscontinuation.objects.filter(part=self.original).exists())

    def test_admin_fallback_includes_new_permissions(self):
        admin = Employee.objects.create(
            employee_code="TEST-DISC-ADMIN",
            name="Admin Tester",
            role="ADMIN",
        )
        permissions = permissions_for(admin)
        self.assertTrue(permissions["can_view_discontinued_parts"])
        self.assertTrue(permissions["can_manage_discontinued_parts"])
