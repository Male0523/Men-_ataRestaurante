from django.urls import path

from .views import DailyInventoryView, InventoryAdjustmentView, ManualReservationActionView, ManualReservationListCreateView, ManualSaleView, PublicInventoryAvailabilityView


urlpatterns = [
    path("inventory/availability/", PublicInventoryAvailabilityView.as_view(), name="inventory-public-availability"),
    path("inventory/daily/", DailyInventoryView.as_view(), name="inventory-daily"),
    path("inventory/adjust/", InventoryAdjustmentView.as_view(), name="inventory-adjust"),
    path("inventory/manual-sales/", ManualSaleView.as_view(), name="inventory-manual-sale"),
    path("inventory/reservations/", ManualReservationListCreateView.as_view(), name="inventory-reservation-create"),
    path("inventory/reservations/<int:reservation_id>/<str:action>/", ManualReservationActionView.as_view(), name="inventory-reservation-action"),
]
