from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from threading import Barrier
from zoneinfo import ZoneInfo

from django.db import close_old_connections, connections
from django.test import TransactionTestCase, skipUnlessDBFeature

from .models import Menu, MenuHistory
from .services import activate_due_menus


class ScheduledConcurrencyTests(TransactionTestCase):
    @skipUnlessDBFeature('has_select_for_update')
    def test_simultaneous_activation_publishes_once(self):
        now = datetime(2026, 12, 20, 12, tzinfo=ZoneInfo('America/Bogota'))
        due = Menu.objects.create(date=now.date(), title='Programado', status=Menu.Status.SCHEDULED,
                                  authorized=True, scheduled_at=now - timedelta(minutes=1))
        future = Menu.objects.create(date=now.date(), version=2, title='Futuro', status=Menu.Status.SCHEDULED,
                                     authorized=True, scheduled_at=now + timedelta(hours=1))
        retired = Menu.objects.create(date=now.date(), version=3, title='Retirado', status=Menu.Status.RETIRED)
        barrier = Barrier(2)

        def run():
            close_old_connections()
            try:
                barrier.wait(timeout=10)
                return activate_due_menus(now)
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(lambda _: run(), range(2)))
        self.assertEqual(sum(results), 1)
        self.assertEqual(MenuHistory.objects.filter(menu=due, event_type='Menú programado activado').count(), 1)
        for menu, status in ((due, Menu.Status.PUBLISHED), (future, Menu.Status.SCHEDULED), (retired, Menu.Status.RETIRED)):
            menu.refresh_from_db()
            self.assertEqual(menu.status, status)
