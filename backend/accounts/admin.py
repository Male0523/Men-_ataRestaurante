from django.contrib import admin
from django.contrib.auth.admin import UserAdmin
from .models import User
from .admin_auth import GuardedAdminAuthenticationForm

admin.site.login_form = GuardedAdminAuthenticationForm


@admin.register(User)
class CustomUserAdmin(UserAdmin):
    model = User

    list_display = (
        "username",
        "email",
        "first_name",
        "last_name",
        "is_staff",
        "is_active",
    )

    search_fields = ("username", "email", "first_name", "last_name")

    ordering = ("username",)

    fieldsets = UserAdmin.fieldsets + (
        ("Informaci?n de ATA", {"fields": ()}),
    )

    def has_view_permission(self, request, obj=None):
        return request.user.is_active and request.user.is_superuser

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False
