
from django.urls import path

from . import views


urlpatterns = [
    path("csrf/", views.csrf_token, name="csrf-token"),
    path("session/", views.session_status, name="session-status"),
    path("login/", views.login_view, name="api-login"),
    path("logout/", views.logout_view, name="api-logout"),
    path("password/change/", views.ChangePasswordView.as_view(), name="change-password"),
    path("users/", views.AdministratorListView.as_view(), name="admin-users"),
    path("users/audit/", views.AdministratorAuditView.as_view(), name="admin-user-audit"),
    path("users/<int:pk>/", views.AdministratorDetailView.as_view(), name="admin-user-detail"),
    path("users/<int:pk>/<str:action>/", views.AdministratorActionView.as_view(), name="admin-user-action"),
]
