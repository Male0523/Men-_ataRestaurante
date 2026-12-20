from pathlib import PurePosixPath

from django.core.files.storage import storages
from django.db import DatabaseError, connection
from django.http import Http404, HttpResponse, HttpResponseRedirect
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_safe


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
