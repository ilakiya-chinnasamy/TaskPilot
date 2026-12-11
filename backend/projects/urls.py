from rest_framework.routers import SimpleRouter

from django.urls import path

from .views import (
    ClientProjectAccessView,
    ClientUpdateView,
    ProjectViewSet,
)

router = SimpleRouter()
router.register("", ProjectViewSet, basename="project")

urlpatterns = [
    path(
        "<int:project_id>/client-access/",
        ClientProjectAccessView.as_view(),
        name="project-client-access",
    ),
    path(
        "<int:project_id>/client-access/<int:user_id>/",
        ClientProjectAccessView.as_view(),
        name="project-client-access-delete",
    ),
    path(
        "<int:project_id>/client-updates/",
        ClientUpdateView.as_view(),
        name="project-client-updates",
    ),
] + router.urls
