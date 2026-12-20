
import json

from django.contrib.auth import authenticate, get_user_model, login, logout
from django.http import JsonResponse
from django.middleware.csrf import get_token
from django.views.decorators.csrf import ensure_csrf_cookie, csrf_protect
from django.views.decorators.http import require_GET, require_POST
from rest_framework.permissions import BasePermission, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from django.db.models import Q

from .models import UserAuditEvent
from .serializers import (
    PasswordChangeSerializer, PasswordResetSerializer, UserAuditSerializer,
    UserCreateSerializer, UserFieldsSerializer, UserReadSerializer,
)
from . import services
from .login_guard import guarded_login


User = get_user_model()


@require_GET
@ensure_csrf_cookie
def csrf_token(request):
    return JsonResponse({"csrfToken": get_token(request)})


@require_GET
def session_status(request):
    if not request.user.is_authenticated or not request.user.is_active or not request.user.is_staff:
        return JsonResponse({"authenticated": False})

    return JsonResponse({
        "authenticated": True,
        "username": request.user.username,
        "is_staff": request.user.is_staff,
        "is_superuser": request.user.is_superuser,
        "must_change_password": request.user.must_change_password,
    })


@require_POST
@csrf_protect
def login_view(request):
    try:
        data = json.loads(request.body)
    except (json.JSONDecodeError, UnicodeDecodeError):
        return JsonResponse(
            {"detail": "Solicitud no válida."},
            status=400
        )

    if not isinstance(data, dict):
        return JsonResponse(
            {"detail": "Solicitud no válida."},
            status=400
        )

    identifier = data.get("username", "")
    password = data.get("password", "")

    if not isinstance(identifier, str) or not isinstance(password, str):
        return JsonResponse(
            {"detail": "Solicitud no válida."},
            status=400
        )

    identifier = identifier.strip()

    if not identifier or not password:
        return JsonResponse(
            {"detail": "Usuario y contraseña son obligatorios."},
            status=400
        )

    if "@" in identifier:
        account = User.objects.filter(email__iexact=identifier).only("username").first()
        if account:
            identifier = account.username

    def authenticate_admin():
        user = authenticate(request, username=identifier, password=password)
        return user if user and user.is_active and user.is_staff else None

    user, retry = guarded_login(request, identifier, authenticate_admin)
    if retry:
        response = JsonResponse({"detail": "Demasiados intentos. Espera antes de volver a intentar."}, status=429)
        response["Retry-After"] = str(retry)
        return response

    if user is None:
        return JsonResponse(
            {"detail": "Credenciales incorrectas o acceso no autorizado."},
            status=401
        )

    login(request, user)

    return JsonResponse({
        "authenticated": True,
        "username": user.username,
        "is_staff": user.is_staff,
        "is_superuser": user.is_superuser,
        "must_change_password": user.must_change_password,
    })


@require_POST
@csrf_protect
def logout_view(request):
    logout(request)
    return JsonResponse({"authenticated": False})


class IsSuperAdministrator(BasePermission):
    def has_permission(self, request, view):
        user = request.user
        return bool(user.is_authenticated and user.is_active and user.is_staff and
                    user.is_superuser and not user.must_change_password)


class AdministratorListView(APIView):
    permission_classes = [IsSuperAdministrator]

    def get(self, request):
        users = User.objects.filter(is_staff=True).order_by("username")
        search = request.query_params.get("search", "").strip()
        if search:
            users = users.filter(Q(first_name__icontains=search) | Q(last_name__icontains=search) |
                                 Q(username__icontains=search) | Q(email__icontains=search))
        status = request.query_params.get("status")
        if status in ("active", "inactive"):
            users = users.filter(is_active=status == "active")
        elif status:
            return Response({"detail": "Filtro de estado no válido."}, status=400)
        return Response({
            "users": UserReadSerializer(users, many=True).data,
            "counts": {
                "active": User.objects.filter(is_staff=True, is_active=True).count(),
                "inactive": User.objects.filter(is_staff=True, is_active=False).count(),
            },
        })

    def post(self, request):
        serializer = UserCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = services.create_administrator(serializer.validated_data, request.user)
        return Response(UserReadSerializer(user).data, status=201)


class AdministratorDetailView(APIView):
    permission_classes = [IsSuperAdministrator]

    def get(self, request, pk):
        from django.shortcuts import get_object_or_404
        user = get_object_or_404(User, pk=pk, is_staff=True)
        return Response(UserReadSerializer(user).data)

    def patch(self, request, pk):
        from django.shortcuts import get_object_or_404
        user = get_object_or_404(User, pk=pk, is_staff=True)
        serializer = UserFieldsSerializer(user, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        if not serializer.validated_data:
            return Response({"detail": "No hay datos para modificar."}, status=400)
        user = services.edit_administrator(pk, serializer.validated_data, request.user)
        return Response(UserReadSerializer(user).data)


class AdministratorActionView(APIView):
    permission_classes = [IsSuperAdministrator]
    actions = {
        "activate": UserAuditEvent.Action.ACTIVATE,
        "deactivate": UserAuditEvent.Action.DEACTIVATE,
        "archive": UserAuditEvent.Action.ARCHIVE,
    }

    def post(self, request, pk, action):
        if action == "reset-password":
            from django.shortcuts import get_object_or_404
            user = get_object_or_404(User, pk=pk, is_staff=True)
            serializer = PasswordResetSerializer(user, data=request.data)
            serializer.is_valid(raise_exception=True)
            user = services.reset_password(pk, serializer.validated_data["password"], request.user)
        elif action in self.actions:
            if request.data:
                return Response({"detail": "Esta acción no admite campos adicionales."}, status=400)
            user = services.set_account_state(pk, self.actions[action], request.user)
        else:
            return Response({"detail": "Acción no válida."}, status=404)
        return Response(UserReadSerializer(user).data)


class AdministratorAuditView(APIView):
    permission_classes = [IsSuperAdministrator]

    def get(self, request):
        events = UserAuditEvent.objects.select_related("actor", "target").order_by("-id")
        before = request.query_params.get("before")
        if before:
            if not before.isascii() or not before.isdecimal() or len(before) > 18:
                return Response({"detail": "Cursor de historial no válido."}, status=400)
            events = events.filter(pk__lt=int(before))
        rows = list(events[:101])
        return Response({
            "results": UserAuditSerializer(rows[:100], many=True).data,
            "next_before": rows[99].pk if len(rows) > 100 else None,
        })


class ChangePasswordView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        if not request.user.is_active or not request.user.is_staff:
            return Response({"detail": "Acceso administrativo requerido."}, status=403)
        serializer = PasswordChangeSerializer(request.user, data=request.data)
        serializer.is_valid(raise_exception=True)
        services.change_own_password(request, serializer.validated_data["current_password"], serializer.validated_data["password"])
        return Response({"detail": "Contraseña actualizada."})
