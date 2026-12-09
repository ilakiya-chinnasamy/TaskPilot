from collections import deque

from rest_framework import serializers

from .models import Task


class TaskSummarySerializer(serializers.ModelSerializer):
    class Meta:
        model = Task
        fields = ["id", "title", "status", "priority", "due_date"]


class TaskSerializer(serializers.ModelSerializer):
    project_name = serializers.CharField(source="project.name", read_only=True)
    workspace_id = serializers.IntegerField(source="project.workspace_id", read_only=True)
    assignee_username = serializers.CharField(
        source="assignee.username", read_only=True, default=None
    )
    created_by_username = serializers.CharField(
        source="created_by.username", read_only=True, default=None
    )
    subtasks_count = serializers.SerializerMethodField()
    completed_subtasks_count = serializers.SerializerMethodField()
    blocked_by_details = TaskSummarySerializer(
        source="blocked_by", many=True, read_only=True
    )
    is_blocked = serializers.SerializerMethodField()

    class Meta:
        model = Task
        fields = [
            "id",
            "project",
            "project_name",
            "workspace_id",
            "parent",
            "blocked_by",
            "blocked_by_details",
            "is_blocked",
            "title",
            "description",
            "status",
            "priority",
            "due_date",
            "estimated_hours",
            "assignee",
            "assignee_username",
            "created_by",
            "created_by_username",
            "subtasks_count",
            "completed_subtasks_count",
            "completed_at",
            "created_at",
        ]
        read_only_fields = ["created_by", "completed_at"]

    def get_subtasks_count(self, obj):
        prefetched = getattr(obj, "_prefetched_objects_cache", {}).get("subtasks")
        if prefetched is not None:
            return len(prefetched)
        return obj.subtasks.count()

    def get_completed_subtasks_count(self, obj):
        prefetched = getattr(obj, "_prefetched_objects_cache", {}).get("subtasks")
        if prefetched is not None:
            return sum(1 for sub in prefetched if sub.status == Task.Status.DONE)
        return obj.subtasks.filter(status=Task.Status.DONE).count()

    def get_is_blocked(self, obj):
        blockers = obj.blocked_by.all()
        return any(blocker.status != Task.Status.DONE for blocker in blockers)

    def validate_estimated_hours(self, value):
        if value is not None and (value < 0 or value > 1000):
            raise serializers.ValidationError(
                "Estimated hours must be between 0 and 1000."
            )
        return value

    def _has_dependency_cycle(self, task_id, candidate_blockers, workspace_id):
        if not task_id or not candidate_blockers:
            return False

        workspace_tasks = Task.objects.filter(
            project__workspace_id=workspace_id
        ).prefetch_related("blocked_by")
        graph = {
            t.id: [b.id for b in t.blocked_by.all()]
            for t in workspace_tasks
        }
        graph[task_id] = [b.id for b in candidate_blockers]

        visited = set()
        queue = deque(graph[task_id])
        while queue:
            current_id = queue.popleft()
            if current_id == task_id:
                return True
            if current_id in visited:
                continue
            visited.add(current_id)
            queue.extend(graph.get(current_id, []))
        return False

    def validate(self, attrs):
        user = self.context["request"].user
        old = self.instance
        project = attrs.get("project", old.project if old else None)
        if project is None:
            raise serializers.ValidationError({"project": "Project is required."})

        members = project.workspace.members

        if old and project != old.project:
            raise serializers.ValidationError({"project": "Project cannot change."})
        if not members.filter(pk=user.pk).exists():
            raise serializers.ValidationError({"project": "You are not a member."})

        assignee = attrs.get("assignee", old.assignee if old else None)
        if assignee and not members.filter(pk=assignee.pk).exists():
            raise serializers.ValidationError(
                {"assignee": "Assignee is not a member."}
            )

        parent = attrs.get("parent", old.parent if old else None)
        if parent is not None:
            if parent.project_id != project.id:
                raise serializers.ValidationError(
                    {"parent": "Subtask parent must belong to the same project."}
                )
            if old and parent.id == old.id:
                raise serializers.ValidationError(
                    {"parent": "A task cannot be its own parent."}
                )
            cursor = parent
            seen = {old.id} if old else set()
            while cursor is not None:
                if cursor.id in seen:
                    raise serializers.ValidationError(
                        {"parent": "Circular subtask hierarchy is not allowed."}
                    )
                seen.add(cursor.id)
                cursor = cursor.parent

        has_blocked_by = "blocked_by" in attrs
        blockers = (
            list(attrs["blocked_by"])
            if has_blocked_by
            else (list(old.blocked_by.all()) if old else [])
        )

        for blocker in blockers:
            if old and blocker.id == old.id:
                raise serializers.ValidationError(
                    {"blocked_by": "A task cannot be blocked by itself."}
                )
            if blocker.project.workspace_id != project.workspace_id:
                raise serializers.ValidationError(
                    {"blocked_by": "Blocking tasks must belong to the same workspace."}
                )

        if old and has_blocked_by and self._has_dependency_cycle(
            old.id, blockers, project.workspace_id
        ):
            raise serializers.ValidationError(
                {"blocked_by": "Circular dependency detected."}
            )

        effective_status = attrs.get("status", old.status if old else Task.Status.TODO)
        if effective_status == Task.Status.DONE:
            incomplete_blockers = [
                b.title for b in blockers if b.status != Task.Status.DONE
            ]
            if incomplete_blockers:
                raise serializers.ValidationError(
                    {
                        "status": (
                            "Cannot mark task as done while blocked by incomplete tasks: "
                            + ", ".join(incomplete_blockers)
                        )
                    }
                )

        return attrs


class BulkTaskUpdateSerializer(serializers.Serializer):
    task_ids = serializers.ListField(
        child=serializers.IntegerField(min_value=1),
        min_length=1,
        max_length=100,
    )
    status = serializers.ChoiceField(choices=Task.Status.choices, required=False)
    priority = serializers.ChoiceField(choices=Task.Priority.choices, required=False)
    assignee = serializers.IntegerField(required=False, allow_null=True, min_value=1)
