"""Train and cross-validate candidate project delay-risk classifiers."""

from __future__ import annotations

import argparse
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd
from sklearn.base import clone
from sklearn.ensemble import GradientBoostingClassifier, RandomForestClassifier
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    accuracy_score,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
    roc_auc_score,
)
from sklearn.model_selection import StratifiedKFold, cross_validate, train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

from .generate_synthetic_data import FEATURE_COLUMNS, SEED, generate_dataset

MODEL_VERSION = "2.0.0"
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


def _split_train_test(
    frame: pd.DataFrame,
    features: pd.DataFrame,
    target: pd.Series,
) -> tuple[pd.DataFrame, pd.DataFrame, pd.Series, pd.Series, str]:
    """Use a time-based 80/20 split when snapshot_date is available, else stratified."""
    if "snapshot_date" in frame.columns and frame["snapshot_date"].notna().all():
        ordered = frame.assign(_orig_idx=frame.index).sort_values("snapshot_date")
        split_idx = int(len(ordered) * 0.8)
        if 10 <= split_idx < len(ordered) - 4:
            train_pos = ordered.iloc[:split_idx]["_orig_idx"]
            test_pos = ordered.iloc[split_idx:]["_orig_idx"]
            y_train = target.loc[train_pos]
            y_test = target.loc[test_pos]
            if y_train.nunique() >= 2 and int(y_train.value_counts().min()) >= 2 and y_test.nunique() >= 2:
                return (
                    features.loc[train_pos],
                    features.loc[test_pos],
                    y_train,
                    y_test,
                    "time_based_80_20",
                )

    X_train, X_test, y_train, y_test = train_test_split(
        features,
        target,
        test_size=0.2,
        stratify=target,
        random_state=SEED,
    )
    return X_train, X_test, y_train, y_test, "stratified_80_20"


def _compute_multiclass_roc_auc(
    y_true: pd.Series,
    proba: np.ndarray,
    estimator_classes: list[str],
    labels: list[str],
) -> float | None:
    present = sorted(lbl for lbl in labels if lbl in set(y_true))
    if len(present) < 2:
        return None
    col_indices = [estimator_classes.index(lbl) for lbl in present if lbl in estimator_classes]
    if len(col_indices) != len(present):
        return None
    sub_proba = proba[:, col_indices]
    row_sums = sub_proba.sum(axis=1, keepdims=True)
    sub_proba = np.where(row_sums > 0, sub_proba / row_sums, 1.0 / len(present))
    if len(present) == 2:
        return round(float(roc_auc_score((y_true == present[1]).astype(int), sub_proba[:, 1])), 4)
    return round(
        float(
            roc_auc_score(
                y_true,
                sub_proba,
                multi_class="ovr",
                average="macro",
                labels=present,
            )
        ),
        4,
    )


def train_model(
    frame: pd.DataFrame,
    source: str = "synthetic",
    artifact_path: Path = ARTIFACT_PATH,
    metrics_path: Path = METRICS_PATH,
    usable_real_projects: int | None = None,
) -> dict[str, Any]:
    """Compare candidates via CV on train split, evaluate on holdout, persist versioned artifact."""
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

    X_train, X_test, y_train, y_test, split_strategy = _split_train_test(
        frame, features, target
    )
    train_class_counts = y_train.value_counts()
    folds = min(5, int(train_class_counts.min()))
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
            X_train,
            y_train,
            cv=cv,
            scoring=scoring,
            error_score="raise",
        )
        comparisons[name] = {
            metric: round(float(np.mean(scores[f"test_{metric}"])), 4)
            for metric in scoring
        }

    winner = max(comparisons, key=lambda name: comparisons[name]["f1_macro"])
    holdout_estimator = clone(models[winner])
    holdout_estimator.fit(X_train, y_train)
    test_pred = holdout_estimator.predict(X_test)
    test_proba = holdout_estimator.predict_proba(X_test)
    roc_auc = _compute_multiclass_roc_auc(
        y_test,
        test_proba,
        list(holdout_estimator.classes_),
        labels,
    )

    trained_at = datetime.now(timezone.utc).isoformat()
    is_baseline = source != "real"
    limitations = (
        "Baseline model trained on synthetic project snapshots because fewer than 30 "
        "completed, dated real projects with >= 2 risk classes exist in the database. "
        "Synthetic metrics do not estimate real-world accuracy; collect completed historical "
        "projects with start/due dates and task completion timestamps to train on real data."
        if is_baseline
        else "Trained on real historical completed projects. Accuracy may still vary on new "
        "project types or small sample sizes."
    )

    metrics: dict[str, Any] = {
        "version": MODEL_VERSION,
        "trained_at": trained_at,
        "source": source,
        "is_baseline": is_baseline,
        "model": winner,
        "features": list(FEATURE_COLUMNS),
        "rows": int(len(frame)),
        "dataset_size": int(len(frame)),
        "train_rows": int(len(X_train)),
        "test_rows": int(len(X_test)),
        "split_strategy": split_strategy,
        "cross_validation_folds": folds,
        "usable_real_projects": usable_real_projects,
        "class_distribution": {
            label: int(class_counts.get(label, 0)) for label in RISK_LABELS
        },
        "candidate_comparison": comparisons,
        "accuracy": round(float(accuracy_score(y_test, test_pred)), 4),
        "precision_macro": round(
            float(precision_score(y_test, test_pred, average="macro", zero_division=0)),
            4,
        ),
        "recall_macro": round(
            float(recall_score(y_test, test_pred, average="macro", zero_division=0)),
            4,
        ),
        "f1_macro": round(
            float(f1_score(y_test, test_pred, average="macro", zero_division=0)), 4
        ),
        "roc_auc_ovr": roc_auc,
        "confusion_matrix": confusion_matrix(
            y_test, test_pred, labels=labels
        ).tolist(),
        "confusion_matrix_labels": labels,
        "limitations": limitations,
    }

    final_model = clone(models[winner])
    final_model.fit(features, target)
    artifact_path.parent.mkdir(parents=True, exist_ok=True)
    metrics_path.parent.mkdir(parents=True, exist_ok=True)
    joblib.dump(
        {
            "version": MODEL_VERSION,
            "trained_at": trained_at,
            "model": final_model,
            "features": list(FEATURE_COLUMNS),
            "reference_values": {
                column: float(features[column].median()) for column in FEATURE_COLUMNS
            },
            "source": source,
            "is_baseline": is_baseline,
            "model_name": winner,
            "dataset_size": int(len(frame)),
            "metrics": metrics,
            "limitations": limitations,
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
