from django.contrib.auth import update_session_auth_hash
from django.db import IntegrityError, transaction
from rest_framework.exceptions import PermissionDenied, ValidationError

from .models import User, UserAuditEvent


def audit(actor, target, action):
    UserAuditEvent.objects.create(actor=actor, target=target, action=action)


def _manageable(user_id, actor):
    try:
        target = User.objects.select_for_update().get(pk=user_id, is_staff=True)
    except User.DoesNotExist:
        from rest_framework.exceptions import NotFound
        raise NotFound("Administrador no encontrado.")
    if target.is_superuser or target.pk == actor.pk:
        raise PermissionDenied("La cuenta de superadministración está protegida.")
    return target


@transaction.atomic
def create_administrator(data, actor):
    try:
        with transaction.atomic():
            user = User.objects.create_user(
                username=data["username"], email=data["email"], password=data["password"],
                first_name=data["first_name"], last_name=data["last_name"],
                is_active=data["is_active"], is_staff=True, is_superuser=False,
                must_change_password=True,
            )
    except IntegrityError:
        raise ValidationError({"detail": "El usuario o correo ya existe."})
    audit(actor, user, UserAuditEvent.Action.CREATE)
    return user


@transaction.atomic
def edit_administrator(user_id, data, actor):
    user = _manageable(user_id, actor)
    for field, value in data.items():
        setattr(user, field, value)
    try:
        with transaction.atomic():
            user.save(update_fields=list(data))
    except IntegrityError:
        raise ValidationError({"detail": "El usuario o correo ya existe."})
    audit(actor, user, UserAuditEvent.Action.EDIT)
    return user


@transaction.atomic
def set_account_state(user_id, action, actor):
    user = _manageable(user_id, actor)
    if action == UserAuditEvent.Action.ACTIVATE:
        if user.is_archived:
            raise ValidationError({"detail": "Una cuenta dada de baja no puede activarse."})
        user.is_active = True
    else:
        user.is_active = False
        user.session_version += 1
        if action == UserAuditEvent.Action.ARCHIVE:
            user.is_archived = True
    user.save(update_fields=["is_active", "is_archived", "session_version"])
    audit(actor, user, action)
    return user


@transaction.atomic
def reset_password(user_id, password, actor):
    user = _manageable(user_id, actor)
    if user.is_archived:
        raise ValidationError({"detail": "La cuenta está dada de baja."})
    if user.check_password(password):
        raise ValidationError({"password": "La contraseña temporal debe ser diferente."})
    user.set_password(password)
    user.must_change_password = True
    user.session_version += 1
    user.save(update_fields=["password", "must_change_password", "session_version"])
    audit(actor, user, UserAuditEvent.Action.RESET)
    return user


@transaction.atomic
def change_own_password(request, current_password, password):
    user = User.objects.select_for_update().get(pk=request.user.pk)
    if not user.is_active or not user.is_staff or not user.check_password(current_password):
        raise ValidationError({"current_password": "La contraseña actual es incorrecta."})
    if user.check_password(password):
        raise ValidationError({"password": "La nueva contraseña debe ser diferente."})
    user.set_password(password)
    user.must_change_password = False
    user.session_version += 1
    user.save(update_fields=["password", "must_change_password", "session_version"])
    audit(user, user, UserAuditEvent.Action.PASSWORD_CHANGE)
    update_session_auth_hash(request, user)
    return user
