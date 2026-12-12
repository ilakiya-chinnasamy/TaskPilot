from datetime import timedelta

from django.utils import timezone
from rest_framework.test import APITestCase

from accounts.models import User
from projects.models import Project
from tasks.models import Task
from workspaces.models import Workspace, WorkspaceMembership


class AnalyticsTests(APITestCase):
    def setUp(self):
        self.owner = User.objects.create_user(
            "owner", "o@example.com", "pw", job_title="Lead"
        )
        self.dev = User.objects.create_user(
            "dev", "d@example.com", "pw", job_title="Engineer"
        )
        self.outsider = User.objects.create_user("outsider", "x@example.com", "pw")

        self.workspace = Workspace.objects.create(name="Product", owner=self.owner)
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.dev, role="member"
        )
        self.project = Project.objects.create(
            workspace=self.workspace,
            name="Launch",
            status=Project.Status.IN_PROGRESS,
            created_by=self.owner,
        )

        today = timezone.localdate()
        Task.objects.create(
            project=self.project,
            title="Done task",
            status=Task.Status.DONE,
            priority=Task.Priority.LOW,
            estimated_hours=4,
            assignee=self.owner,
            created_by=self.owner,
        )
        Task.objects.create(
            project=self.project,
            title="Overdue task",
            status=Task.Status.IN_PROGRESS,
            priority=Task.Priority.URGENT,
            due_date=today - timedelta(days=2),
            estimated_hours=6,
            assignee=self.dev,
            created_by=self.owner,
        )
        Task.objects.create(
            project=self.project,
            title="Upcoming task",
            status=Task.Status.TODO,
            priority=Task.Priority.HIGH,
            due_date=today + timedelta(days=2),
            estimated_hours=5,
            assignee=self.dev,
            created_by=self.owner,
        )

    def test_workspace_overview_and_project_analytics(self):
        self.client.force_authenticate(self.owner)
        res = self.client.get(f"/api/analytics/overview/?workspace={self.workspace.id}")
        self.assertEqual(res.status_code, 200)

        totals = res.data["totals"]
        self.assertEqual(totals["total_projects"], 1)
        self.assertEqual(totals["total_tasks"], 3)
        self.assertEqual(totals["completed_tasks"], 1)
        self.assertEqual(totals["overdue_count"], 1)
        self.assertEqual(totals["due_soon_count"], 1)
        self.assertEqual(totals["total_estimated_hours"], 15.0)
        self.assertEqual(totals["open_estimated_hours"], 11.0)
        self.assertEqual(
            res.data["status_breakdown"],
            {"todo": 1, "in_progress": 1, "review": 0, "done": 1},
        )
        self.assertEqual(len(res.data["completion_trend"]), 14)

        per_member = {m["username"]: m for m in res.data["tasks_per_member"]}
        self.assertEqual(per_member["dev"]["total"], 2)
        self.assertEqual(per_member["dev"]["overdue"], 1)
        self.assertEqual(per_member["dev"]["estimated_hours"], 11.0)
        self.assertEqual(per_member["owner"]["done"], 1)

        proj_res = self.client.get(f"/api/analytics/projects/{self.project.id}/")
        self.assertEqual(proj_res.status_code, 200)
        self.assertEqual(proj_res.data["project"]["name"], "Launch")
        self.assertEqual(proj_res.data["totals"]["total_tasks"], 3)

        proj_action_res = self.client.get(f"/api/projects/{self.project.id}/analytics/")
        self.assertEqual(proj_action_res.status_code, 200)
        self.assertEqual(proj_action_res.data["totals"]["overdue_count"], 1)

    def test_non_member_gets_404_on_analytics(self):
        self.client.force_authenticate(self.outsider)
        self.assertEqual(
            self.client.get(
                f"/api/analytics/overview/?workspace={self.workspace.id}"
            ).status_code,
            404,
        )
        self.assertEqual(
            self.client.get(f"/api/analytics/projects/{self.project.id}/").status_code,
            404,
        )
