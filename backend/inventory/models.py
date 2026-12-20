import uuid

from django.conf import settings
from django.core.validators import MinValueValidator
from django.db import models
from django.db.models import Q


class InventoryDay(models.Model):
    date = models.DateField(unique=True, db_index=True)
    menu = models.ForeignKey("menus.Menu", on_delete=models.PROTECT, related_name="inventory_days")
    menu_version = models.PositiveIntegerField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-date"]

    def __str__(self):
        return f"Inventario {self.date} · v{self.menu_version}"


class DailyInventory(models.Model):
    day = models.ForeignKey(InventoryDay, on_delete=models.PROTECT, related_name="balances")
    dish = models.ForeignKey("catalog.Dish", on_delete=models.PROTECT, related_name="daily_inventory")
    dish_id_snapshot = models.PositiveBigIntegerField()
    dish_name = models.CharField(max_length=150)
    prepared = models.PositiveIntegerField(default=0)
    manual_sold = models.PositiveIntegerField(default=0)
    order_sold = models.PositiveIntegerField(default=0)
    waste = models.PositiveIntegerField(default=0)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["dish_name", "id"]
        constraints = [
            models.UniqueConstraint(fields=["day", "dish"], name="inventory_unique_day_dish"),
            models.CheckConstraint(condition=Q(prepared__gte=0), name="inventory_prepared_nonnegative"),
            models.CheckConstraint(condition=Q(manual_sold__gte=0), name="inventory_manual_sold_nonnegative"),
            models.CheckConstraint(condition=Q(order_sold__gte=0), name="inventory_order_sold_nonnegative"),
            models.CheckConstraint(condition=Q(waste__gte=0), name="inventory_waste_nonnegative"),
        ]

    def __str__(self):
        return f"{self.dish_name} · {self.day.date}"


class ManualReservation(models.Model):
    class Status(models.TextChoices):
        ACTIVE = "Activa", "Activa"
        COMPLETED = "Entregada", "Entregada"
        CANCELLED = "Cancelada", "Cancelada"

    client_key = models.UUIDField(default=uuid.uuid4, unique=True, editable=False)
    day = models.ForeignKey(InventoryDay, on_delete=models.PROTECT, related_name="manual_reservations")
    dish = models.ForeignKey("catalog.Dish", on_delete=models.PROTECT, related_name="manual_reservations")
    dish_name = models.CharField(max_length=150)
    customer_reference = models.CharField(max_length=120)
    quantity = models.PositiveIntegerField(validators=[MinValueValidator(1)])
    allocated_quantity = models.PositiveIntegerField(default=0)
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.ACTIVE)
    notes = models.TextField(blank=True, max_length=500)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="manual_inventory_reservations")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    completed_at = models.DateTimeField(null=True, blank=True)
    cancelled_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["created_at", "id"]
        constraints = [
            models.CheckConstraint(condition=Q(quantity__gte=1), name="manual_reservation_positive_quantity"),
            models.CheckConstraint(condition=Q(allocated_quantity__gte=0), name="manual_reservation_nonnegative_allocated"),
            models.CheckConstraint(condition=Q(allocated_quantity__lte=models.F("quantity")), name="manual_reservation_allocated_within_quantity"),
        ]


class OrderReservation(models.Model):
    class Status(models.TextChoices):
        RESERVED = "Reservada", "Reservada"
        SOLD = "Vendida", "Vendida"
        RELEASED = "Liberada", "Liberada"
        REVERSED = "Revertida", "Revertida"

    order = models.ForeignKey("orders.Order", on_delete=models.PROTECT, related_name="inventory_reservations")
    day = models.ForeignKey(InventoryDay, on_delete=models.PROTECT, related_name="order_reservations")
    dish = models.ForeignKey("catalog.Dish", on_delete=models.PROTECT, related_name="order_reservations")
    dish_name = models.CharField(max_length=150)
    quantity = models.PositiveIntegerField(validators=[MinValueValidator(1)])
    status = models.CharField(max_length=12, choices=Status.choices)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["id"]
        constraints = [models.UniqueConstraint(fields=["order", "day", "dish"], name="inventory_unique_order_reservation")]


class InventoryMovement(models.Model):
    class Type(models.TextChoices):
        PREPARATION = "Preparación", "Preparación"
        RESERVATION = "Reserva", "Reserva"
        RELEASE = "Liberación de reserva", "Liberación de reserva"
        SALE = "Venta", "Venta"
        CANCELLATION = "Cancelación", "Cancelación"
        WASTE = "Desperdicio", "Desperdicio"
        ADJUSTMENT = "Ajuste manual", "Ajuste manual"
        CORRECTION = "Corrección de operación", "Corrección de operación"

    day = models.ForeignKey(InventoryDay, on_delete=models.PROTECT, related_name="movements")
    balance = models.ForeignKey(DailyInventory, on_delete=models.PROTECT, related_name="movements")
    dish = models.ForeignKey("catalog.Dish", on_delete=models.PROTECT, related_name="inventory_movements")
    movement_type = models.CharField(max_length=32, choices=Type.choices)
    quantity = models.PositiveIntegerField(validators=[MinValueValidator(1)])
    delta_prepared = models.IntegerField(default=0)
    delta_reserved = models.IntegerField(default=0)
    delta_sold = models.IntegerField(default=0)
    delta_waste = models.IntegerField(default=0)
    order = models.ForeignKey("orders.Order", null=True, blank=True, on_delete=models.SET_NULL, related_name="inventory_movements")
    manual_reservation = models.ForeignKey(ManualReservation, null=True, blank=True, on_delete=models.SET_NULL, related_name="movements")
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="inventory_movements")
    reason = models.CharField(max_length=500, blank=True)
    operation_key = models.UUIDField(null=True, blank=True, unique=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-created_at", "-id"]

    def __str__(self):
        return f"{self.movement_type} · {self.dish} · {self.quantity}"
