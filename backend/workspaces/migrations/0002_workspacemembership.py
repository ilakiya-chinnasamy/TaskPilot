import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


def migrate_members_forward(apps, schema_editor):
    Workspace = apps.get_model("workspaces", "Workspace")
    WorkspaceMembership = apps.get_model("workspaces", "WorkspaceMembership")

    for workspace in Workspace.objects.all():
        if workspace.owner_id:
            WorkspaceMembership.objects.get_or_create(
                workspace_id=workspace.id,
                user_id=workspace.owner_id,
                defaults={"role": "owner"},
            )
        for member in workspace.members.all():
            if member.id == workspace.owner_id:
                continue
            WorkspaceMembership.objects.get_or_create(
                workspace_id=workspace.id,
                user_id=member.id,
                defaults={"role": "member"},
            )


def migrate_members_backward(apps, schema_editor):
    Workspace = apps.get_model("workspaces", "Workspace")
    WorkspaceMembership = apps.get_model("workspaces", "WorkspaceMembership")

    for membership in WorkspaceMembership.objects.all():
        workspace = Workspace.objects.get(pk=membership.workspace_id)
        workspace.members.add(membership.user_id)


class Migration(migrations.Migration):

    dependencies = [
        ("workspaces", "0001_initial"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name="WorkspaceMembership",
            fields=[
                (
                    "id",
                    models.BigAutoField(
                        auto_created=True,
                        primary_key=True,
                        serialize=False,
                        verbose_name="ID",
                    ),
                ),
                (
                    "role",
                    models.CharField(
                        choices=[
                            ("owner", "Owner"),
                            ("admin", "Admin"),
                            ("member", "Member"),
                            ("viewer", "Viewer"),
                        ],
                        default="member",
                        max_length=20,
                    ),
                ),
                ("joined_at", models.DateTimeField(auto_now_add=True)),
                (
                    "user",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="workspace_memberships",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
                (
                    "workspace",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="memberships",
                        to="workspaces.workspace",
                    ),
                ),
            ],
            options={
                "ordering": ["joined_at", "id"],
                "unique_together": {("workspace", "user")},
            },
        ),
        migrations.RunPython(migrate_members_forward, migrate_members_backward),
        migrations.RemoveField(
            model_name="workspace",
            name="members",
        ),
        migrations.AddField(
            model_name="workspace",
            name="members",
            field=models.ManyToManyField(
                blank=True,
                related_name="workspaces",
                through="workspaces.WorkspaceMembership",
                to=settings.AUTH_USER_MODEL,
            ),
        ),
        migrations.AlterModelOptions(
            name="workspace",
            options={"ordering": ["-created_at"]},
        ),
    ]
