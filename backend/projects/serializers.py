from rest_framework import serializers

from .models import Project


class ProjectSerializer(serializers.ModelSerializer):
    progress = serializers.SerializerMethodField()
    total_tasks = serializers.SerializerMethodField()
    done_tasks = serializers.SerializerMethodField()
    workspace_name = serializers.CharField(source="workspace.name", read_only=True)

    class Meta:
        model = Project
        fields = [
            "id",
            "workspace",
            "workspace_name",
            "name",
            "description",
            "status",
            "start_date",
            "due_date",
            "progress",
            "total_tasks",
            "done_tasks",
            "created_by",
            "created_at",
        ]
        read_only_fields = ["created_by"]

    def validate_workspace(self, workspace):
        user = self.context["request"].user
        if not workspace.members.filter(pk=user.pk).exists():
            raise serializers.ValidationError("You are not a member.")
        if self.instance and self.instance.workspace != workspace:
            raise serializers.ValidationError("Workspace cannot change.")
        return workspace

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

    def get_progress(self, project):
        total = self.get_total_tasks(project)
        if not total:
            return 0
        done = self.get_done_tasks(project)
        return round(done * 100 / total)
