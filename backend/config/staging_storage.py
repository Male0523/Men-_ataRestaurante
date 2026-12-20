from pathlib import PurePosixPath

from django.core.exceptions import SuspiciousFileOperation
from django.utils.encoding import filepath_to_uri
from storages.backends.s3 import S3Storage


def valid_dish_key(name):
    parts = PurePosixPath(name).parts
    return bool(len(parts) > 1 and parts[0] == 'dishes' and '..' not in parts
                and '\\' not in name and not name.startswith('/'))


class StagingPrivateS3Storage(S3Storage):
    def url(self, name, parameters=None, expire=None, http_method=None):
        if not valid_dish_key(name):
            raise SuspiciousFileOperation('Clave de imagen no válida.')
        return '/api/__staging_media/' + filepath_to_uri(name)
