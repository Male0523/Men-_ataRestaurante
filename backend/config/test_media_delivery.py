from io import BytesIO
from unittest.mock import patch

from django.test import SimpleTestCase

from .infrastructure_views import _read_staging_image
from .media_delivery import ImageCache, ImageLimits


class MediaDeliveryTests(SimpleTestCase):
    def test_peer_and_global_limits_refill_and_bound_peer_memory(self):
        now = [0]
        limits = ImageLimits(clock=lambda: now[0])
        self.assertTrue(all(limits.allow('one') for _ in range(120)))
        self.assertFalse(limits.allow('one'))
        now[0] = 1
        self.assertTrue(limits.allow('one'))
        self.assertTrue(all(limits.allow(str(n)) for n in range(209)))
        self.assertFalse(limits.allow('another'))
        now[0] = 2
        self.assertTrue(limits.allow('another'))
        for n in range(4200):
            now[0] += 1
            limits.allow(str(n))
        self.assertLessEqual(len(limits.peers), 4096)

    def test_cache_is_bounded_and_expires(self):
        now = [0]
        cache = ImageCache(clock=lambda: now[0], max_bytes=4, ttl=2)
        cache.put('a', b'abc')
        cache.put('b', b'de')
        self.assertIsNone(cache.get('a'))
        self.assertEqual(cache.get('b'), b'de')
        now[0] = 2
        self.assertIsNone(cache.get('b'))
        cache.put('large', b'12345')
        self.assertIsNone(cache.get('large'))

    @patch('config.infrastructure_views.storages')
    def test_only_public_content_is_cached_and_private_is_never_cached(self, storage):
        storage.__getitem__.return_value.open.side_effect = lambda *args: BytesIO(b'synthetic')
        for key in (('asset-test', 'dishes/cache-test.png'),) * 2:
            response = _read_staging_image('dishes/cache-test.png', cache_key=key)
            self.assertEqual(b''.join(response.streaming_content), b'synthetic')
            response.close()
        self.assertEqual(storage.__getitem__.return_value.open.call_count, 1)
        for _ in range(2):
            response = _read_staging_image('dishes/cache-test.png')
            self.assertEqual(b''.join(response.streaming_content), b'synthetic')
            response.close()
        self.assertEqual(storage.__getitem__.return_value.open.call_count, 3)

    @patch('config.infrastructure_views.storages')
    def test_large_content_streams_and_releases_slot(self, storage):
        data = b'x' * (2 * 1024 * 1024 + 20)
        storage.__getitem__.return_value.open.side_effect = lambda *args: BytesIO(data)
        response = _read_staging_image('dishes/large-test.png', cache_key=('large-test',))
        self.assertEqual(b''.join(response.streaming_content), data)
        response.close()
        response = _read_staging_image('dishes/large-test.png', cache_key=('large-test',))
        response.close()
        self.assertEqual(storage.__getitem__.return_value.open.call_count, 2)
