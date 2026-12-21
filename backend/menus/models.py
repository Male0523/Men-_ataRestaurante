from decimal import Decimal

from django.core.validators import MinValueValidator
from django.db import models
from django.db.models import Q


class Menu(models.Model):
    class Status(models.TextChoices):
        DRAFT = "Borrador", "Borrador"
        PENDING = "Pendiente de autorización", "Pendiente de autorización"
        REJECTED = "Rechazado", "Rechazado"
        SCHEDULED = "Aprobado y programado", "Aprobado y programado"
        PUBLISHED = "Publicado", "Publicado"
        FINISHED = "Finalizado", "Finalizado"
        RETIRED = "Retirado", "Retirado"
        REPLACED = "Reemplazado", "Reemplazado"

    date = models.DateField(db_index=True, verbose_name="fecha de vigencia")
    version = models.PositiveIntegerField(default=1)
    title = models.CharField(max_length=180, verbose_name="título")
    notes = models.TextField(blank=True, verbose_name="descripción")
    status = models.CharField(max_length=32, choices=Status.choices, default=Status.DRAFT)
    authorized = models.BooleanField(default=False)
    authorized_at = models.DateTimeField(blank=True, null=True)
    requested_at = models.DateTimeField(blank=True, null=True)
    published_at = models.DateTimeField(blank=True, null=True)
    scheduled_at = models.DateTimeField(blank=True, null=True)
    replaced_by = models.ForeignKey(
        "self", blank=True, null=True, on_delete=models.PROTECT,
        related_name="replaced_versions",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-date", "-version"]
        constraints = [
            models.UniqueConstraint(fields=["date", "version"], name="menu_unique_date_version"),
            models.UniqueConstraint(
                fields=["date"], condition=Q(status="Pendiente de autorización"),
                name="menu_single_pending_per_date",
            ),
        ]

    def __str__(self):
        return f"{self.title} · {self.date} · v{self.version}"

    @property
    def menu_date_id(self):
        return f"ata-menu:{self.date.isoformat()}"


class MenuItem(models.Model):
    menu = models.ForeignKey(Menu, on_delete=models.CASCADE, related_name="items")
    dish = models.ForeignKey("catalog.Dish", on_delete=models.PROTECT, related_name="menu_snapshots")
    image_asset = models.ForeignKey(
        "catalog.DishImageAsset", null=True, blank=True, on_delete=models.PROTECT,
        related_name="menu_snapshots", editable=False,
    )
    position = models.PositiveSmallIntegerField(default=0)
    name = models.CharField(max_length=150, verbose_name="nombre publicado")
    description = models.TextField(blank=True, verbose_name="descripción publicada")
    price = models.DecimalField(max_digits=10, decimal_places=2, validators=[MinValueValidator(Decimal("0"))])
    image = models.CharField(max_length=600, blank=True, verbose_name="URL de fotografía publicada")
    image_position = models.CharField(max_length=10, default="center")
    is_special = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True)
    menu_available = models.BooleanField(default=True)

    class Meta:
        ordering = ["position", "id"]
        constraints = [models.UniqueConstraint(fields=["menu", "dish"], name="menu_item_unique_dish")]


class MenuAuthorizationRequest(models.Model):
    class Status(models.TextChoices):
        PENDING = "Pendiente", "Pendiente"
        APPROVED = "Aprobada", "Aprobada"
        REJECTED = "Rechazada", "Rechazada"
        REPLACED = "Reemplazada", "Reemplazada"
        WITHDRAWN = "Retirada", "Retirada"

    menu = models.ForeignKey(Menu, on_delete=models.PROTECT, related_name="authorization_requests")
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.PENDING)
    requested_at = models.DateTimeField(auto_now_add=True)
    decided_at = models.DateTimeField(blank=True, null=True)
    reason = models.TextField(blank=True)

    class Meta:
        ordering = ["-requested_at", "-id"]
        constraints = [
            models.UniqueConstraint(
                fields=["menu"], condition=Q(status="Pendiente"),
                name="menu_single_pending_authorization",
            ),
        ]


class MenuHistory(models.Model):
    menu = models.ForeignKey(Menu, on_delete=models.PROTECT, related_name="history")
    event_type = models.CharField(max_length=100)
    details = models.JSONField(default=dict, blank=True)
    at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["at", "id"]
