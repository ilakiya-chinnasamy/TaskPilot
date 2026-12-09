from datetime import timedelta

from django.utils import timezone
from rest_framework.test import APITestCase

from accounts.models import User
from projects.models import Project
from tasks.models import Task
from workspaces.models import Workspace
from .models import Notification


class NotificationTests(APITestCase):
    def test_mark_all_read(self):
        user = User.objects.create_user("asha", "a@example.com", "pw")
        Notification.objects.create(user=user, message="Hello")

        self.client.force_authenticate(user)
        response = self.client.post("/api/notifications/mark_all_read/")

        self.assertEqual(response.data["updated"], 1)

    def test_mark_read_unread_count_and_due_soon(self):
        user = User.objects.create_user("asha", "a@example.com", "pw")
        ws = Workspace.objects.create(name="Team", owner=user)
        project = Project.objects.create(workspace=ws, name="App", created_by=user)
        Task.objects.create(
            project=project,
            title="Submit report",
            assignee=user,
            due_date=timezone.localdate() + timedelta(days=1),
            created_by=user,
        )

        self.client.force_authenticate(user)
        count_res = self.client.get("/api/notifications/unread_count/")
        self.assertEqual(count_res.status_code, 200)
        self.assertEqual(count_res.data["unread_count"], 1)

        list_res = self.client.get("/api/notifications/")
        notif_id = list_res.data["results"][0]["id"]

        mark_res = self.client.post(f"/api/notifications/{notif_id}/mark_read/")
        self.assertEqual(mark_res.status_code, 200)
        self.assertTrue(mark_res.data["is_read"])

        after_count = self.client.get("/api/notifications/unread_count/")
        self.assertEqual(after_count.data["unread_count"], 0)
