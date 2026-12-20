from pathlib import PurePosixPath
import logging
import mimetypes

from django.core.files.storage import storages
from django.db import DatabaseError, connection
from django.http import Http404, HttpResponse, HttpResponseRedirect, FileResponse
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_safe
from boto3.exceptions import Boto3Error
from botocore.exceptions import BotoCoreError, ClientError

from .staging_storage import valid_dish_key


@require_safe
@never_cache
def health(request):
    try:
        with connection.cursor() as cursor:
            cursor.execute('SELECT 1')
    except DatabaseError:
        return HttpResponse(status=503)
    return HttpResponse('ok', content_type='text/plain')


@require_safe
def legacy_media(request, path):
    # Preserve historical /media/dishes/... references after copying to S3.
    parts = PurePosixPath(path).parts
    if not parts or parts[0] != 'dishes' or len(parts) < 2 or '..' in parts or '\\' in path or path.startswith('/'):
        raise Http404
    return HttpResponseRedirect(storages['default'].url(path))


@require_safe
@never_cache
def staging_media(request, path):
    content_type = mimetypes.guess_type(path)[0]
    if not valid_dish_key(path) or content_type not in ('image/jpeg', 'image/png', 'image/webp', 'image/gif'):
        raise Http404
    try:
        image = storages['default'].open(path, 'rb')
    except FileNotFoundError:
        raise Http404 from None
    except (Boto3Error, BotoCoreError, ClientError, OSError):
        logging.getLogger('ata.storage').error('staging_image_read_unavailable')
        return HttpResponse(status=503)
    return FileResponse(image, content_type=content_type)
