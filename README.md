# TaskPilot

An intelligent project-management application built with Django REST Framework,
React + Vite, PostgreSQL, and scikit-learn.

## Project structure

- `backend/` — Django REST API and management commands
- `frontend/` — React + Vite application
- `machine_learning/` — synthetic data, training, saved models, and evaluation
- `documentation/` — API reference and setup details
- `docker-compose.yml` — Django, PostgreSQL, and nginx deployment

## Architecture

```mermaid
flowchart LR
  person[User browser] --> web[React + Vite SPA]
  web -->|JWT API requests| django[Django REST API]
  django <--> postgres[(PostgreSQL)]
  django -->|saved joblib model| ml[scikit-learn insights]
  django --> assistant[Workspace assistant]
  assistant -->|ANTHROPIC_API_KEY configured| claude[Claude API]
  assistant -->|otherwise| rules[Grounded rule-based answers]
```

The assistant rebuilds its context from the signed-in user's workspace memberships
on each request. Claude credentials stay in the backend. Replies are visibly labelled
**AI-generated**; with no Claude key, the app uses a deterministic workspace-scoped
answerer. Ranked tasks and task/subtask plans are suggestions and are only persisted
after a user accepts them.

## Setup

### Windows PowerShell

```powershell
Copy-Item backend\.env.example backend\.env
Copy-Item frontend\.env.example frontend\.env
# Replace DJANGO_SECRET_KEY and optionally set ANTHROPIC_API_KEY.
py -3 -m venv backend\venv
backend\venv\Scripts\Activate.ps1
pip install -r backend\requirements.txt
Set-Location backend
python manage.py migrate
python manage.py seed_demo
python manage.py runserver
```

In another terminal:

```powershell
Set-Location frontend
npm ci
npm run dev
```

### macOS / Linux

```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
python3 -m venv backend/.venv
source backend/.venv/bin/activate
pip install -r backend/requirements.txt
cd backend
python manage.py migrate
python manage.py seed_demo
python manage.py runserver
```

In another terminal:

```bash
cd frontend
npm ci
npm run dev
```

### Docker Compose

Copy `.env.example` to `.env`, replace the Django and PostgreSQL placeholders, then:

```bash
docker compose up --build
docker compose exec backend python manage.py seed_demo
```

The frontend is served at `http://localhost:8080`; Django runs at
`http://localhost:8000`. Compose migrates the database on backend startup and keeps
PostgreSQL data in a named Docker volume. Use `docker compose down` to stop services.

### Demo accounts

`seed_demo` creates `demo_admin`, `demo_dev`, and `demo_design` in the
**TaskPilot Demo Workspace**. Their default password is `TaskPilotDemo!2026`; set
`DEMO_PASSWORD` or pass `--password` to change it. Demo credentials are for local
demonstrations only—never use them in a deployed environment.

## Application pages and data

The authenticated pages use REST endpoints rather than fixture records:

| Page | Live data |
|---|---|
| Dashboard | Workspace analytics, trends, and deadlines |
| Workspaces | Workspace and membership endpoints |
| Projects | Project CRUD |
| Kanban board and List view | Task list, filters, and task updates |
| Calendar | Task deadlines |
| Task details | Task, subtasks, dependencies, and activity |
| Team | Workspace members and workload analytics |
| Notifications | User notifications |
| Client Portal | Project-scoped client visibility and status updates (client accounts only) |
| Reports | Analytics and task exports |
| AI Insights | Scoped assistant, model predictions, and reviewed suggestions |
| Settings | Authenticated profile and password endpoints |

Empty workspaces display empty states; the demo seeder populates representative
projects and tasks for a fresh local install.

### Client portal

Workspace owners and admins can grant an existing account access to an individual
project. A client sees only projects with an explicit project grant, through the
separate `/client-portal` page and `/api/client/projects/` read-only API. The portal
shows each shared project's name, description, status, due date, progress, task
counts, public milestones, client-facing updates, and—only when enabled by an
owner/admin—a delivery-risk level with a plain-language reason. A separate
owner/admin setting can share a read-only task list; it contains only task title,
status, and due date.

Clients cannot browse workspaces, team members, project boards, task details,
comments, activity, analytics, notifications belonging to others, reports, AI
insights, or assistant/ML proposal endpoints. Their notification inbox contains
only updates for projects they can access, and their only write action is marking
those notifications read. Owners/admins manage project grants and sharing options;
owners, admins, and members can post client-facing updates. Viewer, member, admin,
and owner workspace permissions otherwise retain their existing behavior. See
[docs/FEATURES.md](docs/FEATURES.md) for the full visibility boundary.

## Environment variables

| Variable | Used by | Purpose |
|---|---|---|
| `DJANGO_SECRET_KEY` | Backend | Django signing key; set a unique random value |
| `DJANGO_DEBUG` | Backend | Set `False` in deployed environments |
| `DJANGO_ALLOWED_HOSTS` | Backend | Comma-separated allowed host names |
| `CSRF_TRUSTED_ORIGINS`, `CORS_ALLOWED_ORIGINS` | Backend | Browser origin allowlists |
| `DATABASE_URL` | Backend | PostgreSQL connection string; SQLite is used when unset locally |
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_HOST`, `POSTGRES_PORT` | Compose | PostgreSQL service configuration |
| `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` | Backend | Optional Claude chat; without a key, rules answer questions |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Backend | Optional Gemini reports; task plans fall back to rules |
| `DEMO_PASSWORD` | Seed command | Password for the local demo accounts |
| `VITE_API_URL` | Frontend build | Public API base URL; contains no provider credentials |

## Tests and build

```powershell
Set-Location backend
python manage.py test

Set-Location ..\frontend
npm run typecheck
npm run build

Set-Location ..
docker compose config
```

See [documentation/README.md](documentation/README.md) for the API reference and
additional setup notes.

## Screenshots

Screenshots are not committed yet. For a viva capture, run the seeded local app,
sign in with a demo account, and save images such as `dashboard.png`,
`ai-insights.png`, and `kanban.png` under `documentation/screenshots/`. Do not
include tokens, email addresses, or provider credentials in screenshots.

## Viva demo script

1. Sign in as `demo_admin` and show the seeded workspace, members, and projects.
2. Open Dashboard and point out live overdue work, completion trend, and deadlines.
3. Move a task on Kanban; show its status change and resulting activity/notification.
4. Open AI Insights and ask “What's at risk this week?”; show the AI-generated label
   and Claude/rule-based provider state.
5. Show a project risk card and its concrete contributing reasons; note the displayed
   training source and synthetic evaluation limitations.
6. Review ranked task scores and the workload chart. Accept or dismiss a proposed
   move, noting that acceptance goes through the normal task update endpoint.
7. Enter a goal in Task Breakdown, inspect the task/subtask suggestions, and add only
   the selected suggestions.
8. Explain that no provider key is needed for the deterministic assistant or ML
   model demo; external Claude calls require a server-side key.

## Machine-learning insights

The AI Insights page also includes local, scikit-learn delivery intelligence served
from `GET /api/insights/ml/` (optional `workspace_id` and `project_id` query
parameters). The saved model is `machine_learning/artifacts/delay_risk.joblib`;
the API identifies its source as `synthetic` or `real` on every result.

### Training data and assumptions

`machine_learning/generate_synthetic_data.py` creates 800 reproducible project
snapshots (fixed seed `20261209`) with task counts, completion ratio, deadlines,
completion dates and completion times, overdue and blocked work, dependency load,
recent task velocity, team size, weighted estimated workload, and capacity. The
labels are generated from a noisy weighted risk signal, not observed delivery
outcomes. Synthetic data is a bootstrapping/demo dataset, not evidence of real-world
accuracy; it represents no customer or team. Simulated task estimates range from
1.5 to 7.5 hours; team capacity is 30 hours per member for the planning window;
project completion is on time for Low, 1–7 days late for Medium, and 8–30 days late
for High. Labels use a noisy normalized signal: overdue work (24%), tasks remaining
per day (22%), blocked tasks (13%), high-priority backlog (12%), completion ratio
(10%), dependency load (10%), recent velocity (6%), and team size (3%), with
Gaussian noise (standard deviation 0.09) and cutoffs at 0.27/0.54.

Real training is attempted with `python manage.py retrain_delay_model` from
`backend/`. It uses projects marked completed with a due date and task completion
timestamps, and trains on real data only with at least 30 usable projects and at
least two examples in two risk classes. Otherwise it retrains and saves the
synthetic model. The real-data snapshot is estimated at 75% of each project's
scheduled duration; a project is Low risk if it completed on time, Medium if it
finished 1–7 days late, and High if it finished more than 7 days late. Projects
without a usable completion date or deadline are excluded.

### Model card

- **Purpose:** estimate project deadline risk and explain the strongest local
  feature contributions. This is decision support, not a delivery guarantee.
- **Candidates:** logistic regression, random forest, and gradient boosting are
  compared with stratified cross-validation; the highest macro-F1 candidate is
  saved. Metrics and the confusion matrix are saved to
  `machine_learning/artifacts/metrics.json`.
- **Synthetic-model evaluation (800 projects, 5-fold out-of-fold):** random
  forest selected; accuracy **77.5%**, macro precision **71.8%**, macro recall
  **73.8%**, and macro F1 **72.7%**. The confusion matrix (actual rows and
  predicted columns in Low/Medium/High order) is
  `[[294, 52, 0], [56, 276, 42], [0, 30, 50]]`. Candidate macro-F1 scores:
  logistic regression **70.2%**, random forest **72.5%**, gradient boosting
  **67.8%**. These evaluate agreement with generated labels only.
- **Other insights:** task ranking is an explicit 100-point weighted formula
  (priority 40, deadline 30, dependency criticality 20, project risk 10), not ML.
  Workload proposals compare priority/deadline-weighted estimated hours against
  an assumed 30 focus-hour backlog capacity per member. Missing task estimates
  count as four hours. These assumptions are configurable in the documented
  service code, not learned member performance.
- **Limits:** synthetic labels are heuristic and its metrics only measure
  reproduction of those labels. Real training is project-level, workspace task
  history is incomplete for older projects, and it can be biased by sparse or
  unusual teams. Validate against prospective outcomes before using it for
  staffing or delivery commitments. A workload proposal is never applied without
  user acceptance; accepted moves use the ordinary task update endpoint.

After installing requirements, generate data and evaluate/train the default model:

```bash
python -m machine_learning.generate_synthetic_data
python -m machine_learning.evaluate
```

The frontend labels each result **“Model trained on synthetic data”** or
**“Model trained on your data”** and shows an empty state when projects/tasks
are not available.
