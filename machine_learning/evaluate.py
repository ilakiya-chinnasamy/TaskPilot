"""Evaluate delay-risk classifiers and save CV metrics and confusion matrix."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import pandas as pd

from .generate_synthetic_data import generate_dataset
from .train import ARTIFACT_PATH, METRICS_PATH, train_model


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path)
    parser.add_argument("--source", choices=["synthetic", "real"], default="synthetic")
    parser.add_argument("--metrics", type=Path, default=METRICS_PATH)
    parser.add_argument("--model", type=Path, default=ARTIFACT_PATH)
    args = parser.parse_args()
    if args.data:
        frame = pd.read_csv(args.data)
    elif args.source == "synthetic":
        frame = generate_dataset()
    else:
        parser.error("--data is required when --source=real")

    metrics = train_model(frame, args.source, args.model, args.metrics)
    print(f"Version:   {metrics.get('version', '2.0.0')} ({metrics.get('split_strategy', 'cv')})")
    print(f"Dataset:   {metrics['rows']} rows (train={metrics.get('train_rows')}, test={metrics.get('test_rows')})")
    print(f"Accuracy:  {metrics['accuracy']:.3f}")
    print(f"Precision: {metrics['precision_macro']:.3f} (macro)")
    print(f"Recall:    {metrics['recall_macro']:.3f} (macro)")
    print(f"F1:        {metrics['f1_macro']:.3f} (macro)")
    if metrics.get("roc_auc_ovr") is not None:
        print(f"ROC-AUC:   {metrics['roc_auc_ovr']:.3f} (macro OvR)")
    print(f"Classes:   {metrics['class_distribution']}")
    print(f"Confusion matrix labels: {metrics['confusion_matrix_labels']}")
    print("Confusion matrix (rows=actual, columns=predicted):")
    for row in metrics["confusion_matrix"]:
        print("  " + " ".join(f"{value:4d}" for value in row))
    print(f"Full candidate comparison saved to {args.metrics}")
    print(f"Selected model saved to {args.model}")
    print(json.dumps(metrics["candidate_comparison"], indent=2))


if __name__ == "__main__":
    main()
