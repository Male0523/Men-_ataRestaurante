from django.contrib.auth import password_validation
from django.contrib.auth.validators import UnicodeUsernameValidator
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers

from .models import User, UserAuditEvent


class StrictSerializer(serializers.Serializer):
    def to_internal_value(self, data):
        if isinstance(data, dict):
            unknown = set(data) - set(self.fields)
            if unknown:
                raise serializers.ValidationError({"detail": "La solicitud contiene campos no permitidos."})
        return super().to_internal_value(data)


def validate_new_password(password, confirmation, user):
    if password != confirmation:
        raise serializers.ValidationError({"password_confirmation": "Las contraseñas no coinciden."})
    try:
        password_validation.validate_password(password, user)
    except DjangoValidationError as error:
        raise serializers.ValidationError({"password": list(error.messages)})


class UserReadSerializer(serializers.ModelSerializer):
    full_name = serializers.CharField(source="get_full_name", read_only=True)
    role = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ("id", "full_name", "first_name", "last_name", "username", "email", "role",
                  "is_active", "is_archived", "is_superuser", "date_joined", "last_login", "must_change_password")
        read_only_fields = fields

    def get_role(self, user):
        return "Superadministradora" if user.is_superuser else "Administrador"


class UserFieldsSerializer(StrictSerializer):
    first_name = serializers.CharField(max_length=150)
    last_name = serializers.CharField(max_length=150)
    username = serializers.CharField(max_length=150, validators=[UnicodeUsernameValidator()])
    email = serializers.EmailField(max_length=254)

    def validate_username(self, value):
        matches = User.objects.filter(username__iexact=value)
        if self.instance:
            matches = matches.exclude(pk=self.instance.pk)
        if matches.exists():
            raise serializers.ValidationError("Este nombre de usuario ya existe.")
        return value

    def validate_email(self, value):
        value = value.lower()
        matches = User.objects.filter(email__iexact=value)
        if self.instance:
            matches = matches.exclude(pk=self.instance.pk)
        if matches.exists():
            raise serializers.ValidationError("Este correo ya existe.")
        return value


class UserCreateSerializer(UserFieldsSerializer):
    password = serializers.CharField(write_only=True, trim_whitespace=False)
    password_confirmation = serializers.CharField(write_only=True, trim_whitespace=False)
    is_active = serializers.BooleanField(default=True)

    def validate(self, attrs):
        candidate = User(**{key: attrs[key] for key in ("first_name", "last_name", "username", "email")})
        validate_new_password(attrs["password"], attrs["password_confirmation"], candidate)
        return attrs


class PasswordResetSerializer(StrictSerializer):
    password = serializers.CharField(write_only=True, trim_whitespace=False)
    password_confirmation = serializers.CharField(write_only=True, trim_whitespace=False)

    def validate(self, attrs):
        validate_new_password(attrs["password"], attrs["password_confirmation"], self.instance)
        return attrs


class PasswordChangeSerializer(PasswordResetSerializer):
    current_password = serializers.CharField(write_only=True, trim_whitespace=False)

    def validate(self, attrs):
        if not self.instance.check_password(attrs["current_password"]):
            raise serializers.ValidationError({"current_password": "La contraseña actual es incorrecta."})
        if self.instance.check_password(attrs["password"]):
            raise serializers.ValidationError({"password": "La nueva contraseña debe ser diferente."})
        return super().validate(attrs)


class UserAuditSerializer(serializers.ModelSerializer):
    actor_username = serializers.CharField(source="actor.username", read_only=True)
    target_username = serializers.CharField(source="target.username", read_only=True)

    class Meta:
        model = UserAuditEvent
        fields = ("id", "actor_username", "target_username", "action", "result", "created_at")
        read_only_fields = fields
