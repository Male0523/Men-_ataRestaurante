
import logging

from rest_framework import mixins, viewsets
from rest_framework.permissions import AllowAny, IsAdminUser
from rest_framework.exceptions import APIException
from boto3.exceptions import Boto3Error
from botocore.exceptions import BotoCoreError, ClientError

from .models import Category, Dish
from .serializers import CategorySerializer, DishSerializer


class ImageStorageUnavailable(APIException):
    status_code = 503
    default_detail = 'No se pudo guardar la fotografía. Intenta nuevamente.'


def save_dish(serializer):
    try:
        serializer.save()
    except (Boto3Error, BotoCoreError, ClientError, OSError):
        logging.getLogger('ata.storage').error('image_storage_unavailable')
        raise ImageStorageUnavailable() from None


class CategoryViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.CreateModelMixin,
    mixins.UpdateModelMixin,
    viewsets.GenericViewSet
):
    serializer_class = CategorySerializer

    def get_queryset(self):
        queryset = Category.objects.all()
        if not (self.request.user.is_authenticated and self.request.user.is_staff):
            queryset = queryset.filter(is_active=True)
        return queryset.order_by("name")

    def get_permissions(self):
        if self.action in ["list", "retrieve"]:
            return [AllowAny()]

        return [IsAdminUser()]


class DishViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.CreateModelMixin,
    mixins.UpdateModelMixin,
    viewsets.GenericViewSet
):
    serializer_class = DishSerializer

    def perform_create(self, serializer):
        save_dish(serializer)

    def perform_update(self, serializer):
        save_dish(serializer)

    def get_queryset(self):
        queryset = Dish.objects.select_related("category")

        if not (
            self.request.user.is_authenticated
            and self.request.user.is_staff
        ):
            queryset = queryset.filter(is_active=True)

        return queryset.order_by("name")

    def get_permissions(self):
        if self.action in ["list", "retrieve"]:
            return [AllowAny()]

        return [IsAdminUser()]
