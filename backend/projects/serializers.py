from rest_framework import serializers

from accounts.models import User
from accounts.serializers import SelectableUserSerializer
from tasks.models import Task
from workspaces.models import WorkspaceMembership
from .models import ClientUpdate, Project, ProjectMilestone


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
    client_user_ids = set(
        WorkspaceMembership.objects.filter(
            user_id__in=ordered_ids,
            role=WorkspaceMembership.Role.CLIENT,
        ).values_list("user_id", flat=True)
    )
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
        if uid in client_user_ids:
            raise serializers.ValidationError(
                f"Client account '{user.username}' cannot be added as a project member."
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
            "show_risk_to_client",
            "share_task_list_with_client",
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
            users = list(
                project.members.exclude(workspace_memberships__role="client")
            )
        else:
            users = list(
                project.workspace.members.exclude(workspace_memberships__role="client")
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


class ClientProjectMilestoneSerializer(serializers.ModelSerializer):
    class Meta:
        model = ProjectMilestone
        fields = ["title", "status", "due_date"]


class ClientUpdateAuthorNameMixin:
    def get_author_name(self, obj):
        if obj.author is None:
            return "Former team member"
        return obj.author.get_full_name().strip() or obj.author.get_username()


class ClientProjectUpdateSerializer(
    ClientUpdateAuthorNameMixin,
    serializers.ModelSerializer,
):
    author_name = serializers.SerializerMethodField()

    class Meta:
        model = ClientUpdate
        fields = ["title", "message", "author_name", "created_at"]


class ClientTaskSerializer(serializers.Serializer):
    title = serializers.CharField()
    status = serializers.CharField()
    due_date = serializers.DateField(allow_null=True)


class ClientProjectSerializer(serializers.ModelSerializer):
    progress = serializers.SerializerMethodField()
    task_counts = serializers.SerializerMethodField()
    milestones = ClientProjectMilestoneSerializer(many=True, read_only=True)
    updates = ClientProjectUpdateSerializer(
        source="client_updates", many=True, read_only=True
    )
    tasks = serializers.SerializerMethodField()
    delay_risk = serializers.SerializerMethodField()
    delay_risk_reason = serializers.SerializerMethodField()

    class Meta:
        model = Project
        fields = [
            "name",
            "description",
            "status",
            "due_date",
            "progress",
            "task_counts",
            "milestones",
            "delay_risk",
            "delay_risk_reason",
            "updates",
            "tasks",
        ]

    def to_representation(self, instance):
        data = super().to_representation(instance)
        if not instance.show_risk_to_client:
            data.pop("delay_risk")
            data.pop("delay_risk_reason")
        if not instance.share_task_list_with_client:
            data.pop("tasks")
        return data

    def get_progress(self, project):
        tasks = list(project.tasks.all())
        return round(
            sum(task.status == Task.Status.DONE for task in tasks) * 100 / len(tasks)
        ) if tasks else 0

    def get_task_counts(self, project):
        counts = {status: 0 for status, _ in Task.Status.choices}
        for task in project.tasks.all():
            counts[task.status] += 1
        return counts

    def get_tasks(self, project):
        return ClientTaskSerializer(project.tasks.all(), many=True).data

    def _risk(self, project):
        cache = self.context.setdefault("_client_project_risk", {})
        if project.pk not in cache:
            import pandas as pd

            from ai_insights.ml_services import (
                _features_for_project,
                _risk_reasons,
            )
            from django.utils import timezone

            package = self.context["model_package"]
            tasks = list(project.tasks.all())
            row, context = _features_for_project(project, tasks, timezone.localdate())
            frame = pd.DataFrame(
                [{name: row[name] for name in package["features"]}],
                columns=package["features"],
            )
            estimator = package["model"]
            risk = str(estimator.predict(frame)[0])
            reasons = _risk_reasons(
                row,
                context,
                package,
                package["reference_values"],
            )
            if risk == "low":
                reason = "Current project signals indicate a low delay risk."
            else:
                details = "; ".join(item["text"] for item in reasons[:2])
                reason = (
                    f"{risk.title()} delay risk is associated with {details}."
                    if details
                    else f"Current project signals indicate {risk} delay risk."
                )
            cache[project.pk] = (risk, reason)
        return cache[project.pk]

    def get_delay_risk(self, project):
        if not project.show_risk_to_client:
            return None
        return self._risk(project)[0]

    def get_delay_risk_reason(self, project):
        if not project.show_risk_to_client:
            return None
        return self._risk(project)[1]


class ClientAccessSerializer(serializers.Serializer):
    user_id = serializers.IntegerField(source="user.id", read_only=True)
    username = serializers.CharField(source="user.username", read_only=True)
    email = serializers.EmailField(source="user.email", read_only=True)


class ProjectMilestoneSerializer(serializers.ModelSerializer):
    class Meta:
        model = ProjectMilestone
        fields = ["id", "title", "status", "due_date"]


class ClientUpdateSerializer(
    ClientUpdateAuthorNameMixin,
    serializers.ModelSerializer,
):
    title = serializers.CharField(max_length=150, allow_blank=False, trim_whitespace=True)
    message = serializers.CharField(allow_blank=False, trim_whitespace=True)
    author_name = serializers.SerializerMethodField()

    class Meta:
        model = ClientUpdate
        fields = ["id", "title", "message", "author_name", "created_at"]
        read_only_fields = ["id", "created_at"]
