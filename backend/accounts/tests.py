import json

from django.test import Client, TestCase
from django.urls import reverse

from .models import User


class AuthenticationApiTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user(
            username="ata-admin",
            email="admin@ata.test",
            password="Valid-pass-123!",
            is_staff=True,
        )
        User.objects.create_user(
            username="ata-customer",
            email="customer@ata.test",
            password="Valid-pass-123!",
            is_staff=False,
        )

    def csrf_token(self, client):
        response = client.get(reverse("csrf-token"))
        self.assertEqual(response.status_code, 200)
        self.assertIn("csrftoken", response.cookies)
        return response.json()["csrfToken"]

    def post_json(self, client, url, payload, csrf_token):
        return client.post(
            reverse(url),
            data=json.dumps(payload),
            content_type="application/json",
            HTTP_X_CSRFTOKEN=csrf_token,
        )

    def test_csrf_endpoint_sets_cookie_and_returns_token(self):
        response = self.client.get(reverse("csrf-token"))
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()["csrfToken"])
        self.assertIn("csrftoken", response.cookies)

    def test_session_reports_anonymous_and_authenticated_admin(self):
        self.assertEqual(self.client.get(reverse("session-status")).json(), {"authenticated": False})
        self.client.force_login(self.admin)
        self.assertEqual(
            self.client.get(reverse("session-status")).json(),
            {"authenticated": True, "username": "ata-admin", "is_staff": True,
             "is_superuser": False, "must_change_password": False},
        )

    def test_session_does_not_authorize_authenticated_non_staff_user(self):
        self.client.force_login(User.objects.get(username="ata-customer"))
        self.assertEqual(self.client.get(reverse("session-status")).json(), {"authenticated": False})

    def test_admin_can_login_by_username(self):
        csrf = self.csrf_token(self.client)
        response = self.post_json(
            self.client,
            "api-login",
            {"username": "ata-admin", "password": "Valid-pass-123!"},
            csrf,
        )
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()["authenticated"])
        self.assertTrue(self.client.get(reverse("session-status")).json()["authenticated"])

    def test_admin_can_login_by_case_insensitive_email(self):
        csrf = self.csrf_token(self.client)
        response = self.post_json(
            self.client,
            "api-login",
            {"username": "ADMIN@ATA.TEST", "password": "Valid-pass-123!"},
            csrf,
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["username"], "ata-admin")

    def test_invalid_credentials_are_rejected(self):
        csrf = self.csrf_token(self.client)
        response = self.post_json(
            self.client,
            "api-login",
            {"username": "ata-admin", "password": "incorrecta"},
            csrf,
        )
        self.assertEqual(response.status_code, 401)
        self.assertFalse(self.client.get(reverse("session-status")).json()["authenticated"])

    def test_authenticated_non_staff_user_cannot_login_as_admin(self):
        csrf = self.csrf_token(self.client)
        response = self.post_json(
            self.client,
            "api-login",
            {"username": "ata-customer", "password": "Valid-pass-123!"},
            csrf,
        )
        self.assertEqual(response.status_code, 401)
        self.assertFalse(self.client.get(reverse("session-status")).json()["authenticated"])

    def test_login_requires_csrf_token(self):
        client = Client(enforce_csrf_checks=True)
        self.csrf_token(client)
        response = client.post(
            reverse("api-login"),
            data=json.dumps({"username": "ata-admin", "password": "Valid-pass-123!"}),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 403)

    def test_logout_requires_csrf_and_revokes_session(self):
        client = Client(enforce_csrf_checks=True)
        client.force_login(self.admin)
        csrf = self.csrf_token(client)
        response = self.post_json(client, "api-logout", {}, csrf)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"authenticated": False})
        self.assertFalse(client.get(reverse("session-status")).json()["authenticated"])
