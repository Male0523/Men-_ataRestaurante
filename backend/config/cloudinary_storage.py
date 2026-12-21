"""Private Cloudinary storage for staging dish images."""
import base64
from http.client import HTTPException
from pathlib import PurePosixPath
from time import time as current_time
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, build_opener

import cloudinary.api
import cloudinary.uploader
from cloudinary.exceptions import Error, NotFound
from cloudinary.utils import private_download_url
from django.conf import settings
from django.core.exceptions import SuspiciousFileOperation
from django.core.files.base import File
from django.core.files.storage import Storage
from django.utils.encoding import filepath_to_uri
from urllib3.exceptions import HTTPError as SDKHTTPError

from .staging_storage import valid_dish_key

DOWNLOAD_URL_TTL_SECONDS = 60
DOWNLOAD_TIMEOUT_SECONDS = 20


class _NoDownloadRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def open_private_download(url):
    destination = urlsplit(url)
    if destination.scheme != 'https' or destination.netloc != 'api.cloudinary.com' or destination.fragment:
        raise ValueError('Destino de descarga no válido.')
    # Do not forward a signed query to a redirected destination.
    return build_opener(_NoDownloadRedirect()).open(url, timeout=DOWNLOAD_TIMEOUT_SECONDS)


class CloudinaryStorageUnavailable(OSError):
    """A storage operation failed without exposing provider details."""


class StagingCloudinaryStorage(Storage):
    def _public_id(self, name):
        if not valid_dish_key(name) or str(PurePosixPath(name)) != name:
            raise SuspiciousFileOperation('Clave de imagen no válida.')
        # Preserve the Django key, including its extension, without collisions
        # between files with the same stem and different extensions.
        encoded = base64.urlsafe_b64encode(name.encode('utf-8')).decode('ascii').rstrip('=')
        return 'dishes/' + encoded

    def _credentials(self):
        return {
            'cloud_name': settings.CLOUDINARY_CLOUD_NAME,
            'api_key': settings.CLOUDINARY_API_KEY,
            'api_secret': settings.CLOUDINARY_API_SECRET,
        }

    def url(self, name):
        self._public_id(name)
        return '/api/__staging_media/' + filepath_to_uri(name)

    def exists(self, name):
        public_id = self._public_id(name)
        try:
            cloudinary.api.resource(public_id, type='authenticated', resource_type='image', **self._credentials())
            return True
        except NotFound:
            return False
        except (Error, SDKHTTPError, OSError):
            raise CloudinaryStorageUnavailable('No se pudo consultar la fotografía.') from None

    def _save(self, name, content):
        public_id = self._public_id(name)
        try:
            content.seek(0)
            result = cloudinary.uploader.upload(
                content, public_id=public_id, resource_type='image', type='authenticated',
                overwrite=False, unique_filename=False, timeout=30, **self._credentials(),
            )
        except (Error, SDKHTTPError, OSError):
            raise CloudinaryStorageUnavailable('No se pudo guardar la fotografía.') from None
        if result.get('public_id') != public_id or result.get('existing'):
            raise CloudinaryStorageUnavailable('No se pudo confirmar la fotografía.')
        return name

    def _open(self, name, mode='rb'):
        if mode not in ('r', 'rb'):
            raise ValueError('Solo se permite lectura.')
        public_id = self._public_id(name)
        image_format = PurePosixPath(name).suffix.lstrip('.').lower()
        for attempt in range(2):
            expires_at = int(current_time()) + DOWNLOAD_URL_TTL_SECONDS
            try:
                signed_url = private_download_url(
                    public_id, image_format, type='authenticated', resource_type='image',
                    expires_at=expires_at, upload_prefix='https://api.cloudinary.com', **self._credentials(),
                )
                return File(open_private_download(signed_url), name=name)
            except HTTPError as exc:
                code = exc.code
                exc.close()
                if code == 404:
                    raise FileNotFoundError(name) from None
                if attempt == 0 and code in (400, 401, 403, 410) and current_time() >= expires_at:
                    continue
                raise CloudinaryStorageUnavailable('No se pudo leer la fotografía.') from None
            except (URLError, OSError, ValueError, Error, HTTPException):
                raise CloudinaryStorageUnavailable('No se pudo leer la fotografía.') from None
