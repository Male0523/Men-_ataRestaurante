import json
import os
import socket
import ssl
import subprocess
import sys
from datetime import datetime, timedelta
from io import StringIO
from types import SimpleNamespace
from unittest.mock import Mock, patch
from zoneinfo import ZoneInfo

from django.core.management import call_command
from django.db import DatabaseError
from django.http import Http404
from django.test import RequestFactory, TestCase, override_settings
from django.urls import reverse

from config.infrastructure_views import health, legacy_media
from menus.models import Menu, MenuHistory
from menus.services import activate_due_menus


class InfrastructureTests(TestCase):
    def test_health_is_minimal_and_checks_database(self):
        response = self.client.get(reverse('health'))
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.content, b'ok')
        self.assertIn('no-store', response['Cache-Control'])

    @override_settings(DJANGO_ENV='staging')
    def test_health_logs_only_safe_connection_failure_metadata(self):
        class DriverFailure(Exception):
            sqlstate = '08006'

        error = DatabaseError('password=must-not-be-logged')
        error.__cause__ = DriverFailure('dsn=must-not-be-logged')
        request = RequestFactory().get('/health/')

        with patch('config.infrastructure_views.connection.ensure_connection', side_effect=error), \
             self.assertLogs('ata.http', level='ERROR') as captured:
            response = health(request)

        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.content, b'')
        event = json.loads(captured.output[0].split(':', 2)[2])
        self.assertEqual(event, {
            'phase': 'connection',
            'driver_exception': 'DriverFailure',
            'sqlstate': '08006',
            'category': 'other',
        })
        self.assertNotIn('must-not-be-logged', captured.output[0])

    @override_settings(DJANGO_ENV='staging')
    def test_health_query_failure_logs_validated_sqlstate_only(self):
        class DriverFailure(Exception):
            pgcode = '08006 unsafe-extra'

        error = DatabaseError('password=must-not-be-logged')
        error.__cause__ = DriverFailure('dsn=must-not-be-logged')
        cursor = Mock()
        cursor.__enter__ = Mock(return_value=cursor)
        cursor.__exit__ = Mock(return_value=False)
        cursor.execute.side_effect = error
        request = RequestFactory().get('/health/')

        with patch('config.infrastructure_views.connection.ensure_connection'), \
             patch('config.infrastructure_views.connection.cursor', return_value=cursor), \
             self.assertLogs('ata.http', level='ERROR') as captured:
            response = health(request)

        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.content, b'')
        event = json.loads(captured.output[0].split(':', 2)[2])
        self.assertEqual(event['phase'], 'query')
        self.assertEqual(event['driver_exception'], 'DriverFailure')
        self.assertIsNone(event['sqlstate'])
        self.assertEqual(event['category'], 'other')
        self.assertNotIn('must-not-be-logged', captured.output[0])

    @override_settings(DJANGO_ENV='staging')
    def test_health_classifies_connection_failure_categories(self):
        class AuthenticationFailure(Exception):
            sqlstate = '28P01'

        cases = (
            ('dns', socket.gaierror(socket.EAI_AGAIN, 'must-not-be-logged')),
            ('timeout', TimeoutError('must-not-be-logged')),
            ('refused', ConnectionRefusedError('must-not-be-logged')),
            ('tls', ssl.SSLError('must-not-be-logged')),
            ('authentication', AuthenticationFailure('must-not-be-logged')),
            ('other', RuntimeError('must-not-be-logged')),
        )
        request = RequestFactory().get('/health/')

        for expected_category, driver_error in cases:
            with self.subTest(category=expected_category):
                intermediate = RuntimeError('must-not-be-logged')
                intermediate.__cause__ = driver_error
                error = DatabaseError('password=must-not-be-logged')
                error.__cause__ = intermediate

                with patch(
                    'config.infrastructure_views.connection.ensure_connection',
                    side_effect=error,
                ), self.assertLogs('ata.http', level='ERROR') as captured:
                    response = health(request)

                self.assertEqual(response.status_code, 503)
                event = json.loads(captured.output[0].split(':', 2)[2])
                self.assertEqual(event['category'], expected_category)
                self.assertNotIn('must-not-be-logged', captured.output[0])

    @override_settings(DJANGO_ENV='staging')
    def test_health_category_walk_handles_circular_exception_references(self):
        first = RuntimeError('must-not-be-logged')
        second = RuntimeError('must-not-be-logged')
        first.__cause__ = second
        second.__context__ = first
        error = DatabaseError('password=must-not-be-logged')
        error.__cause__ = first
        request = RequestFactory().get('/health/')

        with patch(
            'config.infrastructure_views.connection.ensure_connection',
            side_effect=error,
        ), self.assertLogs('ata.http', level='ERROR') as captured:
            response = health(request)

        self.assertEqual(response.status_code, 503)
        event = json.loads(captured.output[0].split(':', 2)[2])
        self.assertEqual(event['category'], 'other')
        self.assertNotIn('must-not-be-logged', captured.output[0])

    @override_settings(DJANGO_ENV='staging')
    def test_health_category_walk_checks_context_without_cause(self):
        error = DatabaseError('password=must-not-be-logged')
        error.__context__ = socket.gaierror(socket.EAI_AGAIN, 'must-not-be-logged')
        request = RequestFactory().get('/health/')

        with patch(
            'config.infrastructure_views.connection.ensure_connection',
            side_effect=error,
        ), self.assertLogs('ata.http', level='ERROR') as captured:
            response = health(request)

        self.assertEqual(response.status_code, 503)
        event = json.loads(captured.output[0].split(':', 2)[2])
        self.assertEqual(event['category'], 'dns')
        self.assertNotIn('must-not-be-logged', captured.output[0])

    @override_settings(DJANGO_ENV='production')
    def test_health_does_not_emit_staging_diagnostics_in_production(self):
        error = DatabaseError('must-not-be-logged')
        request = RequestFactory().get('/health/')

        with patch('config.infrastructure_views.connection.ensure_connection', side_effect=error), \
             patch('config.infrastructure_views.logging.getLogger') as get_logger:
            response = health(request)

        self.assertEqual(response.status_code, 503)
        get_logger.assert_not_called()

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
