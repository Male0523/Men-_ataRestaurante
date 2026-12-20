"""Keep the staging API behind the protected frontend proxy."""
from hmac import compare_digest

from django.conf import settings
from django.http import HttpResponseNotFound


class StagingGateMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if settings.DJANGO_ENV == 'staging' and request.path != '/health/':
            supplied = request.META.get('HTTP_X_ATA_STAGING_GATE', '')
            expected = settings.STAGING_GATE_TOKEN
            if not compare_digest(supplied.encode('utf-8'), expected.encode('ascii')):
                return HttpResponseNotFound()
        return self.get_response(request)
