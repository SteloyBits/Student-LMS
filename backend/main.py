from contextlib import asynccontextmanager
import logging
import os
from pathlib import Path
import sys

from fastapi import Depends, FastAPI, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlmodel import Session

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from backend import database
from backend.database import create_tables, get_db
from backend.routers import auth, courses, enrollments, materials, progress, reviews

logger = logging.getLogger(__name__)


def _classify_db_error(exc: Exception) -> str:
    msg = str(exc).lower()
    if "tenant or user not found" in msg:
        return (
            "Database connection failed: Supabase Pooler requires username "
            "'postgres.<project-ref>' in DATABASE_URL (not plain 'postgres')."
        )
    if (
        "network is unreachable" in msg
        or "getaddrinfo failed" in msg
        or "name or service not known" in msg
        or "could not translate host name" in msg
    ) and ".supabase.co" in msg:
        return (
            "Database host is IPv6-only or unreachable from Vercel. Use the Supabase "
            "IPv4 Session Pooler URL (*.pooler.supabase.com:5432) in DATABASE_URL."
        )
    if "password authentication failed" in msg:
        return (
            "Database authentication failed. Verify the password in Vercel's "
            "DATABASE_URL environment variable (ensure no [brackets] wrap the password)."
        )
    if (
        "maxclientsinsessionmode" in msg
        or "remaining connection slots" in msg
        or "too many clients" in msg
    ):
        return (
            "Database connection pool is busy. Please retry in a moment or use "
            "Supabase Transaction Pooler (port 6543) in DATABASE_URL."
        )
    if "no pq wrapper available" in msg or "libpq" in msg:
        return "PostgreSQL driver binary failed to load in serverless runtime."
    return "Database connection failed. Verify DATABASE_URL in Vercel Environment Variables."


@asynccontextmanager
async def lifespan(_app: FastAPI):
    skip_create = os.getenv("SKIP_DB_CREATE_ALL", "").strip() in ("1", "true", "TRUE")
    force_migrations = os.getenv("RUN_DB_MIGRATIONS", "").strip() in ("1", "true", "TRUE")

    # On Vercel with an already-provisioned remote database, skip 3 transatlantic
    # catalog-reflection round-trips on every cold start unless explicitly requested.
    engine_url = str(database.engine.url) if database.engine is not None else ""
    should_init_tables = not skip_create and (
        force_migrations or not database.IS_VERCEL or engine_url.startswith("sqlite")
    )

    if should_init_tables and database.engine is not None and not database.USING_EPHEMERAL_SQLITE:
        try:
            create_tables()
        except Exception as exc:
            logger.error("Startup table initialization failed: %s", exc)
    yield


app = FastAPI(
    title="LearnHub LMS API",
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


@app.exception_handler(SQLAlchemyError)
async def handle_sqlalchemy_error(_request: Request, exc: SQLAlchemyError):
    logger.error("Database operational error: %s", exc)
    return JSONResponse(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        content={"detail": _classify_db_error(exc)},
    )


@app.middleware("http")
async def strip_api_prefix(request: Request, call_next):
    path = request.scope.get("path", "")
    if path in ("/api/index", "/api/index.py"):
        forwarded_path = (
            request.headers.get("x-matched-path")
            or request.headers.get("x-forwarded-uri")
            or ""
        ).split("?", 1)[0]
        if forwarded_path and forwarded_path not in ("/api/index", "/api/index.py"):
            path = forwarded_path
            request.scope["path"] = path

    if path == "/api":
        request.scope["path"] = "/"
    elif path.startswith("/api/") and path not in ("/api/index", "/api/index.py"):
        request.scope["path"] = path[4:]
    return await call_next(request)


@app.get("/health", tags=["System"])
def health_check(request: Request):
    override_fn = request.app.dependency_overrides.get(get_db)
    if override_fn is not None:
        gen = override_fn()
        try:
            session = next(gen)
            session.exec(text("SELECT 1"))
            return {"status": "ok", "database": "connected"}
        except Exception as exc:
            return {"status": "degraded", "database": str(exc)}
        finally:
            try:
                next(gen)
            except StopIteration:
                pass

    if database.DB_INIT_ERROR or database.engine is None:
        return {
            "status": "degraded",
            "database": database.DB_INIT_ERROR or "engine_unavailable",
            "is_vercel": database.IS_VERCEL,
        }

    engine_url = str(database.engine.url)
    if database.IS_VERCEL and engine_url == "sqlite:////tmp/lms.db":
        return {
            "status": "degraded",
            "database": "missing_database_url_env_var",
            "detail": "Set DATABASE_URL in Vercel Environment Variables and redeploy.",
            "is_vercel": True,
        }

    try:
        with Session(database.engine) as session:
            session.exec(text("SELECT 1"))
        return {
            "status": "ok",
            "database": "connected",
            "dialect": database.engine.dialect.name,
            "driver": database.engine.dialect.driver,
            "is_vercel": database.IS_VERCEL,
        }
    except Exception as exc:
        logger.error("Health check failed: %s", exc)
        return {
            "status": "degraded",
            "database": _classify_db_error(exc),
            "is_vercel": database.IS_VERCEL,
        }


app.include_router(auth.router)
app.include_router(courses.router)
app.include_router(materials.router)
app.include_router(enrollments.router)
app.include_router(progress.router)
app.include_router(reviews.router)

# Serve frontend locally via FastAPI; on Vercel, static assets are served by Vercel's CDN
FRONTEND_DIR = ROOT_DIR / "frontend"
if FRONTEND_DIR.exists() and not os.getenv("VERCEL"):
    app.mount("/", StaticFiles(directory=str(FRONTEND_DIR), html=True), name="frontend")
