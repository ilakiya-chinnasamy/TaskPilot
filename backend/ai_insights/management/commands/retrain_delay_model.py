import sys

from django.conf import settings
from django.core.management.base import BaseCommand

PROJECT_ROOT = settings.BASE_DIR.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from machine_learning.generate_synthetic_data import generate_dataset
from machine_learning.train import ARTIFACT_PATH, METRICS_PATH, train_model
from ai_insights.ml_services import (
    MINIMUM_REAL_PROJECTS,
    collect_real_training_data,
)


class Command(BaseCommand):
    help = "Train delay-risk model from completed projects or use synthetic data."

    def add_arguments(self, parser):
        parser.add_argument(
            "--minimum-projects",
            type=int,
            default=MINIMUM_REAL_PROJECTS,
            help="Minimum completed projects required for training on real data.",
        )

    def handle(self, *args, **options):
        minimum_projects = options["minimum_projects"]
        if minimum_projects < 2:
            raise ValueError("--minimum-projects must be at least 2.")
        real_data = collect_real_training_data()
        class_counts = real_data["risk"].value_counts() if not real_data.empty else {}
        enough_samples = (
            len(real_data) >= minimum_projects
            and len(class_counts) >= 2
            and int(class_counts.min()) >= 2
        )
        if enough_samples:
            frame = real_data
            source = "real"
            self.stdout.write(
                f"Training on {len(frame)} completed project snapshots."
            )
        else:
            frame = generate_dataset()
            source = "synthetic"
            self.stdout.write(
                self.style.WARNING(
                    f"Only {len(real_data)} usable completed projects are available; "
                    "falling back to the synthetic training dataset."
                )
            )
        metrics = train_model(
            frame,
            source,
            ARTIFACT_PATH,
            METRICS_PATH,
            usable_real_projects=len(real_data),
        )
        self.stdout.write(
            self.style.SUCCESS(
                f"Saved {source} {metrics['model']} model; "
                f"cross-validated macro F1={metrics['f1_macro']:.3f}."
            )
        )
