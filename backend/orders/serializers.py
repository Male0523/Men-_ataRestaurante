import re

from django.utils import timezone
from rest_framework import serializers

from menus.models import Menu, MenuItem
from .models import Order, OrderHistory, OrderItem


class RequestedOrderItemSerializer(serializers.Serializer):
    dish_id = serializers.IntegerField(min_value=1)
    quantity = serializers.IntegerField(min_value=1, max_value=50)
    notes = serializers.CharField(required=False, allow_blank=True, max_length=300, trim_whitespace=True)


class PublicOrderCreateSerializer(serializers.Serializer):
    client_key = serializers.UUIDField()
    menu_id = serializers.IntegerField(min_value=1)
    menu_version = serializers.IntegerField(min_value=1)
    customer_name = serializers.CharField(min_length=2, max_length=120, trim_whitespace=True)
    phone = serializers.CharField(min_length=7, max_length=25, trim_whitespace=True)
    delivery_address = serializers.CharField(min_length=5, max_length=250, trim_whitespace=True)
    notes = serializers.CharField(required=False, allow_blank=True, max_length=1000, trim_whitespace=True)
    items = RequestedOrderItemSerializer(many=True, allow_empty=False, max_length=12)

    def validate_phone(self, value):
        if not re.fullmatch(r"[+0-9() .-]{7,25}", value) or sum(character.isdigit() for character in value) < 7:
            raise serializers.ValidationError("Escribe un teléfono válido con al menos 7 dígitos.")
        return value

    def validate_items(self, items):
        dish_ids = [item["dish_id"] for item in items]
        if len(set(dish_ids)) != len(dish_ids):
            raise serializers.ValidationError("No repitas platos. Ajusta la cantidad de cada producto.")
        return items

    def validate(self, attrs):
        if attrs["menu_version"] < 1:
            raise serializers.ValidationError({"menu_version": "La versión del menú no es válida."})
        return attrs


class OrderItemSerializer(serializers.ModelSerializer):
    dish_id = serializers.IntegerField(source="dish_id_snapshot", read_only=True)
    price = serializers.DecimalField(source="unit_price", max_digits=10, decimal_places=2, read_only=True)
    qty = serializers.IntegerField(source="quantity", read_only=True)

    class Meta:
        model = OrderItem
        fields = ["id", "dish_id", "name", "description", "image", "qty", "quantity", "price", "unit_price", "subtotal", "notes"]
        read_only_fields = fields


class PublicOrderReceiptItemSerializer(serializers.ModelSerializer):
    dish_id = serializers.IntegerField(source="dish_id_snapshot", read_only=True)

    class Meta:
        model = OrderItem
        fields = ["dish_id", "name", "quantity", "unit_price", "subtotal"]
        read_only_fields = fields


class PublicOrderReceiptSerializer(serializers.ModelSerializer):
    items = PublicOrderReceiptItemSerializer(many=True, read_only=True)

    class Meta:
        model = Order
        fields = ["id", "menu_date", "total", "items"]
        read_only_fields = fields


class OrderHistorySerializer(serializers.ModelSerializer):
    user = serializers.CharField(source="actor.username", read_only=True, allow_null=True)

    class Meta:
        model = OrderHistory
        fields = ["event_type", "status_from", "status_to", "user", "details", "at"]
        read_only_fields = fields


class MenuItemOptionSerializer(serializers.ModelSerializer):
    dish_id = serializers.IntegerField(read_only=True)

    class Meta:
        model = MenuItem
        fields = ["dish_id", "name", "description", "price", "image", "image_position", "is_special", "is_active", "menu_available"]
        read_only_fields = fields


class OrderSerializer(serializers.ModelSerializer):
    items = OrderItemSerializer(many=True, read_only=True)
    history = OrderHistorySerializer(many=True, read_only=True)
    menu_id = serializers.IntegerField(read_only=True)
    menu_items = serializers.SerializerMethodField()

    class Meta:
        model = Order
        fields = [
            "id", "client_key", "menu_id", "menu_version", "menu_date", "customer_name", "phone",
            "delivery_address", "customer_reference", "notes", "origin", "manual_reservation", "status",
            "total", "created_at", "updated_at", "delivered_at", "cancelled_at", "items", "menu_items", "history",
        ]
        read_only_fields = fields

    def get_menu_items(self, order):
        return MenuItemOptionSerializer(
            order.menu.items.filter(is_active=True, menu_available=True), many=True,
        ).data


class OrderEditItemSerializer(serializers.Serializer):
    dish_id = serializers.IntegerField(min_value=1)
    quantity = serializers.IntegerField(min_value=1, max_value=50)
    notes = serializers.CharField(required=False, allow_blank=True, max_length=300, trim_whitespace=True)


class OrderEditSerializer(serializers.Serializer):
    customer_name = serializers.CharField(required=False, min_length=2, max_length=120, trim_whitespace=True)
    phone = serializers.CharField(required=False, min_length=7, max_length=25, trim_whitespace=True)
    delivery_address = serializers.CharField(required=False, min_length=5, max_length=250, trim_whitespace=True)
    notes = serializers.CharField(required=False, allow_blank=True, max_length=1000, trim_whitespace=True)
    reason = serializers.CharField(required=False, allow_blank=True, max_length=500, trim_whitespace=True)
    items = OrderEditItemSerializer(many=True, required=False, allow_empty=False, max_length=12)

    def validate_phone(self, value):
        if not re.fullmatch(r"[+0-9() .-]{7,25}", value) or sum(character.isdigit() for character in value) < 7:
            raise serializers.ValidationError("Escribe un teléfono válido con al menos 7 dígitos.")
        return value


class OrderTransitionSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=Order.Status.choices)
    reason = serializers.CharField(required=False, allow_blank=True, max_length=500, trim_whitespace=True)
