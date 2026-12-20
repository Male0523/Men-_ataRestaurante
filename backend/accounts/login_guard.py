"""Database-backed login limits shared by all Django workers."""
import ipaddress
import logging
import secrets
from datetime import timedelta

from django.conf import settings
from django.db import transaction
from django.utils import timezone
from django.utils.crypto import salted_hmac

from .models import LoginAttemptBucket

logger = logging.getLogger("accounts.security")
WINDOW = timedelta(minutes=15)


def client_address(request):
    # Forwarded headers are ignored unless the operator has verified the proxy chain.
    address = request.META.get("REMOTE_ADDR", "")
    hops = settings.LOGIN_TRUSTED_PROXY_HOPS
    if hops:
        chain = [part.strip() for part in request.META.get("HTTP_X_FORWARDED_FOR", "").split(",") if part.strip()]
        if len(chain) >= hops:
            address = chain[-hops]
    try:
        return str(ipaddress.ip_address(address))
    except ValueError:
        return "unknown"


def bucket_key(kind, value):
    return salted_hmac("ata.login-guard", f"{kind}:{value}", algorithm="sha256").hexdigest()


def guarded_login(request, identifier, authenticate_user):
    """Return (user, retry_seconds). Serialize attempts across processes."""
    keys = {
        bucket_key("ip", client_address(request)): "ip",
        bucket_key("account", identifier.casefold()): "account",
    }
    now = timezone.now()
    with transaction.atomic():
        buckets = []
        for key in sorted(keys):
            LoginAttemptBucket.objects.get_or_create(key=key, defaults={"window_started": now})
            bucket = LoginAttemptBucket.objects.select_for_update().get(key=key)
            if now - bucket.window_started >= WINDOW:
                bucket.failures = 0
                bucket.window_started = now
                bucket.blocked_until = None
                bucket.save()
            buckets.append(bucket)
        wait = max((int((b.blocked_until - now).total_seconds()) + 1
                    for b in buckets if b.blocked_until and b.blocked_until > now), default=0)
        if wait:
            logger.warning("login_throttled")
            return None, wait
        user = authenticate_user()
        if user is not None:
            for bucket in buckets:
                if keys[bucket.key] == "account":
                    bucket.failures = 0
                    bucket.blocked_until = None
                    bucket.window_started = now
                    bucket.save()
            return user, 0
        for bucket in buckets:
            bucket.failures += 1
            kind = keys[bucket.key]
            delay = (min(60, 2 ** (bucket.failures - 3)) if bucket.failures >= 3 else 0) if kind == "account" else (
                min(300, 2 ** (bucket.failures - 10)) if bucket.failures >= 10 else 0
            )
            bucket.blocked_until = now + timedelta(seconds=delay) if delay else None
            bucket.save()
        logger.warning("login_failed")
    # Bound retention of pseudonymous buckets without a required background service.
    if secrets.randbelow(100) == 0:
        LoginAttemptBucket.objects.filter(updated_at__lt=now - WINDOW * 2).delete()
    return None, 0
