from django.http import HttpResponseForbidden, JsonResponse


class PasswordChangeRequiredMiddleware:
    allowed_paths = {
        "/api/auth/csrf/", "/api/auth/session/", "/api/auth/login/",
        "/api/auth/logout/", "/api/auth/password/change/",
    }

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        user = request.user
        if user.is_authenticated and user.must_change_password and request.path not in self.allowed_paths:
            if request.path.startswith("/api/"):
                return JsonResponse({
                    "detail": "Debes cambiar tu contraseña antes de continuar.",
                    "code": "password_change_required",
                }, status=403)
            return HttpResponseForbidden("Debes cambiar tu contraseña antes de continuar.")
        return self.get_response(request)
