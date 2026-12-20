import json
import os
import subprocess
import sys
from datetime import timedelta

from django.test import Client, TestCase, override_settings
from django.urls import reverse
from django.utils import timezone

from .login_guard import bucket_key, client_address
from .models import LoginAttemptBucket, User


class LoginProtectionTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user(username="security-admin", email="security@example.test", password="Valid-pass-123!", is_staff=True, is_superuser=True)

    def login(self, username, password):
        return self.client.post(reverse("api-login"), json.dumps({"username": username, "password": password}), content_type="application/json")

    def test_progressive_limit_shared_by_username_and_email(self):
        for name in ("security-admin", "SECURITY@EXAMPLE.TEST", "security-admin"):
            self.assertEqual(self.login(name, "wrong").status_code, 401)
        response = self.login("security-admin", "Valid-pass-123!")
        self.assertEqual(response.status_code, 429)
        self.assertIn("Retry-After", response)
        LoginAttemptBucket.objects.update(blocked_until=timezone.now() - timedelta(seconds=1))
        self.assertEqual(self.login("SECURITY@EXAMPLE.TEST", "Valid-pass-123!").status_code, 200)
        self.assertTrue(self.client.get(reverse("session-status")).json()["is_superuser"])
        self.assertEqual(LoginAttemptBucket.objects.get(pk=bucket_key("account", "security-admin")).failures, 0)

    def test_ip_limit_applies_to_distinct_accounts_and_expires(self):
        for i in range(10):
            self.assertEqual(self.login(f"unknown-{i}", "wrong").status_code, 401)
        self.assertEqual(self.login("another", "wrong").status_code, 429)
        LoginAttemptBucket.objects.update(window_started=timezone.now() - timedelta(minutes=16))
        self.assertEqual(self.login("security-admin", "Valid-pass-123!").status_code, 200)

    @override_settings(LOGIN_TRUSTED_PROXY_HOPS=0)
    def test_untrusted_forwarded_address_ignored(self):
        from django.test import RequestFactory
        request = RequestFactory().get("/", REMOTE_ADDR="192.0.2.1", HTTP_X_FORWARDED_FOR="198.51.100.2")
        self.assertEqual(client_address(request), "192.0.2.1")

    def test_csrf_rejects_untrusted_origin(self):
        client = Client(enforce_csrf_checks=True)
        token = client.get(reverse("csrf-token")).json()["csrfToken"]
        response = client.post(reverse("api-login"), json.dumps({"username": "security-admin", "password": "Valid-pass-123!"}),
                               content_type="application/json", HTTP_X_CSRFTOKEN=token, HTTP_ORIGIN="https://untrusted.example.test")
        self.assertEqual(response.status_code, 403)

    def test_production_rejects_missing_key_and_accepts_explicit_configuration(self):
        env = {**os.environ, "DJANGO_ENV": "production", "DEBUG": "False", "SECRET_KEY": "",
               "ALLOWED_HOSTS": "api.example.test", "CSRF_TRUSTED_ORIGINS": "https://app.example.test",
               "CORS_ALLOWED_ORIGINS": "", "TRUST_PROXY_SSL_HEADER": "True", "SECURE_SSL_REDIRECT": "True",
               "SESSION_COOKIE_SECURE": "True", "CSRF_COOKIE_SECURE": "True", "DB_NAME": "test",
               "DB_USER": "test", "DB_PASSWORD": "test", "DB_HOST": "localhost", "DB_PORT": "5432",
               "AWS_STORAGE_BUCKET_NAME": "test-bucket", "AWS_S3_REGION_NAME": "test-region",
               "AWS_ACCESS_KEY_ID": "test-only", "AWS_SECRET_ACCESS_KEY": "test-only"}
        command = [sys.executable, "-c", "import config.settings"]
        self.assertNotEqual(subprocess.run(command, env=env, capture_output=True).returncode, 0)
        env["SECRET_KEY"] = "test-only-" + "abcdef0123456789" * 5
        self.assertEqual(subprocess.run(command, env=env, capture_output=True).returncode, 0)
