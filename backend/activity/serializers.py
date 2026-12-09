from rest_framework import serializers

from .models import Activity


class ActivitySerializer(serializers.ModelSerializer):
    username = serializers.CharField(
        source="user.username", read_only=True, default="System"
    )
    workspace_name = serializers.CharField(
        source="workspace.name", read_only=True
    )

    class Meta:
        model = Activity
        fields = [
            "id",
            "workspace",
            "workspace_name",
            "user",
            "username",
            "action",
            "created_at",
        ]
