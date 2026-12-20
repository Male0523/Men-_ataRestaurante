import json
from datetime import timedelta
from decimal import Decimal
from unittest.mock import patch

from django.test import Client, TestCase
from django.urls import reverse
from django.utils import timezone

from accounts.models import User
from catalog.models import Category, Dish
from .models import Menu, MenuAuthorizationRequest, MenuHistory, MenuItem


class MenuApiTests(TestCase):
    def setUp(self):
        self.category = Category.objects.create(name="Almuerzos")
        self.dish = Dish.objects.create(
            name="Risotto de prueba", price="23000.00", category=self.category,
            description="Descripción original",
        )
        self.admin = User.objects.create_user("menus-admin", password="Valid-pass-123!", is_staff=True)
        self.customer = User.objects.create_user(
            "menus-customer", email="menus-customer@ata.test", password="Valid-pass-123!",
        )

    def payload(self, menu_date=None, scheduled_at=None, title="Menú de prueba"):
        return {
            "title": title,
            "date": (menu_date or timezone.localdate()).isoformat(),
            "notes": "Descripción del menú",
            "scheduled_at": scheduled_at,
            "items": [{
                "dish_id": self.dish.pk, "position": 0, "name": "Risotto publicado",
                "description": "Snapshot de menú", "price": "25000.00", "image": "",
                "image_position": "center", "is_special": False, "is_active": True,
                "menu_available": True,
            }],
        }

    def admin_login(self):
        self.client.force_login(self.admin)

    def create_draft(self, **kwargs):
        response = self.client.post(
            reverse("menu-list"), data=json.dumps(self.payload(**kwargs)),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 201, response.content)
        return response.json()

    def post_action(self, menu_id, action, data=None):
        return self.client.post(
            reverse(f"menu-{action}", args=[menu_id]),
            data=json.dumps(data or {}), content_type="application/json",
        )

    def test_admin_can_create_and_edit_a_draft_in_postgresql(self):
        self.admin_login()
        menu = self.create_draft()
        response = self.client.patch(
            reverse("menu-detail", args=[menu["id"]]),
            data=json.dumps({"title": "Menú editado", "items": [
                {"dish_id": self.dish.pk, "name": "Risotto v2", "description": "Nueva descripción", "price": "27000", "menu_available": True},
            ]}), content_type="application/json",
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["title"], "Menú editado")
        self.assertEqual(Menu.objects.get(pk=menu["id"]).items.get().price, Decimal("27000.00"))
        update_event = MenuHistory.objects.filter(menu_id=menu["id"], event_type="Borrador actualizado").latest("at")
        self.assertEqual(update_event.details["before"]["title"], "Menú de prueba")
        self.assertEqual(update_event.details["after"]["title"], "Menú editado")

    def test_authorization_can_be_approved_or_rejected_with_reason(self):
        self.admin_login()
        menu = self.create_draft()
        self.assertEqual(self.post_action(menu["id"], "request-authorization").status_code, 200)
        approved = self.post_action(menu["id"], "approve")
        self.assertEqual(approved.status_code, 200, approved.content)
        self.assertTrue(approved.json()["authorized"])
        self.assertEqual(approved.json()["status"], Menu.Status.PUBLISHED)
        self.assertEqual(approved.json()["authorization_requests"][0]["status"], MenuAuthorizationRequest.Status.APPROVED)

        date = timezone.localdate() + timedelta(days=1)
        rejected_menu = self.create_draft(menu_date=date, scheduled_at=(timezone.now() + timedelta(days=1)).isoformat())
        self.post_action(rejected_menu["id"], "request-authorization")
        rejected = self.post_action(rejected_menu["id"], "reject", {"reason": "Ajustar precios"})
        self.assertEqual(rejected.status_code, 200, rejected.content)
        self.assertEqual(rejected.json()["status"], Menu.Status.REJECTED)
        self.assertEqual(rejected.json()["authorization_requests"][0]["reason"], "Ajustar precios")

    def test_pending_menu_cannot_be_published_and_public_endpoint_only_returns_approved_active(self):
        self.admin_login()
        menu = self.create_draft()
        self.post_action(menu["id"], "request-authorization")
        self.assertEqual(self.get_public_active().json()["menu"], None)
        self.assertEqual(self.post_action(menu["id"], "approve").status_code, 200)
        active = self.get_public_active().json()["menu"]
        self.assertEqual(active["id"], menu["id"])
        self.assertEqual(active["items"][0]["name"], "Risotto publicado")

    def test_draft_cannot_be_approved_and_replaced_request_cannot_be_approved(self):
        self.admin_login()
        menu = self.create_draft()
        self.assertEqual(self.post_action(menu["id"], "approve").status_code, 400)
        self.post_action(menu["id"], "request-authorization")
        updated = self.client.patch(
            reverse("menu-detail", args=[menu["id"]]),
            data=json.dumps({"title": "Nueva versión"}), content_type="application/json",
        )
        self.assertEqual(updated.status_code, 200, updated.content)
        self.assertEqual(Menu.objects.get(pk=menu["id"]).status, Menu.Status.REPLACED)
        request_row = MenuAuthorizationRequest.objects.get(menu_id=menu["id"])
        self.assertEqual(request_row.status, MenuAuthorizationRequest.Status.REPLACED)
        self.assertEqual(self.post_action(menu["id"], "approve").status_code, 400)

    def test_only_one_pending_request_per_date(self):
        self.admin_login()
        first = self.create_draft()
        second = Menu.objects.create(
            date=timezone.localdate(), version=2, title="Segunda fila", status=Menu.Status.DRAFT,
        )
        MenuItem.objects.create(
            menu=second, dish=self.dish, name="Risotto", description="Snapshot",
            price="25000.00", menu_available=True, is_active=True,
        )
        self.assertEqual(self.post_action(first["id"], "request-authorization").status_code, 200)
        self.assertEqual(self.post_action(second.pk, "request-authorization").status_code, 400)
        self.assertEqual(MenuAuthorizationRequest.objects.filter(status=MenuAuthorizationRequest.Status.PENDING).count(), 1)

    def test_catalog_changes_do_not_rewrite_published_snapshots(self):
        self.admin_login()
        menu = self.create_draft()
        self.post_action(menu["id"], "request-authorization")
        self.post_action(menu["id"], "approve")
        self.dish.name = "Nombre de catálogo posterior"
        self.dish.price = "31000.00"
        self.dish.save()
        published = self.get_public_active().json()["menu"]
        self.assertEqual(published["items"][0]["name"], "Risotto publicado")
        self.assertEqual(published["items"][0]["price"], "25000.00")

    def get_public_active(self):
        return Client().get(reverse("menu-active"))

    def test_editing_a_published_menu_creates_an_immutable_new_version(self):
        self.admin_login()
        original = self.create_draft()
        self.post_action(original["id"], "request-authorization")
        self.post_action(original["id"], "approve")
        response = self.client.patch(
            reverse("menu-detail", args=[original["id"]]),
            data=json.dumps({"title": "Nueva versión", "items": [
                {"dish_id": self.dish.pk, "name": "Risotto nuevo", "description": "Nuevo", "price": "29000", "menu_available": True},
            ]}), content_type="application/json",
        )
        self.assertEqual(response.status_code, 200, response.content)
        old = Menu.objects.get(pk=original["id"])
        self.assertEqual(old.title, "Menú de prueba")
        self.assertEqual(old.items.get().price, Decimal("25000.00"))
        self.assertEqual(response.json()["version"], 2)
        self.assertEqual(response.json()["status"], Menu.Status.DRAFT)

    def test_put_published_menu_creates_a_draft_without_changing_original(self):
        self.admin_login()
        original = self.create_draft()
        self.post_action(original['id'], 'request-authorization')
        self.post_action(original['id'], 'approve')
        response = self.client.put(reverse('menu-detail', args=[original['id']]),
                                   data=json.dumps(self.payload(title='Nueva versión')), content_type='application/json')
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()['status'], Menu.Status.DRAFT)
        self.assertEqual(response.json()['version'], 2)
        self.assertEqual(Menu.objects.get(pk=original['id']).title, 'Menú de prueba')

    def test_future_menu_is_hidden_until_authorized_schedule_is_due(self):
        self.admin_login()
        now = timezone.now()
        menu_date = timezone.localdate(now) + timedelta(days=1)
        scheduled_at = timezone.make_aware(timezone.datetime.combine(menu_date, timezone.datetime.min.time())) + timedelta(hours=12)
        menu = self.create_draft(menu_date=menu_date, scheduled_at=scheduled_at.isoformat())
        self.post_action(menu["id"], "request-authorization")
        approved = self.post_action(menu["id"], "approve")
        self.assertEqual(approved.json()["status"], Menu.Status.SCHEDULED)
        self.assertIsNone(self.get_public_active().json()["menu"])

        self.client.force_login(self.admin)
        with patch("menus.views.timezone.now", return_value=scheduled_at + timedelta(minutes=1)):
            active = self.get_public_active().json()["menu"]
        self.assertEqual(active["id"], menu["id"])
        self.assertEqual(Menu.objects.get(pk=menu["id"]).status, Menu.Status.PUBLISHED)

    def test_version_and_history_endpoints_are_admin_only(self):
        self.admin_login()
        menu = self.create_draft()
        self.client.logout()
        self.client.force_login(self.customer)
        self.assertEqual(self.client.get(reverse("menu-list")).status_code, 403)
        self.assertEqual(self.client.get(reverse("menu-versions", args=[menu["date"]])).status_code, 403)
        self.assertEqual(self.post_action(menu["id"], "request-authorization").status_code, 403)

    def test_versions_endpoint_returns_previous_versions(self):
        self.admin_login()
        original = self.create_draft()
        self.post_action(original["id"], "request-authorization")
        self.post_action(original["id"], "approve")
        self.client.patch(
            reverse("menu-detail", args=[original["id"]]),
            data=json.dumps({"title": "Versión dos"}), content_type="application/json",
        )
        versions = self.client.get(reverse("menu-versions", args=[original["date"]]))
        self.assertEqual(versions.status_code, 200)
        self.assertEqual([item["version"] for item in versions.json()], [2, 1])
        self.assertTrue(any(event["type"] == "Versión creada" for event in versions.json()[0]["history"]))

    def test_admin_api_requires_session_csrf_for_writes(self):
        client = Client(enforce_csrf_checks=True)
        client.force_login(self.admin)
        response = client.post(
            reverse("menu-list"), data=json.dumps(self.payload()), content_type="application/json",
        )
        self.assertEqual(response.status_code, 403)

    def test_removing_a_draft_with_history_preserves_an_auditable_retired_row(self):
        self.admin_login()
        menu = self.create_draft()
        response = self.client.delete(reverse("menu-detail", args=[menu["id"]]))
        self.assertEqual(response.status_code, 200, response.content)
        saved = Menu.objects.get(pk=menu["id"])
        self.assertEqual(saved.status, Menu.Status.RETIRED)
        self.assertTrue(saved.history.filter(event_type="Borrador creado").exists())
