from django.contrib.auth.hashers import check_password
from django.test import TestCase
from rest_framework.test import APIClient

from core.models import Employee


class EmployeeLoginCredentialTests(TestCase):
    def setUp(self):
        self.employee = Employee.objects.create(
            employee_code="EMPLOYEE-LOGIN-01",
            name="Login Test",
            role="STAFF",
        )
        self.client = APIClient()

    def login(self, credential):
        return self.client.post(
            "/api/auth/login/",
            {"employee_code": credential},
            format="json",
        )

    def test_existing_employee_code_remains_valid_until_replaced(self):
        response = self.login("employee-login-01")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["employee"]["id"], str(self.employee.id))

    def test_new_credential_replaces_employee_code_for_login(self):
        initial_login = self.login(self.employee.employee_code)
        self.assertEqual(initial_login.status_code, 200)
        token = initial_login.data["token"]
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")

        changed = self.client.post(
            "/api/auth/change-credential/",
            {
                "current_credential": self.employee.employee_code,
                "new_credential": "PartsFlow2026",
            },
            format="json",
        )
        self.assertEqual(changed.status_code, 200)
        self.employee.refresh_from_db()
        self.assertNotEqual(self.employee.login_credential_hash, "PartsFlow2026")
        self.assertTrue(check_password("PartsFlow2026", self.employee.login_credential_hash))
        self.assertEqual(len(self.employee.login_credential_key), 64)

        self.client.credentials()
        self.assertEqual(self.login(self.employee.employee_code).status_code, 401)
        new_login = self.login("PartsFlow2026")
        self.assertEqual(new_login.status_code, 200)
        self.assertEqual(new_login.data["employee"]["id"], str(self.employee.id))

    def test_rejects_short_or_non_alphanumeric_new_credentials(self):
        initial_login = self.login(self.employee.employee_code)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {initial_login.data['token']}")

        for invalid in ("abc12", "Parts Flow", "Secret!"):
            response = self.client.post(
                "/api/auth/change-credential/",
                {
                    "current_credential": self.employee.employee_code,
                    "new_credential": invalid,
                },
                format="json",
            )
            self.assertEqual(response.status_code, 400)

    def test_rejects_credential_that_matches_an_employee_code(self):
        Employee.objects.create(employee_code="OTHEREMPLOYEE", name="Other")
        initial_login = self.login(self.employee.employee_code)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {initial_login.data['token']}")
        response = self.client.post(
            "/api/auth/change-credential/",
            {
                "current_credential": self.employee.employee_code,
                "new_credential": "OTHEREMPLOYEE",
            },
            format="json",
        )
        self.assertEqual(response.status_code, 400)
