from datetime import timedelta

from django.test import TestCase
from django.urls import reverse
from django.utils import timezone

from catalog.models import Category, Dish
from .models import Menu, MenuAuthorizationRequest, MenuHistory, MenuItem


class PublicMenuSecurityTests(TestCase):
    def setUp(self):
        category = Category.objects.create(name="Pruebas")
        self.dish = Dish.objects.create(name="Plato de prueba", price="100", category=category)
        self.menu = Menu.objects.create(date=timezone.localdate(), title="Menú público", status=Menu.Status.PUBLISHED, authorized=True)
        MenuItem.objects.create(menu=self.menu, dish=self.dish, name="Publicado", price="100")
        MenuHistory.objects.create(menu=self.menu, event_type="Interno", details={"secret": "private"})
        MenuAuthorizationRequest.objects.create(menu=self.menu, reason="Decisión interna")

    def test_public_response_excludes_internal_fields(self):
        response = self.client.get(reverse("menu-active")).json()["menu"]
        self.assertEqual(set(response), {"id", "menu_date_id", "date", "version", "title", "notes", "status", "authorized", "items"})
        self.assertNotIn("history", response)
        self.assertNotIn("authorization_requests", response)
        self.assertEqual(response["items"][0]["name"], "Publicado")

    def test_nonpublic_states_and_future_schedule_are_never_returned(self):
        for state in (Menu.Status.DRAFT, Menu.Status.PENDING, Menu.Status.REJECTED, Menu.Status.RETIRED, Menu.Status.SCHEDULED):
            self.menu.status = state
            self.menu.authorized = state == Menu.Status.SCHEDULED
            self.menu.scheduled_at = timezone.now() + timedelta(hours=1)
            self.menu.save()
            self.assertIsNone(self.client.get(reverse("menu-active")).json()["menu"])
            self.assertEqual(self.client.get(reverse("inventory-public-availability")).json()["balances"], [])
        self.menu.status = Menu.Status.PUBLISHED
        self.menu.save()
        self.assertIsNone(self.client.get(reverse("menu-active")).json()["menu"])
