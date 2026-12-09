from rest_framework import serializers


class MLInsightsRequestSerializer(serializers.Serializer):
    workspace_id = serializers.IntegerField(required=False, min_value=1)
    project_id = serializers.IntegerField(required=False, min_value=1)
