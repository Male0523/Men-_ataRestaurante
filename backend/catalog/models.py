
from decimal import Decimal

from django.core.validators import MinValueValidator
from django.db import models


class Category(models.Model):
    name = models.CharField(
        max_length=100,
        unique=True,
        verbose_name="nombre"
    )
    description = models.TextField(
        blank=True,
        verbose_name="descripción"
    )
    is_active = models.BooleanField(
        default=True,
        verbose_name="activa"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "categoría"
        verbose_name_plural = "categorías"
        ordering = ["name"]

    def __str__(self):
        return self.name


class Dish(models.Model):
    name = models.CharField(
        max_length=150,
        verbose_name="nombre"
    )
    description = models.TextField(
        blank=True,
        verbose_name="descripción"
    )
    price = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.01"))],
        verbose_name="precio"
    )
    image = models.ImageField(
        upload_to="dishes/%Y/%m/",
        blank=True,
        null=True,
        verbose_name="fotografía"
    )
    image_position = models.CharField(
        max_length=10,
        choices=[("top", "Arriba"), ("center", "Centro"), ("bottom", "Abajo")],
        default="center",
        verbose_name="encuadre de fotografía",
    )
    category = models.ForeignKey(
        Category,
        on_delete=models.PROTECT,
        related_name="dishes",
        verbose_name="categoría"
    )
    is_active = models.BooleanField(
        default=True,
        verbose_name="activo"
    )
    is_special = models.BooleanField(
        default=False,
        verbose_name="plato especial"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "plato"
        verbose_name_plural = "platos"
        ordering = ["name"]

    def __str__(self):
        return self.name
