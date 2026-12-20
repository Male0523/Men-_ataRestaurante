from datetime import timedelta

from django.test import RequestFactory, TestCase, override_settings
from django.utils import timezone

from .models import PublicRateBucket
from .public_throttle import SharedPublicThrottle


class SmallThrottle(SharedPublicThrottle):
    scope = 'test'
    limit = 2


class PublicThrottleTests(TestCase):
    @override_settings(LOGIN_TRUSTED_PROXY_HOPS=0)
    def test_shared_limit_ignores_untrusted_forwarded_headers_and_expires(self):
        factory = RequestFactory()
        first = factory.get('/', REMOTE_ADDR='192.0.2.1', HTTP_X_FORWARDED_FOR='198.51.100.1')
        second = factory.get('/', REMOTE_ADDR='192.0.2.1', HTTP_X_FORWARDED_FOR='198.51.100.2')
        self.assertTrue(SmallThrottle().allow_request(first, None))
        self.assertTrue(SmallThrottle().allow_request(second, None))
        blocked = SmallThrottle()
        self.assertFalse(blocked.allow_request(first, None))
        self.assertGreater(blocked.wait(), 0)
        self.assertEqual(PublicRateBucket.objects.count(), 1)
        PublicRateBucket.objects.update(window_started=timezone.now() - timedelta(hours=2))
        self.assertTrue(SmallThrottle().allow_request(first, None))

    @override_settings(LOGIN_TRUSTED_PROXY_HOPS=1)
    def test_verified_proxy_address_and_scopes_are_separate(self):
        request = RequestFactory().get('/', REMOTE_ADDR='192.0.2.1', HTTP_X_FORWARDED_FOR='198.51.100.2')
        class OtherThrottle(SmallThrottle):
            scope = 'other'
        self.assertTrue(SmallThrottle().allow_request(request, None))
        self.assertTrue(OtherThrottle().allow_request(request, None))
        self.assertEqual(PublicRateBucket.objects.count(), 2)
