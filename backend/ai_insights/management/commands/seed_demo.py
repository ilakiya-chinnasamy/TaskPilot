import os
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone

from projects.models import Project
from tasks.models import Task
from workspaces.models import Workspace


class Command(BaseCommand):
    help = "Create an idempotent demo workspace with projects, users, and tasks."

    def add_arguments(self, parser):
        parser.add_argument(
            "--password",
            default=os.getenv("DEMO_PASSWORD", "TaskPilotDemo!2026"),
            help="Password assigned to the demo users.",
        )

    @transaction.atomic
    def handle(self, *args, **options):
        user_model = get_user_model()
        password = options["password"]
        owner = self._user(
            user_model,
            "demo_admin",
            "demo.admin@example.test",
            "Demo",
            "Admin",
            password,
        )
        developer = self._user(
            user_model,
            "demo_dev",
            "demo.dev@example.test",
            "Demo",
            "Developer",
            password,
        )
        designer = self._user(
            user_model,
            "demo_design",
            "demo.design@example.test",
            "Demo",
            "Designer",
            password,
        )

        workspace, _ = Workspace.objects.get_or_create(
            name="TaskPilot Demo Workspace",
            owner=owner,
        )
        workspace.members.add(owner, developer, designer)
        today = timezone.localdate()
        projects = {}
        for name, description, state, due_offset in [
            (
                "Release Readiness",
                "Prepare the next product release and close delivery risks.",
                Project.Status.IN_PROGRESS,
                5,
            ),
            (
                "Customer Portal",
                "Ship the first self-service customer portal.",
                Project.Status.IN_PROGRESS,
                -2,
            ),
            (
                "Design System",
                "Document and deliver reusable interface components.",
                Project.Status.COMPLETED,
                -12,
            ),
        ]:
            project, _ = Project.objects.get_or_create(
                workspace=workspace,
                name=name,
                defaults={
                    "description": description,
                    "status": state,
                    "start_date": today - timedelta(days=24),
                    "due_date": today + timedelta(days=due_offset),
                    "created_by": owner,
                },
            )
            projects[name] = project

        task_specs = [
            (
                "Release Readiness",
                "Review release blockers",
                Task.Status.IN_PROGRESS,
                Task.Priority.URGENT,
                -1,
                8,
                developer,
            ),
            (
                "Release Readiness",
                "Complete regression checklist",
                Task.Status.TODO,
                Task.Priority.HIGH,
                2,
                6,
                designer,
            ),
            (
                "Release Readiness",
                "Publish release notes",
                Task.Status.TODO,
                Task.Priority.MEDIUM,
                4,
                3,
                None,
            ),
            (
                "Customer Portal",
                "Resolve authentication timeout",
                Task.Status.IN_PROGRESS,
                Task.Priority.HIGH,
                -3,
                12,
                developer,
            ),
            (
                "Customer Portal",
                "Review accessible navigation",
                Task.Status.TODO,
                Task.Priority.MEDIUM,
                3,
                5,
                designer,
            ),
            (
                "Design System",
                "Create button component guidelines",
                Task.Status.DONE,
                Task.Priority.MEDIUM,
                -15,
                4,
                designer,
            ),
            (
                "Design System",
                "Add component usage examples",
                Task.Status.DONE,
                Task.Priority.LOW,
                -13,
                3,
                developer,
            ),
        ]
        seeded_tasks = {}
        for (
            project_name,
            title,
            state,
            priority,
            due_offset,
            estimated_hours,
            assignee,
        ) in task_specs:
            task, _ = Task.objects.get_or_create(
                project=projects[project_name],
                title=title,
                defaults={
                    "status": state,
                    "priority": priority,
                    "due_date": today + timedelta(days=due_offset),
                    "estimated_hours": estimated_hours,
                    "assignee": assignee,
                    "created_by": owner,
                },
            )
            seeded_tasks[title] = task
        seeded_tasks["Complete regression checklist"].blocked_by.add(
            seeded_tasks["Review release blockers"]
        )

        self.stdout.write(
            self.style.SUCCESS(
                "Demo workspace ready: TaskPilot Demo Workspace. "
                "Log in as demo_admin, demo_dev, or demo_design."
            )
        )

    @staticmethod
    def _user(user_model, username, email, first_name, last_name, password):
        user, _ = user_model.objects.get_or_create(
            username=username,
            defaults={
                "email": email,
                "first_name": first_name,
                "last_name": last_name,
                "is_active": True,
            },
        )
        user.email = email
        user.first_name = first_name
        user.last_name = last_name
        user.is_active = True
        user.set_password(password)
        user.save()
        return user
