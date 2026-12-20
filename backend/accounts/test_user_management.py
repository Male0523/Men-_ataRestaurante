import json

from django.test import Client, TestCase
from django.urls import reverse
from django.utils import timezone

from menus.models import Menu
from .models import User, UserAuditEvent


class UserManagementTests(TestCase):
    temporary = "Temp-82!Different"
    permanent = "Permanent-93!Different"

    def setUp(self):
        self.owner = User.objects.create_superuser("owner", "owner@ata.test", "Owner-81!Password")
        self.operator = User.objects.create_user("operator", "operator@ata.test", "Operator-72!Password", is_staff=True)
        self.data = {
            "first_name": "Ejemplo", "last_name": "Operador", "username": "example-operator",
            "email": "example@ata.test", "password": self.temporary,
            "password_confirmation": self.temporary, "is_active": True,
        }

    def send(self, method, url, data=None, client=None, **extra):
        return getattr(client or self.client, method)(
            url, data=json.dumps(data or {}), content_type="application/json", **extra
        )

    def create_operator(self):
        self.client.force_login(self.owner)
        response = self.send("post", reverse("admin-users"), self.data)
        self.assertEqual(response.status_code, 201, response.content)
        return User.objects.get(username=self.data["username"])

    def action(self, user, action, data=None, client=None):
        return self.send("post", reverse("admin-user-action", args=[user.pk, action]), data, client)

    def login(self, client, username, password):
        return self.send("post", reverse("api-login"), {"username": username, "password": password}, client)

    def test_owner_access_and_create_edit_audit(self):
        user = self.create_operator()
        self.assertTrue(user.is_staff)
        self.assertFalse(user.is_superuser)
        self.assertTrue(user.must_change_password)
        self.assertTrue(user.check_password(self.temporary))
        self.assertNotEqual(user.password, self.temporary)
        response = self.send("patch", reverse("admin-user-detail", args=[user.pk]), {"first_name": "Editado"})
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["first_name"], "Editado")
        listing = self.client.get(reverse("admin-users"), {"search": "example", "status": "active"})
        self.assertEqual([row["id"] for row in listing.json()["users"]], [user.pk])
        history = self.client.get(reverse("admin-user-audit")).json()["results"]
        self.assertEqual({row["action"] for row in history}, {"create", "edit"})
        self.assertNotIn(self.temporary, json.dumps(history))
        self.assertNotIn("password", json.dumps(history))

    def test_privilege_escalation_and_owner_changes_are_rejected(self):
        self.client.force_login(self.owner)
        for field in ("is_superuser", "is_staff", "groups", "user_permissions"):
            response = self.send("post", reverse("admin-users"), {**self.data, field: True})
            self.assertEqual(response.status_code, 400)
        for action in ("deactivate", "archive", "reset-password"):
            payload = {"password": self.temporary, "password_confirmation": self.temporary} if action == "reset-password" else {}
            self.assertEqual(self.action(self.owner, action, payload).status_code, 403)
        self.assertEqual(self.send("patch", reverse("admin-user-detail", args=[self.owner.pk]), {"first_name": "Cambio"}).status_code, 403)
        self.owner.refresh_from_db()
        self.assertTrue(self.owner.is_active and self.owner.is_superuser)
        self.assertTrue(self.owner.check_password("Owner-81!Password"))
        self.assertEqual(User.objects.filter(is_superuser=True).count(), 1)

    def test_operator_cannot_manage_accounts_and_can_use_operational_modules(self):
        self.client.force_login(self.operator)
        for url in (reverse("admin-users"), reverse("admin-user-audit"), reverse("admin-user-detail", args=[self.owner.pk])):
            self.assertEqual(self.client.get(url).status_code, 403)
        self.assertEqual(self.send("post", reverse("admin-users"), self.data).status_code, 403)
        self.assertEqual(self.action(self.owner, "deactivate").status_code, 403)
        self.assertEqual(self.send("patch", reverse("admin-user-detail", args=[self.operator.pk]), {"is_superuser": True}).status_code, 403)
        today = timezone.localdate()
        Menu.objects.create(date=today, version=1, title="Menú de prueba", status=Menu.Status.PUBLISHED,
                            authorized=True, authorized_at=timezone.now(), published_at=timezone.now())
        for url in ("/api/dishes/", "/api/menus/", "/api/orders/", "/api/inventory/daily/?date=" + str(today),
                    "/api/reports/sales/?start=" + str(today) + "&end=" + str(today) + "&dashboard=1"):
            response = self.client.get(url)
            self.assertEqual(response.status_code, 200, (url, response.content))

    def test_temporary_password_blocks_direct_requests_and_preserves_new_session(self):
        user = self.create_operator()
        client = Client()
        response = self.login(client, user.username, self.temporary)
        self.assertTrue(response.json()["must_change_password"])
        for url in ("/api/orders/", "/api/menus/", "/api/inventory/daily/", "/api/reports/sales/", "/admin/"):
            self.assertEqual(client.get(url).status_code, 403)
        change = {"current_password": self.temporary, "password": self.permanent, "password_confirmation": self.permanent}
        self.assertEqual(self.send("post", reverse("change-password"), {**change, "current_password": "incorrecta"}, client).status_code, 400)
        self.assertEqual(self.send("post", reverse("change-password"), {**change, "password_confirmation": "different"}, client).status_code, 400)
        self.assertEqual(self.send("post", reverse("change-password"), {**change, "password": "123", "password_confirmation": "123"}, client).status_code, 400)
        self.assertEqual(self.send("post", reverse("change-password"), change, client).status_code, 200)
        self.assertFalse(client.get(reverse("session-status")).json()["must_change_password"])
        self.assertEqual(client.get("/api/orders/").status_code, 200)
        user.refresh_from_db()
        self.assertTrue(user.check_password(self.permanent))
        self.assertFalse(user.must_change_password)

    def test_deactivation_revokes_old_sessions_even_after_reactivation(self):
        old_session = Client()
        self.assertEqual(self.login(old_session, self.operator.username, "Operator-72!Password").status_code, 200)
        self.client.force_login(self.owner)
        self.assertEqual(self.action(self.operator, "deactivate").status_code, 200)
        self.assertEqual(self.login(Client(), self.operator.username, "Operator-72!Password").status_code, 401)
        self.assertEqual(self.action(self.operator, "activate").status_code, 200)
        self.assertFalse(old_session.get(reverse("session-status")).json()["authenticated"])
        self.assertEqual(old_session.get("/api/orders/").status_code, 403)
        self.assertEqual(self.login(Client(), self.operator.username, "Operator-72!Password").status_code, 200)

    def test_reset_and_archive_keep_history_and_revoke_sessions(self):
        old_session = Client()
        self.login(old_session, self.operator.username, "Operator-72!Password")
        self.client.force_login(self.owner)
        reset = self.action(self.operator, "reset-password", {"password": self.temporary, "password_confirmation": self.temporary})
        self.assertEqual(reset.status_code, 200, reset.content)
        self.assertFalse(old_session.get(reverse("session-status")).json()["authenticated"])
        pending = Client()
        self.assertTrue(self.login(pending, self.operator.username, self.temporary).json()["must_change_password"])
        self.assertEqual(self.action(self.operator, "archive").status_code, 200)
        self.assertEqual(self.action(self.operator, "activate").status_code, 400)
        self.operator.refresh_from_db()
        self.assertTrue(self.operator.is_archived)
        self.assertFalse(self.operator.is_active)
        self.assertEqual(UserAuditEvent.objects.filter(target=self.operator).count(), 2)

    def test_validation_and_csrf(self):
        self.client.force_login(self.owner)
        for changes in ({"username": "operator"}, {"email": "OPERATOR@ATA.TEST"},
                        {"password_confirmation": "different"}, {"password": "123", "password_confirmation": "123"}):
            self.assertEqual(self.send("post", reverse("admin-users"), {**self.data, **changes}).status_code, 400)
        protected = Client(enforce_csrf_checks=True)
        protected.force_login(self.owner)
        self.assertEqual(self.send("post", reverse("admin-users"), self.data, protected).status_code, 403)
        token = protected.get(reverse("csrf-token")).json()["csrfToken"]
        self.assertEqual(self.send("post", reverse("admin-users"), self.data, protected, HTTP_X_CSRFTOKEN=token).status_code, 201)

    def test_audit_pagination_and_password_change_csrf(self):
        UserAuditEvent.objects.bulk_create([
            UserAuditEvent(actor=self.owner, target=self.operator, action=UserAuditEvent.Action.EDIT)
            for _ in range(101)
        ])
        self.client.force_login(self.owner)
        first = self.client.get(reverse("admin-user-audit")).json()
        self.assertEqual(len(first["results"]), 100)
        second = self.client.get(reverse("admin-user-audit"), {"before": first["next_before"]}).json()
        self.assertEqual(len(second["results"]), 1)
        self.assertIsNone(second["next_before"])
        self.assertEqual(self.client.get(reverse("admin-user-audit"), {"before": "invalid"}).status_code, 400)
        self.operator.must_change_password = True
        self.operator.save(update_fields=["must_change_password"])
        protected = Client(enforce_csrf_checks=True)
        protected.force_login(self.operator)
        data = {"current_password": "Operator-72!Password", "password": self.permanent, "password_confirmation": self.permanent}
        self.assertEqual(self.send("post", reverse("change-password"), data, protected).status_code, 403)
        token = protected.get(reverse("csrf-token")).json()["csrfToken"]
        self.assertEqual(self.send("post", reverse("change-password"), data, protected, HTTP_X_CSRFTOKEN=token).status_code, 200)
