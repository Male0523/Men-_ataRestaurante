from io import BytesIO
from unittest.mock import patch
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, urlsplit

from cloudinary.exceptions import Error, NotFound
from cloudinary.utils import api_sign_request
from django.core.exceptions import SuspiciousFileOperation
from django.core.files.base import ContentFile
from django.test import SimpleTestCase, override_settings
from django.test import RequestFactory
from types import SimpleNamespace

from catalog.models import Category, Dish
from catalog.serializers import DishSerializer
from .cloudinary_storage import CloudinaryStorageUnavailable, StagingCloudinaryStorage, open_private_download
from .infrastructure_views import _read_staging_image


@override_settings(CLOUDINARY_CLOUD_NAME='test-cloud', CLOUDINARY_API_KEY='test-key',
                   CLOUDINARY_API_SECRET='test-only-secret')
class CloudinaryStorageTests(SimpleTestCase):
    def setUp(self):
        self.storage = StagingCloudinaryStorage()
        self.name = 'dishes/2026/12/test image.png'

    def test_urls_are_private_proxy_paths_and_keys_do_not_collide(self):
        self.assertEqual(self.storage.url(self.name), '/api/__staging_media/dishes/2026/12/test%20image.png')
        self.assertNotEqual(self.storage._public_id(self.name), self.storage._public_id(self.name.replace('.png', '.jpg')))
        for name in ('../private.png', '/dishes/a.png', 'dishes/../private.png', 'dishes\\a.png'):
            with self.assertRaises(SuspiciousFileOperation):
                self.storage.url(name)

    def test_catalog_returns_frontend_proxy_path_even_with_request_context(self):
        dish = Dish(id=1, name='Plato de prueba', price=10, image=self.name,
                    category=Category(id=1, name='Categoría de prueba'))
        request = RequestFactory().get('/api/dishes/', secure=True, HTTP_HOST='backend.example.test')
        request.user = SimpleNamespace(is_authenticated=True, is_active=True, is_staff=True,
                                       is_archived=False, must_change_password=False)
        with patch.object(Dish._meta.get_field('image'), 'storage', self.storage):
            data = DishSerializer(dish, context={'request': request}).data
        self.assertEqual(data['image'], '/api/__staging_media/dishes/2026/12/test%20image.png')

    @patch('config.cloudinary_storage.cloudinary.uploader.upload')
    def test_upload_is_authenticated_and_never_overwrites(self, upload):
        public_id = self.storage._public_id(self.name)
        upload.return_value = {'public_id': public_id}
        self.assertEqual(self.storage._save(self.name, ContentFile(b'image')), self.name)
        self.assertEqual(upload.call_args.kwargs['type'], 'authenticated')
        self.assertFalse(upload.call_args.kwargs['overwrite'])
        self.assertEqual(upload.call_args.kwargs['public_id'], public_id)
        upload.return_value = {'public_id': public_id, 'existing': True}
        with self.assertRaises(CloudinaryStorageUnavailable):
            self.storage._save(self.name, ContentFile(b'image'))
        upload.side_effect = Error('provider detail')
        with self.assertRaises(CloudinaryStorageUnavailable) as error:
            self.storage._save(self.name, ContentFile(b'image'))
        self.assertNotIn('provider detail', str(error.exception))

    @patch('config.cloudinary_storage.cloudinary.api.resource')
    def test_exists_distinguishes_missing_and_unavailable(self, resource):
        resource.side_effect = NotFound('missing')
        self.assertFalse(self.storage.exists(self.name))
        resource.side_effect = Error('unavailable')
        with self.assertRaises(CloudinaryStorageUnavailable):
            self.storage.exists(self.name)
        resource.side_effect = None
        self.assertTrue(self.storage.exists(self.name))

    @patch('config.cloudinary_storage.open_private_download')
    def test_read_signs_server_side_and_handles_provider_errors(self, opener):
        opener.return_value = BytesIO(b'image')
        with self.storage.open(self.name) as image:
            self.assertEqual(image.read(), b'image')
        url = opener.call_args.args[0]
        parts = urlsplit(url)
        self.assertEqual(parts.scheme, 'https')
        self.assertEqual(parts.hostname, 'api.cloudinary.com')
        self.assertTrue(parts.path.endswith('/image/download'))
        query = {key: values[0] for key, values in parse_qs(parts.query).items()}
        self.assertEqual(query['type'], 'authenticated')
        self.assertEqual(query['format'], 'png')
        self.assertIn('expires_at', query)
        signature = query.pop('signature')
        query.pop('api_key')
        self.assertEqual(signature, api_sign_request(query, 'test-only-secret'))
        query['expires_at'] = str(int(query['expires_at']) + 1000)
        self.assertNotEqual(signature, api_sign_request(query, 'test-only-secret'))
        self.assertNotIn('test-only-secret', url)
        opener.side_effect = HTTPError(url, 404, 'missing', {}, None)
        with self.assertRaises(FileNotFoundError):
            self.storage.open(self.name)
        opener.side_effect = URLError('provider detail')
        with self.assertRaises(CloudinaryStorageUnavailable):
            self.storage.open(self.name)

    @patch('config.cloudinary_storage.current_time', side_effect=[100, 161, 162])
    @patch('config.cloudinary_storage.open_private_download')
    def test_expired_download_retries_once_with_a_fresh_signature(self, opener, clock):
        opener.side_effect = [HTTPError('', 403, 'expired', {}, None), BytesIO(b'image')]
        with self.storage.open(self.name) as image:
            self.assertEqual(image.read(), b'image')
        urls = [call.args[0] for call in opener.call_args_list]
        self.assertEqual(len(urls), 2)
        self.assertNotEqual(urls[0], urls[1])
        self.assertEqual(parse_qs(urlsplit(urls[0]).query)['expires_at'], ['160'])
        self.assertEqual(parse_qs(urlsplit(urls[1]).query)['expires_at'], ['222'])

    @patch('config.cloudinary_storage.open_private_download')
    def test_invalid_signature_fails_without_disclosing_url(self, opener):
        opener.side_effect = HTTPError('https://private.example/signed', 401, 'invalid', {}, None)
        with self.assertNoLogs(level='WARNING'):
            with self.assertRaises(CloudinaryStorageUnavailable) as error:
                self.storage.open(self.name)
        self.assertNotIn('signed', str(error.exception))
        self.assertEqual(opener.call_count, 1)

    @patch('config.cloudinary_storage.current_time', side_effect=[100, 161, 162])
    @patch('config.cloudinary_storage.open_private_download')
    def test_two_expired_attempts_stop_without_disclosing_url(self, opener, clock):
        opener.side_effect = HTTPError('https://private.example/signed', 403, 'expired', {}, None)
        with self.assertNoLogs(level='WARNING'):
            with self.assertRaises(CloudinaryStorageUnavailable) as error:
                self.storage.open(self.name)
        self.assertEqual(opener.call_count, 2)
        self.assertNotIn('private.example', str(error.exception))
        self.assertNotIn('signed', str(error.exception))

    def test_download_rejects_untrusted_destinations(self):
        for url in ('http://api.cloudinary.com/image', 'https://api.cloudinary.com.example.test/image',
                    'https://api.cloudinary.com@example.test/image'):
            with self.assertRaises(ValueError):
                open_private_download(url)

    @patch('config.infrastructure_views.storages')
    def test_storage_failure_log_does_not_include_private_url(self, storages):
        storages.__getitem__.return_value.open.side_effect = OSError('https://private.example/signed')
        with self.assertLogs('ata.storage', level='ERROR') as logs:
            response = _read_staging_image(self.name)
        self.assertEqual(response.status_code, 503)
        self.assertNotIn('private.example', ' '.join(logs.output))
        self.assertNotIn('signed', ' '.join(logs.output))
