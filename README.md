# TaskPilot

An intelligent project management SaaS platform built with Django REST Framework, React + Vite, and scikit-learn.

## Project Structure
- `backend/` — Django 5.2 + DRF + SimpleJWT REST API (`accounts`, `workspaces`, `projects`, `tasks`, `notifications`, `activity`, `ai_insights`)
- `frontend/` — React + Vite web interface
- `machine_learning/` — ML dataset generation, model training, and evaluation
- `documentation/` — Setup and API reference

## Quick Start

### 1. Backend
```bash
cd backend
python -m venv venv
# Windows: venv\Scripts\activate
# macOS/Linux: source venv/bin/activate
pip install -r requirements.txt
cp .env.example .env   # Windows: copy .env.example .env
# Edit backend/.env and set DJANGO_SECRET_KEY
python manage.py migrate
python manage.py runserver
```

### 2. Frontend
```bash
cd frontend
npm install
npm run dev
```

### 3. Tests & Build
```bash
# Backend tests
cd backend && python manage.py test

# Frontend production build
cd frontend && npm run build
```

See [documentation/README.md](documentation/README.md) for endpoint details.
