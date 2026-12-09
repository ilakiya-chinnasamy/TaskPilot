
from rest_framework.routers import SimpleRouter

from .views import WorkspaceViewSet

router = SimpleRouter()
router.register("", WorkspaceViewSet, basename="workspace")

urlpatterns = router.urls
