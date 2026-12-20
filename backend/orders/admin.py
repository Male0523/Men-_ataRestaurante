from django.contrib import admin

from .models import Order, OrderHistory, OrderItem


class OrderItemInline(admin.TabularInline):
    model = OrderItem
    extra = 0
    can_delete = False
    readonly_fields = ["menu_item", "dish", "dish_id_snapshot", "name", "description", "image", "quantity", "unit_price", "subtotal", "notes"]

    def has_add_permission(self, request, obj=None):
        return False


class OrderHistoryInline(admin.TabularInline):
    model = OrderHistory
    extra = 0
    can_delete = False
    readonly_fields = ["event_type", "status_from", "status_to", "actor", "details", "at"]

    def has_add_permission(self, request, obj=None):
        return False


@admin.register(Order)
class OrderAdmin(admin.ModelAdmin):
    list_display = ["id", "customer_name", "phone", "status", "total", "created_at"]
    list_filter = ["status", "menu_date", "created_at"]
    search_fields = ["id", "customer_name", "phone"]
    inlines = [OrderItemInline, OrderHistoryInline]
    readonly_fields = [
        "id", "client_key", "menu", "menu_version", "menu_date", "customer_name", "phone",
        "delivery_address", "notes", "status", "total", "created_at", "updated_at", "delivered_at", "cancelled_at",
    ]

    def has_add_permission(self, request):
        return False

    def has_delete_permission(self, request, obj=None):
        return False
