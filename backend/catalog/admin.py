
from django.contrib import admin
from .models import Category, Dish


@admin.register(Category)
class CategoryAdmin(admin.ModelAdmin):
    list_display = ("name", "is_active", "created_at", "updated_at")
    list_filter = ("is_active",)
    search_fields = ("name", "description")
    list_editable = ("is_active",)


@admin.register(Dish)
class DishAdmin(admin.ModelAdmin):
    list_display = (
        "name",
        "category",
        "price",
        "is_active",
        "updated_at",
    )
    list_filter = ("category", "is_active")
    search_fields = ("name", "description", "category__name")
    list_editable = ("price", "is_active")
    autocomplete_fields = ("category",)
    readonly_fields = ("created_at", "updated_at")
    fieldsets = (
        ("Información del plato", {
            "fields": ("name", "description", "category")
        }),
        ("Precio y fotografía", {
            "fields": ("price", "image")
        }),
        ("Disponibilidad", {
            "fields": ("is_active",)
        }),
        ("Registro", {
            "fields": ("created_at", "updated_at")
        }),
    )
