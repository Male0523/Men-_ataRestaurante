import json
from decimal import Decimal
from uuid import uuid4

from django.test import Client, TestCase
from django.urls import reverse
from django.utils import timezone

from accounts.models import User
from catalog.models import Category, Dish
from menus.models import Menu, MenuItem
from inventory.models import DailyInventory, InventoryDay
from .models import Order, OrderHistory, OrderItem


class OrderApiTests(TestCase):
    def setUp(self):
        self.category = Category.objects.create(name="Almuerzos")
        self.dish = Dish.objects.create(
            name="Risotto del catálogo", description="Descripción del catálogo",
            price="23000.00", category=self.category,
        )
        self.menu = Menu.objects.create(
            date=timezone.localdate(), version=1, title="Menú publicado",
            status=Menu.Status.PUBLISHED, authorized=True,
            authorized_at=timezone.now(), published_at=timezone.now(),
        )
        self.menu_item = MenuItem.objects.create(
            menu=self.menu, dish=self.dish, position=0, name="Risotto snapshot",
            description="Descripción publicada", price="26000.00", image="/media/risotto-old.jpg",
            is_active=True, menu_available=True,
        )
        inventory_day = InventoryDay.objects.create(date=timezone.localdate(), menu=self.menu, menu_version=self.menu.version)
        DailyInventory.objects.create(day=inventory_day, dish=self.dish, dish_id_snapshot=self.dish.pk,
                                      dish_name=self.menu_item.name, prepared=100)
        self.admin = User.objects.create_user(
            "order-admin", email="order-admin@ata.test", password="Valid-pass-123!", is_staff=True,
        )
        self.customer = User.objects.create_user(
            "order-customer", email="order-customer@ata.test", password="Valid-pass-123!",
        )

    def payload(self, **overrides):
        data = {
            "client_key": str(uuid4()), "menu_id": self.menu.pk, "menu_version": self.menu.version,
            "customer_name": "Cliente de ejemplo", "phone": "12025550100",
            "delivery_address": "Calle 8 # 2-10", "notes": "Timbre azul",
            "total": "1", "items": [{"dish_id": self.dish.pk, "quantity": 2, "price": "1"}],
        }
        data.update(overrides)
        return data

    def create_order(self, payload=None):
        return self.client.post(
            reverse("order-list"), data=json.dumps(payload or self.payload()),
            content_type="application/json",
        )

    def login_admin(self):
        self.client.force_login(self.admin)

    def test_public_customer_can_create_order_without_login_and_server_calculates_total(self):
        response = self.create_order()
        self.assertEqual(response.status_code, 201, response.content)
        order = Order.objects.get(pk=response.json()["id"])
        self.assertEqual(order.status, Order.Status.PENDING)
        self.assertEqual(order.total, Decimal("52000.00"))
        self.assertEqual(order.items.get().unit_price, Decimal("26000.00"))
        self.assertEqual(response.json()["items"][0]["name"], "Risotto snapshot")
        self.assertEqual(response.json()["items"][0]["unit_price"], "26000.00")
        self.assertTrue(OrderHistory.objects.filter(order=order, event_type="Pedido creado").exists())

    def test_public_order_requires_csrf_even_without_a_session(self):
        client = Client(enforce_csrf_checks=True)
        response = client.post(reverse("order-list"), self.payload(), content_type="application/json")
        self.assertEqual(response.status_code, 403)
        self.assertFalse(Order.objects.exists())

    def test_public_order_checks_stock_and_counts_existing_pending_orders(self):
        DailyInventory.objects.filter(day__date=self.menu.date, dish=self.dish).update(prepared=3)
        first = self.create_order(self.payload(items=[{"dish_id": self.dish.pk, "quantity": 2}]))
        self.assertEqual(first.status_code, 201, first.content)
        second = self.create_order(self.payload(client_key=str(uuid4()), items=[{"dish_id": self.dish.pk, "quantity": 2}]))
        self.assertEqual(second.status_code, 400)
        self.assertIn("No hay suficientes porciones", str(second.json()))
        self.assertEqual(Order.objects.count(), 1)

    def test_public_order_rejects_uninitialized_inventory_without_creating_order(self):
        DailyInventory.objects.filter(day__date=self.menu.date, dish=self.dish).delete()
        response = self.create_order()
        self.assertEqual(response.status_code, 400)
        self.assertIn("inicializada", str(response.json()))
        self.assertEqual(Order.objects.count(), 0)

    def test_public_creation_rejects_empty_duplicate_invalid_quantity_and_unpublished_menu(self):
        self.assertEqual(self.create_order(self.payload(items=[])).status_code, 400)
        duplicate = self.payload(items=[
            {"dish_id": self.dish.pk, "quantity": 1}, {"dish_id": self.dish.pk, "quantity": 1},
        ])
        self.assertEqual(self.create_order(duplicate).status_code, 400)
        self.assertEqual(self.create_order(self.payload(items=[{"dish_id": self.dish.pk, "quantity": 0}])).status_code, 400)
        self.menu.status = Menu.Status.PENDING
        self.menu.authorized = False
        self.menu.save()
        self.assertEqual(self.create_order().status_code, 400)

    def test_same_client_key_returns_original_order_without_duplicate(self):
        payload = self.payload()
        first = self.create_order(payload)
        second = self.create_order(payload)
        self.assertEqual(first.status_code, 201)
        self.assertEqual(second.status_code, 200)
        self.assertEqual(first.json()["id"], second.json()["id"])
        self.assertEqual(Order.objects.count(), 1)
        self.assertEqual(OrderItem.objects.count(), 1)

    def test_public_receipt_and_replay_do_not_expose_private_data(self):
        payload = self.payload()
        first = self.create_order(payload)
        self.assertEqual(first.status_code, 201)
        self.assertEqual(set(first.json()), {"id", "menu_date", "total", "items"})
        self.assertEqual(set(first.json()["items"][0]), {"dish_id", "name", "quantity", "unit_price", "subtotal"})
        replay = self.create_order(payload)
        self.assertEqual(replay.json(), first.json())
        changed = self.create_order({**payload, "customer_name": "Otro cliente"})
        self.assertEqual(changed.status_code, 409)
        self.assertEqual(Order.objects.count(), 1)

    def test_catalog_or_menu_changes_do_not_rewrite_order_snapshots(self):
        response = self.create_order()
        self.assertEqual(response.status_code, 201)
        order = Order.objects.get(pk=response.json()["id"])
        self.dish.name = "Nuevo nombre de catálogo"
        self.dish.price = "40000.00"
        self.dish.save()
        self.menu_item.name = "Nuevo nombre de menú"
        self.menu_item.price = "45000.00"
        self.menu_item.save()
        line = order.items.get()
        self.assertEqual(line.name, "Risotto snapshot")
        self.assertEqual(line.unit_price, Decimal("26000.00"))
        self.assertEqual(line.subtotal, Decimal("52000.00"))

    def test_admin_can_list_filter_and_view_orders_but_customer_cannot(self):
        order = self.create_order().json()
        self.assertEqual(self.client.get(reverse("order-list")).status_code, 403)
        self.assertEqual(self.client.get(reverse("order-detail", args=[order["id"]])).status_code, 403)
        self.client.force_login(self.customer)
        self.assertEqual(self.client.get(reverse("order-list")).status_code, 403)
        self.login_admin()
        response = self.client.get(reverse("order-list"), {"status": Order.Status.PENDING})
        self.assertEqual(response.status_code, 200)
        self.assertEqual([item["id"] for item in response.json()], [order["id"]])
        self.assertEqual(self.client.get(reverse("order-detail", args=[order["id"]])).status_code, 200)

    def test_admin_state_transitions_are_valid_and_delivery_is_idempotent(self):
        order = self.create_order().json()
        self.login_admin()
        url = lambda: reverse("order-transition", args=[order["id"]])
        response = self.client.post(url(), data=json.dumps({"status": Order.Status.DELIVERED}), content_type="application/json")
        self.assertEqual(response.status_code, 400)
        for next_status in [Order.Status.CONFIRMED, Order.Status.PREPARING, Order.Status.DELIVERED]:
            response = self.client.post(url(), data=json.dumps({"status": next_status}), content_type="application/json")
            self.assertEqual(response.status_code, 200, response.content)
        order_row = Order.objects.get(pk=order["id"])
        self.assertEqual(order_row.status, Order.Status.DELIVERED)
        self.assertIsNotNone(order_row.delivered_at)
        history_count = order_row.history.count()
        repeated = self.client.post(url(), data=json.dumps({"status": Order.Status.DELIVERED}), content_type="application/json")
        self.assertEqual(repeated.status_code, 200)
        self.assertEqual(order_row.history.count(), history_count)
        self.assertEqual(order_row.items.count(), 1)

    def test_active_order_can_be_cancelled_but_delivered_order_requires_explicit_correction(self):
        first = self.create_order().json()
        second = self.create_order(self.payload(client_key=str(uuid4()))).json()
        self.login_admin()
        transition = lambda order_id: reverse("order-transition", args=[order_id])
        cancelled = self.client.post(transition(first["id"]), data=json.dumps({"status": Order.Status.CANCELLED}), content_type="application/json")
        self.assertEqual(cancelled.status_code, 200)
        self.assertEqual(cancelled.json()["status"], Order.Status.CANCELLED)
        self.client.post(transition(second["id"]), data=json.dumps({"status": Order.Status.CONFIRMED}), content_type="application/json")
        self.client.post(transition(second["id"]), data=json.dumps({"status": Order.Status.DELIVERED}), content_type="application/json")
        invalid = self.client.post(transition(second["id"]), data=json.dumps({"status": Order.Status.CANCELLED}), content_type="application/json")
        self.assertEqual(invalid.status_code, 400)
        url = reverse("order-cancel-delivery", args=[second["id"]])
        no_reason = self.client.post(url, data=json.dumps({"reason": ""}), content_type="application/json")
        self.assertEqual(no_reason.status_code, 400)
        cancelled_delivery = self.client.post(url, data=json.dumps({"reason": "Cliente no recibió el pedido"}), content_type="application/json")
        self.assertEqual(cancelled_delivery.status_code, 200)
        self.assertTrue(cancelled_delivery.json()["history"][-1]["details"]["exceptional_delivery_cancellation"])
        history_count = OrderHistory.objects.filter(order_id=second["id"]).count()
        repeated = self.client.post(url, data=json.dumps({"reason": "Reintento de red"}), content_type="application/json")
        self.assertEqual(repeated.status_code, 200)
        self.assertEqual(OrderHistory.objects.filter(order_id=second["id"]).count(), history_count)
        ordinary = self.create_order(self.payload(client_key=str(uuid4()))).json()
        self.client.post(transition(ordinary["id"]), data=json.dumps({"status": Order.Status.CANCELLED}), content_type="application/json")
        denied = self.client.post(reverse("order-cancel-delivery", args=[ordinary["id"]]), data=json.dumps({"reason": "No es una entrega"}), content_type="application/json")
        self.assertEqual(denied.status_code, 400)

    def test_admin_edit_recalculates_prices_and_delivered_order_cannot_be_edited(self):
        response = self.create_order()
        order_id = response.json()["id"]
        self.login_admin()
        url = reverse("order-detail", args=[order_id])
        edit = self.client.patch(url, data=json.dumps({
            "customer_name": "Cliente de ejemplo editado", "items": [{"dish_id": self.dish.pk, "quantity": 3, "price": "1"}],
        }), content_type="application/json")
        self.assertEqual(edit.status_code, 200, edit.content)
        self.assertEqual(edit.json()["total"], "78000.00")
        self.assertEqual(edit.json()["items"][0]["price"], "26000.00")
        self.client.post(reverse("order-transition", args=[order_id]), data=json.dumps({"status": Order.Status.CONFIRMED}), content_type="application/json")
        self.client.post(reverse("order-transition", args=[order_id]), data=json.dumps({"status": Order.Status.DELIVERED}), content_type="application/json")
        denied = self.client.patch(url, data=json.dumps({"customer_name": "Cambio"}), content_type="application/json")
        self.assertEqual(denied.status_code, 400)

    def test_admin_order_writes_require_csrf(self):
        order = self.create_order().json()
        client = Client(enforce_csrf_checks=True)
        client.force_login(self.admin)
        response = client.post(
            reverse("order-transition", args=[order["id"]]),
            data=json.dumps({"status": Order.Status.CONFIRMED}), content_type="application/json",
        )
        self.assertEqual(response.status_code, 403)
