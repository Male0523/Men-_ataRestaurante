
from rest_framework import serializers
from .models import Category, Dish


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

    image = serializers.ImageField(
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
