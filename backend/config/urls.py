
from django.contrib import admin
from django.urls import path, include
from django.conf import settings
from django.conf.urls.static import static
from .infrastructure_views import (
    health,
    legacy_media,
    staging_db_diagnostic,
    staging_media,
    public_staging_media,
)

urlpatterns = [
    path("health/", health, name="health"),
    path("admin/", admin.site.urls),
    path("api/", include("catalog.urls")),
    path("api/", include("menus.urls")),
    path("api/", include("orders.urls")),
    path("api/", include("inventory.urls")),
    path("api/", include("reports.urls")),
    path("api/auth/", include("accounts.urls")),
]

if settings.PRODUCTION:
    urlpatterns.append(path("media/<path:path>", legacy_media, name="legacy-media"))

if settings.DJANGO_ENV == 'staging':
    urlpatterns.append(
        path(
            'api/__staging_db_diagnostic/',
            staging_db_diagnostic,
            name='staging-db-diagnostic',
        )
    )
    urlpatterns.append(path('api/__staging_media/<path:path>', staging_media, name='staging-media'))
    urlpatterns.append(path('api/__public_staging_media/<path:path>', public_staging_media, name='public-staging-media'))

if settings.DEBUG:
    urlpatterns += static(
        settings.MEDIA_URL,
        document_root=settings.MEDIA_ROOT
    )
