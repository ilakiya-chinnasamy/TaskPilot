from django.urls import path

from .views import (
    AnalyzeInsightsView,
    AskInsightsView,
    InsightsStatusView,
    TaskBreakdownView,
)

urlpatterns = [
    path("status/", InsightsStatusView.as_view(), name="insights-status"),
    path("analyze/", AnalyzeInsightsView.as_view(), name="insights-analyze"),
    path("ask/", AskInsightsView.as_view(), name="insights-ask"),
    path("breakdown/", TaskBreakdownView.as_view(), name="insights-breakdown"),
]
