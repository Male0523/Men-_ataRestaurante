from pathlib import PurePosixPath
import json
import logging
import mimetypes
import os
import re
import socket
import ssl
from io import BytesIO
from http.client import HTTPException

from django.core.files.storage import storages
from django.conf import settings
from django.db import DatabaseError, connection
from django.http import Http404, HttpResponse, HttpResponseRedirect, FileResponse, JsonResponse
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_safe, require_POST
from boto3.exceptions import Boto3Error
from botocore.exceptions import BotoCoreError, ClientError
from psycopg import pq
from django.db.backends.postgresql.base import DatabaseWrapper as PostgreSQLDatabaseWrapper

from .staging_storage import valid_dish_key
from .staging_media_policy import IMAGE_TYPES, public_image_keys, public_image_url, staff_can_read_private
from .media_delivery import LimitedFile, cache_flights, download_slots, image_cache, image_limits, public_asset_id, read_cache_prefix


def _health_failure_category(error):
    pending = [error]
    seen = set()

    while pending and len(seen) < 16:
        current = pending.pop()
        identity = id(current)
        if identity in seen:
            continue
        seen.add(identity)

        if isinstance(current, ssl.SSLError):
            return 'tls'
        if isinstance(current, socket.gaierror):
            return 'dns'
        if isinstance(current, (TimeoutError, socket.timeout)):
            return 'timeout'
        if isinstance(current, ConnectionRefusedError):
            return 'refused'

        sqlstate = getattr(current, 'sqlstate', None) or getattr(current, 'pgcode', None)
        if isinstance(sqlstate, str) and re.fullmatch(r'[0-9A-Z]{5}', sqlstate):
            if sqlstate.startswith('28'):
                return 'authentication'

        for nested in (
            getattr(current, '__cause__', None),
            getattr(current, '__context__', None),
        ):
            if nested is not None and id(nested) not in seen:
                pending.append(nested)

    return 'other'


@require_safe
@never_cache
def health(request):
    phase = 'connection'
    try:
        connection.ensure_connection()
        with connection.cursor() as cursor:
            phase = 'query'
            cursor.execute('SELECT 1')
    except DatabaseError as exc:
        if settings.DJANGO_ENV == 'staging':
            driver_error = exc.__cause__ or exc
            driver_class = type(driver_error).__name__
            if not re.fullmatch(r'[A-Za-z_][A-Za-z0-9_]{0,63}', driver_class):
                driver_class = 'DatabaseError'
            sqlstate = getattr(driver_error, 'sqlstate', None) or getattr(driver_error, 'pgcode', None)
            if not isinstance(sqlstate, str) or not re.fullmatch(r'[0-9A-Z]{5}', sqlstate):
                sqlstate = None
            logging.getLogger('ata.http').error(json.dumps({
                'phase': phase,
                'driver_exception': driver_class,
                'sqlstate': sqlstate,
                'category': _health_failure_category(exc),
            }))
        return HttpResponse(status=503)
    return HttpResponse('ok', content_type='text/plain')


_STAGING_DB_REQUIRED_ENV = (
    'DB_NAME',
    'DB_USER',
    'DB_PASSWORD',
    'DB_HOST',
    'DB_PORT',
    'STAGING_DB_NAME',
    'STAGING_DB_HOST',
)

_STAGING_PG_ENV = (
    'PGHOSTADDR',
    'PGSERVICE',
    'PGSERVICEFILE',
    'PGCHANNELBINDING',
    'PGCONNECT_TIMEOUT',
)


def _diagnostic_pgconn(error):
    pending = [error]
    seen = set()

    while pending and len(seen) < 16:
        current = pending.pop()
        if id(current) in seen:
            continue
        seen.add(id(current))

        try:
            pgconn = getattr(current, 'pgconn', None)
        except Exception:
            pgconn = None
        if pgconn is not None:
            return pgconn

        for nested in (
            getattr(current, '__cause__', None),
            getattr(current, '__context__', None),
        ):
            if nested is not None and id(nested) not in seen:
                pending.append(nested)

    return None


def _safe_pgconn_metadata(pgconn):
    if pgconn is None:
        return {'state': 'unavailable', 'needs_password': None}

    status = getattr(pgconn, 'status', None)
    if status == pq.ConnStatus.OK:
        state = 'ok'
    elif status == pq.ConnStatus.BAD:
        state = 'bad'
    else:
        state = 'unavailable'

    try:
        needs_password = bool(pgconn.needs_password)
    except Exception:
        needs_password = None

    return {'state': state, 'needs_password': needs_password}


@require_POST
@never_cache
def staging_db_diagnostic(request):
    if settings.DJANGO_ENV != 'staging':
        raise Http404

    present = {
        name: bool(os.environ.get(name))
        for name in _STAGING_DB_REQUIRED_ENV
    }
    effective = settings.DATABASES['default']
    effective_matches = {
        'name': present['DB_NAME'] and effective.get('NAME') == os.environ['DB_NAME'],
        'user': present['DB_USER'] and effective.get('USER') == os.environ['DB_USER'],
        'password': present['DB_PASSWORD'] and effective.get('PASSWORD') == os.environ['DB_PASSWORD'],
        'host': present['DB_HOST'] and effective.get('HOST') == os.environ['DB_HOST'],
        'port': present['DB_PORT'] and str(effective.get('PORT')) == os.environ['DB_PORT'],
    }
    markers_match = {
        'host': (
            present['DB_HOST']
            and present['STAGING_DB_HOST']
            and os.environ['DB_HOST'] == os.environ['STAGING_DB_HOST']
        ),
        'name': (
            present['DB_NAME']
            and present['STAGING_DB_NAME']
            and os.environ['DB_NAME'] == os.environ['STAGING_DB_NAME']
        ),
    }
    sslmode_secure = effective.get('OPTIONS', {}).get('sslmode') in (
        'require', 'verify-ca', 'verify-full',
    )
    libpq_route_overrides_clear = not any(
        os.environ.get(name)
        for name in ('PGHOSTADDR', 'PGSERVICE', 'PGSERVICEFILE')
    )
    isolation_ok = (
        settings.DJANGO_ENV == 'staging'
        and all(present.values())
        and all(effective_matches.values())
        and all(markers_match.values())
        and sslmode_secure
        and libpq_route_overrides_clear
    )

    report = {
        'checks': {
            'django_env_staging': settings.DJANGO_ENV == 'staging',
            'required_variables_present': present,
            'effective_database_matches_environment': effective_matches,
            'staging_markers_match': markers_match,
            'sslmode_secure': bool(sslmode_secure),
            'libpq_route_overrides_clear': bool(libpq_route_overrides_clear),
            'pg_variables_present': {
                name: bool(os.environ.get(name))
                for name in _STAGING_PG_ENV
            },
        },
        'connection_attempted': False,
        'select_1_ok': False,
        'pgconn': {'state': 'unavailable', 'needs_password': None},
    }
    if not isolation_ok:
        return JsonResponse(report, status=503)

    probe_settings = {
        **effective,
        'OPTIONS': {**effective.get('OPTIONS', {}), 'connect_timeout': 5},
    }
    probe = None
    error = None
    try:
        probe = PostgreSQLDatabaseWrapper(probe_settings, alias='staging_db_diagnostic')
        report['connection_attempted'] = True
        with probe.cursor() as cursor:
            cursor.execute('SELECT 1')
            report['select_1_ok'] = cursor.fetchone() == (1,)
        pgconn = getattr(probe.connection, 'pgconn', None)
    except Exception as exc:
        error = exc
        pgconn = _diagnostic_pgconn(exc)
    finally:
        if probe is not None:
            try:
                probe.close()
            except Exception:
                pass

    if pgconn is None and error is not None:
        pgconn = _diagnostic_pgconn(error)
    report['pgconn'] = _safe_pgconn_metadata(pgconn)
    return JsonResponse(report, status=200 if report['select_1_ok'] else 503)


@require_safe
def legacy_media(request, path):
    # Preserve historical /media/dishes/... references after copying to S3.
    parts = PurePosixPath(path).parts
    if not parts or parts[0] != 'dishes' or len(parts) < 2 or '..' in parts or '\\' in path or path.startswith('/'):
        raise Http404
    staff = staff_can_read_private(getattr(request, 'user', None))
    if not staff and path not in public_image_keys():
        raise Http404
    if settings.DJANGO_ENV == 'staging' and not staff:
        return HttpResponseRedirect(public_image_url(path))
    return HttpResponseRedirect(storages['default'].url(path))


@require_safe
@never_cache
def staging_media(request, path):
    if not staff_can_read_private(request.user):
        raise Http404
    return _read_staging_image(path)


@require_safe
@never_cache
def public_staging_media(request, path):
    if not valid_dish_key(path):
        raise Http404
    if not image_limits.allow(request.META.get('REMOTE_ADDR', 'unknown')):
        response = HttpResponse(status=429)
        response['Retry-After'] = '1'
        return response
    asset_id = public_asset_id(path)
    if not asset_id:
        raise Http404
    return _read_staging_image(path, cache_key=(asset_id, path))


def _read_staging_image(path, cache_key=None):
    content_type = mimetypes.guess_type(path)[0]
    if not valid_dish_key(path) or content_type not in IMAGE_TYPES:
        raise Http404
    flight = cache_flights[hash(cache_key) % len(cache_flights)] if cache_key else None
    if flight:
        cached = image_cache.get(cache_key)
        if cached is not None:
            return FileResponse(BytesIO(cached), content_type=content_type)
        if not flight.acquire(blocking=False):
            return _image_busy()
    try:
        if cache_key:
            cached = image_cache.get(cache_key)
            if cached is not None:
                return FileResponse(BytesIO(cached), content_type=content_type)
        if not download_slots.acquire(blocking=False):
            return _image_busy()
        try:
            image = storages['default'].open(path, 'rb')
            if cache_key:
                try:
                    prefix = read_cache_prefix(image)
                except (OSError, ValueError, HTTPException):
                    image.close()
                    raise
                if len(prefix) <= 2 * 1024 * 1024:
                    image.close()
                    download_slots.release()
                    image_cache.put(cache_key, prefix)
                    return FileResponse(BytesIO(prefix), content_type=content_type)
                image = LimitedFile(image, download_slots.release, prefix)
            else:
                image = LimitedFile(image, download_slots.release)
        except (Boto3Error, BotoCoreError, ClientError, OSError, ValueError, HTTPException):
            download_slots.release()
            raise
    except FileNotFoundError:
        raise Http404 from None
    except (Boto3Error, BotoCoreError, ClientError, OSError, ValueError, HTTPException):
        logging.getLogger('ata.storage').error('staging_image_read_unavailable')
        return HttpResponse(status=503)
    finally:
        if flight:
            flight.release()
    return FileResponse(image, content_type=content_type)


def _image_busy():
    response = HttpResponse(status=503)
    response['Retry-After'] = '1'
    return response
