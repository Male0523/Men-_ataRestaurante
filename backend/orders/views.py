from django.db.models import Prefetch
from rest_framework import status, viewsets
from rest_framework.authentication import SessionAuthentication
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import AllowAny, IsAdminUser
from rest_framework.response import Response
from accounts.public_throttle import SharedPublicThrottle

from .models import Order, OrderHistory, OrderItem
from .serializers import (
    OrderEditSerializer,
    OrderSerializer,
    OrderTransitionSerializer,
    PublicOrderCreateSerializer,
    PublicOrderReceiptSerializer,
)
from .services import cancel_delivered_order, create_public_order, edit_order, transition_order


class PublicOrderThrottle(SharedPublicThrottle):
    scope = 'orders'
    limit = 30


class OrderViewSet(viewsets.GenericViewSet):
    queryset = Order.objects.all()
    serializer_class = OrderSerializer
    lookup_value_regex = r"[^/.]+"

    def get_queryset(self):
        return Order.objects.select_related("menu").prefetch_related(
            Prefetch("items", queryset=OrderItem.objects.select_related("dish", "menu_item")),
            Prefetch("history", queryset=OrderHistory.objects.select_related("actor")),
            "menu__items",
        ).order_by("-created_at", "id")

    def get_permissions(self):
        if self.action == "create":
            return [AllowAny()]
        return [IsAdminUser()]

    def get_throttles(self):
        return [PublicOrderThrottle()] if self.action == "create" else []

    def get_serializer_class(self):
        if self.action == "create":
            return PublicOrderCreateSerializer
        if self.action == "partial_update":
            return OrderEditSerializer
        if self.action == "transition":
            return OrderTransitionSerializer
        return OrderSerializer

    def list(self, request, *args, **kwargs):
        queryset = self.get_queryset()
        requested_status = request.query_params.get("status")
        if requested_status and requested_status != "Todos":
            valid_statuses = {value for value, _label in Order.Status.choices}
            if requested_status not in valid_statuses:
                raise ValidationError({"status": "El filtro de estado no es válido."})
            queryset = queryset.filter(status=requested_status)
        return Response(OrderSerializer(queryset, many=True).data)

    def retrieve(self, request, *args, **kwargs):
        return Response(OrderSerializer(self.get_object()).data)

    def create(self, request, *args, **kwargs):
        # Public browser submissions also require CSRF, even without a session.
        SessionAuthentication().enforce_csrf(request)
        serializer = PublicOrderCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        order, replay = create_public_order(serializer.validated_data)
        output = PublicOrderReceiptSerializer(order).data
        return Response(output, status=status.HTTP_200_OK if replay else status.HTTP_201_CREATED)

    def partial_update(self, request, *args, **kwargs):
        order = self.get_object()
        serializer = OrderEditSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        saved = edit_order(order.pk, serializer.validated_data, request.user)
        return Response(OrderSerializer(self.get_queryset().get(pk=saved.pk)).data)

    @action(detail=True, methods=["post"], url_path="transition")
    def transition(self, request, pk=None):
        serializer = OrderTransitionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        order = transition_order(
            pk, serializer.validated_data["status"], request.user,
            serializer.validated_data.get("reason", ""),
        )
        return Response(OrderSerializer(self.get_queryset().get(pk=order.pk)).data)

    @action(detail=True, methods=["post"], url_path="cancel-delivery")
    def cancel_delivery(self, request, pk=None):
        reason = str(request.data.get("reason", "")).strip()
        order = cancel_delivered_order(pk, request.user, reason)
        return Response(OrderSerializer(self.get_queryset().get(pk=order.pk)).data)
