from django.urls import path

from .views import AnalyticsOverviewView, ProjectAnalyticsView

urlpatterns = [
    path("overview/", AnalyticsOverviewView.as_view(), name="analytics-overview"),
    path(
        "projects/<int:project_id>/",
        ProjectAnalyticsView.as_view(),
        name="analytics-project",
    ),
]
