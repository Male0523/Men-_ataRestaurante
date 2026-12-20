from django.contrib.auth.models import AbstractUser
from django.db import models


class User(AbstractUser):
    """
    Usuario administrativo de ATA Cocina Oculta.
    Los clientes no necesitan cuentas para realizar pedidos.
    """

    email = models.EmailField(
        unique=True,
        verbose_name="correo electr?nico"
    )

    class Meta:
        verbose_name = "usuario"
        verbose_name_plural = "usuarios"

    def __str__(self):
        return self.username
