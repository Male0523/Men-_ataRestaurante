from django.contrib import admin

from .models import Menu, MenuAuthorizationRequest, MenuHistory, MenuItem


class MenuItemInline(admin.TabularInline):
    model = MenuItem
    extra = 0
    autocomplete_fields = ["dish"]
    readonly_fields = ["dish", "position", "name", "description", "price", "image", "image_position", "is_special", "is_active", "menu_available"]
    can_delete = False

    def has_add_permission(self, request, obj=None):
        return False


class MenuAuthorizationRequestInline(admin.TabularInline):
    model = MenuAuthorizationRequest
    extra = 0
    readonly_fields = ["status", "requested_at", "decided_at", "reason"]
    can_delete = False


class MenuHistoryInline(admin.TabularInline):
    model = MenuHistory
    extra = 0
    readonly_fields = ["event_type", "at", "details"]
    can_delete = False


@admin.register(Menu)
class MenuAdmin(admin.ModelAdmin):
    list_display = ["date", "version", "title", "status", "authorized", "scheduled_at"]
    list_filter = ["status", "authorized", "date"]
    search_fields = ["title", "items__name"]
    inlines = [MenuItemInline, MenuAuthorizationRequestInline, MenuHistoryInline]
    readonly_fields = ["date", "version", "title", "notes", "status", "authorized", "authorized_at", "requested_at", "published_at", "scheduled_at", "replaced_by", "created_at", "updated_at"]

    def has_add_permission(self, request):
        return False

    def has_delete_permission(self, request, obj=None):
        return False
