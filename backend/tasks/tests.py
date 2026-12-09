from datetime import timedelta

from django.utils import timezone
from rest_framework.test import APITestCase

from accounts.models import User
from projects.models import Project
from workspaces.models import Workspace, WorkspaceMembership
from .models import Task


class TaskTests(APITestCase):
    def setUp(self):
        self.owner = User.objects.create_user("owner", "o@example.com", "pw")
        self.dev = User.objects.create_user("dev", "d@example.com", "pw")
        self.viewer = User.objects.create_user("viewer", "v@example.com", "pw")
        self.outsider = User.objects.create_user("outsider", "x@example.com", "pw")

        self.workspace = Workspace.objects.create(name="A", owner=self.owner)
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.dev, role="member"
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.viewer, role="viewer"
        )
        self.project = Project.objects.create(
            workspace=self.workspace, name="Web", created_by=self.owner
        )

    def test_assigning_task_creates_notification(self):
        self.client.force_authenticate(self.owner)
        data = {"project": self.project.id, "title": "Login", "assignee": self.dev.id}
        response = self.client.post("/api/tasks/", data)

        self.assertEqual(response.status_code, 201)
        self.assertEqual(self.dev.notifications.count(), 1)

    def test_viewer_cannot_edit_and_non_member_gets_404(self):
        task = Task.objects.create(
            project=self.project, title="Setup CI", created_by=self.owner
        )

        self.client.force_authenticate(self.viewer)
        self.assertEqual(self.client.get(f"/api/tasks/{task.id}/").status_code, 200)
        self.assertEqual(
            self.client.post(
                "/api/tasks/", {"project": self.project.id, "title": "Forbidden"}
            ).status_code,
            403,
        )
        self.assertEqual(
            self.client.patch(
                f"/api/tasks/{task.id}/", {"status": "in_progress"}
            ).status_code,
            403,
        )

        self.client.force_authenticate(self.outsider)
        self.assertEqual(self.client.get(f"/api/tasks/{task.id}/").status_code, 404)
        self.assertEqual(
            self.client.post(
                "/api/tasks/", {"project": self.project.id, "title": "Intruder"}
            ).status_code,
            404,
        )

    def test_dependency_validation_circular_and_blocking_done(self):
        self.client.force_authenticate(self.dev)
        t1 = Task.objects.create(
            project=self.project, title="Schema", created_by=self.dev
        )
        t2 = Task.objects.create(
            project=self.project, title="API", created_by=self.dev
        )
        t3 = Task.objects.create(
            project=self.project, title="UI", created_by=self.dev
        )

        # t2 blocked by t1; t3 blocked by t2
        res = self.client.patch(
            f"/api/tasks/{t2.id}/", {"blocked_by": [t1.id]}, format="json"
        )
        self.assertEqual(res.status_code, 200)
        res = self.client.patch(
            f"/api/tasks/{t3.id}/", {"blocked_by": [t2.id]}, format="json"
        )
        self.assertEqual(res.status_code, 200)

        # Circular dependency t1 blocked by t3 must fail
        cycle_res = self.client.patch(
            f"/api/tasks/{t1.id}/", {"blocked_by": [t3.id]}, format="json"
        )
        self.assertEqual(cycle_res.status_code, 400)

        # Cannot mark t2 done while t1 is not done
        blocked_done = self.client.patch(
            f"/api/tasks/{t2.id}/", {"status": "done"}, format="json"
        )
        self.assertEqual(blocked_done.status_code, 400)

        # Complete t1, then t2 can be marked done
        self.assertEqual(
            self.client.patch(
                f"/api/tasks/{t1.id}/", {"status": "done"}, format="json"
            ).status_code,
            200,
        )
        done_res = self.client.patch(
            f"/api/tasks/{t2.id}/", {"status": "done"}, format="json"
        )
        self.assertEqual(done_res.status_code, 200)
        self.assertIsNotNone(done_res.data["completed_at"])

    def test_subtasks_filtering_status_notifications_and_bulk_update(self):
        self.client.force_authenticate(self.owner)
        today = timezone.localdate()
        parent = Task.objects.create(
            project=self.project,
            title="Release",
            priority=Task.Priority.URGENT,
            estimated_hours=8,
            due_date=today + timedelta(days=5),
            assignee=self.dev,
            created_by=self.owner,
        )
        sub = Task.objects.create(
            project=self.project,
            parent=parent,
            title="Write changelog",
            priority=Task.Priority.HIGH,
            due_date=today - timedelta(days=1),
            assignee=self.dev,
            created_by=self.owner,
        )

        # Status change triggers notification
        self.client.force_authenticate(self.dev)
        self.client.patch(
            f"/api/tasks/{sub.id}/", {"status": "in_progress"}, format="json"
        )
        self.assertTrue(
            self.owner.notifications.filter(task=sub, message__icontains="In Progress").exists()
        )

        # Filters: priority, overdue, search
        urgent_res = self.client.get("/api/tasks/?priority=urgent")
        self.assertEqual(urgent_res.data["count"], 1)
        overdue_res = self.client.get("/api/tasks/?overdue=true")
        self.assertEqual(overdue_res.data["count"], 1)
        search_res = self.client.get("/api/tasks/?search=changelog")
        self.assertEqual(search_res.data["count"], 1)

        # Bulk update
        bulk_res = self.client.post(
            "/api/tasks/bulk_update/",
            {"task_ids": [sub.id], "status": "done"},
            format="json",
        )
        self.assertEqual(bulk_res.status_code, 200)
        self.assertEqual(bulk_res.data["updated"], 1)
