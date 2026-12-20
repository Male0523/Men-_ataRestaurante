
from django.contrib import admin
from django.urls import path, include
from django.conf import settings
from django.conf.urls.static import static
from .infrastructure_views import health, legacy_media

urlpatterns = [
    path("health/", health, name="health"),
    path("admin/", admin.site.urls),
    path("api/", include("catalog.urls")),
    path("api/", include("menus.urls")),
    path("api/", include("orders.urls")),
    path("api/", include("inventory.urls")),
    path("api/", include("reports.urls")),
    path("api/auth/", include("accounts.urls")),
    path("api-auth/", include("rest_framework.urls")),
]

if settings.PRODUCTION:
    urlpatterns.append(path("media/<path:path>", legacy_media, name="legacy-media"))

if settings.DEBUG:
    urlpatterns += static(
        settings.MEDIA_URL,
        document_root=settings.MEDIA_ROOT
    )
