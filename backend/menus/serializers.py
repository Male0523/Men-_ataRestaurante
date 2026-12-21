from django.utils import timezone
from django.conf import settings
from rest_framework import serializers
from config.staging_media_policy import PRIVATE_PREFIX, public_image_url
from django.utils.encoding import filepath_to_uri
from django.core.files.storage import storages

from catalog.models import Dish
from .models import Menu, MenuAuthorizationRequest, MenuHistory, MenuItem
from .image_integrity import owned_asset, verified_item_key


class MenuItemSerializer(serializers.ModelSerializer):
    dish_id = serializers.PrimaryKeyRelatedField(source="dish", queryset=Dish.objects.all())

    class Meta:
        model = MenuItem
        fields = [
            "id", "dish_id", "position", "name", "description", "price", "image",
            "image_position", "is_special", "is_active", "menu_available",
        ]
        read_only_fields = ["id"]

    def validate(self, attrs):
        dish = attrs.get("dish", getattr(self.instance, "dish", None))
        if dish is None:
            raise serializers.ValidationError({"dish_id": "Selecciona un plato existente de PostgreSQL."})
        if not dish.is_active:
            raise serializers.ValidationError({'dish_id': 'El plato está inactivo.'})
        attrs.setdefault("name", dish.name)
        attrs.setdefault("description", dish.description)
        attrs.setdefault("price", dish.price)
        attrs.setdefault("image", dish.image.url if dish.image else "")
        attrs.setdefault("image_position", dish.image_position)
        attrs.setdefault("is_special", dish.is_special)
        attrs.setdefault("is_active", dish.is_active)
        asset = owned_asset(dish, attrs['image']) if attrs['image'] else None
        if attrs['image'] and not asset:
            raise serializers.ValidationError({'image': 'La fotografía no tiene propiedad verificada para este plato.'})
        attrs['image_asset'] = asset
        if asset and settings.DJANGO_ENV == 'staging':
            attrs['image'] = PRIVATE_PREFIX + filepath_to_uri(asset.storage_name)
        elif asset:
            attrs['image'] = storages['default'].url(asset.storage_name)
        return attrs


class MenuAuthorizationRequestSerializer(serializers.ModelSerializer):
    class Meta:
        model = MenuAuthorizationRequest
        fields = ["id", "status", "requested_at", "decided_at", "reason"]
        read_only_fields = fields


class MenuHistorySerializer(serializers.ModelSerializer):
    type = serializers.CharField(source="event_type", read_only=True)

    class Meta:
        model = MenuHistory
        fields = ["type", "at", "details"]
        read_only_fields = fields


class PublicMenuItemSerializer(serializers.ModelSerializer):
    dish_id = serializers.IntegerField(read_only=True)

    def to_representation(self, instance):
        data = super().to_representation(instance)
        key = verified_item_key(instance)
        if settings.DJANGO_ENV == 'staging':
            data['image'] = public_image_url(key) if key else ''
        elif not key:
            data['image'] = ''
        return data

    class Meta:
        model = MenuItem
        fields = ["dish_id", "position", "name", "description", "price", "image", "image_position", "is_special", "is_active", "menu_available"]
        read_only_fields = fields


class PublicMenuSerializer(serializers.ModelSerializer):
    items = serializers.SerializerMethodField()
    menu_date_id = serializers.CharField(read_only=True)

    class Meta:
        model = Menu
        fields = ["id", "menu_date_id", "date", "version", "title", "notes", "status", "authorized", "items"]
        read_only_fields = fields

    def get_items(self, menu):
        items = menu.items.filter(is_active=True, menu_available=True, dish__is_active=True).select_related('dish', 'image_asset')
        return PublicMenuItemSerializer(items, many=True).data


class MenuSerializer(serializers.ModelSerializer):
    items = MenuItemSerializer(many=True, required=True)
    authorization_requests = MenuAuthorizationRequestSerializer(many=True, read_only=True)
    history = MenuHistorySerializer(many=True, read_only=True)
    menu_date_id = serializers.CharField(read_only=True)

    class Meta:
        model = Menu
        fields = [
            "id", "menu_date_id", "date", "version", "title", "notes", "status", "authorized",
            "authorized_at", "requested_at", "published_at", "scheduled_at", "replaced_by",
            "items", "authorization_requests", "history", "created_at", "updated_at",
        ]
        read_only_fields = [
            "id", "menu_date_id", "version", "status", "authorized", "authorized_at",
            "requested_at", "published_at", "replaced_by", "authorization_requests", "history",
            "created_at", "updated_at",
        ]

    def validate_items(self, items):
        if not items:
            raise serializers.ValidationError("Incluye al menos un plato en el borrador.")
        dish_ids = [item["dish"].pk for item in items]
        if len(set(dish_ids)) != len(dish_ids):
            raise serializers.ValidationError("No repitas platos dentro del mismo menú.")
        if not any(item.get("menu_available", True) for item in items):
            raise serializers.ValidationError("El menú debe incluir al menos un plato disponible.")
        return items

    def validate(self, attrs):
        menu_date = attrs.get("date", getattr(self.instance, "date", None))
        scheduled_at = attrs.get("scheduled_at", getattr(self.instance, "scheduled_at", None))
        if menu_date is None:
            raise serializers.ValidationError({"date": "Selecciona una fecha de vigencia."})
        today = timezone.localdate()
        if menu_date < today:
            raise serializers.ValidationError({"date": "No se pueden guardar menús con fecha pasada."})
        if menu_date > today and scheduled_at is None:
            raise serializers.ValidationError({"scheduled_at": "Define la fecha y hora de publicación del menú futuro."})
        if scheduled_at and timezone.localtime(scheduled_at).date() != menu_date:
            raise serializers.ValidationError({"scheduled_at": "La hora programada debe corresponder a la fecha de vigencia."})
        return attrs
