import os
import subprocess
import sys
from datetime import datetime, timedelta
from io import StringIO
from types import SimpleNamespace
from unittest.mock import patch
from zoneinfo import ZoneInfo

from django.core.management import call_command
from django.http import Http404
from django.test import RequestFactory, TestCase, override_settings
from django.urls import reverse

from config.infrastructure_views import legacy_media
from menus.models import Menu, MenuHistory
from menus.services import activate_due_menus


class InfrastructureTests(TestCase):
    def test_health_is_minimal_and_checks_database(self):
        response = self.client.get(reverse('health'))
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.content, b'ok')
        self.assertIn('no-store', response['Cache-Control'])

    def test_legacy_media_only_redirects_dish_keys(self):
        request = RequestFactory().get('/media/dishes/a.jpg')
        request.user = SimpleNamespace(is_authenticated=True, is_active=True, is_staff=True,
                                       is_archived=False, must_change_password=False)
        with patch('config.infrastructure_views.storages') as storage:
            storage.__getitem__.return_value.url.return_value = 'https://bucket.example/dishes/a.jpg'
            self.assertEqual(legacy_media(request, 'dishes/a.jpg')['Location'], 'https://bucket.example/dishes/a.jpg')
            for path in ('../secret', 'dishes/../secret', 'other/a.jpg', 'dishes\\secret'):
                with self.assertRaises(Http404):
                    legacy_media(request, path)

    def test_storage_switches_only_in_production(self):
        from django.conf import settings
        self.assertEqual(settings.STORAGES['default']['BACKEND'], 'django.core.files.storage.FileSystemStorage')
        env = {**os.environ, 'PYTHON_DOTENV_DISABLED': '1', 'DJANGO_ENV': 'production', 'DEBUG': 'False',
               'SECRET_KEY': 'test-only-' + 'abcdef0123456789' * 4, 'ALLOWED_HOSTS': 'api.example.test',
               'CSRF_TRUSTED_ORIGINS': 'https://app.example.test', 'CORS_ALLOWED_ORIGINS': '',
               'TRUST_PROXY_SSL_HEADER': 'True', 'SECURE_SSL_REDIRECT': 'True',
               'SESSION_COOKIE_SECURE': 'True', 'CSRF_COOKIE_SECURE': 'True', 'DB_NAME': 'test',
               'DB_USER': 'test', 'DB_PASSWORD': 'test', 'DB_HOST': 'localhost', 'DB_PORT': '5432',
               'AWS_STORAGE_BUCKET_NAME': 'test-bucket', 'AWS_S3_REGION_NAME': 'test-region',
               'AWS_ACCESS_KEY_ID': 'test-only', 'AWS_SECRET_ACCESS_KEY': 'test-only'}
        command = [sys.executable, '-c', "from config.settings import STORAGES; assert STORAGES['default']['BACKEND'] == 'storages.backends.s3.S3Storage'"]
        self.assertEqual(subprocess.run(command, env=env, capture_output=True).returncode, 0)
        env['AWS_STORAGE_BUCKET_NAME'] = ''
        self.assertNotEqual(subprocess.run(command, env=env, capture_output=True).returncode, 0)

    def test_scheduled_command_is_idempotent_and_respects_bogota_time(self):
        now = datetime(2026, 12, 20, 12, 0, tzinfo=ZoneInfo('America/Bogota'))
        due = Menu.objects.create(date=now.date(), title='Vencido', status=Menu.Status.SCHEDULED,
                                  authorized=True, scheduled_at=now - timedelta(minutes=1))
        future = Menu.objects.create(date=now.date(), version=2, title='Futuro', status=Menu.Status.SCHEDULED,
                                     authorized=True, scheduled_at=now + timedelta(minutes=1))
        with patch('menus.services.timezone.now', return_value=now):
            output = StringIO()
            call_command('activate_scheduled_menus', stdout=output)
            self.assertIn('1', output.getvalue())
            self.assertEqual(activate_due_menus(now), 0)
        due.refresh_from_db()
        future.refresh_from_db()
        self.assertEqual(due.status, Menu.Status.PUBLISHED)
        self.assertEqual(future.status, Menu.Status.SCHEDULED)
        self.assertEqual(MenuHistory.objects.filter(menu=due, event_type='Menú programado activado').count(), 1)
