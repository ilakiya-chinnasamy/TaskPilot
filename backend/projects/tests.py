from unittest.mock import patch

from rest_framework.test import APITestCase

from accounts.models import User
from activity.models import Activity
from notifications.models import Notification
from tasks.models import Task, TaskComment
from workspaces.models import Workspace, WorkspaceMembership
from .models import ClientUpdate, Project, ProjectClientAccess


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

        self.client.force_authenticate(self.admin)
        search_res = self.client.get(f"/api/auth/users/?workspace={self.workspace.id}")
        self.assertEqual(search_res.status_code, 200)
        usernames = {u["username"] for u in search_res.data}
        self.assertIn("member", usernames)
        self.assertNotIn("inactive_u", usernames)
        self.assertNotIn("service_u", usernames)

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

class ClientPortalTests(APITestCase):
    def setUp(self):
        self.owner = User.objects.create_user("owner", "owner@example.com", "pw")
        self.admin = User.objects.create_user("admin", "admin@example.com", "pw")
        self.member = User.objects.create_user("member", "member@example.com", "pw")
        self.viewer = User.objects.create_user("viewer", "viewer@example.com", "pw")
        self.client_user = User.objects.create_user(
            "client", "client@example.com", "pw"
        )
        self.other_owner = User.objects.create_user(
            "other_owner", "other@example.com", "pw"
        )

        self.workspace = Workspace.objects.create(name="Workspace A", owner=self.owner)
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.admin, role=WorkspaceMembership.Role.ADMIN
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.member, role=WorkspaceMembership.Role.MEMBER
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.viewer, role=WorkspaceMembership.Role.VIEWER
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.client_user,
            role=WorkspaceMembership.Role.CLIENT,
        )
        self.other_workspace = Workspace.objects.create(
            name="Workspace B", owner=self.other_owner
        )

        self.project_a = Project.objects.create(
            workspace=self.workspace,
            name="Project A",
            description="Public project description",
            created_by=self.owner,
            milestones=[
                {
                    "title": "Public milestone",
                    "description": "A public milestone description",
                    "target_date": "2026-12-30",
                    "target_day_offset": 20,
                    "internal_note": "must not be exposed",
                }
            ],
        )
        self.project_b = Project.objects.create(
            workspace=self.workspace,
            name="Project B",
            created_by=self.owner,
        )
        self.project_other_workspace = Project.objects.create(
            workspace=self.other_workspace,
            name="Project C",
            created_by=self.other_owner,
        )
        self.access = ProjectClientAccess.objects.create(
            project=self.project_a,
            user=self.client_user,
            granted_by=self.owner,
        )

        self.task = Task.objects.create(
            project=self.project_a,
            title="Public task title",
            description="Internal task description",
            status=Task.Status.TODO,
            due_date="2026-12-25",
            assignee=self.member,
            created_by=self.owner,
        )
        self.done_task = Task.objects.create(
            project=self.project_a,
            title="Completed task",
            status=Task.Status.DONE,
            created_by=self.owner,
        )
        TaskComment.objects.create(
            task=self.task,
            author=self.member,
            body="Internal task comment",
        )

    @staticmethod
    def _results(response):
        if isinstance(response.data, dict):
            return response.data["results"]
        return response.data

    def test_client_reads_only_project_grants_and_cannot_access_internal_apis(self):
        self.client.force_authenticate(self.client_user)
        listed = self.client.get("/api/client/projects/")
        self.assertEqual(listed.status_code, 200)
        projects = self._results(listed)
        self.assertEqual([project["name"] for project in projects], ["Project A"])
        profile = self.client.get("/api/auth/me/")
        self.assertEqual(profile.status_code, 200)
        self.assertTrue(profile.data["is_client"])

        for project in (self.project_b, self.project_other_workspace):
            response = self.client.get(f"/api/client/projects/{project.id}/")
            self.assertEqual(response.status_code, 404)

        internal_gets = [
            "/api/workspaces/",
            f"/api/workspaces/{self.workspace.id}/",
            "/api/projects/",
            f"/api/projects/{self.project_a.id}/",
            "/api/tasks/",
            f"/api/tasks/{self.task.id}/",
            "/api/analytics/overview/",
            f"/api/analytics/projects/{self.project_a.id}/",
            "/api/activity/",
            "/api/insights/status/",
            "/api/insights/ml/",
            "/api/auth/users/",
        ]
        for url in internal_gets:
            with self.subTest(url=url):
                self.assertEqual(self.client.get(url).status_code, 403)

        self.assertEqual(
            self.client.post(
                "/api/projects/",
                {"workspace": self.workspace.id, "name": "Forged project"},
                format="json",
            ).status_code,
            403,
        )
        self.assertEqual(
            self.client.patch(
                f"/api/projects/{self.project_a.id}/",
                {"show_risk_to_client": True},
                format="json",
            ).status_code,
            403,
        )
        self.assertEqual(
            self.client.post(
                "/api/tasks/",
                {"project": self.project_b.id, "title": "Forged task"},
                format="json",
            ).status_code,
            403,
        )
        self.assertEqual(
            self.client.post(
                "/api/insights/ask/",
                {"question": "show project", "project_id": self.project_b.id},
                format="json",
            ).status_code,
            403,
        )
        self.assertEqual(
            self.client.patch(
                "/api/auth/me/",
                {"first_name": "Changed"},
                format="json",
            ).status_code,
            403,
        )
        self.assertEqual(
            self.client.post(
                "/api/auth/change-password/",
                {"old_password": "pw", "new_password": "new-pw"},
                format="json",
            ).status_code,
            403,
        )
        self.assertEqual(
            self.client.post(
                f"/api/projects/{self.project_a.id}/client-updates/",
                {"title": "Blocked update", "message": "Clients cannot post."},
                format="json",
            ).status_code,
            403,
        )
        self.assertEqual(
            self.client.delete(
                f"/api/projects/{self.project_a.id}/client-access/{self.client_user.id}/"
            ).status_code,
            403,
        )

    def test_client_responses_are_allowlisted_and_sharing_flags_default_off(self):
        self.assertFalse(self.project_a.show_risk_to_client)
        self.assertFalse(self.project_a.share_task_list_with_client)
        self.client.force_authenticate(self.client_user)

        default_response = self.client.get(
            f"/api/client/projects/{self.project_a.id}/"
        )
        self.assertEqual(default_response.status_code, 200)
        default_project = default_response.data
        self.assertNotIn("delay_risk", default_project)
        self.assertNotIn("tasks", default_project)

        self.client.force_authenticate(self.owner)
        toggle_response = self.client.patch(
            f"/api/projects/{self.project_a.id}/",
            {
                "show_risk_to_client": True,
                "share_task_list_with_client": True,
            },
            format="json",
        )
        self.assertEqual(toggle_response.status_code, 200)
        self.project_a.refresh_from_db()
        self.assertTrue(self.project_a.show_risk_to_client)
        self.assertTrue(self.project_a.share_task_list_with_client)

        ClientUpdate.objects.create(
            project=self.project_a,
            author=self.owner,
            title="Progress update",
            message="The first milestone is complete.",
        )

        with (
            patch("projects.views._load_model", return_value={}),
            patch(
                "projects.views.build_client_project_risk",
                return_value={"level": "medium", "reason": "The schedule is tight."},
            ),
        ):
            self.client.force_authenticate(self.client_user)
            shared_response = self.client.get(
                f"/api/client/projects/{self.project_a.id}/"
            )
        self.assertEqual(shared_response.status_code, 200)
        data = shared_response.data
        self.assertEqual(
            set(data),
            {
                "id",
                "name",
                "description",
                "status",
                "due_date",
                "progress_percent",
                "task_counts",
                "milestones",
                "delay_risk",
                "client_updates",
                "tasks",
            },
        )
        self.assertEqual(data["delay_risk"]["level"], "medium")
        self.assertEqual(
            data["milestones"],
            [
                {
                    "title": "Public milestone",
                    "description": "A public milestone description",
                    "target_date": "2026-12-30",
                }
            ],
        )
        self.assertEqual(set(data["tasks"][0]), {"title", "status", "due_date"})
        self.assertEqual(
            set(data["client_updates"][0]),
            {"id", "title", "message", "created_at"},
        )
        forbidden_fields = {
            "assignee",
            "assignee_username",
            "comments",
            "activity",
            "team_workload",
            "internal_note",
            "target_day_offset",
            "priority",
            "created_by",
            "workspace",
        }
        for field in forbidden_fields:
            self.assertNotIn(field, data)
            for task in data["tasks"]:
                self.assertNotIn(field, task)
            for milestone in data["milestones"]:
                self.assertNotIn(field, milestone)

    def test_only_owners_and_admins_manage_access_and_updates_notify_clients(self):
        self.client.force_authenticate(self.member)
        self.assertEqual(
            self.client.post(
                f"/api/projects/{self.project_a.id}/client-access/",
                {"username": "client"},
                format="json",
            ).status_code,
            403,
        )
        self.assertEqual(
            self.client.post(
                f"/api/projects/{self.project_a.id}/client-updates/",
                {"title": "Member update", "message": "A client-safe update."},
                format="json",
            ).status_code,
            201,
        )
        self.assertTrue(
            Notification.objects.filter(
                user=self.client_user,
                client_update__project=self.project_a,
            ).exists()
        )

        self.client.force_authenticate(self.viewer)
        self.assertEqual(
            self.client.post(
                f"/api/projects/{self.project_a.id}/client-updates/",
                {"title": "Viewer update", "message": "Not allowed."},
                format="json",
            ).status_code,
            403,
        )

        invited = User.objects.create_user(
            "new_client", "new_client@example.com", "pw"
        )
        self.client.force_authenticate(self.admin)
        invited_response = self.client.post(
            f"/api/projects/{self.project_a.id}/client-access/",
            {"email": invited.email},
            format="json",
        )
        self.assertEqual(invited_response.status_code, 201)
        self.assertTrue(
            ProjectClientAccess.objects.filter(
                project=self.project_a,
                user=invited,
            ).exists()
        )
        self.assertEqual(
            WorkspaceMembership.objects.get(
                workspace=self.workspace,
                user=invited,
            ).role,
            WorkspaceMembership.Role.CLIENT,
        )
        self.assertTrue(
            Activity.objects.filter(
                workspace=self.workspace,
                action__contains="Granted client access",
            ).exists()
        )

        removed = self.client.delete(
            f"/api/projects/{self.project_a.id}/client-access/{invited.id}/"
        )
        self.assertEqual(removed.status_code, 204)
        self.assertFalse(
            ProjectClientAccess.objects.filter(
                project=self.project_a,
                user=invited,
            ).exists()
        )
        self.assertTrue(
            Activity.objects.filter(
                workspace=self.workspace,
                action__contains="Removed client access",
            ).exists()
        )

    def test_clients_can_only_read_and_mark_their_own_client_update_notifications(self):
        update = ClientUpdate.objects.create(
            project=self.project_a,
            author=self.owner,
            title="Shared update",
            message="Client-safe message.",
        )
        own_notification = Notification.objects.create(
            user=self.client_user,
            client_update=update,
            message="New client update.",
        )
        task_notification = Notification.objects.create(
            user=self.client_user,
            task=self.task,
            message="Internal task assignment.",
        )
        other_client = User.objects.create_user(
            "other_client", "other_client@example.com", "pw"
        )
        other_notification = Notification.objects.create(
            user=other_client,
            client_update=update,
            message="Other client's update.",
        )
        self.client.force_authenticate(self.client_user)

        listed = self.client.get("/api/notifications/")
        self.assertEqual(listed.status_code, 200)
        notifications = self._results(listed)
        self.assertEqual([item["id"] for item in notifications], [own_notification.id])
        self.assertEqual(
            set(notifications[0]),
            {"id", "message", "is_read", "created_at"},
        )
        self.assertEqual(
            self.client.post(
                f"/api/notifications/{own_notification.id}/mark_read/"
            ).status_code,
            200,
        )
        self.assertEqual(
            self.client.post(
                f"/api/notifications/{other_notification.id}/mark_read/"
            ).status_code,
            404,
        )
        self.assertEqual(
            self.client.put(
                f"/api/notifications/{own_notification.id}/",
                {"is_read": False},
                format="json",
            ).status_code,
            403,
        )
        self.assertFalse(Notification.objects.get(pk=task_notification.id).is_read)
