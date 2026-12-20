from django.contrib.auth.models import AbstractUser
from django.db import models
from django.utils.crypto import salted_hmac


class User(AbstractUser):
    """
    Usuario administrativo de ATA Cocina Oculta.
    Los clientes no necesitan cuentas para realizar pedidos.
    """

    email = models.EmailField(
        unique=True,
        verbose_name="correo electr?nico"
    )
    must_change_password = models.BooleanField(default=False)
    session_version = models.PositiveBigIntegerField(default=0, editable=False)
    is_archived = models.BooleanField(default=False, editable=False)

    def _get_session_auth_hash(self, secret=None):
        # Preserve existing sessions until an account is explicitly revoked.
        if not self.session_version:
            return super()._get_session_auth_hash(secret=secret)
        return salted_hmac(
            "accounts.User.session_auth_hash",
            f"{self.password}:{self.session_version}",
            secret=secret,
            algorithm="sha256",
        ).hexdigest()

    class Meta:
        verbose_name = "usuario"
        verbose_name_plural = "usuarios"

    def __str__(self):
        return self.username


class UserAuditEvent(models.Model):
    class Action(models.TextChoices):
        CREATE = "create", "Creación"
        EDIT = "edit", "Edición"
        ACTIVATE = "activate", "Activación"
        DEACTIVATE = "deactivate", "Desactivación"
        ARCHIVE = "archive", "Baja"
        RESET = "reset_password", "Restablecimiento de contraseña"
        PASSWORD_CHANGE = "change_password", "Cambio de contraseña"

    actor = models.ForeignKey(User, on_delete=models.PROTECT, related_name="performed_user_events")
    target = models.ForeignKey(User, on_delete=models.PROTECT, related_name="user_events")
    action = models.CharField(max_length=32, choices=Action.choices)
    result = models.CharField(max_length=16, default="success", editable=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-id"]


class LoginAttemptBucket(models.Model):
    """Shared, pseudonymous login throttling state."""

    key = models.CharField(max_length=64, primary_key=True)
    failures = models.PositiveIntegerField(default=0)
    window_started = models.DateTimeField()
    blocked_until = models.DateTimeField(null=True, blank=True)
    updated_at = models.DateTimeField(auto_now=True, db_index=True)


class PublicRateBucket(models.Model):
    """Shared, pseudonymous rate limit for public API requests."""

    key = models.CharField(max_length=64, primary_key=True)
    count = models.PositiveIntegerField(default=0)
    window_started = models.DateTimeField(db_index=True)
