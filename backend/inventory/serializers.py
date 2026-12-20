from rest_framework import serializers
from django.core.exceptions import ObjectDoesNotExist

from .models import InventoryMovement, ManualReservation


class InventoryAdjustmentSerializer(serializers.Serializer):
    date = serializers.DateField()
    dish_id = serializers.IntegerField(min_value=1)
    field = serializers.ChoiceField(choices=["prepared", "available", "waste"])
    quantity = serializers.IntegerField(min_value=0)
    reason = serializers.CharField(min_length=3, max_length=500, trim_whitespace=True)
    operation_key = serializers.UUIDField()


class ManualSaleSerializer(serializers.Serializer):
    date = serializers.DateField()
    dish_id = serializers.IntegerField(min_value=1)
    quantity = serializers.IntegerField(min_value=1)
    customer_reference = serializers.CharField(required=False, allow_blank=True, max_length=120, trim_whitespace=True)
    reason = serializers.CharField(min_length=3, max_length=500, trim_whitespace=True)
    client_key = serializers.UUIDField()


class ManualReservationCreateSerializer(serializers.Serializer):
    date = serializers.DateField()
    dish_id = serializers.IntegerField(min_value=1)
    client_key = serializers.UUIDField()
    customer_reference = serializers.CharField(min_length=2, max_length=120, trim_whitespace=True)
    quantity = serializers.IntegerField(min_value=1)
    notes = serializers.CharField(required=False, allow_blank=True, max_length=500, trim_whitespace=True)


class ReservationActionSerializer(serializers.Serializer):
    reason = serializers.CharField(min_length=3, max_length=500, trim_whitespace=True)
    operation_key = serializers.UUIDField()


class ManualReservationSerializer(serializers.ModelSerializer):
    dish_id = serializers.IntegerField(read_only=True)
    user = serializers.CharField(source="created_by.username", read_only=True, allow_null=True)
    order_id = serializers.SerializerMethodField()

    class Meta:
        model = ManualReservation
        fields = ["id", "client_key", "dish_id", "dish_name", "customer_reference", "quantity", "allocated_quantity", "status", "order_id", "notes", "user", "created_at", "completed_at", "cancelled_at"]
        read_only_fields = fields

    def get_order_id(self, reservation):
        try:
            return reservation.order.pk
        except ObjectDoesNotExist:
            return None


class InventoryMovementSerializer(serializers.ModelSerializer):
    dish_id = serializers.IntegerField(read_only=True)
    dish_name = serializers.CharField(source="balance.dish_name", read_only=True)
    order_id = serializers.CharField(read_only=True)
    reservation_id = serializers.IntegerField(source="manual_reservation_id", read_only=True)
    user = serializers.CharField(source="actor.username", read_only=True, allow_null=True)

    class Meta:
        model = InventoryMovement
        fields = ["id", "dish_id", "dish_name", "movement_type", "quantity", "delta_prepared", "delta_reserved", "delta_sold", "delta_waste", "order_id", "reservation_id", "user", "reason", "created_at"]
        read_only_fields = fields
