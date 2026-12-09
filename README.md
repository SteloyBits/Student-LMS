# Student LMS

A full-stack Learning Management System built with **FastAPI**, **SQLModel**, **PostgreSQL (Supabase)**, and a responsive **HTML / CSS / JavaScript** frontend.

## Project Structure

- `api/index.py` — Vercel Python ASGI entrypoint exporting `backend.main:app`
- `backend/` — FastAPI app, SQLModel database models, Pydantic schemas, and routers (`auth`, `courses`, `materials`, `enrollments`, `progress`)
- `frontend/` — Static web client (`index.html`, `login.html`, `signup.html`, `dashboard.html`, `course-details.html`, `course-form.html`, `css/`, `js/`)
- `vercel.json` — Serves `frontend/` from Vercel's Edge CDN and routes API paths to FastAPI

## Local Development

1. Copy `.env.example` to `.env.local` (or `.env`) and configure `DATABASE_URL` (leave blank to use the local SQLite fallback).
2. Install dependencies and start the server:
   ```bash
   pip install -r requirements.txt
   uvicorn backend.main:app --reload
   ```
3. Open `http://127.0.0.1:8000` (API docs at `http://127.0.0.1:8000/docs`).

## Deploying to Vercel

1. Push this repository to GitHub (or run `npx vercel` from the project root).
2. Import the repository into **Vercel**:
   - **Framework Preset:** `Other` (auto-configured via `vercel.json`)
   - **Root Directory:** `./` (project root)
3. Add your Supabase connection string under **Project Settings -> Environment Variables**:
   - **`DATABASE_URL`**: Paste your Supabase **Session Pooler** (port `5432`) or **Transaction Pooler** (port `6543`) URI:
     ```text
     postgresql://postgres.<project-ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres?sslmode=require
     ```
   - *(Alternatively, connect the official Vercel Supabase integration — `POSTGRES_URL` is detected automatically.)*
   - *(Optional)* **`SKIP_DB_CREATE_ALL=1`**: Set once tables are already created in Supabase to speed up serverless cold starts.
4. Deploy and verify `https://<your-app>.vercel.app/health` returns `{"status":"ok","database":"connected"}`.
