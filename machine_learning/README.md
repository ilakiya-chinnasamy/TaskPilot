# Machine Learning

Goal: predict which tasks or projects are at risk of missing their deadline.

## Plan
1. Export task data from the backend (status, priority, due date, created date, completed date).
2. Train a simple model with scikit-learn.
3. Serve the predictions through a backend endpoint, for example /api/insights/.
4. Show the results on the AI Insights page.

## Files (to be added)
- train.py: trains the model
- predict.py: loads the model and returns predictions
