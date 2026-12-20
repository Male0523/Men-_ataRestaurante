
from django.urls import path

from . import views


urlpatterns = [
    path("csrf/", views.csrf_token, name="csrf-token"),
    path("session/", views.session_status, name="session-status"),
    path("login/", views.login_view, name="api-login"),
    path("logout/", views.logout_view, name="api-logout"),
]
