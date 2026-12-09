import json
from datetime import timedelta
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from django.test import override_settings
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from accounts.models import User
from projects.models import Project
from tasks.models import Task
from workspaces.models import Workspace


class AiInsightsTests(APITestCase):
    def setUp(self):
        self.owner = User.objects.create_user(
            "owner", "owner@example.com", "strong-pass-123", job_title="Engineering Lead"
        )
        self.dev = User.objects.create_user(
            "dev", "dev@example.com", "strong-pass-123", job_title="Backend Developer"
        )
        self.outsider = User.objects.create_user(
            "outsider", "outsider@example.com", "strong-pass-123"
        )

        self.workspace = Workspace.objects.create(name="Core Team", owner=self.owner)
        self.workspace.members.add(self.owner, self.dev)

        self.project = Project.objects.create(
            workspace=self.workspace,
            name="Mobile App",
            description="Ship iOS and Android beta",
            status=Project.Status.IN_PROGRESS,
            created_by=self.owner,
        )

        today = timezone.localdate()
        Task.objects.create(
            project=self.project,
            title="Fix auth refresh bug",
            status=Task.Status.IN_PROGRESS,
            priority=Task.Priority.HIGH,
            due_date=today - timedelta(days=2),
            assignee=self.dev,
            created_by=self.owner,
        )
        Task.objects.create(
            project=self.project,
            title="Write onboarding copy",
            status=Task.Status.TODO,
            priority=Task.Priority.MEDIUM,
            due_date=today + timedelta(days=2),
            created_by=self.owner,
        )
        Task.objects.create(
            project=self.project,
            title="Set up CI pipeline",
            status=Task.Status.DONE,
            priority=Task.Priority.LOW,
            assignee=self.owner,
            created_by=self.owner,
        )

    def test_requires_authentication(self):
        for url in [
            "/api/insights/status/",
            "/api/insights/analyze/",
            "/api/insights/ask/",
            "/api/insights/breakdown/",
        ]:
            method = self.client.get if url.endswith("status/") else self.client.post
            response = method(url)
            self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    @override_settings(GEMINI_API_KEY="", GEMINI_MODEL="gemini-4-hydrogen")
    def test_status_unconfigured_and_analyze_returns_503(self):
        self.client.force_authenticate(self.owner)
        status_res = self.client.get("/api/insights/status/")
        self.assertEqual(status_res.status_code, status.HTTP_200_OK)
        self.assertEqual(
            status_res.data,
            {"configured": False, "model": "gemini-4-hydrogen"},
        )

        analyze_res = self.client.post("/api/insights/analyze/", {}, format="json")
        self.assertEqual(analyze_res.status_code, status.HTTP_503_SERVICE_UNAVAILABLE)

    @override_settings(GEMINI_API_KEY="test-key", GEMINI_MODEL="gemini-4-hydrogen")
    @patch("ai_insights.services.genai.Client")
    def test_analyze_workspace_insights(self, mock_client_cls):
        mock_report = {
            "health_score": 68,
            "health_status": "at_risk",
            "summary": "Mobile App has 1 overdue high-priority task and 1 unassigned task.",
            "insights": [
                {
                    "category": "deadline_risk",
                    "severity": "high",
                    "title": "Overdue authentication bug",
                    "detail": "Fix auth refresh bug is 2 days past its due date.",
                    "recommended_action": "Prioritize Fix auth refresh bug with dev today.",
                    "related_project": "Mobile App",
                }
            ],
            "priority_actions": [
                "Unblock Fix auth refresh bug",
                "Assign Write onboarding copy",
            ],
        }
        mock_client = MagicMock()
        mock_client.interactions.create.return_value = SimpleNamespace(
            id="inter_123",
            output_text=json.dumps(mock_report),
        )
        mock_client_cls.return_value = mock_client

        self.client.force_authenticate(self.owner)
        res = self.client.post(
            "/api/insights/analyze/",
            {"workspace_id": self.workspace.id},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(res.data["interaction_id"], "inter_123")
        self.assertEqual(res.data["model"], "gemini-4-hydrogen")
        self.assertEqual(res.data["stats"]["total_tasks"], 3)
        self.assertEqual(res.data["stats"]["overdue_tasks"], 1)
        self.assertEqual(res.data["stats"]["unassigned_tasks"], 1)
        self.assertEqual(res.data["report"]["health_score"], 68)

        call_kwargs = mock_client.interactions.create.call_args.kwargs
        self.assertEqual(call_kwargs["model"], "gemini-4-hydrogen")
        self.assertEqual(call_kwargs["response_format"]["type"], "text")
        self.assertEqual(
            call_kwargs["response_format"]["mime_type"], "application/json"
        )

    @override_settings(GEMINI_API_KEY="test-key", GEMINI_MODEL="gemini-4-hydrogen")
    @patch("ai_insights.services.genai.Client")
    def test_ask_followup_chains_previous_interaction_id(self, mock_client_cls):
        mock_client = MagicMock()
        mock_client.interactions.create.return_value = SimpleNamespace(
            id="inter_456",
            output_text="Start with Fix auth refresh bug since it is 2 days overdue.",
        )
        mock_client_cls.return_value = mock_client

        self.client.force_authenticate(self.owner)
        res = self.client.post(
            "/api/insights/ask/",
            {
                "question": "What should we tackle first?",
                "previous_interaction_id": "inter_123",
            },
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(res.data["interaction_id"], "inter_456")
        call_kwargs = mock_client.interactions.create.call_args.kwargs
        self.assertEqual(call_kwargs["previous_interaction_id"], "inter_123")
        self.assertIn("system_instruction", call_kwargs)

    @override_settings(GEMINI_API_KEY="test-key", GEMINI_MODEL="gemini-4-hydrogen")
    @patch("ai_insights.services.genai.Client")
    def test_breakdown_resolves_member_and_enforces_access(self, mock_client_cls):
        self.client.force_authenticate(self.outsider)
        forbidden_res = self.client.post(
            "/api/insights/breakdown/",
            {"project_id": self.project.id, "goal": "Add push notifications"},
            format="json",
        )
        self.assertEqual(forbidden_res.status_code, status.HTTP_404_NOT_FOUND)

        mock_breakdown = {
            "project_name": "Mobile App",
            "summary": "Three-step push notification rollout.",
            "tasks": [
                {
                    "title": "Configure device token endpoint",
                    "description": "Add DRF endpoint to register push tokens.",
                    "priority": "high",
                    "suggested_due_days_from_now": 3,
                    "suggested_assignee_username": "dev",
                },
                {
                    "title": "Add notification permission prompt",
                    "description": "Prompt user on login.",
                    "priority": "medium",
                    "suggested_due_days_from_now": 5,
                    "suggested_assignee_username": "nonexistent_user",
                },
            ],
        }
        mock_client = MagicMock()
        mock_client.interactions.create.return_value = SimpleNamespace(
            id="inter_789",
            output_text=json.dumps(mock_breakdown),
        )
        mock_client_cls.return_value = mock_client

        self.client.force_authenticate(self.owner)
        res = self.client.post(
            "/api/insights/breakdown/",
            {"project_id": self.project.id, "goal": "Add push notifications"},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        tasks = res.data["tasks"]
        self.assertEqual(len(tasks), 2)
        self.assertEqual(tasks[0]["suggested_assignee_id"], self.dev.id)
        self.assertIsNotNone(tasks[0]["suggested_due_date"])
        self.assertIsNone(tasks[1]["suggested_assignee_id"])
