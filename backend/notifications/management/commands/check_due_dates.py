from django.core.management.base import BaseCommand

from notifications.services import sync_due_soon_notifications


class Command(BaseCommand):
    help = "Generate notifications for tasks with approaching due dates (next 2 days)."

    def handle(self, *args, **options):
        created = sync_due_soon_notifications()
        self.stdout.write(
            self.style.SUCCESS(f"Created {created} approaching due date notification(s).")
        )
