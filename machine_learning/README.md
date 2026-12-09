# TaskPilot machine learning

The root [README](../README.md) contains the model card, synthetic-data assumptions
and limitations, real-data retraining policy, and model metrics.

From the repository root, install `backend/requirements.txt`, then run:

```bash
python -m machine_learning.generate_synthetic_data
python -m machine_learning.evaluate
```

The generator writes 800 deterministic project snapshots to
`machine_learning/data/synthetic_projects.csv`. Evaluation compares logistic
regression, random forest, and gradient boosting with stratified cross-validation,
then writes the selected model and metrics under `machine_learning/artifacts/`.
From `backend/`, run `python manage.py retrain_delay_model` to try the completed
project history; the command uses the synthetic dataset if the real-data threshold
is not met.
