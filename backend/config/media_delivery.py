"""Bounded per-worker controls. Authorization is checked on every request."""
from collections import OrderedDict
from http.client import HTTPException
from threading import BoundedSemaphore, Lock
from time import monotonic

from django.db.models import F, Subquery
from django.utils.encoding import filepath_to_uri

from .staging_media_policy import PRIVATE_PREFIX, PUBLIC_PREFIX


class ImageLimits:
    def __init__(self, clock=monotonic):
        self.clock = clock
        self.lock = Lock()
        self.peers = OrderedDict()
        self.global_bucket = None

    def _take(self, bucket, rate, burst, now):
        tokens, last = bucket if bucket else (burst, now)
        tokens = min(burst, tokens + max(0, now - last) * rate)
        return (tokens - 1, now) if tokens >= 1 else None

    def allow(self, peer):
        with self.lock:
            now = self.clock()
            global_next = self._take(self.global_bucket, 30, 300, now)
            if global_next is None:
                return False
            bucket = self.peers.pop(peer, None)
            peer_next = self._take(bucket, 10, 120, now)
            if peer_next is None:
                self.peers[peer] = bucket
                return False
            self.global_bucket = global_next
            self.peers[peer] = peer_next
            if len(self.peers) > 4096:
                self.peers.popitem(last=False)
            return True


class ImageCache:
    def __init__(self, clock=monotonic, max_bytes=32 * 1024 * 1024, ttl=120):
        self.clock, self.max_bytes, self.ttl = clock, max_bytes, ttl
        self.lock = Lock()
        self.entries = OrderedDict()
        self.size = 0

    def get(self, key):
        with self.lock:
            entry = self.entries.pop(key, None)
            if not entry:
                return None
            expires, data = entry
            self.size -= len(data)
            if self.clock() >= expires:
                return None
            self.entries[key] = entry
            self.size += len(data)
            return data

    def put(self, key, data):
        if len(data) > min(self.max_bytes, 2 * 1024 * 1024):
            return
        with self.lock:
            old = self.entries.pop(key, None)
            if old:
                self.size -= len(old[1])
            while self.entries and (self.size + len(data) > self.max_bytes or len(self.entries) >= 512):
                _, (_, removed) = self.entries.popitem(last=False)
                self.size -= len(removed)
            self.entries[key] = (self.clock() + self.ttl, data)
            self.size += len(data)


def public_asset_id(key):
    from menus.models import MenuItem
    from menus.public import public_menus
    current = public_menus().order_by('-version').values('pk')[:1]
    encoded = filepath_to_uri(key)
    references = [prefix + encoded for prefix in (PRIVATE_PREFIX, PUBLIC_PREFIX, '/media/', '/api/__legacy_media/')]
    return MenuItem.objects.filter(
        menu_id=Subquery(current), is_active=True, menu_available=True, dish__is_active=True,
        image_asset__dish_id=F('dish_id'), image_asset__storage_name=key, image__in=references,
    ).values_list('image_asset_id', flat=True).first()


class LimitedFile:
    def __init__(self, file, release, prefix=b''):
        self.file, self.release, self.prefix = file, release, prefix
        self.closed = False

    def read(self, size=-1):
        if self.prefix:
            if size < 0:
                prefix, self.prefix = self.prefix, b''
                return prefix + self.file.read()
            prefix, self.prefix = self.prefix[:size], self.prefix[size:]
            return prefix
        try:
            return self.file.read(size)
        except (OSError, ValueError, HTTPException):
            raise OSError('No se pudo completar la lectura de la fotografía.') from None

    def close(self):
        if not self.closed:
            self.closed = True
            try:
                self.file.close()
            finally:
                self.release()


def read_cache_prefix(file, limit=2 * 1024 * 1024 + 1):
    chunks, remaining = [], limit
    while remaining:
        chunk = file.read(min(64 * 1024, remaining))
        if not chunk:
            break
        chunks.append(chunk)
        remaining -= len(chunk)
    return b''.join(chunks)


image_limits = ImageLimits()
image_cache = ImageCache()
download_slots = BoundedSemaphore(8)
cache_flights = tuple(Lock() for _ in range(32))
