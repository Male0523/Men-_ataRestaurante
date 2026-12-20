from django.utils import timezone
from django.db.models import Sum
from rest_framework.permissions import AllowAny, IsAdminUser
from rest_framework.exceptions import NotFound
from rest_framework.response import Response
from accounts.public_throttle import SharedPublicThrottle
from rest_framework.views import APIView

from orders.models import Order, OrderItem
from menus.public import public_menus
from .models import DailyInventory, InventoryDay, InventoryMovement
from .serializers import (
    InventoryAdjustmentSerializer, InventoryMovementSerializer, ManualSaleSerializer,
    ManualReservationCreateSerializer, ManualReservationSerializer,
    ReservationActionSerializer,
)
from .services import (
    adjust_balance, balance_data, cancel_manual_reservation, complete_manual_reservation,
    ensure_inventory_day, reserve_manually,
)
from .services import record_manual_sale
from orders.serializers import OrderSerializer


def inventory_response(day):
    from .services import balance_data

    balances = []
    for balance in day.balances.select_related("dish").all():
        row = balance_data(balance)
        image = balance.dish.image
        row["image"] = image.url if image else ""
        row["image_position"] = balance.dish.image_position
        balances.append(row)
    totals = {key: sum(row[key] for row in balances) for key in (
        "prepared", "available", "reserved", "manual_reserved", "order_reserved",
        "pending_manual", "sold", "manual_sold", "order_sold", "waste", "discrepancy",
    )}
    reservations = day.manual_reservations.select_related("dish", "created_by")
    movements = day.movements.select_related("dish", "actor", "order", "manual_reservation")[:200]
    return {
        "date": day.date,
        "menu": {"id": day.menu_id, "version": day.menu_version, "title": day.menu.title},
        "balances": balances,
        "totals": totals,
        "reservations": ManualReservationSerializer(reservations, many=True).data,
        "movements": InventoryMovementSerializer(movements, many=True).data,
    }


class DailyInventoryView(APIView):
    permission_classes = [IsAdminUser]

    def get(self, request):
        day = request.query_params.get("date") or timezone.localdate().isoformat()
        inventory_day = ensure_inventory_day(day)
        inventory_day = inventory_day.__class__.objects.select_related("menu").get(pk=inventory_day.pk)
        return Response(inventory_response(inventory_day))


class PublicInventoryThrottle(SharedPublicThrottle):
    scope = 'availability'
    limit = 120


class PublicInventoryAvailabilityView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [PublicInventoryThrottle]

    def get(self, request):
        day = timezone.localdate()
        requested = request.query_params.get("date")
        if requested and requested != day.isoformat():
            return Response({"date": day, "balances": []})
        menu = public_menus().order_by("-version").first()
        if menu is None:
            return Response({"date": day, "balances": []})
        inventory_day = InventoryDay.objects.filter(date=day).first()
        if inventory_day is None:
            items = menu.items.filter(is_active=True, menu_available=True).order_by("position", "id")
            return Response({"date": day, "balances": [{"dish_id": item.dish_id, "available": 0} for item in items]})
        balances = {
            row.dish_id_snapshot: row
            for row in DailyInventory.objects.filter(day=inventory_day)
        }
        pending = {
            row["dish_id_snapshot"]: row["quantity"]
            for row in OrderItem.objects.filter(
                order__menu_date=day, order__status=Order.Status.PENDING,
            ).values("dish_id_snapshot").annotate(quantity=Sum("quantity"))
        }
        items = menu.items.filter(is_active=True, menu_available=True).order_by("position", "id")
        return Response({
            "date": day,
            "balances": [{
                "dish_id": item.dish_id,
                "available": max(0, balance_data(balances[item.dish_id])["available"] - pending.get(item.dish_id, 0))
                if item.dish_id in balances else 0,
            } for item in items],
        })


class InventoryAdjustmentView(APIView):
    permission_classes = [IsAdminUser]

    def post(self, request):
        serializer = InventoryAdjustmentSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        adjust_balance(data["date"], data["dish_id"], data["field"], data["quantity"], data["reason"], request.user, data["operation_key"])
        return Response({"detail": "Ajuste de inventario registrado."})


class ManualSaleView(APIView):
    permission_classes = [IsAdminUser]

    def post(self, request):
        serializer = ManualSaleSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        order = record_manual_sale(
            data["date"], data["dish_id"], data["quantity"],
            data.get("customer_reference", ""), data["reason"], data["client_key"], request.user,
        )
        return Response(OrderSerializer(order).data)


class ManualReservationListCreateView(APIView):
    permission_classes = [IsAdminUser]

    def post(self, request):
        serializer = ManualReservationCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        reservation = reserve_manually(
            data["date"], data["dish_id"], data["customer_reference"],
            data["quantity"], data.get("notes", ""), data["client_key"], request.user,
        )
        return Response(ManualReservationSerializer(reservation).data, status=201)


class ManualReservationActionView(APIView):
    permission_classes = [IsAdminUser]

    def post(self, request, reservation_id, action):
        if action not in {"cancel", "complete"}:
            raise NotFound("La acción de reserva no existe.")
        serializer = ReservationActionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        operation = cancel_manual_reservation if action == "cancel" else complete_manual_reservation
        reservation = operation(reservation_id, request.user, data["reason"], data["operation_key"])
        return Response(ManualReservationSerializer(reservation).data)
