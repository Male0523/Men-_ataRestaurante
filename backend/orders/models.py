import uuid
from decimal import Decimal

from django.conf import settings
from django.core.validators import MinValueValidator
from django.db import models


def make_order_code():
    return f"ORD-{uuid.uuid4().hex[:14].upper()}"


class Order(models.Model):
    class Origin(models.TextChoices):
        PUBLIC = "public", "Público"
        MANUAL = "manual", "Manual"

    class Status(models.TextChoices):
        PENDING = "Pendiente de confirmación", "Pendiente de confirmación"
        CONFIRMED = "Confirmado", "Confirmado"
        PREPARING = "En preparación", "En preparación"
        DELIVERED = "Entregado", "Entregado"
        CANCELLED = "Cancelado", "Cancelado"

    id = models.CharField(primary_key=True, max_length=24, default=make_order_code, editable=False)
    client_key = models.UUIDField(unique=True, db_index=True)
    origin = models.CharField(max_length=10, choices=Origin.choices, default=Origin.PUBLIC, db_index=True)
    manual_reservation = models.OneToOneField(
        "inventory.ManualReservation", null=True, blank=True, on_delete=models.PROTECT,
        related_name="order",
    )
    customer_reference = models.CharField(max_length=120, blank=True)
    menu = models.ForeignKey("menus.Menu", on_delete=models.PROTECT, related_name="orders")
    menu_version = models.PositiveIntegerField()
    menu_date = models.DateField(db_index=True)
    customer_name = models.CharField(max_length=120)
    phone = models.CharField(max_length=25)
    delivery_address = models.CharField(max_length=250)
    notes = models.TextField(blank=True, max_length=1000)
    status = models.CharField(max_length=40, choices=Status.choices, default=Status.PENDING, db_index=True)
    total = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0.00"), validators=[MinValueValidator(Decimal("0"))])
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    updated_at = models.DateTimeField(auto_now=True)
    delivered_at = models.DateTimeField(blank=True, null=True)
    cancelled_at = models.DateTimeField(blank=True, null=True)

    class Meta:
        ordering = ["-created_at", "id"]

    def __str__(self):
        return f"{self.id} · {self.customer_name} · {self.status}"


class OrderItem(models.Model):
    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name="items")
    menu_item = models.ForeignKey("menus.MenuItem", on_delete=models.PROTECT, related_name="order_snapshots")
    dish = models.ForeignKey("catalog.Dish", blank=True, null=True, on_delete=models.SET_NULL, related_name="order_snapshots")
    dish_id_snapshot = models.PositiveBigIntegerField()
    name = models.CharField(max_length=150)
    description = models.TextField(blank=True)
    image = models.CharField(max_length=600, blank=True)
    quantity = models.PositiveSmallIntegerField(validators=[MinValueValidator(1)])
    unit_price = models.DecimalField(max_digits=10, decimal_places=2, validators=[MinValueValidator(Decimal("0"))])
    subtotal = models.DecimalField(max_digits=12, decimal_places=2, validators=[MinValueValidator(Decimal("0"))])
    notes = models.CharField(max_length=300, blank=True)

    class Meta:
        ordering = ["id"]

    def __str__(self):
        return f"{self.quantity} × {self.name}"


class OrderHistory(models.Model):
    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name="history")
    event_type = models.CharField(max_length=80)
    status_from = models.CharField(max_length=40, blank=True)
    status_to = models.CharField(max_length=40, blank=True)
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, blank=True, null=True, on_delete=models.SET_NULL, related_name="order_events")
    details = models.JSONField(default=dict, blank=True)
    at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["at", "id"]

    def __str__(self):
        return f"{self.order_id} · {self.event_type}"
