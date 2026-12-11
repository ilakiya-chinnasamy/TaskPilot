from django.db.models import Q
from rest_framework import generics, status
from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.views import TokenObtainPairView

from workspaces.models import Workspace, WorkspaceMembership
from workspaces.permissions import (
    ADMIN_ROLES,
    ClientAccessGate,
    get_workspace_role,
)
from .models import User
from .permissions import IsAnonymous
from .serializers import (
    ChangePasswordSerializer,
    CustomTokenObtainPairSerializer,
    RegisterSerializer,
    SelectableUserSerializer,
    UserSerializer,
)


class RegisterView(generics.CreateAPIView):
    serializer_class = RegisterSerializer
    permission_classes = [IsAnonymous]
    throttle_scope = "auth"


class CustomTokenObtainPairView(TokenObtainPairView):
    serializer_class = CustomTokenObtainPairSerializer
    throttle_scope = "auth"


class MeView(generics.RetrieveUpdateAPIView):
    serializer_class = UserSerializer
    permission_classes = [IsAuthenticated, ClientAccessGate]
    client_allowed_methods = {"GET"}

    def get_object(self):
        return self.request.user


class ChangePasswordView(APIView):
    permission_classes = [IsAuthenticated, ClientAccessGate]
    throttle_scope = "auth"

    def post(self, request):
        serializer = ChangePasswordSerializer(
            data=request.data, context={"request": request}
        )
        serializer.is_valid(raise_exception=True)
        request.user.set_password(serializer.validated_data["new_password"])
        request.user.save(update_fields=["password"])
        return Response({"detail": "Password updated successfully."})


class LogoutView(APIView):
    permission_classes = [IsAuthenticated, ClientAccessGate]

    def post(self, request):
        refresh_token = request.data.get("refresh")

        if not refresh_token:
            return Response(
                {"detail": "Refresh token is required."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            token = RefreshToken(refresh_token)

            if str(token["user_id"]) != str(request.user.pk):
                return Response(
                    {"detail": "Invalid refresh token."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            token.blacklist()

            return Response(
                {"detail": "Logged out successfully."},
                status=status.HTTP_205_RESET_CONTENT,
            )

        except TokenError:
            return Response(
                {"detail": "Invalid or expired refresh token."},
                status=status.HTTP_400_BAD_REQUEST,
            )


class ActiveUserSearchView(APIView):
    """Search active, login-capable users for admin project/workspace assignment."""

    permission_classes = [IsAuthenticated, ClientAccessGate]

    def get(self, request):
        workspace_id = request.query_params.get("workspace")
        if workspace_id not in (None, ""):
            if not str(workspace_id).isdecimal():
                return Response(
                    {"detail": "Invalid workspace ID."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            workspace = Workspace.objects.filter(pk=int(workspace_id)).first()
            role = get_workspace_role(request.user, workspace)
            if role not in ADMIN_ROLES:
                raise PermissionDenied(
                    "Only workspace administrators can search assignable users."
                )
        else:
            is_any_admin = (
                request.user.is_staff
                or Workspace.objects.filter(owner=request.user).exists()
                or WorkspaceMembership.objects.filter(
                    user=request.user, role__in=ADMIN_ROLES
                ).exists()
            )
            if not is_any_admin:
                raise PermissionDenied(
                    "Only workspace administrators can search assignable users."
                )

        search = (request.query_params.get("search") or "").strip()
        qs = User.objects.filter(is_active=True).order_by("username").exclude(
            workspace_memberships__role=WorkspaceMembership.Role.CLIENT
        ).distinct()
        if search:
            qs = qs.filter(
                Q(username__icontains=search)
                | Q(first_name__icontains=search)
                | Q(last_name__icontains=search)
                | Q(job_title__icontains=search)
            )

        eligible = [u for u in qs[:50] if u.has_usable_password()][:25]
        return Response(SelectableUserSerializer(eligible, many=True).data)
