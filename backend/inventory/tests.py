import json
from decimal import Decimal
from threading import Barrier, Thread
from datetime import timedelta
from uuid import uuid4

from django.db import close_old_connections, connections
from django.test import Client, TestCase, TransactionTestCase
from django.urls import reverse
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from accounts.models import User
from catalog.models import Category, Dish
from menus.models import Menu, MenuItem
from orders.models import Order, OrderItem
from orders.services import cancel_delivered_order, transition_order
from .models import DailyInventory, InventoryDay, InventoryMovement, ManualReservation, OrderReservation
from .services import adjust_balance, balance_data, cancel_manual_reservation, complete_manual_reservation, ensure_inventory_day, record_manual_sale, reserve_manually


class InventoryIntegrationTests(TestCase):
    def setUp(self):
        self.today = timezone.localdate()
        self.category = Category.objects.create(name="Platos")
        self.dish = Dish.objects.create(name="Risotto", description="Descripción", price="24000.00", category=self.category)
        self.menu = Menu.objects.create(
            date=self.today, version=1, title="Menú de hoy", status=Menu.Status.PUBLISHED,
            authorized=True, authorized_at=timezone.now(), published_at=timezone.now(),
        )
        self.menu_item = MenuItem.objects.create(
            menu=self.menu, dish=self.dish, position=0, name="Risotto publicado",
            description="Snapshot", price="26000.00", is_active=True, menu_available=True,
        )
        self.admin = User.objects.create_user("inventory-admin", email="inventory-admin@ata.test", password="Valid-pass-123!", is_staff=True)
        self.customer = User.objects.create_user("inventory-customer", email="inventory-customer@ata.test", password="Valid-pass-123!")

    def actor(self):
        return self.admin

    def set_prepared(self, quantity=10, day=None, dish=None):
        return adjust_balance(day or self.today, (dish or self.dish).pk, "prepared", quantity, "Preparación de jornada", self.actor(), uuid4())

    def make_order(self, quantity=2, client_key=None):
        order = Order.objects.create(
            client_key=client_key or uuid4(), menu=self.menu, menu_version=self.menu.version,
            menu_date=self.today, customer_name="Cliente de ejemplo", phone="12025550100", delivery_address="Calle 1",
        )
        OrderItem.objects.create(
            order=order, menu_item=self.menu_item, dish=self.dish, dish_id_snapshot=self.dish.pk,
            name=self.menu_item.name, description=self.menu_item.description, image="",
            quantity=quantity, unit_price=self.menu_item.price,
            subtotal=Decimal("26000.00") * quantity,
        )
        return order

    def balance(self):
        day = InventoryDay.objects.get(date=self.today)
        row = DailyInventory.objects.get(day=day, dish=self.dish)
        return balance_data(row)

    def test_inventory_day_uses_authorized_menu_and_separate_dates(self):
        day = ensure_inventory_day(self.today)
        self.assertEqual(day.menu_id, self.menu.pk)
        self.assertEqual(day.balances.get(dish=self.dish).prepared, 0)
        tomorrow = self.today + timedelta(days=1)
        future_menu = Menu.objects.create(
            date=tomorrow, version=1, title="Mañana", status=Menu.Status.SCHEDULED,
            authorized=True, scheduled_at=timezone.now() + timedelta(days=1),
        )
        MenuItem.objects.create(menu=future_menu, dish=self.dish, name="Risotto mañana", price="28000.00")
        adjust_balance(tomorrow, self.dish.pk, "prepared", 4, "Preparación futura", self.actor(), uuid4())
        self.assertEqual(DailyInventory.objects.get(day__date=self.today, dish=self.dish).prepared, 0)
        self.assertEqual(DailyInventory.objects.get(day__date=tomorrow, dish=self.dish).prepared, 4)

    def test_prepared_and_available_adjustments_are_traced_and_reconcile(self):
        self.set_prepared(10)
        adjust_balance(self.today, self.dish.pk, "available", 7, "Ajuste de disponibilidad", self.actor(), uuid4())
        state = self.balance()
        self.assertEqual(state["prepared"], 7)
        self.assertEqual(state["available"], 7)
        self.assertEqual(state["prepared"], state["available"] + state["reserved"] + state["sold"] + state["waste"])
        self.assertEqual(InventoryMovement.objects.filter(day__date=self.today).count(), 2)

    def test_prepared_cannot_be_reduced_below_reserved_sold_or_waste(self):
        self.set_prepared(6)
        adjust_balance(self.today, self.dish.pk, "sold", 2, "Venta directa", self.actor(), uuid4())
        with self.assertRaises(ValidationError):
            adjust_balance(self.today, self.dish.pk, "prepared", 1, "Corrección", self.actor(), uuid4())
        self.assertEqual(self.balance()["prepared"], 6)

    def test_manual_reservation_before_preparation_is_allocated_when_prepared(self):
        reservation = reserve_manually(self.today, self.dish.pk, "Cliente habitual", 3, "Reserva previa", uuid4(), self.actor())
        self.assertEqual(reservation.allocated_quantity, 0)
        self.assertEqual(self.balance()["pending_manual"], 3)
        self.set_prepared(5)
        state = self.balance()
        reservation.refresh_from_db()
        self.assertEqual(reservation.allocated_quantity, 3)
        self.assertEqual(state["reserved"], 3)
        self.assertEqual(state["available"], 2)
        self.assertEqual(state["prepared"], state["available"] + state["reserved"] + state["sold"] + state["waste"])

    def test_manual_reservation_cancel_releases_portions_and_preserves_history(self):
        self.set_prepared(5)
        reservation = reserve_manually(self.today, self.dish.pk, "Cliente habitual", 3, "Reserva", uuid4(), self.actor())
        cancelled = cancel_manual_reservation(reservation.pk, self.actor(), "Cliente cambió de plan", uuid4())
        self.assertEqual(cancelled.status, ManualReservation.Status.CANCELLED)
        self.assertEqual(self.balance()["available"], 5)
        self.assertEqual(InventoryMovement.objects.filter(manual_reservation=reservation).count(), 2)

    def test_manual_reservation_completion_moves_reserved_to_sold_once(self):
        self.set_prepared(5)
        reservation = reserve_manually(self.today, self.dish.pk, "Cliente habitual", 2, "Reserva", uuid4(), self.actor())
        complete_manual_reservation(reservation.pk, self.actor(), "Pedido entregado al cliente", uuid4())
        count = InventoryMovement.objects.filter(manual_reservation=reservation).count()
        complete_manual_reservation(reservation.pk, self.actor(), "Reintento", uuid4())
        state = self.balance()
        self.assertEqual(state["reserved"], 0)
        self.assertEqual(state["sold"], 2)
        self.assertEqual(state["available"], 3)
        self.assertEqual(InventoryMovement.objects.filter(manual_reservation=reservation).count(), count)
        reservation.refresh_from_db()
        order = reservation.order
        self.assertEqual(order.origin, Order.Origin.MANUAL)
        self.assertEqual(order.status, Order.Status.DELIVERED)
        self.assertEqual(order.total, Decimal("52000.00"))
        self.assertEqual(order.items.get().name, self.menu_item.name)
        self.assertEqual(order.items.get().quantity, 2)
        self.assertEqual(InventoryMovement.objects.filter(order=order, movement_type=InventoryMovement.Type.SALE).count(), 1)

    def test_manual_reservation_cancel_does_not_create_order_or_revenue(self):
        self.set_prepared(5)
        reservation = reserve_manually(self.today, self.dish.pk, "Cliente habitual", 2, "Reserva", uuid4(), self.actor())
        cancel_manual_reservation(reservation.pk, self.actor(), "Cliente canceló", uuid4())
        self.assertFalse(Order.objects.filter(manual_reservation=reservation).exists())

    def test_direct_manual_sale_creates_one_delivered_order_and_one_movement(self):
        self.set_prepared(5)
        key = uuid4()
        first = record_manual_sale(self.today, self.dish.pk, 2, "Mostrador 4", "Venta directa", key, self.actor())
        replay = record_manual_sale(self.today, self.dish.pk, 2, "Mostrador 4", "Venta directa", key, self.actor())
        self.assertEqual(first.pk, replay.pk)
        self.assertEqual(first.origin, Order.Origin.MANUAL)
        self.assertEqual(first.status, Order.Status.DELIVERED)
        self.assertEqual(first.customer_reference, "Mostrador 4")
        self.assertEqual(first.total, Decimal("52000.00"))
        self.assertEqual(self.balance()["sold"], 2)
        self.assertEqual(Order.objects.filter(client_key=key).count(), 1)
        self.assertEqual(InventoryMovement.objects.filter(order=first, movement_type=InventoryMovement.Type.SALE).count(), 1)

    def test_manual_sale_rejects_overdraw_and_delivered_correction_reverses_once(self):
        self.set_prepared(2)
        with self.assertRaises(ValidationError):
            record_manual_sale(self.today, self.dish.pk, 3, "", "Venta excesiva", uuid4(), self.actor())
        order = record_manual_sale(self.today, self.dish.pk, 2, "", "Venta de mostrador", uuid4(), self.actor())
        from orders.services import cancel_delivered_order
        cancel_delivered_order(order.pk, self.actor(), "Corrección de venta")
        cancel_delivered_order(order.pk, self.actor(), "Reintento")
        self.assertEqual(self.balance()["sold"], 0)
        self.assertEqual(self.balance()["available"], 2)
        self.assertEqual(InventoryMovement.objects.filter(order=order, movement_type=InventoryMovement.Type.CORRECTION).count(), 1)

    def test_confirm_preparation_and_delivery_integrate_order_reservation_and_sale_once(self):
        self.set_prepared(8)
        order = self.make_order(3)
        self.assertEqual(self.balance()["reserved"], 0)
        transition_order(order.pk, Order.Status.CONFIRMED, self.actor())
        state = self.balance()
        self.assertEqual((state["reserved"], state["available"], state["sold"]), (3, 5, 0))
        transition_order(order.pk, Order.Status.PREPARING, self.actor())
        self.assertEqual(self.balance()["reserved"], 3)
        transition_order(order.pk, Order.Status.DELIVERED, self.actor())
        count = InventoryMovement.objects.filter(order=order, movement_type=InventoryMovement.Type.SALE).count()
        transition_order(order.pk, Order.Status.DELIVERED, self.actor())
        state = self.balance()
        self.assertEqual((state["reserved"], state["available"], state["sold"]), (0, 5, 3))
        self.assertEqual(count, 1)
        self.assertEqual(InventoryMovement.objects.filter(order=order, movement_type=InventoryMovement.Type.SALE).count(), 1)

    def test_order_cancellation_releases_reservation_and_delivery_correction_reverses_sale(self):
        self.set_prepared(8)
        active = self.make_order(3)
        transition_order(active.pk, Order.Status.CONFIRMED, self.actor())
        transition_order(active.pk, Order.Status.CANCELLED, self.actor(), "Cliente canceló")
        self.assertEqual(self.balance()["available"], 8)
        self.assertEqual(self.balance()["reserved"], 0)
        delivered = self.make_order(2)
        transition_order(delivered.pk, Order.Status.CONFIRMED, self.actor())
        transition_order(delivered.pk, Order.Status.DELIVERED, self.actor())
        cancel_delivered_order(delivered.pk, self.actor(), "Cliente no recibió el pedido")
        count = InventoryMovement.objects.filter(order=delivered, movement_type=InventoryMovement.Type.CORRECTION).count()
        state = self.balance()
        self.assertEqual((state["available"], state["sold"]), (8, 0))
        self.assertEqual(count, 1)

    def test_competing_orders_cannot_overbook_and_failed_confirmation_rolls_back(self):
        self.set_prepared(5)
        first, second = self.make_order(4), self.make_order(4)
        transition_order(first.pk, Order.Status.CONFIRMED, self.actor())
        with self.assertRaises(ValidationError):
            transition_order(second.pk, Order.Status.CONFIRMED, self.actor())
        second.refresh_from_db()
        self.assertEqual(second.status, Order.Status.PENDING)
        self.assertEqual(self.balance()["reserved"], 4)
        self.assertEqual(self.balance()["available"], 1)

    def test_editing_confirmed_order_reconciles_only_changed_reservations(self):
        self.set_prepared(8)
        order = self.make_order(2)
        transition_order(order.pk, Order.Status.CONFIRMED, self.actor())
        order.items.all().delete()
        OrderItem.objects.create(order=order, menu_item=self.menu_item, dish=self.dish,
            dish_id_snapshot=self.dish.pk, name=self.menu_item.name, quantity=4,
            unit_price=Decimal("26000.00"), subtotal=Decimal("26000.00") * 4)
        from orders.services import edit_order
        edit_order(order.pk, {"items": [{"dish_id": self.dish.pk, "quantity": 4}]}, self.actor())
        self.assertEqual(self.balance()["reserved"], 4)
        self.assertEqual(self.balance()["available"], 4)

    def test_waste_and_manual_sale_are_validated_and_reconciled(self):
        self.set_prepared(8)
        adjust_balance(self.today, self.dish.pk, "sold", 2, "Venta directa", self.actor(), uuid4())
        adjust_balance(self.today, self.dish.pk, "waste", 1, "Plato dañado", self.actor(), uuid4())
        state = self.balance()
        self.assertEqual(state["available"], 5)
        self.assertEqual(state["prepared"], state["available"] + state["reserved"] + state["sold"] + state["waste"])
        with self.assertRaises(ValidationError):
            adjust_balance(self.today, self.dish.pk, "waste", 7, "Demasiada merma", self.actor(), uuid4())

    def test_adjustment_idempotency_prevents_duplicate_movements(self):
        key = uuid4()
        self.set_prepared(5)
        adjust_balance(self.today, self.dish.pk, "prepared", 7, "Corrección", self.actor(), key)
        adjust_balance(self.today, self.dish.pk, "prepared", 7, "Corrección", self.actor(), key)
        self.assertEqual(self.balance()["prepared"], 7)
        self.assertEqual(InventoryMovement.objects.filter(operation_key=key).count(), 1)

    def test_inventory_api_requires_staff_and_csrf_and_returns_server_balances(self):
        day = ensure_inventory_day(self.today)
        balance = day.balances.get(dish=self.dish)
        self.set_prepared(4)
        url = reverse("inventory-daily")
        self.assertEqual(self.client.get(url, {"date": self.today.isoformat()}).status_code, 403)
        self.client.force_login(self.customer)
        self.assertEqual(self.client.get(url, {"date": self.today.isoformat()}).status_code, 403)
        self.client.force_login(self.admin)
        response = self.client.get(url, {"date": self.today.isoformat()})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["balances"][0]["prepared"], 4)
        csrf_client = Client(enforce_csrf_checks=True)
        csrf_client.force_login(self.admin)
        blocked = csrf_client.post(reverse("inventory-adjust"), data=json.dumps({
            "date": self.today.isoformat(), "dish_id": self.dish.pk, "field": "prepared", "quantity": 5,
            "reason": "Corrección", "operation_key": str(uuid4()),
        }), content_type="application/json")
        self.assertEqual(blocked.status_code, 403)

    def test_staff_can_create_manual_reservation_through_api(self):
        self.set_prepared(4)
        self.client.force_login(self.admin)
        response = self.client.post(reverse("inventory-reservation-create"), data=json.dumps({
            "date": self.today.isoformat(), "dish_id": self.dish.pk,
            "client_key": str(uuid4()), "customer_reference": "Cliente habitual",
            "quantity": 2, "notes": "Entrega a mediodía",
        }), content_type="application/json")
        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(response.json()["allocated_quantity"], 2)
        self.assertEqual(self.balance()["reserved"], 2)

    def test_staff_manual_sale_api_creates_idempotent_order_and_reports_origin(self):
        self.set_prepared(5)
        payload = {
            "date": self.today.isoformat(), "dish_id": self.dish.pk, "quantity": 2,
            "customer_reference": "Caja 2", "reason": "Venta de mostrador", "client_key": str(uuid4()),
        }
        url = reverse("inventory-manual-sale")
        self.assertEqual(self.client.post(url, data=json.dumps(payload), content_type="application/json").status_code, 403)
        self.client.force_login(self.admin)
        response = self.client.post(url, data=json.dumps(payload), content_type="application/json")
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["origin"], Order.Origin.MANUAL)
        self.assertEqual(response.json()["status"], Order.Status.DELIVERED)
        repeated = self.client.post(url, data=json.dumps(payload), content_type="application/json")
        self.assertEqual(repeated.json()["id"], response.json()["id"])
        self.assertEqual(Order.objects.filter(origin=Order.Origin.MANUAL).count(), 1)
        self.assertEqual(self.balance()["sold"], 2)

    def test_public_availability_exposes_only_current_available_quantities(self):
        self.set_prepared(5)
        reserve_manually(self.today, self.dish.pk, "Private customer", 2, "Private note", uuid4(), self.actor())
        response = self.client.get(reverse("inventory-public-availability"), {"date": self.today.isoformat()})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["balances"], [{"dish_id": self.dish.pk, "available": 3}])
        self.assertNotIn("reservations", response.json())
        self.assertNotIn("movements", response.json())
        old = self.client.get(reverse("inventory-public-availability"), {"date": (self.today - timedelta(days=1)).isoformat()})
        self.assertEqual(old.json()["balances"], [])

    def test_admin_daily_endpoint_initializes_zero_balance_without_fake_movement(self):
        self.client.force_login(self.admin)
        response = self.client.get(reverse("inventory-daily"), {"date": self.today.isoformat()})
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["date"], self.today.isoformat())
        self.assertEqual(response.json()["menu"], {"id": self.menu.pk, "version": 1, "title": "Menú de hoy"})
        self.assertEqual(response.json()["balances"][0]["prepared"], 0)
        self.assertEqual(response.json()["balances"][0]["available"], 0)
        self.assertEqual(InventoryMovement.objects.count(), 0)

    def test_public_availability_without_inventory_returns_zero_without_creating_rows(self):
        response = self.client.get(reverse("inventory-public-availability"), {"date": self.today.isoformat()})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["balances"], [{"dish_id": self.dish.pk, "available": 0}])
        self.assertEqual(InventoryDay.objects.count(), 0)
        self.assertEqual(DailyInventory.objects.count(), 0)

    def test_public_availability_accounts_for_pending_order_commitments(self):
        self.set_prepared(5)
        self.make_order(quantity=2)
        response = self.client.get(reverse("inventory-public-availability"), {"date": self.today.isoformat()})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["balances"], [{"dish_id": self.dish.pk, "available": 3}])

    def test_unauthorized_dates_and_invalid_quantities_are_rejected(self):
        with self.assertRaises(ValidationError):
            ensure_inventory_day(self.today - timedelta(days=1))
        with self.assertRaises(ValidationError):
            adjust_balance(self.today, self.dish.pk, "prepared", -1, "No válido", self.actor(), uuid4())
        with self.assertRaises(ValidationError):
            reserve_manually(self.today, self.dish.pk, "A", 0, "", uuid4(), self.actor())


class InventoryConcurrencyTests(TransactionTestCase):
    reset_sequences = True

    def test_two_simultaneous_confirmations_cannot_reserve_the_same_portions(self):
        today = timezone.localdate()
        category = Category.objects.create(name="Concurrencia")
        dish = Dish.objects.create(name="Plato", price="10000.00", category=category)
        menu = Menu.objects.create(date=today, version=1, title="Menú", status=Menu.Status.PUBLISHED,
                                   authorized=True, authorized_at=timezone.now(), published_at=timezone.now())
        menu_item = MenuItem.objects.create(menu=menu, dish=dish, name="Plato", price="10000.00")
        day = InventoryDay.objects.create(date=today, menu=menu, menu_version=1)
        DailyInventory.objects.create(day=day, dish=dish, dish_id_snapshot=dish.pk, dish_name=dish.name, prepared=5)
        staff = User.objects.create_user("concurrency-admin", email="concurrency@ata.test", password="Valid-pass-123!", is_staff=True)
        orders = []
        for _ in range(2):
            order = Order.objects.create(client_key=uuid4(), menu=menu, menu_version=1, menu_date=today,
                customer_name="Cliente de ejemplo", phone="12025550100", delivery_address="Calle 1")
            OrderItem.objects.create(order=order, menu_item=menu_item, dish=dish, dish_id_snapshot=dish.pk,
                name=dish.name, quantity=4, unit_price=Decimal("10000.00"), subtotal=Decimal("40000.00"))
            orders.append(order.pk)
        barrier = Barrier(2)
        outcomes = []

        def confirm(order_id):
            close_old_connections()
            try:
                barrier.wait(timeout=5)
                transition_order(order_id, Order.Status.CONFIRMED, staff)
                outcomes.append("confirmed")
            except ValidationError:
                outcomes.append("rejected")
            finally:
                connections.close_all()

        threads = [Thread(target=confirm, args=(order_id,)) for order_id in orders]
        for thread in threads: thread.start()
        for thread in threads: thread.join(timeout=15)
        self.assertTrue(all(not thread.is_alive() for thread in threads))
        self.assertCountEqual(outcomes, ["confirmed", "rejected"])
        self.assertEqual(OrderReservation.objects.filter(status=OrderReservation.Status.RESERVED).count(), 1)
        balance = DailyInventory.objects.get(day=day, dish=dish)
        self.assertEqual(balance_data(balance)["reserved"], 4)
        self.assertEqual(balance_data(balance)["available"], 1)
