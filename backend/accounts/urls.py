from django.urls import path
from rest_framework_simplejwt.views import TokenRefreshView

from .views import (
    ActiveUserSearchView,
    ChangePasswordView,
    CustomTokenObtainPairView,
    LogoutView,
    MeView,
    RegisterView,
)

urlpatterns = [
    path("register/", RegisterView.as_view(), name="register"),
    path("login/", CustomTokenObtainPairView.as_view(), name="login"),
    path("refresh/", TokenRefreshView.as_view(), name="refresh"),
    path("me/", MeView.as_view(), name="me"),
    path("users/", ActiveUserSearchView.as_view(), name="user-search"),
    path("change-password/", ChangePasswordView.as_view(), name="change-password"),
    path("logout/", LogoutView.as_view(), name="logout"),
]
