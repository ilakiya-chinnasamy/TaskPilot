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
