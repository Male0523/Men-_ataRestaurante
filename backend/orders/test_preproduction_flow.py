import json
from uuid import uuid4

from django.test import Client, TestCase
from django.urls import reverse
from django.utils import timezone

from accounts.models import User
from catalog.models import Category, Dish
from inventory.models import DailyInventory, InventoryMovement
from menus.models import Menu
from orders.models import Order


class PreproductionFlowTests(TestCase):
    def test_public_order_manual_reservation_delivery_and_report(self):
        admin = User.objects.create_user('flow-admin', email='flow@example.test', password='Valid-pass-123!', is_staff=True)
        category = Category.objects.create(name='Pruebas')
        dish = Dish.objects.create(name='Plato de prueba', price='25000', category=category)
        day = timezone.localdate().isoformat()
        staff = Client(enforce_csrf_checks=True)
        staff.force_login(admin)
        token = staff.get(reverse('csrf-token')).json()['csrfToken']

        def post(client, url, data, csrf):
            return client.post(url, json.dumps(data), content_type='application/json', HTTP_X_CSRFTOKEN=csrf)

        menu = post(staff, reverse('menu-list'), {'date': day, 'title': 'Menú de prueba',
                    'items': [{'dish_id': dish.pk, 'name': dish.name, 'price': '25000'}]}, token)
        self.assertEqual(menu.status_code, 201, menu.content)
        menu_id = menu.json()['id']
        self.assertEqual(post(staff, reverse('menu-request-authorization', args=[menu_id]), {}, token).status_code, 200)
        self.assertIsNone(Client().get(reverse('menu-active')).json()['menu'])
        self.assertEqual(post(staff, reverse('menu-approve', args=[menu_id]), {}, token).status_code, 200)
        prepared = post(staff, reverse('inventory-adjust'), {'date': day, 'dish_id': dish.pk, 'field': 'prepared',
                        'quantity': 10, 'reason': 'Preparación de prueba', 'operation_key': str(uuid4())}, token)
        self.assertEqual(prepared.status_code, 200, prepared.content)

        public = Client(enforce_csrf_checks=True)
        public_token = public.get(reverse('csrf-token')).json()['csrfToken']
        active = public.get(reverse('menu-active')).json()['menu']
        self.assertEqual(active['id'], menu_id)
        self.assertNotIn('history', active)
        payload = {'client_key': str(uuid4()), 'menu_id': menu_id, 'menu_version': 1,
                   'customer_name': 'Cliente ficticio', 'phone': '12025550100', 'delivery_address': 'Dirección de prueba',
                   'items': [{'dish_id': dish.pk, 'quantity': 2}]}
        created = post(public, reverse('order-list'), payload, public_token)
        self.assertEqual(created.status_code, 201, created.content)
        self.assertEqual(created.json()['total'], '50000.00')
        self.assertNotIn('customer_name', created.json())
        self.assertEqual(post(public, reverse('order-list'), payload, public_token).status_code, 200)
        order_id = created.json()['id']
        for status in (Order.Status.CONFIRMED, Order.Status.PREPARING, Order.Status.DELIVERED, Order.Status.DELIVERED):
            response = post(staff, reverse('order-transition', args=[order_id]), {'status': status}, token)
            self.assertEqual(response.status_code, 200, response.content)
        reservation = post(staff, reverse('inventory-reservation-create'), {'date': day, 'dish_id': dish.pk,
                           'quantity': 3, 'customer_reference': 'Reserva ficticia', 'client_key': str(uuid4())}, token)
        self.assertEqual(reservation.status_code, 201, reservation.content)
        action = post(staff, reverse('inventory-reservation-action', args=[reservation.json()['id'], 'complete']),
                      {'reason': 'Entrega de prueba', 'operation_key': str(uuid4())}, token)
        self.assertEqual(action.status_code, 200, action.content)
        report = staff.get(reverse('sales-report'), {'start': day, 'end': day}).json()
        self.assertEqual(report['delivered_count'], 2)
        self.assertEqual(report['revenue'], 125000)
        self.assertEqual(report['inventory']['sold'], 5)
        cancelled = post(staff, reverse('order-cancel-delivery', args=[order_id]), {'reason': 'Corrección de prueba'}, token)
        self.assertEqual(cancelled.status_code, 200, cancelled.content)
        report = staff.get(reverse('sales-report'), {'start': day, 'end': day}).json()
        self.assertEqual(report['revenue'], 75000)
        self.assertEqual(report['inventory']['sold'], 3)
        balance = DailyInventory.objects.get(dish=dish)
        self.assertEqual(balance.order_sold, 3)
        self.assertTrue(InventoryMovement.objects.filter(order_id=order_id, delta_sold=-2).exists())
