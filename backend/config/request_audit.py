"""Operational events without request bodies, query strings or credentials."""
import json
import logging

logger = logging.getLogger('ata.http')


class SanitizeDjangoLogFilter(logging.Filter):
    def filter(self, record):
        exception = record.exc_info[0].__name__ if record.exc_info and record.exc_info[0] else None
        record.msg = json.dumps({
            'event': 'django_error',
            'component': record.name,
            'status': getattr(record, 'status_code', None),
            'exception_type': exception,
        })
        record.args = ()
        record.exc_info = None
        record.exc_text = None
        return True


class RequestAuditMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        response = self.get_response(request)
        if response.status_code >= 400:
            match = getattr(request, 'resolver_match', None)
            event = {
                'event': 'http_error',
                'method': request.method,
                'route': match.view_name if match else 'unresolved',
                'status': response.status_code,
            }
            logger.log(logging.ERROR if response.status_code >= 500 else logging.WARNING, json.dumps(event))
        return response
