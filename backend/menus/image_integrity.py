"""Verify ownership using upload records, never a matching URL alone."""
from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.files.storage import storages
from urllib.parse import urlsplit

from catalog.models import DishImageAsset
from config.staging_media_policy import image_key


def owned_asset(dish, reference):
    key = image_key(reference)
    if key:
        return DishImageAsset.objects.filter(dish_id=dish.pk, storage_name=key).first()
    if not reference:
        return None
    try:
        supplied = urlsplit(reference)
    except ValueError:
        return None
    # Production storage may return an absolute S3/R2 URL. Match only URLs
    # generated for already-owned assets, never arbitrary remote references.
    for asset in DishImageAsset.objects.filter(dish_id=dish.pk):
        generated = storages['default'].url(asset.storage_name)
        # A same-path absolute development URL is normalized to the storage
        # URL below; the supplied host is never stored or fetched.
        if generated == reference or (generated.startswith('/') and supplied.path == generated
                                       and not supplied.query and not supplied.fragment):
            return asset
    return None


def verified_item_key(item):
    if not item.image_asset_id or not item.dish.is_active:
        return None
    asset = item.image_asset
    key = image_key(item.image)
    if asset.dish_id != item.dish_id:
        return None
    if asset.storage_name == key or (settings.DJANGO_ENV != 'staging'
                                     and storages['default'].url(asset.storage_name) == item.image):
        return asset.storage_name
    return None


def validate_menu_images(menu):
    for item in menu.items.select_related('dish', 'image_asset'):
        if not item.dish.is_active:
            raise ValidationError('El menú contiene un plato inactivo.')
        if item.image and not verified_item_key(item):
            raise ValidationError('El menú contiene una fotografía sin propiedad verificada. Vuelve a cargarla en el plato correspondiente.')
