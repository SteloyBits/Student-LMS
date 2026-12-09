from contextlib import asynccontextmanager
import logging
import os
from pathlib import Path

from fastapi import Depends, FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text
from sqlmodel import Session

try:
    from backend.database import create_tables, get_db
    from backend.routers import auth, courses, enrollments, materials, progress
except ImportError:
    from database import create_tables, get_db
    from routers import auth, courses, enrollments, materials, progress

logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    if os.getenv("SKIP_DB_CREATE_ALL", "").strip() not in ("1", "true", "TRUE"):
        try:
            create_tables()
        except Exception as exc:
            logger.error("Startup table initialization failed: %s", exc)
    yield


app = FastAPI(
    title="Student LMS API",
    description="Learning Management System API",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def strip_api_prefix(request: Request, call_next):
    path = request.scope.get("path", "")
    if path == "/api":
        request.scope["path"] = "/"
    elif path.startswith("/api/"):
        request.scope["path"] = path[4:]
    return await call_next(request)


@app.get("/health", tags=["System"])
def health_check(db: Session = Depends(get_db)):
    try:
        db.exec(text("SELECT 1"))
        return {"status": "ok", "database": "connected"}
    except Exception as exc:
        return {"status": "degraded", "database": str(exc)}


app.include_router(auth.router)
app.include_router(courses.router)
app.include_router(materials.router)
app.include_router(enrollments.router)
app.include_router(progress.router)

# Serve frontend locally via FastAPI; on Vercel, static assets are served by Vercel's CDN
FRONTEND_DIR = Path(__file__).resolve().parent.parent / "frontend"
if FRONTEND_DIR.exists() and not os.getenv("VERCEL"):
    app.mount("/", StaticFiles(directory=str(FRONTEND_DIR), html=True), name="frontend")
