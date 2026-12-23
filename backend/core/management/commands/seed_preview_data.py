from django.core.management.base import BaseCommand
from django.db import transaction

from core.models import Employee, Unit, Maker, Location, Supplier, Machine, Part, Inventory, JobType


class Command(BaseCommand):
    help = "Create synthetic demo records for the isolated PartsFlow Preview backend."

    @transaction.atomic
    def handle(self, *args, **options):
        employee, _ = Employee.objects.get_or_create(
            employee_code="DEMOADMIN",
            defaults={
                "name": "Preview Demo Admin",
                "role": "ADMIN",
                "department": "PREVIEW",
                "active": True,
            },
        )
        employee.name = "Preview Demo Admin"
        employee.role = "ADMIN"
        employee.department = "PREVIEW"
        employee.active = True
        employee.login_credential_key = None
        employee.login_credential_hash = ""
        employee.save()

        units = {}
        for code, name in [
            ("PCS", "Pieces"),
            ("PAK", "Pack"),
            ("BOX", "Box"),
            ("TIN", "Tin"),
        ]:
            units[code], _ = Unit.objects.get_or_create(code=code, defaults={"name": name})
            if units[code].name != name or not units[code].active:
                units[code].name = name
                units[code].active = True
                units[code].save()

        maker, _ = Maker.objects.get_or_create(name="DEMO Maker")
        location, _ = Location.objects.get_or_create(
            code="PREVIEW-A01",
            defaults={"name": "Preview Rack A01", "warehouse": "PREVIEW", "zone": "A"},
        )
        supplier, _ = Supplier.objects.get_or_create(
            code="DEMO-SUP-01",
            defaults={"name": "Demo Supplier (Synthetic)", "active": True},
        )
        Machine.objects.get_or_create(
            code="DEMO-MC-01",
            defaults={"name": "Demo Machine (Synthetic)", "location": "PREVIEW", "active": True},
        )
        for code, name in [("R", "Repair"), ("IMP", "Improvement"), ("MO", "Modification"), ("S", "Spare")]:
            JobType.objects.get_or_create(code=code, defaults={"name": name, "active": True})

        samples = [
            ("DEMO00001", "Hex Bolt M8", "PCS", 120, 20, 2),
            ("DEMO00002", "Hex Nut M8", "PCS", 80, 25, 1),
            ("DEMO00003", "Flat Washer M8", "PAK", 15, 5, 1),
            ("DEMO00004", "Bearing 6204", "PCS", 6, 8, 4),
            ("DEMO00005", "Grease Cartridge", "TIN", 12, 4, 3),
            ("DEMO00006", "Cable Tie 200mm", "PAK", 30, 10, 1),
            ("DEMO00007", "Air Filter", "PCS", 0, 2, 5),
            ("DEMO00008", "Hydraulic Hose", "PCS", 4, 3, 8),
            ("DEMO00009", "O-Ring Set", "BOX", 9, 4, 2),
            ("DEMO00010", "Safety Switch", "PCS", 3, 2, 12),
        ]
        for sku, name, unit_code, qty, minimum, price in samples:
            part, _ = Part.objects.get_or_create(
                sku=sku,
                defaults={
                    "name": name,
                    "description": "Synthetic Preview sample record — not production data.",
                    "maker": maker,
                    "unit": units[unit_code],
                    "default_supplier": supplier,
                    "location": location,
                    "min_stock": minimum,
                    "max_stock": max(minimum * 4, qty),
                    "reorder_qty": max(minimum * 2, 1),
                    "default_purchase_unit": unit_code,
                    "default_purchase_unit_conversion": 1,
                    "last_purchase_price": price,
                    "critical": sku in {"DEMO00004", "DEMO00007"},
                    "active": True,
                    "remark": "PREVIEW DEMO DATA",
                },
            )
            Inventory.objects.update_or_create(
                part=part,
                location=location,
                defaults={"quantity": qty},
            )

        self.stdout.write(self.style.SUCCESS(
            "Preview demo data ready: 1 demo login, 4 units, 10 parts, 1 supplier, 1 machine."
        ))
