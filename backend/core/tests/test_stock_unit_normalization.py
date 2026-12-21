from django.test import TestCase

from core.models import Unit
from core.web_api import normalize_stock_unit_code, resolve_part_relations


class StockUnitNormalizationTests(TestCase):
    def test_legacy_unit_spellings_normalize_to_canonical_codes(self):
        self.assertEqual(normalize_stock_unit_code("Pcs"), "PCS")
        self.assertEqual(normalize_stock_unit_code("pcs"), "PCS")
        self.assertEqual(normalize_stock_unit_code("Rol"), "ROL")
        self.assertEqual(normalize_stock_unit_code("Roll"), "ROL")
        self.assertEqual(normalize_stock_unit_code("ROLL"), "ROL")

    def test_part_unit_resolves_to_existing_canonical_unit_without_creating_new_unit(self):
        pcs = Unit.objects.create(code="PCS", name="Pieces")
        rol = Unit.objects.create(code="ROL", name="Roll")

        _, resolved_pcs, _, _ = resolve_part_relations({"unit_code": "Pcs"})
        _, resolved_rol, _, _ = resolve_part_relations({"unit_code": "Roll"})

        self.assertEqual(resolved_pcs.pk, pcs.pk)
        self.assertEqual(resolved_rol.pk, rol.pk)
        self.assertEqual(Unit.objects.count(), 2)

    def test_unknown_unit_is_rejected_instead_of_creating_a_master_record(self):
        with self.assertRaisesMessage(ValueError, "กรุณาเลือกจาก Dropdown"):
            resolve_part_relations({"unit_code": "CUSTOM-UNIT"})

        self.assertFalse(Unit.objects.filter(code="CUSTOM-UNIT").exists())

    def test_inactive_unit_cannot_be_selected(self):
        Unit.objects.create(code="PCS", name="Pieces", active=False)

        with self.assertRaisesMessage(ValueError, "กรุณาเลือกจาก Dropdown"):
            resolve_part_relations({"unit_code": "PCS"})
