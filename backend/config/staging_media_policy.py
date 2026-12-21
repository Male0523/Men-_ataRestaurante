"""Resolve staging images against the currently published public menu."""
from pathlib import PurePosixPath
from urllib.parse import unquote

from django.db.models import Subquery
from django.utils.encoding import filepath_to_uri

from .staging_storage import valid_dish_key

PRIVATE_PREFIX = '/api/__staging_media/'
PUBLIC_PREFIX = '/api/__public_staging_media/'
IMAGE_TYPES = ('image/jpeg', 'image/png', 'image/webp', 'image/gif')


def image_key(reference):
    if not isinstance(reference, str):
        return None
    for prefix in (PRIVATE_PREFIX, PUBLIC_PREFIX, '/media/', '/api/__legacy_media/'):
        if reference.startswith(prefix):
            encoded = reference[len(prefix):]
            key = unquote(encoded)
            if (valid_dish_key(key) and str(PurePosixPath(key)) == key
                    and filepath_to_uri(key) == encoded):
                return key
    return None


def public_image_url(key):
    if not valid_dish_key(key) or str(PurePosixPath(key)) != key:
        return ''
    return PUBLIC_PREFIX + filepath_to_uri(key)


def public_image_keys():
    from menus.models import MenuItem
    from menus.public import public_menus
    from menus.image_integrity import verified_item_key

    # Match the same single menu returned by the public active endpoint.
    current = public_menus().order_by('-version').values('pk')[:1]
    items = MenuItem.objects.filter(
        menu_id=Subquery(current), is_active=True, menu_available=True, dish__is_active=True,
        image_asset__isnull=False,
    ).select_related('dish', 'image_asset')
    return {key for item in items if (key := verified_item_key(item))}


def staff_can_read_private(user):
    return bool(user and user.is_authenticated and user.is_active and user.is_staff
                and not user.is_archived and not user.must_change_password)


def request_public_image_keys(request):
    if request is None:
        return set()
    if not hasattr(request, '_ata_public_image_keys'):
        request._ata_public_image_keys = public_image_keys()
    return request._ata_public_image_keys
