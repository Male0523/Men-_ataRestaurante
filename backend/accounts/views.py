
import json

from django.contrib.auth import authenticate, get_user_model, login, logout
from django.http import JsonResponse
from django.middleware.csrf import get_token
from django.views.decorators.csrf import ensure_csrf_cookie, csrf_protect
from django.views.decorators.http import require_GET, require_POST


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

    user = authenticate(
        request,
        username=identifier,
        password=password
    )

    if user is None and "@" in identifier:
        account = User.objects.filter(email__iexact=identifier).first()

        if account:
            user = authenticate(
                request,
                username=account.username,
                password=password
            )

    if user is None or not user.is_active or not user.is_staff:
        return JsonResponse(
            {"detail": "Credenciales incorrectas o acceso no autorizado."},
            status=401
        )

    login(request, user)

    return JsonResponse({
        "authenticated": True,
        "username": user.username,
        "is_staff": user.is_staff,
    })


@require_POST
@csrf_protect
def logout_view(request):
    logout(request)
    return JsonResponse({"authenticated": False})
