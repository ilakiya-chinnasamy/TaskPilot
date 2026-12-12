from rest_framework.test import APITestCase

from accounts.models import User
from activity.models import Activity
from notifications.models import Notification
from projects.models import ClientUpdate, Project, ProjectClientAccess, ProjectMilestone
from tasks.models import Task, TaskComment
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

    def test_client_access_is_grant_scoped_and_other_api_routes_are_denied(self):
        project_a = Project.objects.create(
            workspace=self.workspace,
            name="Client A",
            created_by=self.owner,
        )
        project_b = Project.objects.create(
            workspace=self.workspace,
            name="Client B",
            created_by=self.owner,
        )
        another_workspace = Workspace.objects.create(
            name="Another workspace",
            owner=self.outsider,
        )
        project_c = Project.objects.create(
            workspace=another_workspace,
            name="Client C",
            created_by=self.outsider,
        )
        task_a = Task.objects.create(
            project=project_a,
            title="Internal task",
            description="Private task description",
            assignee=self.member,
            created_by=self.owner,
        )
        task_b = Task.objects.create(project=project_b, title="Other project task")
        client = User.objects.create_user("client", "client@example.com", "pw")
        other_notification = Notification.objects.create(
            user=self.outsider,
            message="Private notification",
        )

        self.client.force_authenticate(self.admin)
        grant = self.client.post(
            f"/api/projects/{project_a.id}/client-access/",
            {"email": client.email},
            format="json",
        )
        self.assertEqual(grant.status_code, 201)
        self.assertEqual(grant.data["user_id"], client.id)
        self.assertEqual(
            WorkspaceMembership.objects.get(
                workspace=self.workspace, user=client
            ).role,
            WorkspaceMembership.Role.CLIENT,
        )
        self.assertTrue(
            Activity.objects.filter(
                workspace=self.workspace,
                action__contains="Granted client portal access",
            ).exists()
        )

        self.client.force_authenticate(client)
        portal = self.client.get("/api/client/projects/")
        self.assertEqual(portal.status_code, 200)
        self.assertEqual([item["name"] for item in portal.data["results"]], ["Client A"])
        self.assertEqual(
            self.client.get(f"/api/client/projects/{project_b.id}/").status_code,
            404,
        )
        self.assertEqual(
            self.client.get(f"/api/client/projects/{project_c.id}/").status_code,
            404,
        )

        denied_requests = [
            self.client.get("/api/workspaces/"),
            self.client.get(f"/api/workspaces/{self.workspace.id}/"),
            self.client.get("/api/projects/"),
            self.client.get(f"/api/projects/{project_b.id}/"),
            self.client.get(f"/api/tasks/?workspace={self.workspace.id}"),
            self.client.get(f"/api/tasks/{task_a.id}/"),
            self.client.post(
                "/api/tasks/",
                {"project": project_b.id, "title": "Crafted project ID"},
                format="json",
            ),
            self.client.post(
                "/api/tasks/bulk_update/",
                {"task_ids": [task_a.id, task_b.id], "status": "done"},
                format="json",
            ),
            self.client.get(f"/api/analytics/overview/?workspace={self.workspace.id}"),
            self.client.get(f"/api/activity/?workspace={self.workspace.id}"),
            self.client.get("/api/insights/status/"),
            self.client.get("/api/insights/ml/"),
            self.client.post(
                "/api/insights/ask/",
                {"question": "Show me the team's workload"},
                format="json",
            ),
            self.client.patch("/api/auth/me/", {"first_name": "Changed"}, format="json"),
            self.client.post(
                "/api/auth/change-password/",
                {"old_password": "pw", "new_password": "New-password-123"},
                format="json",
            ),
            self.client.patch(
                f"/api/notifications/{Notification.objects.filter(user=client).first().id}/",
                {"is_read": True},
                format="json",
            ),
        ]
        self.assertTrue(all(response.status_code == 403 for response in denied_requests))
        own_notification_id = Notification.objects.get(user=client).id
        self.assertEqual(
            self.client.post(
                f"/api/notifications/{own_notification_id}/mark_read/"
            ).status_code,
            200,
        )
        self.assertEqual(
            self.client.post(
                f"/api/notifications/{other_notification.id}/mark_read/"
            ).status_code,
            404,
        )

    def test_client_response_allowlists_toggles_milestones_and_updates(self):
        from unittest.mock import patch

        from machine_learning.generate_synthetic_data import FEATURE_COLUMNS

        project = Project.objects.create(
            workspace=self.workspace,
            name="Shared delivery",
            description="Public project overview",
            created_by=self.owner,
        )
        client = User.objects.create_user("portal_user", "portal@example.com", "pw")
        self.client.force_authenticate(self.admin)
        response = self.client.post(
            f"/api/projects/{project.id}/client-access/",
            {"username": client.username},
            format="json",
        )
        self.assertEqual(response.status_code, 201)

        task = Task.objects.create(
            project=project,
            title="Public title",
            description="Never share this description",
            assignee=self.member,
            created_by=self.owner,
        )
        TaskComment.objects.create(
            task=task,
            author=self.member,
            body="Internal comment",
        )
        ProjectMilestone.objects.create(
            project=project,
            title="Public milestone",
            status=ProjectMilestone.Status.IN_PROGRESS,
        )
        ClientUpdate.objects.create(
            project=project,
            author=self.member,
            title="Weekly update",
            message="The delivery remains on track.",
        )

        self.client.force_authenticate(client)
        default_response = self.client.get(f"/api/client/projects/{project.id}/")
        self.assertEqual(default_response.status_code, 200)
        self.assertEqual(
            set(default_response.data),
            {
                "name",
                "description",
                "status",
                "due_date",
                "progress",
                "task_counts",
                "milestones",
                "updates",
            },
        )
        self.assertEqual(set(default_response.data["milestones"][0]), {"title", "status", "due_date"})
        self.assertEqual(
            set(default_response.data["updates"][0]),
            {"title", "message", "author_name", "created_at"},
        )
        self.assertEqual(default_response.data["updates"][0]["author_name"], "member")
        self.assertEqual(
            default_response.data["task_counts"],
            {"todo": 1, "in_progress": 0, "review": 0, "done": 0},
        )
        self.assertNotIn("assignee", str(default_response.data))
        self.assertNotIn("Internal comment", str(default_response.data))
        self.assertNotIn("Never share this description", str(default_response.data))

        self.client.force_authenticate(self.admin)
        options = self.client.patch(
            f"/api/projects/{project.id}/",
            {
                "show_risk_to_client": True,
                "share_task_list_with_client": True,
            },
            format="json",
        )
        self.assertEqual(options.status_code, 200, options.data)
        self.assertTrue(options.data["show_risk_to_client"])
        self.assertTrue(options.data["share_task_list_with_client"])

        class FakeClassifier:
            classes_ = ["low", "medium", "high"]

            def predict(self, frame):
                return ["high"]

            def predict_proba(self, frame):
                return [[0.1, 0.2, 0.7]]

        package = {
            "model": FakeClassifier(),
            "features": FEATURE_COLUMNS,
            "reference_values": {feature: 0.0 for feature in FEATURE_COLUMNS},
        }
        self.client.force_authenticate(client)
        with patch("ai_insights.ml_services._load_model", return_value=package):
            shared_response = self.client.get(f"/api/client/projects/{project.id}/")
        self.assertEqual(shared_response.status_code, 200)
        self.assertEqual(shared_response.data["delay_risk"], "high")
        self.assertIn("delay risk", shared_response.data["delay_risk_reason"])
        self.assertEqual(
            set(shared_response.data["tasks"][0]),
            {"title", "status", "due_date"},
        )
        self.assertEqual(shared_response.data["tasks"][0]["title"], "Public title")
        self.assertNotIn("assignee", str(shared_response.data))
        self.assertNotIn("Internal comment", str(shared_response.data))
        self.assertNotIn("Never share this description", str(shared_response.data))
        self.assertNotIn("team_workload", shared_response.data)
        self.assertNotIn("activity", shared_response.data)

    def test_client_updates_notify_clients_and_access_can_be_removed(self):
        project = Project.objects.create(
            workspace=self.workspace,
            name="Status updates",
            created_by=self.owner,
        )
        client = User.objects.create_user("update_client", "update@example.com", "pw")
        self.client.force_authenticate(self.admin)
        granted = self.client.post(
            f"/api/projects/{project.id}/client-access/",
            {"username": client.username},
            format="json",
        )
        self.assertEqual(granted.status_code, 201)

        self.client.force_authenticate(client)
        client_write_response = self.client.post(
            f"/api/projects/{project.id}/client-updates/",
            {"title": "Forbidden", "message": "Client cannot write updates."},
            format="json",
        )
        self.assertEqual(client_write_response.status_code, 403, client_write_response.data)
        self.client.force_authenticate(self.viewer)
        self.assertEqual(
            self.client.post(
                f"/api/projects/{project.id}/client-updates/",
                {"title": "Forbidden", "message": "Viewer cannot write updates."},
                format="json",
            ).status_code,
            403,
        )

        self.client.force_authenticate(self.member)
        for blank_message in ("", "   "):
            blank_response = self.client.post(
                f"/api/projects/{project.id}/client-updates/",
                {"title": "Blank message", "message": blank_message},
                format="json",
            )
            self.assertEqual(blank_response.status_code, 400)

        update_response = self.client.post(
            f"/api/projects/{project.id}/client-updates/",
            {"title": "Sprint update", "message": "The release candidate is ready."},
            format="json",
        )
        self.assertEqual(update_response.status_code, 201)
        self.assertEqual(update_response.data["author_name"], "member")
        self.assertEqual(
            self.client.patch(
                f"/api/projects/{project.id}/client-updates/{update_response.data['id']}/",
                {"message": "Edited by another user"},
                format="json",
            ).status_code,
            404,
        )
        self.assertTrue(
            Notification.objects.filter(
                user=client,
                message__contains="Sprint update",
            ).exists()
        )
        self.assertTrue(
            Activity.objects.filter(
                workspace=self.workspace,
                action__contains="Posted client update",
            ).exists()
        )

        self.client.force_authenticate(self.admin)
        removed = self.client.delete(
            f"/api/projects/{project.id}/client-access/{client.id}/"
        )
        self.assertEqual(removed.status_code, 204)
        self.assertFalse(
            ProjectClientAccess.objects.filter(project=project, user=client).exists()
        )
        self.assertFalse(
            WorkspaceMembership.objects.filter(
                workspace=self.workspace,
                user=client,
                role=WorkspaceMembership.Role.CLIENT,
            ).exists()
        )
        self.assertTrue(
            Activity.objects.filter(
                workspace=self.workspace,
                action__contains="Removed client portal access",
            ).exists()
        )
