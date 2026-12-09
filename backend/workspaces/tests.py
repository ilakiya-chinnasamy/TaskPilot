from rest_framework.test import APITestCase

from accounts.models import User
from .models import Workspace, WorkspaceMembership


class WorkspaceTests(APITestCase):
    def test_other_users_cannot_see_workspace(self):
        owner = User.objects.create_user("owner", "o@example.com", "pw")
        other = User.objects.create_user("other", "x@example.com", "pw")

        self.client.force_authenticate(owner)
        response = self.client.post("/api/workspaces/", {"name": "Team A"})
        self.assertEqual(response.status_code, 201)
        ws_id = response.data["id"]

        self.client.force_authenticate(other)
        list_res = self.client.get("/api/workspaces/")
        self.assertEqual(list_res.status_code, 200)
        self.assertEqual(list_res.data["results"], [])

        detail_res = self.client.get(f"/api/workspaces/{ws_id}/")
        self.assertEqual(detail_res.status_code, 404)

    def test_roles_and_member_management(self):
        owner = User.objects.create_user("owner", "o@example.com", "pw")
        admin = User.objects.create_user("admin_u", "a@example.com", "pw")
        viewer = User.objects.create_user("viewer_u", "v@example.com", "pw")
        extra = User.objects.create_user("extra_u", "e@example.com", "pw")

        self.client.force_authenticate(owner)
        create_res = self.client.post("/api/workspaces/", {"name": "Core"})
        ws_id = create_res.data["id"]
        self.assertEqual(create_res.data["my_role"], "owner")

        # Owner adds admin and viewer
        add_admin = self.client.post(
            f"/api/workspaces/{ws_id}/add_member/",
            {"username": "admin_u", "role": "admin"},
        )
        self.assertEqual(add_admin.status_code, 200)
        self.assertEqual(admin.notifications.count(), 1)

        add_viewer = self.client.post(
            f"/api/workspaces/{ws_id}/add_member/",
            {"username": "viewer_u", "role": "viewer"},
        )
        self.assertEqual(add_viewer.status_code, 200)

        # Viewer cannot edit or add members
        self.client.force_authenticate(viewer)
        self.assertEqual(
            self.client.patch(
                f"/api/workspaces/{ws_id}/", {"name": "Hacked"}
            ).status_code,
            403,
        )
        self.assertEqual(
            self.client.post(
                f"/api/workspaces/{ws_id}/add_member/", {"username": "extra_u"}
            ).status_code,
            403,
        )

        # Admin can rename and manage members, but cannot delete workspace
        self.client.force_authenticate(admin)
        self.assertEqual(
            self.client.patch(
                f"/api/workspaces/{ws_id}/", {"name": "Core Renamed"}
            ).status_code,
            200,
        )
        self.assertEqual(
            self.client.post(
                f"/api/workspaces/{ws_id}/add_member/",
                {"username": "extra_u", "role": "member"},
            ).status_code,
            200,
        )
        self.assertEqual(
            self.client.patch(
                f"/api/workspaces/{ws_id}/update_member_role/",
                {"username": "extra_u", "role": "viewer"},
            ).status_code,
            200,
        )
        ws = Workspace.objects.get(pk=ws_id)
        self.assertEqual(
            WorkspaceMembership.objects.get(workspace=ws, user=extra).role, "viewer"
        )
        self.assertEqual(
            self.client.delete(f"/api/workspaces/{ws_id}/").status_code, 403
        )

        # Owner can delete workspace
        self.client.force_authenticate(owner)
        self.assertEqual(
            self.client.delete(f"/api/workspaces/{ws_id}/").status_code, 204
        )
