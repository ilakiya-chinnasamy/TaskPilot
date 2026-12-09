"""Train and cross-validate candidate project delay-risk classifiers."""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import GradientBoostingClassifier, RandomForestClassifier
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    accuracy_score,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
)
from sklearn.model_selection import StratifiedKFold, cross_val_predict, cross_validate
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

from .generate_synthetic_data import FEATURE_COLUMNS, SEED, generate_dataset

RISK_LABELS = ["low", "medium", "high"]
ARTIFACT_PATH = Path(__file__).resolve().parent / "artifacts" / "delay_risk.joblib"
METRICS_PATH = Path(__file__).resolve().parent / "artifacts" / "metrics.json"


def candidate_models() -> dict[str, Pipeline]:
    """Return the requested classifier candidates with safe numeric preprocessing."""
    return {
        "logistic_regression": Pipeline(
            [
                ("imputer", SimpleImputer(strategy="median")),
                ("scaler", StandardScaler()),
                ("classifier", LogisticRegression(max_iter=1500, class_weight="balanced")),
            ]
        ),
        "random_forest": Pipeline(
            [
                ("imputer", SimpleImputer(strategy="median")),
                (
                    "classifier",
                    RandomForestClassifier(
                        n_estimators=250,
                        min_samples_leaf=2,
                        class_weight="balanced",
                        random_state=SEED,
                    ),
                ),
            ]
        ),
        "gradient_boosting": Pipeline(
            [
                ("imputer", SimpleImputer(strategy="median")),
                (
                    "classifier",
                    GradientBoostingClassifier(
                        n_estimators=120,
                        learning_rate=0.05,
                        max_depth=2,
                        random_state=SEED,
                    ),
                ),
            ]
        ),
    }


def train_model(
    frame: pd.DataFrame,
    source: str = "synthetic",
    artifact_path: Path = ARTIFACT_PATH,
    metrics_path: Path = METRICS_PATH,
) -> dict[str, Any]:
    """Compare candidates by stratified CV, persist the best model and metrics."""
    missing = set(FEATURE_COLUMNS + ["risk"]) - set(frame.columns)
    if missing:
        raise ValueError(f"Training data is missing columns: {', '.join(sorted(missing))}")
    frame = frame.dropna(subset=["risk"]).copy()
    class_counts = frame["risk"].value_counts()
    if len(frame) < 20 or len(class_counts) < 2 or int(class_counts.min()) < 2:
        raise ValueError("Training data needs at least 20 rows and 2 examples per risk class.")

    features = frame[FEATURE_COLUMNS].apply(pd.to_numeric, errors="coerce")
    target = frame["risk"].astype(str)
    labels = sorted(target.unique(), key=RISK_LABELS.index)
    folds = min(5, int(class_counts.min()))
    cv = StratifiedKFold(n_splits=folds, shuffle=True, random_state=SEED)
    scoring = {
        "accuracy": "accuracy",
        "precision_macro": "precision_macro",
        "recall_macro": "recall_macro",
        "f1_macro": "f1_macro",
    }

    comparisons: dict[str, dict[str, float]] = {}
    models = candidate_models()
    for name, candidate in models.items():
        scores = cross_validate(
            candidate,
            features,
            target,
            cv=cv,
            scoring=scoring,
            error_score="raise",
        )
        comparisons[name] = {
            metric: round(float(np.mean(scores[f"test_{metric}"])), 4)
            for metric in scoring
        }

    winner = max(comparisons, key=lambda name: comparisons[name]["f1_macro"])
    selected = models[winner]
    out_of_fold = cross_val_predict(selected, features, target, cv=cv, method="predict")
    metrics: dict[str, Any] = {
        "source": source,
        "model": winner,
        "rows": int(len(frame)),
        "cross_validation_folds": folds,
        "class_distribution": {
            label: int(class_counts.get(label, 0)) for label in RISK_LABELS
        },
        "candidate_comparison": comparisons,
        "accuracy": round(float(accuracy_score(target, out_of_fold)), 4),
        "precision_macro": round(
            float(precision_score(target, out_of_fold, average="macro", zero_division=0)),
            4,
        ),
        "recall_macro": round(
            float(recall_score(target, out_of_fold, average="macro", zero_division=0)),
            4,
        ),
        "f1_macro": round(
            float(f1_score(target, out_of_fold, average="macro", zero_division=0)), 4
        ),
        "confusion_matrix": confusion_matrix(
            target, out_of_fold, labels=labels
        ).tolist(),
        "confusion_matrix_labels": labels,
    }
    selected.fit(features, target)
    artifact_path.parent.mkdir(parents=True, exist_ok=True)
    metrics_path.parent.mkdir(parents=True, exist_ok=True)
    joblib.dump(
        {
            "model": selected,
            "features": FEATURE_COLUMNS,
            "reference_values": {
                column: float(features[column].median()) for column in FEATURE_COLUMNS
            },
            "source": source,
            "model_name": winner,
            "metrics": metrics,
        },
        artifact_path,
    )
    metrics_path.write_text(json.dumps(metrics, indent=2) + "\n", encoding="utf-8")
    return metrics


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path)
    parser.add_argument("--source", choices=["synthetic", "real"], default="synthetic")
    parser.add_argument("--output", type=Path, default=ARTIFACT_PATH)
    parser.add_argument("--metrics", type=Path, default=METRICS_PATH)
    args = parser.parse_args()
    if args.data:
        frame = pd.read_csv(args.data)
    elif args.source == "synthetic":
        frame = generate_dataset()
    else:
        parser.error("--data is required when --source=real")
    metrics = train_model(frame, args.source, args.output, args.metrics)
    print(json.dumps(metrics, indent=2))


if __name__ == "__main__":
    main()
