import json
from io import StringIO
from datetime import timedelta
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from django.test import override_settings
from django.utils import timezone
from django.core.management import call_command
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
            "/api/insights/ml/",
        ]:
            method = (
                self.client.get
                if url.endswith(("status/", "ml/"))
                else self.client.post
            )
            response = method(url)
            self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    @override_settings(GEMINI_API_KEY="", GEMINI_MODEL="gemini-4-hydrogen")
    def test_status_unconfigured_and_analyze_returns_503(self):
        self.client.force_authenticate(self.owner)
        status_res = self.client.get("/api/insights/status/")
        self.assertEqual(status_res.status_code, status.HTTP_200_OK)
        self.assertEqual(
            status_res.data,
            {
                "configured": False,
                "model": "gemini-4-hydrogen",
                "assistant_configured": False,
                "assistant_model": "gemini-4-hydrogen",
                "assistant_provider": "rules",
            },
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

    @override_settings(GEMINI_API_KEY="")
    def test_ask_uses_permission_scoped_rule_based_fallback(self):
        self.client.force_authenticate(self.owner)
        res = self.client.post(
            "/api/insights/ask/",
            {"question": "What is at risk this week?", "workspace_id": self.workspace.id},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(res.data["provider"], "rules")
        self.assertTrue(res.data["ai_generated"])
        self.assertEqual(res.data["label"], "AI-generated")
        self.assertIn("Fix auth refresh bug", res.data["answer"])

    @override_settings(
        GEMINI_API_KEY="test-key",
        GEMINI_MODEL="gemini-test-model",
    )
    @patch("ai_insights.assistant.genai.Client")
    def test_ask_uses_gemini_with_only_accessible_workspace_data(
        self, mock_client_cls
    ):
        private_workspace = Workspace.objects.create(
            name="Private Workspace", owner=self.outsider
        )
        Project.objects.create(
            workspace=private_workspace,
            name="Secret Project",
            created_by=self.outsider,
        )
        mock_client = MagicMock()
        mock_client.models.generate_content.return_value = SimpleNamespace(
            text="The app has an overdue task."
        )
        mock_client_cls.return_value = mock_client

        self.client.force_authenticate(self.owner)
        response = self.client.post(
            "/api/insights/ask/",
            {
                "question": "Summarize the project",
                "workspace_id": self.workspace.id,
                "history": [
                    {"role": "user", "content": "What is due soon?"},
                    {"role": "assistant", "content": "A task is overdue."},
                ],
            },
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["provider"], "gemini")
        self.assertTrue(response.data["ai_generated"])
        self.assertEqual(response.data["model"], "gemini-test-model")
        call_kwargs = mock_client.models.generate_content.call_args.kwargs
        self.assertEqual(call_kwargs["model"], "gemini-test-model")
        self.assertIn("Mobile App", call_kwargs["contents"])
        self.assertNotIn("Secret Project", call_kwargs["contents"])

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

    @override_settings(GEMINI_API_KEY="")
    def test_breakdown_returns_rule_based_task_and_subtask_suggestions(self):
        self.client.force_authenticate(self.owner)
        response = self.client.post(
            "/api/insights/breakdown/",
            {"project_id": self.project.id, "goal": "Add usage reports"},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["provider"], "rules")
        self.assertTrue(response.data["ai_generated"])
        self.assertEqual(len(response.data["tasks"]), 3)
        self.assertTrue(response.data["tasks"][0]["suggested_subtasks"])
        self.assertEqual(self.project.tasks.count(), 3)

    @patch("ai_insights.ml_services._load_model")
    def test_ml_insights_returns_predictions_and_local_reasons(self, mock_load_model):
        class FakeClassifier:
            classes_ = ["low", "medium", "high"]

            def predict_proba(self, frame):
                high = min(0.8, 0.2 + frame["overdue_tasks"].iloc[0] * 0.1)
                return [[(1 - high) * 0.4, (1 - high) * 0.6, high]]

            def predict(self, frame):
                values = self.predict_proba(frame)[0]
                return [self.classes_[max(range(len(values)), key=values.__getitem__)]]

        from machine_learning.generate_synthetic_data import FEATURE_COLUMNS

        mock_load_model.return_value = {
            "model": FakeClassifier(),
            "features": FEATURE_COLUMNS,
            "reference_values": {feature: 0.0 for feature in FEATURE_COLUMNS},
            "source": "synthetic",
            "model_name": "test_classifier",
            "metrics": {
                "rows": 800,
                "cross_validation_folds": 5,
                "accuracy": 0.78,
                "precision_macro": 0.73,
                "recall_macro": 0.75,
                "f1_macro": 0.74,
                "candidate_comparison": {},
            },
        }
        self.client.force_authenticate(self.owner)
        response = self.client.get(
            "/api/insights/ml/", {"workspace_id": self.workspace.id}
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertTrue(response.data["has_data"])
        self.assertEqual(response.data["model_source"], "synthetic")
        prediction = response.data["delay_risks"][0]
        self.assertIn(prediction["risk"], ("low", "medium", "high"))
        self.assertGreaterEqual(prediction["probability"], 0)
        self.assertTrue(
            any(reason["feature"] == "overdue_tasks" for reason in prediction["reasons"])
        )
        self.assertGreater(len(response.data["prioritized_tasks"]), 0)
        self.assertEqual(
            response.data["workload"]["capacity_assumption"],
            "30 estimated focus hours per member for the current backlog",
        )

    def test_ml_insights_rejects_another_users_workspace(self):
        self.client.force_authenticate(self.outsider)
        response = self.client.get(
            "/api/insights/ml/", {"workspace_id": self.workspace.id}
        )
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

    def test_ml_insights_loads_saved_model_artifact(self):
        self.client.force_authenticate(self.owner)
        response = self.client.get(
            "/api/insights/ml/", {"workspace_id": self.workspace.id}
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["model_source"], "synthetic")
        self.assertIn(response.data["model_name"], ("logistic_regression", "random_forest", "gradient_boosting"))
        self.assertGreater(response.data["model_metrics"]["rows"], 100)

    def test_workload_move_is_only_proposed_not_applied(self):
        for index in range(3):
            Task.objects.create(
                project=self.project,
                title=f"Transfer candidate {index}",
                priority=Task.Priority.LOW,
                due_date=timezone.localdate() + timedelta(days=30),
                estimated_hours=15,
                assignee=self.dev,
                created_by=self.owner,
            )

        self.client.force_authenticate(self.owner)
        response = self.client.get(
            "/api/insights/ml/", {"workspace_id": self.workspace.id}
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        proposals = response.data["workload"]["proposals"]
        self.assertTrue(proposals)
        proposal = proposals[0]
        self.assertEqual(proposal["to_member_id"], self.owner.id)
        self.assertEqual(
            Task.objects.get(pk=proposal["task_id"]).assignee_id, self.dev.id
        )

    @patch("ai_insights.management.commands.retrain_delay_model.train_model")
    @patch("ai_insights.management.commands.retrain_delay_model.collect_real_training_data")
    def test_retrain_command_falls_back_to_synthetic_data(
        self, mock_collect_real_data, mock_train_model
    ):
        import pandas as pd

        from machine_learning.generate_synthetic_data import FEATURE_COLUMNS

        mock_collect_real_data.return_value = pd.DataFrame(
            columns=FEATURE_COLUMNS + ["risk"]
        )
        mock_train_model.return_value = {"model": "random_forest", "f1_macro": 0.74}
        output = StringIO()

        call_command("retrain_delay_model", stdout=output)

        self.assertIn("falling back to the synthetic", output.getvalue())
        self.assertEqual(mock_train_model.call_args.args[1], "synthetic")

    def test_seed_demo_is_repeatable(self):
        call_command("seed_demo", password="demo-test-pass", verbosity=0)
        call_command("seed_demo", password="demo-test-pass", verbosity=0)

        demo_workspace = Workspace.objects.get(
            name="TaskPilot Demo Workspace",
            owner__username="demo_admin",
        )
        self.assertEqual(demo_workspace.members.count(), 3)
        self.assertEqual(demo_workspace.projects.count(), 3)
        self.assertEqual(Task.objects.filter(project__workspace=demo_workspace).count(), 7)

    @override_settings(GEMINI_API_KEY="test-key", GEMINI_MODEL="gemini-4-hydrogen")
    @patch("ai_insights.services.genai.Client")
    def test_ai_planner_preview_and_approve_enforces_admin_and_no_invented_users(
        self, mock_client_cls
    ):
        # Regular member cannot access planner preview or approve
        self.client.force_authenticate(self.dev)
        self.assertEqual(
            self.client.post(
                "/api/insights/planner/preview/",
                {
                    "workspace_id": self.workspace.id,
                    "title": "Blocked Attempt",
                    "description": "Member attempt",
                    "expected_completion_period": "2 weeks",
                    "team_size": 2,
                },
                format="json",
            ).status_code,
            status.HTTP_403_FORBIDDEN,
        )

        mock_plan = {
            "project_name": "Billing Revamp",
            "project_description": "Upgrade billing and invoicing workflow.",
            "recommended_priority": "high",
            "summary": "Two-milestone rollout over 14 days.",
            "milestones": [
                {
                    "title": "API & Schema",
                    "description": "Core models and endpoints",
                    "target_day_offset": 7,
                }
            ],
            "tasks": [
                {
                    "title": "Build invoice endpoint",
                    "description": "Create REST endpoints",
                    "priority": "high",
                    "start_day_offset": 0,
                    "due_day_offset": 5,
                    "suggested_assignee_username": "dev",
                    "milestone_title": "API & Schema",
                    "subtasks": ["Write serializer", "Add tests"],
                },
                {
                    "title": "Design invoice PDF",
                    "description": "Generate PDF layout",
                    "priority": "medium",
                    "start_day_offset": 10,
                    "due_day_offset": 99,  # Out-of-bounds offset clamped to 14
                    "suggested_assignee_username": "invented_ghost_user",
                    "milestone_title": "API & Schema",
                    "subtasks": ["Template layout"],
                },
            ],
        }
        mock_client = MagicMock()
        mock_client.interactions.create.return_value = SimpleNamespace(
            id="inter_plan_1",
            output_text=json.dumps(mock_plan),
        )
        mock_client_cls.return_value = mock_client

        projects_before = Project.objects.count()
        tasks_before = Task.objects.count()

        self.client.force_authenticate(self.owner)
        preview_res = self.client.post(
            "/api/insights/planner/preview/",
            {
                "workspace_id": self.workspace.id,
                "title": "Billing Revamp",
                "description": "Upgrade billing workflow",
                "expected_completion_period": "2 weeks",
                "team_size": 2,
                "category": "FinTech",
                "member_ids": [self.dev.id],
            },
            format="json",
        )
        self.assertEqual(preview_res.status_code, status.HTTP_200_OK)
        self.assertFalse(preview_res.data["saved"])
        # Preview MUST NOT save anything
        self.assertEqual(Project.objects.count(), projects_before)
        self.assertEqual(Task.objects.count(), tasks_before)

        preview_tasks = preview_res.data["tasks"]
        self.assertEqual(preview_tasks[0]["assignee_id"], self.dev.id)
        # Invented username must be sanitized to None
        self.assertIsNone(preview_tasks[1]["assignee_id"])
        self.assertIsNone(preview_tasks[1]["assignee_username"])
        # Out-of-bounds due date clamped within project period
        self.assertEqual(
            preview_tasks[1]["due_date"], preview_res.data["project"]["due_date"]
        )

        # Approving with an assignee not in approved members is rejected
        bad_approve = self.client.post(
            "/api/insights/planner/approve/",
            {
                "workspace_id": self.workspace.id,
                "name": preview_res.data["project"]["name"],
                "description": preview_res.data["project"]["description"],
                "priority": "high",
                "start_date": preview_res.data["project"]["start_date"],
                "due_date": preview_res.data["project"]["due_date"],
                "members": [self.dev.id],
                "tasks": [
                    {
                        "title": "Bad assignee task",
                        "priority": "medium",
                        "assignee_id": self.outsider.id,
                    }
                ],
            },
            format="json",
        )
        self.assertEqual(bad_approve.status_code, status.HTTP_400_BAD_REQUEST)

        # Valid admin approval persists project, tasks, and subtasks
        approve_res = self.client.post(
            "/api/insights/planner/approve/",
            {
                "workspace_id": self.workspace.id,
                "name": preview_res.data["project"]["name"],
                "description": preview_res.data["project"]["description"],
                "priority": preview_res.data["project"]["priority"],
                "status": "planning",
                "start_date": preview_res.data["project"]["start_date"],
                "due_date": preview_res.data["project"]["due_date"],
                "members": [self.dev.id],
                "milestones": [
                    {
                        "title": milestone["title"],
                        "description": milestone["description"],
                        "target_date": milestone["target_date"],
                    }
                    for milestone in preview_res.data["milestones"]
                ],
                "tasks": preview_tasks,
            },
            format="json",
        )
        self.assertEqual(approve_res.status_code, status.HTTP_201_CREATED)
        self.assertTrue(approve_res.data["saved"])
        self.assertEqual(approve_res.data["created_tasks_count"], 2)
        self.assertEqual(approve_res.data["created_subtasks_count"], 3)
        self.assertEqual(Project.objects.count(), projects_before + 1)
        self.assertEqual(Task.objects.count(), tasks_before + 5)
        saved_project = Project.objects.get(pk=approve_res.data["project"]["id"])
        self.assertEqual(len(saved_project.milestones), 1)
        self.assertEqual(
            saved_project.milestones[0]["target_date"],
            preview_res.data["milestones"][0]["target_date"],
        )
        self.assertNotIn("target_day_offset", saved_project.milestones[0])

    def test_ml_collect_real_training_data_avoids_future_leakage(self):
        from ai_insights.ml_services import collect_real_training_data
        from tasks.models import TaskComment

        today = timezone.localdate()
        completed_proj = Project.objects.create(
            workspace=self.workspace,
            name="Historical Project",
            status=Project.Status.COMPLETED,
            start_date=today - timedelta(days=40),
            due_date=today - timedelta(days=10),
            created_by=self.owner,
        )
        # Task created BEFORE 75% snapshot (day -18) and completed AFTER snapshot (day -12)
        t_early = Task.objects.create(
            project=completed_proj,
            title="Early task",
            status=Task.Status.DONE,
            created_by=self.owner,
        )
        Task.objects.filter(pk=t_early.pk).update(
            created_at=timezone.now() - timedelta(days=35),
            completed_at=timezone.now() - timedelta(days=12),
        )
        # Task created AFTER snapshot (day -12) -> must NOT leak into snapshot features
        t_late = Task.objects.create(
            project=completed_proj,
            title="Late task",
            status=Task.Status.DONE,
            created_by=self.owner,
        )
        Task.objects.filter(pk=t_late.pk).update(
            created_at=timezone.now() - timedelta(days=12),
            completed_at=timezone.now() - timedelta(days=11),
        )
        c_late = TaskComment.objects.create(
            task=t_early, author=self.owner, body="Post-snapshot comment"
        )
        TaskComment.objects.filter(pk=c_late.pk).update(
            created_at=timezone.now() - timedelta(days=11)
        )

        df = collect_real_training_data()
        self.assertEqual(len(df), 1)
        row = df.iloc[0]
        # Snapshot is at day -18: t_early was NOT yet completed at day -18, and c_late did not exist
        self.assertEqual(row["completion_ratio"], 0.0)
        self.assertEqual(row["comment_activity_recent_days"], 0.0)
        self.assertEqual(row["risk"], "low")

    def test_ml_artifact_has_version_metrics_and_roc_auc(self):
        self.client.force_authenticate(self.owner)
        res = self.client.get("/api/insights/ml/", {"workspace_id": self.workspace.id})
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertTrue(res.data["is_baseline"])
        self.assertEqual(res.data["prediction_kind"], "ML prediction (trained model)")
        self.assertIn("roc_auc_ovr", res.data["model_metrics"])
        self.assertIn("class_distribution", res.data["model_metrics"])
        self.assertTrue(res.data["limitations"])
        self.assertGreaterEqual(len(res.data["features"]), 13)
