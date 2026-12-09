# TaskPilot Documentation

A project management SaaS platform with a React frontend, Django REST API backend, and machine learning insights.

## Folder Structure
- `frontend/`: React + Vite web application
- `backend/`: Django + DRF REST API (`accounts`, `workspaces`, `projects`, `tasks`, `notifications`, `activity`, `ai_insights`)
- `machine_learning/`: ML training, evaluation, and prediction scripts
- `documentation/`: Project and API documentation

## Requirements
- Python 3.11+
- Node.js 18+
- Docker Desktop or Docker Engine (optional, for Compose)

## Backend Setup
```powershell
cd backend
python -m venv venv
venv\Scripts\activate
pip install -r requirements.txt
copy .env.example .env
# Set a strong DJANGO_SECRET_KEY in backend/.env
python manage.py migrate
python manage.py runserver
```
API runs at `http://127.0.0.1:8000` (health check: `GET /api/health/`).

For the AI assistant, set `ANTHROPIC_API_KEY` in `backend/.env`. Without it, chat
uses the local rule-based answerer. The key is read only by Django and is never
returned to the frontend. The optional Gemini key enables health reports; task
breakdown uses rule-based suggestions when Gemini is not configured.

### macOS / Linux

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
python manage.py migrate
python manage.py runserver
```

## Frontend Setup
```powershell
cd frontend
npm install
npm run dev
```
Frontend runs at `http://localhost:5173`.

## Demo workspace

After migrations, run `python manage.py seed_demo` from `backend/`. This creates
three demo accounts and the TaskPilot Demo Workspace. The default local-only
password is `TaskPilotDemo!2026`; override it with `DEMO_PASSWORD` or
`--password`. Do not use the demo credentials in production.

## Docker Compose

From the repository root, copy `.env.example` to `.env`, replace the placeholder
secret values, then run `docker compose up --build`. The API is on port 8000 and
the nginx-served SPA is on port 8080. The backend applies migrations on startup.
To populate the demo workspace:

```powershell
docker compose exec backend python manage.py seed_demo
```

Compose uses PostgreSQL; local development uses SQLite unless `DATABASE_URL` or
PostgreSQL settings are supplied.

## Running Tests
```powershell
cd backend
python manage.py test
```

## API Endpoints (`/api/`)
Except `health/`, `auth/register/`, `auth/login/`, and `auth/refresh/`, include:
```http
Authorization: Bearer <access token>
```

| Endpoint | Methods & Purpose |
|---|---|
| `health/` | `GET` — Server health check |
| `auth/register/`, `auth/login/`, `auth/refresh/` | `POST` — Registration, JWT login, token refresh |
| `auth/me/` | `GET`, `PATCH` — Current user profile |
| `workspaces/` | CRUD + `add_member/`, `remove_member/` |
| `projects/` | CRUD for workspace projects |
| `tasks/` | CRUD + filters (`?project=1&status=todo`) |
| `notifications/` | List + `mark_all_read/` |
| `activity/` | `GET` — Workspace activity feed |
| `analytics/overview/` | `GET` — Workspace totals, workload, trends, and deadlines |
| `analytics/projects/<id>/` | `GET` — Project analytics |
| `insights/status/` | `GET` — Gemini and assistant provider status; no API keys |
| `insights/analyze/` | `POST` — Gemini structured health report (requires Gemini key) |
| `insights/ask/` | `POST` — Workspace-scoped Claude chat or rule-based fallback |
| `insights/breakdown/` | `POST` — Draft tasks/subtasks; Gemini or rule-based suggestions |
| `insights/ml/` | `GET` — Delay predictions, rankings, workload chart, and proposals |

The chat request can include `question`, optional `workspace_id` or `project_id`,
and up to 10 prior `{role, content}` messages. Every reply includes `provider`,
`model`, and `ai_generated: true`. `insights/ml/` accepts optional workspace/project
filters. Workload proposal acceptance is a normal `PATCH /tasks/<id>/` request,
which creates activity and assignment notifications.

## API examples

```http
POST /api/insights/ask/
Authorization: Bearer <access token>
Content-Type: application/json

{"workspace_id": 1, "question": "What's at risk this week?"}
```

```http
GET /api/insights/ml/?workspace_id=1
Authorization: Bearer <access token>
```

For model features, training assumptions, metrics, and limitations, see the
[root model card](../README.md#model-card).
