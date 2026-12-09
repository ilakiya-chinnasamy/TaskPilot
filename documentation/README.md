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

## Frontend Setup
```powershell
cd frontend
npm install
npm run dev
```
Frontend runs at `http://localhost:5173`.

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
| `insights/` | `status/`, `analyze/`, `ask/`, `breakdown/` |
