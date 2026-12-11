from rest_framework import serializers


class AnalyzeInsightsRequestSerializer(serializers.Serializer):
    workspace_id = serializers.IntegerField(required=False, allow_null=True, min_value=1)
    project_id = serializers.IntegerField(required=False, allow_null=True, min_value=1)


class AssistantHistoryMessageSerializer(serializers.Serializer):
    role = serializers.ChoiceField(choices=("user", "assistant"))
    content = serializers.CharField(max_length=2000)


class AskFollowupRequestSerializer(serializers.Serializer):
    question = serializers.CharField(max_length=2000, trim_whitespace=True)
    previous_interaction_id = serializers.CharField(
        required=False, allow_blank=True, allow_null=True, max_length=255
    )
    history = serializers.ListField(
        child=AssistantHistoryMessageSerializer(),
        required=False,
        max_length=10,
    )
    workspace_id = serializers.IntegerField(required=False, allow_null=True, min_value=1)
    project_id = serializers.IntegerField(required=False, allow_null=True, min_value=1)


class TaskBreakdownRequestSerializer(serializers.Serializer):
    project_id = serializers.IntegerField(min_value=1)
    goal = serializers.CharField(max_length=2000, trim_whitespace=True)
    context = serializers.CharField(
        required=False, allow_blank=True, default="", max_length=4000
    )


class ProjectPlanPreviewRequestSerializer(serializers.Serializer):
    workspace_id = serializers.IntegerField(min_value=1)
    title = serializers.CharField(max_length=150, trim_whitespace=True)
    description = serializers.CharField(max_length=4000, trim_whitespace=True)
    expected_completion_period = serializers.CharField(max_length=80, trim_whitespace=True)
    team_size = serializers.IntegerField(min_value=1, max_value=50)
    category = serializers.CharField(
        required=False, allow_blank=True, default="", max_length=80, trim_whitespace=True
    )
    member_ids = serializers.ListField(
        child=serializers.IntegerField(min_value=1),
        required=False,
        allow_empty=True,
    )


class ApprovedPlanTaskSerializer(serializers.Serializer):
    title = serializers.CharField(max_length=200, trim_whitespace=True)
    description = serializers.CharField(
        required=False, allow_blank=True, default="", max_length=4000
    )
    priority = serializers.ChoiceField(choices=("low", "medium", "high"), default="medium")
    start_date = serializers.DateField(required=False, allow_null=True)
    due_date = serializers.DateField(required=False, allow_null=True)
    assignee_id = serializers.IntegerField(required=False, allow_null=True, min_value=1)
    subtasks = serializers.ListField(
        child=serializers.CharField(max_length=200, trim_whitespace=True),
        required=False,
        default=list,
        max_length=10,
    )

    def validate(self, attrs):
        start_date = attrs.get("start_date")
        due_date = attrs.get("due_date")
        if start_date and due_date and start_date > due_date:
            raise serializers.ValidationError(
                {"due_date": "Task due date cannot be earlier than start date."}
            )
        return attrs


class ApprovedPlanMilestoneSerializer(serializers.Serializer):
    title = serializers.CharField(max_length=150, trim_whitespace=True)
    description = serializers.CharField(
        required=False,
        allow_blank=True,
        default="",
        max_length=1000,
    )
    target_date = serializers.DateField(required=False, allow_null=True)


class ProjectPlanApproveRequestSerializer(serializers.Serializer):
    workspace_id = serializers.IntegerField(min_value=1)
    name = serializers.CharField(max_length=150, trim_whitespace=True)
    description = serializers.CharField(
        required=False, allow_blank=True, default="", max_length=4000
    )
    status = serializers.ChoiceField(
        choices=("planning", "in_progress", "completed"), default="planning"
    )
    priority = serializers.ChoiceField(
        choices=("low", "medium", "high"), default="medium"
    )
    start_date = serializers.DateField(required=False, allow_null=True)
    due_date = serializers.DateField(required=False, allow_null=True)
    members = serializers.ListField(
        child=serializers.IntegerField(min_value=1),
        required=False,
        default=list,
    )
    milestones = ApprovedPlanMilestoneSerializer(
        many=True,
        required=False,
        default=list,
        max_length=10,
    )
    tasks = serializers.ListField(
        child=ApprovedPlanTaskSerializer(),
        min_length=1,
        max_length=30,
    )

    def validate(self, attrs):
        start_date = attrs.get("start_date")
        due_date = attrs.get("due_date")
        if start_date and due_date and start_date > due_date:
            raise serializers.ValidationError(
                {"due_date": "Project due date cannot be earlier than start date."}
            )
        return attrs
