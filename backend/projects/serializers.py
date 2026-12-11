from rest_framework import serializers

from accounts.models import User
from accounts.serializers import SelectableUserSerializer
from tasks.models import Task
from workspaces.models import WorkspaceMembership
from .models import ClientUpdate, Project, ProjectClientAccess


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
        if user.workspace_memberships.filter(role=WorkspaceMembership.Role.CLIENT).exists():
            raise serializers.ValidationError(
                f"User '{user.username}' is a client and cannot be assigned as a team member."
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
            "milestones",
            "show_risk_to_client",
            "share_task_list_with_client",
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
        read_only_fields = [
            "created_by",
            "restrict_to_members",
            "milestones",
        ]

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
            users = list(
                project.members.exclude(
                    workspace_memberships__role=WorkspaceMembership.Role.CLIENT
                ).distinct()
            )
        else:
            users = list(
                project.workspace.members.exclude(
                    workspace_memberships__role=WorkspaceMembership.Role.CLIENT
                ).distinct()
            )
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


class ClientProjectAccessSerializer(serializers.ModelSerializer):
    username = serializers.CharField(source="user.username", read_only=True)
    email = serializers.EmailField(source="user.email", read_only=True)
    full_name = serializers.SerializerMethodField()

    class Meta:
        model = ProjectClientAccess
        fields = ["id", "user", "username", "email", "full_name", "created_at"]
        read_only_fields = fields

    def get_full_name(self, obj):
        return obj.user.get_full_name().strip()


class ClientAccessInviteSerializer(serializers.Serializer):
    username = serializers.CharField(required=False, allow_blank=False, trim_whitespace=True)
    email = serializers.EmailField(required=False, allow_blank=False)

    def validate(self, attrs):
        if bool(attrs.get("username")) == bool(attrs.get("email")):
            raise serializers.ValidationError(
                "Provide exactly one of username or email."
            )
        return attrs


class ClientUpdateSerializer(serializers.ModelSerializer):
    class Meta:
        model = ClientUpdate
        fields = ["id", "title", "message", "created_at"]
        read_only_fields = fields


class ClientUpdateCreateSerializer(serializers.Serializer):
    title = serializers.CharField(max_length=150, trim_whitespace=True)
    message = serializers.CharField(max_length=10000, trim_whitespace=True)


class ClientTaskSerializer(serializers.ModelSerializer):
    class Meta:
        model = Task
        fields = ["title", "status", "due_date"]


class ClientProjectSerializer(serializers.ModelSerializer):
    progress_percent = serializers.SerializerMethodField()
    task_counts = serializers.SerializerMethodField()
    milestones = serializers.SerializerMethodField()
    delay_risk = serializers.SerializerMethodField()
    client_updates = ClientUpdateSerializer(many=True, read_only=True)
    tasks = serializers.SerializerMethodField()

    class Meta:
        model = Project
        fields = [
            "id",
            "name",
            "description",
            "status",
            "due_date",
            "progress_percent",
            "task_counts",
            "milestones",
            "delay_risk",
            "client_updates",
            "tasks",
        ]
        read_only_fields = fields

    def to_representation(self, instance):
        data = super().to_representation(instance)
        if not instance.show_risk_to_client:
            data.pop("delay_risk", None)
        if not instance.share_task_list_with_client:
            data.pop("tasks", None)
        return data

    def get_progress_percent(self, project):
        total = getattr(project, "client_total_tasks_count", 0)
        done = getattr(project, "client_done_tasks_count", 0)
        return round(done * 100 / total) if total else 0

    def get_task_counts(self, project):
        return {
            "todo": getattr(project, "client_todo_count", 0),
            "in_progress": getattr(project, "client_in_progress_count", 0),
            "review": getattr(project, "client_review_count", 0),
            "done": getattr(project, "client_done_tasks_count", 0),
        }

    def get_milestones(self, project):
        milestones = project.milestones if isinstance(project.milestones, list) else []
        public_milestones = []
        for milestone in milestones:
            if not isinstance(milestone, dict) or not isinstance(
                milestone.get("title"), str
            ):
                continue
            public_milestones.append(
                {
                    "title": milestone["title"],
                    "description": milestone.get("description", ""),
                    "target_date": milestone.get("target_date"),
                }
            )
        return public_milestones

    def get_delay_risk(self, project):
        if not project.show_risk_to_client:
            return None
        risk_for_project = self.context.get("client_risk_for_project")
        if risk_for_project is None:
            return None
        return risk_for_project(project)

    def get_tasks(self, project):
        if not project.share_task_list_with_client:
            return []
        tasks = project.tasks.all().order_by("due_date", "id")
        return ClientTaskSerializer(tasks, many=True).data
