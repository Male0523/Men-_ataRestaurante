
from rest_framework import serializers
from django.conf import settings
from config.staging_media_policy import PRIVATE_PREFIX, public_image_url, request_public_image_keys, staff_can_read_private
from .models import Category, Dish


class DishImageField(serializers.ImageField):
    def to_representation(self, value):
        if not value:
            return None
        request = self.context.get('request')
        if not staff_can_read_private(getattr(request, 'user', None)):
            if value.name not in request_public_image_keys(request):
                return None
            if settings.DJANGO_ENV == 'staging':
                return public_image_url(value.name)
        if settings.DJANGO_ENV == 'staging' or value.url.startswith(PRIVATE_PREFIX):
            return value.url
        return super().to_representation(value)


class CategorySerializer(serializers.ModelSerializer):
    class Meta:
        model = Category
        fields = [
            "id",
            "name",
            "description",
            "is_active",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "created_at", "updated_at"]


class DishSerializer(serializers.ModelSerializer):
    category_name = serializers.CharField(
        source="category.name",
        read_only=True
    )

    image = DishImageField(
        required=False,
        allow_null=True
    )

    def validate_name(self, value):
        duplicates = Dish.objects.filter(name__iexact=value.strip())
        if self.instance:
            duplicates = duplicates.exclude(pk=self.instance.pk)
        if duplicates.exists():
            raise serializers.ValidationError("Ya existe un plato con ese nombre en el catálogo.")
        return value.strip()

    class Meta:
        model = Dish
        fields = [
            "id",
            "name",
            "description",
            "price",
            "image",
            "image_position",
            "category",
            "category_name",
            "is_active",
            "is_special",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "id",
            "category_name",
            "created_at",
            "updated_at",
        ]
