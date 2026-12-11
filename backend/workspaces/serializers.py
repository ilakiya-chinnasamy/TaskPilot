from rest_framework import serializers

from accounts.serializers import UserSerializer
from .models import Workspace, WorkspaceMembership
from .permissions import get_workspace_role


class WorkspaceMemberSerializer(serializers.ModelSerializer):
    id = serializers.IntegerField(source="user.id", read_only=True)
    membership_id = serializers.IntegerField(source="id", read_only=True)
    username = serializers.CharField(source="user.username", read_only=True)
    email = serializers.EmailField(source="user.email", read_only=True)
    first_name = serializers.CharField(source="user.first_name", read_only=True)
    last_name = serializers.CharField(source="user.last_name", read_only=True)
    job_title = serializers.CharField(source="user.job_title", read_only=True)

    class Meta:
        model = WorkspaceMembership
        fields = [
            "id",
            "membership_id",
            "username",
            "email",
            "first_name",
            "last_name",
            "job_title",
            "role",
            "joined_at",
        ]


class WorkspaceSerializer(serializers.ModelSerializer):
    owner = UserSerializer(read_only=True)
    members = serializers.SerializerMethodField()
    my_role = serializers.SerializerMethodField()
    projects_count = serializers.SerializerMethodField()

    class Meta:
        model = Workspace
        fields = [
            "id",
            "name",
            "owner",
            "my_role",
            "projects_count",
            "members",
            "created_at",
        ]

    def get_my_role(self, obj):
        request = self.context.get("request")
        if not request or not request.user.is_authenticated:
            return None
        return get_workspace_role(request.user, obj)

    def get_members(self, obj):
        memberships = obj.memberships.exclude(role=WorkspaceMembership.Role.CLIENT)
        return WorkspaceMemberSerializer(memberships, many=True).data

    def get_projects_count(self, obj):
        annotated = getattr(obj, "projects_count", None)
        if annotated is not None:
            return annotated
        return obj.projects.count()
