from datetime import date, datetime, time
from decimal import Decimal
from uuid import uuid4

from django.test import TestCase
from django.urls import reverse
from django.utils import timezone

from accounts.models import User
from catalog.models import Category, Dish
from menus.models import Menu, MenuItem
from inventory.models import DailyInventory, InventoryDay, ManualReservation, OrderReservation
from orders.models import Order, OrderItem


class SalesReportTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user("report-admin", password="Valid-pass-123!", is_staff=True)
        self.category = Category.objects.create(name="Reportes")
        self.dish = Dish.objects.create(name="Plato histórico", price="12000.00", category=self.category)
        self.menu = Menu.objects.create(
            date=date(2026, 12, 17), version=1, title="Snapshot histórico",
            status=Menu.Status.PUBLISHED, authorized=True,
        )
        self.menu_item = MenuItem.objects.create(
            menu=self.menu, dish=self.dish, name="Nombre capturado en pedido",
            price="12000.00", is_active=True, menu_available=True,
        )

    def _make_order(self, status, delivered_date=None, quantity=2, total="24000.00"):
        order = Order.objects.create(
            client_key=uuid4(), menu=self.menu, menu_version=1, menu_date=self.menu.date,
            customer_name="Cliente de ejemplo", phone="12025550100", delivery_address="Dirección de ejemplo",
            status=status, total=Decimal(total), delivered_at=(
                timezone.make_aware(datetime.combine(delivered_date, time(13))) if delivered_date else None
            ),
        )
        OrderItem.objects.create(
            order=order, menu_item=self.menu_item, dish=self.dish,
            dish_id_snapshot=self.dish.pk, name="Nombre histórico vendido",
            quantity=quantity, unit_price=Decimal("12000.00"),
            subtotal=Decimal("12000.00") * quantity,
        )
        return order

    def _get_report(self, start="2026-12-17", end="2026-12-17"):
        return self.client.get(reverse("sales-report"), {"start": start, "end": end})

    def test_only_currently_delivered_orders_create_revenue_and_portions(self):
        delivered = self._make_order(Order.Status.DELIVERED, date(2026, 12, 17), quantity=3, total="36000.00")
        for status in (Order.Status.PENDING, Order.Status.CONFIRMED, Order.Status.PREPARING, Order.Status.CANCELLED):
            self._make_order(status, date(2026, 12, 17), quantity=5, total="60000.00")
        response = self._get_report()
        self.assertEqual(response.status_code, 403)
        self.client.force_login(self.admin)
        response = self._get_report()
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data["delivered_count"], 1)
        self.assertEqual(data["revenue"], 36000)
        self.assertEqual(data["portions_sold"], 3)
        self.assertEqual(data["average_ticket"], 36000)
        self.assertEqual(data["products"][0]["name"], "Nombre histórico vendido")
        self.assertEqual(data["period_orders"][0]["id"], delivered.pk)
        self.assertNotIn("customer_name", data["period_orders"][0])
        self.assertNotIn("phone", data["period_orders"][0])

    def test_explicit_delivery_correction_is_excluded_after_cancellation(self):
        order = self._make_order(Order.Status.DELIVERED, date(2026, 12, 17))
        self.client.force_login(self.admin)
        self.assertEqual(self._get_report().json()["revenue"], 24000)
        order.status = Order.Status.CANCELLED
        order.cancelled_at = timezone.now()
        order.save(update_fields=["status", "cancelled_at"])
        self.assertEqual(self._get_report().json()["revenue"], 0)
        self.assertEqual(self._get_report().json()["portions_sold"], 0)

    def test_public_and_manual_delivered_orders_are_both_included(self):
        self._make_order(Order.Status.DELIVERED, date(2026, 12, 17), quantity=1, total="12000.00")
        manual = self._make_order(Order.Status.DELIVERED, date(2026, 12, 17), quantity=2, total="24000.00")
        manual.origin = Order.Origin.MANUAL
        manual.customer_reference = "Mostrador"
        manual.save(update_fields=["origin", "customer_reference"])
        self.client.force_login(self.admin)
        data = self._get_report().json()
        self.assertEqual(data["delivered_count"], 2)
        self.assertEqual(data["revenue"], 36000)
        self.assertEqual(data["portions_sold"], 3)
        self.assertCountEqual([row["origin"] for row in data["period_orders"]], [Order.Origin.PUBLIC, Order.Origin.MANUAL])

    def test_period_boundaries_and_empty_period(self):
        self.client.force_login(self.admin)
        self._make_order(Order.Status.DELIVERED, date(2026, 12, 17), quantity=1, total="12000.00")
        self._make_order(Order.Status.DELIVERED, date(2026, 12, 18), quantity=2, total="24000.00")
        self.assertEqual(self._get_report("2026-12-17", "2026-12-17").json()["delivered_count"], 1)
        self.assertEqual(self._get_report("2026-12-17", "2026-12-18").json()["delivered_count"], 2)
        empty = self._get_report("2026-12-19", "2026-12-20").json()
        self.assertEqual(empty["revenue"], 0)
        self.assertEqual(empty["average_ticket"], 0)
        self.assertEqual(empty["products"], [])
        self.assertEqual(len(empty["daily_sales"]), 2)

    def test_invalid_date_range_is_rejected(self):
        self.client.force_login(self.admin)
        self.assertEqual(self.client.get(reverse("sales-report"), {"start": "bad", "end": "2026-01-01"}).status_code, 400)
        self.assertEqual(self._get_report("2026-12-18", "2026-12-17").status_code, 400)

    def test_inventory_totals_are_returned_only_when_period_has_inventory(self):
        day = InventoryDay.objects.create(date=date(2026, 12, 17), menu=self.menu, menu_version=1)
        DailyInventory.objects.create(day=day, dish=self.dish, dish_id_snapshot=self.dish.pk,
                                      dish_name="Plato histórico", prepared=10, order_sold=2, waste=1)
        self.client.force_login(self.admin)
        response = self._get_report()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["inventory"], {
            "prepared": 10, "available": 7, "reserved": 0, "sold": 2, "waste": 1, "days_with_data": 1,
        })
        self.assertIsNone(self._get_report("2026-12-18", "2026-12-18").json()["inventory"])

    def test_dashboard_empty_and_staff_only(self):
        params = {"start": "2026-12-17", "end": "2026-12-17", "dashboard": "1"}
        url = reverse("sales-report")
        self.assertEqual(self.client.get(url, params).status_code, 403)
        self.client.force_login(self.admin)
        data = self.client.get(url, params).json()
        self.assertEqual(data["revenue"], 0)
        self.assertEqual(data["dashboard"]["received_count"], 0)
        self.assertEqual(data["dashboard"]["recent_orders"], [])
        self.assertEqual(len(data["dashboard"]["chart_sales"]), 7)
        self.assertIsNone(data["inventory"])

    def test_dashboard_matches_report_and_excludes_reversed_and_pending_revenue(self):
        day = date(2026, 12, 17)
        public = self._make_order(Order.Status.DELIVERED, day, quantity=1, total="12000.00")
        manual = self._make_order(Order.Status.DELIVERED, day, quantity=2, total="24000.00")
        manual.origin = Order.Origin.MANUAL
        manual.save(update_fields=["origin"])
        pending = self._make_order(Order.Status.PENDING, None)
        reversed_order = self._make_order(Order.Status.CANCELLED, day)
        received_at = timezone.make_aware(datetime.combine(day, time(10)))
        Order.objects.filter(pk__in=[public.pk, manual.pk, pending.pk, reversed_order.pk]).update(created_at=received_at)
        inventory_day = InventoryDay.objects.create(date=day, menu=self.menu, menu_version=1)
        DailyInventory.objects.create(day=inventory_day, dish=self.dish, dish_id_snapshot=self.dish.pk,
                                      dish_name=self.dish.name, prepared=10, order_sold=3)
        ManualReservation.objects.create(day=inventory_day, dish=self.dish, dish_name=self.dish.name,
                                         customer_reference="Privado", quantity=1, allocated_quantity=1)
        OrderReservation.objects.create(order=pending, day=inventory_day, dish=self.dish,
                                        dish_name=self.dish.name, quantity=2, status=OrderReservation.Status.RESERVED)
        self.client.force_login(self.admin)
        report = self._get_report().json()
        data = self.client.get(reverse("sales-report"), {"start": str(day), "end": str(day), "dashboard": "1"}).json()
        self.assertEqual(data["revenue"], report["revenue"])
        self.assertEqual(data["average_ticket"], 18000)
        self.assertEqual(data["portions_sold"], 3)
        self.assertEqual(data["dashboard"]["received_count"], 4)
        self.assertEqual(data["dashboard"]["status_counts"][Order.Status.CANCELLED], 1)
        self.assertEqual(data["dashboard"]["manual_reservations"], {"count": 1, "portions": 1})
        self.assertEqual(data["dashboard"]["order_reservations"], {"count": 1, "portions": 2})
        self.assertEqual(len(data["dashboard"]["recent_orders"]), 4)
        self.assertNotIn("customer_name", data["dashboard"]["recent_orders"][0])
        self.assertEqual(data["dashboard"]["chart_sales"][-1]["revenue"], report["revenue"])
        self.assertEqual(data["products"][0]["portions"], 3)
        self.assertEqual(data["inventory"]["available"], 4)
