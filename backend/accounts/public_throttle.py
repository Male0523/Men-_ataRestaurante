"""Rate limits shared across workers; proxy headers require explicit trust."""
import secrets
from datetime import timedelta
from math import ceil

from django.db import transaction
from django.utils import timezone
from rest_framework.throttling import BaseThrottle

from .login_guard import bucket_key, client_address
from .models import PublicRateBucket


class SharedPublicThrottle(BaseThrottle):
    scope = ''
    limit = 0
    window = timedelta(hours=1)

    def allow_request(self, request, view):
        key = bucket_key('public:' + self.scope, client_address(request))
        now = timezone.now()
        self.retry_seconds = 0
        with transaction.atomic():
            PublicRateBucket.objects.get_or_create(key=key, defaults={'window_started': now})
            bucket = PublicRateBucket.objects.select_for_update().get(key=key)
            if now >= bucket.window_started + self.window:
                bucket.window_started = now
                bucket.count = 0
            if bucket.count >= self.limit:
                self.retry_seconds = max(1, ceil((bucket.window_started + self.window - now).total_seconds()))
            else:
                bucket.count += 1
                bucket.save(update_fields=['count', 'window_started'])
        if secrets.randbelow(1000) == 0:
            PublicRateBucket.objects.filter(window_started__lt=now - self.window * 2).delete()
        return not self.retry_seconds

    def wait(self):
        return self.retry_seconds
