import os
import logging
import subprocess
import sys
from io import BytesIO
from types import SimpleNamespace
from unittest.mock import patch

from django.http import HttpResponse
from django.test import RequestFactory, SimpleTestCase, override_settings

from .request_audit import RequestAuditMiddleware, SanitizeDjangoLogFilter
from .staging_gate import StagingGateMiddleware
from .cloudinary_storage import StagingCloudinaryStorage
from .staging_storage import valid_dish_key
from .infrastructure_views import staging_media


class StagingSettingsTests(SimpleTestCase):
    def test_staging_requires_matching_isolated_resources(self):
        env = {
            **os.environ, 'PYTHON_DOTENV_DISABLED': '1', 'DJANGO_ENV': 'staging',
            'DEBUG': 'False', 'SECRET_KEY': 'test-only-' + 'abcdef0123456789' * 5,
            'ALLOWED_HOSTS': 'api.example.test', 'CSRF_TRUSTED_ORIGINS': 'https://app.example.test',
            'CORS_ALLOWED_ORIGINS': '', 'DB_SSLMODE': 'require', 'DB_NAME': 'isolated_test',
            'DB_USER': 'test', 'DB_PASSWORD': 'test-only', 'DB_HOST': 'db.example.test', 'DB_PORT': '5432',
            'STAGING_DB_NAME': 'isolated_test', 'STAGING_DB_HOST': 'db.example.test',
            'CLOUDINARY_CLOUD_NAME': 'test-staging-cloud', 'STAGING_CLOUDINARY_CLOUD_NAME': 'test-staging-cloud',
            'CLOUDINARY_API_KEY': 'test-only', 'CLOUDINARY_API_SECRET': 'test-only',
            'TRUST_PROXY_SSL_HEADER': 'True',
            'SECURE_SSL_REDIRECT': 'True', 'LOGIN_TRUSTED_PROXY_HOPS': '0',
            'STAGING_GATE_TOKEN': 'staging-test-only-' + 'abcdef0123456789' * 4,
        }
        command = [sys.executable, '-c', 'import config.settings']
        self.assertEqual(subprocess.run(command, env=env, capture_output=True).returncode, 0)
        for overrides in (
            {'STAGING_DB_NAME': 'different'},
            {'STAGING_CLOUDINARY_CLOUD_NAME': 'different'},
            {'CLOUDINARY_API_SECRET': ''},
            {'DB_NAME': 'ata_dev', 'STAGING_DB_NAME': 'ata_dev'},
            {'DB_HOST': '127.0.0.1', 'STAGING_DB_HOST': '127.0.0.1'},
            {'STAGING_GATE_TOKEN': ''},
        ):
            with self.subTest(overrides=overrides):
                self.assertNotEqual(subprocess.run(command, env={**env, **overrides}, capture_output=True).returncode, 0)

    def test_http_error_log_excludes_query_cookies_and_body(self):
        request = RequestFactory().post('/example/?token=private', {'password': 'private'}, HTTP_COOKIE='sessionid=private')
        request.resolver_match = SimpleNamespace(view_name='example')
        with self.assertLogs('ata.http', level='WARNING') as logs:
            response = RequestAuditMiddleware(lambda _: HttpResponse(status=403))(request)
        self.assertEqual(response.status_code, 403)
        self.assertIn('"status": 403', logs.output[0])
        self.assertNotIn('private', logs.output[0])
        record = logging.LogRecord('django.request', logging.ERROR, __file__, 1, 'private %s', ('private',), None)
        self.assertTrue(SanitizeDjangoLogFilter().filter(record))
        self.assertNotIn('private', record.getMessage())

    @override_settings(DJANGO_ENV='staging', STAGING_GATE_TOKEN='test-only-gate-token')
    def test_staging_gate_blocks_direct_access_and_allows_health(self):
        factory = RequestFactory()
        gate = StagingGateMiddleware(lambda _: HttpResponse(status=200))
        self.assertEqual(gate(factory.get('/api/orders/')).status_code, 404)
        self.assertEqual(gate(factory.get('/api/orders/', HTTP_X_ATA_STAGING_GATE='wrong')).status_code, 404)
        self.assertEqual(gate(factory.get('/api/orders/', HTTP_X_ATA_STAGING_GATE='test-only-gate-token')).status_code, 200)
        self.assertEqual(gate(factory.get('/health/')).status_code, 200)

    def test_private_staging_media_uses_stable_proxy_paths(self):
        storage = StagingCloudinaryStorage()
        self.assertEqual(storage.url('dishes/test image.png'), '/api/__staging_media/dishes/test%20image.png')
        for key in ('../private.png', '/dishes/a.png', 'dishes/../private.png'):
            self.assertFalse(valid_dish_key(key))
        with patch('config.infrastructure_views.storages') as storages:
            storages.__getitem__.return_value.open.return_value = BytesIO(b'test-image')
            request = RequestFactory().get('/')
            request.user = SimpleNamespace(is_authenticated=True, is_active=True, is_staff=True,
                                           is_archived=False, must_change_password=False)
            response = staging_media(request, 'dishes/test.png')
            self.assertEqual(response['Content-Type'], 'image/png')
            self.assertEqual(b''.join(response.streaming_content), b'test-image')
            response.close()
