from rest_framework import serializers

from accounts.models import User
from accounts.serializers import SelectableUserSerializer
from workspaces.models import WorkspaceMembership
from .models import Project


def validate_registered_active_users(user_ids):
    """Validate submitted user IDs against active, login-capable Django users."""
    if user_ids is None:
        return None
    if not isinstance(user_ids, list):
        raise serializers.ValidationError("Members must be provided as a list of user IDs.")

    seen = set()
    ordered_ids = []
    for raw_id in user_ids:
        try:
            uid = int(raw_id)
        except (TypeError, ValueError):
            raise serializers.ValidationError(f"Invalid user ID: {raw_id!r}.")
        if uid <= 0:
            raise serializers.ValidationError(f"Invalid user ID: {raw_id!r}.")
        if uid not in seen:
            seen.add(uid)
            ordered_ids.append(uid)

    if not ordered_ids:
        return []

    users_by_id = {u.id: u for u in User.objects.filter(id__in=ordered_ids)}
    validated = []
    for uid in ordered_ids:
        user = users_by_id.get(uid)
        if user is None:
            raise serializers.ValidationError(
                f"User with ID {uid} does not exist."
            )
        if not user.is_active or not user.has_usable_password():
            raise serializers.ValidationError(
                f"User '{user.username}' is not an active, login-capable account."
            )
        validated.append(user)
    return validated


class ProjectSerializer(serializers.ModelSerializer):
    progress = serializers.SerializerMethodField()
    total_tasks = serializers.SerializerMethodField()
    done_tasks = serializers.SerializerMethodField()
    pending_tasks = serializers.SerializerMethodField()
    workspace_name = serializers.CharField(source="workspace.name", read_only=True)
    members = serializers.ListField(
        child=serializers.IntegerField(min_value=1),
        write_only=True,
        required=False,
    )
    member_details = serializers.SerializerMethodField()

    class Meta:
        model = Project
        fields = [
            "id",
            "workspace",
            "workspace_name",
            "name",
            "description",
            "status",
            "priority",
            "start_date",
            "due_date",
            "members",
            "member_details",
            "restrict_to_members",
            "progress",
            "total_tasks",
            "done_tasks",
            "pending_tasks",
            "created_by",
            "created_at",
        ]
        read_only_fields = ["created_by", "restrict_to_members"]

    def validate_workspace(self, workspace):
        user = self.context["request"].user
        if not workspace.members.filter(pk=user.pk).exists():
            raise serializers.ValidationError("You are not a member.")
        if self.instance and self.instance.workspace != workspace:
            raise serializers.ValidationError("Workspace cannot change.")
        return workspace

    def validate_members(self, value):
        return validate_registered_active_users(value)

    def validate(self, attrs):
        start_date = attrs.get(
            "start_date", self.instance.start_date if self.instance else None
        )
        due_date = attrs.get(
            "due_date", self.instance.due_date if self.instance else None
        )
        if start_date and due_date and start_date > due_date:
            raise serializers.ValidationError(
                {"due_date": "Due date cannot be earlier than start date."}
            )
        return attrs

    def _sync_members(self, project, validated_members):
        for member in validated_members:
            WorkspaceMembership.objects.get_or_create(
                workspace=project.workspace,
                user=member,
                defaults={"role": WorkspaceMembership.Role.MEMBER},
            )
        project.members.set(validated_members)
        if not project.restrict_to_members:
            project.restrict_to_members = True
            project.save(update_fields=["restrict_to_members"])

    def create(self, validated_data):
        members = validated_data.pop("members", None)
        project = super().create(validated_data)
        if members is not None:
            self._sync_members(project, members)
        return project

    def update(self, instance, validated_data):
        members = validated_data.pop("members", None)
        project = super().update(instance, validated_data)
        if members is not None:
            self._sync_members(project, members)
        return project

    def get_member_details(self, project):
        if project.restrict_to_members:
            users = list(project.members.all())
        else:
            users = list(project.workspace.members.all())
        return SelectableUserSerializer(users, many=True).data

    def get_total_tasks(self, project):
        annotated = getattr(project, "total_tasks_count", None)
        if annotated is not None:
            return annotated
        return project.tasks.count()

    def get_done_tasks(self, project):
        annotated = getattr(project, "done_tasks_count", None)
        if annotated is not None:
            return annotated
        return project.tasks.filter(status="done").count()

    def get_pending_tasks(self, project):
        return max(self.get_total_tasks(project) - self.get_done_tasks(project), 0)

    def get_progress(self, project):
        total = self.get_total_tasks(project)
        if not total:
            return 0
        done = self.get_done_tasks(project)
        return round(done * 100 / total)
