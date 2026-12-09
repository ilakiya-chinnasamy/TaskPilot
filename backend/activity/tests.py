from rest_framework.test import APITestCase

from accounts.models import User
from workspaces.models import Workspace
from .models import Activity


class ActivityTests(APITestCase):
    def test_login_required(self):
        response = self.client.get("/api/activity/")
        self.assertEqual(response.status_code, 401)

    def test_activity_scoped_to_workspace_and_non_member_404(self):
        owner = User.objects.create_user("owner", "o@example.com", "pw")
        outsider = User.objects.create_user("outsider", "x@example.com", "pw")
        ws = Workspace.objects.create(name="Core", owner=owner)
        Activity.log(ws, owner, "Created workspace: Core")

        self.client.force_authenticate(owner)
        res = self.client.get(f"/api/activity/?workspace={ws.id}")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data["count"], 1)
        self.assertEqual(res.data["results"][0]["username"], "owner")

        self.client.force_authenticate(outsider)
        forbidden_res = self.client.get(f"/api/activity/?workspace={ws.id}")
        self.assertEqual(forbidden_res.status_code, 404)
