from rest_framework.test import APITestCase

from accounts.models import User
from activity.models import Activity
from workspaces.models import Workspace, WorkspaceMembership


class ProjectTests(APITestCase):
    def setUp(self):
        self.owner = User.objects.create_user("owner", "o@example.com", "pw")
        self.admin = User.objects.create_user("admin", "a@example.com", "pw")
        self.member = User.objects.create_user("member", "m@example.com", "pw")
        self.viewer = User.objects.create_user("viewer", "v@example.com", "pw")
        self.outsider = User.objects.create_user("outsider", "x@example.com", "pw")

        self.workspace = Workspace.objects.create(name="A", owner=self.owner)
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.admin, role="admin"
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.member, role="member"
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.viewer, role="viewer"
        )

    def test_admin_can_create_update_delete_project_and_logs_activity(self):
        self.client.force_authenticate(self.admin)
        data = {
            "workspace": self.workspace.id,
            "name": "Website",
            "start_date": "2026-12-01",
            "due_date": "2026-12-30",
        }
        res = self.client.post("/api/projects/", data)
        self.assertEqual(res.status_code, 201)
        self.assertEqual(res.data["progress"], 0)
        self.assertEqual(res.data["start_date"], "2026-12-01")
        project_id = res.data["id"]

        upd = self.client.patch(
            f"/api/projects/{project_id}/", {"status": "in_progress"}
        )
        self.assertEqual(upd.status_code, 200)

        dele = self.client.delete(f"/api/projects/{project_id}/")
        self.assertEqual(dele.status_code, 204)

        actions = list(
            Activity.objects.filter(workspace=self.workspace).values_list(
                "action", flat=True
            )
        )
        self.assertIn("Created project: Website", actions)
        self.assertIn("Updated project: Website", actions)
        self.assertIn("Deleted project: Website", actions)

    def test_project_permissions_and_date_validation(self):
        self.client.force_authenticate(self.owner)
        project_res = self.client.post(
            "/api/projects/",
            {"workspace": self.workspace.id, "name": "Core API"},
        )
        project_id = project_res.data["id"]

        # Member & viewer can read, cannot create/edit/delete
        for user in (self.member, self.viewer):
            self.client.force_authenticate(user)
            self.assertEqual(
                self.client.get(f"/api/projects/{project_id}/").status_code, 200
            )
            self.assertEqual(
                self.client.post(
                    "/api/projects/",
                    {"workspace": self.workspace.id, "name": "Nope"},
                ).status_code,
                403,
            )
            self.assertEqual(
                self.client.patch(
                    f"/api/projects/{project_id}/", {"name": "Nope"}
                ).status_code,
                403,
            )

        # Outsider gets 404
        self.client.force_authenticate(self.outsider)
        self.assertEqual(
            self.client.get(f"/api/projects/{project_id}/").status_code, 404
        )
        self.assertEqual(
            self.client.post(
                "/api/projects/",
                {"workspace": self.workspace.id, "name": "Intruder"},
            ).status_code,
            404,
        )

        # Invalid date order rejected
        self.client.force_authenticate(self.owner)
        bad_dates = self.client.post(
            "/api/projects/",
            {
                "workspace": self.workspace.id,
                "name": "Bad Dates",
                "start_date": "2026-12-20",
                "due_date": "2026-12-10",
            },
        )
        self.assertEqual(bad_dates.status_code, 400)

    def test_project_member_validation_user_search_and_isolation(self):
        member2 = User.objects.create_user("member2", "m2@example.com", "pw")
        inactive_user = User.objects.create_user(
            "inactive_u", "in@example.com", "pw", is_active=False
        )
        unusable_user = User.objects.create(
            username="service_u", email="svc@example.com", is_active=True
        )
        unusable_user.set_unusable_password()
        unusable_user.save()

        # Regular member cannot search assignable users or create projects
        self.client.force_authenticate(self.member)
        self.assertEqual(
            self.client.get(f"/api/auth/users/?workspace={self.workspace.id}").status_code,
            403,
        )
        self.assertEqual(
            self.client.post(
                "/api/projects/",
                {
                    "workspace": self.workspace.id,
                    "name": "Member Attempt",
                    "priority": "high",
                    "members": [self.member.id],
                },
                format="json",
            ).status_code,
            403,
        )

        # Admin can search only active, login-capable users
        self.client.force_authenticate(self.admin)
        search_res = self.client.get(f"/api/auth/users/?workspace={self.workspace.id}")
        self.assertEqual(search_res.status_code, 200)
        usernames = {u["username"] for u in search_res.data}
        self.assertIn("member", usernames)
        self.assertNotIn("inactive_u", usernames)
        self.assertNotIn("service_u", usernames)

        # Nonexistent, inactive, or unusable-password users are rejected
        for bad_members in ([999999], [inactive_user.id], [unusable_user.id]):
            res = self.client.post(
                "/api/projects/",
                {
                    "workspace": self.workspace.id,
                    "name": "Invalid Members",
                    "members": bad_members,
                },
                format="json",
            )
            self.assertEqual(res.status_code, 400)

        # Valid project with explicit member list [self.member]
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=member2, role="member"
        )
        created = self.client.post(
            "/api/projects/",
            {
                "workspace": self.workspace.id,
                "name": "Scoped Project",
                "priority": "high",
                "members": [self.member.id],
            },
            format="json",
        )
        self.assertEqual(created.status_code, 201)
        self.assertEqual(created.data["priority"], "high")
        self.assertTrue(created.data["restrict_to_members"])
        project_id = created.data["id"]

        # Assigned member can access; unassigned workspace member2 gets 404
        self.client.force_authenticate(self.member)
        self.assertEqual(
            self.client.get(f"/api/projects/{project_id}/").status_code, 200
        )

        self.client.force_authenticate(member2)
        self.assertEqual(
            self.client.get(f"/api/projects/{project_id}/").status_code, 404
        )
        list_ids = {p["id"] for p in self.client.get("/api/projects/").data["results"]}
        self.assertNotIn(project_id, list_ids)
