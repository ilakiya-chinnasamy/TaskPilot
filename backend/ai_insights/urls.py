from django.urls import path

from .views import (
    AnalyzeInsightsView,
    AskInsightsView,
    InsightsStatusView,
    MLInsightsView,
    TaskBreakdownView,
)

urlpatterns = [
    path("status/", InsightsStatusView.as_view(), name="insights-status"),
    path("ml/", MLInsightsView.as_view(), name="insights-ml"),
    path("analyze/", AnalyzeInsightsView.as_view(), name="insights-analyze"),
    path("ask/", AskInsightsView.as_view(), name="insights-ask"),
    path("breakdown/", TaskBreakdownView.as_view(), name="insights-breakdown"),
]
